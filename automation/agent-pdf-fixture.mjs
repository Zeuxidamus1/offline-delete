// Real Chromium interactions, fictional form and fixture inputs only.
// Every outbound browser request is intercepted and no live provider is contacted.
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {OfflineAgentPdfPilot} from "../staging/phase2/offline-agent-pdf-pilot.mjs";
const pilot=new OfflineAgentPdfPilot(),target="https://agent-pdf.example.invalid/mock-form";
const html='<!doctype html><title>Fictional agent request</title><form method="post" enctype="multipart/form-data"><label><input type="radio" name="choice" value="privacy">Privacy preferences</label><label><input type="radio" name="choice" value="remove" required>Remove my information</label><label>First name<input name="first_name" required></label><label>Last name<input name="last_name" required></label><label>Birth date<input name="birth_date" type="date" required></label><label>City<input name="city" required></label><label>ZIP<input name="zip" required></label><label>State<select name="state"><option value="LA">LA</option></select></label><label>Agent email<input name="agent_email" type="email" required></label><label><input name="agent" type="checkbox" required>Authorized agent</label><label>Signed PDF<input name="signed_authorization_pdf" type="file" accept="application/pdf" required></label><button type="submit">Submit fictional removal</button></form>';
const browser=await chromium.launch({headless:true});
try {
 const context=await browser.newContext({serviceWorkers:"block",permissions:[]});
 let posts=0,unexpected=0;
 await context.route("**/*",async route=>{
  const req=route.request();
  if(req.url()===target&&req.method()==="GET")return route.fulfill({status:200,contentType:"text/html",body:html});
  if(req.url()===target&&req.method()==="POST"){assert.match(req.headers()["content-type"],/^multipart\/form-data;/);posts++;return route.fulfill({status:200,contentType:"text/html",body:"<!doctype html><h1>Check fictional agent email</h1>"});}
  unexpected++;return route.abort();
 });
 const page=await context.newPage();
 for(const provider of pilot.listProviders()){
  const j=pilot.prepare(provider.domain);assert.equal(j.formTarget,target);assert.equal(j.dispatchAllowed,false);
  await page.goto(target);
  await page.getByRole("radio",{name:"Remove my information"}).check();
  for(const key of ["first_name","last_name","birth_date","city","zip","agent_email"])await page.locator('[name="'+key+'"]').fill(j.fields[key]);
  await page.locator('[name="state"]').selectOption(j.fields.state);
  await page.getByRole("checkbox",{name:"Authorized agent"}).check();
  const pdf=pilot.getPdf(j.id);
  await page.locator('[name="signed_authorization_pdf"]').setInputFiles({name:"STAGING-ONLY.pdf",mimeType:"application/pdf",buffer:Buffer.from(pdf)});
  assert.equal(await page.locator('[name="signed_authorization_pdf"]').evaluate(e=>e.files[0].size),pdf.length);
  assert.equal(await page.locator("form").evaluate(e=>e.checkValidity()),true);
  assert.throws(()=>pilot.simulateSubmission(j.id),/Review required/);
  pilot.review(j.id,{actor:"fixture-operator",approve:true,pdfSha256:j.pdfSha256});
  await page.getByRole("button",{name:"Submit fictional removal"}).click();
  await page.getByRole("heading",{name:"Check fictional agent email"}).waitFor();
  const submitted=pilot.simulateSubmission(j.id);
  const envelope={messageId:"fixture:browser-"+j.id,sender:"receipt@example.invalid",recipient:"agent@example.invalid",receiptToken:submitted.receiptToken,caseNumber:submitted.caseNumber,domain:submitted.domain,kind:"request_received"};
  assert.equal(pilot.ingestFixtureEmail(envelope).job.state,"simulated_receipt_recorded");
 }
 assert.equal(posts,6);assert.equal(unexpected,0);
 assert.ok(pilot.listJobs().every(j=>j.externalRequests===0&&j.state==="simulated_receipt_recorded"));
 console.log("PASS: six fictional agent forms, six PDF uploads, explicit review, six synthetic receipts; all browser traffic intercepted");
 await context.close();
}finally{await browser.close();}
