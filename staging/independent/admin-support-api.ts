// Staging-only operator support interface. Separate diagnostic token, no live mail.
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async req=>{
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),key=Deno.env.get("STRIPE_SECRET_KEY")||"";
 if(url!=="__STAGING_PROJECT_URL__"||!service||!key.startsWith("sk_test_")||Deno.env.get("SUBSCRIPTION_LIVE_APPROVED")==="true")return reply({error:"Staging only"},503);
 const expected=Deno.env.get("STAGING_BILLING_CHECK_TOKEN")||"",supplied=req.headers.get("x-staging-check-token")||"";
 if(expected.length<32||expected.length>256||supplied.length<32||supplied.length>256)return reply({error:"Unauthorized"},403);
 const dig=async(s:string)=>new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));
 const [a,b]=await Promise.all([dig(expected),dig(supplied)]);let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];if(diff)return reply({error:"Unauthorized"},403);
 try{
 const raw=await req.text();if(raw.length>3000)return reply({error:"Invalid request"},413);
 const x=JSON.parse(raw),db=createClient(url,service,{auth:{persistSession:false}});
 const allowed=await db.from("staging_phase2_allowed_users").select("user_id").limit(2);
 if(allowed.error||allowed.data?.length!==1)return reply({error:"Fixture unavailable"},503);
 const u=allowed.data[0].user_id;
 if(x.action==="list"){
  const [t,p]=await Promise.all([db.from("support_tickets").select("id,category,subject,message,status,created_at,subscription_cases(case_number)").eq("user_id",u).order("created_at",{ascending:false}).limit(30),db.from("customer_profiles").select("customer_number").eq("user_id",u).maybeSingle()]);
  if(t.error||p.error)return reply({error:"Queue unavailable"},503);
  return reply({sandbox:true,tickets:(t.data||[]).map((r:any)=>({...r,customer_number:p.data?.customer_number??null,case_number:r.subscription_cases?.case_number??null,subscription_cases:undefined}))});
 }
 if(!["reply","thread","close"].includes(x.action)||typeof x.ticket_id!=="string"||!(/^[0-9a-f-]{36}$/i).test(x.ticket_id))return reply({error:"Invalid action"},400);
 const t=await db.from("support_tickets").select("id,status").eq("id",x.ticket_id).eq("user_id",u).maybeSingle();
 if(t.error||!t.data)return reply({error:"Ticket unavailable"},404);
 if(x.action==="reply"){
  if(typeof x.message!=="string"||x.message.trim().length<5||x.message.trim().length>2000)return reply({error:"Invalid message"},400);
  const r=await db.rpc("staging_support_reply",{p_ticket:x.ticket_id,p_user:null,p_role:"operator",p_message:x.message});
  if(r.error)return reply({error:"Reply unavailable"},409);
 }
 if(x.action==="close"){
  const r=await db.from("support_tickets").update({status:"closed",updated_at:new Date().toISOString()}).eq("id",x.ticket_id).eq("user_id",u);
  if(r.error)return reply({error:"Close unavailable"},409);
  return reply({closed:true,sandbox:true});
 }
 const r=await db.from("staging_support_replies").select("author_role,message,created_at").eq("ticket_id",x.ticket_id).order("created_at",{ascending:true}).limit(50);
 return r.error?reply({error:"Thread unavailable"},503):reply({sandbox:true,replies:r.data||[]});
 }catch{return reply({error:"Support unavailable"},503)}
});
