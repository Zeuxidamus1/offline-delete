// STAGING ONLY: no real mail, provider traffic or deletion.
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {parseSyntheticEnvelope} from "./mail-envelope.mjs";
import {reconcilePreview} from "./reconcile.mjs";
const project="__STAGING_PROJECT_URL__";
const headers={"Access-Control-Allow-Origin":"null","Access-Control-Allow-Headers":"apikey,authorization,content-type,x-staging-check-token","Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...headers,"Content-Type":"application/json"}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function equal(a:string,b:string){const dig=async(s:string)=>new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));const [x,y]=await Promise.all([dig(a),dig(b)]);let d=0;for(let i=0;i<x.length;i++)d|=x[i]^y[i];return d===0;}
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
 const a=Deno.env.get("STAGING_BILLING_CHECK_TOKEN")||"",b=req.headers.get("x-staging-check-token")||"";
 if(a.length<32||a.length>256||b.length<32||b.length>256||!await equal(a,b))return reply({error:"Operator authorization required"},403);
 if(x.action==="queue")return send("staging_lifecycle_queue");
 if(x.action==="fixture_email"){
  let envelope;try{envelope=parseSyntheticEnvelope(x.envelope)}catch{return reply({error:"Invalid synthetic envelope"},400);}
  const r=await db.rpc("staging_ingest_fixture_email",envelope);
  if(r.error)return reply({error:"Receipt intake blocked"},409);
  if(!r.data||!["matched_review","quarantined"].includes(r.data.status))return reply({error:"Receipt result unavailable; refresh before retrying"},503);
  return reply({...r.data,sandbox:true});
 }
 if(x.action==="billing_reconciliation"){
  const key=Deno.env.get("STRIPE_SECRET_KEY")||"";
  const allowed=await db.from("staging_phase2_allowed_users").select("user_id").limit(2);
  if(allowed.error||allowed.data?.length!==1)return reply({error:"Fixture unavailable"},503);
  const m=await db.from("customer_memberships").select("user_id,plan_code,status,current_period_end,cancel_at_period_end,stripe_subscription_id,stripe_customer_id").eq("user_id",allowed.data[0].user_id).not("stripe_subscription_id","is",null).order("created_at",{ascending:false}).limit(2);
  if(m.error||m.data?.length!==1||!/^sub_[A-Za-z0-9]+$/.test(m.data[0].stripe_subscription_id))return reply({error:"Unambiguous fixture required"},409);
  const local=m.data[0];
  const res=await fetch("https://api.stripe.com/v1/subscriptions/"+encodeURIComponent(local.stripe_subscription_id)+"?expand%5B%5D=latest_invoice",{headers:{Authorization:"Bearer "+key,"Stripe-Version":"2025-02-24.acacia"},signal:AbortSignal.timeout(10000)});
  if(!res.ok)return reply({error:"Stripe read unavailable"},503);
  const sub=await res.json(),price=Deno.env.get(local.plan_code==="basic_monthly"?"STRIPE_BASIC_MONTHLY_PRICE_ID":"STRIPE_PLUS_MONTHLY_PRICE_ID");
  if(!price)return reply({error:"Test price unavailable"},503);
  return reply(reconcilePreview(local,sub,price));
 }
 if(["assign","expire","cancel","resume"].includes(x.action)&&typeof x.task_id==="string"&&uuid.test(x.task_id)){
  if(x.action==="assign"&&(!Number.isInteger(x.minutes)||x.minutes<1||x.minutes>60))return reply({error:"Select 1–60 simulated minutes"},400);
  return send("staging_verification_action",{p_task:x.task_id,p_user:null,p_action:x.action,p_deadline:x.action==="assign"?new Date(Date.now()+x.minutes*60000).toISOString():null});
 }
 return reply({error:"Invalid action"},400);
 }catch{return reply({error:"Lifecycle service unavailable"},503)}
});
