import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const cors={"Access-Control-Allow-Origin":"https://privacyducks.com","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS"};
const respond=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const validEmail=(v:string)=>v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
async function equalSecret(a:string,b:string){
 if(!a||!b||a.length!==b.length)return false;
 const enc=new TextEncoder(),digest=async(s:string)=>new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(s)));
 const [x,y]=await Promise.all([digest(a),digest(b)]);
 let mismatch=0;for(let i=0;i<x.length;i++)mismatch|=x[i]^y[i];
 return mismatch===0;
}
const messages:Record<string,[string,string]>={
 subscription_active:["Your Privacyducks subscription is active","Your payment has been verified, and your monthly subscription is active. You can view your current plan and authorization steps in your account."],
 subscription_cancel_scheduled:["Your Privacyducks subscription cancellation is scheduled","Future renewals have been stopped. Your subscription is scheduled to end after the current paid period. View your account for the current status and see the Refund Policy for eligibility."],
 subscription_canceled:["Your Privacyducks subscription has ended","Your monthly subscription is canceled. This notification does not confirm that any refund has been issued. See your account for refund status."],
 payment_failed:["Action needed: Privacyducks payment","Your subscription payment was unsuccessful or the account is past due. Verify your billing information from your Privacyducks account. No removal completion is implied."],
 refund_processing:["Your Privacyducks refund is processing","Our payment processor reports that your refund is pending. You can check its current status in your account."],
 refund_succeeded:["Your Privacyducks refund was confirmed","Stripe reports that your eligible refund succeeded. Your bank may take additional time to post the credit."],
 refund_review_required:["Your Privacyducks refund needs review","We have recorded a refund request that requires support review. This message is not a refund confirmation. Contact support@privacyducks.com if you need help."]
};
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return respond({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const anon=Deno.env.get("SUPABASE_ANON_KEY");
 const token=req.headers.get("authorization")?.replace(/^Bearer\s+/i,"")||"";
 if(!url||!service||!anon||!token)return respond({error:"Authorization required"},401);
 const system=await equalSecret(token,service);
 const db=createClient(url,service,{auth:{persistSession:false}});
 if(!system){
  const client=createClient(url,anon,{auth:{persistSession:false}});
  const {data:{user},error}=await client.auth.getUser(token);
  if(error||!user||user.is_anonymous)return respond({error:"Authentication required"},401);
  const {data:admin,error:roleError}=await db.from("case_administrators")
   .select("user_id").eq("user_id",user.id).maybeSingle();
  if(roleError||!admin)return respond({error:"Administrator access required"},403);
 }
 const mailKey=Deno.env.get("RESEND_API_KEY")||"";
 const from=Deno.env.get("PRIVACYDUCKS_ALERT_FROM")||"";
 const adminTo=Deno.env.get("PRIVACYDUCKS_ALERT_TO")||"";
 if(!mailKey||!validEmail(from))return respond({configured:false,sent:0,queued:true});
 const {data:items,error:listError}=await db.from("billing_notification_outbox")
   .select("id,user_id,recipient_role,event_type,reference_id,attempts")
   .is("sent_at",null).lt("attempts",3).order("created_at",{ascending:true}).limit(12);
 if(listError)return respond({error:"Unable to inspect notification queue"},503);
 let sent=0,failed=0,skipped=0;
 for(const item of items||[]){
  const to=item.recipient_role==="admin"?adminTo:
   (await db.auth.admin.getUserById(item.user_id)).data?.user?.email||"";
  if(!validEmail(to)){skipped++;continue;}
  const {data:claim,error:claimError}=await db.from("billing_notification_outbox")
   .update({attempts:item.attempts+1}).eq("id",item.id).eq("attempts",item.attempts)
   .is("sent_at",null).select("id").maybeSingle();
  if(claimError||!claim)continue;
  const pair=messages[item.event_type];
  const subject=item.recipient_role==="admin"?
   "Privacyducks operations: refund needs review":pair?.[0]||"Privacyducks account update";
  const content=item.recipient_role==="admin"?
   "A subscription refund requires review in the secure administrator dashboard. No payment status has been changed by this alert.\n\nhttps://privacyducks.com/admin.html":
   (pair?.[1]||"A billing event occurred.")+
   "\n\nAccount: https://privacyducks.com/managed.html"+
   "\nRefund Policy: https://privacyducks.com/refund-policy.html"+
   "\nSupport: support@privacyducks.com";
  try{
   const res=await fetch("https://api.resend.com/emails",{method:"POST",
    headers:{Authorization:"Bearer "+mailKey,"Content-Type":"application/json",
     "Idempotency-Key":"pd-billing-"+item.id},
    body:JSON.stringify({from,to:[to],subject,text:content})});
   if(!res.ok){failed++;continue;}
   const result=await res.json();
   if(!result?.id){failed++;continue;}
   const {error:saveError}=await db.from("billing_notification_outbox")
    .update({sent_at:new Date().toISOString(),last_error_code:null})
    .eq("id",item.id).is("sent_at",null);
   if(saveError){failed++;continue;}
   sent++;
  }catch{failed++;}
 }
 return respond({configured:true,sent,failed,skipped,processed:(items||[]).length});
});
