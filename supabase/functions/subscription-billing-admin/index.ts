import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const cors={"Access-Control-Allow-Origin":"https://privacyducks.com","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"GET,POST,OPTIONS"};
const respond=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const invoicePattern=/^in_[A-Za-z0-9]+$/;
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(!["GET","POST"].includes(req.method))return respond({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),anon=Deno.env.get("SUPABASE_ANON_KEY");
 const token=req.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 if(!url||!service||!anon||!token)return respond({error:"Sign in required"},401);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error}=await auth.auth.getUser(token);
 if(error||!user||user.is_anonymous)return respond({error:"Sign in required"},401);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const {data:admin,error:roleError}=await db.from("case_administrators")
  .select("user_id").eq("user_id",user.id).maybeSingle();
 if(roleError||!admin)return respond({error:"Administrator access required"},403);
 if(req.method==="POST"){
  let input:any;try{input=await req.json()}catch{return respond({error:"Invalid request"},400)}
  if(input?.action!=="save_review_note")return respond({error:"Unsupported action"},400);
  const invoiceId=String(input.invoice_id||"");
  const note=String(input.note||"").trim();
  if(!invoicePattern.test(invoiceId)||note.length<5||note.length>1000)
   return respond({error:"A valid invoice and note (5 to 1000 characters) are required"},400);
  const {data:target,error:targetError}=await db.from("subscription_refund_requests")
   .select("stripe_invoice_id").eq("stripe_invoice_id",invoiceId).maybeSingle();
  if(targetError||!target)return respond({error:"Refund request not found"},404);
  const {error:writeError}=await db.from("subscription_refund_review_notes").upsert({
   stripe_invoice_id:invoiceId,reviewed_by:user.id,note,reviewed_at:new Date().toISOString()
  },{onConflict:"stripe_invoice_id"});
  if(writeError)return respond({error:"Could not save the internal review note"},503);
  return respond({saved:true,message:"Review note saved. No payment or refund status was changed."});
 }
 const [refundsResult,membersResult,notesResult,alertsResult]=await Promise.all([
  db.from("subscription_refund_requests").select(
   "stripe_invoice_id,user_id,stripe_subscription_id,eligibility,status,charge_timestamp,requested_at,updated_at,stripe_refund_id")
   .order("requested_at",{ascending:false}).limit(60),
  db.from("customer_memberships").select(
   "id,user_id,plan_code,status,stripe_subscription_id,stripe_customer_id,cancel_at_period_end,current_period_end,updated_at")
   .order("updated_at",{ascending:false}).limit(60),
  db.from("subscription_refund_review_notes").select(
   "stripe_invoice_id,note,reviewed_at").order("reviewed_at",{ascending:false}).limit(60),
  db.from("billing_notification_outbox").select(
   "id,event_type,recipient_role,sent_at,attempts,created_at")
   .order("created_at",{ascending:false}).limit(100)
 ]);
 if(refundsResult.error||membersResult.error||notesResult.error||alertsResult.error)
  return respond({error:"Unable to load verified billing records"},503);
 const refunds=refundsResult.data||[],members=membersResult.data||[],notes=notesResult.data||[];
 const profileIds=[...new Set([...refunds.map(x=>x.user_id),...members.map(x=>x.user_id)])];
 let profiles:any[]=[];
 if(profileIds.length){
  const {data:rows,error:profileError}=await db.from("customer_profiles")
   .select("user_id,first_name,last_name,customer_number").in("user_id",profileIds);
  if(profileError)return respond({error:"Unable to load customer references"},503);
  profiles=rows||[];
 }
 const customers=new Map(profiles.map((p:any)=>[p.user_id,p]));
 const bySub=new Map(members.filter((m:any)=>m.stripe_subscription_id)
  .map((m:any)=>[m.stripe_subscription_id,m]));
 const byInvoice=new Map(notes.map((n:any)=>[n.stripe_invoice_id,n]));
 // Amount is from Stripe's confirmed invoice, not from plan advertising.
 const key=Deno.env.get("STRIPE_SECRET_KEY")||"";
 let amountsVerified=0;
 const queue=await Promise.all(refunds.map(async(r:any)=>{
  const member:any=bySub.get(r.stripe_subscription_id);
  const customer:any=customers.get(r.user_id)||{};
  const note:any=byInvoice.get(r.stripe_invoice_id);
  let amount_cents:number|null=null,currency:string|null=null;
  if(key&&invoicePattern.test(r.stripe_invoice_id)&&member?.user_id===r.user_id){
   try{
    const result=await fetch("https://api.stripe.com/v1/invoices/"+encodeURIComponent(r.stripe_invoice_id),
     {headers:{Authorization:"Bearer "+key}});
    if(result.ok){
     const inv=await result.json();
     const invSub=inv.subscription||inv.parent?.subscription_details?.subscription;
     if(invSub===r.stripe_subscription_id&&inv.customer===member.stripe_customer_id&&
        inv.status==="paid"&&Number.isSafeInteger(inv.amount_paid)&&
        inv.amount_paid>=0&&typeof inv.currency==="string"){
       amount_cents=inv.amount_paid;currency=inv.currency;amountsVerified++;
     }
    }
   }catch{/* Do not invent financial amounts. */}
  }
  return {
   invoice_id:r.stripe_invoice_id,customer_number:customer.customer_number||null,
   customer_name:[customer.first_name,customer.last_name].filter(Boolean).join(" ")||"Customer",
   plan_code:member?.plan_code||null,status:r.status,eligibility:r.eligibility,
   requested_at:r.requested_at,charge_timestamp:r.charge_timestamp,
   refund_id:r.stripe_refund_id||null,
   amount_cents,currency,review_note:note?.note||null,reviewed_at:note?.reviewed_at||null
  };
 }));
 const subscriptions=members.map((m:any)=>{
  const customer:any=customers.get(m.user_id)||{};
  return {customer_name:[customer.first_name,customer.last_name].filter(Boolean).join(" ")||"Customer",
   customer_number:customer.customer_number||null,plan_code:m.plan_code,status:m.status,
   cancel_at_period_end:m.cancel_at_period_end,current_period_end:m.current_period_end,
   updated_at:m.updated_at};
 });
 const notifications=alertsResult.data||[];
 return respond({refunds:queue,subscriptions,amounts_verified:amountsVerified,
  notification_summary:{queued:notifications.filter((n:any)=>!n.sent_at&&n.attempts<3).length,
   needs_attention:notifications.filter((n:any)=>!n.sent_at&&n.attempts>=3).length,
   sent:notifications.filter((n:any)=>Boolean(n.sent_at)).length},
  limited_to_recent_records:true});
});
