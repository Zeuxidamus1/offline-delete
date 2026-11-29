import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {GMAIL_REDIRECT_URI,EXPECTED_MAILBOX,GMAIL_SCOPE,hexSha256,encryptRefreshToken} from "../_shared/gmail-oauth.js";
// Google redirects here only after an admin has initiated a 10-minute one-time state-bound flow.
// The callback never logs authorization codes, tokens, or errors containing credentials.
const allowedReturn="https://privacyducks.com/admin.html";
const bounce=(status:string)=>new Response(null,{status:303,headers:{
 "Location":allowedReturn+"?gmail="+status,"Cache-Control":"no-store",
 "Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"
}});
Deno.serve(async(request:Request)=>{
 if(request.method!=="GET")return new Response("Method not allowed",{status:405});
 const url=new URL(request.url);
 const code=url.searchParams.get("code")||"",state=url.searchParams.get("state")||"";
 const oauthError=url.searchParams.has("error");
 if(!/^[A-Za-z0-9_-]{43,128}$/.test(state))return bounce("error");
 if((!code&&!oauthError)||code.length>4096)return bounce("error");
 const project=Deno.env.get("SUPABASE_URL"),
   key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
   clientId=Deno.env.get("GOOGLE_GMAIL_CLIENT_ID"),
   clientSecret=Deno.env.get("GOOGLE_GMAIL_CLIENT_SECRET");
 if(!project||!key||!clientId||!clientSecret)return bounce("error");
 const db=createClient(project,key,{auth:{persistSession:false}});
 const {data:flow,error:flowError}=await db.from("gmail_oauth_states")
    .delete().eq("state_digest",await hexSha256(state))
    .gt("expires_at",new Date().toISOString())
    .select("admin_user_id,code_verifier").maybeSingle();
 if(flowError||!flow)return bounce("expired");
 if(oauthError)return bounce("denied");
 const {data:admin}=await db.from("case_administrators").select("user_id")
    .eq("user_id",flow.admin_user_id).maybeSingle();
 if(!admin)return bounce("error");
 try{
  const tokenBody=new URLSearchParams({
    code,client_id:clientId,client_secret:clientSecret,
    redirect_uri:GMAIL_REDIRECT_URI,grant_type:"authorization_code",
    code_verifier:flow.code_verifier
  });
  const exchange=await fetch("https://oauth2.googleapis.com/token",{
    method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},
    body:tokenBody.toString(),signal:AbortSignal.timeout(12000)
  });
  if(!exchange.ok)return bounce("error");
  const token=await exchange.json();
  const accessToken=String(token.access_token||"");
  const refreshToken=String(token.refresh_token||"");
  const granted=String(token.scope||"").split(/\\s+/);
  if(!accessToken||!refreshToken||!granted.includes(GMAIL_SCOPE))return bounce("error");
  const profileRes=await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile",{
    headers:{"Authorization":"Bearer "+accessToken},signal:AbortSignal.timeout(12000)
  });
  if(!profileRes.ok)return bounce("error");
  const profile=await profileRes.json();
  if(String(profile.emailAddress||"").toLowerCase()!==EXPECTED_MAILBOX)return bounce("wrongaccount");
  const encrypted=await encryptRefreshToken(refreshToken,clientSecret);
  const now=new Date().toISOString();
  const {error:saveError}=await db.from("gmail_connections").upsert({
    account_email:EXPECTED_MAILBOX,
    refresh_token_ciphertext:encrypted.ciphertext,
    refresh_token_iv:encrypted.iv,
    authorized_scope:GMAIL_SCOPE,connected_by:flow.admin_user_id,
    connected_at:now,updated_at:now,watch_history_id:null,watch_expires_at:null,
    last_history_id:null
  },{onConflict:"account_email"});
  if(saveError)return bounce("error");
  return bounce("connected");
 }catch{
  return bounce("error");
 }
});
