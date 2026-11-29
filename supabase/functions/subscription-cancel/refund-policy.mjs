// Pure subscription refund policy calculation. No database or payment credentials.
export const DAY_SECONDS=24*60*60;
export function refundDecision(invoice, nowSeconds, priorCancellationSeconds=null) {
  const chargedAt=Number(invoice?.status_transitions?.paid_at);
  const validCharge=invoice?.status==="paid"&&invoice?.paid===true&&
    Number.isSafeInteger(chargedAt)&&chargedAt>0&&
    Number.isSafeInteger(Number(invoice?.amount_paid))&&invoice.amount_paid>0;
  const initial=invoice?.billing_reason==="subscription_create";
  const renewal=invoice?.billing_reason==="subscription_cycle";
  const windowSeconds=initial?30*DAY_SECONDS:renewal?5*DAY_SECONDS:0;
  const prior=Number(priorCancellationSeconds);
  const trustedPrior=Number.isSafeInteger(prior)&&prior>0&&prior<=nowSeconds&&
    validCharge&&prior>=chargedAt ? prior : null;
  const effectiveAt=trustedPrior??nowSeconds;
  const age=effectiveAt-chargedAt;
  const eligible=Boolean(validCharge&&windowSeconds>0&&age>=0&&age<=windowSeconds);
  return {
    eligible,
    category:initial?"initial_30_days":renewal?"renewal_5_days":"manual_review",
    paidAt:validCharge?chargedAt:null,
    effectiveRequestAt:effectiveAt,
    deadlineAt:validCharge&&windowSeconds>0?chargedAt+windowSeconds:null
  };
}
export function mostRecentPaidInvoice(invoices,subscriptionId) {
  if(!Array.isArray(invoices))return null;
  return invoices.filter(invoice=>{
    const owned=invoice.subscription===subscriptionId||
      invoice.parent?.subscription_details?.subscription===subscriptionId;
    return owned&&invoice.status==="paid"&&invoice.paid===true&&
      Number.isSafeInteger(invoice.amount_paid)&&invoice.amount_paid>0&&
      Number.isSafeInteger(invoice.status_transitions?.paid_at)&&
      invoice.status_transitions.paid_at>0;
  }).sort((a,b)=>
    b.status_transitions.paid_at-a.status_transitions.paid_at)[0]||null;
}
