import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const headers={"Access-Control-Allow-Origin":"https://privacyducks.com",
 "Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info",
 "Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store",
 "Content-Type":"application/json"};
function response(body:unknown,status=200){return new Response(JSON.stringify(body),{status,headers});}
async function sameSecret(a:string,b:string){
 if(!a||!b||a.length!==b.length)return false;
 const encode=new TextEncoder(),digest=(text:string)=>crypto.subtle.digest("SHA-256",encode.encode(text));
 const [x,y]=await Promise.all([digest(a),digest(b)]);
 const first=new Uint8Array(x),second=new Uint8Array(y);let diff=0;
 for(let i=0;i<first.length;i++)diff|=first[i]^second[i];
 return diff===0;
}
const validAddress=(text:string)=>/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text)&&text.length<=254;
Deno.serve(async request=>{
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(request.method!=="POST")return response({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const publishable=Deno.env.get("SUPABASE_ANON_KEY");
 const authorization=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"")||"";
 if(!url||!service||!publishable||!authorization)return response({error:"Authorization required"},401);
 const system=await sameSecret(authorization,service);
 let userId:string|null=null;
 if(!system){
  const auth=createClient(url,publishable,{auth:{persistSession:false}});
  const {data:{user},error}=await auth.auth.getUser(authorization);
  if(error||!user||user.is_anonymous)return response({error:"Sign in required"},401);
  userId=user.id;
 }
 const db=createClient(url,service,{auth:{persistSession:false}});
 const from=Deno.env.get("PRIVACYDUCKS_ALERT_FROM")||"";
 const recipient=Deno.env.get("PRIVACYDUCKS_ALERT_TO")||"";
 const mailKey=Deno.env.get("RESEND_API_KEY")||"";
 if(!validAddress(from)||!validAddress(recipient)||!mailKey)
   return response({queued:true,email_configured:false,emails_sent:0});
 let query=db.from("admin_notifications")
  .select("id,user_id,case_id,case_number,event_type,title,created_at,email_attempts")
  .is("emailed_at",null).lt("email_attempts",3)
  .order("created_at",{ascending:true}).limit(10);
 if(!system)query=query.eq("user_id",userId!).in("event_type",["profile_submitted","profile_updated"]);
 const {data:items,error}=await query;
 if(error)return response({error:"Notifications unavailable"},500);
 let sent=0,failed=0;
 for(const item of items||[]){
   const {data:claimed,error:claimError}=await db.from("admin_notifications")
    .update({email_attempts:item.email_attempts+1}).eq("id",item.id)
    .eq("email_attempts",item.email_attempts).is("emailed_at",null).select("id").maybeSingle();
   if(claimError||!claimed)continue;
   let subject=item.event_type==="profile_updated"?"Privacyducks | Customer information updated":"Privacyducks | New information submitted";
   let body=item.event_type==="profile_updated"?"A customer has updated their information.\n\n":"A customer has submitted their profile.\n\n";
   if(item.event_type==="payment_confirmed"){
      const {data:paidCase}=await db.from("removal_cases")
       .select("case_number,price_cents,currency,service_type,payment_status,paid_at").eq("id",item.case_id).maybeSingle();
      if(!paidCase||paidCase.payment_status!=="paid")continue;
      subject="Privacyducks | Paid Case "+paidCase.case_number;
      const when=paidCase.paid_at?new Date(paidCase.paid_at):new Date(item.created_at);
      const local=when.toLocaleString("en-US",{timeZone:"America/Chicago",dateStyle:"medium",timeStyle:"short"});
      body="Payment confirmed\nCase: "+paidCase.case_number+"\nDate: "+local+
       " (Central Time)\nPackage: "+(paidCase.service_type==="basic_10"?"Basic Cleanup":"Legacy Managed Service")+
       "\nAmount: $"+(paidCase.price_cents/100).toFixed(2)+" USD\nStatus: Ready for review\n\n";
   }else if(item.event_type==="provider_response"){
      subject="Privacyducks | Provider Reply "+item.case_number;
      body="A provider has replied for case "+item.case_number+".\nReview is required before changing removal status.\n\n";
   }
   body+="Open your protected operations dashboard:\nhttps://privacyducks.com/admin.html\n";
   try {
      const sentRequest=await fetch("https://api.resend.com/emails",{
       method:"POST",headers:{"Authorization":"Bearer "+mailKey,"Content-Type":"application/json",
        "Idempotency-Key":"privacyducks-admin-alert-"+item.id},
       body:JSON.stringify({from,to:[recipient],subject,text:body})
      });
      if(!sentRequest.ok){failed++;continue;}
      const result=await sentRequest.json();
      if(!result?.id){failed++;continue;}
      const {error:updateError}=await db.from("admin_notifications")
       .update({emailed_at:new Date().toISOString()}).eq("id",item.id).is("emailed_at",null);
      if(updateError){failed++;continue;}
      sent++;
   }catch{failed++;}
 }
 return response({queued:false,email_configured:true,emails_sent:sent,failed});
});