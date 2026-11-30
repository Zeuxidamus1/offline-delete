import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {eligibilityCheck,preparationCheck} from "../_shared/browser-job-rules.js";
import {reviewedAdapterFor} from "../_shared/reviewed-browser-adapters.js";

// Separate machine-to-machine worker endpoint. This is explicitly OFF unless
// BROWSER_WORKER_ENABLED=true and a 32+ character BROWSER_WORKER_SHARED_SECRET
// are provisioned server-side. No provider adapters are yet enabled.
const respond=(body:unknown,status=200)=>new Response(JSON.stringify(body),{
 status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}
});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const safeUuid=(v:unknown)=>typeof v==="string"&&uuid.test(v);
const encode=(v:string)=>new TextEncoder().encode(v);
const hex=(v:Uint8Array)=>[...v].map(x=>x.toString(16).padStart(2,"0")).join("");
async function sha256(v:string){
 return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",encode(v))));
}
async function safeSecretMatch(supplied:string,configured:string){
 if(configured.length<32||supplied.length<32||supplied.length>512)return false;
 // Digest both sides; fixed-length comparison prevents early byte exits.
 const [a,b]=await Promise.all([sha256(supplied),sha256(configured)]);
 let mismatch=0;
 for(let i=0;i<a.length;i++)mismatch|=a.charCodeAt(i)^b.charCodeAt(i);
 return mismatch===0;
}
const reasonCodes=new Set([
 "form_prepared","navigation_blocked","approved_form_unavailable",
 "field_not_unique_visible_or_enabled","approval_incomplete","unapproved_form_url",
 "invalid_browser_page","approved_hostname_missing_or_invalid",
 "page_did_not_match_approved_route","approved_field_labels_missing",
 "unsupported_or_invalid_field","field_count_invalid","field_preparation_interrupted",
 "worker_timeout","operator_required","browser_error","authorization_not_current"
]);

Deno.serve(async req=>{
 if(req.method!=="POST")return respond({error:"Method not allowed"},405);
 const envEnabled=Deno.env.get("BROWSER_WORKER_ENABLED")==="true";
 const workerSecret=Deno.env.get("BROWSER_WORKER_SHARED_SECRET")||"";
 const supabaseUrl=Deno.env.get("SUPABASE_URL");
 const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!envEnabled||workerSecret.length<32||!supabaseUrl||!serviceKey)
  return respond({error:"Worker disabled"},503);
 const given=req.headers.get("x-privacyducks-worker-key")||"";
 if(!await safeSecretMatch(given,workerSecret))
  return respond({error:"Not authorized"},401);
 if(Number(req.headers.get("content-length")||0)>3000)
  return respond({error:"Invalid request"},413);
 let body:any;
 try{
  body=await req.json();
  if(!body||typeof body!=="object"||Array.isArray(body))throw Error("Invalid");
 }catch{return respond({error:"Invalid request"},400);}
 const db=createClient(supabaseUrl,serviceKey,{auth:{persistSession:false}});
 async function loadTask(taskId:string,findingId:string){
  const {data:task,error:taskError}=await db.from("subscription_site_tasks")
   .select("id,case_id,user_id,site_slug,status").eq("id",taskId).maybeSingle();
  if(taskError||!task)return null;
  const [c,f,site,profile]=await Promise.all([
   db.from("subscription_cases")
    .select("id,user_id,membership_id,authorization_id,status")
    .eq("id",task.case_id).eq("user_id",task.user_id).maybeSingle(),
   db.from("privacy_findings")
    .select("id,user_id,listing_url,match_status")
    .eq("id",findingId).eq("user_id",task.user_id).maybeSingle(),
   db.from("supported_sites")
    .select("slug,domain,integration_status,terms_reviewed")
    .eq("slug",task.site_slug).maybeSingle(),
   db.from("customer_profiles")
    .select("user_id,consent_to_search").eq("user_id",task.user_id).maybeSingle()
  ]);
  if(c.error||f.error||site.error||profile.error||
     !c.data||!f.data||!site.data||!profile.data)return null;
  const [membership,authorization,channel,audit]=await Promise.all([
   db.from("customer_memberships")
    .select("id,user_id,status,plan_code,stripe_subscription_id,current_period_end")
    .eq("id",c.data.membership_id).maybeSingle(),
   db.from("subscription_authorizations")
    .select("id,user_id,membership_id,plan_code,signed_at,signed_name,revoked_at")
    .eq("id",c.data.authorization_id).maybeSingle(),
   db.from("removal_channel_registry")
    .select("site_slug,accepted_channel,submission_url,reviewed_at")
    .eq("site_slug",task.site_slug).maybeSingle(),
   db.from("provider_submission_audit")
    .select("site_slug,authorized_agent_status,evidence_type,evidence_url,reviewed_at")
    .eq("site_slug",task.site_slug).maybeSingle()
  ]);
  if(membership.error||authorization.error||channel.error||audit.error ||
     !membership.data||!authorization.data||!channel.data||!audit.data)return null;
  return {task,caseRecord:c.data,finding:f.data,site:site.data,profile:profile.data,
    membership:membership.data,authorization:authorization.data,
    channel:channel.data,audit:audit.data};
 }
 try{
  if(body.action==="claim"){
   if(!safeUuid(body.job_id))return respond({error:"Invalid job"},400);
   const {data:job,error}=await db.from("subscription_browser_jobs")
    .select("id,task_id,finding_id,status,lease_attempts,lease_token_sha256")
    .eq("id",body.job_id).maybeSingle();
   if(error||!job||job.status!=="approved_to_prepare"||
      job.lease_attempts!==0||job.lease_token_sha256)
    return respond({error:"Job is not available"},409);
   const work=await loadTask(job.task_id,job.finding_id);
   if(!work||!eligibilityCheck(work).ok ||
      !preparationCheck(work).ok)return respond({error:"Work no longer approved"},403);
   const adapter=reviewedAdapterFor({
      site:work.site,formUrl:work.channel.submission_url
   });
   if(!adapter)return respond({error:"Provider adapter not enabled"},403);
   // Atomic compare-and-set: one lease only. No automatic retry on expiry.
   const bytes=crypto.getRandomValues(new Uint8Array(32));
   const leaseKey=hex(bytes),hash=await sha256(leaseKey);
   const now=new Date();
   const expires=new Date(now.getTime()+15*60*1000).toISOString();
   const {data:leased,error:leaseError}=await db.from("subscription_browser_jobs")
    .update({lease_token_sha256:hash,lease_expires_at:expires,
       lease_attempts:1,updated_at:now.toISOString()})
    .eq("id",job.id).eq("status","approved_to_prepare")
    .eq("lease_attempts",0).is("lease_token_sha256",null)
    .select("id").maybeSingle();
   if(leaseError||!leased)return respond({error:"Job already claimed"},409);
   return respond({
    job_id:job.id,lease_key:leaseKey,expires_at:expires,
    form:{hostname:adapter.hostname,formUrl:adapter.formUrl,labels:adapter.labels},
    values:{listing_url:work.finding.listing_url},
    final_submission_authorized:false,
    verify_customer_identity_automatically:false
   });
  }
  if(body.action==="complete"){
   if(!safeUuid(body.job_id)||typeof body.lease_key!=="string"||
      !/^[a-f0-9]{64}$/.test(body.lease_key) ||
      !["prepared_not_submitted","needs_operator"].includes(body.result) ||
      !reasonCodes.has(body.reason_code))
     return respond({error:"Invalid completion"},400);
   if(body.result==="prepared_not_submitted"&&body.reason_code!=="form_prepared")
     return respond({error:"Completion reason mismatch"},400);
   const now=new Date().toISOString();
   const hash=await sha256(body.lease_key);
   const {data:job,error:lookupError}=await db.from("subscription_browser_jobs")
    .select("id,task_id,finding_id,status,lease_token_sha256,lease_expires_at")
    .eq("id",body.job_id).maybeSingle();
   if(lookupError||!job||job.status!=="approved_to_prepare"||
     job.lease_token_sha256!==hash||!job.lease_expires_at||
     Date.parse(job.lease_expires_at)<=Date.now())
     return respond({error:"Lease expired or invalid"},409);
   const work=await loadTask(job.task_id,job.finding_id);
   const eligible=work&&eligibilityCheck(work).ok&&preparationCheck(work).ok;
   const status=eligible?body.result:"needs_operator";
   const reason=eligible?body.reason_code:"authorization_not_current";
   const patch:any={status,worker_result_reason:reason,reason_code:reason,
     updated_at:now};
   if(status==="prepared_not_submitted")patch.prepared_at=now;
   const {data:result,error:writeError}=await db.from("subscription_browser_jobs")
    .update(patch).eq("id",job.id).eq("status","approved_to_prepare")
    .eq("lease_token_sha256",hash).gt("lease_expires_at",now)
    .select("id,status,worker_result_reason").maybeSingle();
   if(writeError||!result)return respond({error:"Job changed during preparation"},409);
   return respond({job:result,submitted:false,removed:false});
  }
  return respond({error:"Unknown action"},400);
 }catch{
  // No customer names, listing URLs, form values or tokens are logged.
  return respond({error:"Worker unavailable"},503);
 }
});
