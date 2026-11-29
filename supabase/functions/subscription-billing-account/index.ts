import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const cors={"Access-Control-Allow-Origin":"https://privacyducks.com","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"GET,OPTIONS"};
const respond=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="GET")return respond({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const token=req.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 if(!url||!anon||!service||!token)return respond({error:"Sign in required"},401);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error}=await auth.auth.getUser(token);
 if(error||!user||user.is_anonymous)return respond({error:"Sign in required"},401);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const [memberRes,refundRes,eventRes]=await Promise.all([
  db.from("customer_memberships").select(
   "plan_code,status,stripe_subscription_id,stripe_customer_id,current_period_end,cancel_at_period_end,canceled_at")
   .eq("user_id",user.id).order("created_at",{ascending:false}).limit(1).maybeSingle(),
  db.from("subscription_refund_requests").select(
   "stripe_invoice_id,eligibility,status,requested_at,updated_at")
   .eq("user_id",user.id).order("requested_at",{ascending:false}).limit(30),
  db.from("billing_notification_outbox").select(
   "event_type,created_at,sent_at").eq("user_id",user.id).eq("recipient_role","customer")
   .order("created_at",{ascending:false}).limit(20)
 ]);
 if(memberRes.error||refundRes.error||eventRes.error)
  return respond({error:"Unable to verify account billing"},503);
 const member=memberRes.data;
 const subscription=member?{
  plan_code:member.plan_code,status:member.status,
  cancel_at_period_end:member.cancel_at_period_end,current_period_end:member.current_period_end,
  canceled_at:member.canceled_at
 }:null;
 const output={subscription,refunds:refundRes.data||[],notifications:eventRes.data||[],
  invoices:[] as any[],stripe_history_available:false};
 if(!member?.stripe_subscription_id||!member.stripe_customer_id)return respond(output);
 const key=Deno.env.get("STRIPE_SECRET_KEY");
 if(!key)return respond(output);
 try{
  const id=encodeURIComponent(member.stripe_subscription_id);
  const lookup=await fetch("https://api.stripe.com/v1/subscriptions/"+id,
   {headers:{Authorization:"Bearer "+key}});
  if(!lookup.ok)return respond(output);
  const sub=await lookup.json();
  if(sub.metadata?.user_id!==user.id||sub.customer!==member.stripe_customer_id||
     sub.id!==member.stripe_subscription_id||Boolean(sub.livemode)!==key.startsWith("sk_live_"))
   return respond({error:"Subscription billing verification failed"},409);
  output.subscription={plan_code:member.plan_code,status:sub.status,
   cancel_at_period_end:Boolean(sub.cancel_at_period_end),
   current_period_end:Number.isInteger(sub.current_period_end)&&sub.current_period_end>0?
     new Date(sub.current_period_end*1000).toISOString():member.current_period_end,
   canceled_at:Number.isInteger(sub.canceled_at)&&sub.canceled_at>0?
     new Date(sub.canceled_at*1000).toISOString():null};
  const res=await fetch("https://api.stripe.com/v1/invoices?subscription="+id+"&limit=15",
   {headers:{Authorization:"Bearer "+key}});
  if(!res.ok)return respond(output);
  const body=await res.json();
  if(!Array.isArray(body.data))return respond(output);
  output.invoices=body.data.filter((inv:any)=>
   (inv.subscription===sub.id||inv.parent?.subscription_details?.subscription===sub.id)&&
   inv.customer===sub.customer&&Number.isSafeInteger(inv.amount_paid)&&
   Number.isSafeInteger(inv.amount_due)&&typeof inv.currency==="string")
   .map((inv:any)=>({invoice_id:inv.id,status:inv.status,
    amount_paid:inv.amount_paid,amount_due:inv.amount_due,currency:inv.currency,
    paid_at:Number.isInteger(inv.status_transitions?.paid_at)?
      new Date(inv.status_transitions.paid_at*1000).toISOString():null,
    created_at:Number.isInteger(inv.created)?new Date(inv.created*1000).toISOString():null}));
  output.stripe_history_available=true;
  return respond(output);
 }catch{return respond(output);}
});
