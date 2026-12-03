import {refundDecision,mostRecentPaidInvoice} from "./refund-policy.mjs";
// Pure planning only, no Stripe writes. Use verified server-supplied data.
export function cancellationPreview({subscription,invoices,now}){
 if(subscription?.livemode!==false||typeof subscription.id!=="string"||!Number.isSafeInteger(now)||now<=0||!Array.isArray(invoices))throw Error("Sandbox history required");
 const paid=mostRecentPaidInvoice(invoices,subscription.id);
 const prior=(subscription.status==="canceled"||subscription.cancel_at_period_end)&&Number.isSafeInteger(subscription.canceled_at)?subscription.canceled_at:null;
 const eligible=invoices.filter(x=>mostRecentPaidInvoice([x],subscription.id)&&refundDecision(x,now,prior).eligible);
 const decision=refundDecision(paid,now,prior);
 return {mode:"preview_only",writes:0,action:subscription.status==="canceled"?"already_canceled":eligible.length?"cancel_immediately":"cancel_at_period_end",refund_status:eligible.length>1?"review_required":eligible.length===1?"eligible_preview":paid?"not_eligible":"review_required",eligible_invoice_count:eligible.length,refund_cents:eligible.length===1?eligible[0].amount_paid:null,category:decision.category};
}
export function membershipPreview(sub,expectedPrice){
 if(sub?.livemode!==false||sub.items?.data?.length!==1||sub.items.data[0].quantity!==1||sub.items.data[0].price?.id!==expectedPrice)throw Error("Sandbox price mismatch");
 const paid=sub.latest_invoice?.paid===true&&sub.latest_invoice?.status==="paid";
 let status=["active","trialing","incomplete","past_due","unpaid","canceled"].includes(sub.status)?sub.status:"incomplete";
 if(status==="trialing"||(status==="active"&&!paid))status="incomplete";
 return {status,fulfillment_allowed:status==="active"&&paid,writes:0};
}
