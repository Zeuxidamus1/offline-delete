import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {parseSupportTicket,attachTicketContext} from "./support-ticket-policy.js";
const cors={"Access-Control-Allow-Origin":"null","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store"};
const reply=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{...cors,"Content-Type":"application/json"}});
const fields="id,user_id,legacy_case_id,subscription_case_id,category,subject,message,status,created_at,updated_at";
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 if(Deno.env.get("SUPABASE_URL")!=="__STAGING_PROJECT_URL__"||!Deno.env.get("STRIPE_SECRET_KEY")?.startsWith("sk_test_")||Deno.env.get("SUBSCRIPTION_LIVE_APPROVED")==="true")return reply({error:"Staging only"},503);
 const token=req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service||!token)return reply({error:"Sign in required"},401);
 if(Number(req.headers.get("content-length")||0)>6000)return reply({error:"Invalid request"},413);
 let body:any;try{const raw=await req.text();if(raw.length>6000)throw Error();body=JSON.parse(raw)}catch{return reply({error:"Invalid request"},400)}
 try{
  const auth=createClient(url,anon,{auth:{persistSession:false}});
  const {data:{user},error}=await auth.auth.getUser(token);
  if(error||!user||user.is_anonymous||!user.email_confirmed_at||!((user.id==="33abdba2-1d4a-4a06-bf4e-521c878007c8"&&user.email==="test.basic@example.com")||(user.id==="7f4eeec2-a95a-4d72-9b61-d08e4d5d7398"&&user.email==="test.plus@example.com")))return reply({error:"Confirmed account required"},401);
  const db=createClient(url,service,{auth:{persistSession:false}});
  const allow=await db.from("staging_phase2_allowed_users").select("user_id").eq("user_id",user.id).maybeSingle();
  if(allow.error||!allow.data)return reply({error:"Fictional account only"},403);
  async function profile(id:string){
   const r=await db.from("customer_profiles").select("user_id,customer_number").eq("user_id",id).maybeSingle();
   if(r.error||!r.data)throw Error("profile unavailable");return r.data;
  }
  async function decorate(ticket:any,p:any){
   const id=ticket.legacy_case_id||ticket.subscription_case_id;
   let c=null;
   if(id){
    const result=await db.from(ticket.legacy_case_id?"removal_cases":"subscription_cases")
     .select("id,user_id,case_number").eq("id",id).eq("user_id",ticket.user_id).maybeSingle();
    if(result.error||!result.data)throw Error("case unavailable");c=result.data;
   }
   const context=attachTicketContext(ticket,p,c);
   const {user_id,legacy_case_id,subscription_case_id,...safe}=context;
   return safe;
  }
  if(body.action==="create"){
   const p=await profile(user.id);
   let parsed;
   try{parsed=parseSupportTicket(body.ticket)}catch{return reply({error:"Invalid support ticket"},400)}
   const candidate={...parsed,user_id:user.id};
   // Verify case linkage before insert; the draft DB trigger repeats this atomically.
   await decorate(candidate,p);
   const {data,error}=await db.from("support_tickets").insert(candidate).select(fields).single();
   if(error||!data)return reply({error:"Ticket could not be created. Check the daily limit and case."},409);
   return reply({ticket:await decorate(data,p)},201);
  }
  if(body.action==="list"){
   const p=await profile(user.id);
   const {data,error}=await db.from("support_tickets").select(fields).eq("user_id",user.id).order("created_at",{ascending:false}).limit(30);
   if(error)return reply({error:"Tickets unavailable"},503);
   return reply({tickets:await Promise.all((data||[]).map(t=>decorate(t,p)))});
  }
  if(body.action==="thread"||body.action==="reply"){
   const id=body.ticket_id;
   if(typeof id!=="string"||!(/^[0-9a-f-]{36}$/i).test(id))return reply({error:"Invalid ticket"},400);
   const t=await db.from("support_tickets").select(fields).eq("id",id).eq("user_id",user.id).maybeSingle();
   if(t.error||!t.data)return reply({error:"Ticket unavailable"},404);
   if(body.action==="reply"){
    if(typeof body.message!=="string"||body.message.trim().length<5||body.message.trim().length>2000)return reply({error:"Invalid message"},400);
    const r=await db.rpc("staging_support_reply",{p_ticket:id,p_user:user.id,p_role:"customer",p_message:body.message});
    if(r.error)return reply({error:"Reply unavailable"},409);
   }
   const r=await db.from("staging_support_replies").select("author_role,message,created_at").eq("ticket_id",id).order("created_at",{ascending:true}).limit(50);
   if(r.error)return reply({error:"Thread unavailable"},503);
   return reply({replies:r.data||[]});
  }
  if(body.action==="case_options"){
   const r=await db.from("subscription_cases").select("id,case_number").eq("user_id",user.id).limit(30);
   if(r.error)return reply({error:"Case unavailable"},503);
   return reply({cases:r.data||[]});
  }
  return reply({error:"Invalid action"},400);
 }catch{return reply({error:"Support ticket operation unavailable"},503)}
});
