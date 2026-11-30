import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {eligibleVerificationEmailKind,VERIFICATION_EMAIL_SUBJECT,
 VERIFICATION_EMAIL_TEXT} from '../supabase/functions/_shared/verification-email-policy.js';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const NOW=Date.parse('2026-11-29T21:00:00Z');
const iso=ms=>new Date(ms).toISOString();
const pref={enabled:true,consented_at:iso(NOW-7200000)};

test('customer emails require explicit prior opt-in and real task timing',()=>{
 const assignment={state:'awaiting_customer',requested_at:iso(NOW-3600000)};
 assert.equal(eligibleVerificationEmailKind(assignment,pref,NOW),'assignment');
 assert.equal(eligibleVerificationEmailKind(assignment,{enabled:false,consented_at:pref.consented_at},NOW),null);
 assert.equal(eligibleVerificationEmailKind(assignment,null,NOW),null);
 assert.equal(eligibleVerificationEmailKind(assignment,{enabled:true,consented_at:iso(NOW-1800000)},NOW),null);
 assert.equal(eligibleVerificationEmailKind({...assignment,requested_at:iso(NOW+60000)},pref,NOW),null);
 assert.equal(eligibleVerificationEmailKind({...assignment,state:'closed'},pref,NOW),null);
 assert.equal(eligibleVerificationEmailKind({...assignment,state:'ready_for_operator'},pref,NOW),null);
});
test('dashboard reminder only after check-in actually due, not when challenge already issued',()=>{
 const action={state:'postponed',requested_at:iso(NOW-18000000),
  dashboard_followup_at:iso(NOW-1000)};
 assert.equal(eligibleVerificationEmailKind(action,pref,NOW),'followup');
 assert.equal(eligibleVerificationEmailKind({...action,dashboard_followup_at:iso(NOW+3600000)},pref,NOW),null);
 assert.equal(eligibleVerificationEmailKind({...action,
  provider_challenge_started_at:iso(NOW-60000),
  provider_deadline_at:iso(NOW+60000)},pref,NOW),null);
 assert.equal(eligibleVerificationEmailKind({...action,
  provider_challenge_started_at:iso(NOW-120000),
  provider_deadline_at:iso(NOW-1000)},pref,NOW),null);
});
test('email contains no codes, provider or customer identifying information',()=>{
 assert.match(VERIFICATION_EMAIL_SUBJECT,/PrivacyDucks/);
 assert.match(VERIFICATION_EMAIL_TEXT,/https:\/\/privacyducks\.com\/managed\.html/);
 assert.match(VERIFICATION_EMAIL_TEXT,/never ask/);
 for(const name of ['Spy Dialer','Whitepages','Jacob','verification code:','SSN','profile details'])
  assert.equal(VERIFICATION_EMAIL_TEXT.includes(name),false);
});
test('database opt-in and delivery ledger are private and cannot be accessed directly',()=>{
 const sql=read('supabase/migrations/20261130043000_customer_verification_email_optin.sql');
 for(const term of ['customer_verification_email_preferences',
  'customer_verification_email_deliveries','enabled boolean not null default false',
  'enable row level security','from public,anon,authenticated','to service_role',
  "check(event_kind in ('assignment','followup'))",'event_key text not null unique'])
  assert.ok(sql.includes(term),term);
 for(const term of ['sms_code','otp_code','recipient_email','message_body','insert into public.customer_verification_email_preferences values'])
  assert.ok(!sql.includes(term),term);
});
test('sender requires administrator, confirmed email, current paid authorized case and explicit consent',()=>{
 const edge=read('supabase/functions/verification-center/index.ts');
 for(const term of ['admin_send_due_verification_emails','confirmed_email_notifications!==true',
  'body.confirm_send_due!==true','auth.auth.getUser(token)',
  'case_administrators','m.status==="active"','a.signed_at',
  'jobContext(item.job_id)','db.auth.admin.getUserById(item.user_id)',
  'account?.user?.email_confirmed_at','eligibleVerificationEmailKind',
  'stillOpted?.enabled!==true','"Idempotency-Key"',
  'customer_verification_email_deliveries','RESEND_API_KEY',
  'PRIVACYDUCKS_ALERT_FROM','manual_dispatch:true',
  'automatic_reminders_enabled:false'])
  assert.ok(edge.includes(term),term);
 for(const term of ['sms.send','twilio.com','verification_initiation_enabled:true',
  'provider_contacted:true','auto_submit:true'])
  assert.ok(!edge.includes(term),term);
});
test('customer/admin pages have separate real-only notification controls',()=>{
 const s=read('build-pages.mjs');
 const parsed=s.match(/const appPages = (\{.*\});\n/);
 assert.ok(parsed);
 const pages=JSON.parse(parsed[1]);
 for(const id of ['customer-verification-email-consent','customer-verification-email-save','customer-verification-email-status'])
  assert.ok(pages.managed.includes('id="'+id+'"'),id);
 for(const id of ['admin-verification-mail-send','admin-verification-mail-status'])
  assert.ok(pages.admin.includes('id="'+id+'"'),id);
 assert.ok(!pages.managed.includes('id="admin-verification-mail-send"'));
 assert.ok(!pages.admin.includes('id="customer-verification-email-save"'));
 const js=read('pages/auth.js');
 for(const term of ["action:'customer_email_preferences'","action:'customer_email_update'",
  'confirmed_email_notifications:enable',"action:'admin_send_due_verification_emails'",
  'confirm_send_due:true','No provider verification occurred.'])
  assert.ok(js.includes(term),term);
});
