import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import Stripe from "npm:stripe@23.4.0";
import {DomainError} from "./domain.mjs";
export const env=(key:string)=>Deno.env.get(key)||"";
export function clients(){
 const url=env("SUPABASE_URL"),key=env("SUPABASE_ANON_KEY"),service=env("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key||!service)throw new DomainError("Server configuration missing",503);
 return {auth:createClient(url,key,{auth:{persistSession:false}}),db:createClient(url,service,{auth:{persistSession:false}})};
}
export function stripeClient(){
 const key=env("STUDIO_STRIPE_TEST_KEY");
 if(env("STUDIO_PAYMENTS_ENABLED")!=="true"||!(/^(rk|sk)_test_/.test(key))||!env("STUDIO_STRIPE_WEBHOOK_SECRET"))throw new DomainError("Sandbox payment configuration is not available",503);
 return new Stripe(key,{apiVersion:"2026-12-16.endive",httpClient:Stripe.createFetchHttpClient()});
}
export const fail=(error:any)=>{if(error)throw new DomainError("Database operation failed",503)};
export async function authUser(req:Request,auth:any,db:any){
 const token=req.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 if(!token)throw new DomainError("Sign in required",401);
 const {data:{user},error}=await auth.auth.getUser(token);
 if(error||!user||user.is_anonymous||!user.email_confirmed_at)throw new DomainError("Confirmed account required",401);
 const allowed=await db.from("studio_access").select("role").eq("user_id",user.id).maybeSingle();fail(allowed.error);
 if(!allowed.data)throw new DomainError("This account is not invited to the isolated staging application",403);
 if(allowed.data.role==="admin"){let assurance="";try{assurance=JSON.parse(atob(token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))).aal}catch{}if(assurance!=="aal2")throw new DomainError("Administrator MFA required",403)}
 return {id:user.id,email:user.email,role:allowed.data.role};
}
export async function rate(db:any,key:string,max:number,seconds:number){const r=await db.rpc("studio_rate_limit",{p_key:key,p_max:max,p_seconds:seconds});fail(r.error);if(!r.data)throw new DomainError("Too many requests",429)}
export async function getProject(db:any,id:string,user?:any){let q=db.from("studio_projects").select("*").eq("id",id);if(user&&user.role!=="admin")q=q.eq("owner_id",user.id);const r=await q.maybeSingle();fail(r.error);if(!r.data)throw new DomainError("Project not found",404);return r.data}
export async function save(db:any,row:any,p:any){const r=await db.from("studio_projects").update({payload:p,version:row.version+1,updated_at:new Date().toISOString()}).eq("id",row.id).eq("version",row.version).select("id").maybeSingle();fail(r.error);if(!r.data)throw new DomainError("Project changed; retry the action",409)}
export const response=(body:any,status=200,origin="")=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...(origin?{"Access-Control-Allow-Origin":origin,"Vary":"Origin","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS"}:{})}});
