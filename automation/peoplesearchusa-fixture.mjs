import {preparePeopleSearchUSAFixture,FIXTURE_URL,fixtureAuthorizationPdf,attachPeopleSearchUSAFixtureAuthorization} from './peoplesearchusa-review-adapter.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const html=`<!doctype html><html><body><form id="form" action="/submit" method="post">
<label><input type="radio" name="request" value="privacy" checked>Your Privacy Choices</label>
<label><input type="radio" name="request" value="removal">Remove My Information</label>
<label><input id="agent" type="checkbox">Submitting on behalf of the person</label>
<label>First name<input id="first"></label><label>Last name<input id="last"></label>
<label>City<input id="city"></label><label>ZIP code<input id="zip"></label>
<label>Email address<input id="email" type="email"></label>
<label>Birth date<input id="dob" type="date"></label><label>State<input id="state"></label>
<label>Signed authorization (PDF)<input id="pdf" type="file"></label>
<button type="submit" id="submit">Submit</button></form>
<script>window.submits=0;document.querySelector('#form').addEventListener('submit',e=>{e.preventDefault();window.submits++;});</script></body></html>`;
const browser=await chromium.launch({headless:true});
try{
 const ctx=await browser.newContext({acceptDownloads:false,serviceWorkers:'block',permissions:[]});
 let served=0,aborted=0;
 await ctx.route('**/*',async route=>{
  if(route.request().url()===FIXTURE_URL&&route.request().method()==='GET'){
   served++;await route.fulfill({status:200,contentType:'text/html',body:html});
  }else{aborted++;await route.abort();}
 });
 const page=await ctx.newPage();await page.goto(FIXTURE_URL);
 const v={first_name:'Demo',last_name:'Fixture',city:'Test City',postal_code:'00000',email:'demo@example.invalid'};
 const opts={fixtureOnly:true,operatorApproved:true};
 assert.equal((await preparePeopleSearchUSAFixture(page,v,opts)).status,'needs_operator');
 // Simulated human chooses the request type and confirms the agent role.
 await page.getByLabel('Remove My Information',{exact:true}).check();
 await page.getByLabel('Submitting on behalf of the person',{exact:true}).check();
 const result=await preparePeopleSearchUSAFixture(page,v,opts);
 assert.equal(result.status,'prepared_not_submitted');assert.equal(result.fieldsFilled,5);
 for(const [id,k] of [['first','first_name'],['last','last_name'],['city','city'],['zip','postal_code'],['email','email']])
  assert.equal(await page.locator('#'+id).inputValue(),v[k]);
 assert.equal(await page.locator('#dob').inputValue(),'');
 assert.equal(await page.locator('#state').inputValue(),'');
 assert.equal(await page.locator('#pdf').inputValue(),'');
 const record=fixtureAuthorizationPdf("26-000001","fictional-basic");
 const scope={...opts,caseNumber:"26-000001",owner:"fictional-basic"};
 for(const bad of [fixtureAuthorizationPdf("26-000002","fictional-plus"),{...record,revoked:true},{...record,signed:false},{...record,bytes:Buffer.from("wrong document")}])assert.equal((await attachPeopleSearchUSAFixtureAuthorization(page,bad,scope)).status,"needs_operator");
 assert.equal(await page.locator('#pdf').inputValue(),'');
 assert.equal((await attachPeopleSearchUSAFixtureAuthorization(page,record,{...scope,operatorApproved:false})).status,"needs_operator");
 const attached=await attachPeopleSearchUSAFixtureAuthorization(page,record,scope);
 assert.equal(attached.attachmentPrepared,true);
 assert.equal(attached.submitted,false);
 const selected=await page.locator('#pdf').evaluate(async e=>({count:e.files.length,type:e.files[0].type,size:e.files[0].size,header:(await e.files[0].text()).slice(0,8)}));
 assert.deepEqual(selected,{count:1,type:"application/pdf",size:record.bytes.length,header:"%PDF-1.4"});
 assert.equal(await page.evaluate(()=>window.submits),0);
 assert.equal(served,1);assert.equal(aborted,0);
 console.log(JSON.stringify({status:'prepared_not_submitted',fieldsFilled:5,dobEntered:false,pdfAttachedLocally:true,pdfUploaded:false,submitted:false,removed:false,liveProviderTraffic:false}));
 await ctx.close();
}finally{await browser.close();}
