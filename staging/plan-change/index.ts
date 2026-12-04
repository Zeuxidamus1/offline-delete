// Staging-only, read-only Stripe plan-change preview. No subscription update endpoint.
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const PROJECT="https://axplxnnqsdfxtvgcgvnj.supabase.co";
const headers={"Access-Control-Allow-Origin":"null","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS","Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
const plans={basic_monthly:{cents:1299,price:"price_1UiTIH2HuTlbtd8V8qHWCR4G"},plus_monthly:{cents:1999,price:"price_1UiTIs2HuTlbtd8Vr0Ax3z1j"}};
const open=["active","trialing","past_due","unpaid","incomplete"];
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),key=Deno.env.get("STRIPE_SECRET_KEY")||"";
 if(url!==PROJECT||!anon||!service||!key.startsWith("sk_test_")||Deno.env.get("SUBSCRIPTION_LIVE_APPROVED")==="true"||Deno.env.get("SUBSCRIPTION_CHECKOUT_ENABLED")==="true"||Deno.env.get("STRIPE_BASIC_MONTHLY_PRICE_ID")!==plans.basic_monthly.price||Deno.env.get("STRIPE_PLUS_MONTHLY_PRICE_ID")!==plans.plus_monthly.price)return reply({error:"Staging only"},503);
 const token=req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
 if(!token)return reply({error:"Sign in required"},401);
 try{
 const {data:{user},error}=await createClient(url,anon,{auth:{persistSession:false}}).auth.getUser(token);
 if(error||!user||user.is_anonymous||!user.email_confirmed_at||!((user.id==="33abdba2-1d4a-4a06-bf4e-521c878007c8"&&user.email==="test.basic@example.com")||(user.id==="7f4eeec2-a95a-4d72-9b61-d08e4d5d7398"&&user.email==="test.plus@example.com")))return reply({error:"Fictional test account required"},403);
 const raw=await req.text();if(raw.length>512)return reply({error:"Invalid request"},400);
 let input:any;try{input=JSON.parse(raw)}catch{return reply({error:"Invalid request"},400)}
 if(input?.action!=="preview"||!["basic_monthly","plus_monthly"].includes(input.target_plan)||Object.keys(input).some(k=>!["action","target_plan"].includes(k)))return reply({error:"Preview only"},400);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const allow=await db.from("staging_phase2_allowed_users").select("user_id").eq("user_id",user.id).maybeSingle();
 if(allow.error||!allow.data)return reply({error:"Fictional test account required"},403);
 const members=await db.from("customer_memberships").select("id,user_id,plan_code,status,stripe_subscription_id,stripe_customer_id,current_period_end").eq("user_id",user.id).in("status",open);
 if(members.error)return reply({error:"Membership verification unavailable"},503);
 const m=members.data?.[0];
 if(members.data?.length!==1||!m||m.status!=="active"||!(m.plan_code in plans)||m.plan_code===input.target_plan||!(Date.parse(m.current_period_end)>Date.now())||!/^sub_[A-Za-z0-9]+$/.test(m.stripe_subscription_id)||!/^cus_[A-Za-z0-9]+$/.test(m.stripe_customer_id))return reply({error:"One active paid subscription and a different plan are required"},409);
 const from=plans[m.plan_code as keyof typeof plans],to=plans[input.target_plan as keyof typeof plans];
 async function stripe(path:string,body?:URLSearchParams){
  const res=await fetch("https://api.stripe.com/v1/"+path,{method:body?"POST":"GET",headers:{Authorization:"Bearer "+key,"Stripe-Version":"2025-02-24.acacia",...(body?{"Content-Type":"application/x-www-form-urlencoded"}:{})},...(body?{body}:{}),signal:AbortSignal.timeout(12000)});
  if(!res.ok)throw Error("Stripe preview unavailable");return await res.json();
 }
 const s=await stripe("subscriptions/"+encodeURIComponent(m.stripe_subscription_id)+"?expand%5B%5D=latest_invoice");
 const item=s.items?.data?.[0],now=Math.floor(Date.now()/1000);
 if(s.livemode!==false||s.id!==m.stripe_subscription_id||s.customer!==m.stripe_customer_id||s.metadata?.user_id!==user.id||s.metadata?.plan_code!==m.plan_code||s.status!=="active"||s.cancel_at_period_end||s.pending_update||s.schedule||s.test_clock||s.collection_method!=="charge_automatically"||s.latest_invoice?.status!=="paid"||s.latest_invoice?.paid!==true||s.items?.data?.length!==1||item?.price?.id!==from.price||item?.price?.unit_amount!==from.cents||item?.quantity!==1||!/^si_[A-Za-z0-9]+$/.test(item.id)||!Number.isSafeInteger(s.current_period_start)||!Number.isSafeInteger(s.current_period_end)||now<s.current_period_start||now>=s.current_period_end)return reply({error:"Stripe subscription needs review before a plan change"},409);
 const price=await stripe("prices/"+encodeURIComponent(to.price));
 if(price.livemode!==false||price.id!==to.price||!price.active||price.currency!=="usd"||price.unit_amount!==to.cents||price.recurring?.interval!=="month"||price.recurring?.interval_count!==1)return reply({error:"Plan price verification failed"},503);
 const invoice=await stripe("invoices/create_preview",new URLSearchParams({customer:m.stripe_customer_id,subscription:m.stripe_subscription_id,"subscription_details[items][0][id]":item.id,"subscription_details[items][0][price]":to.price,"subscription_details[items][0][quantity]":"1","subscription_details[proration_behavior]":"always_invoice","subscription_details[proration_date]":String(now)}));
 if(invoice.livemode!==false||invoice.customer!==m.stripe_customer_id||invoice.currency!=="usd"||invoice.lines?.has_more!==false||!Array.isArray(invoice.lines?.data)||!Number.isSafeInteger(invoice.amount_due))return reply({error:"Invoice preview could not be verified"},503);
 const lines=invoice.lines.data.filter((l:any)=>l.proration===true&&l.period?.start===now);
 if(!lines.length||lines.some((l:any)=>!Number.isSafeInteger(l.amount)||l.currency!=="usd"))return reply({error:"Proration lines unavailable"},503);
 const adjustment=lines.reduce((sum:number,l:any)=>sum+l.amount,0);
 if(!Number.isSafeInteger(adjustment))return reply({error:"Invalid proration"},503);
 return reply({sandbox:true,preview_only:true,current_plan:m.plan_code,target_plan:input.target_plan,current_monthly_cents:from.cents,target_monthly_cents:to.cents,proration_cents:adjustment,preview_invoice_amount_due_cents:invoice.amount_due,currency:"usd",quoted_at:new Date(now*1000).toISOString(),period_end:new Date(s.current_period_end*1000).toISOString(),message:"Estimate only. No subscription, invoice, credit or payment was created or changed."});
 }catch{return reply({error:"Plan preview temporarily unavailable"},503);}
});
