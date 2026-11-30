import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
 SPYDIALER_EMAIL_WINDOW_HOURS,verificationDeadline,
 caseHintFromSubject,suggestedCaseFromMetadata
} from '../supabase/functions/_shared/provider-verification-triage.js';

const NOW=Date.UTC(2026,10,29,20,0,0);
const id='11111111-1111-4111-8111-111111111111';
function mail({
 subject='Your Spy Dialer request PD-26-000123',
 sender='noreply@spydialer.com',
 to='support@privacyducks.com',
 results='mx.google.com; dkim=pass header.i=@spydialer.com; dmarc=pass header.from=spydialer.com',
 received=NOW-3600000
}={}){
 return {
  id:'987abc1290abdef9',labelIds:['INBOX'],
  internalDate:String(received),
  payload:{headers:[
   {name:'From',value:sender},{name:'To',value:to},
   {name:'Authentication-Results',value:results},
   {name:'Subject',value:subject}
  ]}
 };
}
function jobs(){
 return [{id,site_slug:'spydialer',case_number:'26-000123',status:'needs_operator'}];
}
test('24-hour timer derived from Gmail receipt, not an email token',()=>{
 assert.equal(SPYDIALER_EMAIL_WINDOW_HOURS,24);
 const receipt=new Date(NOW-3600000).toISOString();
 const regular=verificationDeadline(receipt,'linked_pending_human',NOW);
 assert.equal(regular.deadline_state,'pending');
 assert.equal(regular.minutes_remaining,23*60);
 assert.equal(regular.expires_at,new Date(NOW+23*3600000).toISOString());
 assert.equal(verificationDeadline(new Date(NOW-22*3600000).toISOString(),
  'linked_pending_human',NOW).deadline_state,'expiring_soon');
 assert.equal(verificationDeadline(new Date(NOW-23*3600000).toISOString(),
  'waiting_for_customer',NOW).deadline_state,'expiring_soon');
 assert.equal(verificationDeadline(new Date(NOW-24*3600000).toISOString(),
  'waiting_for_customer',NOW).deadline_state,'expired');
 assert.equal(verificationDeadline(new Date(NOW-30*3600000).toISOString(),
  'linked_pending_human',NOW).deadline_state,'expired');
 assert.equal(verificationDeadline(receipt,'operator_reviewed',NOW).deadline_state,'manually_reviewed');
 assert.equal(verificationDeadline(receipt,'blocked',NOW).deadline_state,'blocked');
 assert.equal(verificationDeadline('invalid','linked_pending_human',NOW).deadline_state,'unknown');
 assert.equal(verificationDeadline(new Date(NOW+3600000).toISOString(),
  'linked_pending_human',NOW).deadline_state,'unknown');
});
test('Only a single strict case marker in one subject can be a hint',()=>{
 assert.equal(caseHintFromSubject(mail()),'26-000123');
 assert.equal(caseHintFromSubject(mail({subject:'Please complete your opt-out'})),null);
 assert.equal(caseHintFromSubject(mail({subject:'PD-26-000123 vs PD-26-000124'})),null);
 assert.equal(caseHintFromSubject(mail({subject:'PD-26-000123 PD-26-000123'})),null);
 assert.equal(caseHintFromSubject(mail({subject:'PD-26-1234'})),null);
 assert.equal(caseHintFromSubject({...mail(),payload:{headers:[
  ...mail().payload.headers,{name:'Subject',value:'PD-26-000123'}]}}),null);
});
test('Suggest only one exact existing queue job and never confirm identity',()=>{
 const result=suggestedCaseFromMetadata(mail(),jobs(),NOW);
 assert.equal(result.job_id,id);
 assert.equal(result.case_number,'26-000123');
 assert.equal(result.evidence,'untrusted_subject_case_marker');
 assert.equal(result.verified_customer_match,false);
 assert.equal(result.requires_manual_confirmation,true);
 assert.equal(suggestedCaseFromMetadata(mail(),[],NOW),null);
 assert.equal(suggestedCaseFromMetadata(mail(),[...jobs(),...jobs()],NOW),null);
 assert.equal(suggestedCaseFromMetadata(mail(),[{
  ...jobs()[0],status:'cancelled'}],NOW),null);
 assert.equal(suggestedCaseFromMetadata(mail(),[{
  ...jobs()[0],case_number:'26-000124'}],NOW),null);
 assert.equal(suggestedCaseFromMetadata(mail(),[{
  ...jobs()[0],site_slug:'different'}],NOW),null);
});
test('Spoofed sender or wrong recipient can never provide case suggestion',()=>{
 assert.equal(suggestedCaseFromMetadata(mail({sender:'phish@other.example'}),jobs(),NOW),null);
 assert.equal(suggestedCaseFromMetadata(mail({to:'attacker@example.com'}),jobs(),NOW),null);
 assert.equal(suggestedCaseFromMetadata(mail({
  results:'mx.google.com; dmarc=fail header.from=spydialer.com'}),jobs(),NOW),null);
 assert.equal(suggestedCaseFromMetadata(mail({
  subject:'PD-26-000123 PD-26-000124'}),jobs(),NOW),null);
 assert.equal(suggestedCaseFromMetadata(mail({
  received:NOW-31*86400000}),jobs(),NOW),null);
});
test('Edge Function expiration and matching gates remain fail closed',()=>{
 const edge=readFileSync(new URL('../supabase/functions/gmail-verification-review/index.ts',import.meta.url),'utf8');
 for(const term of [
  'suggestedCaseFromMetadata','verificationDeadline','format","metadata"',
  '"Authentication-Results","Subject"','verifiedJobAssociation(context||{}).ok',
  'deadline.deadline_state==="expired"','body.confirmed_customer_match!==true',
  'case_suggestions_unverified:true','automatic_case_linking:false',
  'expires_at','case_suggestions_enabled:true'
 ])assert.ok(edge.includes(term),term);
 assert.ok(!edge.includes('format","full"'));
 assert.ok(!edge.includes('messages/modify'));
 assert.ok(!edge.includes('messages/send'));
 assert.ok(!edge.includes('verified_removed:true'));
 const ui=readFileSync(new URL('../pages/auth.js',import.meta.url),'utf8');
 for(const term of [
  'Possible case ', 'untrusted email subject reference',
  'Estimated verification window expired','Urgent: less than three hours remain.',
  'confirmed_customer_match:checkbox.checked',
  'I inspected this email in Gmail'
 ])assert.ok(ui.includes(term),term);
});
