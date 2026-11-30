// Generic customer email only when consent predates a real, eligible task.
// Never requests or forwards a code, auto-submits a provider form, or guesses TTL.
import {challengeTiming} from "./verification-reminder-policy.js";
export function eligibleVerificationEmailKind(action,pref,now=Date.now()){
 if(!action||pref?.enabled!==true)return null;
 if(challengeTiming(action,now).provider_status!=="not_started")return null;
 const kind=action.state==="awaiting_customer"?"assignment":
  action.state==="postponed"?"followup":null;
 if(!kind)return null;
 const trigger=Date.parse(kind==="assignment"?action.requested_at||"":
  action.dashboard_followup_at||"");
 const consent=Date.parse(pref.consented_at||"");
 if(!Number.isFinite(trigger)||trigger>now||
    !Number.isFinite(consent)||consent>trigger)return null;
 return kind;
}
export const VERIFICATION_EMAIL_SUBJECT=
 "PrivacyDucks: Verification task needs your attention";
export const VERIFICATION_EMAIL_TEXT=
 "A PrivacyDucks verification task needs your attention. "+
 "Please sign in to review it at https://privacyducks.com/managed.html. "+
 "We will never ask you to reply with passwords, text-message codes, "+
 "or identity documents. Manage notification preferences in your account. "+
 "If the provider requires identity verification, use only its official website. "+
 "Support: support@privacyducks.com";
