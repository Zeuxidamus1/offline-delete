// STAGING ONLY: no real mail, provider traffic or deletion.
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const project="__STAGING_PROJECT_URL__";
const headers={"Access-Control-Allow-Origin":"null","Access-Control-Allow-Headers":"apikey,authorization,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...headers,"Content-Type":"application/json"}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),anon=Deno.env.get("SUPABASE_ANON_KEY");
 if(url!==project||!service||!anon||!Deno.env.get("STRIPE_SECRET_KEY")?.startsWith("sk_test_")||Deno.env.get("SUBSCRIPTION_LIVE_APPROVED")==="true"||Deno.env.get("SUBSCRIPTION_CHECKOUT_ENABLED")==="true")return reply({error:"Staging only"},503);
 try{
 const raw=await req.text();if(raw.length>1500)return reply({error:"Request too large"},413);
 const x=JSON.parse(raw),db=createClient(url,service,{auth:{persistSession:false}});
 const send=async(name:string,args:Record<string,unknown>={})=>{const r=await db.rpc(name,args);return r.error?reply({error:"Request blocked or unavailable"},409):r.data?reply(r.data):reply({error:"Not available"},404)};
 if(["monthly_report","customer_verifications","customer_ready","deletion_preview","account_export"].includes(x.action)){
  const token=req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if(!token)return reply({error:"Sign in required"},401);
  const auth=createClient(url,anon,{auth:{persistSession:false}});
  const {data:{user},error}=await auth.auth.getUser(token);
  if(error||!user||user.is_anonymous||!user.email_confirmed_at||!((user.id==="33abdba2-1d4a-4a06-bf4e-521c878007c8"&&user.email==="test.basic@example.com")||(user.id==="7f4eeec2-a95a-4d72-9b61-d08e4d5d7398"&&user.email==="test.plus@example.com")))return reply({error:"Fictional account required"},403);
  if(x.action==="account_export")return send("staging_account_export",{p_user:user.id});
  if(x.action==="monthly_report"){
   if(typeof x.month!=="string"||!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(x.month))return reply({error:"Month start required"},400);
   return send("staging_monthly_report",{p_user:user.id,p_month:x.month});
  }
  if(x.action==="customer_verifications")return send("staging_customer_verification_queue",{p_user:user.id});
  if(x.action==="deletion_preview")return send("staging_deletion_preview",{p_user:user.id});
  if(typeof x.task_id!=="string"||!uuid.test(x.task_id))return reply({error:"Invalid task"},400);
  return send("staging_verification_action",{p_task:x.task_id,p_user:user.id,p_action:"ready"});
 }
 return reply({error:"Retired administrator route; use named MFA dashboard"},410);
 }catch{return reply({error:"Lifecycle service unavailable"},503)}
});
