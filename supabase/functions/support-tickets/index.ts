import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {parseSupportTicket,attachTicketContext} from "../_shared/support-ticket-policy.js";
const cors={"Access-Control-Allow-Origin":"https://privacyducks.com","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store"};
const reply=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{...cors,"Content-Type":"application/json"}});
const fields="id,user_id,legacy_case_id,subscription_case_id,category,subject,message,status,created_at,updated_at";
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 if(Deno.env.get("SUPPORT_TICKETS_ENABLED")!=="true")return reply({error:"Support ticket intake unavailable"},503);
 const token=req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service||!token)return reply({error:"Sign in required"},401);
 if(Number(req.headers.get("content-length")||0)>6000)return reply({error:"Invalid request"},413);
 let body:any;try{const raw=await req.text();if(raw.length>6000)throw Error();body=JSON.parse(raw)}catch{return reply({error:"Invalid request"},400)}
 try{
  const auth=createClient(url,anon,{auth:{persistSession:false}});
  const {data:{user},error}=await auth.auth.getUser(token);
  if(error||!user||user.is_anonymous||!user.email_confirmed_at)return reply({error:"Confirmed account required"},401);
  const db=createClient(url,service,{auth:{persistSession:false}});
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
  if(body.action==="admin_list"){
   const {data:admin,error}=await db.from("case_administrators").select("user_id").eq("user_id",user.id).maybeSingle();
   if(error||!admin)return reply({error:"Administrator access required"},403);
   const {data,error:listError}=await db.from("support_tickets").select(fields).order("created_at",{ascending:false}).limit(30);
   if(listError)return reply({error:"Tickets unavailable"},503);
   return reply({tickets:await Promise.all((data||[]).map(async t=>decorate(t,await profile(t.user_id))))});
  }
  return reply({error:"Invalid action"},400);
 }catch{return reply({error:"Support ticket operation unavailable"},503)}
});
