// First-stage Spy Dialer authorized-agent research adapter.
// Sources: https://www.spydialer.com/optout
//          https://www.spydialer.com/notice-at-collection
// This adapter is deliberately FIXTURE ONLY. Public agent support does not
// amount to permission for bot submission, CAPTCHA solving or live scraping.
export const SPYDIALER_PROCESS=Object.freeze({
  provider:'Spy Dialer',
  officialOptoutUrl:'https://www.spydialer.com/optout',
  agentPolicyEvidence:'https://www.spydialer.com/notice-at-collection',
  stages:Object.freeze([
    'name_email_and_agent_role',
    'human_anti_bot_check',
    'emailed_form_link',
    'record_matching_form',
    'provider_request_confirmation',
    'independent_removal_verification'
  ]),
  agentEmailLink:true,
  subjectEmailConfirmation:true,
  finalSubmissionAutomated:false,
  productionSelectorsVerified:false,
  liveProviderAdapterEnabled:false
});

export const SPYDIALER_FIXTURE_HOST='fixture.privacyducks.invalid';
export const SPYDIALER_FIXTURE_URL='https://fixture.privacyducks.invalid/spydialer-agent-form';
export const SPYDIALER_FIXTURE_VALUES=Object.freeze({
  agent_first_name:'Demo',
  agent_last_name:'Operator',
  agent_email:'demo.operator@example.invalid',
  subject_first_name:'Sample',
  subject_middle_name:'Q',
  subject_last_name:'Person',
  subject_email:'sample.person@example.invalid'
});

const LABELS=Object.freeze({
  agent_first_name:'Agent First Name',
  agent_last_name:'Agent Last Name',
  agent_email:'Agent Email',
  subject_first_name:'First Name',
  subject_middle_name:'Middle Name',
  subject_last_name:'Last Name',
  subject_email:'Email Address'
});
const FIELDS=Object.freeze([
 'agent_first_name','agent_last_name','agent_email','subject_first_name',
 'subject_middle_name','subject_last_name','subject_email'
]);

function operator(reason,fieldsFilled=0){
 return Object.freeze({status:'needs_operator',reason,fieldsFilled,
  submitted:false,removed:false,verificationRequired:'human'});
}
const validText=v=>typeof v==='string'&&v.length>0&&v.length<=120&&
  !/[\r\n\u0000-\u001f]/.test(v);
const validFixtureEmail=v=>typeof v==='string'&&
 /^[a-z0-9._+-]+@example\.invalid$/.test(v);

/**
 * Fixture-only preparer demonstrating the distinct agent and subject fields.
 * Never loads the provider, clicks Continue, checks a consent box, completes
 * the human anti-bot challenge, follows an email link or submits any form.
 * On real providers, operationally verified selectors and server-side
 * identity/authorization checks MUST be added independently.
 */
export async function prepareSpyDialerFixtureDraft(page,values=SPYDIALER_FIXTURE_VALUES,{
  operatorApproved=false,fixtureOnly=false
}={}){
 if(operatorApproved!==true||fixtureOnly!==true)
  return operator('fixture_approval_missing');
 if(typeof page?.url!=='function'||page.url()!==SPYDIALER_FIXTURE_URL)
  return operator('live_provider_execution_not_approved');
 if(!values||Object.keys(values).length!==FIELDS.length||
    FIELDS.some(k=>!Object.prototype.hasOwnProperty.call(values,k)))
  return operator('field_contract_mismatch');
 if(FIELDS.some(k=>!validText(values[k])) ||
    !validFixtureEmail(values.agent_email)||
    !validFixtureEmail(values.subject_email)||
    values.agent_email===values.subject_email)
  return operator('fictional_values_required');

 // Human selection comes first; the pilot never chooses the agent role.
 const role=page.getByLabel('I am',{exact:true});
 if(await role.count()!==1||!await role.isVisible()||!await role.isEnabled())
  return operator('agent_mode_not_verifiable');
 const chosen=await role.inputValue();
 if(chosen!=='agent_fixture')
  return operator('operator_must_choose_agent');

 const planned=[];
 for(const key of FIELDS){
  const locator=page.getByLabel(LABELS[key],{exact:true});
  if(await locator.count()!==1||
     !await locator.isVisible()||!await locator.isEnabled())
   return operator('field_not_unique_visible_or_enabled');
  planned.push([locator,values[key]]);
 }
 let filled=0;
 try{
  for(const [locator,value] of planned){
   await locator.fill(value,{timeout:5000});
   filled++;
  }
 }catch{
  return operator('field_preparation_interrupted',filled);
 }
 // The provider's first-stage anti-bot requirement and consent checkbox are
 // explicitly NOT completed by this automation.
 return Object.freeze({
  status:'prepared_not_submitted',
  reason:'human_challenge_and_email_link_required',
  fieldsFilled:filled,submitted:false,removed:false,
  verificationRequired:'human_anti_bot_then_email_link',
  providerFirstStageSubmitted:false
 });
}
