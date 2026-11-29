import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {EXPECTED_MAILBOX,randomUrlSafe,hexSha256,pkceChallenge,safeGoogleAuthUrl} from "../_shared/gmail-oauth.js";
const cors={"Access-Control-Allow-Origin":"https://privacyducks.com",
"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info",
"Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store"};
const respond=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(request:Request)=>{
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(request.method!=="POST")return respond({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),
       service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const clientId=Deno.env.get("GOOGLE_GMAIL_CLIENT_ID")||"";
 const clientSecret=Deno.env.get("GOOGLE_GMAIL_CLIENT_SECRET")||"";
 const token=request.headers.get("authorization")?.replace(/^Bearer\\s+/i,"")||"";
 if(!url||!anon||!service||!token)return respond({error:"Sign in required"},401);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error}=await auth.auth.getUser(token);
 if(error||!user||user.is_anonymous)return respond({error:"Sign in required"},401);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const {data:admin,error:adminErr}=await db.from("case_administrators")
  .select("user_id").eq("user_id",user.id).maybeSingle();
 if(adminErr||!admin)return respond({error:"Administrator access required"},403);
 let body:{action?:string};
 try{body=await request.json()}catch{return respond({error:"Invalid request"},400);}
 if(body.action==="status"){
   const {data:connection,error:readErr}=await db.from("gmail_connections")
    .select("account_email,connected_at,watch_expires_at").eq("account_email",EXPECTED_MAILBOX).maybeSingle();
   if(readErr)return respond({error:"Connection status unavailable"},500);
   return respond({connected:!!connection,email:connection?.account_email||null,
     connected_at:connection?.connected_at||null,watch_expires_at:connection?.watch_expires_at||null});
 }
 if(body.action!=="start")return respond({error:"Unsupported operation"},400);
 if(!clientId.endsWith(".apps.googleusercontent.com")||clientSecret.length<16)
   return respond({error:"Google OAuth credentials are not configured correctly in Supabase."},503);
 const state=randomUrlSafe(32),verifier=randomUrlSafe(48);
 const {error:insertError}=await db.from("gmail_oauth_states").insert({
   state_digest:await hexSha256(state),admin_user_id:user.id,code_verifier:verifier,
   expires_at:new Date(Date.now()+10*60*1000).toISOString()
 });
 if(insertError)return respond({error:"Could not begin secure authorization"},500);
 return respond({authorization_url:safeGoogleAuthUrl(clientId,state,await pkceChallenge(verifier))});
});
