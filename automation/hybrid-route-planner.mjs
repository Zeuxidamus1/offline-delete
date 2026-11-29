// PrivacyDucks: side-effect-free hybrid removal planning.
// No customer data, outbound mail, browser actions, database queries or payments happen here.
// The existing protected database/email dispatch and supervised browser tools own execution.
const STATE_NAMES = Object.freeze([
  'alabama','alaska','arizona','arkansas','california','colorado',
  'connecticut','delaware','florida','georgia','hawaii','idaho','illinois',
  'indiana','iowa','kansas','kentucky','louisiana','maine','maryland',
  'massachusetts','michigan','minnesota','mississippi','missouri','montana',
  'nebraska','nevada','newhampshire','newjersey','newmexico','newyork',
  'northcarolina','northdakota','ohio','oklahoma','oregon','pennsylvania',
  'southcarolina','southdakota','tennessee','texas','utah','vermont',
  'virginia','washington','westvirginia','wisconsin','wyoming'
]);
// Exactly the 49 Court Records research entries; the source's misspelled Massachusetts
// domain is deliberately excluded. Listing does NOT mean that a site is reachable.
export const COURT_RECORDS_HOSTS = Object.freeze(
  STATE_NAMES.map(state => state+'courtrecords.us')
);
const COURT_RECORDS_SET = new Set(COURT_RECORDS_HOSTS);
export const COURT_RECORDS_PRIVACY_POLICY = Object.freeze({
  controller: 'courtrecords.us',
  publishedPrivacyEmail: 'privacy@courtrecords.us',
  source: 'https://courtrecords.us/optout/',
  emailScope: 'eligible_covered_person_removal_or_expungement_inquiry',
  generalRightsChannel: 'provider_privacy_rights_form',
  agentSubmissionApproved: false,
  automaticSubmissionApproved: false
});
function decision(channel,state,reason,extra={}) {
  return Object.freeze({
    channel,state,reason,networkEffect:false,submitted:false,removed:false,...extra
  });
}
export function validatedHttpsUrl(value, expectedHost) {
  try {
    const url = new URL(String(value || ''));
    if(url.protocol !== 'https:' || url.username || url.password ||
       (url.port && url.port !== '443') || !url.hostname) return null;
    const host = String(expectedHost || '').toLowerCase();
    // Do not let callers turn the bot into a generic URL opener.
    if(host && !(url.hostname.toLowerCase() === host ||
        url.hostname.toLowerCase().endsWith('.'+host))) return null;
    return url.href;
  } catch { return null; }
}
export function isCourtRecordsSite(value) {
  try {
    const host = String(value || '').toLowerCase().replace(/^www\./,'');
    return COURT_RECORDS_SET.has(host);
  } catch { return false; }
}
function emailMatches(a,b) {
  const x=String(a || '').trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x) &&
    x===String(b || '').trim().toLowerCase();
}
function isCurrentReview(date, now, maxAgeDays=180) {
  const reviewed=Date.parse(String(date||''));
  const instant=Date.parse(String(now||''));
  return Number.isFinite(reviewed) && Number.isFinite(instant) &&
    reviewed <= instant && instant - reviewed <= maxAgeDays*24*60*60*1000;
}
export function planRemovalTask({
  caseState={}, provider={}, request={}, now=new Date().toISOString()
}={}) {
  // These values must originate from trusted server-side checks, not a user-editable form.
  if(caseState.entitlementVerified !== true)
    return decision('none','blocked','paid_entitlement_not_verified');
  if(caseState.signedAuthorizationVerified !== true)
    return decision('none','blocked','signed_authorization_not_verified');
  if(caseState.exactRecordConfirmed !== true)
    return decision('none','blocked','exact_listing_not_confirmed');
  const slug=String(provider.siteSlug || '');
  if(!/^[a-z0-9][a-z0-9-]{1,78}$/.test(slug))
    return decision('none','blocked','invalid_provider_slug');

  // A shared inbox serves this network, but its published email instructions are
  // only for specific categories. Ordinary deletion requests go to the online form.
  // Never infer an individual's covered-person status from occupation, name or address.
  if(isCourtRecordsSite(provider.hostname)) {
    if(request.kind==='covered_person_removal' ||
       request.kind==='expungement_inquiry') {
      if(request.eligibilityDocumented !== true)
        return decision('none','needs_review','special_category_eligibility_unverified',
          {controller:COURT_RECORDS_PRIVACY_POLICY.controller});
      return decision('email','needs_operator',
        'published_special_category_email_requires_agent_and_per_site_review',{
          controller:COURT_RECORDS_PRIVACY_POLICY.controller,
          publishedRecipient:COURT_RECORDS_PRIVACY_POLICY.publishedPrivacyEmail,
          source:COURT_RECORDS_PRIVACY_POLICY.source
        });
    }
    return decision('browser','needs_operator',
      'ordinary_privacy_rights_request_uses_provider_form',{
        controller:COURT_RECORDS_PRIVACY_POLICY.controller,
        source:COURT_RECORDS_PRIVACY_POLICY.source
      });
  }

  const audit=provider.audit||{};
  const channel=provider.channel||{};
  const sendableEmail = audit.email_submission_status==='accepted_by_provider' &&
    audit.authorized_agent_status==='explicitly_supported' &&
    (audit.evidence_type==='provider_policy'
      ? !!validatedHttpsUrl(audit.evidence_url,String(provider.hostname||'').replace(/^www\./,''))
      : audit.evidence_type==='provider_correspondence' &&
        audit.directCorrespondenceVerified===true &&
        !!validatedHttpsUrl(audit.evidence_url)) &&
    isCurrentReview(audit.reviewed_at,now) &&
    channel.accepted_channel==='email' &&
    channel.automated_delivery_approved===true &&
    emailMatches(audit.candidate_email,channel.recipient_email) &&
    provider.integration_status==='verified' && provider.terms_reviewed===true;
  if(sendableEmail) {
    return decision('email','eligible_for_existing_dispatch_gate',
      'server_must_recheck_database_claim_and_sender_flags',{
        recipient:channel.recipient_email,siteSlug:slug
      });
  }

  const formUrl=validatedHttpsUrl(channel.submission_url,provider.hostname);
  if(channel.accepted_channel==='form' && formUrl) {
    if(provider.integration_status==='verified' &&
      provider.terms_reviewed===true &&
      audit.authorized_agent_status==='explicitly_supported' &&
      provider.supervised_adapter_reviewed===true) {
      return decision('browser','supervised_prepare',
        'operator_must_approve_final_submission_and_any_verification',{
          source:formUrl,siteSlug:slug
        });
    }
    return decision('browser','needs_operator',
      'form_route_known_but_agent_or_automation_approval_pending',{
        source:formUrl,siteSlug:slug
      });
  }
  return decision('none','research_required',
    'no_approved_submission_route',{siteSlug:slug});
}
// Shared controllers must not be counted as independently confirmed opt-outs.
// The result is a research grouping only. It never generates a send operation.
export function groupResearchSites(sites=[]) {
  const groups = new Map();
  for(const site of sites) {
    const host=String(site?.hostname || '').toLowerCase().replace(/^www\./,'');
    const key=isCourtRecordsSite(host)?'courtrecords.us':host;
    if(!key)continue;
    if(!groups.has(key))groups.set(key,new Set());
    groups.get(key).add(host);
  }
  return [...groups.entries()].map(([controller,hosts])=>Object.freeze({
    controller,sites:Object.freeze([...hosts].sort()),siteCount:hosts.size,
    requestsSent:0
  }));
}
