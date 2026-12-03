import {membershipPreview} from "./billing-preview.mjs";
export function reconcilePreview(local,sub,price,now=Date.now()){
 if(!local||sub?.id!==local.stripe_subscription_id||sub.customer!==local.stripe_customer_id||sub.metadata?.user_id!==local.user_id||sub.metadata?.plan_code!==local.plan_code)throw Error("Subscription ownership mismatch");
 const remote=membershipPreview(sub,price);
 const differences=[];
 if(local.status!==remote.status)differences.push("membership_status");
 const period=Number(sub.current_period_end)*1000,localPeriod=Date.parse(local.current_period_end||"");
 if(!Number.isFinite(period)||period<=0||!Number.isFinite(localPeriod)||Math.abs(period-localPeriod)>1000)differences.push("period_end");
 if(Boolean(local.cancel_at_period_end)!==Boolean(sub.cancel_at_period_end))differences.push("cancellation_flag");
 const expired=!Number.isFinite(period)||period<=now;
 return {sandbox:true,mode:"read_only",local_status:local.status,remote_status:remote.status,differences,requires_review:differences.length>0||expired||!remote.fulfillment_allowed,fulfillment_safe_preview:differences.length===0&&!expired&&remote.fulfillment_allowed,writes:0};
}
