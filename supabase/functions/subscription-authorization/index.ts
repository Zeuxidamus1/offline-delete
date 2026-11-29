import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const cors={"Access-Control-Allow-Origin":"https://privacyducks.com","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const consent="I authorize Privacyducks to locate public listings associated with my submitted personal information and submit eligible opt-out requests on my behalf under my selected monthly plan. I understand that websites may require my own verification, that removals cannot be guaranteed, that I may revoke future authorization, and that signing does not by itself create a paid subscription.";

async function reconcileMonthlyMonitoring(db:any,userId:string,membershipId:string,active:boolean){
  // Disabled by default. Do not queue paid monitoring before operational approval.
  try {
    if(!active){
      await db.from("monitoring_schedules").update({
        enabled:false,subscription_active:false,updated_at:new Date().toISOString()
      }).eq("user_id",userId);
      return;
    }
    if(Deno.env.get("SUBSCRIPTION_MONITORING_ENABLED")!=="true")return;
    const [profile,authorization,existing]=await Promise.all([
      db.from("customer_profiles").select("consent_to_search").eq("user_id",userId).maybeSingle(),
      db.from("subscription_authorizations").select("id").eq("user_id",userId)
       .eq("membership_id",membershipId).is("revoked_at",null).maybeSingle(),
      db.from("monitoring_schedules").select("enabled,subscription_active,next_check_at")
       .eq("user_id",userId).maybeSingle()
    ]);
    if(profile.error||authorization.error||existing.error)throw new Error("Monitoring verification unavailable");
    if(!profile.data?.consent_to_search||!authorization.data)return;
    if(existing.data?.enabled&&existing.data?.subscription_active)return;
    const nextAt=existing.data?.next_check_at&&Date.parse(existing.data.next_check_at)>Date.now()?
      existing.data.next_check_at:new Date(Date.now()+60000).toISOString();
    const record={user_id:userId,enabled:true,subscription_active:true,
       next_check_at:nextAt,updated_at:new Date().toISOString()};
    const {error}=await db.from("monitoring_schedules").upsert(record,{onConflict:"user_id"});
    if(error)throw error;
  }catch(err){console.error("subscription_monitoring_sync_failed",String((err as Error)?.message||"unknown"));}
}

Deno.serve(async request=>{
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(request.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service)return reply({error:"Service unavailable"},503);
 const token=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 if(!token)return reply({error:"Sign in required"},401);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error:authError}=await auth.auth.getUser(token);
 if(authError||!user||user.is_anonymous)return reply({error:"Sign in required"},401);
 let data:any;try{data=await request.json()}catch{return reply({error:"Invalid request"},400)}
 if(!["sign","revoke"].includes(data?.action))return reply({error:"Invalid action"},400);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const {data:members,error:memberError}=await db.from("customer_memberships")
  .select("id,plan_code,status,stripe_subscription_id,stripe_customer_id").eq("user_id",user.id)
  .order("created_at",{ascending:false});
 if(memberError)return reply({error:"Membership unavailable"},503);
 const membership=(members||[]).find((m:any)=>m.status==="active");
 if(data.action==="sign"){
  if(!membership?.stripe_subscription_id)return reply({error:"Active, verified subscription required"},403);
  // A webhook can be delayed. Re-check Stripe before granting removal authorization
  // or creating a subscription case, even if local membership says active.
  const stripeSecret=Deno.env.get("STRIPE_SECRET_KEY")||"";
  if(!stripeSecret)return reply({error:"Subscription verification unavailable"},503);
  try{
   const res=await fetch("https://api.stripe.com/v1/subscriptions/"+
     encodeURIComponent(membership.stripe_subscription_id)+
     "?expand%5B%5D=latest_invoice",{headers:{Authorization:"Bearer "+stripeSecret}});
   if(!res.ok)return reply({error:"Subscription verification unavailable"},503);
   const stripeSubscription=await res.json();
   if(stripeSubscription.status!=="active"||
      stripeSubscription.metadata?.user_id!==user.id||
      stripeSubscription.customer!==membership.stripe_customer_id||
      stripeSubscription.latest_invoice?.paid!==true||
      stripeSubscription.latest_invoice?.status!=="paid")
    return reply({error:"An active paid subscription is required"},403);
  }catch{return reply({error:"Subscription verification unavailable"},503);}
  const {data:profile,error:profileError}=await db.from("customer_profiles")
    .select("first_name,last_name,consent_to_search").eq("user_id",user.id).maybeSingle();
  if(profileError||!profile?.consent_to_search)return reply({error:"Complete your information"},409);
  const signedName=String(data.signed_name||"").trim().replace(/\s+/g," ");
  const expected=(profile.first_name+" "+profile.last_name).trim().replace(/\s+/g," ");
  if(signedName.length>150||signedName.toLocaleLowerCase()!==expected.toLocaleLowerCase())
    return reply({error:"Enter your full name exactly as shown on your profile"},400);
  if(data.consent_version!=="subscription-removal-v1"||data.consent_accepted!==true)
    return reply({error:"Authorization is required"},400);
  const {data:existing,error:existingError}=await db.from("subscription_authorizations")
    .select("id,revoked_at").eq("membership_id",membership.id).maybeSingle();
  if(existingError)return reply({error:"Could not verify authorization"},503);
  if(existing?.revoked_at)return reply({error:"Authorization was revoked. Contact support to restart."},409);
  let authorizationId=existing?.id;
  if(!authorizationId){
   const {data:created,error:createError}=await db.from("subscription_authorizations")
      .insert({user_id:user.id,membership_id:membership.id,plan_code:membership.plan_code,
        signed_name:signedName,version:"subscription-removal-v1",consent_text:consent})
      .select("id").single();
   if(createError)return reply({error:"Unable to save authorization"},503);
   authorizationId=created.id;
  }
  await reconcileMonthlyMonitoring(db,user.id,membership.id,true);
  // Never launch case work without explicit business approval and a real paid membership.
  if(Deno.env.get("SUBSCRIPTION_CASE_CREATION_ENABLED")!=="true")
   return reply({authorized:true,case_created:false});
  const {data:caseExisting,error:caseLookupError}=await db.from("subscription_cases")
    .select("case_number").eq("membership_id",membership.id).maybeSingle();
  if(caseLookupError)return reply({error:"Case check unavailable"},503);
  if(caseExisting)return reply({authorized:true,case_created:true,case_number:caseExisting.case_number});
  const {data:createdCase,error:caseError}=await db.from("subscription_cases")
    .insert({user_id:user.id,membership_id:membership.id,authorization_id:authorizationId,
      status:"awaiting_review"}).select("case_number").single();
  if(caseError){
   // A duplicate sign request may have created the same membership case concurrently.
   const {data:retry}=await db.from("subscription_cases")
     .select("case_number").eq("membership_id",membership.id).maybeSingle();
   if(retry)return reply({authorized:true,case_created:true,case_number:retry.case_number});
   return reply({authorized:true,case_created:false});
  }
  return reply({authorized:true,case_created:true,case_number:createdCase.case_number});
 }
 // Revocation applies to this user's own signed subscription authorizations.
 const {data:authorization,error:lookupError}=await db.from("subscription_authorizations")
  .select("id,membership_id").eq("id",String(data.authorization_id||""))
  .eq("user_id",user.id).is("revoked_at",null).maybeSingle();
 if(lookupError||!authorization)return reply({error:"Authorization not found"},404);
 const {error:revokeError}=await db.from("subscription_authorizations").update({revoked_at:new Date().toISOString()})
  .eq("id",authorization.id).eq("user_id",user.id).is("revoked_at",null);
 if(revokeError)return reply({error:"Could not revoke authorization"},503);
 await reconcileMonthlyMonitoring(db,user.id,authorization.membership_id,false);
 await db.from("subscription_cases").update({status:"canceled",updated_at:new Date().toISOString()})
   .eq("authorization_id",authorization.id).eq("user_id",user.id).in("status",["awaiting_review","active"]);
 return reply({revoked:true});
});
