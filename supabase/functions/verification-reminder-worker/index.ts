// DRAFT ONLY. Deploy with verify_jwt=false ONLY after the scoped machine
// credential and explicit enable flag are provisioned. No public client use.
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {verificationSchedulePlan} from "../_shared/verification-scheduler-plan.js";
import {verificationJobContext} from "../_shared/verification-scheduled-job-context.ts";
import {eligibleVerificationEmailKind,VERIFICATION_EMAIL_SUBJECT,VERIFICATION_EMAIL_TEXT} from "../_shared/verification-email-policy.js";
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const email=(s:unknown)=>typeof s==="string"&&s.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
async function matches(a:string,b:string){
 if(a.length<64||a.length>256||b.length<64||b.length>256)return false;
 const digest=async(s:string)=>new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));
 const [x,y]=await Promise.all([digest(a),digest(b)]);
 let mismatch=0;for(let i=0;i<x.length;i++)mismatch|=x[i]^y[i];return mismatch===0;
}
Deno.serve(async req=>{
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 if(Deno.env.get("VERIFICATION_REMINDER_WORKER_ENABLED")!=="true")return reply({enabled:false},503);
 const secret=Deno.env.get("VERIFICATION_REMINDER_WORKER_SECRET")||"";
 if(!await matches(req.headers.get("x-verification-worker-secret")||"",secret))return reply({error:"Unauthorized"},401);
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const mailKey=Deno.env.get("RESEND_API_KEY")||"",from=Deno.env.get("PRIVACYDUCKS_ALERT_FROM")||"";
 if(!url||!key||!mailKey||!email(from))return reply({configured:false,sent:0},503);
 const db=createClient(url,key,{auth:{persistSession:false}});
 const lease=crypto.randomUUID(),now=Date.now(),iso=new Date(now).toISOString();
 const lock=await db.from("verification_scheduler_lease").update({token:lease,locked_until:new Date(now+5*60000).toISOString()})
  .eq("id",1).lt("locked_until",iso).select("id").maybeSingle();
 if(lock.error)return reply({error:"Lease unavailable"},503);
 if(!lock.data)return reply({busy:true,sent:0});
 let sent=0,skipped=0,needsReview=0,expired=0;
 try{
  // An old in-flight attempt is ambiguous, not proof of failure or delivery.
  const stale=await db.from("customer_verification_email_deliveries")
   .select("id").eq("status","sending").lte("attempted_at",new Date(now-15*60000).toISOString()).limit(60);
  if(stale.error)throw Error("delivery lookup");
  for(const d of stale.data||[]){
   const r=await db.from("customer_verification_email_deliveries").update({status:"needs_review",failure_kind:"delivery_unconfirmed"})
     .eq("id",d.id).eq("status","sending");
   if(!r.error)needsReview++;
  }
  const items=await db.from("customer_verification_actions").select("id,job_id,user_id,site_slug,state,version,requested_at,dashboard_followup_at,provider_challenge_started_at,provider_deadline_at")
   .in("state",["awaiting_customer","postponed","ready_for_operator"]).order("requested_at",{ascending:true}).limit(60);
  if(items.error)throw Error("actions unavailable");
  if(!items.data?.length)return reply({sent,skipped,needs_review:needsReview,expired});
  const users=[...new Set(items.data.map(x=>x.user_id))],ids=items.data.map(x=>x.id);
  const [prefs,ledger]=await Promise.all([
   db.from("customer_verification_email_preferences").select("user_id,enabled,consented_at").in("user_id",users),
   db.from("customer_verification_email_deliveries").select("id,action_id,user_id,event_key,status,attempted_at").in("action_id",ids).limit(1000)
  ]);
  if(prefs.error||ledger.error||ledger.data?.length===1000)throw Error("reminder context unavailable");
  const plan=verificationSchedulePlan({actions:items.data,preferences:prefs.data||[],deliveries:ledger.data||[],now});
  expired=plan.expired.length; // Inform operator; never restart or extend a challenge.
  for(const c of plan.candidates){
   if(sent+needsReview>=6||Date.now()>=now+120000)break;
   const item=items.data.find(a=>a.id===c.id);
   if(!item)continue;
   const current=await db.from("customer_verification_actions").select("id,job_id,user_id,site_slug,state,version,requested_at,dashboard_followup_at,provider_challenge_started_at,provider_deadline_at").eq("id",c.id).eq("version",c.version).maybeSingle();
   const pref=await db.from("customer_verification_email_preferences").select("enabled,consented_at").eq("user_id",c.user_id).maybeSingle();
   if(current.error||pref.error||!current.data||current.data.user_id!==c.user_id||
    current.data.provider_challenge_started_at||current.data.provider_deadline_at||
    eligibleVerificationEmailKind(current.data,pref.data)!==c.event_kind){skipped++;continue;}
   const ctx=await verificationJobContext(db,current.data.job_id);
   if(!ctx||ctx.job.user_id!==c.user_id||ctx.job.site_slug!==current.data.site_slug){skipped++;continue;}
   const recent=await db.from("customer_verification_email_deliveries").select("id",{count:"exact",head:true})
    .eq("user_id",c.user_id).gte("attempted_at",new Date(Date.now()-24*60*60000).toISOString());
   if(recent.error||recent.count!==0){skipped++;continue;}
   const account=await db.auth.admin.getUserById(c.user_id);
   const target=account.data?.user?.email;
   if(account.error||!account.data?.user?.email_confirmed_at||!email(target)){skipped++;continue;}
   const claim=await db.from("customer_verification_email_deliveries").insert({
     user_id:c.user_id,action_id:c.id,event_key:c.event_key,event_kind:c.event_kind,status:"sending"
   }).select("id").maybeSingle();
   if(claim.error?.code==="23505"){skipped++;continue;}
   if(claim.error||!claim.data){needsReview++;continue;}
   try{
    // Recheck all state after claiming, never email a live provider challenge.
    const [again,pref2,account2]=await Promise.all([
     db.from("customer_verification_actions").select("id,job_id,user_id,site_slug,state,version,requested_at,dashboard_followup_at,provider_challenge_started_at,provider_deadline_at")
      .eq("id",c.id).eq("version",c.version).maybeSingle(),
     db.from("customer_verification_email_preferences").select("enabled,consented_at").eq("user_id",c.user_id).maybeSingle(),
     db.auth.admin.getUserById(c.user_id)
    ]);
    if(again.error||pref2.error||account2.error||!again.data||
     again.data.user_id!==c.user_id||again.data.provider_challenge_started_at||again.data.provider_deadline_at||
     pref2.data?.consented_at!==pref.data?.consented_at||eligibleVerificationEmailKind(again.data,pref2.data)!==c.event_kind||
     account2.data?.user?.email!==target||!account2.data?.user?.email_confirmed_at)throw Error("eligibility changed");
    const context=await verificationJobContext(db,again.data.job_id);
    if(!context||context.job.user_id!==c.user_id||context.job.site_slug!==again.data.site_slug)throw Error("case changed");
    const resp=await fetch("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(12000),
     headers:{Authorization:"Bearer "+mailKey,"Content-Type":"application/json","Idempotency-Key":"pd-verification-"+c.event_key},
     body:JSON.stringify({from,to:[target],subject:VERIFICATION_EMAIL_SUBJECT,text:VERIFICATION_EMAIL_TEXT})});
    const receipt=resp.ok?await resp.json().catch(()=>null):null;
    if(!resp.ok||!receipt?.id)throw Error("delivery unconfirmed");
    const saved=await db.from("customer_verification_email_deliveries").update({status:"sent",sent_at:new Date().toISOString(),failure_kind:null})
     .eq("id",claim.data.id).eq("status","sending");
    if(saved.error){needsReview++;continue;}sent++;
   }catch{
    await db.from("customer_verification_email_deliveries").update({status:"needs_review",failure_kind:"delivery_unconfirmed"}).eq("id",claim.data.id).eq("status","sending");
    needsReview++;
   }
  }
  return reply({sent,skipped,needs_review:needsReview,expired,provider_challenges_started:0});
 }catch{return reply({error:"Reminder run incomplete",sent,skipped,needs_review:needsReview,expired},503)}
 finally{
  await db.from("verification_scheduler_lease").update({token:null,locked_until:new Date(0).toISOString()}).eq("id",1).eq("token",lease);
 }
});
