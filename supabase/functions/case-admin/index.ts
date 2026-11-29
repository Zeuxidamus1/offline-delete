import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {normalizeCaseNumber} from "../_shared/case-number.js";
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
 let body:{external_message_id?:string;sender_email?:string;recipient_email?:string;case_query?:string;notification_id?:number;message_id?:string;decision?:string;verification_evidence?:string;action?:string;task_id?:string;status?:string;note?:string;delivery_reference?:string;reminder_id?:string;custom_id?:string;submission_reference?:string;verification_reference?:string;custom_followup_id?:string;site_slug?:string;email_submission_status?:string;authorized_agent_status?:string;customer_action?:string;candidate_email?:string;review_notes?:string;provider_row?:number;provider_review_status?:string;channel_state?:string;method?:string;optout_candidate_url?:string;evidence_url?:string;evidence_basis?:string;agent_support?:string;customer_verification?:string;research_notes?:string;evidence_type?:string};
 try{body=await req.json()}catch{return response({error:"Invalid request"},400)}

 // Exact paid case search. A shorthand such as 26-1 is normalized to 26-000001.
 if(body.action==="lookup_case"){
   const number=normalizeCaseNumber(String(body.case_query||""));
   if(!number)return response({error:"Enter a case number such as 26-1 or 26-000001"},400);
   const {data:c,error:caseError}=await db.from("removal_cases")
     .select("id,case_number,user_id,authorization_id,service_type,status,price_cents,currency,payment_status,paid_at,created_at,updated_at")
     .eq("case_number",number).eq("payment_status","paid").maybeSingle();
   if(caseError)return response({error:"Unable to search cases"},500);
   if(!c)return response({error:"No paid case found for "+number},404);
   const [person,a,tasks,correspondence,events,messages,updates,siteNames]=await Promise.all([
     db.from("customer_profiles").select("first_name,middle_name,last_name,alternate_name,phone,street_address,city,state,postal_code,updated_at").eq("user_id",c.user_id).maybeSingle(),
     db.from("customer_authorizations").select("signed_name,signed_at,revoked_at").eq("id",c.authorization_id).maybeSingle(),
     db.from("case_site_tasks").select("id,site_slug,status,channel,listing_url,internal_note,updated_at").eq("case_id",c.id).order("created_at"),
     db.from("case_removal_correspondence").select("id,task_id,site_slug,channel,delivery_status,delivery_reference,subject,body,submitted_at").eq("case_id",c.id),
     db.from("case_events").select("id,event_type,site_slug,detail,created_at").eq("case_id",c.id).order("created_at",{ascending:false}).limit(100),
     db.from("case_provider_messages").select("id,site_slug,task_id,direction,external_message_id,in_reply_to,sender_email,recipient_email,subject,body_internal,suggested_outcome,review_status,review_evidence,received_at").eq("case_id",c.id).order("received_at",{ascending:false}).limit(100),
     db.from("customer_case_updates").select("site_slug,status,message,created_at").eq("case_id",c.id).order("created_at",{ascending:false}).limit(100),
     db.from("supported_sites").select("slug,name")
   ]);
   if([person,a,tasks,correspondence,events,messages,updates,siteNames].some(r=>r.error))
      return response({error:"Unable to load protected case file"},500);
   const account=await db.auth.admin.getUserById(c.user_id);
   return response({case:c,profile:person.data,authorization:a.data,
     account_email:account.data?.user?.email||null,
     tasks:tasks.data||[],correspondence:correspondence.data||[],
     events:events.data||[],messages:messages.data||[],
     updates:updates.data||[],sites:siteNames.data||[]});
 }
 if(body.action==="list_notifications"){
   const {data,error}=await db.from("admin_notifications")
     .select("id,event_type,case_number,case_id,title,created_at,read_at,emailed_at")
     .order("created_at",{ascending:false}).limit(100);
   if(error)return response({error:"Unable to load notifications"},500);
   return response({notifications:data||[]});
 }
 if(body.action==="mark_notification_read"){
   const id=Number(body.notification_id);
   if(!Number.isSafeInteger(id)||id<1)return response({error:"Invalid notification"},400);
   const {data,error}=await db.from("admin_notifications")
      .update({read_at:new Date().toISOString()}).eq("id",id)
      .select("id,read_at").maybeSingle();
   if(error||!data)return response({error:"Notification unavailable"},404);
   return response({notification:data});
 }
 if(body.action==="review_provider_reply"){
   const id=String(body.message_id||"");
   const action=String(body.decision||"");
   const evidence=String(body.verification_evidence||"").trim();
   const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
   if(!uuid.test(id)||!["acknowledged","needs_customer","verified_removed","request_rejected"].includes(action))
     return response({error:"Invalid reply review"},400);
   if(evidence.length>2000)return response({error:"Evidence note is too long"},400);
   if(action==="verified_removed"&&evidence.length<30)
     return response({error:"Document at least 30 characters of actual provider confirmation or independent removal evidence"},400);
   const {data:message,error:messageError}=await db.from("case_provider_messages")
     .select("id,case_id,user_id,task_id,site_slug,review_status").eq("id",id).eq("direction","inbound").maybeSingle();
   if(messageError||!message)return response({error:"Provider response not found"},404);
   if(message.review_status!=="awaiting_review")return response({error:"Response already reviewed"},409);
   const {data:caseRow}=await db.from("removal_cases")
     .select("payment_status,authorization_id,status").eq("id",message.case_id).maybeSingle();
   const {data:authRow}=caseRow?await db.from("customer_authorizations")
     .select("revoked_at").eq("id",caseRow.authorization_id).maybeSingle():{data:null};
   if(caseRow?.payment_status!=="paid"||!authRow||authRow.revoked_at)
      return response({error:"A paid case with active authorization is required"},403);
   const {data:task}=await db.from("case_site_tasks").select("id,status").eq("id",message.task_id).eq("case_id",message.case_id).maybeSingle();
   if(!task)return response({error:"Provider task missing"},404);
   if(action==="verified_removed"&&!["sent","awaiting_reply"].includes(task.status))
      return response({error:"A previously submitted request is required for verified removal"},409);
   const now=new Date().toISOString();
   const {data:reviewed,error:reviewError}=await db.from("case_provider_messages")
     .update({review_status:"reviewed",review_evidence:evidence||null,reviewed_at:now,reviewed_by:user.id}).eq("id",id)
     .eq("review_status","awaiting_review").select("id").maybeSingle();
   if(reviewError||!reviewed)return response({error:"Review already processed"},409);
   const statusMap:{[key:string]:string}={needs_customer:"customer_action",verified_removed:"verified_removed",request_rejected:"unable_to_verify"};
   if(statusMap[action]){
      const {error:updateError}=await db.from("case_site_tasks").update({
       status:statusMap[action],last_action_at:now,updated_at:now
      }).eq("id",message.task_id);
      if(updateError)return response({error:"Task status update failed; administrator review required"},500);
   }
   const customerUpdateStatus:{[key:string]:string}={needs_customer:"needs_customer",verified_removed:"verified_removed",request_rejected:"unable_to_complete"};
   const publicMessage:{[key:string]:string}={
     needs_customer:"Provider requires your verification.",
     verified_removed:"Removal verified after provider response review.",
     request_rejected:"Provider declined the removal request."
   };
   if(customerUpdateStatus[action]){
     await db.from("customer_case_updates").insert({case_id:message.case_id,user_id:message.user_id,
       site_slug:message.site_slug,status:customerUpdateStatus[action],message:publicMessage[action]});
   }
   await db.from("case_events").insert({
     case_id:message.case_id,user_id:message.user_id,site_slug:message.site_slug,actor_id:user.id,
     event_type:"provider_reply_reviewed",detail:"Provider response reviewed: "+action+(evidence?"; evidence recorded in restricted case file.":"")
   });
   return response({reviewed:true,decision:action});
 }
 if(body.action==="record_outbound_email"){
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const tid=String(body.task_id||""),messageId=String(body.external_message_id||"").trim().replace(/^</,"").replace(/>$/,"");
  const from=String(body.sender_email||"").trim(),to=String(body.recipient_email||"").trim();
  const validEmail=(v:string)=>v.length<=254&&/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(v);
  if(!uuid.test(tid)||messageId.length<3||messageId.length>255||!validEmail(from)||!validEmail(to))
    return response({error:"Valid task, sent-message ID and email addresses required"},400);
  const {data:task}=await db.from("case_site_tasks").select("id,case_id,user_id,site_slug,status").eq("id",tid).maybeSingle();
  if(!task||!["sent","awaiting_reply"].includes(task.status))return response({error:"A previously sent task is required"},409);
  const {data:caseRow}=await db.from("removal_cases").select("authorization_id,payment_status")
    .eq("id",task.case_id).eq("user_id",task.user_id).maybeSingle();
  const {data:authorized}=caseRow?await db.from("customer_authorizations")
    .select("revoked_at").eq("id",caseRow.authorization_id).maybeSingle():{data:null};
  if(caseRow?.payment_status!=="paid"||!authorized||authorized.revoked_at)
    return response({error:"Active paid authorization required"},403);
  const {data:policy}=await db.from("provider_submission_audit")
    .select("email_submission_status,authorized_agent_status,candidate_email")
    .eq("site_slug",task.site_slug).maybeSingle();
  if(policy?.email_submission_status!=="accepted_by_provider"||
     policy.authorized_agent_status!=="explicitly_supported"||
     !policy.candidate_email||policy.candidate_email.toLowerCase()!==to.toLowerCase())
    return response({error:"Provider email submission is not approved for authorized agents"},409);
  const {data:letter}=await db.from("case_removal_correspondence")
    .select("subject,body,delivery_status").eq("task_id",tid).maybeSingle();
  if(!letter||letter.delivery_status!=="submitted")
    return response({error:"Record the real submission receipt before linking an outgoing email"},409);
  const {data:saved,error:saveError}=await db.from("case_provider_messages").insert({
    case_id:task.case_id,user_id:task.user_id,site_slug:task.site_slug,task_id:tid,
    direction:"outbound",external_message_id:messageId,sender_email:from,recipient_email:to,
    subject:letter.subject,body_internal:letter.body,review_status:"reviewed"
  }).select("id").single();
  if(saveError||!saved)return response({error:"Unable to link sent email. Check message ID."},409);
  return response({message:saved});
 }
 if(body.action==="list_submission_audit"){
   const [registryResult,auditResult,siteResult,positionsResult]=await Promise.all([
     db.from("removal_channel_registry").select("site_slug,accepted_channel,submission_url,reviewed_at,automated_delivery_approved"),
     db.from("provider_submission_audit").select("site_slug,email_submission_status,authorized_agent_status,customer_action,candidate_email,evidence_url,evidence_type,review_notes,reviewed_at,updated_at"),
     db.from("supported_sites").select("slug,name"),
     db.from("managed_service_sites").select("site_slug,position").eq("service_type","managed_22")
   ]);
   if(registryResult.error||auditResult.error||siteResult.error||positionsResult.error)
     return response({error:"Could not load submission audit"},500);
   const auditMap=new Map((auditResult.data||[]).map(item=>[item.site_slug,item]));
   const names=new Map((siteResult.data||[]).map(item=>[item.slug,item.name]));
   const order=new Map((positionsResult.data||[]).map(item=>[item.site_slug,item.position]));
   // Legacy managed_22 sites appear first, followed by newly added providers.
   // Listing research sites does not authorize customer fulfillment or email delivery.
   const rows=(registryResult.data||[])
     .filter(item=>names.has(item.site_slug))
     .map(item=>({...item,name:names.get(item.site_slug)||item.site_slug,
       position:order.get(item.site_slug)??null,audit:auditMap.get(item.site_slug)||null}))
     .sort((a,b)=>(a.position??10000)-(b.position??10000)||
       String(a.name).localeCompare(String(b.name)));
   return response({items:rows});
 }
 if(body.action==="save_submission_audit"){
   const slug=String(body.site_slug||"").trim();
   const emailStatus=String(body.email_submission_status||"");
   const agentStatus=String(body.authorized_agent_status||"");
   const action=String(body.customer_action||"");
   const basis=String(body.evidence_type||"");
   const email=String(body.candidate_email||"").trim();
   const source=String(body.evidence_url||"").trim();
   const notes=String(body.review_notes||"").trim();
   const emailValues=["accepted_by_provider","rejected_by_provider","candidate_unverified","unverified"];
   const agents=["explicitly_supported","conditional_policy","customer_must_complete","not_supported","unverified"];
   const actions=["email_confirmation","phone_verification","captcha_or_form","customer_form","unknown"];
   const sources=["provider_policy","provider_correspondence","independent_guide","government_reference","none"];
   const https=(value:string)=>{try{
     const u=new URL(value);
     return u.protocol==="https:"&&!u.username&&!u.password&&!u.hash&&value.length<=1500;
   }catch{return false}};
   if(!/^[a-z0-9-]{2,60}$/.test(slug)||!emailValues.includes(emailStatus)||
     !agents.includes(agentStatus)||!actions.includes(action)||!sources.includes(basis)||
     notes.length>2000||email.length>254||(email!==""&&!/^[^ @]+@[^ @]+\.[^ @]+$/.test(email))||
     (source!==""&&!https(source)))
     return response({error:"Invalid provider submission audit"},400);
   if(emailStatus==="accepted_by_provider"&&(!email||!source||
      !["provider_policy","provider_correspondence"].includes(basis)||notes.length<50))
     return response({error:"An accepted email route requires direct provider evidence and detailed notes; a third-party email address alone is insufficient"},409);
   if(emailStatus==="rejected_by_provider"&&!["provider_policy","provider_correspondence"].includes(basis))
     return response({error:"A provider email rejection must have direct provider evidence"},409);
   if(["explicitly_supported","not_supported"].includes(agentStatus)&&
     (!["provider_policy","provider_correspondence"].includes(basis)||notes.length<40))
     return response({error:"Definitive agent-policy findings require a direct provider source"},409);
   const {data:current}=await db.from("provider_submission_audit").select("site_slug").eq("site_slug",slug).maybeSingle();
   if(!current)return response({error:"Provider is not registered"},404);
   const {data:updated,error}=await db.from("provider_submission_audit").update({
      email_submission_status:emailStatus,authorized_agent_status:agentStatus,
      customer_action:action,candidate_email:email||null,evidence_url:source||null,
      evidence_type:basis,review_notes:notes,reviewed_at:new Date().toISOString(),
      updated_at:new Date().toISOString()
   }).eq("site_slug",slug).select("site_slug,email_submission_status,authorized_agent_status,customer_action,candidate_email,evidence_url,evidence_type,review_notes,reviewed_at").single();
   if(error||!updated)return response({error:"Unable to save provider audit"},500);
   return response({audit:updated});
 }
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
 if(body.action==="save_provider_channel"){
   const row=Number(body.provider_row);
   const states=["unresearched","official_route_documented","government_reference","secondary_lead","manual_verification_needed","not_applicable"];
   const methods=["unknown","web_form","privacy_portal","email","phone","mixed"];
   const bases=["none","provider_page","government_page","independent_guide","provider_correspondence"];
   const agents=["unknown","explicit","needs_customer_confirmation","not_supported"];
   const state=String(body.channel_state||"");
   const method=String(body.method||"unknown");
   const basis=String(body.evidence_basis||"none");
   const agent=String(body.agent_support||"unknown");
   const optout=String(body.optout_candidate_url||"").trim();
   const evidence=String(body.evidence_url||"").trim();
   const requirements=String(body.customer_verification||"").trim();
   const notes=String(body.research_notes||"").trim();
   const validHttps=(value:string)=>{try{
     const u=new URL(value);
     return u.protocol==="https:"&&!u.username&&!u.password&&!u.hash&&value.length<=1500;
   }catch{return false}};
   if(!Number.isInteger(row)||row<1||row>10000||!states.includes(state)||
      !methods.includes(method)||!bases.includes(basis)||!agents.includes(agent)||
      requirements.length>700||notes.length>2000||optout.length>1500||evidence.length>1500||
      (optout!==""&&!validHttps(optout))||(evidence!==""&&!validHttps(evidence)))
     return response({error:"Invalid removal channel research"},400);
   const {data:provider}=await db.from("provider_research_catalog")
     .select("source_row,canonical_hostname").eq("source_row",row).maybeSingle();
   if(!provider)return response({error:"Provider not found"},404);
   if(state==="official_route_documented"){
     if(!["provider_page","provider_correspondence"].includes(basis)||
         !optout||!evidence||method==="unknown"||notes.length<30)
       return response({error:"Document a provider-published or provider-confirmed removal route and evidence"},400);
     if(basis==="provider_page"){
       const host=new URL(evidence).hostname.toLowerCase().replace(/^www\\./,"");
       if(host!==provider.canonical_hostname&&!host.endsWith("."+provider.canonical_hostname))
         return response({error:"Provider evidence URL must belong to the provider domain"},400);
     }
   }else if(state==="government_reference"){
     if(!evidence||basis!=="government_page"||
       !new URL(evidence).hostname.toLowerCase().endsWith(".gov"))
       return response({error:"A government published source is required"},400);
   }else if(state==="secondary_lead"&&(!evidence||basis!=="independent_guide")){
     return response({error:"An independent source URL is required"},400);
   }
   const payload={
     source_row:row,channel_state:state,method,optout_candidate_url:optout||null,
     evidence_url:evidence||null,evidence_basis:basis,agent_support:agent,
     customer_verification:requirements||null,research_notes:notes||null,
     researched_at:state==="unresearched"?null:new Date().toISOString(),
     ready_for_customer_coverage:false,updated_by:user.id,updated_at:new Date().toISOString()
   };
   const {data:saved,error}=await db.from("provider_optout_research")
     .upsert(payload,{onConflict:"source_row"})
     .select("source_row,channel_state,method,optout_candidate_url,evidence_url,evidence_basis,agent_support,customer_verification,research_notes,researched_at,ready_for_customer_coverage").single();
   if(error||!saved)return response({error:"Could not save removal channel evidence"},500);
   return response({channel:saved});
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
      .select("id,case_number,service_type,user_id,authorization_id,status,price_cents,payment_status,paid_at,created_at,updated_at").order("created_at",{ascending:false}).limit(100);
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
   // A receipt is only valid after delivery through a researched provider-specific channel.
   // The admin UI alone must not be the source of truth for this security and accuracy gate.
   const {data:channel,error:channelError}=await db.from("removal_channel_registry")
     .select("accepted_channel,submission_url,reviewed_at")
     .eq("site_slug",task.site_slug).maybeSingle();
   const accepted=channel?.accepted_channel;
   const formUrl=String(channel?.submission_url||"");
   let secureForm=false;
   try{
     const parsed=new URL(formUrl);
     secureForm=parsed.protocol==="https:"&&!parsed.username&&!parsed.password;
   }catch{}
   if(channelError||!channel?.reviewed_at||!["form","email","api"].includes(accepted)||
      (accepted==="form"&&!secureForm))
     return response({error:"The provider submission channel is unverified. Document an accepted route before recording a receipt."},409);
   if(accepted==="email"){
     const {data:policy,error:policyError}=await db.from("provider_submission_audit")
       .select("email_submission_status,authorized_agent_status")
       .eq("site_slug",task.site_slug).maybeSingle();
     if(policyError||policy?.email_submission_status!=="accepted_by_provider"||
       !["explicitly_supported","conditional_policy"].includes(policy?.authorized_agent_status))
       return response({error:"Provider email acceptance and authorized-agent permissions have not been verified."},409);
   }
   const now=new Date().toISOString();
   const {data:changed,error:updateError}=await db.from("case_removal_correspondence")
      .update({delivery_status:"submitted",delivery_reference:receipt,submitted_at:now,verified_by:user.id,updated_at:now})
      .eq("id",letter.id).neq("delivery_status","submitted").select("id,delivery_status").maybeSingle();
   if(updateError||!changed)return response({error:"Unable to record submission"},409);
   await db.from("case_site_tasks").update({status:"sent",last_action_at:now,updated_at:now})
     .eq("id",task.id);
   await db.from("case_events").insert({case_id:task.case_id,user_id:task.user_id,site_slug:task.site_slug,
     actor_id:user.id,event_type:"manual_submission_recorded",detail:"Administrator recorded a manual submission reference."});
   await db.from("customer_case_updates").insert({
     case_id:task.case_id,user_id:task.user_id,site_slug:task.site_slug,
     status:"submitted",message:"Removal request submitted to the provider."
   });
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
  if(body.status==="customer_action")await db.from("customer_case_updates").insert({
    case_id:task.case_id,user_id:task.user_id,site_slug:task.site_slug,
    status:"needs_customer",message:"Provider requires your verification."
  });
  return response({task:updated});
 }
 return response({error:"Unsupported action"},400);
});