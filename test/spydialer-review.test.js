import test from 'node:test';
import assert from 'node:assert/strict';
import {
 prepareSpyDialerFixtureDraft,SPYDIALER_FIXTURE_URL,
 SPYDIALER_FIXTURE_VALUES,SPYDIALER_PROCESS
} from '../automation/spydialer-review-adapter.mjs';
import {SPYDIALER_FIXTURE_HTML} from '../automation/spydialer-fixture.mjs';

function mockPage({
 url=SPYDIALER_FIXTURE_URL,role='agent_fixture',
 duplicate=null,hidden=null,disabled=null
}={}){
 const fills=[],calls=[];
 return {
  fills,calls,url:()=>url,
  getByLabel:(label,opts)=>{
   calls.push({label,exact:opts.exact});
   return {
    count:async()=>label===duplicate?2:1,
    isVisible:async()=>label!==hidden,
    isEnabled:async()=>label!==disabled,
    inputValue:async()=>role,
    fill:async(value)=>{
     fills.push({label,value});
    }
   };
  }
 };
}

test('provider publishes agent and consumer paths but requires human challenge and email link',()=>{
 assert.equal(SPYDIALER_PROCESS.agentEmailLink,true);
 assert.equal(SPYDIALER_PROCESS.subjectEmailConfirmation,true);
 assert.equal(SPYDIALER_PROCESS.finalSubmissionAutomated,false);
 assert.equal(SPYDIALER_PROCESS.productionSelectorsVerified,false);
 assert.equal(SPYDIALER_PROCESS.liveProviderAdapterEnabled,false);
 assert.deepEqual([...SPYDIALER_PROCESS.stages],[
  'name_email_and_agent_role','human_anti_bot_check',
  'emailed_form_link','record_matching_form',
  'provider_request_confirmation','independent_removal_verification'
 ]);
});

test('fixture separates exact labels for agent from subject and never submits',async()=>{
 const page=mockPage();
 const result=await prepareSpyDialerFixtureDraft(
  page,SPYDIALER_FIXTURE_VALUES,{operatorApproved:true,fixtureOnly:true}
 );
 assert.equal(result.status,'prepared_not_submitted');
 assert.equal(result.fieldsFilled,7);
 assert.equal(result.submitted,false);
 assert.equal(result.removed,false);
 assert.equal(result.providerFirstStageSubmitted,false);
 assert.equal(result.verificationRequired,'human_anti_bot_then_email_link');
 assert.equal(page.fills.find(f=>f.label==='Agent Email')?.value,
  SPYDIALER_FIXTURE_VALUES.agent_email);
 assert.equal(page.fills.find(f=>f.label==='Email Address')?.value,
  SPYDIALER_FIXTURE_VALUES.subject_email);
 assert.notEqual(SPYDIALER_FIXTURE_VALUES.agent_email,
  SPYDIALER_FIXTURE_VALUES.subject_email);
 assert.ok(page.calls.every(x=>x.exact===true));
});

test('refuses fixture without operator, exact page and manually chosen role',async()=>{
 const examples=[
  [mockPage(),{operatorApproved:false,fixtureOnly:true},'fixture_approval_missing'],
  [mockPage(),{operatorApproved:true,fixtureOnly:false},'fixture_approval_missing'],
  [mockPage({url:'https://www.spydialer.com/optout'}),
    {operatorApproved:true,fixtureOnly:true},'live_provider_execution_not_approved'],
  [mockPage({role:'self'}),
    {operatorApproved:true,fixtureOnly:true},'operator_must_choose_agent'],
  [mockPage({duplicate:'I am'}),
    {operatorApproved:true,fixtureOnly:true},'agent_mode_not_verifiable'],
  [mockPage({hidden:'Agent First Name'}),
    {operatorApproved:true,fixtureOnly:true},'field_not_unique_visible_or_enabled'],
  [mockPage({disabled:'Email Address'}),
    {operatorApproved:true,fixtureOnly:true},'field_not_unique_visible_or_enabled'],
  [mockPage({duplicate:'Email Address'}),
    {operatorApproved:true,fixtureOnly:true},'field_not_unique_visible_or_enabled']
 ];
 for(const [page,approval,reason] of examples){
  const result=await prepareSpyDialerFixtureDraft(
   page,SPYDIALER_FIXTURE_VALUES,approval
  );
  assert.equal(result.status,'needs_operator',reason);
  assert.equal(result.reason,reason);
  assert.equal(page.fills.length,0,'Must preflight all fields before filling');
  assert.equal(result.submitted,false);
 }
});
test('rejects unverified or sensitive values and role collisions',async()=>{
 const examples=[
  {...SPYDIALER_FIXTURE_VALUES,agent_email:'agent@example.com'},
  {...SPYDIALER_FIXTURE_VALUES,subject_email:'customer@gmail.com'},
  {...SPYDIALER_FIXTURE_VALUES,subject_email:SPYDIALER_FIXTURE_VALUES.agent_email},
  {...SPYDIALER_FIXTURE_VALUES,agent_first_name:'A\nInjection'},
  {...SPYDIALER_FIXTURE_VALUES,dob:'1980-01-01'}
 ];
 for(const values of examples){
  const page=mockPage();
  const result=await prepareSpyDialerFixtureDraft(page,values,
   {operatorApproved:true,fixtureOnly:true});
  assert.equal(result.status,'needs_operator');
  assert.equal(page.fills.length,0);
 }
});
test('mock form visibly reserves human verification, checkbox, and Continue',()=>{
 for(const marker of [
  'agent-fields','Agent First Name','Agent Last Name','Agent Email',
  'First Name','Middle Name','Last Name','Email Address',
  'I authorize communications','Human anti-bot challenge required',
  'CONTINUE','formSubmissions','continueClicks'
 ])assert.ok(SPYDIALER_FIXTURE_HTML.includes(marker),marker);
});
