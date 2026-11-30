import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {EXPECTED_MAILBOX,decryptRefreshToken} from "../_shared/gmail-oauth.js";
import {
 candidateFromMetadata,verifiedJobAssociation,
 MESSAGE_ID_PATTERN,REVIEW_STATES,JOB_REVIEW_STATES
} from "../_shared/provider-verification-mail.js";
import {verificationDeadline,suggestedCaseFromMetadata} from "../_shared/provider-verification-triage.js";

// Admin-only metadata review. Does not read message bodies, extract or open URLs,
// submit opt-outs, alter customer case states, or send/forward any mail.
const cors={
 "Access-Control-Allow-Origin":"https://privacyducks.com",
 "Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info",
 "Access-Control-Allow-Methods":"POST,OPTIONS"
};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{
 status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}
});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const safeId=(v:unknown)=>typeof v==="string"&&uuid.test(v);
const safeMailId=(v:unknown)=>typeof v==="string"&&MESSAGE_ID_PATTERN.test(v);

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 if(Number(req.headers.get("content-length")||0)>2500)
  return reply({error:"Invalid request"},413);
 const token=req.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 const base=Deno.env.get("SUPABASE_URL");
 const anon=Deno.env.get("SUPABASE_ANON_KEY");
 const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!token||!base||!anon||!service)return reply({error:"Sign in required"},401);
 const auth=createClient(base,anon,{auth:{persistSession:false}});
 const {data:{user},error:authError}=await auth.auth.getUser(token);
 if(authError||!user||user.is_anonymous)return reply({error:"Sign in required"},401);
 const db=createClient(base,service,{auth:{persistSession:false}});
 const {data:admin,error:adminError}=await db.from("case_administrators")
  .select("user_id").eq("user_id",user.id).maybeSingle();
 if(adminError||!admin)return reply({error:"Administrator access required"},403);
 let body:any;
 try{
  body=await req.json();
  if(!body||typeof body!=="object"||Array.isArray(body))throw Error("bad");
 }catch{return reply({error:"Invalid request"},400);}
 const linkedTable="subscription_provider_verification_mail";

 async function getGmailToken(){
  const {data:connection,error}=await db.from("gmail_connections")
   .select("account_email,authorized_scope,refresh_token_ciphertext,refresh_token_iv")
   .eq("account_email",EXPECTED_MAILBOX).maybeSingle();
  if(error||!connection||connection.account_email!==EXPECTED_MAILBOX||
    connection.authorized_scope!=="https://www.googleapis.com/auth/gmail.readonly")
   throw Error("mailbox_not_connected_or_not_readonly");
  const clientId=Deno.env.get("GOOGLE_GMAIL_CLIENT_ID")||"";
  const clientSecret=Deno.env.get("GOOGLE_GMAIL_CLIENT_SECRET")||"";
  if(!clientId.endsWith(".apps.googleusercontent.com")||clientSecret.length<16)
   throw Error("gmail_oauth_configuration_missing");
  const refresh=await decryptRefreshToken(
   connection.refresh_token_ciphertext,connection.refresh_token_iv,clientSecret);
  const res=await fetch("https://oauth2.googleapis.com/token",{
   method:"POST",redirect:"error",headers:{"Content-Type":"application/x-www-form-urlencoded"},
   body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,
    refresh_token:refresh,grant_type:"refresh_token"}).toString(),
   signal:AbortSignal.timeout(12000)
  });
  if(!res.ok)throw Error("gmail_token_refresh_unavailable");
  const payload=await res.json();
  if(typeof payload.access_token!=="string"||!payload.access_token)
   throw Error("gmail_access_unavailable");
  return payload.access_token as string;
 }
 async function getGoogleJson(url:URL,access:string){
  if(url.protocol!=="https:"||url.hostname!=="gmail.googleapis.com"||
    !url.pathname.startsWith("/gmail/v1/users/me/messages"))
   throw Error("gmail_endpoint_not_approved");
  const res=await fetch(url.href,{
   method:"GET",redirect:"error",
   headers:{Authorization:"Bearer "+access},
   signal:AbortSignal.timeout(12000)
  });
  if(!res.ok)throw Error("gmail_metadata_unavailable");
  return res.json();
 }
 async function messageMetadata(id:string,access:string){
  const u=new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages/"+
   encodeURIComponent(id));
  u.searchParams.set("format","metadata");
  for(const name of ["From","To","Cc","Delivered-To","X-Original-To",
                     "Authentication-Results","Subject"])
   u.searchParams.append("metadataHeaders",name);
  return getGoogleJson(u,access);
 }
 async function jobContext(jobId:string){
  const {data:job,error:jobErr}=await db.from("subscription_browser_jobs")
   .select("id,task_id,case_id,user_id,finding_id,site_slug,status")
   .eq("id",jobId).maybeSingle();
  if(jobErr||!job||job.site_slug!=="spydialer")return null;
  const [task,caseRes,finding,site,profile]=await Promise.all([
   db.from("subscription_site_tasks")
    .select("id,case_id,user_id,site_slug,status").eq("id",job.task_id).maybeSingle(),
   db.from("subscription_cases")
    .select("id,user_id,membership_id,authorization_id,status,case_number")
    .eq("id",job.case_id).eq("user_id",job.user_id).maybeSingle(),
   db.from("privacy_findings")
    .select("id,user_id,listing_url,match_status")
    .eq("id",job.finding_id).eq("user_id",job.user_id).maybeSingle(),
   db.from("supported_sites")
    .select("slug,domain").eq("slug",job.site_slug).maybeSingle(),
   db.from("customer_profiles")
    .select("user_id,consent_to_search").eq("user_id",job.user_id).maybeSingle()
  ]);
  if([task,caseRes,finding,site,profile].some(x=>x.error||!x.data))
   return null;
  const [membership,authorization]=await Promise.all([
   db.from("customer_memberships")
    .select("id,user_id,status,plan_code,stripe_subscription_id,current_period_end")
    .eq("id",caseRes.data.membership_id).maybeSingle(),
   db.from("subscription_authorizations")
    .select("id,user_id,membership_id,plan_code,signed_name,signed_at,revoked_at")
    .eq("id",caseRes.data.authorization_id).maybeSingle()
  ]);
  if(membership.error||authorization.error||!membership.data||!authorization.data)
   return null;
  return {job,task:task.data,caseRecord:caseRes.data,
   finding:finding.data,site:site.data,profile:profile.data,
   membership:membership.data,authorization:authorization.data};
 }
 try{
  if(body.action==="status"){
   const {data:connection,error}=await db.from("gmail_connections")
    .select("account_email,authorized_scope,watch_expires_at,last_sync_at,last_error_code")
    .eq("account_email",EXPECTED_MAILBOX).maybeSingle();
   if(error)throw Error("mailbox_status_unavailable");
   return reply({connected:!!connection,
    mailbox:connection?.account_email||EXPECTED_MAILBOX,
    readonly:connection?.authorized_scope==="https://www.googleapis.com/auth/gmail.readonly",
    monitoring_until:connection?.watch_expires_at||null,
    last_sync_at:connection?.last_sync_at||null,
    last_error_code:connection?.last_error_code||null,
    provider_submission_enabled:false,verification_link_opening_enabled:false,
    automatic_case_matching_enabled:false,case_suggestions_enabled:true,
    expiration_tracking_enabled:true,link_window_hours:24});
  }
  if(body.action==="list"){
   const [links,jobs]=await Promise.all([
    db.from(linkedTable).select("id,gmail_message_id,job_id,site_slug,state,version,received_at,updated_at")
     .order("updated_at",{ascending:false}).limit(50),
    db.from("subscription_browser_jobs")
     .select("id,case_id,site_slug,status,created_at")
     .eq("site_slug","spydialer").order("created_at",{ascending:false}).limit(80)
   ]);
   if(links.error||jobs.error)throw Error("linked_reviews_unavailable");
   const caseIds=[...new Set((jobs.data||[]).map((x:any)=>x.case_id))];
   const cases=caseIds.length?await db.from("subscription_cases")
    .select("id,case_number").in("id",caseIds):{data:[],error:null};
   if(cases.error)throw Error("case_lookup_failed");
   const caseNums=new Map((cases.data||[]).map((x:any)=>[x.id,x.case_number]));
   const jobMap=new Map((jobs.data||[]).map((x:any)=>[x.id,x]));
   return reply({
    reviews:(links.data||[]).map((r:any)=>({
      id:r.id,job_id:r.job_id,case_number:caseNums.get(jobMap.get(r.job_id)?.case_id)||null,
      site_slug:r.site_slug,state:r.state,version:r.version,
      received_at:r.received_at,updated_at:r.updated_at,
      ...verificationDeadline(r.received_at,r.state)
    })),
    jobs:(jobs.data||[]).filter((j:any)=>JOB_REVIEW_STATES.includes(j.status))
      .map((j:any)=>({id:j.id,site_slug:j.site_slug,
       case_number:caseNums.get(j.case_id)||null,status:j.status})),
    provider_submission_enabled:false,
    verification_link_opening_enabled:false
   });
  }
  if(body.action==="candidates"){
   const access=await getGmailToken();
   const listUrl=new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
   listUrl.searchParams.set("q","in:inbox newer_than:30d from:(spydialer.com) -in:spam -in:trash");
   listUrl.searchParams.set("maxResults","15");
   const listed=await getGoogleJson(listUrl,access);
   const ids=(listed.messages||[]).slice(0,15)
     .map((x:any)=>x.id).filter(safeMailId);
   const [metadata,linked,queue]=await Promise.all([
    Promise.all(ids.map(async(id:string)=>{
     try{return await messageMetadata(id,access);}
     catch{return null;}
    })),
    ids.length?db.from(linkedTable).select("gmail_message_id").in("gmail_message_id",ids):
      Promise.resolve({data:[],error:null}),
    db.from("subscription_browser_jobs").select("id,case_id,site_slug,status")
     .eq("site_slug","spydialer").in("status",JOB_REVIEW_STATES).limit(80)
   ]);
   if(linked.error||queue.error)throw Error("mail_triage_unavailable");
   const seen=new Set((linked.data||[]).map((x:any)=>x.gmail_message_id));
   const caseIds=[...new Set((queue.data||[]).map((j:any)=>j.case_id))];
   const cases=caseIds.length?await db.from("subscription_cases")
    .select("id,case_number").in("id",caseIds):{data:[],error:null};
   if(cases.error)throw Error("case_suggestions_unavailable");
   const caseMap=new Map((cases.data||[]).map((c:any)=>[c.id,c.case_number]));
   const jobChoices=(queue.data||[]).map((j:any)=>({
    id:j.id,site_slug:j.site_slug,status:j.status,
    case_number:caseMap.get(j.case_id)||null
   }));
   const proposed:any[]=[];
   for(const message of metadata){
    const candidate=candidateFromMetadata(message);
    if(!candidate||seen.has(candidate.gmail_message_id))continue;
    const clock=verificationDeadline(candidate.received_at);
    const possible=suggestedCaseFromMetadata(message,jobChoices);
    let suggestion:null|{job_id:string;case_number:string;
      evidence:string;requires_manual_confirmation:boolean}=null;
    if(possible&&clock.deadline_state!=="expired"){
     // Confirm every suggested job is still paid and signed before exposing it.
     const context=await jobContext(possible.job_id);
     if(verifiedJobAssociation(context||{}).ok)
      suggestion={job_id:possible.job_id,case_number:possible.case_number,
       evidence:possible.evidence,
       requires_manual_confirmation:true};
    }
    proposed.push({...candidate,...clock,suggestion});
   }
   const rank=(state:string)=>state==="expiring_soon"?0:state==="pending"?1:2;
   proposed.sort((a:any,b:any)=>rank(a.deadline_state)-rank(b.deadline_state)||
     String(a.expires_at).localeCompare(String(b.expires_at)));
   return reply({candidates:proposed,metadata_only:true,
    contains_message_bodies:false,no_submission:true,
    case_suggestions_unverified:true,automatic_case_linking:false,
    link_opening_disabled:true});
  }
  if(body.action==="link"){
   if(!safeMailId(body.gmail_message_id)||!safeId(body.job_id)||
      body.confirmed_customer_match!==true)
    return reply({error:"Select an actual message and reviewable case"},400);
   const work=await jobContext(body.job_id);
   const eligible=verifiedJobAssociation(work||{});
   if(!eligible.ok)return reply({error:eligible.reason},403);
   const access=await getGmailToken();
   const candidate=candidateFromMetadata(
    await messageMetadata(body.gmail_message_id,access));
   if(!candidate||candidate.site_slug!==work!.job.site_slug)
    return reply({error:"Message is not an eligible authenticated provider candidate"},403);
   const deadline=verificationDeadline(candidate.received_at);
   if(deadline.deadline_state==="expired"||deadline.deadline_state==="unknown")
    return reply({error:"Verification link window has expired. Request a new provider link."},409);
   const {data:existing,error:existErr}=await db.from(linkedTable)
    .select("id,job_id,state").eq("gmail_message_id",candidate.gmail_message_id).maybeSingle();
   if(existErr)throw Error("mail_review_unavailable");
   if(existing)return reply({error:"Email has already been linked for review"},409);
   const stamp=new Date().toISOString();
   const {data:created,error:writeErr}=await db.from(linkedTable)
    .insert({gmail_message_id:candidate.gmail_message_id,
     job_id:work!.job.id,site_slug:candidate.site_slug,
     received_at:candidate.received_at,created_by:user.id,
     updated_by:user.id,updated_at:stamp})
    .select("id,state,version").maybeSingle();
   if(writeErr?.code==="23505")
    return reply({error:"Email already linked to a case"},409);
   if(writeErr||!created)throw Error("mail_review_write_failed");
   return reply({review:created,submitted:false,removed:false,
    email_link_opened:false},201);
  }
  if(body.action==="review"){
   if(!safeId(body.review_id)||!REVIEW_STATES.includes(body.state)||
      !Number.isInteger(body.expected_version)||body.expected_version<1||
      body.expected_version>=1000000)
    return reply({error:"Invalid review update"},400);
   const {data:prior,error:lookupErr}=await db.from(linkedTable)
    .select("id,job_id,version,state").eq("id",body.review_id).maybeSingle();
   if(lookupErr||!prior)return reply({error:"Review not found"},404);
   if(prior.version!==body.expected_version)
    return reply({error:"Review has changed. Refresh and retry"},409);
   // Old or revoked cases may be blocked/expired but never advanced.
   if(!["expired","blocked"].includes(body.state)){
    const context=await jobContext(prior.job_id);
    if(!verifiedJobAssociation(context||{}).ok)
     return reply({error:"Customer case is no longer eligible for review"},403);
   }
   const {data:updated,error:saveErr}=await db.from(linkedTable)
    .update({state:body.state,version:prior.version+1,
     updated_by:user.id,updated_at:new Date().toISOString()})
    .eq("id",prior.id).eq("version",prior.version)
    .select("id,state,version").maybeSingle();
   if(saveErr)throw Error("review_write_failed");
   if(!updated)return reply({error:"Review changed. Refresh and retry"},409);
   return reply({review:updated,submitted:false,removed:false,
    email_link_opened:false});
  }
  return reply({error:"Unknown action"},400);
 }catch{
  // Neither Gmail tokens, subject lines, customer names nor email bodies are logged.
  return reply({error:"Verification mailbox unavailable"},503);
 }
});
