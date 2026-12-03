// Staging-only read-only billing preview. Never cancels or refunds.
import {createClient} from "npm:@supabase/supabase-js@2.119.2";
import {cancellationPreview,membershipPreview} from "./billing-preview.mjs";
const project="__STAGING_PROJECT_URL__";
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async req=>{
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),key=Deno.env.get("STRIPE_SECRET_KEY")||"";
 if(url!==project||!service||!key.startsWith("sk_test_")||Deno.env.get("SUBSCRIPTION_LIVE_APPROVED")==="true")return reply({error:"Staging only"},503);
 const expected=Deno.env.get("STAGING_BILLING_CHECK_TOKEN")||"",supplied=req.headers.get("x-staging-check-token")||"";
 if(expected.length<32||expected.length>256||supplied.length<32||supplied.length>256)return reply({error:"Unauthorized"},403);
 const dig=async(s:string)=>new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));
 const [a,b]=await Promise.all([dig(expected),dig(supplied)]);let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];if(diff)return reply({error:"Unauthorized"},403);
 try{
 const db=createClient(url,service,{auth:{persistSession:false}});
 const allowed=await db.from("staging_phase2_allowed_users").select("user_id").limit(2);
 if(allowed.error||allowed.data?.length!==1)return reply({error:"Fixture unavailable"},503);
 const user=allowed.data[0].user_id;
 const m=await db.from("customer_memberships").select("user_id,plan_code,stripe_subscription_id,stripe_customer_id").eq("user_id",user).eq("status","active").maybeSingle();
 if(m.error||!m.data)return reply({error:"Active fixture unavailable"},409);
 const get=async(path:string)=>{const r=await fetch("https://api.stripe.com/v1/"+path,{headers:{Authorization:"Bearer "+key,"Stripe-Version":"2025-02-24.acacia"},signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error("Stripe unavailable");return r.json()};
 const id=m.data.stripe_subscription_id;
 if(!/^sub_[A-Za-z0-9]+$/.test(id||""))return reply({error:"Invalid fixture"},409);
 const [sub,history]=await Promise.all([get("subscriptions/"+encodeURIComponent(id)+"?expand%5B%5D=latest_invoice"),get("invoices?subscription="+encodeURIComponent(id)+"&limit=100")]);
 if(sub.id!==id||sub.customer!==m.data.stripe_customer_id||sub.metadata?.user_id!==user||sub.metadata?.plan_code!==m.data.plan_code||sub.livemode!==false||history.has_more!==false||!Array.isArray(history.data))return reply({error:"Unverified history"},409);
 const price=Deno.env.get(m.data.plan_code==="basic_monthly"?"STRIPE_BASIC_MONTHLY_PRICE_ID":"STRIPE_PLUS_MONTHLY_PRICE_ID");
 return reply({sandbox:true,membership:membershipPreview(sub,price),cancellation:cancellationPreview({subscription:sub,invoices:history.data,now:Math.floor(Date.now()/1000)}),stripe_writes:0});
 }catch{return reply({error:"Billing preview unavailable"},503)}
});
