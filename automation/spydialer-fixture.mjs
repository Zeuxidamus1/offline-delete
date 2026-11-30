// Private, synthetic Spy Dialer first-stage form, never a real Spy Dialer request.
// Only intended for GitHub Actions / local fixture testing.
import {
 prepareSpyDialerFixtureDraft,SPYDIALER_FIXTURE_URL,
 SPYDIALER_FIXTURE_VALUES
} from './spydialer-review-adapter.mjs';

export const SPYDIALER_FIXTURE_HTML=String.raw`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Fictional agent opt-out fixture</title></head>
<body>
 <h1>Fictional privacy request form</h1>
 <form id="review-form" method="post" action="/submit">
  <label for="who">I am</label>
  <select id="who" name="who">
   <option value="self">The individual</option>
   <option value="agent_fixture">Authorized agent (fictional fixture)</option>
  </select>
  <div id="agent-fields" hidden>
   <label for="af">Agent First Name</label><input id="af" name="agent_first_name">
   <label for="al">Agent Last Name</label><input id="al" name="agent_last_name">
   <label for="ae">Agent Email</label><input id="ae" name="agent_email" type="email">
  </div>
  <label for="sf">First Name</label><input id="sf" name="first_name">
  <label for="sm">Middle Name</label><input id="sm" name="middle_name">
  <label for="sl">Last Name</label><input id="sl" name="last_name">
  <label for="se">Email Address</label><input id="se" name="subject_email" type="email">
  <label for="consent"><input id="consent" type="checkbox"> I authorize communications</label>
  <div id="challenge">Human anti-bot challenge required</div>
  <button type="submit" id="continue">CONTINUE</button>
 </form>
 <script>
  window.formSubmissions=0;
  window.continueClicks=0;
  const agent=document.querySelector('#agent-fields');
  document.querySelector('#who').addEventListener('change',event=>{
   agent.hidden=event.target.value!=='agent_fixture';
  });
  document.querySelector('#continue').addEventListener('click',()=>{
   window.continueClicks++;
  });
  document.querySelector('#review-form').addEventListener('submit',event=>{
   event.preventDefault(); window.formSubmissions++;
  });
 </script>
</body></html>`;

export async function runSpyDialerFixture(chromium){
 if(!chromium?.launch)throw Error('chromium_required');
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext({
   acceptDownloads:false,serviceWorkers:'block',
   permissions:[],ignoreHTTPSErrors:false
  });
  let aborted=0,fulfilled=0;
  await context.route('**/*',async route=>{
   const request=route.request();
   if(request.url()===SPYDIALER_FIXTURE_URL&&request.method()==='GET'){
    fulfilled++;
    await route.fulfill({
     status:200,contentType:'text/html',body:SPYDIALER_FIXTURE_HTML
    });
   }else{
    aborted++;
    await route.abort();
   }
  });
  const page=await context.newPage();
  page.on('popup',popup=>{void popup.close();});
  page.on('dialog',dialog=>{void dialog.dismiss();});
  await page.goto(SPYDIALER_FIXTURE_URL,{waitUntil:'domcontentloaded'});
  if(page.url()!==SPYDIALER_FIXTURE_URL)
   throw Error('fixture_navigation_mismatch');

  // Simulates a HUMAN picking the authorized-agent option in the fixture.
  // The preparer itself never selects the option on a real provider page.
  const select=page.getByLabel('I am',{exact:true});
  await select.selectOption('agent_fixture');

  const draft=await prepareSpyDialerFixtureDraft(
   page,SPYDIALER_FIXTURE_VALUES,{operatorApproved:true,fixtureOnly:true}
  );
  const evidence=await page.evaluate(()=>{
   const value=id=>document.getElementById(id).value;
   return {
    expectedAgent:value('af')==='Demo'&&value('al')==='Operator'&&
      value('ae')==='demo.operator@example.invalid',
    expectedSubject:value('sf')==='Sample'&&value('sm')==='Q'&&
      value('sl')==='Person'&&value('se')==='sample.person@example.invalid',
    consentChecked:document.querySelector('#consent').checked,
    antiBotPresent:!!document.querySelector('#challenge'),
    continueClicks:window.continueClicks,
    submissions:window.formSubmissions
   };
  });
  if(draft.status!=='prepared_not_submitted'||draft.fieldsFilled!==7||
    !evidence.expectedAgent||!evidence.expectedSubject||
    evidence.consentChecked||!evidence.antiBotPresent||
    evidence.continueClicks!==0||evidence.submissions!==0||
    aborted!==0||fulfilled!==1)
   throw Error('fixture_did_not_remain_supervised');
  await context.close();
  // Nothing identifying from the browser or work package is returned.
  return Object.freeze({
   status:'prepared_not_submitted',fieldsFilled:7,
   agentAndSubjectSeparated:true,
   captchaSolved:false,consentChecked:false,
   emailLinkOpened:false,continueClicked:false,
   submitted:false,removed:false,liveProviderTraffic:false
  });
 }finally{
  await browser.close();
 }
}

if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href){
 if(process.argv.length!==2){
  console.error('This command runs a fictional fixture only; no extra arguments accepted.');
  process.exitCode=2;
 }else{
  import('playwright').then(({chromium})=>runSpyDialerFixture(chromium))
   .then(result=>console.log(JSON.stringify(result)))
   .catch(()=>{console.error('Spy Dialer fixture failed. No requests submitted.');process.exitCode=1;});
 }
}
