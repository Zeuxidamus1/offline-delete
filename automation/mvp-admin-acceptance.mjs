import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {chromium} from "playwright";
import {OfflineAgentPdfPilot} from "../staging/phase2/offline-agent-pdf-pilot.mjs";
const html=readFileSync(new URL("../staging/mvp/admin.html",import.meta.url),"utf8");
const pageUrl="https://dashboard.example.invalid/";
const origin="https://axplxnnqsdfxtvgcgvnj.supabase.co",base=origin+"/functions/v1/";
const aal1="mock-password-session",aal2="mock-mfa-session";
const browser=await chromium.launch({headless:true});
let state="awaiting_review",taskState="research_needed",mutations=0,unexpected=0;
const pdfPilot=new OfflineAgentPdfPilot();let pilotMutations=0;
const taskId="11111111-1111-4111-8111-111111111111",caseId="22222222-2222-4222-8222-222222222222";
try{
 const context=await browser.newContext({serviceWorkers:"block",acceptDownloads:false,permissions:[]});
 await context.route("**/*",async route=>{
  const req=route.request(),url=req.url();
  if(url===pageUrl&&req.method()==="GET")return route.fulfill({status:200,contentType:"text/html",body:html});
  if(url.startsWith(origin+"/auth/v1/")){
   const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"apikey,authorization,content-type","Access-Control-Allow-Methods":"GET,POST,OPTIONS"};
   if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
   const path=url.slice(origin.length),auth=req.headers().authorization;let out;
   if(path==="/auth/v1/token?grant_type=password"){assert.equal(req.postDataJSON().email,"test.admin@example.com");out={access_token:aal1,user:{email:"test.admin@example.com"}};}
   else if(path==="/auth/v1/user"){assert.equal(auth,"Bearer "+aal1);out={factors:[{id:"mock-factor",factor_type:"totp",status:"verified"}]};}
   else if(path.endsWith("/challenge")){assert.equal(auth,"Bearer "+aal1);out={id:"mock-challenge"};}
   else if(path.endsWith("/verify")){assert.equal(auth,"Bearer "+aal1);assert.equal(req.postDataJSON().code,"123456");out={access_token:aal2};}
   else if(path==="/auth/v1/logout?scope=local"){assert.equal(auth,"Bearer "+aal2);out={};}
   else{unexpected++;return route.abort();}
   return route.fulfill({status:200,headers,contentType:"application/json",body:JSON.stringify(out)});
  }
  if(url.startsWith(base)&&["OPTIONS","POST"].includes(req.method())){
   const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"apikey,authorization,content-type","Access-Control-Allow-Methods":"POST,OPTIONS"};
   if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
   assert.equal(req.headers().authorization,"Bearer "+aal2);assert.equal(req.headers()["x-staging-check-token"],undefined);
   const x=req.postDataJSON(),endpoint=url.slice(base.length);
   let out;
   if(endpoint==="staging-named-operator"&&x.action==="snapshot")out={sandbox:true,generated_at:"2026-12-03T00:00:00Z",metrics:{active_customers:1,awaiting_authorization:0,review_cases:state==="awaiting_review"?1:0,active_cases:state==="active"?1:0,tasks:1,verified_removed:0,customer_action:0,open_tickets:0,synthetic_monthly_plan_value_cents:1299,actual_revenue_cents:0,operating_cost_cents:null},customers:[],cases:[],tasks:[],monitoring:[],tickets:[],admin_notifications:0,reminder_counts:{},provider_fixtures:2,provider_inbox:"not_connected"};
   else if(endpoint==="staging-named-operator"&&x.action==="queue")out={sandbox:true,cases:[{id:caseId,case_number:"26-000001",status:state}],tasks:[{id:taskId,case_number:"26-000001",site_slug:"fixture-alpha",status:taskState}],alerts:[],tickets:[],inbox:[],audit:[]};
   else if(endpoint==="staging-named-operator"&&x.action==="lifecycle_queue")out={sandbox:true,email:[],verification:[],workload:{[taskState]:1}};
   else if(endpoint==="staging-named-operator"&&x.action==="activate_case"){assert.equal(x.target_id,caseId);assert.equal(x.expected_state,"awaiting_review");assert.match(x.request_id,/^[0-9a-f-]{36}$/i);state="active";mutations++;out={sandbox:true,state};}
   else if(endpoint==="staging-named-operator"&&x.action==="approve_task"){assert.equal(x.target_id,taskId);assert.equal(x.expected_state,"research_needed");assert.equal(state,"active");taskState="ready_to_send";mutations++;out={sandbox:true,state:taskState};}
   else if(endpoint==="staging-agent-pdf-pilot"){
    if(x.action==="list")out={sandbox:true,case_number:"26-000004",eligible:true,jobs:pdfPilot.listJobs().map(j=>({id:j.id,domain:j.domain,state:j.state,pdf_sha:j.pdfSha256,receipt_token:j.receiptToken}))};
    else if(x.action==="prepare"){const j=pdfPilot.prepare(x.domain);pilotMutations++;out={sandbox:true,state:j.state};}
    else if(x.action==="pdf"){const j=pdfPilot.listJobs()[0];out={sandbox:true,sha:j.pdfSha256,pdf_base64:Buffer.from(pdfPilot.getPdf(j.id)).toString("base64")};}
    else if(x.action==="approve"){assert.equal(x.attested,true);const j=pdfPilot.review(x.job_id,{actor:"fixture-operator",approve:true,pdfSha256:x.pdf_sha});pilotMutations++;out={sandbox:true,state:j.state};}
    else if(x.action==="submit"){assert.equal(x.attested,true);assert.equal(x.pdf_sha,pdfPilot.listJobs()[0].pdfSha256);const j=pdfPilot.simulateSubmission(x.job_id);pilotMutations++;out={sandbox:true,state:j.state};}
    else if(x.action==="receipt"){assert.equal(x.envelope.caseNumber,"26-000004");const j=pdfPilot.ingestFixtureEmail({...x.envelope,caseNumber:"FIXTURE-72"}).job;pilotMutations++;out={sandbox:true,state:j.state};}
    else{unexpected++;return route.abort();}
   }
   else{unexpected++;return route.abort();}
   return route.fulfill({status:200,headers,contentType:"application/json",body:JSON.stringify(out)});
  }
  unexpected++;return route.abort();
 });
 const page=await context.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("dialog",d=>d.accept());
 await page.goto(pageUrl);await page.locator("#password").fill("fictional-password");await page.getByRole("button",{name:"Sign in",exact:true}).click();await page.locator("#code").waitFor();assert.equal(await page.locator("#workspace").isVisible(),false);await page.locator("#code").fill("123456");await page.getByRole("button",{name:"Verify and open dashboard",exact:true}).click();
 await page.getByRole("button",{name:"Activate fictional case",exact:true}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Approve synthetic task",exact:true}).count(),0);
 await page.getByRole("button",{name:"Activate fictional case",exact:true}).click();
 await page.getByRole("button",{name:"Approve synthetic task",exact:true}).waitFor();
 await page.getByRole("button",{name:"Approve synthetic task",exact:true}).click();
 await page.getByRole("button",{name:"Create fictional submission receipt",exact:true}).waitFor();
 await page.getByRole("button",{name:"Refresh PDF pilot",exact:true}).click();
 const row=page.locator("#agentPilotList > div").filter({hasText:"backgroundcheckers.net"});
 await row.getByRole("button",{name:"Prepare fictional form"}).click();
 await row.getByRole("button",{name:"Approve reviewed PDF"}).waitFor();
 await row.getByRole("button",{name:"Approve reviewed PDF"}).click();
 await page.locator("#agentPilotStatus").filter({hasText:"Download and inspect"}).waitFor();assert.equal(pilotMutations,1);
 await page.getByRole("button",{name:"Download fictional authorization PDF",exact:true}).click();
 await page.locator("#agentPilotStatus").filter({hasText:"PDF downloaded"}).waitFor();
 await row.getByRole("button",{name:"Approve reviewed PDF"}).click();
 await row.getByRole("button",{name:"Simulate form submission"}).click();
 await row.getByRole("button",{name:"Simulate matching email receipt"}).click();
 await row.getByText("simulated_receipt_recorded",{exact:true}).waitFor();
 assert.equal(pilotMutations,4);
 assert.equal(mutations,2);assert.equal(unexpected,0);assert.deepEqual(errors,[]);
 await page.getByRole("button",{name:"Sign out",exact:true}).click();
 assert.equal(await page.locator("#workspace").isVisible(),false);assert.equal(await page.locator("#password").inputValue(),"");
 assert.equal(await page.evaluate(()=>localStorage.length),0);
 console.log("PASS: mocked dashboard activation, approval, state refresh, disconnect, no external traffic");
 await context.close();
}finally{await browser.close();}

await import("./agent-pdf-fixture.mjs");
