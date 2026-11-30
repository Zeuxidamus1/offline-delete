import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
 safeProviderSourceUrl,reviewedRuleAllowsCustomerMethod,
 customerReadinessTransitionAllowed,VERIFICATION_CUSTOMER_METHODS
} from '../supabase/functions/_shared/customer-verification-policy.js';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('official reference URL must use verified HTTPS provider domain',()=>{
 for(const href of [
  'https://www.spydialer.com/optout',
  'https://help.spydialer.com/legal/optout',
  'https://spydialer.com/'
 ])assert.equal(safeProviderSourceUrl(href,'spydialer.com'),true,href);
 for(const href of [
  'http://spydialer.com/optout',
  'https://spydialer.com.attacker.example/optout',
  'https://attacker.example/spydialer.com',
  'https://evil-spydialer.com',
  'https://user:pass@spydialer.com/optout',
  'https://spydialer.com/optout#fragment',
  'javascript:alert(1)',
  ''
 ])assert.equal(safeProviderSourceUrl(href,'spydialer.com'),false,href);
});

test('provider rules alone never authorize customer action until administrator review',()=>{
 const rule={rule_status:'needs_review',methods:['sms','agent_email']};
 assert.equal(reviewedRuleAllowsCustomerMethod(rule,'sms'),false);
 rule.rule_status='reviewed';
 assert.equal(reviewedRuleAllowsCustomerMethod(rule,'sms'),true);
 assert.equal(reviewedRuleAllowsCustomerMethod(rule,'agent_email'),false);
 assert.equal(reviewedRuleAllowsCustomerMethod(rule,'customer_email'),false);
 assert.equal(reviewedRuleAllowsCustomerMethod({rule_status:'blocked',methods:['sms']},'sms'),false);
 assert.equal(reviewedRuleAllowsCustomerMethod(null,'sms'),false);
 assert.equal(VERIFICATION_CUSTOMER_METHODS.includes('agent_email'),false);
});

test('customer may only indicate availability or postpone, not verify or submit',()=>{
 for(const initial of ['awaiting_customer','postponed']){
  assert.equal(customerReadinessTransitionAllowed(initial,'customer_ready'),true);
 }
 for(const initial of ['awaiting_customer','ready_for_operator']){
  assert.equal(customerReadinessTransitionAllowed(initial,'customer_later'),true);
 }
 for(const action of ['customer_completed','remove','submit','verify','send_sms']){
  for(const state of ['awaiting_customer','ready_for_operator','postponed','expired','closed']){
   assert.equal(customerReadinessTransitionAllowed(state,action),false);
  }
 }
 assert.equal(customerReadinessTransitionAllowed('expired','customer_ready'),false);
 assert.equal(customerReadinessTransitionAllowed('closed','customer_ready'),false);
 assert.equal(customerReadinessTransitionAllowed('ready_for_operator','customer_ready'),false);
 assert.equal(customerReadinessTransitionAllowed('postponed','customer_later'),false);
});

test('database stores rules and readiness only, with private roles and no fake cases',()=>{
 const sql=read('supabase/migrations/20261130024000_provider_verification_rules_customer_center.sql');
 for(const required of [
  'public.provider_verification_rules',
  'public.customer_verification_actions',
  'public.customer_verification_action_events',
  'enable row level security',
  'from public,anon,authenticated',
  'service_role',
  'unique references public.subscription_browser_jobs',
  'on conflict (site_slug) do nothing',
  "'needs_review'",
  "'ready_for_operator'",
  'record_customer_verification_action_change'
 ])assert.ok(sql.includes(required),required);
 for(const forbidden of [
  'otp_code text','verification_token text','sms_body text',
  'customer_password text','provider_link_token text',
  'insert into public.customer_verification_actions'
 ])assert.ok(!sql.includes(forbidden),forbidden);
 const picks=sql.match(/where slug in \(([^)]*)\)/);
 assert.ok(picks);
 assert.equal((picks[1].match(/'[^']+'/g)||[]).length,10);
});

test('customer and administrator each see their own real-only interface',()=>{
 const build=read('build-pages.mjs');
 const match=build.match(/const appPages = (\{.*\});\n/);
 assert.ok(match,'serialized application pages');
 const pages=JSON.parse(match[1]);
 for(const id of ['customer-verification-center','customer-verification-refresh',
  'customer-verification-items','customer-verification-feedback'])
  assert.ok(pages.managed.includes('id="'+id+'"'),id);
 for(const id of ['admin-verification-rules','admin-verification-rules-list',
  'admin-verification-assign','admin-verification-job','admin-verification-method',
  'admin-verification-confirm','admin-verification-active-list'])
  assert.ok(pages.admin.includes('id="'+id+'"'),id);
 assert.ok(!pages.admin.includes('id="customer-verification-center"'));
 assert.ok(!pages.managed.includes('id="admin-verification-rules"'));
 assert.ok(!Object.values(pages).some((markup,index)=>markup.includes('id="customer-verification-center"')&&Object.keys(pages)[index]!=='managed'));
 assert.ok(!build.includes('id=\\"customer-verification-center\\" aria-labelledby=\\"home'));
 assert.ok(!pages.managed.includes('example.invalid'));
 assert.ok(!pages.managed.includes('fake_case'));
 const js=read('pages/auth.js');
 assert.ok(js.includes('initializeCustomerVerificationCenter()'));
 assert.ok(js.includes('initializeAdminVerificationCenter()'));
 assert.ok(js.includes("action:'customer_ready'")||
   js.includes("send('customer_ready')"));
 assert.ok(js.includes("send('customer_later')"));
 assert.ok(js.includes("confirmed_customer_case:confirmed.checked"));
 assert.ok(js.includes('Automatic reminders are not active'));
 assert.ok(js.includes('No SMS or email was sent.'));
});

test('server enforces JWT user ownership, paid-case checks, manual review and no provider operations',()=>{
 const edge=read('supabase/functions/verification-center/index.ts');
 for(const term of [
  'auth.auth.getUser(token)','user.is_anonymous',
  'db.from("case_administrators")',
  'db.from("customer_memberships")',
  'db.from("subscription_authorizations")',
  'db.from("privacy_findings")',
  'f.match_status==="confirmed"',
  'm.status==="active"',
  '!!m.stripe_subscription_id',
  'p.consent_to_search===true',
  'body.confirmed_customer_case!==true',
  'reviewedRuleAllowsCustomerMethod',
  'customerReadinessTransitionAllowed',
  '.eq("user_id",user.id)',
  'provider_contacted:false',
  'code_requested:false',
  'notification_sent:false',
  'submission_recorded:false',
  'verification_initiation_enabled:false'
 ])assert.ok(edge.includes(term),term);
 for(const forbidden of [
  'messages/send','messages/modify','twilio.com','executeBrowser',
  'submissions_enabled:true','provider_contacted:true'
 ])assert.ok(!edge.includes(forbidden),forbidden);
});
