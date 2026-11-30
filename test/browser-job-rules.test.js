import test from 'node:test';
import assert from 'node:assert/strict';
import {eligibilityCheck,preparationCheck,trustedHttpsUrl,QUEUE_STATES,ADMIN_DECISIONS}
  from '../supabase/functions/_shared/browser-job-rules.js';
const now='2026-11-29T20:00:00Z';
const user='aaaa1111-1111-4111-8111-aaaaaaaaaaaa';
const c='bbbb2222-2222-4222-8222-bbbbbbbbbbbb';
const m='cccc3333-3333-4333-8333-cccccccccccc';
const a='dddd4444-4444-4444-8444-dddddddddddd';
const eligible={
 task:{id:'e',user_id:user,case_id:c,site_slug:'sample',status:'research_needed'},
 caseRecord:{id:c,user_id:user,membership_id:m,authorization_id:a,status:'active'},
 membership:{id:m,user_id:user,status:'active',plan_code:'basic_monthly',
  stripe_subscription_id:'sub_fictional',current_period_end:'2026-12-29T20:00:00Z'},
 authorization:{id:a,user_id:user,membership_id:m,signed_at:'2026-11-28T20:00:00Z',
  signed_name:'Example Customer',revoked_at:null,plan_code:'basic_monthly'},
 profile:{user_id:user,consent_to_search:true},
 finding:{id:'f',user_id:user,match_status:'confirmed',
  listing_url:'https://www.sample.example.org/person/example'},
 site:{slug:'sample',domain:'sample.example.org',integration_status:'verified',terms_reviewed:true}
};
const reviewed={
 site:eligible.site,
 channel:{site_slug:'sample',accepted_channel:'form',
  submission_url:'https://www.sample.example.org/optout',
  reviewed_at:'2026-11-28T20:00:00Z'},
 audit:{site_slug:'sample',authorized_agent_status:'explicitly_supported',
  evidence_type:'provider_policy',evidence_url:'https://www.sample.example.org/privacy',
  reviewed_at:'2026-11-28T20:00:00Z'}
};
test('active, signed, paid, exact confirmed finding can enter review queue',()=>{
 assert.equal(eligibilityCheck(eligible,now).ok,true);
});
test('payment, auth, ownership, consent, match and expiry fail closed',()=>{
 const changes=[
  {membership:{...eligible.membership,status:'canceled'}},
  {membership:{...eligible.membership,stripe_subscription_id:null}},
  {membership:{...eligible.membership,current_period_end:'2026-11-01T20:00:00Z'}},
  {authorization:{...eligible.authorization,revoked_at:'2026-11-28'}},
  {authorization:{...eligible.authorization,user_id:'another'}},
  {profile:{...eligible.profile,consent_to_search:false}},
  {finding:{...eligible.finding,match_status:'possible'}},
  {finding:{...eligible.finding,listing_url:'https://sample.example.org.evil.com/u'}},
  {site:{...eligible.site,slug:'different'}},
  {caseRecord:{...eligible.caseRecord,status:'awaiting_review'}}
 ];
 for(const change of changes)
  assert.equal(eligibilityCheck({...eligible,...change},now).ok,false,JSON.stringify(change));
});
test('URLs must be HTTPS, on expected provider host without credentials',()=>{
 for(const url of ['http://sample.example.org/x','https://evil.com/x',
  'https://sample.example.org.evil.com/x',
  'https://user:pass@sample.example.org/x','https://sample.example.org:8080/x',
  'https://127.0.0.1/x'])
  assert.equal(trustedHttpsUrl(url,'sample.example.org'),null,url);
 assert.equal(trustedHttpsUrl('https://www.sample.example.org/optout','sample.example.org'),
  'https://www.sample.example.org/optout');
});
test('form preparation requires current provider and explicit agent approval',()=>{
 assert.equal(preparationCheck(reviewed,now).ok,true);
 for(const change of [
  {site:{...reviewed.site,terms_reviewed:false}},
  {site:{...reviewed.site,integration_status:'review_pending'}},
  {audit:{...reviewed.audit,authorized_agent_status:'conditional_policy'}},
  {audit:{...reviewed.audit,evidence_url:'https://unrelated.org/privacy'}},
  {audit:{...reviewed.audit,reviewed_at:'2025-01-01T00:00:00Z'}},
  {channel:{...reviewed.channel,accepted_channel:'unverified'}},
  {channel:{...reviewed.channel,submission_url:'https://other.org/form'}}
 ])assert.equal(preparationCheck({...reviewed,...change},now).ok,false,JSON.stringify(change));
});
test('queue has no submitted or removed state',()=>{
 assert.ok(!QUEUE_STATES.includes('submitted'));
 assert.ok(!QUEUE_STATES.includes('verified_removed'));
 assert.deepEqual(ADMIN_DECISIONS,['approve_prepare','needs_operator','block','cancel']);
});
