// End-to-end HTTP contract simulation. Everything runs in memory: NO Stripe, Supabase,
// network, real cards, or customer accounts are contacted.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHmac} from 'node:crypto';

const USER='00000000-0000-4000-8000-000000000001';
const NOW=Math.floor(Date.now()/1000);
const DAY=86400;
const env={
 STRIPE_SECRET_KEY:'sk_test_mock_key',STRIPE_SUBSCRIPTION_WEBHOOK_SECRET:'whsec_mock_secret',
 STRIPE_BASIC_MONTHLY_PRICE_ID:'price_basic_test',STRIPE_PLUS_MONTHLY_PRICE_ID:'price_plus_test',
 SUPABASE_URL:'https://fake.supabase.co',SUPABASE_ANON_KEY:'test_anon',
 SUPABASE_SERVICE_ROLE_KEY:'fake_service_role',SUBSCRIPTION_CHECKOUT_ENABLED:'true',
 SUBSCRIPTION_FULFILLMENT_APPROVED:'true',SUBSCRIPTION_CANCELLATION_ENABLED:'true',
 SUBSCRIPTION_AUTO_REFUNDS_ENABLED:'true',SUBSCRIPTION_FULFILLMENT_ENABLED:'true',
 SUBSCRIPTION_CUSTOM_REVIEWS_ENABLED:'true',SUBSCRIPTION_MONITORING_ENABLED:'true',
 SUBSCRIPTION_CASE_CREATION_ENABLED:'true'
};

function scene(){
 const data={
  customer_plan_selections:[{user_id:USER,plan_code:'basic_monthly'}],
  customer_profiles:[{user_id:USER,first_name:'Test',last_name:'Customer',consent_to_search:true}],
  customer_memberships:[],subscription_checkout_attempts:[],
  subscription_refund_requests:[],subscription_billing_events:[],subscription_cases:[],
  subscription_authorizations:[],subscription_site_tasks:[],subscription_custom_requests:[],
  supported_sites:[{slug:"approved_fixture",integration_status:"verified",terms_reviewed:true}],case_administrators:[]
 };
 let refundPosts=0,checkoutPosts=0,subDeletes=0,refundReadStatus='succeeded',frozen=0;
 const now=Math.floor(Date.now()/1000);
 const invoice={id:'in_test',subscription:'sub_test',status:'paid',paid:true,
  billing_reason:'subscription_create',amount_paid:1299,
  status_transitions:{paid_at:now-2*DAY},payment_intent:'pi_test'};
 const stripeSub={id:'sub_test',object:'subscription',customer:'cus_test',livemode:false,
  metadata:{user_id:USER,plan_code:'basic_monthly'},status:'active',cancel_at_period_end:false,
  canceled_at:null,current_period_end:now+28*DAY,
  items:{data:[{quantity:1,price:{id:'price_basic_test'}}]},latest_invoice:invoice};
 const invoices=[invoice];
 const sessions=new Map();
 const requests=[];
 const clone=x=>structuredClone(x);
 function tableQuery(table){
  const rows=data[table]??(data[table]=[]);
  let clauses=[],sort=null,operation='select',updates=null,headCount=false;
  const filter=()=>rows.filter(r=>clauses.every(f=>f(r))).sort((a,b)=>{
    if(!sort)return 0;
    const x=a[sort.k],y=b[sort.k];
    return (x>y?1:x<y?-1:0)*(sort.asc?1:-1);
  });
  const query={
   select(columns,options={}){if(options.count==="exact"&&options.head)headCount=true;return query},
   eq(k,v){clauses.push(r=>r[k]===v);return query},
   not(k,op,v){if(op==='is')clauses.push(r=>r[k]!==v);return query},
   is(k,v){clauses.push(r=>r[k]===v);return query},
   in(k,vals){clauses.push(r=>vals.includes(r[k]));return query},
   order(k,o={}){sort={k,asc:o.ascending===true};return query},
   limit(n){clauses.push(()=>true);return query},
   maybeSingle:async()=>({data:clone(filter()[0]||null),error:null}),
   single:async()=>({data:clone(filter()[0]||null),error:null}),
   insert:async x=>{
    const batch=Array.isArray(x)?x:[x];
    for(const item of batch){
     if(table==='subscription_refund_requests'&&
       rows.some(r=>r.stripe_invoice_id===item.stripe_invoice_id))
      return {data:null,error:{code:'23505'}};
     if(table==='subscription_custom_requests'&&rows.some(r=>r.case_id===item.case_id&&
       (r.listing_url===item.listing_url||
         r.billing_period_start===item.billing_period_start&&r.slot===item.slot)))
      return {data:null,error:{code:'23505'}};
     rows.push({id:'row_'+(rows.length+1),requested_at:new Date().toISOString(),...clone(item)});
    }
    return {data:null,error:null};
   },
   upsert:async (x,options={})=>{
    const batch=Array.isArray(x)?x:[x],key=options.onConflict;
    for(const item of batch){
     const prior=rows.find(r=>key&&r[key]===item[key]);
     if(prior){if(!options.ignoreDuplicates)Object.assign(prior,clone(item));}
     else rows.push({id:'row_'+(rows.length+1),...clone(item)});
    }
    return {data:null,error:null};
   },
   update(x){operation='update';updates=x;return query},
   then(resolve,reject){
    const matched=filter();
    if(operation==='update')for(const r of matched)Object.assign(r,clone(updates));
    return Promise.resolve({data:headCount||operation==='update'?null:clone(matched),
      count:headCount?matched.length:null,error:null}).then(resolve,reject);
   }
  };
  return query;
 }
 const createClient=()=>({auth:{getUser:async token=>({data:{user:token==='token'?
  {id:USER,email:'customer@example.test',is_anonymous:false}:null},error:null})},
  from:tableQuery});
 async function fakeFetch(input,init={}){
  const url=new URL(input);
  assert.equal(url.hostname,'api.stripe.com','Simulation attempted unexpected network host');
  const method=init.method||'GET',path=url.pathname;
  requests.push({method,path,body:init.body?.toString()||'',idempotency:init.headers?.['Idempotency-Key']});
  const response=(value,status=200)=>new Response(JSON.stringify(value),{
   status,headers:{'content-type':'application/json'}});
  if(path==='/v1/prices/price_basic_test')
   return response({id:'price_basic_test',active:true,currency:'usd',unit_amount:1299,
    livemode:false,recurring:{interval:'month',interval_count:1}});
  if(path==='/v1/prices/price_plus_test')
   return response({id:'price_plus_test',active:true,currency:'usd',unit_amount:1999,
    livemode:false,recurring:{interval:'month',interval_count:1}});
  if(path==='/v1/checkout/sessions'&&method==='POST'){
   checkoutPosts++;
   const form=new URLSearchParams(init.body);
   assert.equal(form.get('line_items[0][price]'),
    data.customer_plan_selections[0].plan_code==='plus_monthly'?'price_plus_test':'price_basic_test');
   assert.equal(form.get('line_items[0][quantity]'),'1');
   assert.equal(form.get('mode'),'subscription');
   const session={id:'cs_test'+checkoutPosts,status:'open',
    url:'https://checkout.stripe.com/c/test'+checkoutPosts,
    customer:'cus_test',client_reference_id:USER,mode:'subscription',
    metadata:{user_id:USER,plan_code:'basic_monthly'}};
   sessions.set(session.id,session);
   return response(session);
  }
  if(path.startsWith('/v1/checkout/sessions/')){
   const id=path.split('/')[4];
   const session=sessions.get(id)||{
    id,status:'complete',mode:'subscription',subscription:'sub_test',
    customer:'cus_test',client_reference_id:USER,
    metadata:{user_id:USER,plan_code:'basic_monthly'}};
   if(path.endsWith('/line_items'))
    return response({data:[{price:{id:'price_basic_test'},quantity:1}]});
   if(path.endsWith('/expire')){session.status='expired';return response(session);}
   return response(session);
  }
  if(path==='/v1/customers/cus_test')return response({id:'cus_test'});
  if(path==='/v1/subscriptions/sub_test'){
   if(method==='DELETE'){
    subDeletes++;stripeSub.status='canceled';stripeSub.canceled_at=Math.floor(Date.now()/1000);
   }
   if(method==='POST'){
    const form=new URLSearchParams(init.body);
    if(form.get('cancel_at_period_end')==='true')stripeSub.cancel_at_period_end=true;
   }
   return response(stripeSub);
  }
  if(path==='/v1/test_helpers/test_clocks/clock_test')return response({
    id:'clock_test',frozen_time:frozen,status:'ready'});
  if(path==='/v1/invoices')return response({data:invoices,has_more:false});
  if(path==='/v1/invoice_payments')
   return response({data:[{status:'paid',payment:{type:'payment_intent',
    payment_intent:'pi_test'}}],has_more:false});
  if(path==='/v1/payment_intents/pi_test')
   return response({id:'pi_test',customer:'cus_test',status:'succeeded',latest_charge:'ch_test'});
  if(path==='/v1/charges/ch_test')
   return response({id:'ch_test',customer:'cus_test',payment_intent:'pi_test',
    created:invoice.status_transitions.paid_at,amount:1299,paid:true,
    amount_refunded:0,refunded:false,currency:'usd'});
  if(path==='/v1/refunds'&&method==='POST'){
   refundPosts++;return response({id:'re_test',status:'succeeded'});
  }
  if(path==='/v1/refunds/re_test')return response({id:'re_test',object:'refund',
    status:refundReadStatus,metadata:{invoice_id:'in_test',subscription_id:'sub_test'}});
  throw Error('Unexpected simulated Stripe request: '+method+' '+path);
 }
 return {data,invoice,invoices,stripeSub,sessions,createClient,fakeFetch,requests,
  get refundPosts(){return refundPosts},get checkoutPosts(){return checkoutPosts},
  get subDeletes(){return subDeletes},setRefundReadStatus(value){refundReadStatus=value;},
  setTestClock(time){frozen=time;stripeSub.test_clock='clock_test';}};
}

let edgeCounter=0;
async function loadEdge(name,ctx){
 const file=path.resolve('supabase/functions',name,'index.ts');
 let handler=null;
 globalThis.__pdSimulationCreateClient=ctx.createClient;
 globalThis.Deno={env:{get:k=>env[k]},serve:fn=>{handler=fn;}};
 globalThis.fetch=ctx.fakeFetch;
 const out=await build({entryPoints:[file],bundle:true,write:false,platform:'neutral',
  format:'esm',logLevel:'silent',plugins:[{
   name:'fake-supabase',setup(b){
    b.onResolve({filter:/^npm:@supabase\/supabase-js@/},()=>({path:'supabase',namespace:'pd-fake'}));
    b.onLoad({filter:/.*/,namespace:'pd-fake'},()=>({
     contents:'export const createClient = (...args) => globalThis.__pdSimulationCreateClient(...args);',
     loader:'js'}));
   }
  }]});
 assert.equal(out.errors.length,0);
 const code=out.outputFiles[0].text;
 await import('data:text/javascript;base64,'+
  Buffer.from(code).toString('base64')+'#'+(++edgeCounter));
 assert.equal(typeof handler,'function',name+' registered a handler');
 return handler;
}
async function call(handler,method='POST',body,headers={}){
 const res=await handler(new Request('https://fake.supabase.co/functions/v1/fixture',{
  method,headers:{Authorization:'Bearer token',...headers},
  ...(body!==undefined?{body:typeof body==='string'?body:JSON.stringify(body)}:{})
 }));
 return {status:res.status,body:await res.json()};
}

test('test-mode checkout blocks all payment access while either refund switch is disabled',async()=>{
 const ctx=scene(),handler=await loadEdge('subscription-checkout',ctx);
 const prev=env.SUBSCRIPTION_AUTO_REFUNDS_ENABLED;
 env.SUBSCRIPTION_AUTO_REFUNDS_ENABLED='false';
 try{
  assert.equal((await call(handler,'GET')).body.ready,false);
  const denied=await call(handler,'POST',{});
  assert.equal(denied.status,503);
  assert.equal(ctx.checkoutPosts,0);
 }finally{env.SUBSCRIPTION_AUTO_REFUNDS_ENABLED=prev;}
});

test('Basic subscription checkout creates a test-only Stripe session without granting membership',async()=>{
 const ctx=scene(),handler=await loadEdge('subscription-checkout',ctx);
 const result=await call(handler,'POST',{});
 assert.equal(result.status,200);
 assert.match(result.body.checkout_url,/^https:\/\/checkout\.stripe\.com\//);
 assert.equal(ctx.checkoutPosts,1);
 assert.equal(ctx.data.customer_memberships.length,0);
 assert.equal(ctx.data.subscription_checkout_attempts.length,1);
});

test('eligible initial payment is refunded once and repeat cancellation is idempotent',async()=>{
 const ctx=scene();
 ctx.data.customer_memberships.push({id:'member_test',user_id:USER,status:'active',
  stripe_subscription_id:'sub_test',stripe_customer_id:'cus_test',created_at:new Date().toISOString()});
 const handler=await loadEdge('subscription-cancel',ctx);
 const a=await call(handler,'POST',{});
 assert.equal(a.status,200);
 assert.equal(a.body.refund_status,'succeeded');
 assert.equal(ctx.refundPosts,1);
 assert.equal(ctx.subDeletes,1);
 const b=await call(handler,'POST',{});
 assert.equal(b.status,200);
 assert.equal(b.body.refund_status,'succeeded');
 assert.equal(ctx.refundPosts,1);
 assert.equal(ctx.data.subscription_refund_requests.length,1);
});

test('renewal after the 5-day window stops future renewals without issuing a refund',async()=>{
 const ctx=scene();
 ctx.invoice.billing_reason='subscription_cycle';
 ctx.invoice.status_transitions.paid_at=Math.floor(Date.now()/1000)-6*DAY;
 ctx.data.customer_memberships.push({user_id:USER,status:'active',
  stripe_subscription_id:'sub_test',stripe_customer_id:'cus_test',created_at:new Date().toISOString()});
 const handler=await loadEdge('subscription-cancel',ctx);
 const response=await call(handler,'POST',{});
 assert.equal(response.status,200);
 assert.equal(response.body.refund_status,'not_eligible');
 assert.equal(ctx.refundPosts,0);
 assert.equal(ctx.stripeSub.cancel_at_period_end,true);
 assert.equal(ctx.subDeletes,0);
});

test('signed Stripe webhook activates only paid subscriptions; replay is ignored',async()=>{
 const ctx=scene();
 ctx.data.subscription_checkout_attempts.push({user_id:USER,plan_code:'basic_monthly',
  stripe_session_id:'cs_test_completed',stripe_customer_id:'cus_test'});
 ctx.sessions.set('cs_test_completed',{id:'cs_test_completed',mode:'subscription',status:'complete',
  subscription:'sub_test',client_reference_id:USER,
  metadata:{user_id:USER,plan_code:'basic_monthly'}});
 const handler=await loadEdge('subscription-webhook',ctx);
 const event=JSON.stringify({id:'evt_test_event',type:'checkout.session.completed',
  data:{object:{object:'checkout.session',mode:'subscription',
   subscription:'sub_test',id:'cs_test_completed'}}});
 const timestamp=Math.floor(Date.now()/1000);
 const signature=createHmac('sha256',env.STRIPE_SUBSCRIPTION_WEBHOOK_SECRET)
  .update(timestamp+'.'+event).digest('hex');
 const headers={'stripe-signature':'t='+timestamp+',v1='+signature};
 const accepted=await call(handler,'POST',event,headers);
 assert.equal(accepted.status,200);
 assert.equal(ctx.data.customer_memberships[0]?.status,'active');
 const replay=await call(handler,'POST',event,headers);
 assert.equal(replay.body.duplicate,true);
 assert.equal(ctx.data.customer_memberships.length,1);
 const invalid=await call(handler,'POST',event,{'stripe-signature':'t='+timestamp+',v1=bad'});
 assert.equal(invalid.status,400);
});

test('Plus test checkout uses the authorized $19.99 monthly price',async()=>{
 const ctx=scene();
 ctx.data.customer_plan_selections[0].plan_code='plus_monthly';
 const handler=await loadEdge('subscription-checkout',ctx);
 const result=await call(handler,'POST',{});
 assert.equal(result.status,200);
 assert.equal(ctx.checkoutPosts,1);
 assert.ok(ctx.requests.some(r=>r.method==='POST'&&r.path==='/v1/checkout/sessions'&&
  new URLSearchParams(r.body).get('line_items[0][price]')==='price_plus_test'));
});

test('renewal within three days gets a full test refund',async()=>{
 const ctx=scene();
 ctx.invoice.billing_reason='subscription_cycle';
 ctx.invoice.status_transitions.paid_at=Math.floor(Date.now()/1000)-3*DAY;
 ctx.data.customer_memberships.push({id:'member_test',user_id:USER,status:'active',
  stripe_subscription_id:'sub_test',stripe_customer_id:'cus_test',created_at:new Date().toISOString()});
 const handler=await loadEdge('subscription-cancel',ctx);
 const response=await call(handler,'POST',{});
 assert.equal(response.status,200);
 assert.equal(response.body.refund_status,'succeeded');
 assert.equal(ctx.refundPosts,1);
 assert.equal(ctx.subDeletes,1);
});

test('an initial payment more than 30 days ago is not automatically refunded',async()=>{
 const ctx=scene();
 ctx.invoice.status_transitions.paid_at=Math.floor(Date.now()/1000)-31*DAY;
 ctx.data.customer_memberships.push({id:'member_test',user_id:USER,status:'active',
  stripe_subscription_id:'sub_test',stripe_customer_id:'cus_test',created_at:new Date().toISOString()});
 const handler=await loadEdge('subscription-cancel',ctx);
 const response=await call(handler,'POST',{});
 assert.equal(response.status,200);
 assert.equal(response.body.refund_status,'not_eligible');
 assert.equal(ctx.refundPosts,0);
 assert.equal(ctx.subDeletes,0);
 assert.equal(ctx.stripeSub.cancel_at_period_end,true);
});

test('invalid account session never reaches Stripe cancellation',async()=>{
 const ctx=scene();
 const handler=await loadEdge('subscription-cancel',ctx);
 const response=await call(handler,'POST',{}, {authorization:'Bearer invalid'});
 assert.equal(response.status,401);
 assert.equal(ctx.subDeletes,0);
 assert.equal(ctx.refundPosts,0);
});

test('failed initial payment webhook does not activate a membership',async()=>{
 const ctx=scene();
 ctx.invoice.status='open';
 ctx.invoice.paid=false;
 ctx.data.subscription_checkout_attempts.push({user_id:USER,plan_code:'basic_monthly',
  stripe_session_id:'cs_test_completed',stripe_customer_id:'cus_test'});
 ctx.sessions.set('cs_test_completed',{id:'cs_test_completed',mode:'subscription',status:'complete',
  subscription:'sub_test',client_reference_id:USER,
  metadata:{user_id:USER,plan_code:'basic_monthly'}});
 const handler=await loadEdge('subscription-webhook',ctx);
 const event=JSON.stringify({id:'evt_test_unpaid',type:'checkout.session.completed',
  data:{object:{object:'checkout.session',mode:'subscription',
   subscription:'sub_test',id:'cs_test_completed'}}});
 const t=Math.floor(Date.now()/1000);
 const sig=createHmac('sha256',env.STRIPE_SUBSCRIPTION_WEBHOOK_SECRET)
  .update(t+'.'+event).digest('hex');
 const result=await call(handler,'POST',event,{'stripe-signature':'t='+t+',v1='+sig});
 assert.equal(result.status,200);
 assert.equal(ctx.data.customer_memberships[0]?.status,'incomplete');
});

test('signed refund updates reconcile processing to confirmed without new refund charges',async()=>{
 const ctx=scene();
 ctx.data.subscription_refund_requests.push({id:'refund_row',user_id:USER,
  stripe_invoice_id:'in_test',stripe_subscription_id:'sub_test',
  stripe_refund_id:'re_test',status:'submitted'});
 const handler=await loadEdge('subscription-webhook',ctx);
 const event=JSON.stringify({id:'evt_test_refund',type:'refund.updated',
  data:{object:{object:'refund',id:'re_test'}}});
 const t=Math.floor(Date.now()/1000);
 const sig=createHmac('sha256',env.STRIPE_SUBSCRIPTION_WEBHOOK_SECRET)
  .update(t+'.'+event).digest('hex');
 const result=await call(handler,'POST',event,{'stripe-signature':'t='+t+',v1='+sig});
 assert.equal(result.status,200);
 assert.equal(result.body.refund_status,'succeeded');
 assert.equal(ctx.data.subscription_refund_requests[0].status,'succeeded');
 assert.equal(ctx.refundPosts,0);
});

test('repeated Basic checkout reuses a verified open session without creating duplicate checkout',async()=>{
 const ctx=scene(),handler=await loadEdge('subscription-checkout',ctx);
 const first=await call(handler,'POST',{});
 const second=await call(handler,'POST',{});
 assert.equal(first.status,200);
 assert.equal(second.status,200);
 assert.equal(first.body.checkout_url,second.body.checkout_url);
 assert.equal(ctx.checkoutPosts,1);
 assert.equal(ctx.data.subscription_checkout_attempts.length,1);
});

test('saved successful refund is rechecked with Stripe and pending is not displayed as success',async()=>{
 const ctx=scene();
 ctx.data.customer_memberships.push({id:'member_test',user_id:USER,status:'canceled',
  stripe_subscription_id:'sub_test',stripe_customer_id:'cus_test',created_at:new Date().toISOString()});
 ctx.stripeSub.status='canceled';
 ctx.stripeSub.canceled_at=Math.floor(Date.now()/1000)-DAY;
 ctx.data.subscription_refund_requests.push({id:'refund_row',user_id:USER,
  stripe_invoice_id:'in_test',stripe_subscription_id:'sub_test',
  stripe_refund_id:'re_test',status:'succeeded',requested_at:new Date().toISOString()});
 ctx.setRefundReadStatus('pending');
 const handler=await loadEdge('subscription-cancel',ctx);
 const result=await call(handler,'POST',{});
 assert.equal(result.status,200);
 assert.equal(result.body.refund_status,'submitted');
 assert.equal(ctx.data.subscription_refund_requests[0].status,'submitted');
 assert.equal(ctx.refundPosts,0);
});

test('Stripe Test Clocks advance refund windows without waiting for real wall time',async()=>{
 const ctx=scene();
 const clockTime=Math.floor(Date.now()/1000)+20*DAY;
 ctx.setTestClock(clockTime);
 ctx.invoice.billing_reason='subscription_cycle';
 ctx.invoice.status_transitions.paid_at=clockTime-3*DAY;
 ctx.data.customer_memberships.push({id:'member_test',user_id:USER,status:'active',
  stripe_subscription_id:'sub_test',stripe_customer_id:'cus_test',created_at:new Date().toISOString()});
 const handler=await loadEdge('subscription-cancel',ctx);
 const response=await call(handler,'POST',{});
 assert.equal(response.status,200);
 assert.equal(response.body.refund_status,'succeeded');
 assert.equal(ctx.refundPosts,1);
 assert.ok(ctx.requests.some(r=>r.path==='/v1/test_helpers/test_clocks/clock_test'));
 assert.equal(ctx.data.subscription_refund_requests[0].requested_at,
  new Date(clockTime*1000).toISOString());
});

test('administrator billing endpoint rejects ordinary signed-in customers',async()=>{
 const ctx=scene(),handler=await loadEdge('subscription-billing-admin',ctx);
 const result=await call(handler,'GET');
 assert.equal(result.status,403);
 assert.equal(ctx.refundPosts,0);
 assert.equal(ctx.checkoutPosts,0);
});

test('customer billing history shows no fake invoice or membership for an empty account',async()=>{
 const ctx=scene(),handler=await loadEdge('subscription-billing-account',ctx);
 const result=await call(handler,'GET');
 assert.equal(result.status,200);
 assert.equal(result.body.subscription,null);
 assert.deepEqual(result.body.invoices,[]);
 assert.deepEqual(result.body.refunds,[]);
 assert.equal(result.body.stripe_history_available,false);
});

test('transactional email worker cannot be triggered by unauthorized customers',async()=>{
 const ctx=scene(),handler=await loadEdge('subscription-billing-notifications',ctx);
 const result=await call(handler,'POST',{});
 assert.equal(result.status,403);
 assert.equal(ctx.requests.length,0);
});

test('internal service may examine email queue but missing sender leaves it unsent',async()=>{
 const ctx=scene(),handler=await loadEdge('subscription-billing-notifications',ctx);
 const result=await call(handler,'POST',{},
  {Authorization:'Bearer '+env.SUPABASE_SERVICE_ROLE_KEY});
 assert.equal(result.status,200);
 assert.equal(result.body.configured,false);
 assert.equal(result.body.sent,0);
 assert.equal(ctx.requests.length,0);
});


test('simulated Stripe clock enforces exact 30-day first-payment refund boundary',async()=>{
 const clockTime=Math.floor(Date.now()/1000)+50*DAY;
 for(const secondsPast of [30*DAY,30*DAY+1]){
  const ctx=scene();
  ctx.setTestClock(clockTime);
  ctx.invoice.status_transitions.paid_at=clockTime-secondsPast;
  ctx.data.customer_memberships.push({id:'member_test',user_id:USER,status:'active',
   stripe_subscription_id:'sub_test',stripe_customer_id:'cus_test',created_at:new Date().toISOString()});
  const handler=await loadEdge('subscription-cancel',ctx);
  const result=await call(handler,'POST',{});
  assert.equal(result.status,200);
  assert.equal(result.body.refund_status,secondsPast===30*DAY?'succeeded':'not_eligible');
  assert.equal(ctx.refundPosts,secondsPast===30*DAY?1:0);
  assert.equal(ctx.subDeletes,secondsPast===30*DAY?1:0);
 }
});

test('simulated Stripe clock enforces exact five-day renewal refund boundary',async()=>{
 const clockTime=Math.floor(Date.now()/1000)+50*DAY;
 for(const secondsPast of [5*DAY,5*DAY+1]){
  const ctx=scene();
  ctx.setTestClock(clockTime);
  ctx.invoice.billing_reason='subscription_cycle';
  ctx.invoice.status_transitions.paid_at=clockTime-secondsPast;
  ctx.data.customer_memberships.push({id:'member_test',user_id:USER,status:'active',
   stripe_subscription_id:'sub_test',stripe_customer_id:'cus_test',created_at:new Date().toISOString()});
  const handler=await loadEdge('subscription-cancel',ctx);
  const result=await call(handler,'POST',{});
  assert.equal(result.status,200);
  assert.equal(result.body.refund_status,secondsPast===5*DAY?'succeeded':'not_eligible');
  assert.equal(ctx.refundPosts,secondsPast===5*DAY?1:0);
 }
});

test('overlapping first and renewal charges are both preserved for staff review',async()=>{
 const ctx=scene();
 const clockTime=Math.floor(Date.now()/1000)+50*DAY;
 ctx.setTestClock(clockTime);
 ctx.invoice.status_transitions.paid_at=clockTime-29*DAY;
 ctx.invoices.push({id:'in_renewal',subscription:'sub_test',status:'paid',paid:true,
  billing_reason:'subscription_cycle',amount_paid:1299,
  status_transitions:{paid_at:clockTime-DAY},payment_intent:'pi_renewal'});
 ctx.data.customer_memberships.push({id:'member_test',user_id:USER,status:'active',
  stripe_subscription_id:'sub_test',stripe_customer_id:'cus_test',created_at:new Date().toISOString()});
 const handler=await loadEdge('subscription-cancel',ctx);
 const response=await call(handler,'POST',{});
 assert.equal(response.status,200);
 assert.equal(response.body.refund_status,'review_required');
 assert.equal(ctx.refundPosts,0,'automated refunds must not silently omit one charge');
 assert.equal(ctx.subDeletes,1);
 assert.deepEqual(ctx.data.subscription_refund_requests.map(x=>x.stripe_invoice_id).sort(),
  ['in_renewal','in_test']);
 assert.ok(ctx.data.subscription_refund_requests.every(x=>x.status==='review_required'));
});

test('refund eligibility survives prior cancellation made during the renewal window',async()=>{
 const ctx=scene();
 const clockTime=Math.floor(Date.now()/1000)+50*DAY;
 ctx.setTestClock(clockTime);
 ctx.invoice.billing_reason='subscription_cycle';
 ctx.invoice.status_transitions.paid_at=clockTime-7*DAY;
 ctx.stripeSub.status='canceled';
 ctx.stripeSub.canceled_at=clockTime-4*DAY;
 ctx.data.customer_memberships.push({id:'member_test',user_id:USER,status:'canceled',
  stripe_subscription_id:'sub_test',stripe_customer_id:'cus_test',created_at:new Date().toISOString()});
 const handler=await loadEdge('subscription-cancel',ctx);
 const result=await call(handler,'POST',{});
 assert.equal(result.status,200);
 assert.equal(result.body.refund_status,'succeeded');
 assert.equal(ctx.refundPosts,1);
 assert.equal(ctx.subDeletes,0,'already canceled must not be canceled again');
});


function seedMonthlyCase(ctx,plan='plus_monthly',status='active'){
 const caseId='00000000-0000-4000-8000-000000000123';
 const now=Math.floor(Date.now()/1000);
 ctx.stripeSub.status='active';
 ctx.stripeSub.metadata.plan_code=plan;
 ctx.stripeSub.items.data[0].price.id=plan==='plus_monthly'?'price_plus_test':'price_basic_test';
 ctx.stripeSub.current_period_start=now-DAY;
 ctx.stripeSub.current_period_end=now+29*DAY;
 ctx.data.customer_memberships.push({id:'member_test',user_id:USER,plan_code:plan,status:'active',
  stripe_customer_id:'cus_test',stripe_subscription_id:'sub_test',created_at:new Date().toISOString()});
 ctx.data.subscription_authorizations.push({id:'auth_test',membership_id:'member_test',
  user_id:USER,signed_at:new Date().toISOString(),revoked_at:null});
 ctx.data.subscription_cases.push({id:caseId,user_id:USER,authorization_id:'auth_test',
  membership_id:'member_test',case_number:'26-000001',status,created_at:new Date().toISOString()});
 return caseId;
}

test('monthly fulfillment returns empty customer data and rejects unauthorized administrators',async()=>{
 const ctx=scene(),handler=await loadEdge('subscription-fulfillment',ctx);
 const customer=await call(handler,'GET');
 assert.equal(customer.status,200);
 assert.deepEqual(customer.body.cases,[]);
 assert.deepEqual(customer.body.tasks,[]);
 assert.deepEqual(customer.body.custom_requests,[]);
 const forbidden=await call(handler,'POST',{action:'admin_list'});
 assert.equal(forbidden.status,403);
 const invalid=await call(handler,'GET',undefined,{Authorization:'Bearer invalid'});
 assert.equal(invalid.status,401);
 assert.equal(ctx.refundPosts,0);
});

test('monthly fulfillment never activates provider work with approval flags closed',async()=>{
 const ctx=scene(),caseId=seedMonthlyCase(ctx);
 ctx.data.case_administrators.push({user_id:USER});
 const prev=env.SUBSCRIPTION_FULFILLMENT_ENABLED;
 env.SUBSCRIPTION_FULFILLMENT_ENABLED='false';
 try{
  const handler=await loadEdge('subscription-fulfillment',ctx);
  const result=await call(handler,'POST',{action:'activate_case',case_id:caseId});
  assert.equal(result.status,503);
  assert.equal(ctx.data.subscription_site_tasks.length,0);
  assert.equal(ctx.data.subscription_cases[0].status,'active');
 }finally{env.SUBSCRIPTION_FULFILLMENT_ENABLED=prev;}
});

test('unverified provider catalog cannot generate monthly tasks, even with switch open',async()=>{
 const ctx=scene(),caseId=seedMonthlyCase(ctx,'basic_monthly','awaiting_review');
 ctx.data.case_administrators.push({user_id:USER});
 ctx.data.supported_sites=[];
 ctx.data.supported_sites.push({slug:'unverified-provider',integration_status:'review_pending',terms_reviewed:false});
 const previous=env.SUBSCRIPTION_FULFILLMENT_ENABLED;
 env.SUBSCRIPTION_FULFILLMENT_ENABLED='true';
 try{
  const handler=await loadEdge('subscription-fulfillment',ctx);
  const result=await call(handler,'POST',{action:'activate_case',case_id:caseId});
  assert.equal(result.status,409);
  assert.equal(ctx.data.subscription_site_tasks.length,0);
  assert.equal(ctx.data.subscription_cases[0].status,'awaiting_review');
 }finally{env.SUBSCRIPTION_FULFILLMENT_ENABLED=previous;}
});

test('approved providers make idempotent monthly tasks after paid authorization',async()=>{
 const ctx=scene(),caseId=seedMonthlyCase(ctx,'basic_monthly','awaiting_review');
 ctx.data.case_administrators.push({user_id:USER});
 ctx.data.supported_sites=[];
 ctx.data.supported_sites.push(
  {slug:'official-provider',integration_status:'verified',terms_reviewed:true},
  {slug:'unreviewed-provider',integration_status:'review_pending',terms_reviewed:false}
 );
 const previous=env.SUBSCRIPTION_FULFILLMENT_ENABLED;
 env.SUBSCRIPTION_FULFILLMENT_ENABLED='true';
 try{
  const handler=await loadEdge('subscription-fulfillment',ctx);
  const result=await call(handler,'POST',{action:'activate_case',case_id:caseId});
  assert.equal(result.status,200);
  assert.equal(result.body.activated,true);
  assert.equal(result.body.approved_providers,1);
  assert.equal(ctx.data.subscription_site_tasks.length,1);
  assert.equal(ctx.data.subscription_site_tasks[0].site_slug,'official-provider');
  assert.equal(ctx.data.subscription_cases[0].status,'active');
  const repeat=await call(handler,'POST',{action:'activate_case',case_id:caseId});
  assert.equal(repeat.body.already_active,true);
  assert.equal(ctx.data.subscription_site_tasks.length,1);
 }finally{env.SUBSCRIPTION_FULFILLMENT_ENABLED=previous;}
});

test('five Plus URL reviews are enforced per verified Stripe billing period',async()=>{
 const ctx=scene(),caseId=seedMonthlyCase(ctx,'plus_monthly','active');
 const previous=env.SUBSCRIPTION_CUSTOM_REVIEWS_ENABLED;
 env.SUBSCRIPTION_CUSTOM_REVIEWS_ENABLED='true';
 try{
  const handler=await loadEdge('subscription-fulfillment',ctx);
  for(let i=1;i<=5;i++){
   const r=await call(handler,'POST',{action:'submit_custom',case_id:caseId,
    listing_url:'https://example.com/person/'+i,site_name:'Example Provider'});
   assert.equal(r.status,200,'request '+i+': '+JSON.stringify(r.body));
   assert.equal(r.body.status,'review_needed');
  }
  assert.equal(ctx.data.subscription_custom_requests.length,5);
  const refused=await call(handler,'POST',{action:'submit_custom',case_id:caseId,
    listing_url:'https://example.com/person/6',site_name:'Example Provider'});
  assert.equal(refused.status,409);
  assert.equal(ctx.data.subscription_custom_requests.length,5);
  assert.equal(ctx.refundPosts,0);
 }finally{env.SUBSCRIPTION_CUSTOM_REVIEWS_ENABLED=previous;}
});

test('Basic cannot submit Plus URLs even if the independent review gate is enabled',async()=>{
 const ctx=scene(),caseId=seedMonthlyCase(ctx,'basic_monthly','active');
 const previous=env.SUBSCRIPTION_CUSTOM_REVIEWS_ENABLED;
 env.SUBSCRIPTION_CUSTOM_REVIEWS_ENABLED='true';
 try{
  const handler=await loadEdge('subscription-fulfillment',ctx);
  const result=await call(handler,'POST',{action:'submit_custom',case_id:caseId,
   listing_url:'https://example.com/person/1',site_name:'Example Provider'});
  assert.equal(result.status,403);
  assert.equal(ctx.data.subscription_custom_requests.length,0);
 }finally{env.SUBSCRIPTION_CUSTOM_REVIEWS_ENABLED=previous;}
});

test('staff may not claim a removal without submission and independent verification references',async()=>{
 const ctx=scene(),caseId=seedMonthlyCase(ctx);
 ctx.data.case_administrators.push({user_id:USER});
 ctx.data.subscription_site_tasks.push({id:'00000000-0000-4000-8000-000000000456',
  case_id:caseId,user_id:USER,site_slug:'official-provider',status:'research_needed'});
 const previous=env.SUBSCRIPTION_FULFILLMENT_ENABLED;
 env.SUBSCRIPTION_FULFILLMENT_ENABLED='true';
 try{
  const handler=await loadEdge('subscription-fulfillment',ctx);
  const record_id=ctx.data.subscription_site_tasks[0].id;
  const noProof=await call(handler,'POST',{action:'update_task',case_id:caseId,
   record_id,status:'verified_removed'});
  assert.equal(noProof.status,409);
  const submitted=await call(handler,'POST',{action:'update_task',case_id:caseId,
   record_id,status:'submitted',provider_reference:'Provider receipt 123'});
  assert.equal(submitted.status,200);
  const verification=await call(handler,'POST',{action:'update_task',case_id:caseId,
   record_id,status:'verified_removed',verification_reference:'Independent recheck 456'});
  assert.equal(verification.status,200);
  assert.equal(ctx.data.subscription_site_tasks[0].status,'verified_removed');
  assert.ok(ctx.data.subscription_site_tasks[0].verified_at);
 }finally{env.SUBSCRIPTION_FULFILLMENT_ENABLED=previous;}
});
