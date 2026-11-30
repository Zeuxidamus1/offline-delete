import test from 'node:test';
import assert from 'node:assert/strict';
import {
 COURT_RECORDS_HOSTS,COURT_RECORDS_PRIVACY_POLICY,validatedHttpsUrl,
 isCourtRecordsSite,planRemovalTask,groupResearchSites
} from '../automation/hybrid-route-planner.mjs';

const secureCase=Object.freeze({
 entitlementVerified:true,signedAuthorizationVerified:true,exactRecordConfirmed:true
});
const audit={
 email_submission_status:'accepted_by_provider',
 authorized_agent_status:'explicitly_supported',
 evidence_type:'provider_policy',
 evidence_url:'https://www.example.com/privacy',
 reviewed_at:'2026-11-28T00:00:00Z',
 candidate_email:'privacy@example.com'
};
const provider={
 siteSlug:'example-provider',hostname:'www.example.com',integration_status:'verified',
 terms_reviewed:true,audit,
 channel:{accepted_channel:'email',automated_delivery_approved:true,
 recipient_email:'privacy@example.com'}
};
const now='2026-11-29T00:00:00Z';

test('Court Records controller includes exactly 49 source states but excludes misspelled Massachusetts',()=>{
 assert.equal(COURT_RECORDS_HOSTS.length,49);
 assert.ok(isCourtRecordsSite('massachusettscourtrecords.us'));
 assert.equal(isCourtRecordsSite('massachusetsscourtrecords.us'),false);
 assert.equal(isCourtRecordsSite('attackercourtrecords.us'),false);
 assert.equal(COURT_RECORDS_PRIVACY_POLICY.automaticSubmissionApproved,false);
});

test('refuses invalid, offsite, nonsecure or credentialed URLs',()=>{
 assert.equal(validatedHttpsUrl('https://evil.com/submit','example.com'),null);
 assert.equal(validatedHttpsUrl('http://example.com','example.com'),null);
 assert.equal(validatedHttpsUrl('https://x:y@example.com/submit','example.com'),null);
 assert.equal(validatedHttpsUrl('https://example.com.evil.org/submit','example.com'),null);
 assert.equal(validatedHttpsUrl('https://www.example.com/optout','example.com'),
   'https://www.example.com/optout');
});

test('no route without verified entitlement, authorization and exact record',()=>{
 assert.equal(planRemovalTask({provider,caseState:{},now}).reason,'paid_entitlement_not_verified');
 assert.equal(planRemovalTask({provider,caseState:{entitlementVerified:true},now})
   .reason,'signed_authorization_not_verified');
 assert.equal(planRemovalTask({provider,caseState:{...secureCase,exactRecordConfirmed:false},now})
   .reason,'exact_listing_not_confirmed');
});

test('email planning is explicitly gated and side effect free',()=>{
 const plan=planRemovalTask({caseState:secureCase,provider,now});
 assert.equal(plan.channel,'email');
 assert.equal(plan.state,'eligible_for_existing_dispatch_gate');
 assert.equal(plan.networkEffect,false);
 assert.equal(plan.submitted,false);
 assert.equal(plan.removed,false);
});

test('rejects email with unverified agent, stale policy or mismatched address',()=>{
 for(const overrides of [
  {audit:{...audit,authorized_agent_status:'conditional_policy'}},
  {audit:{...audit,reviewed_at:'2025-01-01T00:00:00Z'}},
  {audit:{...audit,candidate_email:'a@wrong.example'}},
  {audit:{...audit,evidence_type:'independent_guide'}},
  {audit:{...audit,evidence_url:'https://unrelated.example.net/privacy'}},
  {channel:{...provider.channel,automated_delivery_approved:false}},
  {terms_reviewed:false}
 ]) {
  const p={...provider,...overrides};
  assert.notEqual(planRemovalTask({provider:p,caseState:secureCase,now}).channel,'email',
    JSON.stringify(overrides));
 }
});

test('browser preparation requires explicit agent and adapter review; cannot submit',()=>{
 const approved={...provider,
  channel:{accepted_channel:'form',submission_url:'https://www.example.com/optout'},
  supervised_adapter_reviewed:true};
 const ready=planRemovalTask({provider:approved,caseState:secureCase,now});
 assert.equal(ready.state,'supervised_prepare');
 assert.equal(ready.networkEffect,false);
 assert.equal(ready.submitted,false);
 const unreviewed=planRemovalTask({
  provider:{...approved,supervised_adapter_reviewed:false},caseState:secureCase,now
 });
 assert.equal(unreviewed.state,'needs_operator');
});

test('Court Records covered-person email always needs operator and eligibility proof',()=>{
 const court={...provider,siteSlug:'florida-courtrecords',
  hostname:'floridacourtrecords.us'};
 const general=planRemovalTask({provider:court,caseState:secureCase,
   request:{kind:'general_deletion'},now});
 assert.equal(general.channel,'browser');
 assert.equal(general.state,'needs_operator');
 const unspecified=planRemovalTask({provider:court,caseState:secureCase,
   request:{kind:'covered_person_removal'},now});
 assert.equal(unspecified.channel,'none');
 const covered=planRemovalTask({provider:court,caseState:secureCase,
   request:{kind:'covered_person_removal',eligibilityDocumented:true},now});
 assert.equal(covered.channel,'email');
 assert.equal(covered.state,'needs_operator');
 assert.equal(covered.publishedRecipient,'privacy@courtrecords.us');
 assert.equal(covered.networkEffect,false);
});

test('research grouping deduplicates shared operator without creating sends',()=>{
 const groups=groupResearchSites([
  {hostname:'floridacourtrecords.us'},
  {hostname:'louisianacourtrecords.us'},
  {hostname:'floridacourtrecords.us'},
  {hostname:'peoplefinders.com'}
 ]);
 const court=groups.find(g=>g.controller==='courtrecords.us');
 assert.equal(court.siteCount,2);
 assert.equal(court.requestsSent,0);
 assert.equal(groups.length,2);
});
