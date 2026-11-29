import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const build=read('build-pages.mjs');
const pages=JSON.parse(build.match(/const appPages = (\{.*\});\n/)[1]);
const home=JSON.parse(build.match(/const homeMarkup = (".*");\nconst homeStyle = /)[1]);
const client=read('pages/auth.js');
const api=read('supabase/functions/subscription-fulfillment/index.ts');
const schema=read('supabase/migrations/20261129233000_subscription_fulfillment.sql');

test('customer and administrator monthly fulfillment UI use genuine service data only',()=>{
 for(const id of ['subscription-case-panel','subscription-provider-summary','subscription-provider-tasks',
  'subscription-plus-custom-panel','subscription-custom-form','subscription-custom-list'])
  assert.ok(pages.managed.includes('id="'+id+'"'),id);
 for(const id of ['admin-monthly-fulfillment','admin-monthly-case-list','admin-monthly-status'])
  assert.ok(pages.admin.includes('id="'+id+'"'),id);
 assert.ok(client.includes("supabase.functions.invoke('subscription-fulfillment'"));
 assert.ok(client.includes("action:'submit_custom'"));
 assert.ok(client.includes("action:'admin_list'"));
 assert.ok(client.includes("action:'activate_case'"));
 assert.ok(client.includes("action:'update_task'"));
 assert.ok(client.includes("kind==='task'?'update_task':'review_custom'"));
 assert.ok(client.includes("No provider submissions or removals have been recorded"));
 assert.ok(client.includes("Review request recorded. This is not a completed removal."));
});

test('Basic and Plus do not advertise unverified site counts or nonexistent premium features',()=>{
 assert.ok(pages.managed.includes('Managed requests at approved people-search providers'));
 assert.ok(pages.managed.includes('Up to five custom website URL reviews each billing period'));
 assert.ok(pages.managed.includes('Coverage is limited to websites independently approved for service'));
 for(const misleading of ['50+ public information sites (planned)','Priority customer support',
  'Detailed monthly reports','Multiple emails, addresses & phone numbers'])
  assert.ok(!pages.managed.includes(misleading),misleading);
 assert.ok(home.includes('data-choose-plan="basic_monthly"'));
 assert.ok(home.includes('data-choose-plan="plus_monthly"'));
 assert.ok(!home.includes('checkout.stripe.com'));
});

test('new fulfillment API verifies account, Stripe, site approval, evidence and plan limits',()=>{
 for(const required of ['auth.auth.getUser(token)','case_administrators',
  'SUBSCRIPTION_FULFILLMENT_ENABLED','SUBSCRIPTION_CUSTOM_REVIEWS_ENABLED',
  'subscription_site_tasks','subscription_custom_requests',
  '.eq("integration_status","verified").eq("terms_reviewed",true)',
  'm.plan_code!=="plus_monthly"','slot<=5','verification_reference',
  'remote?.latest_invoice?.paid!==true','Boolean(remote?.livemode)',
  'remote?.items?.data?.length!==1'])
  assert.ok(api.includes(required),required);
 assert.ok(!api.includes('https://api.resend.com/emails'));
 assert.ok(!api.includes('mode:"subscription"'));
});

test('new fulfillment tables restrict client access and require independently verified outcomes',()=>{
 assert.ok(schema.includes('CREATE TABLE IF NOT EXISTS public.subscription_site_tasks'));
 assert.ok(schema.includes('CREATE TABLE IF NOT EXISTS public.subscription_custom_requests'));
 assert.ok(schema.includes('subscription_site_tasks_case_owner_fkey'));
 assert.ok(schema.includes('subscription_custom_requests_case_owner_fkey'));
 assert.ok(schema.includes('subscription_custom_requests_period_slot_key'));
 assert.ok(schema.includes("status<>'verified_removed'"));
 assert.ok(schema.includes('subscription_site_tasks_proven_submission'));
 assert.ok(schema.includes('subscription_custom_requests_proven_removal'));
 for(const name of ['subscription_site_tasks','subscription_custom_requests']){
  assert.ok(schema.includes('ALTER TABLE public.'+name+' ENABLE ROW LEVEL SECURITY'));
  assert.ok(schema.includes('REVOKE ALL PRIVILEGES ON public.'+name+' FROM PUBLIC, anon, authenticated'));
 }
});
test('monitoring requires approved subscription and signed user authorization',()=>{
 const signed=read('supabase/functions/subscription-authorization/index.ts');
 const webhook=read('supabase/functions/subscription-webhook/index.ts');
 for(const s of [signed,webhook]){
  assert.ok(s.includes('SUBSCRIPTION_MONITORING_ENABLED'));
  assert.ok(s.includes('reconcileMonthlyMonitoring'));
  assert.ok(s.includes('subscription_authorizations'));
  assert.ok(s.includes('monitoring_schedules'));
  assert.ok(s.includes('consent_to_search'));
 }
 assert.ok(signed.includes('reconcileMonthlyMonitoring(db,user.id,authorization.membership_id,false)'));
 assert.ok(webhook.includes('status==="active"'));
});
