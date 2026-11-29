import {createClient} from "npm:@supabase/supabase-js@2.119.2";
const cors={"Access-Control-Allow-Origin":"https://privacyducks.com","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS"};
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async request=>{
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(request.method!=="POST")return json({error:"Method not allowed"},405);
 const secret=Deno.env.get("STRIPE_SECRET_KEY");
 if(!secret||Deno.env.get("SUBSCRIPTION_PORTAL_ENABLED")!=="true")
  return json({error:"Subscription management is not open yet"},503);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const token=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 if(!url||!anon||!service||!token)return json({error:"Sign in required"},401);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:{user},error}=await auth.auth.getUser(token);
 if(error||!user||user.is_anonymous)return json({error:"Sign in required"},401);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const {data:membership,error:membershipError}=await db.from("customer_memberships")
  .select("stripe_customer_id").eq("user_id",user.id)
  .not("stripe_customer_id","is",null).order("created_at",{ascending:false}).limit(1).maybeSingle();
 if(membershipError||!membership?.stripe_customer_id)return json({error:"No billing account found"},404);
 const form=new URLSearchParams({customer:membership.stripe_customer_id,return_url:"https://privacyducks.com/managed.html"});
 try{
  const res=await fetch("https://api.stripe.com/v1/billing_portal/sessions",{
   method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/x-www-form-urlencoded"},body:form
  });
  if(!res.ok)return json({error:"Subscription management is temporarily unavailable"},503);
  const session=await res.json();
  const portal=new URL(session.url);
  if(portal.protocol!=="https:"||!["billing.stripe.com","stripe.com"].includes(portal.hostname))
   return json({error:"Unexpected billing destination"},503);
  return json({portal_url:portal.href});
 }catch{return json({error:"Subscription management is temporarily unavailable"},503)}
});
