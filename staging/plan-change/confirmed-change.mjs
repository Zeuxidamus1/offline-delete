// STAGING DRAFT: pure validation and request construction only. Not wired to a live handler.
export const PLAN_CENTS=Object.freeze({basic_monthly:1299,plus_monthly:1999});
const isPlan=x=>Object.hasOwn(PLAN_CENTS,x);
const safeInt=x=>Number.isSafeInteger(x);
export function buildConfirmedChange({quote,confirmation,membership,stripe,prices,now}){
 if(!quote||!confirmation||!membership||!stripe||!prices||!safeInt(now))throw Error("Missing verified plan-change context");
 const {from,to,subscriptionId,itemId,customerId,userId,periodStart,periodEnd,quotedAt,amountDue,proration,requestId,invoiceId}=quote;
 if(!isPlan(from)||!isPlan(to)||from===to||!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)||!/^si_[A-Za-z0-9]+$/.test(itemId)||!/^cus_[A-Za-z0-9]+$/.test(customerId)||!/^in_[A-Za-z0-9]+$/.test(invoiceId)||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)))throw Error("Invalid quote identifiers");
 if(![periodStart,periodEnd,quotedAt,amountDue,proration].every(safeInt)||periodStart>quotedAt||quotedAt>now||now-quotedAt>300||now>=periodEnd||amountDue<0)throw Error("Quote expired or invalid");
 if(confirmation.requestId!==requestId||confirmation.accepted!==true||confirmation.targetPlan!==to||confirmation.amountDue!==amountDue||confirmation.monthlyCents!==PLAN_CENTS[to]||confirmation.proration!==proration||confirmation.consentVersion!=="plan-change-v1")throw Error("Explicit matching confirmation required");
 if(membership.user_id!==userId||membership.plan_code!==from||membership.status!=="active"||membership.stripe_subscription_id!==subscriptionId||membership.stripe_customer_id!==customerId||Date.parse(membership.current_period_end)!==periodEnd*1000)throw Error("Membership changed");
 const item=stripe.items?.data?.[0],target=prices[to],source=prices[from];
 if(!source||!target||source.id===target.id||source.livemode!==false||target.livemode!==false||!target.active||target.currency!=="usd"||target.unit_amount!==PLAN_CENTS[to]||target.recurring?.interval!=="month"||target.recurring?.interval_count!==1||source.unit_amount!==PLAN_CENTS[from])throw Error("Invalid sandbox pricing");
 if(stripe.livemode!==false||stripe.id!==subscriptionId||stripe.customer!==customerId||stripe.metadata?.user_id!==userId||stripe.metadata?.plan_code!==from||stripe.status!=="active"||stripe.cancel_at_period_end||stripe.pending_update||stripe.schedule||stripe.test_clock||stripe.collection_method!=="charge_automatically"||stripe.latest_invoice?.id!==invoiceId||stripe.latest_invoice?.paid!==true||stripe.latest_invoice?.status!=="paid"||stripe.current_period_start!==periodStart||stripe.current_period_end!==periodEnd||stripe.items?.data?.length!==1||item?.id!==itemId||item?.price?.id!==source.id||item?.quantity!==1)throw Error("Subscription changed or payment unverified");
 return {path:"subscriptions/"+encodeURIComponent(subscriptionId),idempotencyKey:"pd-plan-change-v1-"+requestId,body:new URLSearchParams({"items[0][id]":itemId,"items[0][price]":target.id,"items[0][quantity]":"1","metadata[plan_code]":to,"metadata[plan_change_request_id]":requestId,"proration_behavior":"always_invoice","proration_date":String(quotedAt),"payment_behavior":"error_if_incomplete","expand[0]":"latest_invoice"})};
}
// This verifier does not update entitlements. It verifies Stripe's result before an
// atomic, journal-backed database reconciliation can be attempted.
export function verifyConfirmedChange({quote,result,targetPriceId}){
 const item=result?.items?.data?.[0],invoice=result?.latest_invoice;
 if(result?.livemode!==false||result.id!==quote.subscriptionId||result.customer!==quote.customerId||result.metadata?.user_id!==quote.userId||result.metadata?.plan_code!==quote.to||result.metadata?.plan_change_request_id!==quote.requestId||result.status!=="active"||result.pending_update||result.current_period_end!==quote.periodEnd||result.items?.data?.length!==1||item?.id!==quote.itemId||item?.price?.id!==targetPriceId||item?.quantity!==1||invoice?.status!=="paid"||invoice?.paid!==true||invoice.customer!==quote.customerId||invoice.livemode!==false||invoice.currency!=="usd")throw Error("Stripe result requires reconciliation");
 // Zero-amount downgrades may not generate a new invoice; never represent a
 // credit as a cash refund. Require operator review if invoice differs from quote.
 if(quote.amountDue>0&&(invoice.id===quote.invoiceId||invoice.amount_paid!==quote.amountDue))throw Error("Payment amount requires reconciliation");
 return {subscriptionId:result.id,plan:quote.to,invoiceId:invoice.id,requestId:quote.requestId};
}

// Convert a server-owned persisted journal row, never client-supplied Stripe IDs.
export function quoteFromJournal(j){
 const seconds=t=>Date.parse(t)/1000;
 return {from:j.old_plan,to:j.new_plan,subscriptionId:j.subscription_id,itemId:j.subscription_item_id,customerId:j.stripe_customer_id,userId:j.user_id,periodStart:seconds(j.period_start),periodEnd:seconds(j.period_end),quotedAt:seconds(j.quoted_at),amountDue:j.amount_due_cents,proration:j.proration_cents,requestId:j.id,invoiceId:j.prior_invoice_id};
}

// Reconcile only exact paid invoice evidence. A zero-dollar invoice is not a cash refund.
export function verifyPlanChangeInvoice(quote,invoice){
 const belongs=invoice?.subscription===quote.subscriptionId||invoice?.parent?.subscription_details?.subscription===quote.subscriptionId;
 if(!belongs||invoice.livemode!==false||invoice.customer!==quote.customerId||invoice.currency!=="usd"||invoice.status!=="paid"||invoice.paid!==true||!/^in_[A-Za-z0-9]+$/.test(invoice.id)||invoice.id===quote.invoiceId||invoice.billing_reason!=="subscription_update"||invoice.amount_paid!==quote.amountDue||invoice.lines?.has_more!==false||!Array.isArray(invoice.lines.data))throw Error("Plan change invoice needs review");
 const lines=invoice.lines.data.filter(l=>(l.proration===true||l.parent?.subscription_item_details?.proration===true)&&l.period?.start===quote.quotedAt);
 if(!lines.length||lines.some(l=>!Number.isSafeInteger(l.amount)||l.currency!=="usd")||lines.reduce((n,l)=>n+l.amount,0)!==quote.proration)throw Error("Proration amount needs review");
 return true;
}
