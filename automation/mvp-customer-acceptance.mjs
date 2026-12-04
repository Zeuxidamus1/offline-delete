import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {chromium} from "playwright";
const html=readFileSync(new URL("../staging/mvp/customer.html",import.meta.url),"utf8");
const origin="https://mvp.example.invalid/",base="https://axplxnnqsdfxtvgcgvnj.supabase.co";
const token="fixture-only-not-a-jwt",password="fictional-browser-test-only",cid="11111111-1111-4111-8111-111111111111",tid="22222222-2222-4222-8222-222222222222";
const browser=await chromium.launch({headless:true});
try{
 for(const viewport of [{width:390,height:844},{width:1280,height:800}]){
 let signed=false,signs=0,ready=false,tickets=[],unexpected=0,upgraded=false,confirmations=0,quotes=0;
 const ctx=await browser.newContext({viewport,serviceWorkers:"block",acceptDownloads:true});
 await ctx.route("**/*",async route=>{
  const req=route.request(),url=req.url();
  if(url===origin&&req.method()==="GET")return route.fulfill({status:200,contentType:"text/html",body:html});
  if(!url.startsWith(base+"/")){unexpected++;return route.abort();}
  const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"apikey,authorization,content-type","Access-Control-Allow-Methods":"GET,POST,OPTIONS"};
  if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
  const path=url.slice(base.length),x=req.method()==="POST"?req.postDataJSON():{};
  let out;
  if(path==="/auth/v1/token?grant_type=password"){assert.equal(x.email,"test.basic@example.com");assert.equal(x.password,password);out={access_token:token};}
  else{
   assert.equal(req.headers().authorization,"Bearer "+token);
   if(path==="/functions/v1/staging-phase2-fulfillment"&&req.method()==="GET")out={sandbox:true,plan:upgraded?"Plus Monthly":"Basic Monthly",plan_code:upgraded?"plus_monthly":"basic_monthly",plus_eligible:upgraded,case_history:signed?[{case_number:"26-000001",status:"active"}]:[],membership_status:"active",service_eligible:true,refund_history:[],case_number:signed?"26-000001":null,case_status:signed?"active":"awaiting_review",tasks:signed?[{provider:"fixture-alpha",status:"research_needed"}]:[],consent_version:"subscription-removal-v1",consent_text:"Fictional consent only",authorized:signed,pdf_available:signed};
   else if(path==="/functions/v1/staging-phase2-fulfillment"&&x.action==="sign"){assert.equal(x.signed_name,"Fictional Basic");assert.equal(x.consent_accepted,true);assert.equal(x.consent_version,"subscription-removal-v1");signed=true;signs++;out={sandbox:true};}
   else if(path==="/functions/v1/staging-phase2-fulfillment"&&x.action==="pdf"){assert.equal(signed,true);return route.fulfill({status:200,headers,contentType:"application/pdf",body:"%PDF-1.4\n% fictional transport fixture only\n%%EOF"});}
   else if(path==="/functions/v1/staging-phase2-fulfillment"&&x.action==="list_custom")out={sandbox:true,requests:[]};
   else if(path==="/functions/v1/staging-plan-change"&&x.action==="quote"){assert.equal(x.target_plan,"plus_monthly");assert.equal(signed,true);assert.equal(upgraded,false);quotes++;out={sandbox:true,preview_only:true,request_id:cid,expires_at:new Date(Date.now()+300000).toISOString(),current_plan:"basic_monthly",target_plan:"plus_monthly",proration_cents:350,target_monthly_cents:1999,preview_invoice_amount_due_cents:350,currency:"usd"};}
   else if(path==="/functions/v1/staging-plan-change"&&x.action==="confirm"){assert.deepEqual(x,{action:"confirm",target_plan:"plus_monthly",request_id:cid,accepted:true,monthly_cents:1999,amount_due_cents:350,proration_cents:350,consent_version:"plan-change-v1"});assert.equal(quotes,1);confirmations++;upgraded=true;out={sandbox:true,applied:true,plan_code:"plus_monthly"};}
   else if(path==="/functions/v1/staging-support-tickets"&&x.action==="case_options")out={cases:signed?[{id:cid,case_number:"26-000001"}]:[]};
   else if(path==="/functions/v1/staging-support-tickets"&&x.action==="list")out={tickets};
   else if(path==="/functions/v1/staging-support-tickets"&&x.action==="create"){assert.equal(x.ticket.case_id,cid);tickets=[{id:tid,subject:x.ticket.subject,message:x.ticket.message,status:"open",case_number:"26-000001",customer_number:"PD-C-900001"}];out={sandbox:true};}
   else if(path==="/functions/v1/staging-consolidated"&&x.action==="customer_verifications")out={sandbox:true,requests:[{task_id:tid,case_number:"26-000001",provider:"fixture-alpha",status:ready?"ready_for_operator":"awaiting_customer",deadline:"2026-12-03T12:00:00Z",overdue:false}]};
   else if(path==="/functions/v1/staging-consolidated"&&x.action==="customer_ready"){assert.equal(x.task_id,tid);ready=true;out={sandbox:true};}
   else{unexpected++;return route.abort();}
  }
  return route.fulfill({status:200,headers,contentType:"application/json",body:JSON.stringify(out)});
 });
 const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(origin);await page.locator("#password").fill(password);await page.locator("#signIn").click();
 await page.locator("#lifecycle").waitFor({state:"visible"});
 assert.equal(await page.locator("#password").inputValue(),"");assert.equal(await page.locator("#case").textContent(),"No case yet");
 await page.locator("#sign").click();assert.match(await page.locator("#status").textContent(),/Check the simulated consent/);assert.equal(signs,0);
 await page.locator("#accepted").check();await page.locator("#sign").click();await page.waitForFunction(()=>document.getElementById("sign").disabled);
 assert.equal(signs,1);assert.match(await page.locator("#case").textContent(),/26-000001/);
 const dl=page.waitForEvent("download");await page.locator("#pdf").click();assert.equal((await dl).suggestedFilename(),"staging-fictional-authorization.pdf");
 await page.locator("#ticketCase").selectOption(cid);await page.locator("#ticketSubject").fill("Fictional question");await page.locator("#ticketMessage").fill("Synthetic ticket only");await page.locator("#createTicket").click();await page.getByText("Fictional question | open").waitFor();
 await page.locator("#verifyRefresh").click();await page.getByRole("button",{name:"I'm ready (simulation)",exact:true}).click();await page.getByText(/ready_for_operator/).waitFor();assert.equal(ready,true);
 await page.locator("#planPreview").click();await page.locator("#planConfirmation").waitFor({state:"visible"});assert.equal(await page.locator("#planConfirm").isDisabled(),true);assert.equal(confirmations,0);assert.match(await page.locator("#planQuote").textContent(),/\$3\.50/);
 await page.locator("#planAccepted").check();await page.locator("#planConfirm").click();await page.waitForFunction(()=>document.getElementById("membership").textContent.includes("Plus Monthly"));assert.equal(confirmations,1);assert.equal(await page.locator("#case").textContent(),"26-000001 | active");assert.equal(await page.locator("#customEntry").isVisible(),true);assert.equal(await page.locator("#planConfirmation").isVisible(),false);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 await page.locator("#logout").click();assert.equal(await page.locator("#dash").isVisible(),false);assert.equal(await page.locator("#support").isVisible(),false);assert.equal(await page.locator("#lifecycle").isVisible(),false);assert.equal(await page.locator("#tickets").textContent(),"");assert.equal(await page.evaluate(()=>localStorage.length),0);assert.equal(unexpected,0);assert.deepEqual(errors,[]);
 console.log("PASS: MVP customer mocked browser journey "+viewport.width+"px, consent gate, case, PDF transport, support, verification, explicit plan confirmation, logout; all network intercepted");await ctx.close();
 }
}finally{await browser.close();}
