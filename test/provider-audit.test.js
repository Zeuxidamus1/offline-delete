import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('admin-only submission channel audit is separated from public customer pages',()=>{
 const src=read('build-pages.mjs');
 const match=src.match(/const appPages = (\{.*\});\n/);
 assert.ok(match,'page registry missing');
 const pages=JSON.parse(match[1]);
 for(const id of ['admin-submission-audit','audit-email-approved','audit-email-rejected',
   'audit-email-leads','audit-agent-policy','audit-results','audit-filter']){
   assert.ok(pages.admin.includes('id="'+id+'"'),id);
   for(const p of ['managed','dashboard','scan-results']){
     assert.ok(!pages[p].includes('id="'+id+'"'),p+':'+id);
   }
 }
});
test('server enforces admin auth and direct evidence for accepted email routes',()=>{
 const api=read('supabase/functions/case-admin/index.ts');
 assert.ok(api.indexOf('Administrator access required')<api.indexOf('if(body.action==="list_submission_audit")'));
 assert.ok(api.includes('from("provider_submission_audit")'));
 assert.ok(api.includes('action==="save_submission_audit"'));
 assert.ok(api.includes('An accepted email route requires direct provider evidence'));
 assert.ok(api.includes('A provider email rejection must have direct provider evidence'));
 assert.ok(api.includes('managed_22'));
 assert.ok(api.includes('names.has(item.site_slug)'));
 assert.ok(api.includes('order.get(item.site_slug)??null'));
 assert.ok(!api.includes('.filter(item=>order.has(item.site_slug))'));
 const block=api.slice(api.indexOf('if(body.action==="save_submission_audit")'),
   api.indexOf('if(body.action==="list_provider_research")'));
 assert.ok(block.includes('email_submission_status'));
 assert.ok(block.includes('authorized_agent_status'));
 assert.ok(!block.includes('automated_delivery_approved:true'));
 assert.ok(!block.includes('removal_dispatch'));
 const receiptBlock=api.slice(api.indexOf('if(body.action==="record_manual_submission")'),api.indexOf('if(body.action==="update_task")'));
 assert.ok(receiptBlock.includes('Provider email acceptance and authorized-agent permissions have not been verified.'));
 assert.ok(receiptBlock.includes('accepted_by_provider'));
});
test('audit UI treats email leads as unverified, preserves authorization boundaries',()=>{
 const js=read('pages/auth.js');
 assert.ok(js.includes("action:'list_submission_audit'"));
 assert.ok(js.includes("action:'save_submission_audit'"));
 assert.ok(js.includes("Possible email route, unverified"));
 assert.ok(js.includes("Customer coverage and automatic submission remain unchanged."));
 assert.ok(js.includes("if(other!==details)other.open=false"));
 assert.ok(!js.includes("Send automatic email request"));
});

test('additional provider entries are described as research, not available removals',()=>{
 const src=read('build-pages.mjs');
 const pages=JSON.parse(src.match(/const appPages = (\\{.*\\});\\n/)[1]);
 assert.ok(pages['scan-results'].includes('Some websites in this directory are still under research.'));
 assert.ok(pages['scan-results'].includes('Saving a listing does not submit a removal request.'));
 const expansion=read('supabase/seed/provider_review_expansion_20261129.sql');
 for(const site of ['spydialer','peoplesearchusa','peoplefinders','spokeo','beenverified','radaris'])
  assert.ok(expansion.includes("'"+site+"'"),site);
 assert.ok(expansion.includes("'review_pending'"));
 assert.ok(!expansion.includes("integration_status='verified'"));
 assert.ok(expansion.includes('automated_delivery_approved'));
 assert.ok(expansion.includes('false)'));
});
