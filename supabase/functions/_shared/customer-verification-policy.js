// Pure fail-closed policy helpers used by the protected Verification Center.
// No external web access, OTP processing, CAPTCHA handling or provider submission.
export const VERIFICATION_CUSTOMER_METHODS=Object.freeze([
 'customer_email','sms','captcha','identity','phone_call','other'
]);
export const VERIFICATION_CUSTOMER_STATES=Object.freeze([
 'awaiting_customer','ready_for_operator','postponed','expired','closed'
]);
export function safeProviderSourceUrl(value,domain){
 if(typeof value!=='string'||value.length>500||
    typeof domain!=='string'||!domain)return false;
 try{
  const url=new URL(value),host=url.hostname.toLowerCase(),d=domain.toLowerCase();
  return url.protocol==='https:'&&!url.username&&!url.password&&!url.hash&&
   (host===d||host.endsWith('.'+d));
 }catch{return false;}
}
export function reviewedRuleAllowsCustomerMethod(rule,method){
 return !!rule&&rule.rule_status==='reviewed'&&
   VERIFICATION_CUSTOMER_METHODS.includes(method)&&
   Array.isArray(rule.methods)&&rule.methods.includes(method);
}
export function customerReadinessTransitionAllowed(previous,action){
 if(!VERIFICATION_CUSTOMER_STATES.includes(previous))return false;
 if(action==='customer_ready')return previous==='awaiting_customer'||previous==='postponed';
 if(action==='customer_later')return previous==='awaiting_customer'||previous==='ready_for_operator';
 return false;
}
