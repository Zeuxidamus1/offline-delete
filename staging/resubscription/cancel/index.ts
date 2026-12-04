import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {refundDecision,mostRecentPaidInvoice} from "./refund-policy.mjs";
import {cancellationPreview,recordedRefundPreview} from "./billing-preview.mjs";
import {mixedRefundReview} from "./mixed-refund-review.mjs";
// STAGING ONLY. Exact fictional accounts; no live billing or email.
const cors={"Access-Control-Allow-Origin":"null","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"GET,POST,OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
async function stripe(path:string,key:string,method:"GET"|"POST"|"DELETE"="GET",body?:URLSearchParams,idem?:string){
 const res=await fetch("https://api.stripe.com/v1/"+path,{method,headers:{
  Authorization:"Bearer "+key,"Stripe-Version":"2025-02-24.acacia",...(body?{"Content-Type":"application/x-www-form-urlencoded"}:{}),
  ...(idem?{"Idempotency-Key":idem}:{})},body,signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw new Error("Stripe request failed ("+res.status+")");
 return await res.json();
}
const resultMessage=(status:string)=>status==="succeeded"?
 "Your subscription is canceled. Your refund was confirmed by Stripe.":
 status==="submitted"?"Your subscription is canceled. Your refund is processing.":
 "Your subscription is canceled. Your eligible refund needs support review. Email support@privacyducks.com.";
Deno.serve(async request=>{
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(!["GET","POST"].includes(request.method))return reply({error:"Method not allowed"},405);
 const key=Deno.env.get("STRIPE_SECRET_KEY")||"";
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(url!=="https://axplxnnqsdfxtvgcgvnj.supabase.co"||!key.startsWith("sk_test_")||!anon||!service||Deno.env.get("SUBSCRIPTION_LIVE_APPROVED")==="true"||Deno.env.get("SUBSCRIPTION_CHECKOUT_ENABLED")==="true")return reply({error:"Staging only"},503);
 if(request.method!=="POST")return reply({error:"Authenticated POST required"},405);
 const raw=await request.text();if(raw.length>500)return reply({error:"Invalid request"},413);
 let input:any;try{input=JSON.parse(raw)}catch{return reply({error:"Invalid request"},400);}
 if(!input||!["preview","cancel"].includes(input.action))return reply({error:"Unknown action"},400);
 if(input.action==="cancel"&&!["CANCEL FICTIONAL PLUS","CANCEL FICTIONAL BASIC"].includes(input.confirmation))return reply({error:"Explicit sandbox cancellation confirmation required"},400);
 const token=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 if(!token)return reply({error:"Sign in required"},401);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error:authErr}=await auth.auth.getUser(token);
 if(authErr||!user||user.is_anonymous||!user.email_confirmed_at)return reply({error:"Sign in required"},401);
 if(!((user.id==="7f4eeec2-a95a-4d72-9b61-d08e4d5d7398"&&user.email==="test.plus@example.com")||(user.id==="33abdba2-1d4a-4a06-bf4e-521c878007c8"&&user.email==="test.basic@example.com")))return reply({error:"Only designated fictional accounts are permitted"},403);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const allowed=await db.from("staging_phase2_allowed_users").select("user_id").eq("user_id",user.id).maybeSingle();
 if(allowed.error||!allowed.data)return reply({error:"Fictional account not allowed"},403);
 const final=(body:Record<string,unknown>,status=200)=>reply({...body,sandbox:true},status);
 const {data:members,error:memberErr}=await db.from("customer_memberships")
  .select("id,user_id,plan_code,stripe_subscription_id,stripe_customer_id,status")
  .eq("user_id",user.id).order("created_at",{ascending:false});
 if(memberErr)return reply({error:"Could not verify your subscription"},503);
 // Also allow canceled subscriptions: a Stripe Portal cancellation must not forfeit an eligible refund.
 const membership=(members||[]).find((m:any)=>m.stripe_subscription_id&&
  ["active","trialing","past_due","unpaid","incomplete"].includes(m.status))||
  (members||[]).find((m:any)=>m.stripe_subscription_id&&m.status==="canceled");
 if(!membership||!["basic_monthly","plus_monthly"].includes(membership.plan_code)||(members||[]).filter((m:any)=>["active","trialing","past_due","unpaid","incomplete"].includes(m.status)).length>1)return reply({error:"Unambiguous fictional membership required"},409);
 const subId=membership.stripe_subscription_id as string;
 const plan=membership.plan_code,expectedCents=plan==="plus_monthly"?1999:1299,confirmation=plan==="plus_monthly"?"CANCEL FICTIONAL PLUS":"CANCEL FICTIONAL BASIC";
 if(input.action==="cancel"&&input.confirmation!==confirmation)return reply({error:"Current-plan cancellation confirmation required"},400);
 const pending=await db.from("staging_plan_change_journal").select("id").eq("user_id",user.id).eq("membership_id",membership.id).in("state",["applying","review_required"]).limit(1);
 if(pending.error||pending.data?.length)return reply({error:"Resolve pending plan change before cancellation"},409);
 try{
  const sub:any=await stripe("subscriptions/"+encodeURIComponent(subId),key);
  if(sub.id!==subId||sub.metadata?.user_id!==user.id||sub.customer!==membership.stripe_customer_id||
     sub.livemode!==false||sub.metadata?.plan_code!==plan||sub.items?.data?.length!==1||sub.items.data[0]?.quantity!==1||sub.items.data[0]?.price?.id!==Deno.env.get(plan==="plus_monthly"?"STRIPE_PLUS_MONTHLY_PRICE_ID":"STRIPE_BASIC_MONTHLY_PRICE_ID")||sub.items.data[0]?.price?.unit_amount!==expectedCents)
   return reply({error:"Subscription account mismatch"},409);
  const alreadyCanceled=sub.status==="canceled";
  async function cancelImmediately(){
   const result=await stripe("subscriptions/"+encodeURIComponent(subId),key,"DELETE",new URLSearchParams({invoice_now:"false",prorate:"false"}),"pd-cancel-v1-"+subId);
   if(result.id!==subId||result.livemode!==false||result.customer!==sub.customer||result.status!=="canceled")throw Error("Cancellation response unverified");
  }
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
  const history=await db.from("subscription_refund_requests").select("user_id,stripe_subscription_id,stripe_invoice_id,status").eq("user_id",user.id).eq("stripe_subscription_id",subId);
  if(history.error||!Array.isArray(history.data))return reply({error:"Refund history unavailable"},503);
  const mixed=mixedRefundReview({subscription:sub,invoices:invoices.data,now,expectedCents,records:history.data.map((r:any)=>({invoice_id:r.stripe_invoice_id,status:r.status}))});
  if(input.action==="cancel"){
   if(!mixed.complex&&(!latest||latest.currency!=="usd"||latest.customer!==sub.customer||latest.amount_paid!==expectedCents))return reply({error:"Verified test invoice required"},409);
   const reservation=await db.rpc("staging_reserve_cancellation",{p_user:user.id,p_membership:membership.id});
   if(reservation.error||reservation.data!==true)return reply({error:"Cancellation blocked by unresolved plan change"},409);
   // Re-read after reserving: a completed price change may have won the race
   // between initial Stripe validation and the database reservation.
   const fresh=await stripe("subscriptions/"+encodeURIComponent(subId),key);
   if(fresh.id!==subId||fresh.livemode!==false||fresh.customer!==sub.customer||fresh.metadata?.user_id!==user.id||fresh.metadata?.plan_code!==plan||fresh.items?.data?.length!==1||fresh.items.data[0]?.price?.id!==sub.items.data[0]?.price?.id||fresh.latest_invoice!==sub.latest_invoice||fresh.status!==sub.status||Boolean(fresh.cancel_at_period_end)!==Boolean(sub.cancel_at_period_end))return reply({error:"Billing changed. Refresh cancellation preview or contact support."},409);
  }
  if(mixed.complex){
   const message="Plan changes or credits require individual refund review. No automatic cash refund will be issued. Cancellation stops future renewal; eligible refunds remain subject to support review.";
   if(input.action==="preview")return final({mode:"preview_only",writes:0,action:alreadyCanceled?"already_canceled":"cancel_at_period_end",refund_status:"review_required",refund_cents:null,eligible_invoice_count:mixed.candidates.length,category:"manual_review",can_confirm:!alreadyCanceled||mixed.candidates.length>0,plan,status:sub.status,case_preserved:true,message});
   for(const inv of mixed.candidates){
    const saved=await db.from("subscription_refund_requests").upsert({user_id:user.id,stripe_subscription_id:subId,stripe_invoice_id:inv.invoice_id,eligibility:inv.category,status:"review_required",charge_timestamp:inv.charged_at},{onConflict:"stripe_invoice_id",ignoreDuplicates:true});
    if(saved.error)return reply({error:"Unable to record refund review"},503);
   }
   if(!alreadyCanceled&&!sub.cancel_at_period_end){
    const scheduled=await stripe("subscriptions/"+encodeURIComponent(subId),key,"POST",new URLSearchParams({cancel_at_period_end:"true"}),"pd-cancel-at-end-v1-"+subId);
    if(scheduled.id!==subId||scheduled.livemode!==false||scheduled.customer!==sub.customer||scheduled.cancel_at_period_end!==true)throw Error("Renewal cancellation response unverified");
   }
   return final({canceled:true,refund_status:"review_required",message});
  }
  if(input.action==="preview"){
   const preview=cancellationPreview({subscription:sub,invoices:invoices.data,now});
   // Read only: check saved refund history and verify referenced Stripe refunds.
   const {data:records,error:historyError}=await db.from("subscription_refund_requests")
    .select("user_id,stripe_subscription_id,stripe_invoice_id,stripe_refund_id,status")
    .eq("stripe_subscription_id",subId);
   if(historyError||!Array.isArray(records))return reply({error:"Unable to verify refund history"},503);
   const reviewed=[];
   for(const row of records){
    const inv=invoices.data.find((i:any)=>i.id===row.stripe_invoice_id);
    if(row.user_id!==user.id||row.stripe_subscription_id!==subId||!inv||inv.customer!==sub.customer||
       !mostRecentPaidInvoice([inv],subId)||inv.currency!=="usd"||inv.amount_paid!==expectedCents)
     return reply({error:"Refund history ownership or invoice mismatch"},409);
    let state="review_required";
    if(row.stripe_refund_id){
     const remote:any=await stripe("refunds/"+encodeURIComponent(row.stripe_refund_id),key);
     if(remote.object!=="refund"||remote.id!==row.stripe_refund_id||remote.metadata?.subscription_id!==subId||
        remote.metadata?.invoice_id!==inv.id||remote.currency!=="usd"||remote.amount!==inv.amount_paid)
      return reply({error:"Refund verification failed"},503);
     state=remote.status==="succeeded"?"succeeded":remote.status==="pending"?"submitted":"review_required";
    }
    reviewed.push({invoice_id:inv.id,status:state});
   }
   return final({...recordedRefundPreview(preview,{subscription:sub,invoices:invoices.data,records:reviewed}),plan,status:sub.status,case_preserved:true});
  }
  // Re-verify real sandbox evidence on explicit cancellation; no live access.
  if(!latest||latest.currency!=="usd"||latest.customer!==sub.customer||latest.amount_paid!==expectedCents)return reply({error:"Expected verified test invoice required"},409);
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
    await cancelImmediately();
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
    if(remote.id!==existing.stripe_refund_id||remote.metadata?.subscription_id!==subId||remote.metadata?.invoice_id!==latest.id||remote.currency!=="usd"||remote.amount!==latest.amount_paid)return reply({error:"Refund verification failed"},503);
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
    const scheduled=await stripe("subscriptions/"+encodeURIComponent(subId),key,"POST",
     new URLSearchParams({cancel_at_period_end:"true"}),"pd-cancel-at-end-v1-"+subId);
    if(scheduled.id!==subId||scheduled.livemode!==false||scheduled.customer!==sub.customer||scheduled.cancel_at_period_end!==true)throw Error("Renewal cancellation response unverified");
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
   await cancelImmediately();
  }
  const manual=async(message:string)=>{
   await db.from("subscription_refund_requests").update({status:"review_required",updated_at:new Date().toISOString()})
     .eq("stripe_invoice_id",latest.id).eq("user_id",user.id).is("stripe_refund_id",null);
   return final({canceled:true,refund_status:"review_required",message});
  };
  if(input.confirmation!==confirmation)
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
   if(pi.livemode!==false||pi.customer!==sub.customer||pi.status!=="succeeded"||
      !/^ch_[A-Za-z0-9]+$/.test(String(pi.latest_charge||"")))
    return manual("Your subscription is canceled. The payment requires support review.");
   const charge:any=await stripe("charges/"+encodeURIComponent(pi.latest_charge),key);
   if(charge.livemode!==false||charge.customer!==sub.customer||charge.payment_intent!==paymentIntent||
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
   if(refund.object!=="refund"||refund.charge!==charge.id||refund.amount!==charge.amount||refund.currency!=="usd"||!/^re_[A-Za-z0-9]+$/.test(String(refund.id)))return manual("Sandbox refund response requires review.");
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
