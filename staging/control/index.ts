// STAGING ONLY: operator control center. No Stripe or provider writes.
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const project="__STAGING_PROJECT_URL__";
const headers={"Access-Control-Allow-Origin":"null","Access-Control-Allow-Headers":"apikey,authorization,content-type,x-staging-check-token","Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...headers,"Content-Type":"application/json"}});
async function equal(a:string,b:string){const dig=async(s:string)=>new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));const [x,y]=await Promise.all([dig(a),dig(b)]);let d=0;for(let i=0;i<x.length;i++)d|=x[i]^y[i];return d===0;}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const actions=["activate_case","approve_task","simulate_receipt","simulate_absence","acknowledge_observation","reply_ticket","close_ticket"];
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(url!==project||!service||!Deno.env.get("STRIPE_SECRET_KEY")?.startsWith("sk_test_")||Deno.env.get("SUBSCRIPTION_LIVE_APPROVED")==="true"||Deno.env.get("SUBSCRIPTION_CHECKOUT_ENABLED")==="true")return reply({error:"Staging only"},503);
 const a=Deno.env.get("STAGING_BILLING_CHECK_TOKEN")||"",b=req.headers.get("x-staging-check-token")||"";
 if(a.length<32||a.length>256||b.length<32||b.length>256||!await equal(a,b))return reply({error:"Operator authorization required"},403);
 try{
  if(Number(req.headers.get("content-length")||0)>10000)return reply({error:"Request too large"},413);
  const raw=await req.text();if(raw.length>3000)return reply({error:"Request too large"},413);
  const x=JSON.parse(raw),db=createClient(url,service,{auth:{persistSession:false}});
  if(x.action==="queue"){const r=await db.rpc("staging_control_queue");return r.error?reply({error:"Queue unavailable"},503):reply(r.data);}
  if(!actions.includes(x.action)||typeof x.target_id!=="string"||!uuid.test(x.target_id)||typeof x.request_id!=="string"||!uuid.test(x.request_id)||typeof x.expected_state!=="string"||x.expected_state.length>40)return reply({error:"Invalid action"},400);
  if(x.action==="reply_ticket"&&(typeof x.message!=="string"||x.message.trim().length<5||x.message.trim().length>2000))return reply({error:"Enter a fictional reply of 5–2000 characters"},400);
  const r=await db.rpc("staging_control_action",{p_request:x.request_id,p_action:x.action,p_target:x.target_id,p_expected:x.expected_state,p_message:x.action==="reply_ticket"?x.message:""});
  if(r.error)return reply({error:"Action blocked or already processed. Refresh the queue before attempting another action."},409);
  return reply(r.data);
 }catch{return reply({error:"Control center unavailable"},503);}
});