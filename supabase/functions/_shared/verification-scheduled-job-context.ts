// Extracted from the existing verification-center jobContext for scheduled use.
// Keep this contract in sync; no scheduler activation until integration checks.
import {safeProviderSourceUrl} from "./customer-verification-policy.js";
const validId=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const jobStates=["review_pending","needs_operator","prepared_not_submitted"];
const taskStates=["research_needed","manual_action","ready_to_send","customer_action"];
export async function verificationJobContext(db:any,jobId:string){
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
