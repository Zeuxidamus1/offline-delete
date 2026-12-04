import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {transformSync} from "esbuild";
import {refundDecision,mostRecentPaidInvoice} from "../staging/mvp/cancel/refund-policy.mjs";
import {cancellationPreview,recordedRefundPreview} from "../staging/mvp/cancel/billing-preview.mjs";
const source=readFileSync("staging/mvp/cancel/index.ts","utf8").replace(/^import .*;$/gm,"");
const js=transformSync(source,{loader:"ts",target:"es2022",format:"cjs"}).code;
const plus="7f4eeec2-a95a-4d72-9b61-d08e4d5d7398",basic="33abdba2-1d4a-4a06-bf4e-521c878007c8",now=Math.floor(Date.now()/1000),day=86400;
const mk=({userId=plus,age=1,reason="subscription_create",badCharge=false,badCancel=false,live=false,price="price_plus",refundFailure=false}={})=>{
 const user={id:userId,email:userId===plus?"test.plus@example.com":"test.basic@example.com",email_confirmed_at:"2026-01-01",is_anonymous:false};
 const sub={id:"sub_test123",customer:"cus_test123",status:"active",livemode:live,metadata:{user_id:plus,plan_code:"plus_monthly"},items:{data:[{quantity:1,price:{id:price,unit_amount:1999}}]},cancel_at_period_end:false};
 const invoice={id:"in_test123",subscription:sub.id,customer:sub.customer,currency:"usd",status:"paid",paid:true,amount_paid:1999,payment_intent:"pi_test123",billing_reason:reason,status_transitions:{paid_at:now-age*day}};
 let row=null,refund=null,handler;const stripeWrites=[],dbWrites=[],reads=[];
 const env={SUPABASE_URL:"https://axplxnnqsdfxtvgcgvnj.supabase.co",SUPABASE_ANON_KEY:"mock-anon",SUPABASE_SERVICE_ROLE_KEY:"mock-service",STRIPE_SECRET_KEY:"sk_test_mock",STRIPE_PLUS_MONTHLY_PRICE_ID:"price_plus"};
 function query(table){let op="select",value,filters={};const q={select(){return q},eq(k,v){filters[k]=v;return q},order(){return q},is(k,v){filters[k]=v;return q},insert(v){op="insert";value=v;return q},upsert(v){op="upsert";value=v;return q},update(v){op="update";value=v;return q},maybeSingle(){return exec(true)},then(resolve,reject){return exec(false).then(resolve,reject)}};async function exec(single){
 if(table==="staging_phase2_allowed_users")return {data:filters.user_id===plus?{user_id:plus}:null,error:null};
 if(table==="customer_memberships"){assert.equal(filters.user_id,plus);return {data:[{id:"membership",user_id:plus,plan_code:"plus_monthly",stripe_subscription_id:sub.id,stripe_customer_id:sub.customer,status:sub.status}],error:null};}
 if(table==="subscription_refund_requests"){
 if(op==="select")return {data:single?(row?{...row}:null):(row?[{...row}]:[]),error:null};
 dbWrites.push({op,value,filters});if(op==="insert"||op==="upsert"){if(row)return {error:{code:"23505"}};row={...value,requested_at:new Date(now*1000).toISOString()};return {error:null};}
 assert.equal(filters.user_id,plus);assert.equal(filters.stripe_invoice_id,invoice.id);row={...row,...value};return {error:null};
 }throw Error("Unexpected DB table: "+table);
 }return q;}
 const createClient=(_url,key)=>key==="mock-anon"?{auth:{getUser:async token=>({data:{user:token==="valid"?user:null},error:null})}}:{from:query};
 const fetch=async (url,opts)=>{const u=new URL(url),method=opts.method;assert.equal(u.origin,"https://api.stripe.com");assert.equal(opts.headers.Authorization,"Bearer sk_test_mock");assert.equal(opts.headers["Stripe-Version"],"2025-02-24.acacia");const path=u.pathname;reads.push({path,method});let data;
 if(method!=="GET")stripeWrites.push({path,method,body:Object.fromEntries(opts.body||[]),idempotency:opts.headers["Idempotency-Key"]});
 if(path==="/v1/subscriptions/"+sub.id){if(method==="DELETE"){if(!badCancel){sub.status="canceled";sub.canceled_at=now;}return Response.json(sub);}if(method==="POST"){assert.equal(opts.body.get("cancel_at_period_end"),"true");sub.cancel_at_period_end=true;sub.canceled_at=now;}data=sub;}
 else if(path==="/v1/invoices"){assert.equal(u.searchParams.get("subscription"),sub.id);data={data:[invoice],has_more:false};}
 else if(path==="/v1/payment_intents/pi_test123")data={customer:sub.customer,status:"succeeded",latest_charge:"ch_test123",livemode:false};
 else if(path==="/v1/charges/ch_test123")data={id:"ch_test123",customer:sub.customer,payment_intent:"pi_test123",paid:true,refunded:false,amount_refunded:0,amount:badCharge?99:1999,currency:"usd",created:invoice.status_transitions.paid_at,livemode:false};
 else if(path==="/v1/refunds"&&method==="POST"){if(refundFailure)return Response.json({error:"mock failed"},{status:500});assert.equal(opts.body.get("charge"),"ch_test123");assert.equal(opts.body.get("amount"),"1999");assert.equal(opts.body.get("metadata[invoice_id]"),invoice.id);refund={id:"re_test123",object:"refund",status:"succeeded",charge:"ch_test123",amount:1999,currency:"usd",metadata:{subscription_id:sub.id,invoice_id:invoice.id}};data=refund;}
 else if(path==="/v1/refunds/re_test123")data=refund;
 else throw Error("Unexpected Stripe call: "+method+" "+path);
 return Response.json(data);
 };
 const Deno={env:{get:k=>env[k]},serve:fn=>{handler=fn}};
 new Function("createClient","Deno","fetch","refundDecision","mostRecentPaidInvoice","cancellationPreview","recordedRefundPreview",js)(createClient,Deno,fetch,refundDecision,mostRecentPaidInvoice,cancellationPreview,recordedRefundPreview);
 async function call(body,token="valid"){const res=await handler(new Request("https://staging.example.invalid",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body)}));return {status:res.status,body:await res.json()};}
 return {call,sub,stripeWrites,dbWrites,reads,get row(){return row}};
};
const confirm={action:"cancel",confirmation:"CANCEL FICTIONAL PLUS"};
test("actual sandbox handler preview has zero writes; requires explicit confirmation",async()=>{const h=mk();const q=await h.call({action:"preview"});assert.equal(q.status,200);assert.equal(q.body.refund_cents,1999);assert.equal(q.body.refund_status,"eligible_preview");assert.equal(q.body.writes,0);assert.equal(h.stripeWrites.length,0);assert.equal(h.dbWrites.length,0);assert.equal((await h.call({action:"cancel"})).status,400);assert.equal(h.stripeWrites.length,0);});
test("actual handler cancels and records one verified full test refund; retry is read-only at Stripe",async()=>{const h=mk();const q=await h.call(confirm);assert.equal(q.status,200);assert.equal(q.body.refund_status,"succeeded");assert.equal(q.body.canceled,true);assert.equal(h.row.status,"succeeded");assert.deepEqual(h.stripeWrites.map(x=>x.method),["DELETE","POST"]);assert.ok(h.stripeWrites[1].idempotency.startsWith("pd-guarantee-v1-"));const r=await h.call(confirm);assert.equal(r.body.refund_status,"succeeded");assert.equal(h.stripeWrites.length,2);});
test("actual handler outside renewal guarantee schedules cancellation only",async()=>{const h=mk({reason:"subscription_cycle",age:6});const q=await h.call(confirm);assert.equal(q.status,200);assert.equal(q.body.refund_status,"not_eligible");assert.equal(h.sub.cancel_at_period_end,true);assert.deepEqual(h.stripeWrites.map(x=>x.method),["POST"]);assert.equal(h.dbWrites.length,0);});
test("actual handler rejects wrong owner, unauthenticated, wrong price, and live subscription",async()=>{for(const h of [mk({userId:basic}),mk({price:"wrong"}),mk({live:true})]){const q=await h.call(confirm);assert.ok([403,409].includes(q.status));assert.equal(h.stripeWrites.length,0);assert.equal(h.dbWrites.length,0);}const h=mk();assert.equal((await h.call(confirm,"invalid")).status,401);});
test("actual handler refund failure or mismatched charge preserves manual review without a false refund",async()=>{for(const h of [mk({badCharge:true}),mk({refundFailure:true})]){const q=await h.call(confirm);assert.equal(q.body.canceled,true);assert.equal(q.body.refund_status,"review_required");assert.equal(h.row.status,"review_required");assert.equal(h.row.stripe_refund_id,undefined);}});
test("actual handler never refunds after an unverified cancellation response",async()=>{const h=mk({badCancel:true});const q=await h.call(confirm);assert.equal(q.status,503);assert.deepEqual(h.stripeWrites.map(x=>x.method),["DELETE"]);assert.equal(h.row.status,"pending");});

test("actual handler preview after successful refund verifies existing Stripe refund without writes",async()=>{const h=mk();assert.equal((await h.call(confirm)).body.refund_status,"succeeded");const before=[h.stripeWrites.length,h.dbWrites.length];const q=await h.call({action:"preview"});assert.equal(q.status,200);assert.equal(q.body.action,"already_canceled");assert.equal(q.body.refund_status,"succeeded");assert.equal(q.body.refund_cents,0);assert.equal(q.body.can_confirm,false);assert.equal(q.body.eligible_invoice_count,0);assert.deepEqual([h.stripeWrites.length,h.dbWrites.length],before);assert.ok(h.reads.some(r=>r.method==="GET"&&r.path==="/v1/refunds/re_test123"));});
test("actual handler preview after uncertain refund blocks another automated confirmation",async()=>{const h=mk({refundFailure:true});await h.call(confirm);const before=[h.stripeWrites.length,h.dbWrites.length];const q=await h.call({action:"preview"});assert.equal(q.status,200);assert.equal(q.body.refund_status,"review_required");assert.equal(q.body.can_confirm,false);assert.equal(q.body.refund_cents,0);assert.deepEqual([h.stripeWrites.length,h.dbWrites.length],before);});
