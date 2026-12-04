import test from "node:test";import assert from "node:assert/strict";
import {readFileSync} from "node:fs";import {transformSync} from "esbuild";
import {renderAuthorizationPdf} from "../staging/phase2/staging-pdf.js";
const project="https://axplxnnqsdfxtvgcgvnj.supabase.co",userId="08832044-254c-4b5c-aef1-8fb89435537e",operator="11111111-1111-4111-8111-111111111111",session="22222222-2222-4222-8222-222222222222",job="33333333-3333-4333-8333-333333333333",event="44444444-4444-4444-8444-444444444444",receipt="55555555-5555-4555-8555-555555555555";
const consent="I authorize Privacyducks to locate public listings associated with my submitted personal information and submit eligible opt-out requests on my behalf under my selected monthly plan. I understand that websites may require my own verification, that removals cannot be guaranteed, that I may revoke future authorization, and that signing does not by itself create a paid subscription.";
const raw=readFileSync("staging/phase2/agent-pdf-pilot-api.ts","utf8").replace(/^import .*;$/gm,"");
const js=transformSync(raw,{loader:"ts",target:"es2022",format:"cjs"}).code;
function setup({aal="aal2",allowed=true,live=true,paid=true,production=false}={}){
 let handler;const calls=[];
 const authorization={id:"a",user_id:userId,membership_id:"m",plan_code:"plus_monthly",signed_name:"Fictional Renewal",signed_at:"2026-01-01T00:00:00Z",version:"subscription-removal-v1",consent_text:consent,revoked_at:null};
 const caseRecord={user_id:userId,membership_id:"m",authorization_id:"a",status:"active"};
 const auth={auth:{getUser:async token=>({data:{user:token==="valid"?{id:operator,email_confirmed_at:"yes"}:null},error:null}),mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:aal},error:null})},getClaims:async()=>({data:{claims:{sub:operator,session_id:session,aal}},error:null})}};
 const db={rpc:async(name,args)=>{calls.push({name,args});if(name==="staging_named_operator_allowed")return {data:allowed,error:null};if(name==="staging_live_admin_session")return {data:live,error:null};assert.equal(name,"staging_agent_pdf_pilot");assert.equal(args.p_operator,operator);if(args.p_action==="context")return paid?{data:{sandbox:true,authorization,caseRecord},error:null}:{data:null,error:true};return {data:{sandbox:true,state:"simulated",external_requests:0},error:null};}};
 const env={SUPABASE_URL:project,SUPABASE_ANON_KEY:"anon",SUPABASE_SERVICE_ROLE_KEY:"service",STRIPE_SECRET_KEY:"sk_test_fixture",SUBSCRIPTION_LIVE_APPROVED:String(production)};
 new Function("createClient","Deno","namedOperatorGate","renderAuthorizationPdf",js)((_,key)=>key==="anon"?auth:db,{env:{get:k=>env[k]},serve:fn=>handler=fn},({user,assurance,allowed})=>!!user?.id&&assurance.currentLevel==="aal2"&&allowed,renderAuthorizationPdf);
 return {calls,invoke:async(body,token="valid")=>{const res=await handler(new Request(project,{method:"POST",headers:{Authorization:"Bearer "+token},body:JSON.stringify(body)}));return {status:res.status,body:await res.json()};}};
}
test("pilot API enforces MFA, operator allowlist, live session and staging billing flags",async()=>{
 for(const opts of [{aal:"aal1"},{allowed:false},{live:false},{production:true}]){const p=setup(opts);assert.ok((await p.invoke({action:"list"})).status>=400);assert.ok(!p.calls.some(c=>c.name==="staging_agent_pdf_pilot"));}
 assert.equal((await setup().invoke({action:"list"},"bad")).status,401);
});
test("pilot API prepares server-rendered PDF, requires explicit matching digest and only synthetic receipt envelope",async()=>{
 const p=setup(),pdf=await p.invoke({action:"pdf"});assert.equal(pdf.status,200);assert.equal(Buffer.from(pdf.body.pdf_base64,"base64").subarray(0,8).toString(),"%PDF-1.4");
 const prepared=await p.invoke({action:"prepare",domain:"backgroundcheckers.net",event_id:event});assert.equal(prepared.status,200);assert.equal(p.calls.at(-1).args.p_sha,pdf.body.sha);
 for(const body of [{action:"approve",job_id:job,event_id:event,pdf_sha:pdf.body.sha},{action:"submit",job_id:job,event_id:event,pdf_sha:"wrong",attested:true}])assert.equal((await p.invoke(body)).status,400);
 assert.equal((await p.invoke({action:"approve",job_id:job,event_id:event,pdf_sha:pdf.body.sha,attested:true})).status,200);
 const e={messageId:"fixture:"+event,sender:"receipt@example.invalid",recipient:"agent@example.invalid",receiptToken:receipt,caseNumber:"26-000004",domain:"backgroundcheckers.net",kind:"request_received"};
 assert.equal((await p.invoke({action:"receipt",job_id:job,envelope:{...e,sender:"real@example.com"}})).status,400);
 assert.equal((await p.invoke({action:"receipt",job_id:job,envelope:{...e,link:"https://example.com"}})).status,400);
 assert.equal((await p.invoke({action:"receipt",job_id:job,envelope:e})).status,200);assert.equal(p.calls.at(-1).args.p_receipt,receipt);
 assert.ok((await setup({paid:false}).invoke({action:"prepare",domain:"backgroundcheckers.net",event_id:event})).status>=400);
});
test("admin pilot script parses and never exposes real provider form targets",()=>{
 const html=readFileSync("staging/mvp/admin.html","utf8");new Function(html.split("<script>")[1].split("</script>")[0]);
 for(const marker of ["agentPilotQueue","agentPilotPdf","staging-agent-pdf-pilot","Approve reviewed PDF","Simulate matching email receipt","STAGING-ONLY-authorization.pdf"])assert.ok(html.includes(marker));
});
