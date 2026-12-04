import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {quoteFromJournal,verifyConfirmedChange,verifyPlanChangeInvoice} from "./confirmed-change.mjs";
const respond=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function constantTimeEqual(a:string,b:string){
 if(a.length!==b.length)return false;
 let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
 return diff===0;
}
async function verify(raw:string,header:string,secret:string){
 const fields=header.split(",").map(x=>x.trim().split("="));
 const t=fields.find(x=>x[0]==="t")?.[1];
 const signatures=fields.filter(x=>x[0]==="v1").map(x=>x[1]);
 if(!t||!signatures.length||!Number.isSafeInteger(Number(t))||
    Math.abs(Date.now()/1000-Number(t))>300)return false;
 const text=new TextEncoder();
 const key=await crypto.subtle.importKey("raw",text.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const bytes=new Uint8Array(await crypto.subtle.sign("HMAC",key,text.encode(t+"."+raw)));
 const digest=[...bytes].map(x=>x.toString(16).padStart(2,"0")).join("");
 return signatures.some(s=>constantTimeEqual(s,digest));
}
async function stripeGet(path:string,secret:string){
 const response=await fetch("https://api.stripe.com/v1/"+path,{headers:{Authorization:"Bearer "+secret,"Stripe-Version":"2025-02-24.acacia"},signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw new Error("Stripe lookup failed");
 return response.json();
}
// Email delivery runs asynchronously. A delivery outage must never roll back a Stripe event.
function scheduleBillingNotices(url:string,service:string){
 try{
  if(!url||!service||typeof EdgeRuntime==="undefined")return;
  EdgeRuntime.waitUntil(fetch(url+"/functions/v1/subscription-billing-notifications",{
   method:"POST",headers:{Authorization:"Bearer "+service,"Content-Type":"application/json"},
   body:"{}"
  }).catch(()=>{}));
 }catch{/* Billing reconciliation is the source of truth, not email delivery. */}
}


async function reconcileMonthlyMonitoring(db:any,userId:string,membershipId:string,active:boolean){
  // Disabled by default. Do not queue paid monitoring before operational approval.
  try {
    if(!active){
      // An old cancellation event must never pause a newer verified paid subscription.
      const other=await db.from("customer_memberships").select("id").eq("user_id",userId).eq("status","active").neq("id",membershipId).gt("current_period_end",new Date().toISOString()).limit(1);
      if(other.error)throw new Error("Current membership verification unavailable");
      if(other.data?.length)return;
      await db.from("monitoring_schedules").update({
        enabled:false,subscription_active:false,updated_at:new Date().toISOString()
      }).eq("user_id",userId);
      return;
    }
    if(Deno.env.get("SUBSCRIPTION_MONITORING_ENABLED")!=="true")return;
    const [profile,authorization,existing]=await Promise.all([
      db.from("customer_profiles").select("consent_to_search").eq("user_id",userId).maybeSingle(),
      db.from("subscription_authorizations").select("id").eq("user_id",userId)
       .eq("membership_id",membershipId).is("revoked_at",null).maybeSingle(),
      db.from("monitoring_schedules").select("enabled,subscription_active,next_check_at")
       .eq("user_id",userId).maybeSingle()
    ]);
    if(profile.error||authorization.error||existing.error)throw new Error("Monitoring verification unavailable");
    if(!profile.data?.consent_to_search||!authorization.data)return;
    if(existing.data?.enabled&&existing.data?.subscription_active)return;
    const nextAt=existing.data?.next_check_at&&Date.parse(existing.data.next_check_at)>Date.now()?
      existing.data.next_check_at:new Date(Date.now()+60000).toISOString();
    const record={user_id:userId,enabled:true,subscription_active:true,
       next_check_at:nextAt,updated_at:new Date().toISOString()};
    const {error}=await db.from("monitoring_schedules").upsert(record,{onConflict:"user_id"});
    if(error)throw error;
  }catch(err){console.error("subscription_monitoring_sync_failed",String((err as Error)?.message||"unknown"));}
}

Deno.serve(async request=>{
 if(request.method!=="POST")return respond({error:"Method not allowed"},405);
 const signing=Deno.env.get("STRIPE_SUBSCRIPTION_WEBHOOK_SECRET");
 const secret=Deno.env.get("STRIPE_SECRET_KEY");
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const basic=Deno.env.get("STRIPE_BASIC_MONTHLY_PRICE_ID");
 const plus=Deno.env.get("STRIPE_PLUS_MONTHLY_PRICE_ID");
 if(url!=="https://axplxnnqsdfxtvgcgvnj.supabase.co"||!secret?.startsWith("sk_test_")||!signing?.startsWith("whsec_")||!service||!basic||!plus||Deno.env.get("SUBSCRIPTION_LIVE_APPROVED")==="true"||Deno.env.get("SUBSCRIPTION_CHECKOUT_ENABLED")==="true")
  return respond({error:"Subscription webhook not configured"},503);
 const raw=await request.text();
 if(raw.length>200000)return respond({error:"Payload too large"},413);
 if(!await verify(raw,request.headers.get("stripe-signature")||"",signing))
  return respond({error:"Invalid Stripe signature"},400);
 let event:any;try{event=JSON.parse(raw)}catch{return respond({error:"Invalid event"},400)}
 if(event?.livemode!==false)return respond({error:"Sandbox events only"},400);
 if(event.api_version!=="2025-02-24.acacia")return respond({error:"Unsupported snapshot version"},400);
 if(typeof event?.id!=="string"||!event.id.startsWith("evt_"))return respond({error:"Invalid event ID"},400);
 const supported=["checkout.session.completed","invoice.paid","invoice.payment_failed",
  "customer.subscription.created","customer.subscription.updated","customer.subscription.deleted",
  "refund.created","refund.updated","refund.failed"];
 if(!supported.includes(event.type))return respond({received:true,ignored:true});
 const db=createClient(url,service,{auth:{persistSession:false}});
 const {data:done,error:doneError}=await db.from("subscription_billing_events")
   .select("stripe_event_id").eq("stripe_event_id",event.id).maybeSingle();
 if(doneError)return respond({error:"Unable to check event history"},503);
 if(done)return respond({received:true,duplicate:true});
 // Refunds may be asynchronous. Always retrieve the current Stripe refund state
 // before changing a customer's payment record (events can arrive out of order).
 if(["refund.created","refund.updated","refund.failed"].includes(event.type)){
  const object=event.data?.object;
  if(object?.object!=="refund"||typeof object.id!=="string"||
     !/^re_[A-Za-z0-9]+$/.test(object.id))
   return respond({received:true,ignored:true});
  try{
   const refund:any=await stripeGet("refunds/"+encodeURIComponent(object.id),secret);
   const invoiceId=refund.metadata?.invoice_id,subId=refund.metadata?.subscription_id;
   if(!/^in_[A-Za-z0-9]+$/.test(String(invoiceId))||
      !/^sub_[A-Za-z0-9]+$/.test(String(subId)))
    return respond({received:true,ignored:true});
   const {data:record,error:recordError}=await db.from("subscription_refund_requests")
    .select("id,user_id,stripe_subscription_id,stripe_refund_id")
    .eq("stripe_invoice_id",invoiceId).maybeSingle();
   if(recordError)return respond({error:"Refund lookup failed"},503);
   if(!record||record.stripe_subscription_id!==subId||
      (record.stripe_refund_id&&record.stripe_refund_id!==refund.id))
    return respond({received:true,ignored:true});
   const state=refund.status==="succeeded"?"succeeded":
     refund.status==="pending"?"submitted":"review_required";
   const {error:updateError}=await db.from("subscription_refund_requests")
     .update({status:state,stripe_refund_id:refund.id,updated_at:new Date().toISOString()})
     .eq("id",record.id).eq("user_id",record.user_id);
   if(updateError)return respond({error:"Could not reconcile refund status"},503);
   const {error:receiptError}=await db.from("subscription_billing_events")
    .insert({stripe_event_id:event.id,event_type:event.type,subscription_id:subId});
   if(receiptError&&receiptError.code!=="23505")
    return respond({error:"Could not record refund event"},503);
   // Staging: outbound billing notification disabled.
   return respond({received:true,refund_status:state});
  }catch{return respond({error:"Refund reconciliation temporarily unavailable"},503);}
 }
 let subscriptionId:string|null=null;
 let checkoutSession:string|null=null;
 const object=event.data?.object||{};
 if(event.type==="checkout.session.completed"){
  if(object.object!=="checkout.session"||object.mode!=="subscription"||typeof object.subscription!=="string")
   return respond({received:true,ignored:true});
  subscriptionId=object.subscription;checkoutSession=object.id;
 }else if(event.type.startsWith("customer.subscription.")){
  if(object.object!=="subscription")return respond({received:true,ignored:true});
  subscriptionId=object.id;
 }else{
  if(object.object!=="invoice")return respond({received:true,ignored:true});
  subscriptionId=typeof object.subscription==="string"?object.subscription:
   (typeof object.parent?.subscription_details?.subscription==="string"?
     object.parent.subscription_details.subscription:null);
 }
 if(!subscriptionId||!/^sub_[A-Za-z0-9]+$/.test(subscriptionId))
  return respond({received:true,ignored:true});
 try{
  // Always retrieve the latest state. Webhook events may arrive out of order.
  const sub:any=await stripeGet("subscriptions/"+encodeURIComponent(subscriptionId)+"?expand%5B%5D=latest_invoice",secret);
  if(sub.livemode!==false)return respond({error:"Sandbox subscription required"},409);
  const userId=String(sub.metadata?.user_id||"");
  if(!uuid.test(userId))return respond({received:true,ignored:true});
  const items=sub.items?.data||[];
  if(items.length!==1||items[0].quantity!==1)return respond({error:"Unsupported subscription items"},409);
  const priceId=items[0]?.price?.id;
  const plan=priceId===basic?"basic_monthly":priceId===plus?"plus_monthly":null;
  if(!plan||sub.metadata?.plan_code!==plan)return respond({error:"Subscription plan mismatch"},409);
  const {data:existing,error:existingError}=await db.from("customer_memberships")
    .select("id,user_id,plan_code,status,updated_at,stripe_customer_id,stripe_subscription_id,stripe_checkout_session_id")
    .eq("stripe_subscription_id",subscriptionId).maybeSingle();
  if(existingError)return respond({error:"Membership lookup failed"},503);
  if(existing&&existing.user_id!==userId)return respond({error:"Membership ownership mismatch"},409);
  if(existing?.stripe_customer_id&&existing.stripe_customer_id!==sub.customer)return respond({error:"Stripe customer mismatch"},409);
  // Never let an unconfirmed Stripe price update overwrite the database plan.
  // The exact, signed quote and paid proration invoice must be reconciled atomically.
  if(existing&&existing.plan_code!==plan){
   if(!["33abdba2-1d4a-4a06-bf4e-521c878007c8","7f4eeec2-a95a-4d72-9b61-d08e4d5d7398"].includes(userId)||!uuid.test(String(sub.metadata?.plan_change_request_id||"")))return respond({error:"Unconfirmed plan change"},409);
   const j=await db.from("staging_plan_change_journal").select("*").eq("id",sub.metadata.plan_change_request_id).eq("user_id",userId).eq("membership_id",existing.id).maybeSingle();
   if(j.error||!j.data||!["applying","review_required","applied"].includes(j.data.state)||j.data.old_plan!==existing.plan_code||j.data.new_plan!==plan)return respond({error:"Plan change journal not verified"},409);
   const q=quoteFromJournal(j.data);
   const checked=verifyConfirmedChange({quote:q,result:sub,targetPriceId:priceId});
   verifyPlanChangeInvoice(q,sub.latest_invoice);
   const done=await db.rpc("staging_complete_plan_change",{p_user:userId,p_request:q.requestId,p_subscription:checked.subscriptionId,p_invoice:checked.invoiceId,p_target:checked.plan});
   if(done.error||done.data?.applied!==true)return respond({error:"Plan reconciliation pending"},503);
   const receipt=await db.from("subscription_billing_events").insert({stripe_event_id:event.id,event_type:event.type,subscription_id:subscriptionId});
   if(receipt.error&&receipt.error.code!=="23505")return respond({error:"Could not record plan event"},503);
   return respond({received:true,plan_reconciled:true});
  }
  if(existing){
   const pending=await db.from("staging_plan_change_journal").select("id").eq("user_id",userId).eq("membership_id",existing.id).in("state",["applying","review_required"]).limit(1);
   if(pending.error||pending.data?.length)return respond({error:"Plan reconciliation pending"},503);
  }
  const {data:attempt,error:attemptError}=await db.from("subscription_checkout_attempts")
    .select("plan_code,stripe_session_id,stripe_customer_id").eq("user_id",userId).maybeSingle();
  if(attemptError)return respond({error:"Session lookup failed"},503);
  if(!existing){
   if(!attempt||attempt.plan_code!==plan)return respond({error:"Checkout not linked to account"},409);
   const session:any=await stripeGet("checkout/sessions/"+encodeURIComponent(attempt.stripe_session_id),secret);
   if(session.subscription!==subscriptionId||session.client_reference_id!==userId||
      session.metadata?.plan_code!==plan||session.metadata?.user_id!==userId||
      session.mode!=="subscription"||session.status!=="complete")
     return respond({error:"Checkout verification pending"},503);
   checkoutSession=session.id;
  }
  if(existing?.stripe_customer_id&&existing.stripe_customer_id!==sub.customer)
   return respond({error:"Stripe customer mismatch"},409);
  const invoice:any=sub.latest_invoice;
  const paidInvoice=invoice&&typeof invoice==="object"&&invoice.status==="paid"&&invoice.paid===true&&invoice.livemode===false&&invoice.customer===sub.customer&&(invoice.subscription===subscriptionId||invoice.parent?.subscription_details?.subscription===subscriptionId);
  let status=String(sub.status);
  if(!["incomplete","trialing","active","past_due","unpaid","canceled"].includes(status))
   status="incomplete";
  // Never grant access for trials, unpaid invoices, or unverified payment.
  if((status==="active"||status==="trialing")&&!paidInvoice)status="incomplete";
  if(status==="trialing")status="incomplete"; // No free trial is offered.
  const periodEnd=Number(sub.current_period_end||items[0]?.current_period_end);
  const expiry=Number.isFinite(periodEnd)&&periodEnd>0?new Date(periodEnd*1000).toISOString():null;
  const fields={
   user_id:userId,plan_code:plan,status,stripe_customer_id:String(sub.customer),
   stripe_subscription_id:subscriptionId,
   stripe_checkout_session_id:checkoutSession||existing?.stripe_checkout_session_id||attempt?.stripe_session_id,
   current_period_end:expiry,cancel_at_period_end:Boolean(sub.cancel_at_period_end),
   canceled_at:sub.canceled_at?new Date(sub.canceled_at*1000).toISOString():null,
   updated_at:new Date().toISOString()
  };
  if(existing){
   // An older same-plan event must not overwrite a completed change. Update
   // only the observed row/version and never change its price entitlement.
   const {plan_code:ignoredPlan,...patch}=fields;
   const updated=await db.from("customer_memberships").update(patch).eq("id",existing.id).eq("user_id",userId).eq("plan_code",existing.plan_code).eq("updated_at",existing.updated_at).select("id").maybeSingle();
   if(updated.error||!updated.data)return respond({error:"Membership changed during reconciliation"},503);
  }else{
   const inserted=await db.from("customer_memberships").insert(fields);
   if(inserted.error)return respond({error:"Could not reconcile membership"},503);
  }

  const {data:monitorMembership,error:monitorMembershipError}=await db.from("customer_memberships")
    .select("id").eq("stripe_subscription_id",subscriptionId).eq("user_id",userId).maybeSingle();
  if(!monitorMembershipError&&monitorMembership?.id){
    await reconcileMonthlyMonitoring(db,userId,monitorMembership.id,status==="active");
  }
  // A failed renewal suspends paid work through membership status, not case cancellation.
  // Preserve the original authorized case for recovery after verified payment.
  // Only terminal cancellation closes the case.
  if(status==="canceled"){
   const {data:member,error:memberLookupError}=await db.from("customer_memberships")
     .select("id").eq("stripe_subscription_id",subscriptionId).eq("user_id",userId).maybeSingle();
   if(memberLookupError||!member)return respond({error:"Cannot verify canceled case ownership"},503);
   const {error:caseError}=await db.from("subscription_cases")
     .update({status:"canceled",updated_at:new Date().toISOString()})
     .eq("membership_id",member.id).eq("user_id",userId)
     .in("status",["active","awaiting_review"]);
   if(caseError)return respond({error:"Could not pause canceled subscription case"},503);
  }
  const {error:receiptError}=await db.from("subscription_billing_events")
    .insert({stripe_event_id:event.id,event_type:event.type,subscription_id:subscriptionId});
  if(receiptError){
   if(receiptError.code==="23505")return respond({received:true,duplicate:true});
   return respond({error:"Could not record billing event"},503);
  }
  // Staging: outbound billing notification disabled.
  return respond({received:true});
 }catch{return respond({error:"Billing reconciliation temporarily unavailable"},503);}
});
