import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const cors={"Access-Control-Allow-Origin":"https://privacyducks.com","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"GET,POST,OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const DAY=86400;
const stamp=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0?v:null;
async function stripe(path:string,key:string,method:"GET"|"POST"|"DELETE"="GET",body?:URLSearchParams,idem?:string){
 const res=await fetch("https://api.stripe.com/v1/"+path,{method,headers:{
  Authorization:"Bearer "+key,...(body?{"Content-Type":"application/x-www-form-urlencoded"}:{}),
  ...(idem?{"Idempotency-Key":idem}:{})},body});
 if(!res.ok)throw new Error("Stripe request failed ("+res.status+")");
 return await res.json();
}
Deno.serve(async request=>{
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(!["GET","POST"].includes(request.method))return reply({error:"Method not allowed"},405);
 const ready=Deno.env.get("SUBSCRIPTION_CANCELLATION_ENABLED")==="true"&&
  Boolean(Deno.env.get("STRIPE_SECRET_KEY"));
 if(request.method==="GET")return reply({ready});
 if(!ready)
  return reply({error:"Subscription cancellations are not available online yet. Contact support@privacyducks.com."},503);
 const key=Deno.env.get("STRIPE_SECRET_KEY")||"";
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!key||!url||!anon||!service)return reply({error:"Billing is temporarily unavailable"},503);
 const token=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 if(!token)return reply({error:"Sign in required"},401);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error:authErr}=await auth.auth.getUser(token);
 if(authErr||!user||user.is_anonymous)return reply({error:"Sign in required"},401);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const {data:members,error:memberErr}=await db.from("customer_memberships")
  .select("id,user_id,stripe_subscription_id,stripe_customer_id,status")
  .eq("user_id",user.id).order("created_at",{ascending:false});
 if(memberErr)return reply({error:"Could not verify your subscription"},503);
 const membership=(members||[]).find((m:any)=>m.stripe_subscription_id&&
  ["active","trialing","past_due","unpaid"].includes(m.status));
 if(!membership)return reply({error:"No active subscription to cancel"},404);
 const subId=membership.stripe_subscription_id as string;
 try{
  const sub:any=await stripe("subscriptions/"+encodeURIComponent(subId),key);
  if(sub.metadata?.user_id!==user.id||sub.customer!==membership.stripe_customer_id)
   return reply({error:"Subscription account mismatch"},409);
  if(sub.status==="canceled")return reply({canceled:true,refund_status:"unknown",message:"Subscription already canceled. Contact support for refunds."});
  // A cancellation previously scheduled in Stripe must not prevent a timely refund request.
  const invoices:any=await stripe("invoices?subscription="+encodeURIComponent(subId)+"&limit=10",key);
  const paid=(invoices.data||[]).filter((inv:any)=>inv.status==="paid"&&inv.paid===true)
    .sort((a:any,b:any)=>(stamp(b.status_transitions?.paid_at)||0)-(stamp(a.status_transitions?.paid_at)||0));
  const latest=paid[0];
  const now=Math.floor(Date.now()/1000);
  const charged=stamp(latest?.status_transitions?.paid_at);
  const reason=latest?.billing_reason;
  const isInitial=reason==="subscription_create";
  const isRenewal=reason==="subscription_cycle";
  const age=charged===null?Infinity:now-charged;
  const eligible=!!latest&&!!charged&&age>=0&&
   ((isInitial&&age<=30*DAY)||(isRenewal&&age<=5*DAY));
  const type=isInitial?"initial_30_days":isRenewal?"renewal_5_days":"manual_review";
  // Refund requires a paid invoice, known payment, current account, and an explicit feature gate.
  // A payment without a verifiable payment intent goes to support review.
  let paymentIntent:string|null=null;
  if(eligible){
   if(typeof latest.payment_intent==="string")paymentIntent=latest.payment_intent;
   if(!paymentIntent){
    try{
     const invoicePayments:any=await stripe("invoice_payments?invoice="+encodeURIComponent(latest.id)+"&limit=20",key);
     const payments=(invoicePayments.data||[]).filter((p:any)=>p.status==="paid"&&p.payment?.type==="payment_intent");
     if(payments.length===1&&typeof payments[0].payment?.payment_intent==="string")
      paymentIntent=payments[0].payment.payment_intent;
    }catch{
     // Cancellation must remain available even when the payment cannot be verified for auto-refund.
     paymentIntent=null;
    }
   }
  }
  const canAutoRefund=eligible&&paymentIntent&&
   Deno.env.get("SUBSCRIPTION_AUTO_REFUNDS_ENABLED")==="true";
  // If an eligible payment cannot be safely refunded, cancel immediately and flag review.
  // Otherwise preserve service through the paid period without any further renewals.
  if(eligible){
   await stripe("subscriptions/"+encodeURIComponent(subId),key,"DELETE",
    new URLSearchParams({invoice_now:"false",prorate:"false"}),
    "pd-cancel-v1-"+subId);
  }else{
   if(!sub.cancel_at_period_end){
    await stripe("subscriptions/"+encodeURIComponent(subId),key,"POST",
     new URLSearchParams({cancel_at_period_end:"true"}),
     "pd-cancel-at-end-v1-"+subId);
   }
   return reply({canceled:true,refund_status:"not_eligible",
    message:"Subscription will end at the end of the paid period. This charge is outside the standard refund window."});
  }
  // If a payment was verified but refund automation has not been activated, still honor the guarantee via review.
  const row={
   user_id:user.id,stripe_subscription_id:subId,stripe_invoice_id:latest.id,
   stripe_payment_intent_id:paymentIntent,
   eligibility:type,status:"review_required",
   charge_timestamp:new Date(charged!*1000).toISOString(),updated_at:new Date().toISOString()
  };
  const {error:trackError}=await db.from("subscription_refund_requests")
   .upsert(row,{onConflict:"stripe_invoice_id"});
  if(trackError)return reply({canceled:true,refund_status:"review_required",
    message:"Subscription canceled. Contact support@privacyducks.com to complete your guaranteed refund."});
  if(!canAutoRefund)return reply({canceled:true,refund_status:"review_required",
    message:"Subscription canceled. Your eligible refund requires processing by support."});
  try{
   const pi:any=await stripe("payment_intents/"+encodeURIComponent(paymentIntent!),key);
   if(pi.customer!==sub.customer||pi.status!=="succeeded"||!/^ch_[A-Za-z0-9]+$/.test(String(pi.latest_charge||"")))
    throw new Error("Payment verification mismatch");
   const charge:any=await stripe("charges/"+encodeURIComponent(pi.latest_charge),key);
   if(charge.customer!==sub.customer||charge.payment_intent!==paymentIntent||
      charge.paid!==true||charge.refunded===true||charge.amount_refunded!==0||
      charge.amount<=0||charge.currency!=="usd"||charge.amount!==latest.amount_paid)
    throw new Error("Unverifiable refundable charge");
   // Retry-safe idempotency avoids multiple refunds if a customer repeats the request.
   const refund:any=await stripe("refunds",key,"POST",
    new URLSearchParams({charge:charge.id,amount:String(charge.amount),reason:"requested_by_customer",
      "metadata[subscription_id]":subId,"metadata[invoice_id]":latest.id}),
    "pd-guarantee-v1-"+subId+"-"+latest.id);
   const refundStatus=refund.status==="succeeded"?"succeeded":
     refund.status==="pending"?"submitted":"review_required";
   await db.from("subscription_refund_requests").update({
    status:refundStatus,stripe_refund_id:refund.id,updated_at:new Date().toISOString()
   }).eq("stripe_invoice_id",latest.id).eq("user_id",user.id);
   return reply({canceled:true,refund_status:refundStatus,
    message:refundStatus==="succeeded"?"Subscription canceled. Full refund submitted to your original payment method.":
      refundStatus==="submitted"?"Subscription canceled. Your full refund is processing.":
      "Subscription canceled. Support will review your refund."});
  }catch{
   return reply({canceled:true,refund_status:"review_required",
    message:"Subscription canceled. Your guaranteed refund needs support review. Contact support@privacyducks.com."});
  }
 }catch{
  return reply({error:"Unable to complete cancellation. Contact support@privacyducks.com."},503);
 }
});
