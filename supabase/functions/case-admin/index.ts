import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const cors={"Access-Control-Allow-Origin":"https://privacyducks.com","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS"};
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return response({error:"Method not allowed"},405);
 const token=req.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!token||!url||!anon||!service)return response({error:"Authorization required"},401);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error:err}=await auth.auth.getUser(token);
 if(err||!user||user.is_anonymous)return response({error:"Authorization required"},401);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const {data:admin,error:adminErr}=await db.from("case_administrators").select("user_id").eq("user_id",user.id).maybeSingle();
 if(adminErr||!admin)return response({error:"Administrator access required"},403);
 let body:{action?:string;task_id?:string;status?:string;note?:string;delivery_reference?:string;reminder_id?:string;custom_id?:string;submission_reference?:string;verification_reference?:string;custom_followup_id?:string;provider_row?:number;provider_review_status?:string};
 try{body=await req.json()}catch{return response({error:"Invalid request"},400)}
 if(body.action==="list_provider_research"){
   const {data,error}=await db.from("provider_research_catalog")
     .select("source_row,provider_name,website_url,canonical_hostname,source_category,source_regions,review_status,review_notes,reviewed_at,priority_wave,duplicate_of_source_row")
     .order("priority_wave",{ascending:true}).order("source_row",{ascending:true}).limit(500);
   if(error)return response({error:"Could not load research catalog"},500);
   const {data:checks,error:checkError}=await db.from("provider_optout_research")
     .select("source_row,channel_state,method,optout_candidate_url,evidence_url,evidence_basis,agent_support,customer_verification,research_notes,researched_at,ready_for_customer_coverage")
     .limit(500);
   if(checkError)return response({error:"Could not load provider channel research"},500);
   const byRow=new Map((checks||[]).map(item=>[item.source_row,item]));
   return response({items:(data||[]).map(item=>({...item,channel:byRow.get(item.source_row)||null}))});
 }
 if(body.action==="review_provider_research"){
   const statuses=["pending_review","website_verified","removal_channel_verified","inaccessible","not_applicable"];
   const row=Number(body.provider_row);
   const status=String(body.provider_review_status||"");
   const note=String(body.note||"").trim();
   if(!Number.isSafeInteger(row)||row<1||row>10000||!statuses.includes(status)||note.length>1200)
     return response({error:"Invalid research review"},400);
   if(status!=="pending_review"&&note.length<12)
     return response({error:"Record actual verification evidence or reason (12+ characters)"},400);
   if(status==="removal_channel_verified"){
     if(note.length<40)return response({error:"Document a specific manual channel verification (40+ characters)"},400);
     const {data:channel}=await db.from("provider_optout_research")
       .select("channel_state,evidence_basis,evidence_url,optout_candidate_url").eq("source_row",row).maybeSingle();
     if(!channel||channel.channel_state!=="official_route_documented"||
        channel.evidence_basis!=="provider_page"||!channel.evidence_url||!channel.optout_candidate_url)
       return response({error:"An official documented provider removal route is required"},409);
   }
   const {data:found}=await db.from("provider_research_catalog").select("source_row")
     .eq("source_row",row).maybeSingle();
   if(!found)return response({error:"Catalog entry not found"},404);
   const {data:updated,error}=await db.from("provider_research_catalog")
     .update({review_status:status,review_notes:note||null,reviewed_by:user.id,
       reviewed_at:status==="pending_review"?null:new Date().toISOString(),
       updated_at:new Date().toISOString()}).eq("source_row",row)
     .select("source_row,review_status,review_notes,reviewed_at").single();
   if(error||!updated)return response({error:"Review could not be saved"},500);
   return response({item:updated});
 }
 if(body.action==="list"){
   const {data:cases,error:caseError}=await db.from("removal_cases")
      .select("id,user_id,authorization_id,status,price_cents,payment_status,created_at,updated_at").order("created_at",{ascending:false}).limit(100);
   if(caseError)return response({error:"Unable to load cases"},500);
   const {data:sites}=await db.from("supported_sites").select("slug,name,search_url,optout_url,terms_reviewed,search_mode");
   const authIds=(cases||[]).map(x=>x.authorization_id).filter(Boolean);
   const {data:authorizations}=authIds.length?await db.from("customer_authorizations")
      .select("id,revoked_at").in("id",authIds):{data:[]};
   const ids=(cases||[]).map(x=>x.id);
   if(!ids.length)return response({cases:[],tasks:[],customers:[],sites:sites||[],authorizations:[],correspondence:[],channels:[],followups:[],custom_requests:[],custom_followups:[]});
   const users=[...new Set((cases||[]).map(x=>x.user_id))];
   const [taskResult,profileResult,lettersResult,channelResult,followupResult,customResult,customFollowupResult]=await Promise.all([
     db.from("case_site_tasks").select("id,case_id,user_id,site_slug,status,channel,internal_note,updated_at")
       .in("case_id",ids).order("updated_at",{ascending:false}).limit(2200),
     db.from("customer_profiles").select("user_id,first_name,last_name").in("user_id",users),
     db.from("case_removal_correspondence").select("id,case_id,task_id,site_slug,channel,delivery_status,subject,body,delivery_reference,submitted_at").in("case_id",ids).limit(2200),
     db.from("removal_channel_registry").select("site_slug,accepted_channel,submission_url,reviewed_at,review_notes,automated_delivery_approved"),
     db.from("case_followup_reminders").select("id,case_id,site_slug,due_at,status").in("case_id",ids).limit(2200),
     db.from("custom_removal_requests").select("id,case_id,user_id,listing_url,site_name,customer_note,status,created_at,submission_reference,submitted_at").in("case_id",ids).limit(1000),
     db.from("custom_removal_followups").select("id,request_id,case_id,user_id,due_at,status").in("case_id",ids).limit(1000)
   ]);
   if(taskResult.error||profileResult.error||lettersResult.error||channelResult.error||followupResult.error||customResult.error||customFollowupResult.error)return response({error:"Unable to load case details"},500);
   return response({cases,tasks:taskResult.data||[],customers:profileResult.data||[],sites:sites||[],authorizations:authorizations||[],correspondence:lettersResult.data||[],channels:channelResult.data||[],followups:followupResult.data||[],custom_requests:customResult.data||[],custom_followups:customFollowupResult.data||[]});
 }
 if(body.action==="review_custom_followup"){
   const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
   if(!uuid.test(body.custom_followup_id||""))return response({error:"Invalid custom follow-up"},400);
   const {data:reminder}=await db.from("custom_removal_followups")
     .select("id,case_id,user_id,status,due_at").eq("id",body.custom_followup_id).maybeSingle();
   if(!reminder||reminder.status!=="scheduled")return response({error:"Follow-up not pending"},409);
   if(new Date(reminder.due_at).getTime()>Date.now())return response({error:"Follow-up not yet due"},409);
   const {data:caseRow}=await db.from("removal_cases").select("payment_status,authorization_id")
     .eq("id",reminder.case_id).eq("user_id",reminder.user_id).maybeSingle();
   if(caseRow?.payment_status!=="paid")return response({error:"Paid case required"},403);
   const {data:authorization}=await db.from("customer_authorizations").select("revoked_at")
     .eq("id",caseRow.authorization_id).eq("user_id",reminder.user_id).maybeSingle();
   if(!authorization||authorization.revoked_at)return response({error:"Authorization revoked"},403);
   const {data:reviewed,error:reviewError}=await db.from("custom_removal_followups")
     .update({status:"reviewed",reviewed_at:new Date().toISOString()})
     .eq("id",reminder.id).eq("status","scheduled").select("id,status").maybeSingle();
   if(reviewError||!reviewed)return response({error:"Cannot review follow-up"},409);
   await db.from("case_events").insert({case_id:reminder.case_id,user_id:reminder.user_id,actor_id:user.id,
     event_type:"custom_followup_reviewed",detail:"Administrator reviewed scheduled custom removal follow-up."});
   return response({reminder:reviewed});
 }
 if(body.action==="update_custom_request"){
   const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
   const allowed=["review_needed","in_review","needs_customer","not_found","unable_to_process","submitted","verified_removed"];
   if(!uuid.test(body.custom_id||"")||!allowed.includes(body.status||""))return response({error:"Invalid custom request"},400);
   const {data:item}=await db.from("custom_removal_requests").select("id,case_id,user_id,status")
     .eq("id",body.custom_id).maybeSingle();
   if(!item)return response({error:"Custom link not found"},404);
   const {data:caseRow}=await db.from("removal_cases").select("payment_status,status,authorization_id")
     .eq("id",item.case_id).eq("user_id",item.user_id).maybeSingle();
   if(!caseRow||caseRow.payment_status!=="paid"||!["paid","active"].includes(caseRow.status))
     return response({error:"An active paid case is required"},403);
   const {data:signature}=await db.from("customer_authorizations").select("revoked_at")
     .eq("id",caseRow.authorization_id).eq("user_id",item.user_id).maybeSingle();
   if(!signature||signature.revoked_at)return response({error:"Authorization revoked"},403);
   if(item.status==="verified_removed" || (item.status==="submitted" && body.status!=="verified_removed"))
     return response({error:"Completed status cannot be overwritten"},409);
   if(body.status==="verified_removed" && item.status!=="submitted")
     return response({error:"Record a verified submission first"},409);
   const receipt=String(body.submission_reference||"").trim();
   const verification=String(body.verification_reference||"").trim();
   if(body.status==="verified_removed" && (verification.length<8 || verification.length>500))
     return response({error:"Removal verification evidence is required"},400);
   if(body.status==="submitted"&&(receipt.length<8||receipt.length>500))
     return response({error:"An actual submission reference is required"},400);
   const now=new Date().toISOString();
   const update:any={status:body.status,reviewed_by:user.id,reviewed_at:now,updated_at:now};
   if(body.status==="submitted"){update.submission_reference=receipt;update.submitted_at=now;}
   if(body.status==="verified_removed"){update.verification_reference=verification;update.verified_at=now;}
   const {data:changed,error:updateError}=await db.from("custom_removal_requests")
     .update(update).eq("id",item.id).eq("status",item.status).select("id,status").maybeSingle();
   if(updateError||!changed)return response({error:"Unable to update custom request"},409);
   await db.from("case_events").insert({case_id:item.case_id,user_id:item.user_id,
     actor_id:user.id,event_type:"custom_request_updated",
     detail:"Custom removal request status changed to "+body.status});
   return response({request:changed});
 }
 if(body.action==="review_followup"){
   const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
   if(!uuid.test(body.reminder_id||""))return response({error:"Invalid reminder"},400);
   const {data:reminder}=await db.from("case_followup_reminders")
     .select("id,case_id,user_id,site_slug,status,due_at").eq("id",body.reminder_id).maybeSingle();
   if(!reminder||reminder.status!=="scheduled")return response({error:"Reminder not pending"},409);
   if(new Date(reminder.due_at).getTime()>Date.now())return response({error:"Follow-up is not yet due"},409);
   const {data:caseRow}=await db.from("removal_cases").select("payment_status,authorization_id")
     .eq("id",reminder.case_id).eq("user_id",reminder.user_id).maybeSingle();
   if(caseRow?.payment_status!=="paid")return response({error:"Paid case required"},403);
   const {data:signature}=await db.from("customer_authorizations").select("revoked_at")
     .eq("id",caseRow.authorization_id).maybeSingle();
   if(!signature||signature.revoked_at)return response({error:"Authorization revoked"},403);
   const {data:reviewed,error:updateError}=await db.from("case_followup_reminders")
     .update({status:"reviewed",reviewed_at:new Date().toISOString()})
     .eq("id",reminder.id).eq("status","scheduled").select("id,status").maybeSingle();
   if(updateError||!reviewed)return response({error:"Could not review reminder"},409);
   await db.from("case_events").insert({case_id:reminder.case_id,user_id:reminder.user_id,site_slug:reminder.site_slug,
     actor_id:user.id,event_type:"followup_reviewed",detail:"Administrator reviewed the scheduled follow-up."});
   return response({reminder:reviewed});
 }
 if(body.action==="record_manual_submission"){
   const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
   const receipt=String(body.delivery_reference||"").trim();
   if(!uuid.test(body.task_id||"") || receipt.length<8 || receipt.length>500)
      return response({error:"Provide the task and an actual confirmation or receipt reference (8-500 characters)."},400);
   const {data:task}=await db.from("case_site_tasks").select("id,case_id,user_id,site_slug,status")
      .eq("id",body.task_id).maybeSingle();
   if(!task)return response({error:"Task not found"},404);
   const {data:caseRow}=await db.from("removal_cases").select("authorization_id,payment_status,status")
      .eq("id",task.case_id).eq("user_id",task.user_id).maybeSingle();
   if(!caseRow||caseRow.payment_status!=="paid"||!["paid","active"].includes(caseRow.status))
      return response({error:"A confirmed paid campaign is required."},403);
   const {data:authorization}=await db.from("customer_authorizations").select("revoked_at")
      .eq("id",caseRow.authorization_id).eq("user_id",task.user_id).maybeSingle();
   if(!authorization||authorization.revoked_at)return response({error:"Customer authorization is missing or revoked"},403);
   const {data:letter}=await db.from("case_removal_correspondence")
      .select("id,delivery_status").eq("task_id",task.id).maybeSingle();
   if(!letter)return response({error:"Prepare the case first"},409);
   if(letter.delivery_status==="submitted")return response({error:"Already submitted. Do not duplicate the request."},409);
   const now=new Date().toISOString();
   const {data:changed,error:updateError}=await db.from("case_removal_correspondence")
      .update({delivery_status:"submitted",delivery_reference:receipt,submitted_at:now,verified_by:user.id,updated_at:now})
      .eq("id",letter.id).neq("delivery_status","submitted").select("id,delivery_status").maybeSingle();
   if(updateError||!changed)return response({error:"Unable to record submission"},409);
   await db.from("case_site_tasks").update({status:"sent",last_action_at:now,updated_at:now})
     .eq("id",task.id);
   await db.from("case_events").insert({case_id:task.case_id,user_id:task.user_id,site_slug:task.site_slug,
     actor_id:user.id,event_type:"manual_submission_recorded",detail:"Administrator recorded a manual submission reference."});
   return response({correspondence:changed});
 }
 if(body.action==="update_task"){
  const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
  const allowed=["research_needed","manual_action","ready_to_send","customer_action","unable_to_verify","not_found"];
  if(!uuid.test(body.task_id||"")||!allowed.includes(body.status||""))return response({error:"Invalid task update"},400);
  const note=String(body.note||"").trim();
  if(note.length>1500)return response({error:"Note too long"},400);
  const {data:task,error:loadError}=await db.from("case_site_tasks").select("id,case_id,user_id,site_slug,status")
    .eq("id",body.task_id).maybeSingle();
  if(loadError||!task)return response({error:"Task not found"},404);
  const {data:caseRow}=await db.from("removal_cases").select("authorization_id,payment_status,status").eq("id",task.case_id).maybeSingle();
  const {data:signature}=caseRow?await db.from("customer_authorizations").select("revoked_at").eq("id",caseRow.authorization_id).maybeSingle():{data:null};
  if(!signature || signature.revoked_at)return response({error:"Customer authorization is missing or revoked"},403);
  if(caseRow?.payment_status!=="paid")return response({error:"Only paid cases can be processed"},403);
  const {data:existingLetter}=await db.from("case_removal_correspondence")
    .select("delivery_status").eq("task_id",task.id).maybeSingle();
  if(existingLetter?.delivery_status==="submitted"||task.status==="sent"||task.status==="verified_removed")
    return response({error:"Submitted or completed work cannot be overwritten by a status edit"},409);
  if(body.status==="ready_to_send"){
    const {data:channel}=await db.from("removal_channel_registry").select("accepted_channel,reviewed_at").eq("site_slug",task.site_slug).maybeSingle();
    if(!channel?.reviewed_at || channel.accepted_channel==="unverified")return response({error:"The provider submission channel is unverified"},409);
  }
  const {data:updated,error:updateError}=await db.from("case_site_tasks")
    .update({status:body.status,internal_note:note||null,updated_at:new Date().toISOString(),last_action_at:new Date().toISOString()})
    .eq("id",task.id).select("id,status").single();
  if(updateError||!updated)return response({error:"Unable to update task"},500);
  await db.from("case_events").insert({case_id:task.case_id,user_id:task.user_id,site_slug:task.site_slug,
    actor_id:user.id,event_type:"admin_task_updated",detail:"Admin set task to "+body.status});
  return response({task:updated});
 }
 return response({error:"Unsupported action"},400);
});