import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {EXPECTED_MAILBOX,GMAIL_TOPIC,decryptRefreshToken} from "../_shared/gmail-oauth.js";
import {GMAIL_HISTORY_URL,mailHeader,normalizeMessageId,referencedRfcMessageIds,
 senderAddress,sentToRemovalMailbox,authResultsPassForSender,extractHistoryAdded,
 readableText,markedCaseNumber,classifyProviderText} from "../_shared/gmail-worker.js";

const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{
 status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}
});
const MAIL_API="https://gmail.googleapis.com/gmail/v1/users/me/messages/";
const HISTORY_PATTERN=/^[0-9]{1,24}$/;
type Store=ReturnType<typeof createClient>;
type Stats={checked:number;linked:number;ignored:number;duplicate:number;events:number;renewed:boolean};
async function validJobToken(db:Store,supplied:string|null){
 if(!supplied||supplied.length<64||supplied.length>256)return false;
 const {data,error}=await db.from("gmail_worker_credentials").select("token").eq("id",1).single();
 if(error||!data?.token)return false;
 const digest=async(v:string)=>new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v)));
 const [a,b]=await Promise.all([digest(supplied),digest(data.token)]);
 let mismatch=a.length^b.length;
 for(let i=0;i<Math.min(a.length,b.length);i++)mismatch|=a[i]^b[i];
 return mismatch===0;
}
async function googleToken(db:Store){
 const {data:c,error}=await db.from("gmail_connections")
  .select("refresh_token_ciphertext,refresh_token_iv,watch_expires_at,last_history_id")
  .eq("account_email",EXPECTED_MAILBOX).maybeSingle();
 if(error||!c)throw Error("gmail_not_connected");
 const clientId=Deno.env.get("GOOGLE_GMAIL_CLIENT_ID")||"";
 const secret=Deno.env.get("GOOGLE_GMAIL_CLIENT_SECRET")||"";
 if(!clientId.endsWith(".apps.googleusercontent.com")||secret.length<16)throw Error("oauth_config_missing");
 let refresh:string;
 try{refresh=await decryptRefreshToken(c.refresh_token_ciphertext,c.refresh_token_iv,secret);}
 catch{throw Error("oauth_decryption_failed");}
 const r=await fetch("https://oauth2.googleapis.com/token",{
  method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},
  body:new URLSearchParams({client_id:clientId,client_secret:secret,
    refresh_token:refresh,grant_type:"refresh_token"}).toString(),
  signal:AbortSignal.timeout(12000)
 });
 if(!r.ok)throw Error("oauth_refresh_failed");
 const token=await r.json();
 if(!token.access_token)throw Error("oauth_access_missing");
 return {access:String(token.access_token),connection:c};
}
async function googleFetch(url:string,access:string,init?:RequestInit){
 const resp=await fetch(url,{
  ...init,headers:{...Object(init?.headers||{}),Authorization:"Bearer "+access},
  signal:AbortSignal.timeout(12000)
 });
 return resp;
}
async function renewWatch(db:Store,access:string,previousCursor:string|null){
 const r=await googleFetch("https://gmail.googleapis.com/gmail/v1/users/me/watch",access,{
  method:"POST",headers:{"Content-Type":"application/json"},
  body:JSON.stringify({topicName:GMAIL_TOPIC,labelIds:["INBOX"],labelFilterBehavior:"INCLUDE"})
 });
 if(!r.ok)throw Error("gmail_watch_renewal_http_"+r.status);
 const result=await r.json();
 const historyId=String(result.historyId||""),expires=Number(result.expiration);
 if(!HISTORY_PATTERN.test(historyId)||!Number.isFinite(expires)||expires<=Date.now()+60000)
   throw Error("gmail_watch_renewal_invalid");
 const now=new Date().toISOString();
 const update:Record<string,unknown>={watch_history_id:historyId,
   watch_expires_at:new Date(expires).toISOString(),watch_renewed_at:now,updated_at:now};
 if(!previousCursor)update.last_history_id=historyId;
 const {error}=await db.from("gmail_connections").update(update)
  .eq("account_email",EXPECTED_MAILBOX);
 if(error)throw Error("gmail_watch_renewal_not_saved");
}
function messageId(message:any,gmailId:string){
 const header=normalizeMessageId(mailHeader(message,"Message-ID")[0]||"");
 return header.length>=3?header:"gmail-"+gmailId;
}
async function record(db:Store,gmailId:string,historyId:string,
 disposition:string,caseId:string|null=null){
 const {error}=await db.from("gmail_message_ingest").insert({
  gmail_message_id:gmailId,history_id:historyId,disposition,case_id:caseId
 });
 if(error&&error.code!=="23505")throw Error("gmail_audit_save_failed");
}
async function lookupMatchingProvider(db:Store,sender:string){
 const {data,error}=await db.from("provider_submission_audit")
  .select("site_slug,candidate_email,email_submission_status,authorized_agent_status")
  .ilike("candidate_email",sender.replace(/[%_]/g, c=>"\\"+c))
  .eq("email_submission_status","accepted_by_provider")
  .eq("authorized_agent_status","explicitly_supported").limit(5);
 if(error)throw Error("provider_verification_lookup_failed");
 return (data||[]).filter(r=>String(r.candidate_email||"").toLowerCase()===sender);
}
async function linkedCase(db:Store,task:any,siteSlug:string){
 const {data:c,error:e}=await db.from("removal_cases")
  .select("id,user_id,payment_status,authorization_id,status")
  .eq("id",task.case_id).eq("user_id",task.user_id).maybeSingle();
 if(e)throw Error("case_lookup_failed");
 if(c?.payment_status!=="paid"||!["paid","active"].includes(c?.status))return false;
 const {data:auth,error:ae}=await db.from("customer_authorizations").select("revoked_at")
  .eq("id",c.authorization_id).eq("user_id",c.user_id).maybeSingle();
 if(ae)throw Error("authorization_lookup_failed");
 if(!auth||auth.revoked_at)return false;
 const {data:receipt,error:re}=await db.from("case_removal_correspondence")
  .select("task_id,delivery_status").eq("task_id",task.id).eq("case_id",c.id)
  .eq("site_slug",siteSlug).eq("delivery_status","submitted").maybeSingle();
 if(re)throw Error("provider_receipt_lookup_failed");
 return !!receipt;
}
async function findCase(db:Store,policy:any,message:any,text:string,sender:string){
 const references=referencedRfcMessageIds(message);
 if(references.length){
  const {data:outbound,error}=await db.from("case_provider_messages")
   .select("case_id,user_id,task_id,site_slug,recipient_email,external_message_id")
   .eq("direction","outbound").in("external_message_id",references).limit(12);
  if(error)throw Error("outbound_thread_lookup_failed");
  const candidates=(outbound||[]).filter(item=>item.site_slug===policy.site_slug
   &&String(item.recipient_email||"").toLowerCase()===sender);
  if(candidates.length===1){
   const t={id:candidates[0].task_id,case_id:candidates[0].case_id,user_id:candidates[0].user_id};
   if(await linkedCase(db,t,policy.site_slug))return {...t,site_slug:policy.site_slug,
    in_reply_to:candidates[0].external_message_id};
  }
  // Ambiguous references should never automatically attach an email to any case.
  if(candidates.length>1)return null;
 }
 // Provider forms may include a case marker without an email thread.
 // A marker alone is insufficient: the sender has already passed the
 // provider whitelist and authentication results checks; require a paid case
 // and a real submitted receipt for exactly this provider.
 const number=markedCaseNumber(mailHeader(message,"Subject")[0]||"")||markedCaseNumber(text);
 if(!number)return null;
 const {data:c,error}=await db.from("removal_cases")
  .select("id,user_id").eq("case_number",number).eq("payment_status","paid").maybeSingle();
 if(error)throw Error("case_marker_lookup_failed");
 if(!c)return null;
 const {data:receipts,error:receiptError}=await db.from("case_removal_correspondence")
  .select("task_id,case_id,user_id,site_slug").eq("case_id",c.id)
  .eq("site_slug",policy.site_slug).eq("delivery_status","submitted").limit(2);
 if(receiptError)throw Error("case_receipt_lookup_failed");
 if(receipts?.length!==1)return null;
 const task={id:receipts[0].task_id,case_id:c.id,user_id:c.user_id};
 if(!await linkedCase(db,task,policy.site_slug))return null;
 return {...task,site_slug:policy.site_slug,in_reply_to:null};
}
async function processMessage(db:Store,access:string,id:string,historyId:string,stats:Stats){
 const {data:old,error:oldError}=await db.from("gmail_message_ingest")
  .select("gmail_message_id").eq("gmail_message_id",id).maybeSingle();
 if(oldError)throw Error("gmail_ingest_dedupe_failed");
 if(old){stats.duplicate++;return;}
 let url=new URL(MAIL_API+encodeURIComponent(id));
 url.searchParams.set("format","metadata");
 for(const name of ["From","To","Cc","Delivered-To","X-Original-To","Subject",
  "Message-ID","In-Reply-To","References","Authentication-Results"])
  url.searchParams.append("metadataHeaders",name);
 const r=await googleFetch(url.href,access);
 if(r.status===404){await record(db,id,historyId,"ignored_not_inbox");stats.ignored++;return;}
 if(!r.ok)throw Error("gmail_metadata_http_"+r.status);
 const message=await r.json();
 // Labels can change between the notification and the polling worker.
 // A legitimate provider reply must still be processed if a Gmail filter
 // archives it; spam and trash stay excluded from automatic case routing.
 if(!Array.isArray(message.labelIds)||message.labelIds.includes("SPAM")||
    message.labelIds.includes("TRASH")){
  await record(db,id,historyId,"ignored_not_inbox");stats.ignored++;return;
 }
 if(!sentToRemovalMailbox(message)){
  await record(db,id,historyId,"ignored_non_removals");stats.ignored++;return;
 }
 const sender=senderAddress(message);
 if(!sender||!authResultsPassForSender(message,sender)){
  await record(db,id,historyId,"ignored_unverified_sender");stats.ignored++;return;
 }
 const policies=await lookupMatchingProvider(db,sender);
 if(policies.length!==1){
  await record(db,id,historyId,"ignored_unverified_sender");stats.ignored++;return;
 }
 const rFull=await googleFetch(MAIL_API+encodeURIComponent(id)+"?format=full",access);
 if(!rFull.ok)throw Error("gmail_full_http_"+rFull.status);
 const full=await rFull.json();
 // Use full Gmail headers (potentially more complete) for threading, but rely on
 // metadata validation to avoid reading unrelated email bodies.
 const body=readableText(full.payload,25000);
 const match=await findCase(db,policies[0],full,body,sender);
 if(!match){
  await record(db,id,historyId,"ignored_unmatched");stats.ignored++;return;
 }
 const {data:oldLinked,error:linkedError}=await db.from("case_provider_messages")
  .select("id").eq("external_message_id",messageId(full,id)).maybeSingle();
 if(linkedError)throw Error("provider_dedupe_lookup_failed");
 if(oldLinked){
  await record(db,id,historyId,"already_linked",match.case_id);stats.duplicate++;return;
 }
 const subject=(mailHeader(full,"Subject")[0]||"").slice(0,300);
 const rfcId=messageId(full,id);
 const received=new Date(Number(full.internalDate||Date.now())).toISOString();
 const {error:insertError}=await db.from("case_provider_messages").insert({
  case_id:match.case_id,user_id:match.user_id,task_id:match.id,
  site_slug:match.site_slug,direction:"inbound",
  external_message_id:rfcId,in_reply_to:match.in_reply_to,
  sender_email:sender,recipient_email:"removals@privacyducks.com",
  subject,body_internal:body,suggested_outcome:classifyProviderText(body),
  review_status:"awaiting_review",received_at:received
 });
 if(insertError?.code==="23505"){
  await record(db,id,historyId,"already_linked",match.case_id);stats.duplicate++;return;
 }
 if(insertError)throw Error("provider_message_link_failed");
 await record(db,id,historyId,"linked_for_review",match.case_id);
 stats.linked++;
}
async function syncInbox(db:Store,access:string,cursor:string,stats:Stats){
 if(!HISTORY_PATTERN.test(cursor))throw Error("missing_history_cursor");
 let pageToken:string|undefined;
 let finalHistoryId=cursor, pages=0;
 const seen=new Set<string>();
 do{
  if(++pages>20)throw Error("history_page_limit");
  const u=new URL(GMAIL_HISTORY_URL);
  u.searchParams.set("startHistoryId",cursor);
  u.searchParams.set("maxResults","100");
  if(pageToken)u.searchParams.set("pageToken",pageToken);
  const res=await googleFetch(u.href,access);
  if(res.status===404)throw Error("gmail_history_expired");
  if(!res.ok)throw Error("gmail_history_http_"+res.status);
  const body=await res.json();
  const historyId=String(body.historyId||"");
  if(!HISTORY_PATTERN.test(historyId))throw Error("gmail_history_invalid");
  finalHistoryId=historyId;
  for(const id of extractHistoryAdded(body.history||[])){
   if(seen.has(id))continue;
   seen.add(id);
   if(seen.size>300)throw Error("gmail_history_message_limit");
   await processMessage(db,access,id,historyId,stats);stats.checked++;
  }
  pageToken=body.nextPageToken;
 }while(pageToken);
 if(BigInt(finalHistoryId)<BigInt(cursor))throw Error("gmail_history_regression");
 const {error}=await db.from("gmail_connections").update({
  last_history_id:finalHistoryId,last_sync_at:new Date().toISOString(),
  last_error_code:null,updated_at:new Date().toISOString()
 }).eq("account_email",EXPECTED_MAILBOX).eq("last_history_id",cursor);
 if(error)throw Error("gmail_cursor_save_failed");
 return finalHistoryId;
}
Deno.serve(async(request:Request)=>{
 if(request.method!=="POST")return json({error:"Method not allowed"},405);
 const project=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!project||!service)return json({error:"Worker unavailable"},503);
 const db=createClient(project,service,{auth:{persistSession:false}});
 if(!await validJobToken(db,request.headers.get("x-job-token")))
  return json({error:"Unauthorized"},401);
 // Only the privately authenticated scheduler can force a renewal for verification.
 const payload=await request.json().catch(()=>({}));
 const forceRenew=payload?.action==="renew_now";
 const now=new Date();
 const leaseId=crypto.randomUUID();
 const {data:lock,error:lockError}=await db.from("gmail_worker_lease")
  .update({lease_id:leaseId,
   expires_at:new Date(now.getTime()+180000).toISOString(),updated_at:now.toISOString()})
  .eq("id",1).lt("expires_at",now.toISOString())
  .select("lease_id").maybeSingle();
 if(lockError)return json({error:"Worker lock unavailable"},503);
 if(!lock)return json({busy:true});
 const stats:Stats={checked:0,linked:0,ignored:0,duplicate:0,events:0,renewed:false};
 let errorCode:string|null=null;
 try{
  const {data:events,error:queueError}=await db.from("gmail_push_events")
   .select("id,history_id").is("processed_at",null).order("received_at").limit(25);
  if(queueError)throw Error("gmail_queue_unavailable");
  const {data:c,error:connectionError}=await db.from("gmail_connections")
   .select("watch_expires_at,last_history_id").eq("account_email",EXPECTED_MAILBOX).maybeSingle();
  if(connectionError||!c)throw Error("gmail_not_connected");
  const renewDue=forceRenew||!c.watch_expires_at||
   new Date(c.watch_expires_at).getTime()-Date.now()<48*3600*1000;
  if((events||[]).length===0&&!renewDue)return json({ok:true,checked:0,renewed:false});
  const {access,connection}=await googleToken(db);
  // Synchronize before renewing, because a new watch creates a notification.
  if((events||[]).length){
   if(!connection.last_history_id)throw Error("missing_history_cursor");
   await syncInbox(db,access,connection.last_history_id,stats);
   const ids=events!.map(e=>e.id);
   const {error:markError}=await db.from("gmail_push_events")
     .update({processed_at:new Date().toISOString(),error_code:null})
     .in("id",ids);
   if(markError)throw Error("gmail_event_ack_failed");
   stats.events=ids.length;
  }
  if(renewDue){await renewWatch(db,access,connection.last_history_id);stats.renewed=true;}
  return json({ok:true,...stats});
 }catch(err){
  errorCode=err instanceof Error?err.message:"gmail_worker_unexpected";
  // No user mail content, Google tokens or message metadata is ever logged.
  console.error("gmail_mailbox_worker_failure",errorCode);
  await db.from("gmail_connections").update({last_error_code:errorCode,
    updated_at:new Date().toISOString()}).eq("account_email",EXPECTED_MAILBOX);
  return json({error:errorCode},503);
 }finally{
  await db.from("gmail_worker_lease").update({
   expires_at:new Date(0).toISOString(),lease_id:null,updated_at:new Date().toISOString()
  }).eq("id",1).eq("lease_id",leaseId);
 }
});
