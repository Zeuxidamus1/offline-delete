// STAGING ONLY. Read-only administrator notification viewer. No external delivery.
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const project="__STAGING_PROJECT_URL__";
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
async function equal(a:string,b:string){
 const enc=new TextEncoder();
 const [x,y]=await Promise.all([crypto.subtle.digest("SHA-256",enc.encode(a)),crypto.subtle.digest("SHA-256",enc.encode(b))]);
 const u=new Uint8Array(x),v=new Uint8Array(y);let d=0;for(let i=0;i<u.length;i++)d|=u[i]^v[i];return d===0;
}
Deno.serve(async req=>{
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),key=Deno.env.get("STRIPE_SECRET_KEY")||"";
 if(url!==project||!service||!key.startsWith("sk_test_")||Deno.env.get("SUBSCRIPTION_LIVE_APPROVED")==="true")return reply({error:"Staging only"},503);
 const expected=Deno.env.get("STAGING_BILLING_CHECK_TOKEN")||"",supplied=req.headers.get("x-staging-check-token")||"";
 if(expected.length<32||expected.length>256||supplied.length<32||supplied.length>256||!await equal(expected,supplied))return reply({error:"Staging diagnostic authorization required"},403);
 try{
 const db=createClient(url,service,{auth:{persistSession:false}});
 const q=await db.from("staging_phase2_admin_notifications").select("event_type,status,created_at,subscription_cases(case_number,status)").order("created_at",{ascending:false}).limit(25);
 if(q.error)return reply({error:"Queue unavailable"},503);
 return reply({sandbox:true,delivery:"queue_only_no_email",notifications:(q.data||[]).map((x:any)=>({event_type:x.event_type,status:x.status,created_at:x.created_at,case_number:x.subscription_cases?.case_number??null,case_status:x.subscription_cases?.status??null}))});
 }catch{return reply({error:"Queue unavailable"},503)}
});
