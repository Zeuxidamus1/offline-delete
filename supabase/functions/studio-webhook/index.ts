import {clients,stripeClient,getProject,response,fail,env} from "../_shared/studio-server.ts";
import {recordPayment,recordRenewal,event,DomainError} from "../_shared/domain.mjs";
Deno.serve(async req=>{
 if(req.method!=="POST")return response({error:"Method not allowed"},405);
 try{
  const stripe=stripeClient(),raw=await req.text();if(raw.length>200000)return response({error:"Payload too large"},413);
  const signature=req.headers.get("stripe-signature")||"";
  let evt:any;try{evt=await stripe.webhooks.constructEventAsync(raw,signature,env("STUDIO_STRIPE_WEBHOOK_SECRET"),undefined,StripeCrypto())}catch{return response({error:"Invalid event signature"},400)}
  if(evt.livemode)return response({error:"Live events prohibited"},403);
  const {db}=clients();const existing=await db.from("studio_billing_events").select("event_id").eq("event_id",evt.id).maybeSingle();fail(existing.error);if(existing.data)return response({received:true,duplicate:true});
  const obj=evt.data.object;let metadata=obj.metadata||{},attempt:any=null,subscription:any=null,kind="",invoiceId="";
  if(evt.type.startsWith("checkout.session.")){if(metadata.studio!=="web-v1")return response({received:true,ignored:true});kind=metadata.kind;if(kind==="maintenance")return response({received:true,ignored:true});if(!["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.async_payment_failed","checkout.session.expired"].includes(evt.type))return response({received:true,ignored:true})}
  else if(evt.type.startsWith("invoice.")){
   if(!["invoice.paid","invoice.payment_failed"].includes(evt.type))return response({received:true,ignored:true});
   const subId=obj.parent?.subscription_details?.subscription||obj.subscription;if(!subId)return response({received:true,ignored:true});subscription=await stripe.subscriptions.retrieve(typeof subId==="string"?subId:subId.id);metadata=subscription.metadata||{};if(metadata.studio!=="web-v1")return response({received:true,ignored:true});kind="maintenance";invoiceId=obj.id;
  }else if(evt.type.startsWith("customer.subscription.")){if(!["customer.subscription.updated","customer.subscription.deleted"].includes(evt.type)||metadata.studio!=="web-v1")return response({received:true,ignored:true});subscription=await stripe.subscriptions.retrieve(obj.id);metadata=subscription.metadata||{};kind="maintenance"}
  else if(["charge.dispute.created","charge.refunded","radar.early_fraud_warning.created"].includes(evt.type)){
   // Resolve through the PaymentIntent or related invoice. Never alter payment state on an unlinked risk event.
   const paymentId=obj.payment_intent;if(!paymentId)return response({received:true,ignored:true});
   const pi=await stripe.paymentIntents.retrieve(typeof paymentId==="string"?paymentId:paymentId.id);metadata=pi.metadata||{};
   if(metadata.studio!=="web-v1")return response({received:true,ignored:true});kind=metadata.kind;
  }else return response({received:true,ignored:true});
  const row=await getProject(db,metadata.project_id),p=row.payload;
  if(metadata.attempt_id){const a=await db.from("studio_checkout_attempts").select("*").eq("id",metadata.attempt_id).eq("project_id",p.id).maybeSingle();fail(a.error);attempt=a.data}
  let attemptStatus:string|null=null;
  if(evt.type==="checkout.session.completed"||evt.type==="checkout.session.async_payment_succeeded"){
   if(obj.payment_status!=="paid")return response({received:true,ignored:true});
   if(!attempt||attempt.stripe_session_id!==obj.id||obj.client_reference_id!==p.id||obj.currency!=="usd"||obj.amount_total!==attempt.amount_cents||obj.mode!=="payment")throw new DomainError("Checkout requires reconciliation",503);
   recordPayment(p,{kind,quoteId:attempt.quote_id,amount:obj.amount_total,id:obj.id});attemptStatus="paid";
  }else if(evt.type==="checkout.session.expired"||evt.type==="checkout.session.async_payment_failed"){
   if(!attempt||attempt.stripe_session_id!==obj.id)throw new DomainError("Checkout requires reconciliation",503);
   if(attempt.status!=="paid"){attemptStatus=evt.type.endsWith("expired")?"expired":"failed";event(p,"Sandbox checkout "+attemptStatus)}
  }else if(evt.type==="invoice.paid"){
   if(!attempt||obj.currency!=="usd"||obj.amount_paid!==p.pricing.maintenance||subscription.livemode)throw new DomainError("Subscription invoice requires reconciliation",503);
   const item=subscription.items.data[0];const periodStart=new Date((obj.lines.data[0]?.period.start||item.current_period_start)*1000).toISOString(),periodEnd=new Date((obj.lines.data[0]?.period.end||item.current_period_end)*1000).toISOString();
   if(p.subscription.subscriptionId&&p.subscription.subscriptionId!==subscription.id)throw new DomainError("Subscription mismatch",503);
   if(!p.subscription.subscriptionId){recordPayment(p,{kind:"maintenance",amount:obj.amount_paid,id:invoiceId,periodStart,periodEnd,subscriptionId:subscription.id,customerId:typeof obj.customer==="string"?obj.customer:obj.customer.id});attemptStatus="paid"}
   else recordRenewal(p,{id:invoiceId,amount:obj.amount_paid,periodStart,periodEnd});
  }else if(evt.type==="invoice.payment_failed"){if(p.subscription.subscriptionId===subscription.id){p.subscription.status="past_due";event(p,"Maintenance renewal payment failed")}}
  else if(evt.type.startsWith("customer.subscription.")){if(p.subscription.subscriptionId===subscription.id){p.subscription.cancelAtEnd=Boolean(subscription.cancel_at_period_end);if(subscription.status==="canceled"){p.subscription.status="cancelled";event(p,"Maintenance subscription ended; transfer review required")}else if(subscription.status==="past_due"||subscription.status==="unpaid"){p.subscription.status="past_due";event(p,"Maintenance payment needs attention")}else event(p,"Maintenance subscription updated")}}
  else{event(p,"Payment risk or refund requires administrator review: "+evt.type)}
  const result=await db.rpc("studio_record_event",{p_event:evt.id,p_type:evt.type,p_project:p.id,p_version:row.version,p_payload:p,p_attempt:attemptStatus?attempt.id:null,p_attempt_status:attemptStatus});fail(result.error);if(!result.data)throw new DomainError("Concurrent update; retry webhook",503);
  return response({received:true});
 }catch(e){return response({error:"Event requires reconciliation"},e instanceof DomainError?e.status:503)}
});
import Stripe from "npm:stripe@23.4.0";
function StripeCrypto(){return Stripe.createSubtleCryptoProvider()}
