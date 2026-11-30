import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {safeProviderSourceUrl,reviewedRuleAllowsCustomerMethod,customerReadinessTransitionAllowed} from "../_shared/customer-verification-policy.js";
import {challengeTiming,verifiedChallengeWindow,nextDashboardFollowup} from "../_shared/verification-reminder-policy.js";

// PrivacyDucks Phase 3A. Admin-reviewed rules and customer availability only.
// This function NEVER starts a provider challenge, requests or forwards an OTP,
// opens a CAPTCHA, sends mail/SMS, creates browser jobs or submits removals.
const cors={
 "Access-Control-Allow-Origin":"https://privacyducks.com",
 "Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info",
 "Access-Control-Allow-Methods":"POST,OPTIONS"
};
const respond=(value:unknown,status=200)=>new Response(JSON.stringify(value),{
 status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}
});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId=(value:unknown)=>typeof value==="string"&&uuid.test(value);
const methods=["agent_email","customer_email","sms","captcha","identity","phone_call","other"];
const customerMethods=["customer_email","sms","captcha","identity","phone_call","other"];
const jobStates=["review_pending","needs_operator","prepared_not_submitted"];
const taskStates=["research_needed","manual_action","ready_to_send","customer_action"];
const readyStates=["awaiting_customer","ready_for_operator","postponed","expired","closed"];
const emailAddress=(value:unknown)=>typeof value==="string"&&value.length<=254&&
 /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const policies={
 agent_policy:["unknown","permitted","conditional","not_permitted"],
 retry_policy:["unknown","permitted","human_review","prohibited"],
 session_handoff:["unknown","permitted","prohibited"]
};
const exact=(value:unknown,options:string[])=>typeof value==="string"&&options.includes(value);
const cleanMethods=(input:unknown)=>{
 if(!Array.isArray(input)||input.length>7||input.some(x=>!exact(x,methods)))
  return null;
 const distinct=[...new Set(input)];
 return distinct.length===input.length?distinct:null;
};

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return respond({error:"Method not allowed"},405);
 if(Number(req.headers.get("content-length")||0)>3500)
  return respond({error:"Invalid request"},413);
 const token=req.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 const base=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),
       service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!token||!base||!anon||!service)return respond({error:"Sign in required"},401);
 const auth=createClient(base,anon,{auth:{persistSession:false}});
 const {data:{user},error:authError}=await auth.auth.getUser(token);
 if(authError||!user||user.is_anonymous)return respond({error:"Sign in required"},401);
 const db=createClient(base,service,{auth:{persistSession:false}});
 let body:any;
 try{
  body=await req.json();
  if(!body||typeof body!=="object"||Array.isArray(body))throw Error("invalid");
 }catch{return respond({error:"Invalid request"},400);}
 const action=body.action;
 const adminActions=new Set(["admin_rules","admin_rule_save","admin_assign","admin_actions","admin_close","admin_record_challenge","admin_send_due_verification_emails"]);
 const adminOnly=adminActions.has(action);
 if(adminOnly){
  const {data:role,error}=await db.from("case_administrators")
   .select("user_id").eq("user_id",user.id).maybeSingle();
  if(error||!role)return respond({error:"Administrator access required"},403);
 }

 async function jobContext(jobId:string){
  if(!validId(jobId))return null;
  const {data:job,error:e}=await db.from("subscription_browser_jobs")
   .select("id,task_id,case_id,user_id,finding_id,site_slug,status")
   .eq("id",jobId).maybeSingle();
  if(e||!job||!jobStates.includes(job.status))return null;
  const [task,caseR,finding,site,profile]=await Promise.all([
   db.from("subscription_site_tasks").select("id,case_id,user_id,site_slug,status")
    .eq("id",job.task_id).maybeSingle(),
   db.from("subscription_cases").select("id,user_id,membership_id,authorization_id,status,case_number")
    .eq("id",job.case_id).eq("user_id",job.user_id).maybeSingle(),
   db.from("privacy_findings").select("id,user_id,listing_url,match_status")
    .eq("id",job.finding_id).eq("user_id",job.user_id).maybeSingle(),
   db.from("supported_sites").select("slug,domain,name,optout_url")
    .eq("slug",job.site_slug).maybeSingle(),
   db.from("customer_profiles").select("user_id,consent_to_search")
    .eq("user_id",job.user_id).maybeSingle()
  ]);
  if([task,caseR,finding,site,profile].some(x=>x.error||!x.data))return null;
  const [member,authorization]=await Promise.all([
   db.from("customer_memberships").select("id,user_id,plan_code,status,stripe_subscription_id,current_period_end")
    .eq("id",caseR.data.membership_id).maybeSingle(),
   db.from("subscription_authorizations").select("id,user_id,membership_id,plan_code,signed_name,signed_at,revoked_at")
    .eq("id",caseR.data.authorization_id).maybeSingle()
  ]);
  if(member.error||authorization.error||!member.data||!authorization.data)return null;
  const m=member.data,a=authorization.data,c=caseR.data,t=task.data,f=finding.data,s=site.data,p=profile.data;
  let listingOK=false;
  try{listingOK=safeProviderSourceUrl(f.listing_url,s.domain);}catch{}
  const eligible=job.task_id===t.id&&job.case_id===t.case_id&&job.user_id===t.user_id&&
   job.finding_id===f.id&&job.site_slug===t.site_slug&&job.site_slug===s.slug&&
   t.case_id===c.id&&t.user_id===c.user_id&&
   m.id===c.membership_id&&a.id===c.authorization_id&&
   m.user_id===t.user_id&&a.user_id===t.user_id&&
   a.membership_id===m.id&&a.plan_code===m.plan_code&&p.user_id===t.user_id&&
   f.user_id===t.user_id&&taskStates.includes(t.status)&&
   f.match_status==="confirmed"&&listingOK&&
   c.status==="active"&&m.status==="active"&&
   ["basic_monthly","plus_monthly"].includes(m.plan_code)&&
   !!m.stripe_subscription_id&&
   Number.isFinite(Date.parse(m.current_period_end||""))&&
   Date.parse(m.current_period_end)>Date.now()&&!!a.signed_at&&
   !!String(a.signed_name||"").trim()&&!a.revoked_at&&
   p.consent_to_search===true;
  if(!eligible)return null;
  return {job,case_number:c.case_number,site:s};
 }
 async function actionContext(id:string){
  if(!validId(id))return null;
  const {data:record,error}=await db.from("customer_verification_actions")
   .select("id,job_id,user_id,site_slug,verification_method,state,version,requested_at,ready_at,provider_challenge_started_at,provider_deadline_at,dashboard_followup_at")
   .eq("id",id).maybeSingle();
  if(error||!record)return null;
  if(record.user_id!==user.id&&!adminOnly)return null;
  const job=await jobContext(record.job_id);
  if(!job||job.job.user_id!==record.user_id||job.job.site_slug!==record.site_slug)return null;
  return {record,job};
 }
 async function updateState(record:any,state:string){
  const at=new Date().toISOString();
  const updates:any={
   state,version:record.version+1,last_actor_id:user.id,updated_at:at
  };
  if(state==="ready_for_operator"){
   updates.ready_at=at;updates.dashboard_followup_at=null;
  }
  if(state==="postponed"){
   updates.ready_at=null;updates.dashboard_followup_at=nextDashboardFollowup(Date.now(),record.provider_deadline_at);
  }
  if(state==="closed"||state==="expired"){
   updates.ready_at=null;updates.dashboard_followup_at=null;
  }
  const {data,error}=await db.from("customer_verification_actions")
   .update(updates).eq("id",record.id).eq("version",record.version)
   .select("id,state,version,updated_at").maybeSingle();
  if(error)throw Error("verification_update_unavailable");
  if(!data)return respond({error:"This request changed. Refresh and try again."},409);
  return respond({action:data,provider_contacted:false,code_requested:false,
   reminder_scheduled:false,notification_sent:false,submission_recorded:false,
   dashboard_followup_recorded:state==="postponed"});
 }
 try{
  if(action==="customer_email_preferences"){
   const {data:pref,error}=await db.from("customer_verification_email_preferences")
    .select("enabled,consented_at,updated_at").eq("user_id",user.id).maybeSingle();
   if(error)throw Error("email_preferences_unavailable");
   return respond({email_reminders_opted_in:pref?.enabled===true,
    verified_account_email:!!user.email_confirmed_at,
    consented_at:pref?.enabled?pref.consented_at:null,
    automatic_reminders_enabled:false,
    email_is_sent_only_after_admin_review:true,
    no_email_codes:true});
  }
  if(action==="customer_email_update"){
   if(typeof body.enable!=="boolean"||
      (body.enable===true&&body.confirmed_email_notifications!==true))
    return respond({error:"Confirm optional verification emails before enabling"},400);
   if(body.enable&&!user.email_confirmed_at)
    return respond({error:"Please confirm your account email before opting in"},409);
   const stamp=new Date().toISOString();
   const {data:prior,error:readError}=await db.from("customer_verification_email_preferences")
    .select("enabled,consented_at").eq("user_id",user.id).maybeSingle();
   if(readError)throw Error("email_preferences_unavailable");
   const {data:saved,error}=await db.from("customer_verification_email_preferences")
    .upsert({user_id:user.id,enabled:body.enable,
      consented_at:body.enable?(prior?.enabled?prior.consented_at:stamp):prior?.consented_at||null,
      disabled_at:body.enable?null:stamp,updated_at:stamp},
      {onConflict:"user_id"})
    .select("enabled,updated_at").maybeSingle();
   if(error||!saved)throw Error("email_preferences_update_failed");
   return respond({email_reminders_opted_in:saved.enabled,automatic_reminders_enabled:false,
    email_sent:false,preference_saved:true});
  }
  if(action==="admin_send_due_verification_emails"){
   if(body.confirm_send_due!==true)return respond({error:"Confirm the administrator reminder run"},400);
   const mailKey=Deno.env.get("RESEND_API_KEY")||"";
   const from=Deno.env.get("PRIVACYDUCKS_ALERT_FROM")||"";
   if(!mailKey||!emailAddress(from))return respond({
    configured:false,sent:0,skipped:0,needs_review:0,
    reason:"Verified outbound mail sender is not configured. No emails sent."
   });
   const {data:items,error}=await db.from("customer_verification_actions")
    .select("id,job_id,user_id,site_slug,state,version,requested_at,dashboard_followup_at,provider_challenge_started_at,provider_deadline_at")
    .in("state",["awaiting_customer","postponed"])
    .order("requested_at",{ascending:true}).limit(30);
   if(error)throw Error("verification_reminder_candidates_unavailable");
   let sent=0,skipped=0,needsReview=0,scanned=0;
   const now=Date.now();
   for(const item of items||[]){
    if(scanned>=30||sent+needsReview>=6)break;
    scanned++;
    const timing=challengeTiming(item,now);
    if(timing.provider_status!=="not_started"){skipped++;continue;}
    const kind=item.state==="awaiting_customer"?"assignment":"followup";
    const trigger=kind==="assignment"?Date.parse(item.requested_at||""):
      Date.parse(item.dashboard_followup_at||"");
    if(!Number.isFinite(trigger)||trigger>now){skipped++;continue;}
    const {data:pref,error:prefError}=await db.from("customer_verification_email_preferences")
     .select("enabled,consented_at").eq("user_id",item.user_id).maybeSingle();
    if(prefError||!pref?.enabled){skipped++;continue;}
    const consent=Date.parse(pref.consented_at||"");
    // No retroactive notifications for an action created before the customer opted in.
    if(!Number.isFinite(consent)||consent>trigger){skipped++;continue;}
    const ctx=await jobContext(item.job_id);
    if(!ctx||ctx.job.user_id!==item.user_id||
       ctx.job.site_slug!==item.site_slug){skipped++;continue;}
    const {data:account,error:accountError}=await db.auth.admin.getUserById(item.user_id);
    const target=account?.user?.email;
    if(accountError||!account?.user?.email_confirmed_at||!emailAddress(target)){
     skipped++;continue;
    }
    const key="v1:"+item.id+":"+kind+":"+item.version;
    // First successful claim wins. Failed/uncertain deliveries require review, not a blind retry.
    const {data:claim,error:claimError}=await db.from("customer_verification_email_deliveries")
     .insert({user_id:item.user_id,action_id:item.id,
      event_key:key,event_kind:kind,status:"sending"})
     .select("id").maybeSingle();
    if(claimError?.code==="23505"){skipped++;continue;}
    if(claimError||!claim){needsReview++;continue;}
    try{
     // Double check immediately before dispatch: customer can turn email off at any time.
     const {data:stillOpted}=await db.from("customer_verification_email_preferences")
      .select("enabled,consented_at").eq("user_id",item.user_id).maybeSingle();
     if(stillOpted?.enabled!==true||
        stillOpted.consented_at!==pref.consented_at){
      await db.from("customer_verification_email_deliveries")
       .update({status:"needs_review",failure_kind:"consent_changed"}).eq("id",claim.id);
      skipped++;continue;
     }
     const message="A PrivacyDucks verification task needs your attention. "+
      "Please sign in to review it at https://privacyducks.com/managed.html. "+
      "We will never ask you to reply with passwords, text-message codes, "+
      "or identity documents. Manage notification preferences in your account. "+
      "If the provider requires identity verification, use only its official website. "+
      "Support: support@privacyducks.com";
     const resp=await fetch("https://api.resend.com/emails",{
      method:"POST",signal:AbortSignal.timeout(12000),
      headers:{"Authorization":"Bearer "+mailKey,
       "Content-Type":"application/json","Idempotency-Key":"pd-verification-"+key},
      body:JSON.stringify({
       from,to:[target],
       subject:"PrivacyDucks: Verification task needs your attention",
       text:message
      })
     });
     const receipt=resp.ok?await resp.json().catch(()=>null):null;
     if(!resp.ok||!receipt?.id)throw Error("delivery_unconfirmed");
     const {error:updateError}=await db.from("customer_verification_email_deliveries")
      .update({status:"sent",sent_at:new Date().toISOString(),failure_kind:null})
      .eq("id",claim.id).eq("status","sending");
     if(updateError){needsReview++;continue;}
     sent++;
    }catch{
     await db.from("customer_verification_email_deliveries")
      .update({status:"needs_review",failure_kind:"delivery_unconfirmed"})
      .eq("id",claim.id).eq("status","sending");
     needsReview++;
    }
   }
   return respond({configured:true,scanned,sent,skipped,
    needs_review:needsReview,manual_dispatch:true,
    automatic_reminders_enabled:false,
    sensitive_verification_content_emailed:false});
  }
  if(action==="admin_rules"){
   const {data:rules,error}=await db.from("provider_verification_rules")
    .select("site_slug,rule_status,methods,agent_policy,retry_policy,session_handoff,deadline_minutes,official_url,reference_url,reviewed_at,version")
    .order("site_slug").limit(40);
   if(error)throw Error("rule_list_unavailable");
   const {data:sites,error:se}=await db.from("supported_sites")
    .select("slug,name,domain").in("slug",(rules||[]).map((x:any)=>x.site_slug));
   if(se)throw Error("site_names_unavailable");
   const bySite=new Map((sites||[]).map((x:any)=>[x.slug,x]));
   return respond({rules:(rules||[]).map((r:any)=>({
    ...r,provider:bySite.get(r.site_slug)?.name||r.site_slug
   })),automated_submissions_enabled:false,customer_notifications_enabled:false});
  }
  if(action==="admin_rule_save"){
   if(typeof body.site_slug!=="string"||body.site_slug.length>75||
      !exact(body.rule_status,["needs_review","reviewed","blocked"])||
      !Number.isInteger(body.expected_version)||body.expected_version<1||
      !cleanMethods(body.methods)||
      !Object.keys(policies).every(k=>exact(body[k],policies[k as keyof typeof policies]))||
      !(body.deadline_minutes===null||
        (Number.isInteger(body.deadline_minutes)&&body.deadline_minutes>=1&&body.deadline_minutes<=43200)))
    return respond({error:"Invalid provider rule"},400);
   const {data:prior,error}=await db.from("provider_verification_rules")
    .select("site_slug,official_url,version").eq("site_slug",body.site_slug).maybeSingle();
   const {data:site,error:se}=await db.from("supported_sites")
    .select("slug,domain").eq("slug",body.site_slug).maybeSingle();
   if(error||se||!prior||!site)return respond({error:"Provider not in approved research list"},404);
   if(prior.version!==body.expected_version)
    return respond({error:"Rule has changed. Refresh and retry."},409);
   const reviewed=body.rule_status==="reviewed";
   if(reviewed&&(body.reviewed_official_source!==true||cleanMethods(body.methods)?.length===0||
      !safeProviderSourceUrl(body.reference_url,site.domain)))
    return respond({error:"Review the official provider source and select at least one method"},400);
   const values={
    rule_status:body.rule_status,methods:cleanMethods(body.methods),
    agent_policy:body.agent_policy,retry_policy:body.retry_policy,
    session_handoff:body.session_handoff,deadline_minutes:body.deadline_minutes,
    reference_url:reviewed?body.reference_url:null,
    verified_by:reviewed?user.id:null,
    reviewed_at:reviewed?new Date().toISOString():null,
    updated_at:new Date().toISOString(),version:prior.version+1
   };
   const {data:changed,error:saveError}=await db.from("provider_verification_rules")
    .update(values).eq("site_slug",prior.site_slug).eq("version",prior.version)
    .select("site_slug,rule_status,version").maybeSingle();
   if(saveError)throw Error("rule_save_failed");
   if(!changed)return respond({error:"Rule has changed. Refresh and retry."},409);
   return respond({rule:changed,provider_requests_sent:false});
  }
  if(action==="admin_actions"){
   const {data:jobs,error}=await db.from("subscription_browser_jobs")
    .select("id,site_slug,status").in("status",jobStates)
    .order("created_at",{ascending:false}).limit(60);
   if(error)throw Error("jobs_unavailable");
   const eligible:any[]=[];
   for(const j of jobs||[]){
    const context=await jobContext(j.id);
    if(context)eligible.push({job_id:j.id,site_slug:j.site_slug,
      provider:context.site.name,case_number:context.case_number});
   }
   const {data:actions,error:ae}=await db.from("customer_verification_actions")
    .select("id,job_id,user_id,site_slug,verification_method,state,version,updated_at,provider_challenge_started_at,provider_deadline_at,dashboard_followup_at")
    .order("requested_at",{ascending:false}).limit(60);
   if(ae)throw Error("action_list_unavailable");
   return respond({eligible_jobs:eligible,
    actions:(actions||[]).map((a:any)=>({...a,...challengeTiming(a)})),
    live_provider_verification_enabled:false,customer_notifications_enabled:false});
  }
  if(action==="admin_assign"){
   if(!validId(body.job_id)||!exact(body.verification_method,customerMethods)||
      body.confirmed_customer_case!==true)
    return respond({error:"Select an authorized case and required customer verification"},400);
   const context=await jobContext(body.job_id);
   if(!context)return respond({error:"No eligible paid and authorized customer case"},403);
   const {data:rule,error:re}=await db.from("provider_verification_rules")
    .select("rule_status,methods").eq("site_slug",context.job.site_slug).maybeSingle();
   if(re||!reviewedRuleAllowsCustomerMethod(rule,body.verification_method))
    return respond({error:"Current provider verification rules have not been approved"},403);
   const {data:created,error:ce}=await db.from("customer_verification_actions")
    .insert({job_id:context.job.id,user_id:context.job.user_id,
      site_slug:context.job.site_slug,verification_method:body.verification_method,
      requested_by:user.id,last_actor_id:user.id})
    .select("id,state,version").maybeSingle();
   if(ce?.code==="23505")return respond({error:"This job already has a customer verification request"},409);
   if(ce||!created)throw Error("verification_assignment_failed");
   return respond({action:created,notification_sent:false,
    code_requested:false,provider_contacted:false},201);
  }
  if(action==="admin_record_challenge"){
   if(!validId(body.action_id)||!Number.isInteger(body.expected_version)||
      body.confirmed_actual_provider_challenge!==true||
      typeof body.issued_at!=="string"||body.issued_at.length>40)
    return respond({error:"An actual provider-issued challenge must be independently confirmed"},400);
   const context=await actionContext(body.action_id);
   if(!context)return respond({error:"Verified customer action not found"},404);
   const row=context.record;
   if(row.version!==body.expected_version)return respond({error:"Review changed. Refresh and retry"},409);
   if(["closed","expired"].includes(row.state)||row.provider_deadline_at)
    return respond({error:"Challenge already recorded or review closed"},409);
   const {data:rule,error}=await db.from("provider_verification_rules")
    .select("rule_status,methods,deadline_minutes").eq("site_slug",row.site_slug).maybeSingle();
   if(error||!reviewedRuleAllowsCustomerMethod(rule,row.verification_method))
    return respond({error:"Provider verification rule is not reviewed"},403);
   const window=verifiedChallengeWindow(body.issued_at,rule.deadline_minutes);
   if(!window)return respond({error:"Challenge time is invalid, deadline unknown, or already expired"},409);
   const {data:updated,error:writeError}=await db.from("customer_verification_actions")
    .update({...window,version:row.version+1,last_actor_id:user.id,
      updated_at:new Date().toISOString(),dashboard_followup_at:null})
    .eq("id",row.id).eq("version",row.version)
    .is("provider_deadline_at",null)
    .select("id,version,provider_deadline_at").maybeSingle();
   if(writeError)throw Error("challenge_timing_save_failed");
   if(!updated)return respond({error:"Review changed. Refresh and retry"},409);
   return respond({action:updated,deadline_source:"human_confirmed_provider_challenge",
    notification_sent:false,code_requested:false,provider_contacted:false});
  }
  if(action==="admin_close"){
   if(!validId(body.action_id)||!exact(body.state,["closed","expired"])||
      !Number.isInteger(body.expected_version))
    return respond({error:"Invalid review update"},400);
   const context=await actionContext(body.action_id);
   if(!context)return respond({error:"Authorized verification action not found"},404);
   if(context.record.version!==body.expected_version)
    return respond({error:"Action has changed. Refresh and retry."},409);
   if(["closed","expired"].includes(context.record.state))
    return respond({error:"Already closed"},409);
   return updateState(context.record,body.state);
  }
  if(action==="customer_list"){
   const {data:rows,error}=await db.from("customer_verification_actions")
    .select("id,job_id,user_id,site_slug,verification_method,state,version,requested_at,ready_at,provider_challenge_started_at,provider_deadline_at,dashboard_followup_at")
    .eq("user_id",user.id).order("requested_at",{ascending:false}).limit(40);
   if(error)throw Error("customer_actions_unavailable");
   const safe:any[]=[];
   for(const item of rows||[]){
    const context=await jobContext(item.job_id);
    if(!context||context.job.user_id!==user.id||
       context.job.site_slug!==item.site_slug)continue;
    safe.push({id:item.id,provider:context.site.name,
     case_number:context.case_number,verification_method:item.verification_method,
     state:item.state,version:item.version,requested_at:item.requested_at,
     ...challengeTiming(item),ready_at:item.ready_at,
     // Do not deep-link into an unapproved provider session or expose OTPs.
     official_url:null});
   }
   return respond({actions:safe,verification_initiation_enabled:false,
    notifications_enabled:false,customer_otp_collection_enabled:false});
  }
  if(action==="customer_ready"||action==="customer_later"){
   if(!validId(body.action_id)||!Number.isInteger(body.expected_version)||
      body.expected_version<1)return respond({error:"Invalid request"},400);
   const context=await actionContext(body.action_id);
   if(!context||context.record.user_id!==user.id)
    return respond({error:"Verification request not found"},404);
   if(context.record.version!==body.expected_version)
    return respond({error:"This request changed. Refresh and retry."},409);
   const next=action==="customer_ready"?"ready_for_operator":"postponed";
   if(!customerReadinessTransitionAllowed(context.record.state,action))
    return respond({error:"This verification request cannot be changed"},409);
   const currentTiming=challengeTiming(context.record);
   if(currentTiming.provider_status==="expired")
    return respond({error:"Provider challenge is expired. Ask the operator for a new permitted verification attempt."},409);
   if(action==="customer_later"&&
      (currentTiming.provider_status==="urgent"||
       currentTiming.provider_status==="expiring_soon"))
    return respond({error:"Provider verification is time-sensitive. Contact the operator before postponing."},409);
   return updateState(context.record,next);
  }
  return respond({error:"Unknown action"},400);
 }catch{
  // Do not log names, OTPs, identifiers, provider pages or private headers.
  return respond({error:"Verification Center temporarily unavailable"},503);
 }
});
