// STAGING ONLY: named administrator + MFA; no diagnostic-token fallback.
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {namedOperatorGate} from "./gate.mjs";
const project="__STAGING_PROJECT_URL__";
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
  const raw=await req.text();if(raw.length>3000)return reply({error:"Request too large"},413);
  const x=JSON.parse(raw);
  if(["snapshot","queue","lifecycle_queue"].includes(x.action)){
   const names={snapshot:"staging_operations_snapshot",queue:"staging_control_queue",lifecycle_queue:"staging_lifecycle_queue"} as const;
   const r=await db.rpc(names[x.action as keyof typeof names]);return r.error?reply({error:"Queue unavailable"},503):reply(r.data);
  }
  if(!["activate_case","approve_task","simulate_receipt","simulate_absence","acknowledge_observation","reply_ticket","close_ticket"].includes(x.action)||typeof x.target_id!=="string"||!uuid.test(x.target_id)||typeof x.request_id!=="string"||!uuid.test(x.request_id)||typeof x.expected_state!=="string"||x.expected_state.length>40)return reply({error:"Invalid action"},400);
  if(x.action==="reply_ticket"&&(typeof x.message!=="string"||x.message.trim().length<5||x.message.length>2000))return reply({error:"Invalid fictional reply"},400);
  const r=await db.rpc("staging_named_control_action",{p_operator:user.id,p_request:x.request_id,p_action:x.action,p_target:x.target_id,p_expected:x.expected_state,p_message:x.action==="reply_ticket"?x.message:""});
  return r.error?reply({error:"Action blocked; refresh before retry"},409):reply(r.data);
 }catch{return reply({error:"Operator service unavailable"},503)}
});
