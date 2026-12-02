import test from "node:test";
import assert from "node:assert/strict";
import {renderAuthorizationPdf,authorizationPdfModel} from "../supabase/functions/_shared/authorization-pdf.js";
import {preparePeopleSearchUSAFixture,FIXTURE_URL} from "../automation/peoplesearchusa-review-adapter.mjs";
import {verificationSchedulePlan} from "../supabase/functions/_shared/verification-scheduler-plan.js";
import {parseSupportTicket,attachTicketContext} from "../supabase/functions/_shared/support-ticket-policy.js";
const now=Date.parse("2026-12-02T12:00:00Z"),past="2026-12-01T00:00:00Z";
const input={provider:"peoplesearchusa",verifiedUserId:"fictional-owner",now,
 authorization:{id:"auth",user_id:"fictional-owner",membership_id:"member",version:"subscription-removal-v1",
 signed_name:"Demo (Fictional)",signed_at:past,revoked_at:null,
 consent_text:"I authorize Privacyducks to locate public listings associated with my submitted personal information and submit eligible opt-out requests on my behalf under my selected monthly plan. I understand that websites may require my own verification, that removals cannot be guaranteed, that I may revoke future authorization, and that signing does not by itself create a paid subscription."},
 caseRecord:{user_id:"fictional-owner",authorization_id:"auth",membership_id:"member",status:"active"}};
test("PDF preserves recorded authorization and has a consistent xref",()=>{
 const pdf=new TextDecoder().decode(renderAuthorizationPdf(input));
 assert.match(pdf,/^%PDF-1\.4/);assert.match(pdf,/%%EOF/);
 const xref=Number(pdf.match(/startxref\n(\d+)/)[1]);
 assert.equal(pdf.slice(xref,xref+4),"xref");
 const offsets=pdf.slice(xref).split("\n").slice(3,8);
 offsets.forEach((entry,i)=>assert.ok(pdf.slice(Number(entry.slice(0,10))).startsWith((i+1)+" 0 obj")));
 assert.ok(pdf.includes(Buffer.from(input.authorization.signed_name,"latin1").toString("hex")));
 assert.equal(authorizationPdfModel(input).signedName,input.authorization.signed_name);
 assert.throws(()=>renderAuthorizationPdf({...input,verifiedUserId:"other"}));
 assert.throws(()=>renderAuthorizationPdf({...input,authorization:{...input.authorization,revoked_at:past}}));
 assert.throws(()=>renderAuthorizationPdf({...input,authorization:{...input.authorization,consent_text:"changed"}}));
 assert.throws(()=>renderAuthorizationPdf({...input,authorization:{...input.authorization,signed_name:"Demo \u4e2d"}}));
});
test("fixture prepares only permitted fields; live host and missing approval blocked",async()=>{
 const writes=[];const page={url:()=>FIXTURE_URL,getByLabel:label=>({count:async()=>1,isChecked:async()=>true,isVisible:async()=>true,isEnabled:async()=>true,fill:async value=>writes.push([label,value])})};
 const v={first_name:"Demo",last_name:"Fixture",city:"Test City",postal_code:"00000",email:"demo@example.invalid"};
 assert.equal((await preparePeopleSearchUSAFixture(page,v)).status,"needs_operator");
 assert.equal((await preparePeopleSearchUSAFixture({...page,url:()=>"https://www.peoplesearchusa.org/"},v,{fixtureOnly:true,operatorApproved:true})).status,"needs_operator");
 const r=await preparePeopleSearchUSAFixture(page,v,{fixtureOnly:true,operatorApproved:true});
 assert.equal(r.fieldsFilled,5);assert.equal(r.submitted,false);assert.equal(writes.length,5);
 assert.ok(r.manualSteps.includes("signed_authorization_pdf"));
});
test("scheduler excludes live challenges, expired actions, opt-outs and uncertain attempts",()=>{
 const actions=[{id:"a",user_id:"u",version:1,state:"awaiting_customer",requested_at:past},
 {id:"b",user_id:"v",version:1,state:"postponed",dashboard_followup_at:past,provider_challenge_started_at:past,provider_deadline_at:"2026-12-01T01:00:00Z"},
 {id:"c",user_id:"w",version:1,state:"awaiting_customer",requested_at:past},
 {id:"d",user_id:"x",version:1,state:"awaiting_customer",requested_at:past}];
 const preferences=[{user_id:"u",enabled:true,consented_at:past},{user_id:"v",enabled:true,consented_at:past},{user_id:"w",enabled:false,consented_at:past},{user_id:"x",enabled:true,consented_at:past}];
 const deliveries=[{id:"delivery",action_id:"d",event_key:"v1:d:assignment:0",status:"sending",attempted_at:past}];
 const r=verificationSchedulePlan({actions,preferences,deliveries,now});
 assert.deepEqual(r.candidates.map(a=>a.id),["a"]);assert.deepEqual(r.expired,[{id:"b",version:1}]);assert.deepEqual(r.uncertain,["delivery"]);assert.equal(r.dispatch,false);
});
test("support ticket payload strips injected ownership and validates linked case",()=>{
 const id="00000000-0000-4000-8000-000000000001";
 const t=parseSupportTicket({category:"removal",subject:"Status question",message:"Please review my case.",case_kind:"subscription",case_id:id,user_id:"untrusted",status:"closed"});
 assert.equal(t.user_id,undefined);assert.equal(t.status,undefined);
 const saved={...t,user_id:"owner"};
 assert.equal(attachTicketContext(saved,{user_id:"owner",customer_number:"PD-C-000001"},{id,user_id:"owner",case_number:"26-000001"}).case_number,"26-000001");
 assert.throws(()=>attachTicketContext(saved,{user_id:"owner"},{id,user_id:"other"}));
 assert.throws(()=>parseSupportTicket({category:"other",subject:"abc",message:"hello",case_id:id}));
});
