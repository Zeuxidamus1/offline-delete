import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {eligibilityCheck,preparationCheck,trustedHttpsUrl} from "../_shared/browser-job-rules.js";

// Operator API, not a provider submission or unattended browser worker.
const cors={
 "Access-Control-Allow-Origin":"https://privacyducks.com",
 "Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info",
 "Access-Control-Allow-Methods":"POST,OPTIONS"
};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{
 status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}
});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const safeId=(v:unknown)=>typeof v==="string"&&uuid.test(v);
const unique=(values:string[])=>[...new Set(values)];
type WorkItem={task:any;caseRecord:any;membership:any;authorization:any;profile:any;finding:any;site:any};
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 if(Number(req.headers.get("content-length")||0)>12000)return reply({error:"Invalid request"},413);
 const token=req.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 const url=Deno.env.get("SUPABASE_URL");
 const anon=Deno.env.get("SUPABASE_ANON_KEY");
 const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!token||!url||!anon||!service)return reply({error:"Sign in required"},401);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error:authErr}=await auth.auth.getUser(token);
 if(authErr||!user||user.is_anonymous)return reply({error:"Sign in required"},401);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const {data:admin,error:adminErr}=await db.from("case_administrators")
  .select("user_id").eq("user_id",user.id).maybeSingle();
 if(adminErr||!admin)return reply({error:"Administrator access required"},403);
 let body:any;
 try{body=await req.json();if(!body||typeof body!=="object"||Array.isArray(body))throw Error("bad")}
 catch{return reply({error:"Invalid request"},400)}

 async function loadWork(taskId:string,findingId:string):Promise<WorkItem|null>{
  const {data:task,error:taskError}=await db.from("subscription_site_tasks")
   .select("id,case_id,user_id,site_slug,status").eq("id",taskId).maybeSingle();
  if(taskError||!task)return null;
  const [c,f,siteResult,profileResult]=await Promise.all([
   db.from("subscription_cases")
    .select("id,user_id,membership_id,authorization_id,status,case_number")
    .eq("id",task.case_id).eq("user_id",task.user_id).maybeSingle(),
   db.from("privacy_findings")
    .select("id,user_id,listing_url,match_status").eq("id",findingId).eq("user_id",task.user_id).maybeSingle(),
   db.from("supported_sites")
    .select("slug,name,domain,integration_status,terms_reviewed").eq("slug",task.site_slug).maybeSingle(),
   db.from("customer_profiles")
    .select("user_id,consent_to_search").eq("user_id",task.user_id).maybeSingle()
  ]);
  if(c.error||f.error||siteResult.error||profileResult.error||
     !c.data||!f.data||!siteResult.data||!profileResult.data)return null;
  const [m,a]=await Promise.all([
   db.from("customer_memberships")
    .select("id,user_id,status,plan_code,stripe_subscription_id,current_period_end")
    .eq("id",c.data.membership_id).maybeSingle(),
   db.from("subscription_authorizations")
    .select("id,user_id,membership_id,plan_code,signed_at,signed_name,revoked_at")
    .eq("id",c.data.authorization_id).maybeSingle()
  ]);
  if(m.error||a.error||!m.data||!a.data)return null;
  return {task,caseRecord:c.data,membership:m.data,authorization:a.data,
    profile:profileResult.data,finding:f.data,site:siteResult.data};
 }
 async function candidates(existingTaskIds:Set<string>){
  const {data:tasks,error}=await db.from("subscription_site_tasks")
   .select("id,case_id,user_id,site_slug,status")
   .in("status",["research_needed","manual_action","ready_to_send","customer_action"])
   .order("created_at",{ascending:false}).limit(100);
  if(error)throw Error("tasks_unavailable");
  if(!tasks?.length)return [];
  const caseIds=unique(tasks.map((t:any)=>t.case_id));
  const users=unique(tasks.map((t:any)=>t.user_id));
  const slugs=unique(tasks.map((t:any)=>t.site_slug));
  const [c,sites,profiles,findings]=await Promise.all([
   db.from("subscription_cases")
    .select("id,user_id,membership_id,authorization_id,status,case_number")
    .in("id",caseIds),
   db.from("supported_sites").select("slug,name,domain").in("slug",slugs),
   db.from("customer_profiles").select("user_id,consent_to_search").in("user_id",users),
   db.from("privacy_findings")
    .select("id,user_id,listing_url,match_status")
    .in("user_id",users).eq("match_status","confirmed").limit(300)
  ]);
  if(c.error||sites.error||profiles.error||findings.error)
   throw Error("candidate_data_unavailable");
  const caseRows=c.data||[];
  const memIds=unique(caseRows.map((x:any)=>x.membership_id));
  const authIds=unique(caseRows.map((x:any)=>x.authorization_id));
  if(!memIds.length||!authIds.length)return [];
  const [memberships,authorizations]=await Promise.all([
   db.from("customer_memberships")
    .select("id,user_id,status,plan_code,stripe_subscription_id,current_period_end")
    .in("id",memIds),
   db.from("subscription_authorizations")
    .select("id,user_id,membership_id,plan_code,signed_at,signed_name,revoked_at")
    .in("id",authIds)
  ]);
  if(memberships.error||authorizations.error)throw Error("eligibility_data_unavailable");
  const by=(rows:any[],key:string)=>new Map(rows.map(x=>[x[key],x]));
  const cases=by(caseRows,"id");
  const bySite=by(sites.data||[],"slug");
  const byProfile=by(profiles.data||[],"user_id");
  const byMembership=by(memberships.data||[],"id");
  const byAuth=by(authorizations.data||[],"id");
  const output:any[]=[];
  for(const task of tasks){
   if(existingTaskIds.has(task.id))continue;
   const caseRecord=cases.get(task.case_id);
   const site=bySite.get(task.site_slug);
   if(!site||!caseRecord)continue;
   for(const finding of findings.data||[]){
    if(finding.user_id!==task.user_id ||
       !trustedHttpsUrl(finding.listing_url,site.domain))continue;
    const check=eligibilityCheck({
      task,caseRecord,site,finding,
      membership:byMembership.get(caseRecord.membership_id),
      authorization:byAuth.get(caseRecord.authorization_id),
      profile:byProfile.get(task.user_id)
    });
    if(!check.ok)continue;
    output.push({
      task_id:task.id,finding_id:finding.id,
      case_number:caseRecord.case_number,site_name:site.name,site_slug:site.slug
    });
    break; // one exact confirmed listing per provider task
   }
   if(output.length>=75)break;
  }
  return output;
 }
 try{
  if(body.action==="list"){
   const {data:jobs,error}=await db.from("subscription_browser_jobs")
    .select("id,task_id,case_id,site_slug,status,reason_code,created_at,updated_at,reviewed_at")
    .order("created_at",{ascending:false}).limit(75);
   if(error)throw Error("jobs_unavailable");
   const candidateList=await candidates(new Set((jobs||[]).map((j:any)=>j.task_id)));
   const caseIds=unique((jobs||[]).map((j:any)=>j.case_id));
   const caseResult=caseIds.length?await db.from("subscription_cases")
    .select("id,case_number").in("id",caseIds):{data:[],error:null};
   if(caseResult.error)throw Error("cases_unavailable");
   const caseNumbers=new Map((caseResult.data||[]).map((c:any)=>[c.id,c.case_number]));
   return reply({jobs:(jobs||[]).map((j:any)=>({
    id:j.id,site_slug:j.site_slug,status:j.status,reason_code:j.reason_code,
    case_number:caseNumbers.get(j.case_id)||null,created_at:j.created_at,
    updated_at:j.updated_at,reviewed_at:j.reviewed_at
   })),candidates:candidateList,
    browser_worker_enabled:false,external_submissions_enabled:false});
  }
  if(body.action==="enqueue"){
   if(!safeId(body.task_id)||!safeId(body.finding_id))
    return reply({error:"Choose an eligible case and confirmed listing"},400);
   const work=await loadWork(body.task_id,body.finding_id);
   const valid=eligibilityCheck(work||{});
   if(!valid.ok)return reply({error:valid.reason},403);
   const {data:existing,error:existErr}=await db.from("subscription_browser_jobs")
    .select("id,status").eq("task_id",work!.task.id).maybeSingle();
   if(existErr)throw Error("queue_unavailable");
   if(existing)return reply({job:existing,already_exists:true});
   const {data:job,error:insertErr}=await db.from("subscription_browser_jobs")
    .insert({
      task_id:work!.task.id,case_id:work!.task.case_id,user_id:work!.task.user_id,
      finding_id:work!.finding.id,site_slug:work!.site.slug,
      status:"review_pending",requested_by:user.id,reason_code:"awaiting_provider_review"
    }).select("id,status").single();
   if(insertErr){
     if(insertErr.code==="23505")return reply({error:"Task already queued"},409);
     throw Error("queue_write_failed");
   }
   return reply({job,already_exists:false},201);
  }
  if(body.action==="review"){
   if(!safeId(body.job_id)||!["approve_prepare","needs_operator","block","cancel"].includes(body.decision))
    return reply({error:"Invalid review request"},400);
   const {data:job,error:lookupErr}=await db.from("subscription_browser_jobs")
    .select("id,task_id,finding_id,status,site_slug").eq("id",body.job_id).maybeSingle();
   if(lookupErr||!job)return reply({error:"Queue job not found"},404);
   if(["cancelled","prepared_not_submitted"].includes(job.status))
    return reply({error:"The job is no longer reviewable"},409);
   let next:string,reason:string;
   if(body.decision==="approve_prepare"){
    if(!["review_pending","needs_operator"].includes(job.status))
     return reply({error:"Job is already approved or blocked"},409);
    const work=await loadWork(job.task_id,job.finding_id);
    const eligible=eligibilityCheck(work||{});
    if(!eligible.ok)return reply({error:eligible.reason},403);
    const [channel,audit]=await Promise.all([
      db.from("removal_channel_registry")
       .select("site_slug,accepted_channel,submission_url,reviewed_at")
       .eq("site_slug",job.site_slug).maybeSingle(),
      db.from("provider_submission_audit")
       .select("site_slug,authorized_agent_status,evidence_type,evidence_url,reviewed_at")
       .eq("site_slug",job.site_slug).maybeSingle()
    ]);
    if(channel.error||audit.error)throw Error("provider_review_unavailable");
    const permitted=preparationCheck({
      site:work!.site,channel:channel.data,audit:audit.data
    });
    if(!permitted.ok)return reply({error:permitted.reason},403);
    next="approved_to_prepare";reason="reviewed_for_supervised_preparation";
   }else if(body.decision==="needs_operator"){
    next="needs_operator";reason="requires_human_operator";
   }else if(body.decision==="block"){
    next="blocked";reason="operator_blocked";
   }else{
    next="cancelled";reason="operator_cancelled";
   }
   const at=new Date().toISOString();
   const patch:any={status:next,reason_code:reason,reviewed_by:user.id,
    reviewed_at:at,updated_at:at};
   if(next==="approved_to_prepare")patch.approved_at=at;
   const {data:updated,error:updateErr}=await db.from("subscription_browser_jobs")
    .update(patch).eq("id",job.id).eq("status",job.status)
    .select("id,status,reason_code").maybeSingle();
   if(updateErr)throw Error("queue_review_failed");
   if(!updated)return reply({error:"Queue state changed. Refresh and retry"},409);
   return reply({job:updated,external_submission:false});
  }
  return reply({error:"Unknown action"},400);
 }catch{
  return reply({error:"Browser queue temporarily unavailable"},503);
 }
});
