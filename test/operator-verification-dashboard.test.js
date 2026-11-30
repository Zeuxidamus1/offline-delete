import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('verification review tables cannot be accessed directly from customers',()=>{
 const sql=read('supabase/migrations/20261130011711_operator_verification_dashboard_private_review_steps.sql');
 for(const phrase of [
  'subscription_operator_reviews',
  'subscription_operator_review_events',
  'enable row level security',
  'revoke all on public.subscription_operator_reviews from public,anon,authenticated',
  'revoke all on public.subscription_operator_review_events from public,anon,authenticated',
  'grant select,insert,update on public.subscription_operator_reviews to service_role',
  'log_subscription_operator_review_event',
  "reviewed_manual_step",
  'created_by uuid not null references public.case_administrators(user_id)',
  'version integer not null default 1'
 ])assert.ok(sql.includes(phrase),phrase);
 assert.ok(!sql.includes('create policy "anyone"'));
 assert.ok(!/insert into public\.subscription_operator_reviews/i.test(sql));
 assert.ok(!/update public\.(customer_|subscription_cases|privacy_findings)/i.test(sql));
});
test('operator endpoint validates JWT plus admin role and fail-closed eligibility',()=>{
 const src=read('supabase/functions/operator-verification/index.ts');
 const prior=(s)=>src.indexOf(s);
 assert.ok(prior('auth.auth.getUser(token)')>=0);
 assert.ok(prior('auth.auth.getUser(token)')<prior('db.from("case_administrators")'));
 assert.ok(prior('db.from("case_administrators")')<prior('body.action==="save"'));
 for(const x of [
  'body.action==="list"',
  'body.action==="save"',
  'subscription_browser_jobs',
  'subscription_operator_reviews',
  'subscription_operator_review_events',
  '.eq("user_id",caseRow.user_id)',
  '.eq("version",prior.version)',
  'expected_version',
  'Case or customer authorization is no longer current',
  'provider_submitted:false',
  'external_submission_enabled:false',
  'proof_of_removal_enabled:false',
  'email_link_automation_enabled:false'
 ])assert.ok(src.includes(x),x);
 for(const x of [
  'human_challenge','agent_email_link','customer_identity',
  'final_submission_review','manual_followup','on_hold',
  'waiting_customer','waiting_provider','needs_operator',
  'reviewed_manual_step','blocked'
 ])assert.ok(src.includes(x),x);
 for(const x of [
  'Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")',
  'persistSession:false',
  'Cache-Control',
  'https://privacyducks.com'
 ])assert.ok(src.includes(x),x);
 assert.ok(!/fetch\s*\(/.test(src),'Do not send external network requests');
 assert.ok(!src.includes('console.log('));
 assert.ok(!src.includes('recipient_email'));
 assert.ok(!src.includes('body.customer_id'));
 assert.ok(!src.includes('verified_removed'));
});
test('admin-only UI exposes task status actions with no mock records',()=>{
 const build=read('build-pages.mjs');
 const match=build.match(/const appPages = (\{.*\});\n/);
 assert.ok(match);
 const pages=JSON.parse(match[1]);
 for(const id of [
  'admin-operator-verification','admin-operator-heading',
  'admin-operator-refresh','admin-operator-feedback',
  'admin-operator-summary','admin-operator-items','admin-operator-events'
 ])assert.ok(pages.admin.includes('id="'+id+'"'),id);
 for(const page of ['managed','dashboard','removals','scan-results'])
  assert.ok(!pages[page].includes('admin-operator-verification'));
 const js=read('pages/auth.js');
 assert.ok(js.includes("void initializeAdminOperatorReviews();"));
 assert.ok(js.includes("'operator-verification'"));
 assert.ok(js.includes("action:'save'"));
 assert.ok(js.includes("expected_version:item.version"));
 assert.ok(js.includes("textContent='No customer browser jobs are awaiting human review.'"));
 assert.ok(js.includes("No submission or removal was recorded."));
 assert.ok(!pages.admin.includes("TKT-000001"));
});
