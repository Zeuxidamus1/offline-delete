import {jwtVerify,createRemoteJWKSet} from "npm:jose@6.1.0";
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
// Google Cloud Pub/Sub authenticated push endpoint. No service account keys and
// no publicly accessible bearer secrets. Reject before touching the database.
const ENDPOINT="https://plapeurvvjezzdeoyxmu.supabase.co/functions/v1/gmail-pubsub-push";
const PUSH_SERVICE_ACCOUNT="privacyducks-gmail-push@privacyducks-mail-integration.iam.gserviceaccount.com";
const SUBSCRIPTION="projects/privacyducks-mail-integration/subscriptions/privacyducks-gmail-push";
const MAILBOX="support@privacyducks.com";
const jwks=createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const text=(body:string,status:number)=>new Response(body,{status,headers:{"Cache-Control":"no-store","Content-Type":"text/plain; charset=utf-8"}});
Deno.serve(async(request:Request)=>{
 if(request.method!=="POST")return text("Method not allowed",405);
 const rawToken=request.headers.get("authorization")||"";
 const token=rawToken.match(/^Bearer ([A-Za-z0-9._-]+)$/)?.[1];
 if(!token)return text("Unauthorized",401);
 try{
  const {payload}=await jwtVerify(token,jwks,{
   issuer:["accounts.google.com","https://accounts.google.com"],
   audience:ENDPOINT,algorithms:["RS256"]
  });
  if(payload.email!==PUSH_SERVICE_ACCOUNT||payload.email_verified!==true)
   return text("Unauthorized",401);
 }catch{return text("Unauthorized",401);}
 if(Number(request.headers.get("content-length")||0)>16000)return text("Payload too large",413);
 let body;
 try{
  const raw=await request.text();
  if(raw.length>16000)return text("Payload too large",413);
  body=JSON.parse(raw);
 }catch{return text("Bad payload",400);}
 if(!body||body.subscription!==SUBSCRIPTION||!body.message
   ||typeof body.message.messageId!=="string"||body.message.messageId.length>250
   ||typeof body.message.data!=="string"||body.message.data.length>8000)
  return text("Invalid envelope",400);
 let event;
 try{
  // Pub/Sub encodes the Gmail history notification as base64 JSON.
  event=JSON.parse(atob(body.message.data));
 }catch{return text("Invalid notification",400);}
 if(event.emailAddress!==MAILBOX||typeof event.historyId!=="string"
    ||!/^[0-9]{1,24}$/.test(event.historyId))
  return text("Invalid mailbox",400);
 const project=Deno.env.get("SUPABASE_URL");
 const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!project||!service)return text("Unavailable",503);
 const db=createClient(project,service,{auth:{persistSession:false}});
 const {error}=await db.from("gmail_push_events").insert({
   pubsub_message_id:body.message.messageId,mailbox_email:MAILBOX,
   history_id:event.historyId
 });
 if(error&&error.code!=="23505")return text("Unavailable",503);
 return new Response(null,{status:204,headers:{"Cache-Control":"no-store"}});
});
