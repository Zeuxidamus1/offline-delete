// STAGING ONLY. Runtime project URL substituted at deployment.
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {renderAuthorizationPdf} from "./staging-pdf.js";
const project="__STAGING_PROJECT_URL__";
const consent="I authorize Privacyducks to locate public listings associated with my submitted personal information and submit eligible opt-out requests on my behalf under my selected monthly plan. I understand that websites may require my own verification, that removals cannot be guaranteed, that I may revoke future authorization, and that signing does not by itself create a paid subscription.";
const headers={"Access-Control-Allow-Origin":"null","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"GET,POST,OPTIONS","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...headers,"Content-Type":"application/json"}});
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(!["GET","POST"].includes(req.method))return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),key=Deno.env.get("STRIPE_SECRET_KEY")||"";
 if(url!==project||!anon||!service||!key.startsWith("sk_test_")||Deno.env.get("SUBSCRIPTION_LIVE_APPROVED")==="true"||Deno.env.get("SUBSCRIPTION_CHECKOUT_ENABLED")==="true")return reply({error:"Staging only"},503);
 const token=req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
 if(!token)return reply({error:"Sign in required"},401);
 try{
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error:authErr}=await auth.auth.getUser(token);
 if(authErr||!user||user.is_anonymous||!user.email_confirmed_at||!((user.id==="33abdba2-1d4a-4a06-bf4e-521c878007c8"&&user.email==="test.basic@example.com")||(user.id==="7f4eeec2-a95a-4d72-9b61-d08e4d5d7398"&&user.email==="test.plus@example.com")))return reply({error:"Fictional test account required"},403);
 const plan=user.id==="7f4eeec2-a95a-4d72-9b61-d08e4d5d7398"?"plus_monthly":"basic_monthly";
 const db=createClient(url,service,{auth:{persistSession:false}});
 const allow=await db.from("staging_phase2_allowed_users").select("user_id").eq("user_id",user.id).maybeSingle();
 if(allow.error||!allow.data)return reply({error:"Fictional test account required"},403);
 const {data:m,error:me}=await db.from("customer_memberships").select("id,user_id,plan_code,status,stripe_subscription_id,stripe_customer_id,current_period_end").eq("user_id",user.id).eq("plan_code",plan).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(1).maybeSingle();
 if(me)return reply({error:"Membership history unavailable"},503);
 if(!m)return reply({error:"Fictional membership history required"},403);
 const serviceEligible=m.status==="active"&&Number.isFinite(Date.parse(m.current_period_end||""))&&Date.parse(m.current_period_end)>Date.now()&&!!m.stripe_subscription_id&&!!m.stripe_customer_id;
 const [ar,cr]=await Promise.all([db.from("subscription_authorizations").select("id,user_id,membership_id,plan_code,signed_name,version,consent_text,signed_at,revoked_at").eq("membership_id",m.id).eq("user_id",user.id).maybeSingle(),db.from("subscription_cases").select("id,user_id,membership_id,authorization_id,case_number,status").eq("membership_id",m.id).eq("user_id",user.id).maybeSingle()]);
 if(ar.error||cr.error)return reply({error:"Case unavailable"},503);
 if(req.method==="GET"){
  const tasks=cr.data?await db.from("subscription_site_tasks").select("site_slug,status").eq("case_id",cr.data.id).eq("user_id",user.id):{data:[],error:null};
  if(tasks.error)return reply({error:"Tasks unavailable"},503);
  const refunds=await db.from("subscription_refund_requests").select("eligibility,status,charge_timestamp,requested_at,updated_at").eq("user_id",user.id).order("requested_at",{ascending:false}).limit(100);
  if(refunds.error)return reply({error:"Billing history unavailable"},503);
  const history=await db.from("subscription_cases").select("case_number,status,created_at").eq("user_id",user.id).order("created_at",{ascending:false}).limit(100);
  if(history.error)return reply({error:"Case history unavailable"},503);
  const names:Record<string,string>={"fixture-alpha":"Fictional Directory Alpha","fixture-beta":"Fictional Directory Beta"};
  return reply({sandbox:true,plan:plan==="plus_monthly"?"Plus Monthly":"Basic Monthly",membership_status:m.status,service_eligible:serviceEligible,resubscribe_eligible:plan==="plus_monthly"&&m.status==="canceled",case_history:history.data||[],refund_history:refunds.data||[],renewal:m.current_period_end,consent_version:"subscription-removal-v1",consent_text:consent,authorized:!!ar.data&&!ar.data.revoked_at,case_number:cr.data?.case_number??null,case_status:cr.data?.status??null,tasks:(tasks.data||[]).map((t:any)=>({provider:names[t.site_slug]||"Synthetic fixture",status:t.status})),pdf_available:serviceEligible&&!!ar.data&&!ar.data.revoked_at&&!!cr.data&&["awaiting_review","active"].includes(cr.data.status)});
 }
 if(Number(req.headers.get("content-length")||0)>2048)return reply({error:"Invalid request"},413);
 const raw=await req.text();if(raw.length>2048)return reply({error:"Invalid request"},413);
 let body:any;try{body=JSON.parse(raw)}catch{return reply({error:"Invalid request"},400)}
 if(!["sign","pdf","submit_custom","list_custom"].includes(body?.action))return reply({error:"Unknown action"},400);
 // Historical reads are account-owned, not paid services. They never contact a provider or Stripe.
 if(body.action==="list_custom"){
  if(plan!=="plus_monthly")return reply({error:"Plus membership is required"},403);
  const q=await db.from("subscription_custom_requests").select("listing_url,site_name,status,created_at,submitted_at,verified_at").eq("user_id",user.id).order("created_at",{ascending:false}).limit(200);
  return q.error?reply({error:"Custom requests unavailable"},503):reply({sandbox:true,requests:q.data||[]});
 }
 if(!serviceEligible)return reply({error:"Active membership required for paid services"},403);
 const res=await fetch("https://api.stripe.com/v1/subscriptions/"+encodeURIComponent(m.stripe_subscription_id)+"?expand%5B%5D=latest_invoice",{headers:{Authorization:"Bearer "+key,"Stripe-Version":"2025-02-24.acacia"},signal:AbortSignal.timeout(10000)});
 if(!res.ok)return reply({error:"Stripe verification unavailable"},503);
 const s=await res.json();
 if(s.livemode!==false||s.id!==m.stripe_subscription_id||s.status!=="active"||s.customer!==m.stripe_customer_id||s.metadata?.user_id!==user.id||s.metadata?.plan_code!==m.plan_code||s.latest_invoice?.paid!==true||s.latest_invoice?.status!=="paid"||s.items?.data?.length!==1||s.items.data[0]?.quantity!==1||s.items.data[0]?.price?.id!==Deno.env.get(plan==="plus_monthly"?"STRIPE_PLUS_MONTHLY_PRICE_ID":"STRIPE_BASIC_MONTHLY_PRICE_ID"))return reply({error:"Verified sandbox payment required"},403);
 if(body.action==="submit_custom"){
  if(plan!=="plus_monthly")return reply({error:"Plus membership is required"},403);
  const c=cr.data,a=ar.data;
  if(!c||!a||a.revoked_at||c.authorization_id!==a.id||c.status!=="active")return reply({error:"Active authorized case required"},409);
  if(typeof body.listing_url!=="string"||!/^https:\/\/custom\.example\.invalid\/listing\/[a-z0-9-]{1,64}$/.test(body.listing_url))return reply({error:"Use a fictional custom.example.invalid listing URL only"},400);
  const start=Number(s.current_period_start||s.items?.data?.[0]?.current_period_start),end=Number(s.current_period_end||s.items?.data?.[0]?.current_period_end),now=Math.floor(Date.now()/1000);
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<=0||end<=start||now<start||now>=end)return reply({error:"Cannot verify current billing period"},503);
  const q=await db.rpc("staging_submit_custom",{p_user:user.id,p_case:c.id,p_url:body.listing_url,p_start:new Date(start*1000).toISOString(),p_end:new Date(end*1000).toISOString()});
  if(q.error)return reply({error:"Request blocked, duplicate listing, or five-review billing-period limit reached"},409);
  return reply(q.data);
 }
 if(body.action==="sign"){
  if(typeof body.signed_name!=="string"||body.signed_name.length>150||body.consent_accepted!==true||body.consent_version!=="subscription-removal-v1")return reply({error:"Explicit simulated consent required"},400);
  const result=await db.rpc("staging_phase2_sign",{p_user_id:user.id,p_membership_id:m.id,p_signed_name:body.signed_name,p_consent_version:body.consent_version,p_accepted:true});
  if(result.error)return reply({error:"Authorization or case checks failed"},409);
  return reply(result.data);
 }
 const [latest,profile,currentCase]=await Promise.all([db.from("subscription_authorizations").select("id,user_id,membership_id,plan_code,signed_name,version,consent_text,signed_at,revoked_at").eq("membership_id",m.id).eq("user_id",user.id).is("revoked_at",null).maybeSingle(),db.from("customer_profiles").select("consent_to_search").eq("user_id",user.id).maybeSingle(),db.from("subscription_cases").select("id,user_id,membership_id,authorization_id,case_number,status").eq("membership_id",m.id).eq("user_id",user.id).maybeSingle()]);
 if(latest.error||!latest.data||profile.error||!profile.data?.consent_to_search||currentCase.error||!currentCase.data)return reply({error:"Authorization unavailable"},409);
 const pdf=renderAuthorizationPdf({authorization:latest.data,caseRecord:currentCase.data,verifiedUserId:user.id,provider:"staging-fixture"});
 return new Response(pdf,{headers:{...headers,"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="staging-fictional-authorization.pdf"'}});
 }catch{return reply({error:"Staging fulfillment unavailable"},503)}
});
