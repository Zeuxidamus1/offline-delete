import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {refundDecision,mostRecentPaidInvoice} from "./refund-policy.mjs";
const cors={"Access-Control-Allow-Origin":"https://privacyducks.com","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"GET,POST,OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
async function stripe(path:string,key:string,method:"GET"|"POST"|"DELETE"="GET",body?:URLSearchParams,idem?:string){
 const res=await fetch("https://api.stripe.com/v1/"+path,{method,headers:{
  Authorization:"Bearer "+key,...(body?{"Content-Type":"application/x-www-form-urlencoded"}:{}),
  ...(idem?{"Idempotency-Key":idem}:{})},body});
 if(!res.ok)throw new Error("Stripe request failed ("+res.status+")");
 return await res.json();
}
const resultMessage=(status:string)=>status==="succeeded"?
 "Your subscription is canceled. Your refund was confirmed by Stripe.":
 status==="submitted"?"Your subscription is canceled. Your refund is processing.":
 "Your subscription is canceled. Your eligible refund needs support review. Email support@privacyducks.com.";
function scheduleBillingNotices(url:string,service:string){
 try{
  if(!url||!service||typeof EdgeRuntime==="undefined")return;
  EdgeRuntime.waitUntil(fetch(url+"/functions/v1/subscription-billing-notifications",{
   method:"POST",headers:{Authorization:"Bearer "+service,"Content-Type":"application/json"},
   body:"{}"
  }).catch(()=>{}));
 }catch{/* Never fail a cancellation because email delivery is unavailable. */}
}

Deno.serve(async request=>{
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(!["GET","POST"].includes(request.method))return reply({error:"Method not allowed"},405);
 const ready=Deno.env.get("SUBSCRIPTION_CANCELLATION_ENABLED")==="true"&&
  Boolean(Deno.env.get("STRIPE_SECRET_KEY"));
 if(request.method==="GET")return reply({ready});
 if(!ready)return reply({error:"Cancellation and refund processing is not open yet. Contact support@privacyducks.com."},503);
 const key=Deno.env.get("STRIPE_SECRET_KEY")||"";
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!key||!url||!anon||!service)return reply({error:"Billing is temporarily unavailable"},503);
 const token=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 if(!token)return reply({error:"Sign in required"},401);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error:authErr}=await auth.auth.getUser(token);
 if(authErr||!user||user.is_anonymous)return reply({error:"Sign in required"},401);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const final=(body:Record<string,unknown>,status=200)=>{
  if(body.canceled===true)scheduleBillingNotices(url,service);
  return reply(body,status);
 };
 const {data:members,error:memberErr}=await db.from("customer_memberships")
  .select("id,user_id,stripe_subscription_id,stripe_customer_id,status")
  .eq("user_id",user.id).order("created_at",{ascending:false});
 if(memberErr)return reply({error:"Could not verify your subscription"},503);
 // Also allow canceled subscriptions: a Stripe Portal cancellation must not forfeit an eligible refund.
 const membership=(members||[]).find((m:any)=>m.stripe_subscription_id&&
  ["active","trialing","past_due","unpaid","incomplete"].includes(m.status))||
  (members||[]).find((m:any)=>m.stripe_subscription_id&&m.status==="canceled");
 if(!membership)return reply({error:"No subscription found"},404);
 const subId=membership.stripe_subscription_id as string;
 try{
  const sub:any=await stripe("subscriptions/"+encodeURIComponent(subId),key);
  if(sub.metadata?.user_id!==user.id||sub.customer!==membership.stripe_customer_id||
     Boolean(sub.livemode)!==key.startsWith("sk_live_"))
   return reply({error:"Subscription account mismatch"},409);
  const alreadyCanceled=sub.status==="canceled";
  let now=Math.floor(Date.now()/1000);
  let simulatedClock=false;
  // Test clocks move Stripe's invoice timestamps, but not our server's wall clock.
  // Honor Stripe's verified frozen_time only when using a test API key.
  if(key.startsWith("sk_test_")&&sub.test_clock){
   if(typeof sub.test_clock!=="string"||!/^clock_[A-Za-z0-9]+$/.test(sub.test_clock))
    return reply({error:"Invalid subscription test clock"},409);
   const clock:any=await stripe("test_helpers/test_clocks/"+encodeURIComponent(sub.test_clock),key);
   if(clock.id!==sub.test_clock||!Number.isSafeInteger(clock.frozen_time)||clock.frozen_time<=0||
      clock.status!=="ready")
    return reply({error:"Subscription test clock is not ready"},503);
   now=clock.frozen_time;
   simulatedClock=true;
  }
  // Stripe records canceled_at when customers request cancellation at the period end.
  const priorCancel=(alreadyCanceled||sub.cancel_at_period_end)&&
    Number.isSafeInteger(sub.canceled_at)&&sub.canceled_at>0&&sub.canceled_at<=now?
    sub.canceled_at:null;
  const invoices:any=await stripe("invoices?subscription="+encodeURIComponent(subId)+"&limit=100",key);
  if(!Array.isArray(invoices.data)||invoices.has_more===true)
   return reply({error:"Unable to verify your complete billing history. Contact support@privacyducks.com."},503);
  const latest=mostRecentPaidInvoice(invoices.data,subId);
  // A short calendar month can generate an initial and renewal payment within
  // the first 30 days. Both may qualify. Never silently refund only one.
  const overlapping=invoices.data.filter((inv:any)=>inv.id!==latest?.id&&
    (inv.subscription===subId||inv.parent?.subscription_details?.subscription===subId)&&
    refundDecision(inv,now,priorCancel).eligible);
  if(overlapping.length){
   const candidates=[latest,...overlapping].filter(Boolean);
   for(const inv of candidates){
    const decision=refundDecision(inv,now,priorCancel);
    if(!decision.eligible||!decision.paidAt)continue;
    const {error:recordError}=await db.from("subscription_refund_requests")
      .upsert({user_id:user.id,stripe_subscription_id:subId,stripe_invoice_id:inv.id,
        eligibility:decision.category,status:"review_required",
        charge_timestamp:new Date(decision.paidAt*1000).toISOString()},
        {onConflict:"stripe_invoice_id",ignoreDuplicates:true});
    if(recordError)return reply({error:"Unable to preserve all refund requests. Contact support@privacyducks.com."},503);
   }
   if(!alreadyCanceled)
    await stripe("subscriptions/"+encodeURIComponent(subId),key,"DELETE",
      new URLSearchParams({invoice_now:"false",prorate:"false"}),"pd-cancel-v1-"+subId);
   return final({canceled:true,refund_status:"review_required",
    message:"Multiple recent payments may qualify for refunds. Your subscription is canceled and all eligible charges are queued for support review."});
  }
  const {data:existing,error:lookupError}=latest?
   await db.from("subscription_refund_requests")
    .select("user_id,stripe_subscription_id,stripe_invoice_id,stripe_refund_id,eligibility,status,requested_at")
    .eq("stripe_invoice_id",latest.id).maybeSingle():
   {data:null,error:null};
  if(lookupError)return reply({error:"Unable to verify refund status"},503);
  if(existing&&(existing.user_id!==user.id||existing.stripe_subscription_id!==subId))
   return reply({error:"Refund ownership mismatch"},409);
  const earlier=existing?.requested_at?Math.floor(new Date(existing.requested_at).getTime()/1000):null;
  const recordedAt=[priorCancel,earlier].filter((v):v is number=>typeof v==="number"&&v>0)
   .sort((a,b)=>a-b)[0]||null;
  const choice=refundDecision(latest,now,recordedAt);
  // Never trust a saved success label without checking the current Stripe refund.
  // A delayed refund failure may have occurred since our last webhook update.
  // Completed or pending refunds are reconciled, never attempted a second time.
  if(existing?.stripe_refund_id){
   try{
    const remote:any=await stripe("refunds/"+encodeURIComponent(existing.stripe_refund_id),key);
    if(remote.id!==existing.stripe_refund_id)return reply({error:"Refund verification failed"},503);
    const state=remote.status==="succeeded"?"succeeded":
      remote.status==="pending"?"submitted":"review_required";
    const {error:refreshError}=await db.from("subscription_refund_requests")
      .update({status:state,updated_at:new Date().toISOString()})
      .eq("stripe_invoice_id",latest.id).eq("user_id",user.id);
    if(refreshError)return final({canceled:alreadyCanceled,refund_status:"review_required",
      message:"Billing status needs review. Contact support@privacyducks.com."});
    return final({canceled:alreadyCanceled||Boolean(sub.cancel_at_period_end),
      refund_status:state,message:resultMessage(state)});
   }catch{
    return final({canceled:alreadyCanceled,refund_status:"review_required",
      message:"Billing status could not be verified. Contact support@privacyducks.com."});
   }
  }
  if(!choice.eligible){
   if(!alreadyCanceled&&!sub.cancel_at_period_end){
    await stripe("subscriptions/"+encodeURIComponent(subId),key,"POST",
     new URLSearchParams({cancel_at_period_end:"true"}),"pd-cancel-at-end-v1-"+subId);
   }
   return final({canceled:true,refund_status:latest?"not_eligible":"review_required",
    message:latest?
     "Future renewals are canceled. Your last payment is outside the standard refund window. Service normally remains active until the paid period ends.":
     "Future renewals are canceled. We could not verify a paid invoice; contact support@privacyducks.com if a payment was taken."});
  }
  if(!latest||!choice.paidAt)return reply({error:"Unable to verify paid invoice"},503);
  // Save an immutable eligible request time before making an irreversible Stripe cancellation.
  if(!existing){
   const row:any={
    user_id:user.id,stripe_subscription_id:subId,stripe_invoice_id:latest.id,
    stripe_payment_intent_id:null,eligibility:choice.category,status:"pending",
    charge_timestamp:new Date(choice.paidAt*1000).toISOString()
   };
   if(simulatedClock)row.requested_at=new Date(now*1000).toISOString();
   const {error:insertError}=await db.from("subscription_refund_requests").insert(row);
   if(insertError&&insertError.code!=="23505")
    return reply({error:"Unable to record your refund request. Contact support@privacyducks.com."},503);
  }
  if(!alreadyCanceled){
   await stripe("subscriptions/"+encodeURIComponent(subId),key,"DELETE",
    new URLSearchParams({invoice_now:"false",prorate:"false"}),"pd-cancel-v1-"+subId);
  }
  const manual=async(message:string)=>{
   await db.from("subscription_refund_requests").update({status:"review_required",updated_at:new Date().toISOString()})
     .eq("stripe_invoice_id",latest.id).eq("user_id",user.id).is("stripe_refund_id",null);
   return final({canceled:true,refund_status:"review_required",message});
  };
  if(Deno.env.get("SUBSCRIPTION_AUTO_REFUNDS_ENABLED")!=="true")
   return manual("Your subscription is canceled. Your eligible refund has been recorded for support processing.");
  let paymentIntent:string|null=typeof latest.payment_intent==="string"?latest.payment_intent:null;
  try{
   if(!paymentIntent){
    const invoicePayments:any=await stripe("invoice_payments?invoice="+encodeURIComponent(latest.id)+"&limit=20",key);
    const payments=(invoicePayments.data||[]).filter((p:any)=>p.status==="paid"&&p.payment?.type==="payment_intent");
    if(invoicePayments.has_more||payments.length!==1||typeof payments[0].payment?.payment_intent!=="string")
     return manual("Your subscription is canceled. Payment details require support review before your refund.");
    paymentIntent=payments[0].payment.payment_intent;
   }
   const pi:any=await stripe("payment_intents/"+encodeURIComponent(paymentIntent!),key);
   if(pi.customer!==sub.customer||pi.status!=="succeeded"||
      !/^ch_[A-Za-z0-9]+$/.test(String(pi.latest_charge||"")))
    return manual("Your subscription is canceled. The payment requires support review.");
   const charge:any=await stripe("charges/"+encodeURIComponent(pi.latest_charge),key);
   if(charge.customer!==sub.customer||charge.payment_intent!==paymentIntent||
      charge.paid!==true||charge.refunded===true||charge.amount_refunded!==0||
      charge.amount<=0||charge.currency!=="usd"||charge.amount!==latest.amount_paid||
      !Number.isSafeInteger(charge.created))
    return manual("Your subscription is canceled. A payment verification check requires support review.");
   // Final boundary test uses the real charge timestamp, not merely the invoice paid timestamp.
   const finalDecision=refundDecision({
     ...latest,status_transitions:{paid_at:charge.created}
    },now,recordedAt);
   if(!finalDecision.eligible)
    return manual("Your subscription is canceled. Refund timing requires support review.");
   const refund:any=await stripe("refunds",key,"POST",
    new URLSearchParams({charge:charge.id,amount:String(charge.amount),reason:"requested_by_customer",
      "metadata[subscription_id]":subId,"metadata[invoice_id]":latest.id}),
    "pd-guarantee-v1-"+subId+"-"+latest.id);
   const state=refund.status==="succeeded"?"succeeded":
     refund.status==="pending"?"submitted":"review_required";
   const {error:saveError}=await db.from("subscription_refund_requests").update({
    status:state,stripe_refund_id:refund.id,stripe_payment_intent_id:paymentIntent,
    updated_at:new Date().toISOString()
   }).eq("stripe_invoice_id",latest.id).eq("user_id",user.id);
   if(saveError)return final({canceled:true,refund_status:"review_required",
    message:"Stripe accepted a refund response, but confirmation could not be saved. Contact support@privacyducks.com."});
   return final({canceled:true,refund_status:state,message:resultMessage(state)});
  }catch{
   return manual("Your subscription is canceled. Your guaranteed refund requires support review at support@privacyducks.com.");
  }
 }catch{
  return reply({error:"Unable to verify cancellation. Please contact support@privacyducks.com."},503);
 }
});
