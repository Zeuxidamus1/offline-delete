import {clients,stripeClient,authUser,rate,getProject,save,response,fail,env} from "../_shared/studio-server.ts";
import {DEFAULTS,createProject,command,customerView,due,stats,DomainError,event} from "../_shared/domain.mjs";
const safe=(p:any,u:any)=>u.role==="admin"?p:customerView(p);
const str=(x:any,n=2000)=>String(x??"").trim().slice(0,n);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async req=>{
 const origin=req.headers.get("origin")||"",allowed=env("STUDIO_APP_ORIGIN");
 if(!allowed||origin!==allowed)return response({error:"Origin not allowed"},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{"Access-Control-Allow-Origin":allowed,"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin"}});
 if(req.method!=="POST")return response({error:"Method not allowed"},405,allowed);
 const reply=(data:any,status=200)=>response(data,status,allowed);
 try{
  const raw=await req.text();if(raw.length>1500000)throw new DomainError("Request too large",413);
  const {path,method,body:b={}}=JSON.parse(raw);const {db,auth}=clients();
  const cfg=await db.from("studio_config").select("pricing").eq("id",true).single();fail(cfg.error);
  if(path==="config")return reply({brand:env("STUDIO_BRAND")||"Parish Digital",domain:"parishdigital.net",demo:false,pricing:cfg.data.pricing});
  if(path==="inquiry"&&method==="POST"){
   const ip=req.headers.get("cf-connecting-ip")||"unknown";await rate(db,"contact:"+ip,5,3600);
   if(!str(b.name)||!str(b.email).includes("@")||!str(b.message))throw new DomainError("Name, email and message required");
   const r=await db.from("studio_inquiries").insert({name:str(b.name,100),email:str(b.email,200),message:str(b.message)});fail(r.error);return reply({ok:true},201);
  }
  const u=await authUser(req,auth,db);await rate(db,"user:"+u.id,120,60);
  if(path==="me")return reply({user:u});
  if(path==="projects"&&method==="GET"){
   let query=db.from("studio_projects").select("payload").order("created_at",{ascending:false});if(u.role!=="admin")query=query.eq("owner_id",u.id);
   const r=await query;fail(r.error);const projects=r.data.map((o:any)=>o.payload);
   const inquiries=u.role==="admin"?await db.from("studio_inquiries").select("*").order("created_at",{ascending:false}):{data:[],error:null};fail(inquiries.error);
   return reply({projects:projects.map((p:any)=>safe(p,u)),stats:u.role==="admin"?stats(projects):null,inquiries:inquiries.data.map((x:any)=>({...x,at:x.created_at}))});
  }
  if(path==="projects"&&method==="POST"){if(u.role!=="customer")throw new DomainError("Customer account required",403);const p=createProject(u,cfg.data.pricing);const r=await db.from("studio_projects").insert({id:p.id,owner_id:u.id,payload:p});fail(r.error);return reply({project:customerView(p)},201)}
  if(path==="pricing"&&method==="POST"){if(u.role!=="admin")throw new DomainError("Administrator required",403);const pricing={...cfg.data.pricing};for(const k of Object.keys(DEFAULTS)){if(b[k]===undefined)continue;const n=Number(b[k]);if(!Number.isInteger(n)||n<1||n>(["minutes","revisionRounds"].includes(k)?600:1000000))throw new DomainError("Invalid price or allowance");pricing[k]=n}const r=await db.from("studio_config").update({pricing,updated_at:new Date().toISOString()}).eq("id",true);fail(r.error);return reply({pricing})}
  const m=String(path).match(/^projects\/([0-9a-f-]+)(?:\/([\w-]+))?$/i);if(!m||!uuid.test(m[1]))throw new DomainError("Not found",404);
  const row=await getProject(db,m[1],u),p=row.payload,action=m[2];
  if(method==="GET"&&!action)return reply({project:safe(p,u)});
  if(method!=="POST")throw new DomainError("Method not allowed",405);
  if(action==="checkout"){
   if(u.role!=="customer"||b.confirm!==true)throw new DomainError("Customer billing authorization required",403);
   const stripe=stripeClient(),kind=b.kind,quoteId=kind==="quote"?b.quoteId:null,amount=due(p,kind,quoteId);
   let q=db.from("studio_checkout_attempts").select("*").eq("project_id",p.id).eq("kind",kind).in("status",["creating","open"]);q=quoteId?q.eq("quote_id",quoteId):q.is("quote_id",null);
   let a=await q.maybeSingle();fail(a.error);
   if(a.data?.stripe_session_id){const previous=await stripe.checkout.sessions.retrieve(a.data.stripe_session_id);if(previous.status==="open"&&previous.url)return reply({checkoutUrl:previous.url});if(previous.status!=="expired")throw new DomainError("Payment is awaiting confirmation",409);fail((await db.from("studio_checkout_attempts").update({status:"expired"}).eq("id",a.data.id).in("status",["creating","open"])).error);a={data:null,error:null}}
   if(!a.data){a=await db.from("studio_checkout_attempts").insert({project_id:p.id,kind,quote_id:quoteId,amount_cents:amount}).select().single();if(a.error)throw new DomainError("Checkout already being prepared. Try again.",409)}
   const attempt=a.data,metadata={studio:"web-v1",project_id:p.id,attempt_id:attempt.id,kind,quote_id:quoteId||""};
   const priceData={currency:"usd",unit_amount:amount,product_data:{name:kind==="deposit"?"Website project deposit":kind==="balance"?"Website project final payment":kind==="maintenance"?"Website maintenance":"Approved website service quote"},...(kind==="maintenance"?{recurring:{interval:"month" as const}}:{})};
   const params:any={mode:kind==="maintenance"?"subscription":"payment",line_items:[{price_data:priceData,quantity:1}],customer_email:u.email,client_reference_id:p.id,metadata,success_url:allowed+"/#project/"+p.id,cancel_url:allowed+"/#project/"+p.id,integration_identifier:"bayou_web_studio_zvpkndhr"};
   if(kind==="maintenance")params.subscription_data={metadata};else{params.invoice_creation={enabled:true};params.payment_intent_data={metadata}}
   const session=await stripe.checkout.sessions.create(params,{idempotencyKey:"studio:"+attempt.id});
   if(session.livemode||!session.url)throw new DomainError("Invalid sandbox checkout",503);
   fail((await db.from("studio_checkout_attempts").update({stripe_session_id:session.id,status:"open"}).eq("id",attempt.id).eq("status","creating")).error);
   return reply({checkoutUrl:session.url});
  }
  if(action==="cancel-maintenance"){if(u.role!=="customer"||p.subscription.status!=="active"||!p.subscription.subscriptionId)throw new DomainError("Active subscription required",403);const stripe=stripeClient();await stripe.subscriptions.update(p.subscription.subscriptionId,{cancel_at_period_end:true},{idempotencyKey:"studio-cancel:"+p.id});return reply({project:safe(p,u),pending:true})}
  if(action==="upload"){
   const type=str(b.type,50),name=str(b.name,150);if(!["image/png","image/jpeg","image/webp","application/pdf"].includes(type)||!name)throw new DomainError("Invalid file type");
   const bytes=Uint8Array.from(atob(String(b.data||"")),c=>c.charCodeAt(0));if(!bytes.length||bytes.length>1000000)throw new DomainError("File must be under 1 MB");
   const ascii=(s:number,e:number)=>new TextDecoder().decode(bytes.slice(s,e));
   const magic=(type==="image/png"&&bytes[0]===137&&ascii(1,4)==="PNG")||(type==="image/jpeg"&&bytes[0]===255&&bytes[1]===216)||(type==="image/webp"&&ascii(0,4)==="RIFF"&&ascii(8,12)==="WEBP")||(type==="application/pdf"&&ascii(0,5)==="%PDF-");if(!magic)throw new DomainError("File content does not match type");
   const storagePath=p.id+"/"+crypto.randomUUID();const upload=await db.storage.from("studio-private").upload(storagePath,bytes,{contentType:type,upsert:false});fail(upload.error);
   command(p,"attachment",{name,path:storagePath},u.role);try{await save(db,row,p)}catch(e){await db.storage.from("studio-private").remove([storagePath]);throw e}return reply({project:safe(p,u)});
  }
  if(action==="download"){const file=p.attachments.find((f:any)=>f.path===b.path);if(!file)throw new DomainError("Attachment not found",404);const r=await db.storage.from("studio-private").createSignedUrl(file.path,60,{download:file.name});fail(r.error);return reply({url:r.data.signedUrl,name:file.name})}
  if(action!=="command"||b.action==="attachment")throw new DomainError("Action not allowed",403);
  command(p,b.action,b.input,u.role);await save(db,row,p);
  // The durable outbox is staged for notification delivery. Never send to old business recipients.
  if(p.events[0]){const out=await db.from("studio_notification_outbox").upsert({project_id:p.id,dedupe_key:p.events[0].id,kind:b.action},{onConflict:"dedupe_key",ignoreDuplicates:true});if(out.error)console.error("Studio notification enqueue failed")}
  return reply({project:safe(p,u)});
 }catch(e){return reply({error:e instanceof DomainError?e.message:"Unexpected service error"},e instanceof DomainError?e.status:500)}
});
