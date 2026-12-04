// Pure classification for refund review after subscription price changes.
// Never computes an automatic cash refund from a proration credit.
import {refundDecision,mostRecentPaidInvoice} from "./refund-policy.mjs";
export function mixedRefundReview({subscription,invoices,now,expectedCents,records=[]}){
 if(subscription?.livemode!==false||!/^sub_[A-Za-z0-9]+$/.test(subscription.id)||!/^cus_[A-Za-z0-9]+$/.test(subscription.customer)||!Array.isArray(invoices)||!Array.isArray(records)||![1299,1999].includes(expectedCents)||!Number.isSafeInteger(now)||now<=0)throw Error("Verified sandbox billing history required");
 const ids=new Set();
 const prior=(subscription.status==="canceled"||subscription.cancel_at_period_end)&&Number.isSafeInteger(subscription.canceled_at)?subscription.canceled_at:null;
 const paid=[];
 let complex=Boolean(subscription.metadata?.plan_change_request_id);
 for(const i of invoices){
  if(!i||!/^in_[A-Za-z0-9]+$/.test(i.id)||ids.has(i.id)||i.customer!==subscription.customer||i.livemode!==false||i.currency!=="usd"||(i.subscription!==subscription.id&&i.parent?.subscription_details?.subscription!==subscription.id))throw Error("Invoice ownership or duplicate history mismatch");
  ids.add(i.id);
  if(i.billing_reason==="subscription_update"||i.starting_balance!==0&&i.starting_balance!=null||i.ending_balance!==0&&i.ending_balance!=null||(i.total_discount_amounts||[]).some(d=>d.amount!==0)||i.pre_payment_credit_notes_amount>0||i.post_payment_credit_notes_amount>0)complex=true;
  if(mostRecentPaidInvoice([i],subscription.id)){
   if(i.amount_paid!==expectedCents||!["subscription_create","subscription_cycle"].includes(i.billing_reason))complex=true;
   paid.push(i);
  }
 }
 const seen=new Set();
 for(const r of records){if(!ids.has(r.invoice_id)||seen.has(r.invoice_id))throw Error("Refund record mismatch");seen.add(r.invoice_id);}
 const candidates=paid.flatMap(i=>{
  if(seen.has(i.id))return [];
  const d=refundDecision(i,now,prior);
  // A prorated payment is not a renewal and has no automatic eligibility rule.
  // Preserve it for human review rather than silently denying or refunding it.
  if(d.eligible||i.billing_reason==="subscription_update"||complex&&i.amount_paid!==expectedCents)return [{invoice_id:i.id,category:d.eligible?d.category:"manual_review",charged_at:new Date(d.paidAt*1000).toISOString(),invoice_amount_paid_cents:i.amount_paid}];
  return [];
 });
 return {complex,refund_status:complex?"review_required":null,refund_cents:null,auto_refund_allowed:!complex,candidates,existing_refund_count:records.length};
}
