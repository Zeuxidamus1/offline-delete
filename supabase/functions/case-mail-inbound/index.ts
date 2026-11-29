import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{
 status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
async function constantTimeSecret(provided:string,secret:string){
 if(!secret||secret.length<32||provided.length!==secret.length)return false;
 const bytes=new TextEncoder(),digest=async(s:string)=>new Uint8Array(await crypto.subtle.digest("SHA-256",bytes.encode(s)));
 const [a,b]=await Promise.all([digest(provided),digest(secret)]);
 let mismatch=0;for(let i=0;i<a.length;i++)mismatch|=a[i]^b[i];return mismatch===0;
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const email=(s:string)=>s.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const normalizeMessageId=(s:string)=>s.trim().replace(/^</,"").replace(/>$/,"");
function classify(text:string){
 const lower=text.toLowerCase();
 if(/(?:unable to remove|cannot remove|we cannot remove|request (?:has been )?denied|request rejected)/.test(lower))return "request_rejected";
 if(/(?:additional (?:details|information)|verify (?:your|the) (?:identity|email)|please confirm (?:your|the) identity|verification required)/.test(lower))return "more_information";
 if(/(?:your (?:record|listing|information) (?:has been |was )?removed|we (?:have |successfully )?removed (?:your|the) (?:record|listing|information)|opt.out (?:is )?complete)/.test(lower))return "removal_claimed";
 if(/(?:request received|received your request|we have received|under review|request submitted)/.test(lower))return "receipt_acknowledged";
 return "unclear";
}
Deno.serve(async request=>{
 if(request.method!=="POST")return reply({error:"Method not allowed"},405);
 const shared=Deno.env.get("INBOUND_MAIL_FORWARD_SECRET")||"";
 if(!await constantTimeSecret(request.headers.get("x-mail-forward-secret")||"",shared))
   return reply({error:"Authorized email forwarder required"},401);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!service)return reply({error:"Service unavailable"},503);
 const raw=await request.text();
 if(raw.length>45000)return reply({error:"Email payload too large"},413);
 let item:{message_id?:string;in_reply_to?:string;from?:string;to?:string;subject?:string;text?:string;site_slug?:string;received_at?:string};
 try{item=JSON.parse(raw)}catch{return reply({error:"Invalid email payload"},400);}
 const messageId=normalizeMessageId(String(item.message_id||""));
 const inReply=normalizeMessageId(String(item.in_reply_to||""));
 const sender=String(item.from||"").trim(),recipient=String(item.to||"").trim();
 const subject=String(item.subject||"").trim(),body=String(item.text||"");
 const slug=String(item.site_slug||"").trim();
 if(messageId.length<3||messageId.length>255||inReply.length>255||
    !email(sender)||!email(recipient)||subject.length>300||body.length>25000||
    !/^[a-z0-9-]{2,60}$/.test(slug))
    return reply({error:"Invalid message metadata"},400);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const {data:old}=await db.from("case_provider_messages").select("id")
  .eq("external_message_id",messageId).maybeSingle();
 if(old)return reply({accepted:true,duplicate:true});
 let match:null|{case_id:string;user_id:string;task_id:string;site_slug:string}=null;
 if(inReply){
  const {data:thread}=await db.from("case_provider_messages")
    .select("case_id,user_id,task_id,site_slug")
    .eq("external_message_id",inReply).eq("direction","outbound").maybeSingle();
  if(thread&&thread.site_slug===slug)match=thread;
 }
 if(!match){
  // Recovery for manually submitted provider forms. The trusted email forwarder
  // supplies the site slug; both a case identifier and a real submitted receipt
  // must be present. This is never proof that a record was removed.
  const mark=(subject+"\n"+body).match(/\bPD-([0-9]{2})-([0-9]{6})\b/i);
  if(!mark)return reply({error:"Unmatched provider reply; manual routing required"},422);
  const number=mark[1]+"-"+mark[2];
  const {data:caseRow}=await db.from("removal_cases").select("id,user_id")
    .eq("case_number",number).eq("payment_status","paid").maybeSingle();
  if(!caseRow)return reply({error:"No paid case matches this reply"},422);
  const {data:receipt}=await db.from("case_removal_correspondence")
    .select("task_id,site_slug").eq("case_id",caseRow.id)
    .eq("site_slug",slug).eq("delivery_status","submitted").maybeSingle();
  if(!receipt)return reply({error:"No actual submitted request matches this provider"},422);
  match={case_id:caseRow.id,user_id:caseRow.user_id,task_id:receipt.task_id,site_slug:slug};
 }
 const {data:c}=await db.from("removal_cases").select("payment_status,authorization_id")
   .eq("id",match.case_id).eq("user_id",match.user_id).maybeSingle();
 const {data:auth}=c?await db.from("customer_authorizations").select("revoked_at")
   .eq("id",c.authorization_id).eq("user_id",match.user_id).maybeSingle():{data:null};
 if(c?.payment_status!=="paid"||!auth||auth.revoked_at)
   return reply({error:"Paid authorized case required"},403);
 const {data:task}=await db.from("case_site_tasks").select("id,site_slug")
   .eq("id",match.task_id).eq("case_id",match.case_id).eq("user_id",match.user_id).maybeSingle();
 if(!task||task.site_slug!==slug)return reply({error:"Provider task mismatch"},422);
 const receivedAt=item.received_at&&Number.isFinite(new Date(item.received_at).getTime())?
   new Date(item.received_at).toISOString():new Date().toISOString();
 const {error:writeError}=await db.from("case_provider_messages").insert({
   case_id:match.case_id,user_id:match.user_id,task_id:match.task_id,site_slug:slug,
   direction:"inbound",external_message_id:messageId,in_reply_to:inReply||null,
   sender_email:sender,recipient_email:recipient,subject,body_internal:body,
   suggested_outcome:classify(body),received_at:receivedAt
 });
 if(writeError){
   if(writeError.code==="23505")return reply({accepted:true,duplicate:true});
   return reply({error:"Unable to save provider reply"},500);
 }
 // The DB trigger creates a sanitized customer update and private admin notification.
 // Removal-claimed emails always require an administrator's evidence review.
 return reply({accepted:true,case_linked:true,requires_admin_review:true},202);
});