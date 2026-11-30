import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('queue is private RLS with no browser grants or customer record updates',()=>{
 const sql=read('supabase/migrations/20261130005712_browser_removal_queue_review_only.sql');
 for(const fragment of [
  'subscription_browser_jobs',
  'subscription_browser_job_events',
  'enable row level security',
  'revoke all privileges on public.subscription_browser_jobs from public, anon, authenticated',
  'revoke all privileges on public.subscription_browser_job_events from public, anon, authenticated',
  'subscription_browser_jobs_one_per_task unique(task_id)',
  'foreign key(finding_id,user_id)',
  'subscription_browser_job_audit',
  "status <> 'prepared_not_submitted' or prepared_at is not null"
 ]) assert.ok(sql.includes(fragment),fragment);
 assert.ok(!/insert into public\.subscription_browser_jobs/i.test(sql));
 assert.ok(!/update public\.(?:customer_|subscription_cases|privacy_findings)/i.test(sql));
});
test('browser queue edge function authenticates user, checks admin and paid case before queueing',()=>{
 const edge=read('supabase/functions/browser-removal-queue/index.ts');
 assert.ok(edge.indexOf('auth.auth.getUser(token)')<edge.indexOf('body.action==="enqueue"'));
 assert.ok(edge.indexOf('case_administrators')<edge.indexOf('body.action==="enqueue"'));
 for(const marker of [
  'eligibilityCheck(work||{})',
  'preparationCheck({',
  'subscription_browser_jobs',
  'privacy_findings',
  'subscription_authorizations',
  'customer_memberships',
  'status:"review_pending"',
  "action===\"list\"",
  "action===\"review\"",
  'external_submissions_enabled:false',
  'browser_worker_enabled:false'
 ])assert.ok(edge.includes(marker),marker);
 assert.ok(!edge.includes('fetch("https://api.resend.com'));
 assert.ok(!edge.includes('playwright.chromium.launch'));
});
test('admin queue UI is real, nonpublic and not a fake customer result',()=>{
 const build=read('build-pages.mjs');
 const match=build.match(/const appPages = (\{.*\});\n/);
 assert.ok(match);
 const pages=JSON.parse(match[1]);
 assert.ok(pages.admin.includes('id="admin-browser-queue"'));
 for(const name of ['dashboard','managed','scan-results'])
  assert.ok(!pages[name].includes('id="admin-browser-queue"'),name);
 for(const id of [
  'admin-browser-refresh','admin-browser-candidate',
  'admin-browser-enqueue','admin-browser-feedback','admin-browser-jobs'
 ])assert.ok(pages.admin.includes('id="'+id+'"'),id);
 const client=read('pages/auth.js');
 assert.ok(client.includes('initializeAdminBrowserQueue()'));
 assert.ok(client.includes("'browser-removal-queue'"));
 assert.ok(client.includes('No browser preparation jobs have been queued.'));
 assert.ok(client.includes('No form was submitted.'));
 assert.ok(!pages.admin.includes('Load Fictional'));
});
