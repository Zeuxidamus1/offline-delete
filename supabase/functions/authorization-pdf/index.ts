import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {renderAuthorizationPdf} from "../_shared/authorization-pdf.js";
const headers={"Access-Control-Allow-Origin":"https://privacyducks.com","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store"};
const reply=(error:string,status:number)=>new Response(JSON.stringify({error}),{status,headers:{...headers,"Content-Type":"application/json"}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply("Method not allowed",405);
 if(Deno.env.get("AUTHORIZATION_PDF_ENABLED")!=="true")return reply("Authorization export unavailable",503);
 const token=req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),stripe=Deno.env.get("STRIPE_SECRET_KEY");
 if(!url||!anon||!service||!stripe||!token)return reply("Sign in required",401);
 if(Number(req.headers.get("content-length")||0)>1024)return reply("Invalid request",413);
 let body:any;try{const raw=await req.text();if(raw.length>1024)throw Error();body=JSON.parse(raw)}catch{return reply("Invalid request",400)}
 if(typeof body?.case_id!=="string"||!uuid.test(body.case_id)||body.provider!=="peoplesearchusa")return reply("Invalid request",400);
 try{
  const auth=createClient(url,anon,{auth:{persistSession:false}});
  const {data:{user},error}=await auth.auth.getUser(token);
  if(error||!user||user.is_anonymous)return reply("Sign in required",401);
  const db=createClient(url,service,{auth:{persistSession:false}});
  const {data:c,error:ce}=await db.from("subscription_cases").select("id,user_id,membership_id,authorization_id,status")
   .eq("id",body.case_id).eq("user_id",user.id).eq("status","active").maybeSingle();
  if(ce||!c)return reply("Active authorized case unavailable",404);
  const [ar,mr,pr]=await Promise.all([
   db.from("subscription_authorizations").select("id,user_id,membership_id,signed_name,consent_text,version,signed_at,revoked_at,plan_code")
    .eq("id",c.authorization_id).eq("user_id",user.id).is("revoked_at",null).maybeSingle(),
   db.from("customer_memberships").select("id,user_id,plan_code,status,stripe_subscription_id,stripe_customer_id,current_period_end")
    .eq("id",c.membership_id).eq("user_id",user.id).eq("status","active").maybeSingle(),
   db.from("customer_profiles").select("consent_to_search").eq("user_id",user.id).maybeSingle()
  ]);
  const a=ar.data,m=mr.data;
  if(ar.error||mr.error||pr.error||!a||!m||!pr.data?.consent_to_search||
   a.membership_id!==m.id||a.plan_code!==m.plan_code||!m.stripe_subscription_id||
   !Number.isFinite(Date.parse(m.current_period_end||""))||Date.parse(m.current_period_end)<=Date.now())return reply("Active paid authorization required",403);
  // Read-only Stripe verification; never creates payment, cancellation or refund.
  const s=await fetch("https://api.stripe.com/v1/subscriptions/"+encodeURIComponent(m.stripe_subscription_id)+"?expand%5B%5D=latest_invoice",
   {headers:{Authorization:"Bearer "+stripe},signal:AbortSignal.timeout(8000)});
  if(!s.ok)return reply("Membership verification unavailable",503);
  const sub=await s.json();
  if(sub.status!=="active"||sub.customer!==m.stripe_customer_id||sub.metadata?.user_id!==user.id||
   sub.latest_invoice?.paid!==true||sub.latest_invoice?.status!=="paid")return reply("Active paid authorization required",403);
  const check=await db.from("subscription_authorizations").select("id").eq("id",a.id).eq("user_id",user.id).is("revoked_at",null).maybeSingle();
  const latest=await db.from("customer_profiles").select("consent_to_search").eq("user_id",user.id).maybeSingle();
  if(check.error||!check.data||latest.error||!latest.data?.consent_to_search)return reply("Authorization no longer available",403);
  const pdf=renderAuthorizationPdf({authorization:a,caseRecord:c,verifiedUserId:user.id,provider:body.provider});
  return new Response(pdf,{headers:{...headers,"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="privacyducks-authorization.pdf"',"X-Content-Type-Options":"nosniff"}});
 }catch{return reply("Authorization export unavailable",503)}
});
