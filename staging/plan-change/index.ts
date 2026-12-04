// STAGING ONLY. Quote and explicitly confirmed plan change for exact fictional accounts.
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {buildConfirmedChange,verifyConfirmedChange,verifyPlanChangeInvoice,quoteFromJournal} from "./confirmed-change.mjs";
const PROJECT="https://axplxnnqsdfxtvgcgvnj.supabase.co";
const headers={"Access-Control-Allow-Origin":"null","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS","Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
const plans={basic_monthly:{cents:1299,price:"price_1UiTIH2HuTlbtd8V8qHWCR4G"},plus_monthly:{cents:1999,price:"price_1UiTIs2HuTlbtd8Vr0Ax3z1j"}};
const open=["active","trialing","past_due","unpaid","incomplete"];
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),key=Deno.env.get("STRIPE_SECRET_KEY")||"";
 if(url!==PROJECT||!anon||!service||!key.startsWith("sk_test_")||Deno.env.get("SUBSCRIPTION_LIVE_APPROVED")==="true"||Deno.env.get("SUBSCRIPTION_CHECKOUT_ENABLED")==="true"||Deno.env.get("STRIPE_BASIC_MONTHLY_PRICE_ID")!==plans.basic_monthly.price||Deno.env.get("STRIPE_PLUS_MONTHLY_PRICE_ID")!==plans.plus_monthly.price)return reply({error:"Staging only"},503);
 const token=req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
 if(!token)return reply({error:"Sign in required"},401);
 try{
 const {data:{user},error}=await createClient(url,anon,{auth:{persistSession:false}}).auth.getUser(token);
 if(error||!user||user.is_anonymous||!user.email_confirmed_at||!((user.id==="33abdba2-1d4a-4a06-bf4e-521c878007c8"&&user.email==="test.basic@example.com")||(user.id==="7f4eeec2-a95a-4d72-9b61-d08e4d5d7398"&&user.email==="test.plus@example.com")))return reply({error:"Fictional test account required"},403);
 const raw=await req.text();if(raw.length>512)return reply({error:"Invalid request"},400);
 let input:any;try{input=JSON.parse(raw)}catch{return reply({error:"Invalid request"},400)}
 const confirmationKeys=["action","target_plan","request_id","accepted","monthly_cents","amount_due_cents","proration_cents","consent_version"];
 const isConfirm=input?.action==="confirm",isQuote=input?.action==="quote";
 if(!["preview","quote","confirm"].includes(input?.action)||!["basic_monthly","plus_monthly"].includes(input.target_plan)||Object.keys(input).some(k=>!(isConfirm?confirmationKeys:["action","target_plan"]).includes(k)))return reply({error:"Invalid plan action"},400);
 if(isConfirm&&(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.request_id)||input.accepted!==true||input.consent_version!=="plan-change-v1"||![input.monthly_cents,input.amount_due_cents,input.proration_cents].every(Number.isSafeInteger)))return reply({error:"Explicit matching confirmation required"},400);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const allow=await db.from("staging_phase2_allowed_users").select("user_id").eq("user_id",user.id).maybeSingle();
 if(allow.error||!allow.data)return reply({error:"Fictional test account required"},403);
 let saved:any=null;
 if(isConfirm){
  const j=await db.from("staging_plan_change_journal").select("*").eq("id",input.request_id).eq("user_id",user.id).maybeSingle();
  if(j.error||!j.data)return reply({error:"Quote not found"},409);
  saved=j.data;
  if(saved.new_plan!==input.target_plan||saved.target_monthly_cents!==input.monthly_cents||saved.amount_due_cents!==input.amount_due_cents||saved.proration_cents!==input.proration_cents)return reply({error:"Quote confirmation mismatch"},409);
  if(saved.state==="applied")return reply({sandbox:true,applied:true,duplicate:true,plan_code:saved.new_plan});
  if(["applying","review_required"].includes(saved.state))return reply({sandbox:true,applied:false,review_required:true,message:"Previous change is unresolved. Do not submit again."},409);
  if(saved.state!=="quoted"||Date.parse(saved.expires_at)<=Date.now())return reply({error:"Quote expired. Request a fresh quote."},409);
 }
 const members=await db.from("customer_memberships").select("id,user_id,plan_code,status,stripe_subscription_id,stripe_customer_id,current_period_end").eq("user_id",user.id).in("status",open);
 if(members.error)return reply({error:"Membership verification unavailable"},503);
 const m=members.data?.[0];
 if(members.data?.length!==1||!m||m.status!=="active"||!(m.plan_code in plans)||m.plan_code===input.target_plan||!(Date.parse(m.current_period_end)>Date.now())||!/^sub_[A-Za-z0-9]+$/.test(m.stripe_subscription_id)||!/^cus_[A-Za-z0-9]+$/.test(m.stripe_customer_id))return reply({error:"One active paid subscription and a different plan are required"},409);
 const from=plans[m.plan_code as keyof typeof plans],to=plans[input.target_plan as keyof typeof plans];
 async function stripe(path:string,body?:URLSearchParams,idempotencyKey?:string){
  const res=await fetch("https://api.stripe.com/v1/"+path,{method:body?"POST":"GET",headers:{Authorization:"Bearer "+key,"Stripe-Version":"2025-02-24.acacia",...(body?{"Content-Type":"application/x-www-form-urlencoded"}:{}),...(idempotencyKey?{"Idempotency-Key":idempotencyKey}:{})},...(body?{body}:{}),signal:AbortSignal.timeout(12000)});
  if(!res.ok)throw Object.assign(Error("Stripe request unsuccessful"),{status:res.status});return await res.json();
 }
 const s=await stripe("subscriptions/"+encodeURIComponent(m.stripe_subscription_id)+"?expand%5B%5D=latest_invoice");
 const item=s.items?.data?.[0],now=Math.floor(Date.now()/1000),quotedAt=isConfirm?Date.parse(saved.quoted_at)/1000:now;
 if(s.livemode!==false||s.id!==m.stripe_subscription_id||s.customer!==m.stripe_customer_id||s.metadata?.user_id!==user.id||s.metadata?.plan_code!==m.plan_code||s.status!=="active"||s.cancel_at_period_end||s.pending_update||s.schedule||s.test_clock||s.collection_method!=="charge_automatically"||s.latest_invoice?.status!=="paid"||s.latest_invoice?.paid!==true||s.items?.data?.length!==1||item?.price?.id!==from.price||item?.price?.unit_amount!==from.cents||item?.quantity!==1||!/^si_[A-Za-z0-9]+$/.test(item.id)||!Number.isSafeInteger(s.current_period_start)||!Number.isSafeInteger(s.current_period_end)||now<s.current_period_start||now>=s.current_period_end)return reply({error:"Stripe subscription needs review before a plan change"},409);
 const price=await stripe("prices/"+encodeURIComponent(to.price));
 if(price.livemode!==false||price.id!==to.price||!price.active||price.currency!=="usd"||price.unit_amount!==to.cents||price.recurring?.interval!=="month"||price.recurring?.interval_count!==1)return reply({error:"Plan price verification failed"},503);
 const invoice=await stripe("invoices/create_preview",new URLSearchParams({customer:m.stripe_customer_id,subscription:m.stripe_subscription_id,"subscription_details[items][0][id]":item.id,"subscription_details[items][0][price]":to.price,"subscription_details[items][0][quantity]":"1","subscription_details[proration_behavior]":"always_invoice","subscription_details[proration_date]":String(quotedAt)}));
 if(invoice.livemode!==false||invoice.customer!==m.stripe_customer_id||invoice.currency!=="usd"||invoice.lines?.has_more!==false||!Array.isArray(invoice.lines?.data)||!Number.isSafeInteger(invoice.amount_due))return reply({error:"Invoice preview could not be verified"},503);
 const lines=invoice.lines.data.filter((l:any)=>l.proration===true&&l.period?.start===quotedAt);
 if(!lines.length||lines.some((l:any)=>!Number.isSafeInteger(l.amount)||l.currency!=="usd"))return reply({error:"Proration lines unavailable"},503);
 const adjustment=lines.reduce((sum:number,l:any)=>sum+l.amount,0);
 if(!Number.isSafeInteger(adjustment))return reply({error:"Invalid proration"},503);
 if(isConfirm){
  if(saved.membership_id!==m.id||saved.proration_cents!==adjustment||saved.amount_due_cents!==invoice.amount_due)return reply({error:"Billing estimate changed. Request a fresh quote."},409);
  const q=quoteFromJournal(saved);
  let mutation:any;
  try{
   mutation=buildConfirmedChange({quote:q,confirmation:{requestId:input.request_id,accepted:input.accepted,targetPlan:input.target_plan,monthlyCents:input.monthly_cents,amountDue:input.amount_due_cents,proration:input.proration_cents,consentVersion:input.consent_version},membership:m,stripe:s,prices:{[m.plan_code]:item.price,[input.target_plan]:price},now});
  }catch{return reply({error:"Subscription or quote changed. Request a fresh quote."},409);}
  const claim=await db.rpc("staging_claim_plan_change",{p_user:user.id,p_request:saved.id,p_target:input.target_plan,p_monthly:input.monthly_cents,p_due:input.amount_due_cents,p_proration:input.proration_cents,p_accepted:true});
  if(claim.error||claim.data?.state!=="applying")return reply({error:"Plan change already claimed or blocked"},409);
  // A failure after this point is ambiguous until remote evidence is verified.
  // Never repeat the write with a new idempotency key or unlock paid services on a guess.
  try{
   const result=await stripe(mutation.path,mutation.body,mutation.idempotencyKey);
   const checked=verifyConfirmedChange({quote:q,result,targetPriceId:price.id});
   verifyPlanChangeInvoice(q,result.latest_invoice);
   const completed=await db.rpc("staging_complete_plan_change",{p_user:user.id,p_request:saved.id,p_subscription:checked.subscriptionId,p_invoice:checked.invoiceId,p_target:checked.plan});
   if(completed.error||completed.data?.applied!==true)throw Error("Reconciliation incomplete");
   return reply({sandbox:true,applied:true,plan_code:checked.plan});
  }catch(e){
   let declined=false;
   if((e as any)?.status===402){
    try{
     const remote=await stripe("subscriptions/"+encodeURIComponent(q.subscriptionId)+"?expand%5B%5D=latest_invoice");
     const ri=remote.items?.data?.[0];
     declined=remote.livemode===false&&remote.id===q.subscriptionId&&remote.customer===q.customerId&&remote.metadata?.user_id===q.userId&&remote.metadata?.plan_code===q.from&&remote.status==="active"&&!remote.pending_update&&!remote.cancel_at_period_end&&remote.current_period_end===q.periodEnd&&remote.items?.data?.length===1&&ri?.id===q.itemId&&ri.price?.id===from.price&&ri.quantity===1&&remote.latest_invoice?.id===q.invoiceId&&remote.latest_invoice?.paid===true&&remote.latest_invoice?.status==="paid";
    }catch{/* Ambiguous; leave for reconciliation. */}
   }
   const state=declined?"declined":"review_required";
   const marked=await db.from("staging_plan_change_journal").update({state}).eq("id",saved.id).eq("user_id",user.id).eq("state","applying").select("state").maybeSingle();
   if(marked.error||!marked.data)return reply({sandbox:true,applied:false,review_required:true,message:"Check current membership before retrying."},409);
   return reply({sandbox:true,applied:false,review_required:!declined,message:declined?"Payment declined. Original plan retained.":"Change requires verification. Do not submit again."},declined?402:409);
  }
 }
 let requestId=null,expiresAt=null;
 if(isQuote){
  const savedQuote=await db.rpc("staging_save_plan_quote",{p_user:user.id,p_membership:m.id,p_target:input.target_plan,p_item:item.id,p_invoice:s.latest_invoice.id,p_start:new Date(s.current_period_start*1000).toISOString(),p_end:new Date(s.current_period_end*1000).toISOString(),p_quoted:new Date(now*1000).toISOString(),p_due:invoice.amount_due,p_proration:adjustment});
  if(savedQuote.error||savedQuote.data?.state!=="quoted")return reply({error:"A plan quote could not be saved. Check active case or unresolved billing."},409);
  requestId=savedQuote.data.id;expiresAt=savedQuote.data.expires_at;
 }
 return reply({sandbox:true,preview_only:true,request_id:requestId,expires_at:expiresAt,current_plan:m.plan_code,target_plan:input.target_plan,current_monthly_cents:from.cents,target_monthly_cents:to.cents,proration_cents:adjustment,preview_invoice_amount_due_cents:invoice.amount_due,currency:"usd",quoted_at:new Date(now*1000).toISOString(),period_end:new Date(s.current_period_end*1000).toISOString(),message:"Estimate only. No subscription, invoice, credit or payment was created or changed."});
 }catch{return reply({error:"Plan preview temporarily unavailable"},503);}
});
