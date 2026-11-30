// Side-effect-free checks shared by the protected browser queue API.
// Never import customer profile values into browser logs or telemetry.
export const QUEUE_STATES=Object.freeze([
 'review_pending','approved_to_prepare','needs_operator',
 'prepared_not_submitted','blocked','cancelled'
]);
export const ADMIN_DECISIONS=Object.freeze([
 'approve_prepare','needs_operator','block','cancel'
]);
const ok=()=>({ok:true,reason:'eligible'});
const no=reason=>({ok:false,reason});
const equal=(a,b)=>typeof a==='string'&&a.length>0&&a===b;
export function trustedHttpsUrl(value,expectedDomain){
 if(typeof value!=='string'||value.length<12||value.length>1500||
    typeof expectedDomain!=='string')return null;
 const domain=expectedDomain.trim().toLowerCase().replace(/^www\./,'');
 if(!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(domain))return null;
 try{
  const url=new URL(value);
  const host=url.hostname.toLowerCase();
  if(url.protocol!=='https:'||url.username||url.password||
     (url.port&&url.port!=='443')||url.hash||
     !(host===domain||host.endsWith('.'+domain))||
     /^[0-9.]+$/.test(host)||host.includes(':'))return null;
  return url.href;
 }catch{return null}
}
export function eligibilityCheck(input={},now=new Date().toISOString()){
 const {task,caseRecord,membership,authorization,profile,finding,site}=input;
 if(!task||!caseRecord||!membership||!authorization||!profile||!finding||!site)
   return no('required_record_missing');
 const id=task.user_id;
 if(!equal(id,caseRecord.user_id)||!equal(id,membership.user_id)||
    !equal(id,authorization.user_id)||!equal(id,finding.user_id)||
    !equal(id,profile.user_id))
   return no('ownership_mismatch');
 if(!equal(task.case_id,caseRecord.id)||
    !equal(caseRecord.membership_id,membership.id)||
    !equal(caseRecord.authorization_id,authorization.id)||
    !equal(authorization.membership_id,membership.id))
   return no('relationship_mismatch');
 if(!equal(task.site_slug,site.slug))
   return no('site_mismatch');
 if(caseRecord.status!=='active'||
    !['research_needed','manual_action','ready_to_send','customer_action'].includes(task.status))
   return no('case_or_task_not_active');
 if(membership.status!=='active'||
    !['basic_monthly','plus_monthly'].includes(membership.plan_code)||
    !membership.stripe_subscription_id)
   return no('paid_membership_not_verified');
 const expires=Date.parse(membership.current_period_end||'');
 const checked=Date.parse(now);
 if(!Number.isFinite(expires)||!Number.isFinite(checked)||expires<=checked)
   return no('paid_membership_not_current');
 if(authorization.revoked_at||!authorization.signed_at||
    !String(authorization.signed_name||'').trim() ||
    authorization.plan_code!==membership.plan_code)
   return no('signed_authorization_not_current');
 if(profile.consent_to_search!==true)
   return no('customer_consent_not_current');
 if(finding.match_status!=='confirmed'||!trustedHttpsUrl(finding.listing_url,site.domain))
   return no('confirmed_exact_listing_not_verified');
 return ok();
}
export function preparationCheck(input={},now=new Date().toISOString()){
 const {site,channel,audit}=input;
 if(!site||!channel||!audit)return no('provider_review_missing');
 if(site.integration_status!=='verified'||site.terms_reviewed!==true)
   return no('site_not_approved');
 if(channel.site_slug!==site.slug||audit.site_slug!==site.slug)
   return no('provider_registry_mismatch');
 if(channel.accepted_channel!=='form'||
    !trustedHttpsUrl(channel.submission_url,site.domain))
   return no('approved_form_missing');
 if(audit.authorized_agent_status!=='explicitly_supported')
   return no('agent_permission_not_explicit');
 if(!['provider_policy','provider_correspondence'].includes(audit.evidence_type)||
    !trustedHttpsUrl(audit.evidence_url,site.domain))
   return no('first_party_proof_missing');
 const reviewed=Date.parse(audit.reviewed_at||'');
 const channelReviewed=Date.parse(channel.reviewed_at||'');
 const current=Date.parse(now),window=180*86400000;
 if(!Number.isFinite(current)||!Number.isFinite(reviewed)||!Number.isFinite(channelReviewed)||
    reviewed>current||channelReviewed>current||
    current-reviewed>window||current-channelReviewed>window)
   return no('provider_policy_review_stale');
 return ok();
}
