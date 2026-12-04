// STAGING ONLY. Read-only ops snapshot; report access uses verified customer identity.
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const project="__STAGING_PROJECT_URL__";
const headers={"Access-Control-Allow-Origin":"null","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-staging-check-token","Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...headers,"Content-Type":"application/json"}});
async function equal(a:string,b:string){const dig=async(s:string)=>new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));const [x,y]=await Promise.all([dig(a),dig(b)]);let d=0;for(let i=0;i<x.length;i++)d|=x[i]^y[i];return d===0;}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),anon=Deno.env.get("SUPABASE_ANON_KEY");
 if(url!==project||!service||!anon||!Deno.env.get("STRIPE_SECRET_KEY")?.startsWith("sk_test_")||Deno.env.get("SUBSCRIPTION_LIVE_APPROVED")==="true"||Deno.env.get("SUBSCRIPTION_CHECKOUT_ENABLED")==="true")return reply({error:"Staging only"},503);
 try{
 const raw=await req.text();if(raw.length>512)return reply({error:"Invalid request"},413);
 const body=JSON.parse(raw),db=createClient(url,service,{auth:{persistSession:false}});
 if(body.action==="snapshot"){
  const a=Deno.env.get("STAGING_BILLING_CHECK_TOKEN")||"",b=req.headers.get("x-staging-check-token")||"";
  if(a.length<32||a.length>256||b.length<32||b.length>256||!await equal(a,b))return reply({error:"Operator authorization required"},403);
  const r=await db.rpc("staging_operations_snapshot");
  return r.error?reply({error:"Snapshot unavailable"},503):reply(r.data);
 }
 if(body.action==="customer_report"){
  const token=req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if(!token)return reply({error:"Sign in required"},401);
  const auth=createClient(url,anon,{auth:{persistSession:false}});
  const {data:{user},error}=await auth.auth.getUser(token);
  if(error||!user||user.is_anonymous||!user.email_confirmed_at||!((user.id==="33abdba2-1d4a-4a06-bf4e-521c878007c8"&&user.email==="test.basic@example.com")||(user.id==="7f4eeec2-a95a-4d72-9b61-d08e4d5d7398"&&user.email==="test.plus@example.com")))return reply({error:"Fictional customer required"},403);
  const r=await db.rpc("staging_customer_report",{p_user:user.id});
  if(r.error)return reply({error:"Report unavailable"},503);
  return r.data?reply(r.data):reply({error:"No case report yet"},404);
 }
 return reply({error:"Invalid action"},400);
 }catch{return reply({error:"Operation unavailable"},503)}
});