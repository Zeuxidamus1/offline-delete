import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {parseCustomRemovalLink} from "../_shared/custom-removal-link-policy.js";
// Replacement for the browser-callable SECURITY DEFINER custom-link RPC.
// Never fetches a listing or submits a provider opt-out.
const cors={
 "Access-Control-Allow-Origin":"https://privacyducks.com",
 "Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info",
 "Access-Control-Allow-Methods":"POST,OPTIONS"
};
const reply=(value:unknown,status=200)=>new Response(JSON.stringify(value),{
 status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}
});
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 if(Number(req.headers.get("content-length")||0)>4096)
   return reply({error:"Invalid request"},413);
 const token=req.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 if(!token)return reply({error:"Sign in required"},401);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),
       service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service)return reply({error:"Service unavailable"},503);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error:authError}=await auth.auth.getUser(token);
 if(authError||!user||user.is_anonymous)return reply({error:"Sign in required"},401);
 let parsed;
 try {parsed=parseCustomRemovalLink(await req.json());}
 catch {return reply({error:"Invalid listing details"},400);}
 // Caller identity comes from a verified JWT, never user supplied JSON.
 const db=createClient(url,service,{auth:{persistSession:false}});
 const {data,error}=await db.rpc("submit_custom_removal_link_service",{
   p_user_id:user.id,p_case_id:parsed.caseId,p_listing_url:parsed.listingUrl,
   p_site_name:parsed.siteName,p_customer_note:parsed.customerNote
 });
 if(error)return reply({error:"This link could not be added. Check your active, paid authorization and link limit."},409);
 return reply({accepted:true,request_id:data,status:"review_needed"});
});
