import {prepareApprovedFields} from './verified-form-preparer.mjs';
import {createBrowserWorkerClient} from './browser-worker-client.mjs';

// Browser executes only a server-approved, exact URL. Never submits a form.
// The fixture option fulfills a synthetic HTTPS page locally with zero provider traffic.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function packageIsValid(p,jobId){
 if(!p||p.job_id!==jobId||!/^[a-f0-9]{64}$/.test(p.lease_key||'')||
    p.final_submission_authorized!==false||
    p.verify_customer_identity_automatically!==false||
    !p.form||!p.values||
    Object.keys(p.values).join(',')!=='listing_url')return false;
 const expiry=Date.parse(p.expires_at||'');
 if(!Number.isFinite(expiry)||expiry<=Date.now()||expiry>Date.now()+16*60000)
  return false;
 const {hostname,formUrl,labels}=p.form;
 if(typeof hostname!=='string'||typeof formUrl!=='string'||
    !labels||typeof labels.listing_url!=='string'||
    Object.keys(labels).join(',')!=='listing_url')return false;
 try{
  const url=new URL(formUrl);
  if(url.protocol!=='https:'||url.hostname!==hostname||
     url.username||url.password||url.port||url.search||url.hash)
    return false;
  const listing=new URL(p.values.listing_url);
  if(listing.protocol!=='https:'||
     listing.hostname!==hostname&&
     !listing.hostname.endsWith('.'+hostname))return false;
 }catch{return false;}
 return true;
}
const FIXTURE_HOST='fixture.privacyducks.invalid';
export const FICTIONAL_FORM=String.raw`<!doctype html><html lang="en">
<head><meta charset="utf-8"><title>Fixture-only opt-out test</title></head>
<body>
<h1>Offline PrivacyDucks test form</h1>
<form id="test-form" action="/submit" method="POST">
 <label for="listing_url">Listing URL</label>
 <input id="listing_url" name="listing_url" type="url" required>
 <button type="submit">Submit</button>
</form>
<script>
 window.fixtureSubmitCount=0;
 document.querySelector('#test-form').addEventListener('submit',e=>{
  e.preventDefault(); window.fixtureSubmitCount++;
 });
</script>
</body></html>`;
export async function runBrowserPreparation({
 jobId,client,chromium,fixtureHtml=null,allowRealProvider=false
}){
 if(!UUID.test(jobId||'')||!client||!chromium)
  throw Error('missing_worker_inputs');
 const work=await client.claim(jobId);
 if(!packageIsValid(work,jobId))
  throw Error('invalid_server_work_package');
 const approvedUrl=new URL(work.form.formUrl);
 const fixture=approvedUrl.hostname===FIXTURE_HOST&&typeof fixtureHtml==='string';
 if(!fixture&&allowRealProvider!==true)
  throw Error('real_provider_execution_disabled');
 if(fixtureHtml&&!fixture)throw Error('fixture_route_not_allowed');
 let result={status:'needs_operator',reason:'browser_error',fieldsFilled:0,
             finalSubmissionPerformed:false};
 let browser;
 try{
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({
   acceptDownloads:false,serviceWorkers:'block',permissions:[],
   ignoreHTTPSErrors:false
  });
  // Network gate applies to subresources and form POSTs as well as navigations.
  await context.route('**/*',async route=>{
   const request=route.request();
   try{
    const reqUrl=new URL(request.url());
    if(!['GET','HEAD'].includes(request.method())||
       reqUrl.protocol!=='https:'||
       reqUrl.hostname!==approvedUrl.hostname||
       reqUrl.port||reqUrl.username||reqUrl.password){
      await route.abort();return;
    }
    if(fixture){
      if(reqUrl.href===approvedUrl.href&&request.method()==='GET')
        await route.fulfill({status:200,contentType:'text/html',body:fixtureHtml});
      else await route.abort();
      return;
    }
    await route.continue();
   }catch{await route.abort();}
  });
  const page=await context.newPage();
  page.on('dialog',dialog=>{void dialog.dismiss();});
  page.on('popup',popup=>{void popup.close();});
  await page.goto(work.form.formUrl,{
   waitUntil:'domcontentloaded',timeout:30000
  });
  if(page.url()!==work.form.formUrl)
   throw Error('navigation_blocked');
  result=await prepareApprovedFields(
   page,work.form,work.values,{
    operatorApproved:true,
    customerAuthorizationVerified:true,
    exactListingConfirmed:true,
    providerAgentPermissionApproved:true,
    providerFormReviewed:true
   });
  if(fixture){
   const submits=await page.evaluate(()=>window.fixtureSubmitCount);
   if(submits!==0)throw Error('unexpected_fixture_submission');
  }
  await context.close();
 }catch{
  result={status:'needs_operator',reason:'browser_error',fieldsFilled:0,
   finalSubmissionPerformed:false};
 }finally{if(browser)await browser.close();}
 const status=result.status==='prepared_not_submitted'
    ?'prepared_not_submitted':'needs_operator';
 const reason=status==='prepared_not_submitted'?'form_prepared':
    /^[a-z0-9_]{3,80}$/.test(result.reason||'')?
      result.reason:'operator_required';
 // No PII is sent back or logged. Completion is not proof of submission.
 const saved=await client.complete(jobId,work.lease_key,status,reason);
 if(saved?.submitted!==false||saved?.removed!==false)
  throw Error('unexpected_submission_claim');
 return Object.freeze({
  status,reason,fieldsFilled:result.fieldsFilled||0,
  submitted:false,removed:false
 });
}
async function main(){
 const args=process.argv.slice(2);
 const fixtureMode=args.length===1&&args[0]==='--fixture';
 const remoteMode=args.length===2&&args[0]==='--job';
 if(!fixtureMode&&!remoteMode)throw Error('usage: --fixture OR --job <uuid>');
 const {chromium}=await import('playwright');
 let client,jobId,fixtureHtml=null,allowRealProvider=false;
 if(fixtureMode){
  jobId='11111111-1111-4111-8111-111111111111';
  const formUrl='https://'+FIXTURE_HOST+'/optout';
  const lease='a'.repeat(64);
  fixtureHtml=FICTIONAL_FORM;
  client={
   async claim(){return {
    job_id:jobId,lease_key:lease,
    expires_at:new Date(Date.now()+60000).toISOString(),
    final_submission_authorized:false,
    verify_customer_identity_automatically:false,
    form:{hostname:FIXTURE_HOST,formUrl,labels:{listing_url:'Listing URL'}},
    values:{listing_url:'https://'+FIXTURE_HOST+'/profile/fictional-person'}
   }},
   async complete(id,key,status,reason){
    if(id!==jobId||key!==lease||status!=='prepared_not_submitted'||
       reason!=='form_prepared')throw Error('fixture_completion_failed');
    return {submitted:false,removed:false};
   }
  };
 }else{
  if(process.env.BROWSER_WORKER_REMOTE_ENABLED!=='true')
   throw Error('remote_worker_disabled');
  jobId=args[1];
  allowRealProvider=process.env.BROWSER_WORKER_REAL_PROVIDER_ENABLED==='true';
  if(!allowRealProvider)throw Error('real_provider_execution_disabled');
  client=createBrowserWorkerClient({
   endpoint:process.env.BROWSER_WORKER_ENDPOINT,
   workerKey:process.env.BROWSER_WORKER_SHARED_SECRET
  });
 }
 const result=await runBrowserPreparation({
  jobId,client,chromium,fixtureHtml,allowRealProvider
 });
 // Only non-personal status and count. No customer data, URLs or secrets.
 console.log(JSON.stringify(result));
}
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href)
 main().catch(e=>{
  console.error('Browser preparation aborted:',e.message);
  process.exitCode=1;
 });
