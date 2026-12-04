// STAGING ONLY: named administrator + MFA; no diagnostic-token fallback.
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {namedOperatorGate} from "./gate.mjs";
import {renderAuthorizationPdf} from "./staging-pdf.js";
const project="https://axplxnnqsdfxtvgcgvnj.supabase.co";
const headers={"Access-Control-Allow-Origin":"null","Access-Control-Allow-Headers":"authorization,apikey,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const reply=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers:{...headers,"Content-Type":"application/json"}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(url!==project||!anon||!service||!Deno.env.get("STRIPE_SECRET_KEY")?.startsWith("sk_test_")||Deno.env.get("SUBSCRIPTION_LIVE_APPROVED")==="true"||Deno.env.get("SUBSCRIPTION_CHECKOUT_ENABLED")==="true")return reply({error:"Staging only"},503);
 const token=req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
 if(!token)return reply({error:"Sign in required"},401);
 try{
  const auth=createClient(url,anon,{auth:{persistSession:false}});
  const {data:{user},error}=await auth.auth.getUser(token);
  if(error||!user||user.is_anonymous||!user.email_confirmed_at)return reply({error:"Sign in required"},401);
  const assurance=await auth.auth.mfa.getAuthenticatorAssuranceLevel(token);
  const db=createClient(url,service,{auth:{persistSession:false}});
  const access=await db.rpc("staging_named_operator_allowed",{p_operator:user.id});
  if(assurance.error||access.error||!namedOperatorGate({user,assurance:assurance.data,allowed:access.data}))return reply({error:"Named operator and MFA required"},403);
  // getUser and getClaims verify the presented token before its session identifier is used.
  const claims=await auth.auth.getClaims(token);
  const sessionId=claims.data?.claims?.session_id;
  if(claims.error||claims.data?.claims?.sub!==user.id||typeof sessionId!=="string"||!uuid.test(sessionId)||claims.data?.claims?.aal!=="aal2")return reply({error:"Sign in again"},401);
  const live=await db.rpc("staging_live_admin_session",{p_user:user.id,p_session:sessionId});
  if(live.error)return reply({error:"Session validation unavailable"},503);
  if(live.data!==true)return reply({error:"Sign in again"},401);
  const raw=await req.text();if(raw.length>3000)return reply({error:"Request too large"},413);
  const x=JSON.parse(raw);
  const actions=["list","pdf","prepare","approve","submit","receipt"];
  if(!x||!actions.includes(x.action))return reply({error:"Invalid pilot action"},400);
  const rpc=async(action:string,args:Record<string,unknown>={})=>{
   const r=await db.rpc("staging_agent_pdf_pilot",{p_operator:user.id,p_action:action,...args});
   if(r.error||!r.data||r.data.sandbox!==true)throw Error("Pilot action blocked");
   return r.data;
  };
  if(x.action==="list")return reply(await rpc("list"));
  if(x.action==="receipt"){
   const e=x.envelope;
   if(!e||Object.keys(e).sort().join("|")!=="caseNumber|domain|kind|messageId|receiptToken|recipient|sender"||
    e.sender!=="receipt@example.invalid"||e.recipient!=="agent@example.invalid"||e.kind!=="request_received"||e.caseNumber!=="26-000004"||
    typeof e.messageId!=="string"||!e.messageId.startsWith("fixture:")||!uuid.test(e.messageId.slice(8))||!uuid.test(e.receiptToken||"")||!uuid.test(x.job_id||"")||typeof e.domain!=="string")return reply({error:"Synthetic email envelope required"},400);
   return reply(await rpc("receipt",{p_domain:e.domain,p_job:x.job_id,p_event:e.messageId.slice(8),p_receipt:e.receiptToken}));
  }
  const context=await rpc("context");
  if(context.authorization.user_id!=="08832044-254c-4b5c-aef1-8fb89435537e")return reply({error:"Wrong fixture"},403);
  const pdf=renderAuthorizationPdf({...context,verifiedUserId:context.authorization.user_id,provider:"staging-fixture"});
  if(pdf.byteLength>10_000_000)return reply({error:"PDF exceeds size limit"},409);
  const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",pdf)),b=>b.toString(16).padStart(2,"0")).join("");
  if(x.action==="pdf")return reply({sandbox:true,sha,pdf_base64:btoa(String.fromCharCode(...pdf)),external_requests:0});
  if(!uuid.test(x.event_id||""))return reply({error:"Event ID required"},400);
  if(x.action==="prepare"){
   if(typeof x.domain!=="string"||x.domain.length>80)return reply({error:"Provider required"},400);
   return reply(await rpc("prepare",{p_domain:x.domain,p_event:x.event_id,p_sha:sha}));
  }
  if(!uuid.test(x.job_id||"")||x.attested!==true||x.pdf_sha!==sha)return reply({error:"Explicit review of current PDF required"},400);
  return reply(await rpc(x.action,{p_job:x.job_id,p_event:x.event_id,p_sha:sha}));
 }catch{return reply({error:"Pilot request blocked or unavailable; refresh before retrying"},409)}
});
