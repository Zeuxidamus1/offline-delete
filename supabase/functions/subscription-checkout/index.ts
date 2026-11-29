import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const cors={"Access-Control-Allow-Origin":"https://privacyducks.com","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"GET,POST,OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const planCodes=["basic_monthly","plus_monthly"];
const config=()=>{
 const secret=Deno.env.get("STRIPE_SECRET_KEY")||"";
 const webhook=Deno.env.get("STRIPE_SUBSCRIPTION_WEBHOOK_SECRET")||"";
 const basic=Deno.env.get("STRIPE_BASIC_MONTHLY_PRICE_ID")||"";
 const plus=Deno.env.get("STRIPE_PLUS_MONTHLY_PRICE_ID")||"";
 const testKey=secret.startsWith("sk_test_");
 return {secret,webhook,basic,plus,testKey,ready:Boolean(
  Deno.env.get("SUBSCRIPTION_CHECKOUT_ENABLED")==="true"&&
  Deno.env.get("SUBSCRIPTION_FULFILLMENT_APPROVED")==="true"&&
  Deno.env.get("SUBSCRIPTION_FULFILLMENT_ENABLED")==="true"&&
  Deno.env.get("SUBSCRIPTION_CUSTOM_REVIEWS_ENABLED")==="true"&&
  Deno.env.get("SUBSCRIPTION_MONITORING_ENABLED")==="true"&&
  Deno.env.get("SUBSCRIPTION_CASE_CREATION_ENABLED")==="true"&&
  Deno.env.get("SUBSCRIPTION_CANCELLATION_ENABLED")==="true"&&
  Deno.env.get("SUBSCRIPTION_AUTO_REFUNDS_ENABLED")==="true"&&
  secret&&webhook&&basic.startsWith("price_")&&plus.startsWith("price_")&&
  (testKey||Deno.env.get("SUBSCRIPTION_LIVE_APPROVED")==="true"))};
};
async function stripe(path:string,secret:string,body?:URLSearchParams,idem?:string){
 const res=await fetch("https://api.stripe.com/v1/"+path,{
  method:body?"POST":"GET",
  headers:{"Authorization":"Bearer "+secret,...(body?{"Content-Type":"application/x-www-form-urlencoded"}:{}),
   ...(idem?{"Idempotency-Key":idem}:{})},body
 });
 if(!res.ok)throw new Error("Stripe unavailable");
 return await res.json();
}

async function hasApprovedProviders(url:string|undefined,service:string|undefined) {
 if(!url||!service)return false;
 try{
  const db=createClient(url,service,{auth:{persistSession:false}});
  const {count,error}=await db.from("supported_sites")
   .select("slug",{count:"exact",head:true}).eq("integration_status","verified").eq("terms_reviewed",true);
  return !error && typeof count==="number" && count>0;
 }catch{return false;}
}

Deno.serve(async request=>{
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(!["GET","POST"].includes(request.method))return json({error:"Method not allowed"},405);
 const cfg=config();
 if(request.method==="GET")return json({ready:cfg.ready && await hasApprovedProviders(Deno.env.get("SUPABASE_URL"),Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")),mode:"subscription",plans:{"basic_monthly":1299,"plus_monthly":1999}});
 if(!cfg.ready)return json({error:"Subscription enrollment is not open yet."},503);
 if(!await hasApprovedProviders(Deno.env.get("SUPABASE_URL"),Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")))
  return json({error:"Verified provider coverage is not open yet."},503);
 const token=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 if(!token)return json({error:"Sign in required"},401);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service)return json({error:"Server not configured"},503);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error:authError}=await auth.auth.getUser(token);
 if(authError||!user||user.is_anonymous)return json({error:"Sign in required"},401);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const {data:choice,error:choiceError}=await db.from("customer_plan_selections").select("plan_code").eq("user_id",user.id).maybeSingle();
 if(choiceError||!choice||!planCodes.includes(choice.plan_code))return json({error:"Choose a plan first"},409);
 const {data:profile,error:profileError}=await db.from("customer_profiles").select("first_name,last_name,consent_to_search").eq("user_id",user.id).maybeSingle();
 if(profileError||!profile?.first_name||!profile?.last_name||!profile.consent_to_search)return json({error:"Complete your information first"},409);
 const {data:members,error:membersError}=await db.from("customer_memberships").select("id,status,stripe_customer_id,stripe_subscription_id").eq("user_id",user.id).order("created_at",{ascending:false});
 if(membersError)return json({error:"Could not verify subscription status"},503);
 if((members||[]).some((m:any)=>["active","trialing","past_due","unpaid","incomplete"].includes(m.status)))
  return json({error:"Existing subscription requires review; manage your current plan instead."},409);
 const priceId=choice.plan_code==="basic_monthly"?cfg.basic:cfg.plus;
 const cents=choice.plan_code==="basic_monthly"?1299:1999;
 try{
  const price=await stripe("prices/"+encodeURIComponent(priceId),cfg.secret);
  if(!price.active||price.currency!=="usd"||price.unit_amount!==cents||
     price.recurring?.interval!=="month"||price.recurring?.interval_count!==1||
     Boolean(price.livemode)===cfg.testKey)
    return json({error:"Plan pricing is not configured correctly"},503);
  const {data:previous,error:previousError}=await db.from("subscription_checkout_attempts").select("plan_code,stripe_session_id,stripe_customer_id").eq("user_id",user.id).maybeSingle();
  if(previousError)return json({error:"Cannot verify checkout status"},503);
  let oldSession:string|undefined;
  if(previous){
   oldSession=previous.stripe_session_id;
   const old=await stripe("checkout/sessions/"+encodeURIComponent(oldSession!),cfg.secret);
   if(old.status==="complete"){
    const previouslyCanceled=(members||[]).some((m:any)=>
      m.status==="canceled"&&m.stripe_subscription_id===old.subscription);
    if(!previouslyCanceled)
      return json({error:"Previous checkout is being verified. Refresh later."},409);
   }
   if(old.status==="open"){
    // An old checkout must be checked against the current server-side approved price.
    const oldLineItems=await stripe("checkout/sessions/"+encodeURIComponent(oldSession!)+
      "/line_items?limit=10",cfg.secret);
    const verifiedPrice=oldLineItems.data?.length===1&&
      oldLineItems.data[0]?.price?.id===priceId&&oldLineItems.data[0]?.quantity===1;
    if(previous.plan_code===choice.plan_code&&verifiedPrice&&
       typeof old.url==="string"&&old.url.startsWith("https://checkout.stripe.com/"))
     return json({checkout_url:old.url});
    await stripe("checkout/sessions/"+encodeURIComponent(oldSession!)+"/expire",cfg.secret,new URLSearchParams());
   }
  }
  let customer=(members||[]).find((m:any)=>m.stripe_customer_id)?.stripe_customer_id||previous?.stripe_customer_id||null;
  if(customer){
   const stripeCustomer=await stripe("customers/"+encodeURIComponent(customer),cfg.secret);
   if(stripeCustomer.deleted)customer=null;
  }
  const body=new URLSearchParams({
   "mode":"subscription",
   "line_items[0][price]":priceId,
   "line_items[0][quantity]":"1",
   "client_reference_id":user.id,
   "metadata[user_id]":user.id,
   "metadata[plan_code]":choice.plan_code,
   "subscription_data[metadata][user_id]":user.id,
   "subscription_data[metadata][plan_code]":choice.plan_code,
   "success_url":"https://privacyducks.com/managed.html?subscription=return#enrollment-next",
   "cancel_url":"https://privacyducks.com/managed.html?subscription=cancelled#enrollment-next"
  });
  if(customer)body.set("customer",customer);
  else if(user.email)body.set("customer_email",user.email);
  const session=await stripe("checkout/sessions",cfg.secret,body,
   "privacy-sub-v1-"+user.id+"-"+choice.plan_code+"-"+(oldSession||"initial"));
  if(typeof session.id!=="string"||!session.id.startsWith("cs_")||
     typeof session.url!=="string"||!session.url.startsWith("https://checkout.stripe.com/"))
    return json({error:"Unexpected checkout response"},502);
  const {error:saveError}=await db.from("subscription_checkout_attempts")
    .upsert({user_id:user.id,plan_code:choice.plan_code,stripe_session_id:session.id,
      stripe_customer_id:session.customer||customer||null,updated_at:new Date().toISOString()},{onConflict:"user_id"});
  if(saveError)return json({error:"Unable to save checkout session"},503);
  return json({checkout_url:session.url});
 }catch{return json({error:"Checkout is temporarily unavailable"},503);}
});
