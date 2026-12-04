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
 if(authErr||!user||user.is_anonymous||!user.email_confirmed_at||!((user.id==="33abdba2-1d4a-4a06-bf4e-521c878007c8"&&user.email==="test.basic@example.com")||(user.id==="7f4eeec2-a95a-4d72-9b61-d08e4d5d7398"&&user.email==="test.plus@example.com")||(user.id==="08832044-254c-4b5c-aef1-8fb89435537e"&&user.email==="test.renewal@example.com")))return reply({error:"Fictional test account required"},403);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const allow=await db.from("staging_phase2_allowed_users").select("user_id").eq("user_id",user.id).maybeSingle();
 if(allow.error||!allow.data)return reply({error:"Fictional test account required"},403);
 const {data:m,error:me}=await db.from("customer_memberships").select("id,user_id,plan_code,status,stripe_subscription_id,stripe_customer_id,current_period_end").eq("user_id",user.id).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(1).maybeSingle();
 if(me)return reply({error:"Membership history unavailable"},503);
 if(!m||!["basic_monthly","plus_monthly"].includes(m.plan_code))return reply({error:"Fictional membership history required"},403);
 const renewalFixture=user.id==="08832044-254c-4b5c-aef1-8fb89435537e";
 if(renewalFixture&&(m.plan_code!=="plus_monthly"||m.stripe_customer_id!=="cus_VkIjfn5W2gCqVp"||m.stripe_subscription_id!=="sub_1Uio9Q2HuTlbtd8V5jf80RG1"))return reply({error:"Renewal fixture membership mismatch"},403);
 const plan=m.plan_code;
 const changes=await db.from("staging_plan_change_journal").select("state,new_plan,old_plan,consent_version,consent_text,signed_at,completed_at").eq("user_id",user.id).eq("membership_id",m.id).order("created_at",{ascending:false}).limit(100);
 if(changes.error)return reply({error:"Plan change history unavailable"},503);
 const changePending=(changes.data||[]).some((x:any)=>["applying","review_required"].includes(x.state));
 const serviceEligible=!changePending&&m.status==="active"&&Number.isFinite(Date.parse(m.current_period_end||""))&&Date.parse(m.current_period_end)>Date.now()&&!!m.stripe_subscription_id&&!!m.stripe_customer_id;
 const [ar,cr]=await Promise.all([db.from("subscription_authorizations").select("id,user_id,membership_id,plan_code,signed_name,version,consent_text,signed_at,revoked_at").eq("membership_id",m.id).eq("user_id",user.id).maybeSingle(),db.from("subscription_cases").select("id,user_id,membership_id,authorization_id,case_number,status").eq("membership_id",m.id).eq("user_id",user.id).maybeSingle()]);
 if(ar.error||cr.error)return reply({error:"Case unavailable"},503);
 const effective=ar.data?await db.rpc("staging_effective_authorized_plan",{p_user:user.id,p_membership:m.id,p_authorization:ar.data.id}):{data:null,error:null};
 if(effective.error)return reply({error:"Authorization unavailable"},503);
 const authorized=!!ar.data&&!ar.data.revoked_at&&effective.data===plan;
 if(req.method==="GET"){
  const tasks=cr.data?await db.from("subscription_site_tasks").select("site_slug,status").eq("case_id",cr.data.id).eq("user_id",user.id):{data:[],error:null};
  if(tasks.error)return reply({error:"Tasks unavailable"},503);
  const refunds=await db.from("subscription_refund_requests").select("eligibility,status,charge_timestamp,requested_at,updated_at").eq("user_id",user.id).order("requested_at",{ascending:false}).limit(100);
  if(refunds.error)return reply({error:"Billing history unavailable"},503);
  const history=await db.from("subscription_cases").select("case_number,status,created_at").eq("user_id",user.id).order("created_at",{ascending:false}).limit(100);
  if(history.error)return reply({error:"Case history unavailable"},503);
  const names:Record<string,string>={"fixture-alpha":"Fictional Directory Alpha","fixture-beta":"Fictional Directory Beta"};
  return reply({sandbox:true,plan:plan==="plus_monthly"?"Plus Monthly":"Basic Monthly",membership_status:m.status,service_eligible:serviceEligible,plan_code:plan,plus_eligible:serviceEligible&&plan==="plus_monthly"&&authorized&&cr.data?.status==="active",plan_change_pending:changePending,plan_change_history:(changes.data||[]).filter((x:any)=>x.state==="applied"),resubscribe_eligible:!changePending&&user.id==="7f4eeec2-a95a-4d72-9b61-d08e4d5d7398"&&plan==="plus_monthly"&&m.status==="canceled",case_history:history.data||[],refund_history:refunds.data||[],renewal:m.current_period_end,consent_version:"subscription-removal-v1",consent_text:consent,authorized,case_number:cr.data?.case_number??null,case_status:cr.data?.status??null,tasks:(tasks.data||[]).map((t:any)=>({provider:names[t.site_slug]||"Synthetic fixture",status:t.status})),pdf_available:serviceEligible&&authorized&&!!cr.data&&["awaiting_review","active"].includes(cr.data.status)});
 }
 if(Number(req.headers.get("content-length")||0)>2048)return reply({error:"Invalid request"},413);
 const raw=await req.text();if(raw.length>2048)return reply({error:"Invalid request"},413);
 let body:any;try{body=JSON.parse(raw)}catch{return reply({error:"Invalid request"},400)}
 if(!["sign","pdf","submit_custom","list_custom"].includes(body?.action))return reply({error:"Unknown action"},400);
 // Historical reads are account-owned, not paid services. They never contact a provider or Stripe.
 if(body.action==="list_custom"){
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
  if(!c||!a||!authorized||c.authorization_id!==a.id||c.status!=="active")return reply({error:"Active authorized case required"},409);
  if(typeof body.listing_url!=="string"||!/^https:\/\/custom\.example\.invalid\/listing\/[a-z0-9-]{1,64}$/.test(body.listing_url))return reply({error:"Use a fictional custom.example.invalid listing URL only"},400);
  const start=Number(s.current_period_start||s.items?.data?.[0]?.current_period_start),end=Number(s.current_period_end||s.items?.data?.[0]?.current_period_end);
  let now=Math.floor(Date.now()/1000), simulated=false;
  if(renewalFixture){
   // Only the exact isolated test subscription can use a Stripe-supplied clock.
   const clockId=s.test_clock;
   if(typeof clockId!=="string"||!/^clock_[A-Za-z0-9]+$/.test(clockId))return reply({error:"Dedicated test clock required"},409);
   const clockRes=await fetch("https://api.stripe.com/v1/test_helpers/test_clocks/"+encodeURIComponent(clockId),{headers:{Authorization:"Bearer "+key,"Stripe-Version":"2025-02-24.acacia"},signal:AbortSignal.timeout(10000)});
   if(!clockRes.ok)return reply({error:"Stripe test clock verification unavailable"},503);
   const clock=await clockRes.json();
   if(clock.id!==clockId||clock.object!=="test_helpers.test_clock"||clock.livemode!==false||clock.status!=="ready"||!Number.isSafeInteger(clock.frozen_time))return reply({error:"Test clock is not ready or verified"},409);
   const inv=s.latest_invoice;
   if(inv.livemode!==false||inv.customer!==s.customer||(inv.subscription!==s.id&&inv.parent?.subscription_details?.subscription!==s.id))return reply({error:"Renewal invoice ownership mismatch"},403);
   now=clock.frozen_time;simulated=true;
  }else if(s.test_clock){return reply({error:"Test clock not allowed for this account"},403);}
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<=0||end<=start||now<start||now>=end)return reply({error:"Cannot verify current billing period"},503);
  const args={p_user:user.id,p_case:c.id,p_url:body.listing_url,p_start:new Date(start*1000).toISOString(),p_end:new Date(end*1000).toISOString()};
  const q=simulated?await db.rpc("staging_submit_renewal_custom",{...args,p_simulated_now:new Date(now*1000).toISOString()}):await db.rpc("staging_submit_custom",args);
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
 if(!authorized||latest.error||!latest.data||profile.error||!profile.data?.consent_to_search||currentCase.error||!currentCase.data)return reply({error:"Authorization unavailable"},409);
 const pdf=renderAuthorizationPdf({authorization:latest.data,caseRecord:currentCase.data,verifiedUserId:user.id,provider:"staging-fixture",addenda:(changes.data||[]).filter((x:any)=>x.state==="applied").reverse()});
 return new Response(pdf,{headers:{...headers,"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="staging-fictional-authorization.pdf"'}});
 }catch{return reply({error:"Staging fulfillment unavailable"},503)}
});
