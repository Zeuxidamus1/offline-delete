import {createClient} from "npm:@supabase/supabase-js@2.119.2";

// Private admin-only verification review. No provider requests, messages,
// browser calls, payment changes, customer status changes or uploads.
const cors={
 "Access-Control-Allow-Origin":"https://privacyducks.com",
 "Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info",
 "Access-Control-Allow-Methods":"POST,OPTIONS"
};
const respond=(body:unknown,status=200)=>new Response(JSON.stringify(body),{
 status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}
});
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const stages=new Set([
 "human_challenge","agent_email_link","customer_identity",
 "final_submission_review","manual_followup","on_hold"
]);
const states=new Set([
 "needs_operator","waiting_customer","waiting_provider",
 "reviewed_manual_step","blocked"
]);
const nonterminal=new Set([
 "review_pending","approved_to_prepare","needs_operator","prepared_not_submitted"
]);
Deno.serve(async request=>{
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(request.method!=="POST")return respond({error:"Method not allowed"},405);
 if(Number(request.headers.get("content-length")||0)>3000)
  return respond({error:"Invalid request"},413);
 const token=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 const url=Deno.env.get("SUPABASE_URL");
 const anon=Deno.env.get("SUPABASE_ANON_KEY");
 const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!token||!url||!anon||!service)return respond({error:"Sign in required"},401);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error:authErr}=await auth.auth.getUser(token);
 if(authErr||!user||user.is_anonymous)return respond({error:"Sign in required"},401);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const {data:administrator,error:adminErr}=await db.from("case_administrators")
  .select("user_id").eq("user_id",user.id).maybeSingle();
 if(adminErr||!administrator)return respond({error:"Administrator access required"},403);
 let body:any;
 try{
  body=await request.json();
  if(!body||typeof body!=="object"||Array.isArray(body))throw Error("invalid");
 }catch{return respond({error:"Invalid request"},400);}
 try{
  if(body.action==="list"){
   const {data:jobs,error:jobErr}=await db.from("subscription_browser_jobs")
    .select("id,case_id,status,site_slug,created_at")
    .order("created_at",{ascending:false}).limit(100);
   if(jobErr)throw Error("Queue unavailable");
   if(!jobs?.length)return respond({
    items:[],recent_events:[],external_submission_enabled:false,
    email_link_automation_enabled:false,proof_of_removal_enabled:false
   });
   const ids=jobs.map((j:any)=>j.id);
   const caseIds=[...new Set(jobs.map((j:any)=>j.case_id))];
   const [saved,cases,events]=await Promise.all([
    db.from("subscription_operator_reviews")
     .select("job_id,stage,state,version,updated_at").in("job_id",ids),
    db.from("subscription_cases")
     .select("id,case_number").in("id",caseIds),
    db.from("subscription_operator_review_events")
     .select("job_id,stage,state,version,recorded_at")
     .in("job_id",ids).order("recorded_at",{ascending:false}).limit(30)
   ]);
   if(saved.error||cases.error||events.error)throw Error("Review unavailable");
   const byId=new Map((saved.data||[]).map((x:any)=>[x.job_id,x]));
   const caseNumbers=new Map((cases.data||[]).map((x:any)=>[x.id,x.case_number]));
   return respond({
    items:jobs.map((j:any)=>{
     const r:any=byId.get(j.id);
     return {
      job_id:j.id,case_number:caseNumbers.get(j.case_id)||null,
      provider:j.site_slug,queue_status:j.status,created_at:j.created_at,
      stage:r?.stage||"human_challenge",
      state:r?.state||"needs_operator",
      version:r?.version||0,
      updated_at:r?.updated_at||null,
      editable:nonterminal.has(j.status)
     };
    }),
    recent_events:(events.data||[]).map((e:any)=>({
      job_id:e.job_id,stage:e.stage,state:e.state,
      version:e.version,recorded_at:e.recorded_at
    })),
    external_submission_enabled:false,
    email_link_automation_enabled:false,
    proof_of_removal_enabled:false
   });
  }
  if(body.action==="save"){
   if(typeof body.job_id!=="string"||!idPattern.test(body.job_id)||
      !stages.has(body.stage)||!states.has(body.state)||
      !Number.isInteger(body.expected_version)||
      body.expected_version<0||body.expected_version>=1000000)
     return respond({error:"Invalid review selection"},400);
   if(body.stage==="on_hold"&&!["blocked","needs_operator"].includes(body.state))
     return respond({error:"Invalid hold state"},400);
   const {data:job,error:jobErr}=await db.from("subscription_browser_jobs")
    .select("id,case_id,user_id,status")
    .eq("id",body.job_id).maybeSingle();
   if(jobErr||!job)return respond({error:"Queue job not found"},404);
   if(!nonterminal.has(job.status))
    return respond({error:"Queue job is no longer reviewable"},409);
   const {data:caseRow,error:caseErr}=await db.from("subscription_cases")
    .select("id,user_id,status,membership_id,authorization_id")
    .eq("id",job.case_id).eq("user_id",job.user_id).maybeSingle();
   if(caseErr||!caseRow)return respond({error:"Case unavailable"},403);
   const [membership,authorization,profile]=await Promise.all([
    db.from("customer_memberships")
     .select("id,user_id,status,plan_code,stripe_subscription_id,current_period_end")
     .eq("id",caseRow.membership_id).eq("user_id",caseRow.user_id).maybeSingle(),
    db.from("subscription_authorizations")
     .select("id,user_id,membership_id,plan_code,revoked_at,signed_at")
     .eq("id",caseRow.authorization_id).eq("user_id",caseRow.user_id).maybeSingle(),
    db.from("customer_profiles")
     .select("user_id,consent_to_search").eq("user_id",caseRow.user_id).maybeSingle()
   ]);
   if(membership.error||authorization.error||profile.error)
    throw Error("Eligibility unavailable");
   const m=membership.data,a=authorization.data,p=profile.data;
   const current=caseRow.status==="active"&&m?.status==="active"&&
     ["basic_monthly","plus_monthly"].includes(m?.plan_code)&&
     Boolean(m?.stripe_subscription_id)&&
     Number.isFinite(Date.parse(m?.current_period_end||""))&&
     Date.parse(m.current_period_end)>Date.now()&&
     a?.id===caseRow.authorization_id&&a?.membership_id===m.id&&
     a?.plan_code===m.plan_code&&Boolean(a?.signed_at)&&!a?.revoked_at&&
     p?.consent_to_search===true;
   // Pausing an old job remains possible, but advancing work on a revoked,
   // unpaid or otherwise ineligible case must not succeed.
   if(!current&&!(body.stage==="on_hold"&&body.state==="blocked"))
    return respond({error:"Case or customer authorization is no longer current"},403);
   const {data:prior,error:priorErr}=await db.from("subscription_operator_reviews")
    .select("job_id,version").eq("job_id",body.job_id).maybeSingle();
   if(priorErr)throw Error("Review unavailable");
   const at=new Date().toISOString();
   if(!prior){
    if(body.expected_version!==0)
     return respond({error:"Review changed. Refresh and retry"},409);
    const {data:created,error:saveErr}=await db.from("subscription_operator_reviews")
     .insert({job_id:body.job_id,stage:body.stage,state:body.state,
       created_by:user.id,updated_by:user.id,version:1,updated_at:at})
     .select("job_id,stage,state,version").maybeSingle();
    if(saveErr?.code==="23505")
     return respond({error:"Review changed. Refresh and retry"},409);
    if(saveErr||!created)throw Error("Review write failed");
    return respond({review:created,provider_submitted:false,removed:false},201);
   }
   if(prior.version!==body.expected_version)
    return respond({error:"Review changed. Refresh and retry"},409);
   const {data:updated,error:saveErr}=await db.from("subscription_operator_reviews")
    .update({stage:body.stage,state:body.state,version:prior.version+1,
      updated_by:user.id,updated_at:at})
    .eq("job_id",body.job_id).eq("version",prior.version)
    .select("job_id,stage,state,version").maybeSingle();
   if(saveErr)throw Error("Review write failed");
   if(!updated)return respond({error:"Review changed. Refresh and retry"},409);
   return respond({review:updated,provider_submitted:false,removed:false});
  }
  return respond({error:"Unknown action"},400);
 }catch{
  // No customer name, ID documents, email tokens or PII is logged.
  return respond({error:"Operator review unavailable"},503);
 }
});