// STAGING ONLY: named administrator + MFA; no diagnostic-token fallback.
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {namedOperatorGate} from "./gate.mjs";
import {parseSyntheticEnvelope} from "./mail-envelope.mjs";
import {reconcilePreview} from "./reconcile.mjs";
import {parseFixtureGmailMetadata} from "./monthly-mail.mjs";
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
  // getUser and getClaims verify the presented token before its session identifier is used.
  const claims=await auth.auth.getClaims(token);
  const sessionId=claims.data?.claims?.session_id;
  if(claims.error||claims.data?.claims?.sub!==user.id||typeof sessionId!=="string"||!uuid.test(sessionId)||claims.data?.claims?.aal!=="aal2")return reply({error:"Sign in again"},401);
  const live=await db.rpc("staging_live_admin_session",{p_user:user.id,p_session:sessionId});
  if(live.error)return reply({error:"Session validation unavailable"},503);
  if(live.data!==true)return reply({error:"Sign in again"},401);
  const raw=await req.text();if(raw.length>3000)return reply({error:"Request too large"},413);
  const x=JSON.parse(raw);
  if(["snapshot","queue","lifecycle_queue"].includes(x.action)){
   const names={snapshot:"staging_operations_snapshot",queue:"staging_control_queue",lifecycle_queue:"staging_lifecycle_queue"} as const;
   const r=await db.rpc(names[x.action as keyof typeof names]);return r.error?reply({error:"Queue unavailable"},503):reply(r.data);
  }
  const send=async(name:string,args:Record<string,unknown>={})=>{const r=await db.rpc(name,args);return r.error?reply({error:"Request blocked or unavailable"},409):r.data?reply(r.data):reply({error:"Not available"},404)};
 if(x.action==="fixture_email"){
  let envelope;try{envelope=parseSyntheticEnvelope(x.envelope)}catch{return reply({error:"Invalid synthetic envelope"},400);}
  const r=await db.rpc("staging_ingest_fixture_email",envelope);
  if(r.error)return reply({error:"Receipt intake blocked"},409);
  if(!r.data||!["matched_review","quarantined"].includes(r.data.status))return reply({error:"Receipt result unavailable; refresh before retrying"},503);
  return reply({...r.data,sandbox:true});
 }
 if(x.action==="monthly_mail_fixture"){
  let metadata;try{metadata=parseFixtureGmailMetadata(x.message)}catch{return reply({error:"Invalid fictional Gmail metadata"},400);}
  return send("staging_monthly_mail_ingest",{p_operator:user.id,...metadata});
 }
 if(x.action==="monthly_mail_queue"){
  const r=await db.from("staging_monthly_mail_candidates").select("message_key,provider,case_hint,state,reason,received_at,reviewed_at").order("created_at",{ascending:false}).limit(50);
  return r.error?reply({error:"Review queue unavailable"},503):reply({sandbox:true,messages:r.data||[],external_requests:0});
 }
 if(x.action==="monthly_mail_review"){
  if(typeof x.message_key!=="string"||!/^fixture:gmail:[a-z0-9-]{1,80}$/.test(x.message_key)||!["confirm","dismiss"].includes(x.decision)||(x.decision==="confirm"&&(!uuid.test(x.task_id||"")||x.attested!==true)))return reply({error:"Explicit fictional review required"},400);
  return send("staging_monthly_mail_review",{p_operator:user.id,p_key:x.message_key,p_task:x.decision==="confirm"?x.task_id:null,p_decision:x.decision,p_attested:x.attested===true});
 }
 if(x.action==="monitor_due_queue")return send("staging_monitor_due_queue");
 if(x.action==="monitor_check"){
  if(!uuid.test(x.task_id||"")||!uuid.test(x.event_id||"")||!["present","absent","inconclusive"].includes(x.outcome))return reply({error:"Invalid fictional monitoring check"},400);
  return send("staging_named_monitor_check",{p_operator:user.id,p_task:x.task_id,p_event:x.event_id,p_outcome:x.outcome});
 }
 if(x.action==="custom_queue"){
  const q=await db.from("subscription_custom_requests").select("id,listing_url,site_name,status,created_at").eq("user_id","7f4eeec2-a95a-4d72-9b61-d08e4d5d7398").like("listing_url","https://custom.example.invalid/listing/%").order("created_at",{ascending:false}).limit(50);
  return q.error?reply({error:"Custom queue unavailable"},503):reply({sandbox:true,requests:q.data||[]});
 }
 if(x.action==="custom_review"){
  if(!uuid.test(x.request_id||"")||!uuid.test(x.event_id||"")||!["accept","reject","prepare","receipt","absence","unable"].includes(x.decision)||typeof x.expected!=="string")return reply({error:"Invalid fictional review"},400);
  return send("staging_review_custom",{p_operator:user.id,p_event:x.event_id,p_request:x.request_id,p_expected:x.expected,p_action:x.decision});
 }
 if(x.action==="billing_reconciliation"){
  const key=Deno.env.get("STRIPE_SECRET_KEY")||"";
  if(x.plan!==undefined&&!["basic_monthly","plus_monthly"].includes(x.plan))return reply({error:"Invalid plan"},400);
  const fixture=x.plan==="plus_monthly"?"7f4eeec2-a95a-4d72-9b61-d08e4d5d7398":"33abdba2-1d4a-4a06-bf4e-521c878007c8";
  const allowed=await db.from("staging_phase2_allowed_users").select("user_id").eq("user_id",fixture).limit(2);
  if(allowed.error||allowed.data?.length!==1)return reply({error:"Fixture unavailable"},503);
  const m=await db.from("customer_memberships").select("user_id,plan_code,status,current_period_end,cancel_at_period_end,stripe_subscription_id,stripe_customer_id").eq("user_id",allowed.data[0].user_id).not("stripe_subscription_id","is",null).order("created_at",{ascending:false}).limit(2);
  if(m.error||m.data?.length!==1||!/^sub_[A-Za-z0-9]+$/.test(m.data[0].stripe_subscription_id))return reply({error:"Unambiguous fixture required"},409);
  const local=m.data[0];
  const res=await fetch("https://api.stripe.com/v1/subscriptions/"+encodeURIComponent(local.stripe_subscription_id)+"?expand%5B%5D=latest_invoice",{headers:{Authorization:"Bearer "+key,"Stripe-Version":"2025-02-24.acacia"},signal:AbortSignal.timeout(10000)});
  if(!res.ok)return reply({error:"Stripe read unavailable"},503);
  const sub=await res.json(),price=Deno.env.get(local.plan_code==="basic_monthly"?"STRIPE_BASIC_MONTHLY_PRICE_ID":"STRIPE_PLUS_MONTHLY_PRICE_ID");
  if(!price)return reply({error:"Test price unavailable"},503);
  return reply({...reconcilePreview(local,sub,price),plan:local.plan_code});
 }
 if(["assign","expire","cancel","resume"].includes(x.action)&&typeof x.task_id==="string"&&uuid.test(x.task_id)){
  if(x.action==="assign"&&(!Number.isInteger(x.minutes)||x.minutes<1||x.minutes>60))return reply({error:"Select 1–60 simulated minutes"},400);
  return send("staging_verification_action",{p_task:x.task_id,p_user:null,p_action:x.action,p_deadline:x.action==="assign"?new Date(Date.now()+x.minutes*60000).toISOString():null});
 }

  if(!["activate_case","approve_task","simulate_receipt","simulate_absence","acknowledge_observation","reply_ticket","close_ticket"].includes(x.action)||typeof x.target_id!=="string"||!uuid.test(x.target_id)||typeof x.request_id!=="string"||!uuid.test(x.request_id)||typeof x.expected_state!=="string"||x.expected_state.length>40)return reply({error:"Invalid action"},400);
  if(x.action==="reply_ticket"&&(typeof x.message!=="string"||x.message.trim().length<5||x.message.length>2000))return reply({error:"Invalid fictional reply"},400);
  const r=await db.rpc("staging_named_control_action",{p_operator:user.id,p_request:x.request_id,p_action:x.action,p_target:x.target_id,p_expected:x.expected_state,p_message:x.action==="reply_ticket"?x.message:""});
  return r.error?reply({error:"Action blocked; refresh before retry"},409):reply(r.data);
 }catch{return reply({error:"Operator service unavailable"},503)}
});
