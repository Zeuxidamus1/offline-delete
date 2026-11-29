import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {EXPECTED_MAILBOX,randomUrlSafe,hexSha256,pkceChallenge,safeGoogleAuthUrl,GMAIL_TOPIC,decryptRefreshToken} from "../_shared/gmail-oauth.js";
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
 const token=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"")||"";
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
   const [connectionResult,pendingResult,linkedResult]=await Promise.all([
     db.from("gmail_connections")
      .select("account_email,connected_at,watch_expires_at,watch_renewed_at,last_sync_at,last_error_code")
      .eq("account_email",EXPECTED_MAILBOX).maybeSingle(),
     db.from("gmail_push_events").select("id",{head:true,count:"exact"}).is("processed_at",null),
     db.from("gmail_message_ingest").select("gmail_message_id",{head:true,count:"exact"})
       .eq("disposition","linked_for_review")
   ]);
   if(connectionResult.error||pendingResult.error||linkedResult.error)
     return respond({error:"Connection status unavailable"},500);
   const connection=connectionResult.data;
   return respond({connected:!!connection,email:connection?.account_email||null,
     connected_at:connection?.connected_at||null,
     watch_expires_at:connection?.watch_expires_at||null,
     watch_renewed_at:connection?.watch_renewed_at||null,
     last_sync_at:connection?.last_sync_at||null,
     last_error_code:connection?.last_error_code||null,
     pending_notifications:pendingResult.count??0,
     case_replies_linked:linkedResult.count??0});
 }
 if(body.action==="activate_watch"){
   if(!clientId.endsWith(".apps.googleusercontent.com")||clientSecret.length<16)
     return respond({error:"Google OAuth credentials are incomplete."},503);
   const {data:connection,error:connectionErr}=await db.from("gmail_connections")
     .select("refresh_token_ciphertext,refresh_token_iv,last_history_id")
     .eq("account_email",EXPECTED_MAILBOX).maybeSingle();
   if(connectionErr||!connection)return respond({error:"Connect the Gmail mailbox first."},409);
   let refreshToken:string;
   try{
     refreshToken=await decryptRefreshToken(
       connection.refresh_token_ciphertext,connection.refresh_token_iv,clientSecret);
   }catch{return respond({error:"Could not unlock Gmail authorization. Reconnect Gmail."},503);}
   try{
     const tokens=await fetch("https://oauth2.googleapis.com/token",{
       method:"POST",
       headers:{"Content-Type":"application/x-www-form-urlencoded"},
       body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,
         refresh_token:refreshToken,grant_type:"refresh_token"}).toString(),
       signal:AbortSignal.timeout(12000)
     });
     if(!tokens.ok)return respond({error:"Gmail authorization expired or was revoked. Reconnect Gmail."},502);
     const granted=await tokens.json();
     const accessToken=String(granted.access_token||"");
     if(!accessToken)return respond({error:"Gmail did not return an access token."},502);
     // Monitor messages newly placed in the inbox. Contents are not stored until
     // their case association can be independently checked in case-mail-inbound.
     const watching=await fetch("https://gmail.googleapis.com/gmail/v1/users/me/watch",{
       method:"POST",
       headers:{"Authorization":"Bearer "+accessToken,"Content-Type":"application/json"},
       body:JSON.stringify({topicName:GMAIL_TOPIC,labelIds:["INBOX"],labelFilterBehavior:"INCLUDE"}),
       signal:AbortSignal.timeout(12000)
     });
     if(!watching.ok){
       // Do not expose Gmail's response body, since it may contain private account details.
       return respond({error:"Gmail watch could not be started (Google HTTP "+watching.status+"). Check Pub/Sub topic permissions."},502);
     }
     const result=await watching.json();
     const historyId=String(result.historyId||""),expirationMs=Number(result.expiration);
     if(!/^[0-9]{1,24}$/.test(historyId)||!Number.isFinite(expirationMs)||
       expirationMs<=Date.now()+60*1000)
       return respond({error:"Gmail returned an invalid watch confirmation."},502);
     const updates:{watch_history_id:string;watch_expires_at:string;
       updated_at:string;last_history_id?:string}={
       watch_history_id:historyId,watch_expires_at:new Date(expirationMs).toISOString(),
       updated_at:new Date().toISOString()
     };
     if(!connection.last_history_id)updates.last_history_id=historyId;
     const {error:saveErr}=await db.from("gmail_connections")
       .update(updates).eq("account_email",EXPECTED_MAILBOX);
     if(saveErr)return respond({error:"Gmail watch started but saving its status failed. Retry."},503);
     return respond({watch_started:true,watch_expires_at:updates.watch_expires_at});
   }catch{return respond({error:"Could not reach Google's Gmail API. Try again."},502);}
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
