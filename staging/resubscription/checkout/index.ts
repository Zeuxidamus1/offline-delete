import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const cors={"Access-Control-Allow-Origin":"null","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"GET,POST,OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const planCodes=["basic_monthly","plus_monthly"];
const config=()=>{
 const secret=Deno.env.get("STRIPE_SECRET_KEY")||"";
 const webhook=Deno.env.get("STRIPE_SUBSCRIPTION_WEBHOOK_SECRET")||"";
 const basic=Deno.env.get("STRIPE_BASIC_MONTHLY_PRICE_ID")||"";
 const plus=Deno.env.get("STRIPE_PLUS_MONTHLY_PRICE_ID")||"";
 const testKey=secret.startsWith("sk_test_");
 return {secret,webhook,basic,plus,testKey,ready:Boolean(Deno.env.get("SUPABASE_URL")==="https://axplxnnqsdfxtvgcgvnj.supabase.co"&&testKey&&webhook.startsWith("whsec_")&&basic==="price_1UiTIH2HuTlbtd8V8qHWCR4G"&&plus==="price_1UiTIs2HuTlbtd8Vr0Ax3z1j"&&Deno.env.get("SUBSCRIPTION_LIVE_APPROVED")!=="true"&&Deno.env.get("SUBSCRIPTION_CHECKOUT_ENABLED")!=="true")};
};
async function stripe(path:string,secret:string,body?:URLSearchParams,idem?:string){
 const res=await fetch("https://api.stripe.com/v1/"+path,{
  method:body?"POST":"GET",
  headers:{"Authorization":"Bearer "+secret,"Stripe-Version":"2025-02-24.acacia",...(body?{"Content-Type":"application/x-www-form-urlencoded"}:{}),
   ...(idem?{"Idempotency-Key":idem}:{})},body,signal:AbortSignal.timeout(15000)
 });
 if(!res.ok)throw new Error("Stripe unavailable");
 return await res.json();
}

Deno.serve(async request=>{
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(!["GET","POST"].includes(request.method))return json({error:"Method not allowed"},405);
 const cfg=config();
 if(request.method==="GET")return json({message:"Privacy Ducks sandbox checkout return. Check membership status separately; this page does not verify payment.",sandbox:true});
 if(!cfg.ready)return json({error:"Staging checkout unavailable"},503);
 const token=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 if(!token)return json({error:"Sign in required"},401);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service)return json({error:"Server not configured"},503);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error:authError}=await auth.auth.getUser(token);
 if(authError||!user||user.is_anonymous||!user.email_confirmed_at)return json({error:"Sign in required"},401);
 const approvedPlan=user.id==="33abdba2-1d4a-4a06-bf4e-521c878007c8"&&user.email==="test.basic@example.com"?"basic_monthly":user.id==="7f4eeec2-a95a-4d72-9b61-d08e4d5d7398"&&user.email==="test.plus@example.com"?"plus_monthly":null;
 if(!approvedPlan)return json({error:"Only designated fictional customers may use staging checkout"},403);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const {data:choice,error:choiceError}=await db.from("customer_plan_selections").select("plan_code").eq("user_id",user.id).maybeSingle();
 if(choiceError||!choice||!planCodes.includes(choice.plan_code)||choice.plan_code!==approvedPlan)return json({error:"Choose a plan first"},409);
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
  if(price.livemode!==false||!price.active||price.currency!=="usd"||price.unit_amount!==cents||
     price.recurring?.interval!=="month"||price.recurring?.interval_count!==1||
     Boolean(price.livemode)===cfg.testKey)
    return json({error:"Plan pricing is not configured correctly"},503);
  const {data:previous,error:previousError}=await db.from("subscription_checkout_attempts").select("plan_code,stripe_session_id,stripe_customer_id").eq("user_id",user.id).maybeSingle();
  if(previousError)return json({error:"Cannot verify checkout status"},503);
  let oldSession:string|undefined;
  if(previous){
   oldSession=previous.stripe_session_id;
   const old=await stripe("checkout/sessions/"+encodeURIComponent(oldSession!),cfg.secret);
   if(old.livemode!==false||old.client_reference_id!==user.id||old.metadata?.user_id!==user.id)return json({error:"Unexpected checkout ownership or mode"},409);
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
     return json({checkout_url:old.url,sandbox:true});
    await stripe("checkout/sessions/"+encodeURIComponent(oldSession!)+"/expire",cfg.secret,new URLSearchParams());
   }
  }
  let customer=(members||[]).find((m:any)=>m.stripe_customer_id)?.stripe_customer_id||previous?.stripe_customer_id||null;
  if(customer){
   const stripeCustomer=await stripe("customers/"+encodeURIComponent(customer),cfg.secret);
   if(stripeCustomer.deleted)customer=null;
   else if(stripeCustomer.livemode!==false)return json({error:"Unexpected live customer"},409);
   if(customer){
    const subscriptions=await stripe("subscriptions?customer="+encodeURIComponent(customer)+"&status=all&limit=100",cfg.secret);
    if(!Array.isArray(subscriptions.data)||subscriptions.has_more!==false||subscriptions.data.some((s:any)=>s.livemode!==false||s.customer!==customer||!["canceled","incomplete_expired"].includes(s.status)))return json({error:"Existing Stripe subscription requires review"},409);
   }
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
   "success_url":"https://axplxnnqsdfxtvgcgvnj.supabase.co/functions/v1/staging-subscription-checkout?result=return",
   "cancel_url":"https://axplxnnqsdfxtvgcgvnj.supabase.co/functions/v1/staging-subscription-checkout?result=cancelled"
  });
  if(customer)body.set("customer",customer);
  else if(user.email)body.set("customer_email",user.email);
  const session=await stripe("checkout/sessions",cfg.secret,body,
   "privacy-sub-v1-"+user.id+"-"+choice.plan_code+"-"+(oldSession||"initial"));
  if(session.livemode!==false||typeof session.id!=="string"||!session.id.startsWith("cs_test_")||
     typeof session.url!=="string"||!session.url.startsWith("https://checkout.stripe.com/"))
    return json({error:"Unexpected checkout response"},502);
  const {error:saveError}=await db.from("subscription_checkout_attempts")
    .upsert({user_id:user.id,plan_code:choice.plan_code,stripe_session_id:session.id,
      stripe_customer_id:session.customer||customer||null,updated_at:new Date().toISOString()},{onConflict:"user_id"});
  if(saveError)return json({error:"Unable to save checkout session"},503);
  return json({checkout_url:session.url,sandbox:true});
 }catch{return json({error:"Checkout is temporarily unavailable"},503);}
});
