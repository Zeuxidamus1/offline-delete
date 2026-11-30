import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createBrowserWorkerClient} from '../automation/browser-worker-client.mjs';
import {runBrowserPreparation,FICTIONAL_FORM} from '../automation/browser-worker-runner.mjs';
const id='11111111-1111-4111-8111-111111111111';
const host='fixture.privacyducks.invalid';
const secret='this-is-a-fictional-credential-at-least-32-chars';
const endpoint='https://plapeurvvjezzdeoyxmu.supabase.co/functions/v1/browser-removal-worker';
test('API bridge fails closed on unsafe hosts, no key, bad job IDs',async()=>{
 for(const bad of [
  'http://plapeurvvjezzdeoyxmu.supabase.co/functions/v1/browser-removal-worker',
  'https://evil.com/functions/v1/browser-removal-worker',
  'https://attacker.supabase.co/functions/v1/browser-removal-worker',
  'https://plapeurvvjezzdeoyxmu.supabase.co.evil.com/functions/v1/browser-removal-worker',
  'https://user:pass@plapeurvvjezzdeoyxmu.supabase.co/functions/v1/browser-removal-worker'
 ])assert.throws(()=>createBrowserWorkerClient({
   endpoint:bad,workerKey:secret
 }),/invalid_worker_endpoint/,bad);
 assert.throws(()=>createBrowserWorkerClient({
   endpoint,workerKey:'short'
 }),/worker_credential_not_configured/);
 const client=createBrowserWorkerClient({
  endpoint,workerKey:secret,fetchImpl:()=>{throw Error('should not invoke')}
 });
 await assert.rejects(client.claim('not-an-id'),/invalid_job_id/);
});
test('secret is sent only to exact Supabase HTTPS endpoint; errors redact bodies',async()=>{
 let checked=false;
 const client=createBrowserWorkerClient({
  endpoint,workerKey:secret,
  fetchImpl:async(url,opts)=>{
   assert.equal(url,endpoint);
   assert.equal(opts.method,'POST');
   assert.equal(opts.redirect,'error');
   assert.equal(opts.headers['x-privacyducks-worker-key'],secret);
   assert.deepEqual(JSON.parse(opts.body),{action:'claim',job_id:id});
   checked=true;
   return {ok:false,status:403,text:async()=>('SENSITIVE_UNTRUSTED_SERVER_BODY')};
  }
 });
 await assert.rejects(client.claim(id),e=>e.message==='worker_api_rejected_403');
 assert.equal(checked,true);
});
test('worker can fill fictional label without clicking or submitting',async()=>{
 let submitCalls=0,fields=0,network=0;
 const locator={
  count:async()=>1,isVisible:async()=>true,isEnabled:async()=>true,
  fill:async v=>{
   fields++;
   assert.equal(v,'https://'+host+'/listing/fictional-person');
  }
 };
 const page={
  url:()=>('https://'+host+'/optout'),
  on:()=>{},
  goto:async()=>{network++;},
  evaluate:async()=>0,
  getByLabel:(label,options)=>{
   assert.equal(label,'Listing URL');
   assert.equal(options.exact,true);
   return locator;
  }
 };
 const context={
  route:async()=>{},
  newPage:async()=>page,
  close:async()=>{}
 };
 const browser={newContext:async()=>context,close:async()=>{}};
 const chromium={launch:async()=>browser};
 const lease='a'.repeat(64);
 let complete;
 const client={
  claim:async()=>({
   job_id:id,lease_key:lease,
   expires_at:new Date(Date.now()+60000).toISOString(),
   final_submission_authorized:false,
   verify_customer_identity_automatically:false,
   form:{hostname:host,formUrl:'https://'+host+'/optout',
    labels:{listing_url:'Listing URL'}},
   values:{listing_url:'https://'+host+'/listing/fictional-person'}
  }),
  complete:async (...args)=>{
   complete=args;submitCalls++;
   return {submitted:false,removed:false};
  }
 };
 const result=await runBrowserPreparation({
  jobId:id,client,chromium,fixtureHtml:FICTIONAL_FORM
 });
 assert.equal(fields,1);
 assert.equal(network,1);
 assert.equal(submitCalls,1); // server *status* report, not a provider submission
 assert.deepEqual(complete,[id,lease,'prepared_not_submitted','form_prepared']);
 assert.equal(result.submitted,false);
 assert.equal(result.removed,false);
 assert.equal(result.status,'prepared_not_submitted');
});
test('browser launch failure is reported as needs_operator, never a submission',async()=>{
 let completed=null;
 const client={
  claim:async()=>({job_id:id,lease_key:'b'.repeat(64),
    expires_at:new Date(Date.now()+60000).toISOString(),
    final_submission_authorized:false,
    verify_customer_identity_automatically:false,
    form:{hostname:host,formUrl:'https://'+host+'/optout',labels:{listing_url:'Listing URL'}},
    values:{listing_url:'https://'+host+'/listing/fictional-person'}}),
  complete:async(_job,_lease,status,reason)=>{
   completed={status,reason};return {submitted:false,removed:false};
  }
 };
 const result=await runBrowserPreparation({
  jobId:id,client,chromium:{launch:async()=>{throw Error('browser unavailable')}},
  fixtureHtml:FICTIONAL_FORM
 });
 assert.deepEqual(completed,{status:'needs_operator',reason:'browser_error'});
 assert.equal(result.submitted,false);
 assert.equal(result.removed,false);
});
test('worker blocks malicious package and cannot navigate',async()=>{
 let launched=false;
 const chromium={launch:async()=>{launched=true;}};
 const client={
  claim:async()=>({
   job_id:id,lease_key:'a'.repeat(64),
   expires_at:new Date(Date.now()+60000).toISOString(),
   final_submission_authorized:true,
   verify_customer_identity_automatically:false,
   form:{hostname:host,formUrl:'https://'+host+'/optout',
    labels:{listing_url:'Listing URL'}},
   values:{listing_url:'https://'+host+'/listing/fictional-person'}
  })
 };
 await assert.rejects(
  runBrowserPreparation({jobId:id,client,chromium,fixtureHtml:FICTIONAL_FORM}),
  /invalid_server_work_package/
 );
 assert.equal(launched,false);
});
test('server endpoint remains disabled until explicit worker flags and secret',()=>{
 const edge=readFileSync(new URL('../supabase/functions/browser-removal-worker/index.ts',import.meta.url),'utf8');
 for(const phrase of [
  'BROWSER_WORKER_ENABLED','BROWSER_WORKER_SHARED_SECRET',
  'safeSecretMatch','eligibilityCheck(work).ok',
  'preparationCheck(work).ok',
  'reviewedAdapterFor','lease_attempts:1',
  '.eq("lease_attempts",0).is("lease_token_sha256",null)',
  'final_submission_authorized:false','removed:false',
  'worker_result_reason'
 ])assert.ok(edge.includes(phrase),phrase);
 const registry=readFileSync(
  new URL('../supabase/functions/_shared/reviewed-browser-adapters.js',import.meta.url),'utf8');
 assert.ok(registry.includes('PRODUCTION_ADAPTERS=Object.freeze({})'));
 const sql=readFileSync(
  new URL('../supabase/migrations/20261130010516_browser_worker_one_attempt_lease.sql',import.meta.url),'utf8');
 assert.ok(sql.includes('lease_token_sha256'));
 assert.ok(sql.includes('lease_attempts between 0 and 1'));
});
