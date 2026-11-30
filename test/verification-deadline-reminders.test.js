import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
 challengeTiming,verifiedChallengeWindow,nextDashboardFollowup,
 DASHBOARD_FOLLOWUP_HOURS
} from '../supabase/functions/_shared/verification-reminder-policy.js';
const NOW=Date.UTC(2026,10,29,22,0,0);
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const iso=t=>new Date(t).toISOString();

test('a provider never has a guessed countdown without a verified issued challenge',()=>{
 const untimed=challengeTiming({state:'awaiting_customer'},NOW);
 assert.equal(untimed.provider_status,'not_started');
 assert.equal(untimed.provider_deadline_at,null);
 assert.equal(untimed.minutes_left,null);
 assert.equal(untimed.notification_sent,false);
 assert.equal(untimed.automated_verification_started,false);
 assert.equal(challengeTiming({provider_deadline_at:iso(NOW+7200000)},NOW).provider_status,'not_started');
});

test('real challenge expiry is computed from issuance and a manually reviewed lifetime',()=>{
 const stamp=iso(NOW-3600000);
 const window=verifiedChallengeWindow(stamp,1440,NOW);
 assert.equal(window.provider_deadline_at,iso(NOW+23*3600000));
 assert.equal(challengeTiming({...window},NOW).provider_status,'active');
 assert.equal(challengeTiming({
  provider_challenge_started_at:iso(NOW-60*60000),
  provider_deadline_at:iso(NOW+60*60000)
 },NOW).provider_status,'urgent');
 assert.equal(challengeTiming({
  provider_challenge_started_at:iso(NOW-120*60000),
  provider_deadline_at:iso(NOW+120*60000)
 },NOW).provider_status,'expiring_soon');
 assert.equal(challengeTiming({
  provider_challenge_started_at:iso(NOW-1440*60000),
  provider_deadline_at:iso(NOW)
 },NOW).provider_status,'expired');
});

test('cannot record an expired, fabricated, distant-future or unknown provider deadline',()=>{
 assert.equal(verifiedChallengeWindow(iso(NOW-25*3600000),1440,NOW),null);
 assert.equal(verifiedChallengeWindow(iso(NOW+5*60*1000),1440,NOW),null);
 assert.equal(verifiedChallengeWindow(iso(NOW-49*3600000),1440,NOW),null);
 assert.equal(verifiedChallengeWindow(iso(NOW-3600000),null,NOW),null);
 assert.equal(verifiedChallengeWindow(iso(NOW-3600000),0,NOW),null);
 assert.equal(verifiedChallengeWindow('not a time',1440,NOW),null);
 assert.equal(verifiedChallengeWindow(iso(NOW-3600000),43201,NOW),null);
 assert.equal(verifiedChallengeWindow(iso(NOW-3600000),1440,NOW+1000000)?.provider_deadline_at,iso(NOW+23*3600000));
});

test('dashboard check-ins do not claim delivery and never outlive an issued challenge',()=>{
 assert.equal(DASHBOARD_FOLLOWUP_HOURS,24);
 assert.equal(nextDashboardFollowup(NOW),iso(NOW+24*3600000));
 assert.equal(nextDashboardFollowup(NOW,iso(NOW+12*3600000)),iso(NOW+11*3600000));
 assert.equal(nextDashboardFollowup(NOW,iso(NOW+60*60000)),null);
 assert.equal(challengeTiming({
  dashboard_followup_at:iso(NOW-1),state:'postponed'
 },NOW).dashboard_followup_due,true);
 assert.equal(challengeTiming({
  dashboard_followup_at:iso(NOW-1),state:'ready_for_operator'
 },NOW).dashboard_followup_due,false);
 assert.equal(challengeTiming({
  dashboard_followup_at:iso(NOW+3600000),state:'postponed'
 },NOW).notification_sent,false);
});

test('private DB changes store time only, not OTPs or delivery confirmations',()=>{
 const migration=read('supabase/migrations/20261130033500_verification_deadline_dashboard_followup.sql');
 assert.ok(migration.includes('public.customer_verification_actions'));
 assert.ok(migration.includes('dashboard_followup_at'));
 assert.ok(migration.includes('provider_challenge_started_at'));
 assert.ok(migration.includes('provider_deadline_at'));
 for(const forbidden of ['sms_code','email_body','access_token','otp_value','insert into public.customer_verification_actions'])
  assert.ok(!migration.includes(forbidden),forbidden);
});

test('protected API requires actual issuance attestation and never sends messages or opt-outs',()=>{
 const edge=read('supabase/functions/verification-center/index.ts');
 for(const term of [
  'admin_record_challenge','confirmed_actual_provider_challenge!==true',
  'verifiedChallengeWindow','challengeTiming','nextDashboardFollowup',
  'reviewedRuleAllowsCustomerMethod',
  'notification_sent:false','code_requested:false',
  'provider_contacted:false',
  'dashboard_followup_at'
 ])assert.ok(edge.includes(term),term);
 for(const forbidden of ['twilio.com','messages/send','messages/modify','provider_contacted:true',
  'verification_initiation_enabled:true','submission_recorded:true'])
  assert.ok(!edge.includes(forbidden),forbidden);
 const ui=read('pages/auth.js');
 for(const term of ['Dashboard check-in','Estimated provider','Record Actual Challenge Time',
  'confirmed_actual_provider_challenge:att.checked','No SMS or email was sent.'])
  assert.ok(ui.includes(term),term);
});
