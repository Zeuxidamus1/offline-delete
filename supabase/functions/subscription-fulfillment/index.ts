import {createClient} from "npm:@supabase/supabase-js@2.119.2";

// All billing and customer identity decisions are server-side.
// This function never creates a Stripe charge or sends a provider request.
const cors={"Access-Control-Allow-Origin":"https://privacyducks.com","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"GET,POST,OPTIONS"};
const respond=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const taskStates=["research_needed","manual_action","ready_to_send","submitted","awaiting_reply","customer_action","verified_removed","unable_to_verify","not_found","closed"];
const reviewStates=["review_needed","research_needed","manual_action","submitted","awaiting_reply","needs_customer","verified_removed","unable_to_verify","rejected"];
const needsProvider=new Set(["submitted","awaiting_reply","verified_removed"]);
const invalid=(message:string,status=400)=>({error:message,status});
const trim=(value:unknown,max:number)=>typeof value==="string"?value.trim().slice(0,max+1):"";
const emptyToNull=(value:unknown,max:number)=>{const v=trim(value,max);return v&&v.length<=max?v:null;};
const isSafeUrl=(input:unknown)=>{
 if(typeof input!=="string"||input.length>1500||input.length<12)return null;
 try {
  const url=new URL(input.trim());
  const host=url.hostname.toLowerCase();
  if(url.protocol!=="https:"||url.username||url.password||url.hash||url.port||
    host.length>253||!host.includes(".")||host==="localhost"||host.endsWith(".local")||
    host.endsWith(".internal")||host.endsWith(".test")||host.endsWith(".example")||
    /^[0-9.]+$/.test(host)||host.includes(":")||!host.split(".").every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x))||
    url.href.length>1500)return null;
  return url.href;
 } catch{return null;}
};
const liveFlags={
 fulfillment:"SUBSCRIPTION_FULFILLMENT_ENABLED",
 custom:"SUBSCRIPTION_CUSTOM_REVIEWS_ENABLED"
};
const enabled=(kind:keyof typeof liveFlags)=>Deno.env.get(liveFlags[kind])==="true";

Deno.serve(async request=>{
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(!["GET","POST"].includes(request.method))return respond({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service)return respond({error:"Service unavailable"},503);
 const token=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 if(!token)return respond({error:"Sign in required"},401);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error:authError}=await auth.auth.getUser(token);
 if(authError||!user||user.is_anonymous)return respond({error:"Sign in required"},401);
 const db=createClient(url,service,{auth:{persistSession:false}});

 // No privileged data, including internal provider notes, is returned to customers.
 async function customerSnapshot(){
  const {data:cases,error:caseError}=await db.from("subscription_cases")
   .select("id,case_number,membership_id,status,created_at,updated_at")
   .eq("user_id",user.id).order("created_at",{ascending:false}).limit(30);
  if(caseError)throw Error("case lookup failed");
  const ids=(cases||[]).map((c:any)=>c.id);
  if(!ids.length)return {cases:[],tasks:[],custom_requests:[],custom_reviews_enabled:enabled("custom")};
  const [tasks,custom]=await Promise.all([
   db.from("subscription_site_tasks")
    .select("id,case_id,site_slug,status,channel,last_action_at,verified_at,updated_at")
    .eq("user_id",user.id).in("case_id",ids).order("created_at",{ascending:true}).limit(250),
   db.from("subscription_custom_requests")
    .select("id,case_id,listing_url,site_name,status,created_at,submitted_at,verified_at,billing_period_start")
    .eq("user_id",user.id).in("case_id",ids).order("created_at",{ascending:false}).limit(200)
  ]);
  if(tasks.error||custom.error)throw Error("fulfillment lookup failed");
  return {cases:cases||[],tasks:tasks.data||[],custom_requests:custom.data||[],
   custom_reviews_enabled:enabled("custom")};
 }
 async function adminCheck(){
  const {data,error}=await db.from("case_administrators").select("user_id").eq("user_id",user.id).maybeSingle();
  if(error)throw Error("admin lookup failed");
  return Boolean(data);
 }
 async function verifiedCase(caseId:string,requireActive:boolean,ownerOnly=false){
  if(!/^[0-9a-f-]{36}$/i.test(caseId))return invalid("Invalid case ID");
  const {data:c,error:cError}=await db.from("subscription_cases")
   .select("id,user_id,case_number,authorization_id,membership_id,status")
   .eq("id",caseId).maybeSingle();
  if(cError||!c||ownerOnly&&c.user_id!==user.id)return invalid("Subscription case not found",404);
  const [member,authorization]=await Promise.all([
   db.from("customer_memberships").select("id,user_id,plan_code,status,stripe_customer_id,stripe_subscription_id")
    .eq("id",c.membership_id).eq("user_id",c.user_id).maybeSingle(),
   db.from("subscription_authorizations").select("id,signed_at,revoked_at,membership_id")
    .eq("id",c.authorization_id).eq("user_id",c.user_id).maybeSingle()
  ]);
  if(member.error||authorization.error||!member.data||!authorization.data)
   return invalid("Could not verify subscription authorization",409);
  const m=member.data,a=authorization.data;
  if(a.membership_id!==m.id||!a.signed_at||a.revoked_at||m.status!=="active"||!m.stripe_subscription_id||
     !m.stripe_customer_id||!["basic_monthly","plus_monthly"].includes(m.plan_code))
   return invalid("An active paid and authorized subscription is required",403);
  if(requireActive && c.status!=="active")return invalid("Case is awaiting staff activation",409);
  if(!["awaiting_review","active"].includes(c.status))return invalid("Case is not accepting changes",409);
  const key=Deno.env.get("STRIPE_SECRET_KEY")||"";
  if(!/^sk_(test|live)_/.test(key))return invalid("Payment verification unavailable",503);
  let remote:any;
  try{
   const res=await fetch("https://api.stripe.com/v1/subscriptions/"+encodeURIComponent(m.stripe_subscription_id)+
    "?expand%5B%5D=latest_invoice",{headers:{Authorization:"Bearer "+key}});
   if(!res.ok)return invalid("Payment verification unavailable",503);
   remote=await res.json();
  }catch{return invalid("Payment verification unavailable",503);}
  if(remote?.id!==m.stripe_subscription_id||remote?.customer!==m.stripe_customer_id||
     remote?.metadata?.user_id!==c.user_id||remote?.metadata?.plan_code!==m.plan_code||
     remote?.status!=="active"||remote?.latest_invoice?.status!=="paid"||
     remote?.latest_invoice?.paid!==true||
     remote?.items?.data?.length!==1||remote.items.data[0]?.quantity!==1||
     remote.items.data[0]?.price?.id!==(m.plan_code==="plus_monthly"?
       Deno.env.get("STRIPE_PLUS_MONTHLY_PRICE_ID"):Deno.env.get("STRIPE_BASIC_MONTHLY_PRICE_ID"))||
     Boolean(remote?.livemode)!==key.startsWith("sk_live_"))
   return invalid("Current paid subscription could not be verified",403);
  return {c,m,remote};
 }
 if(request.method==="GET"){
  try{return respond(await customerSnapshot());}
  catch{return respond({error:"Fulfillment records unavailable"},503);}
 }
 let input:any;
 try{input=await request.json();}catch{return respond({error:"Invalid request"},400);}
 if(!input||typeof input!=="object")return respond({error:"Invalid request"},400);
 const action=trim(input.action,50);
 if(action==="admin_list"){
  if(!await adminCheck())return respond({error:"Administrator access required"},403);
  const {data:cases,error:cError}=await db.from("subscription_cases")
   .select("id,user_id,case_number,membership_id,status,created_at")
   .order("created_at",{ascending:false}).limit(75);
  if(cError)return respond({error:"Could not load monthly cases"},503);
  const ids=(cases||[]).map((c:any)=>c.id);
  if(!ids.length)return respond({cases:[],tasks:[],custom_requests:[],fulfillment_enabled:enabled("fulfillment")});
  const [tasks,custom]=await Promise.all([
   db.from("subscription_site_tasks").select("id,case_id,site_slug,status,channel,provider_reference,verification_reference,internal_note,updated_at").in("case_id",ids).limit(350),
   db.from("subscription_custom_requests").select("id,case_id,site_name,listing_url,status,customer_note,internal_note,provider_reference,verification_reference,updated_at").in("case_id",ids).limit(350)
  ]);
  if(tasks.error||custom.error)return respond({error:"Could not load monthly fulfillment"},503);
  return respond({cases:cases||[],tasks:tasks.data||[],custom_requests:custom.data||[],
   fulfillment_enabled:enabled("fulfillment")});
 }
 if(action==="submit_custom"){
  if(!enabled("custom"))return respond({error:"Plus custom URL reviews are not open yet"},503);
  const caseId=trim(input.case_id,36);
  const ownership=await verifiedCase(caseId,true,true);
  if("error" in ownership)return respond({error:ownership.error},ownership.status);
  if(ownership.c.user_id!==user.id)return respond({error:"Case not found"},404);
  if(ownership.m.plan_code!=="plus_monthly")return respond({error:"Plus membership is required"},403);
  const listingUrl=isSafeUrl(input.listing_url),siteName=trim(input.site_name,120);
  const note=emptyToNull(input.customer_note,500);
  if(!listingUrl||siteName.length<2||siteName.length>120||trim(input.customer_note,501).length>500)
   return respond({error:"Enter a valid public HTTPS listing and site name"},400);
  const sub=ownership.remote;
  const start=Number(sub.current_period_start||sub.items?.data?.[0]?.current_period_start);
  const end=Number(sub.current_period_end||sub.items?.data?.[0]?.current_period_end);
  const now=Math.floor(Date.now()/1000);
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<=0||end<=start||now<start||now>=end)
   return respond({error:"Cannot verify the current billing period"},503);
  const beginning=new Date(start*1000).toISOString();
  // Unique billing-period slots prevent concurrent requests from bypassing the five-review cap.
  for(let slot=1;slot<=5;slot++){
   const {data,error}=await db.from("subscription_custom_requests")
     .insert({case_id:ownership.c.id,user_id:user.id,listing_url:listingUrl,site_name:siteName,
      customer_note:note,billing_period_start:beginning,slot,status:"review_needed"})
     .select("id").single();
   if(!error&&data)return respond({accepted:true,review_id:data.id,status:"review_needed"});
   if(error?.code!=="23505")return respond({error:"Could not save the review request"},503);
  }
  return respond({error:"Five URLs have already been requested this billing period or the link was submitted before"},409);
 }
 if(!await adminCheck())return respond({error:"Administrator access required"},403);
 if(!enabled("fulfillment"))return respond({error:"Monthly fulfillment is not enabled"},503);
 const caseId=trim(input.case_id,36);
 const ownership=await verifiedCase(caseId,action!=="activate_case");
 if("error" in ownership)return respond({error:ownership.error},ownership.status);
 if(action==="activate_case"){
  if(ownership.c.status==="active")return respond({activated:true,already_active:true});
  const {data:approved,error:sitesError}=await db.from("supported_sites")
   .select("slug").eq("integration_status","verified").eq("terms_reviewed",true);
  if(sitesError)return respond({error:"Cannot verify approved providers"},503);
  if(!approved?.length)return respond({error:"No providers are approved for customer fulfillment"},409);
  const rows=approved.map((s:any)=>({case_id:ownership.c.id,user_id:ownership.c.user_id,
    site_slug:s.slug,status:"research_needed"}));
  const {error:insertError}=await db.from("subscription_site_tasks")
    .upsert(rows,{onConflict:"case_id,site_slug",ignoreDuplicates:true});
  if(insertError)return respond({error:"Could not prepare approved provider tasks"},503);
  const {error:updateError}=await db.from("subscription_cases")
   .update({status:"active",updated_at:new Date().toISOString()})
   .eq("id",ownership.c.id).eq("status","awaiting_review");
  if(updateError)return respond({error:"Case activation needs support review"},503);
  return respond({activated:true,approved_providers:approved.length});
 }
 const isTask=action==="update_task",isCustom=action==="review_custom";
 if(!isTask&&!isCustom)return respond({error:"Unknown operation"},400);
 const table=isTask?"subscription_site_tasks":"subscription_custom_requests";
 const rowId=trim(input.record_id,36);
 if(!/^[0-9a-f-]{36}$/i.test(rowId))return respond({error:"Invalid request ID"},400);
 const states=isTask?taskStates:reviewStates;
 const status=trim(input.status,40);
 if(!states.includes(status))return respond({error:"Invalid status"},400);
 const {data:record,error:recordError}=await db.from(table)
  .select("id,status,provider_reference,verification_reference").eq("id",rowId)
  .eq("case_id",caseId).eq("user_id",ownership.c.user_id).maybeSingle();
 if(recordError||!record)return respond({error:"Record not found"},404);
 const provider=emptyToNull(input.provider_reference,1500)||record.provider_reference;
 const verification=emptyToNull(input.verification_reference,1500)||record.verification_reference;
 if(needsProvider.has(status)&&!provider)return respond({error:"Submission evidence is required"},409);
 if(status==="verified_removed"&&!verification)
  return respond({error:"Independent removal verification is required"},409);
 const internal=trim(input.internal_note,1500);
 if(internal.length>1500||trim(input.provider_reference,1501).length>1500||
   trim(input.verification_reference,1501).length>1500)
  return respond({error:"Review information is too long"},400);
 const now=new Date().toISOString();
 const updates:any={status,provider_reference:provider||null,verification_reference:verification||null,
  reviewed_by:user.id,updated_at:now,internal_note:internal||null};
 if(isTask)updates.last_action_at=now;
 if(isCustom && needsProvider.has(status))updates.submitted_at=now;
 if(status==="verified_removed")updates.verified_at=now;
 const {error:saveError}=await db.from(table).update(updates).eq("id",record.id)
  .eq("case_id",caseId).eq("user_id",ownership.c.user_id);
 if(saveError)return respond({error:"Could not save the review outcome"},503);
 return respond({saved:true,status});
});
