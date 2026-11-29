import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canRecordManualSubmission, getProviderProcedure } from '../pages/provider-procedures.js';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('IDCrawl and LocateFamily have evidence-backed instructions without automation claims',()=>{
  const idcrawl=getProviderProcedure('idcrawl');
  const locate=getProviderProcedure('locatefamily');
  assert.equal(idcrawl.source,'https://www.idcrawl.com/remove-my-information');
  assert.match(idcrawl.steps.join(' ').toLowerCase(),/email/);
  assert.match(idcrawl.steps.join(' ').toLowerCase(),/profile url/);
  assert.equal(locate.source,'https://www.locatefamily.com/removal.html');
  assert.match(locate.steps.join(' ').toLowerCase(),/entry number/);
  assert.match(locate.customerStep.toLowerCase(),/valid/);
  assert.equal(getProviderProcedure('unsupported-source'),null);
});

test('manual submissions are disabled without a reviewed channel and safe form URL',()=>{
  assert.equal(canRecordManualSubmission(null),false);
  assert.equal(canRecordManualSubmission({accepted_channel:'unverified',reviewed_at:'now'}),false);
  assert.equal(canRecordManualSubmission({accepted_channel:'form',reviewed_at:'now'}),false);
  assert.equal(canRecordManualSubmission({accepted_channel:'form',reviewed_at:'now',submission_url:'javascript:alert(1)'}),false);
  assert.equal(canRecordManualSubmission({accepted_channel:'form',reviewed_at:null,submission_url:'https://example.com/removal'}),false);
  assert.equal(canRecordManualSubmission({accepted_channel:'form',reviewed_at:'now',submission_url:'https://example.com/removal'}),true);
});

test('provider procedures are admin-only and receipts are gated on server',()=>{
  const build=read('build-pages.mjs');
  const matched=build.match(/const appPages = (\{.*\});\n/);
  assert.ok(matched);
  const pages=JSON.parse(matched[1]);
  assert.ok(pages.admin.includes('id="admin-procedure-site"'));
  assert.ok(pages.admin.includes('id="admin-procedure-detail"'));
  assert.ok(!pages.managed.includes('admin-procedure-detail'));
  const client=read('pages/auth.js');
  assert.ok(client.includes("getProviderProcedure(task.site_slug)")==false);
  assert.ok(client.includes('procedureCard(task.site_slug,channel)'));
  assert.ok(client.includes('canRecordManualSubmission(channel)'));
  const api=read('supabase/functions/case-admin/index.ts');
  const from=api.indexOf('if(body.action==="record_manual_submission")');
  const until=api.indexOf('if(body.action==="update_task")');
  const block=api.slice(from,until);
  assert.ok(block.includes('removal_channel_registry'));
  assert.ok(block.includes('The provider submission channel is unverified'));
  assert.ok(block.indexOf('The provider submission channel is unverified')<block.indexOf('delivery_status:"submitted"'));
});

test('first ten provider guides are admin-only, source-linked, and do not authorize automatic submission',()=>{
 const priority=['whitepages','truepeoplesearch','fastpeoplesearch','familytreenow','nuwber',
   'clustrmaps','cocofinder','thatsthem','usphonebook','veripages'];
 for(const slug of priority){
   const guide=getProviderProcedure(slug);
   assert.ok(guide,slug);
   assert.ok(guide.source.startsWith('https://'),slug);
   assert.ok(guide.steps.length>=4,slug);
   assert.match(guide.steps.join(' ').toLowerCase(),/verif|confirm|check|record/,slug);
 }
 assert.match(getProviderProcedure('clustrmaps').customerStep,/offline|unavailable/i);
 assert.equal(canRecordManualSubmission({accepted_channel:'unverified',reviewed_at:new Date().toISOString()}),false);
});
