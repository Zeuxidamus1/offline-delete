// PrivacyDucks: header-only, human-reviewed provider verification candidates.
// This must not parse bodies, links, codes, attachments, or forwarded messages.
import {
  mailHeader,emailsFromHeader,senderAddress,authResultsPassForSender
} from './gmail-worker.js';
export const VERIFIED_MAILBOX='support@privacyducks.com';
export const PROVIDER_CANDIDATE_DOMAINS=Object.freeze({
  spydialer:'spydialer.com'
});
export const REVIEW_STATES=Object.freeze([
  'linked_pending_human','waiting_for_customer','operator_reviewed',
  'expired','blocked'
]);
export const MESSAGE_ID_PATTERN=/^[a-zA-Z0-9_-]{8,64}$/;
export const JOB_REVIEW_STATES=Object.freeze([
  'review_pending','needs_operator','prepared_not_submitted'
]);
export function candidateFromMetadata(message,now=Date.now()){
 if(!message||!MESSAGE_ID_PATTERN.test(message.id||'')||
    !Array.isArray(message.labelIds) ||
    !message.labelIds.includes('INBOX') ||
    message.labelIds.includes('SPAM')||message.labelIds.includes('TRASH'))
  return null;
 const sender=senderAddress(message);
 if(!sender||!authResultsPassForSender(message,sender))return null;
 const domain=sender.split('@')[1]?.toLowerCase();
 // A candidate is NOT an authorized sender or proof of request completion.
 // Broaden only after a reviewed first-party sender-domain verification.
 const siteSlug=Object.keys(PROVIDER_CANDIDATE_DOMAINS)
  .find(x=>domain===PROVIDER_CANDIDATE_DOMAINS[x]||
    domain?.endsWith('.'+PROVIDER_CANDIDATE_DOMAINS[x]));
 if(!siteSlug)return null;
 const intended=['To','Cc','Delivered-To','X-Original-To'].some(name=>
  mailHeader(message,name).some(value=>
    emailsFromHeader(value).includes(VERIFIED_MAILBOX)));
 if(!intended)return null;
 const when=Number(message.internalDate);
 const age=now-when;
 if(!Number.isSafeInteger(when)||!Number.isFinite(now)||
    age<0||age>30*86400000)return null;
 return Object.freeze({
  gmail_message_id:message.id,
  site_slug:siteSlug,
  sender_domain:domain,
  received_at:new Date(when).toISOString(),
  status:'unlinked_needs_operator'
 });
}
export function verifiedJobAssociation(input={}){
 const {job,task,caseRecord,membership,authorization,profile,finding,site}=input;
 if(!job||!task||!caseRecord||!membership||!authorization||!profile||!finding||!site)
  return Object.freeze({ok:false,reason:'case_context_missing'});
 if(!JOB_REVIEW_STATES.includes(job.status)||
    job.site_slug!=='spydialer'||site.slug!=='spydialer'||
    task.site_slug!==site.slug||
    job.task_id!==task.id||job.case_id!==task.case_id||
    job.user_id!==task.user_id||job.finding_id!==finding.id)
  return Object.freeze({ok:false,reason:'job_not_eligible'});
 if(task.case_id!==caseRecord.id||task.user_id!==caseRecord.user_id||
    membership.id!==caseRecord.membership_id||
    authorization.id!==caseRecord.authorization_id||
    membership.user_id!==task.user_id||authorization.user_id!==task.user_id||
    authorization.membership_id!==membership.id||
    authorization.plan_code!==membership.plan_code||
    profile.user_id!==task.user_id||finding.user_id!==task.user_id||
    !['research_needed','manual_action','ready_to_send','customer_action'].includes(task.status)||
    finding.match_status!=='confirmed'||
    caseRecord.status!=='active'||membership.status!=='active'||
    !['basic_monthly','plus_monthly'].includes(membership.plan_code)||
    !membership.stripe_subscription_id||
    !Number.isFinite(Date.parse(membership.current_period_end||''))||
    Date.parse(membership.current_period_end)<=Date.now()||
    !authorization.signed_at||!String(authorization.signed_name||'').trim()||
    !!authorization.revoked_at||profile.consent_to_search!==true)
  return Object.freeze({ok:false,reason:'current_customer_approval_required'});
 try{
  const listing=new URL(finding.listing_url);
  if(listing.protocol!=='https:'||listing.username||listing.password||
     !(listing.hostname==='spydialer.com'||listing.hostname.endsWith('.spydialer.com')))
   return Object.freeze({ok:false,reason:'listing_not_verified'});
 }catch{return Object.freeze({ok:false,reason:'listing_not_verified'});}
 return Object.freeze({ok:true,reason:'operator_may_link_for_review'});
}
