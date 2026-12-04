// STAGING ONLY: end-to-end search, matching and routing acceptance contract.
// No network, live provider URLs, real profiles, provider submissions or state mutation.
// Trusted backend supplies the context; browser/customer input must never set approval flags.
import {matchIndexedCandidate} from "../../supabase/functions/_shared/candidate-match.js";
import {planRemovalTask} from "../../automation/hybrid-route-planner.mjs";
const owners=Object.freeze({"26-000001":"fictional-basic","26-000002":"fictional-plus"});
const sites=Object.freeze([
 Object.freeze({slug:"fixture-alpha",domain:"alpha.example.invalid",searchApproved:true,kind:"email"}),
 Object.freeze({slug:"fixture-beta",domain:"beta.example.invalid",searchApproved:true,kind:"form"}),
 Object.freeze({slug:"fixture-restricted",domain:"restricted.example.invalid",searchApproved:false,kind:"manual"})
]);
const norm=v=>typeof v==="string"?v.normalize("NFKC").trim().toLowerCase().replace(/\s+/g," "):"";
const phone=v=>typeof v==="string"&&/^\+1 202-555-01[0-9]{2}$/.test(v)?v.replace(/\D/g,""):"";
const address=v=>v&&[v.line1,v.city,v.state,v.zip].every(x=>typeof x==="string"&&x.trim())?[v.line1,v.city,v.state,v.zip].map(norm).join("|"):"";
const same=(a,b)=>Boolean(a&&b&&a===b);
function contextValid(c,caseNumber,now){
 return Boolean(c&&Object.hasOwn(owners,caseNumber)&&c.caseNumber===caseNumber&&c.owner===owners[caseNumber]&&
 c.fixture===true&&c.active===true&&c.paid===true&&c.signed===true&&c.consent===true&&c.revoked===false&&
 typeof c.revision==="string"&&c.revision.length>0&&Number.isFinite(Date.parse(c.periodEnd))&&Date.parse(c.periodEnd)>now&&
 norm(c.profile?.first_name)==="fictional"&&norm(c.profile?.last_name)===c.owner.slice("fictional-".length)&&
 c.profile?.city==="Test City"&&c.profile?.state==="ZZ"&&phone(c.profile.phone)&&address(c.profile.address)&&
 c.profile.address.city==="Test City"&&c.profile.address.state==="ZZ"&&c.profile.address.zip==="00000"&&/^Fixture [0-9]{1,3} Test Road$/.test(c.profile.address.line1));
}
function safeListing(value,site){
 try{const u=new URL(value);if(u.protocol!=="https:"||u.hostname!==site.domain||u.port||u.username||u.password||u.search||u.hash||!/^\/listing\/[a-z0-9-]{1,80}$/.test(u.pathname))return null;return u.href;}catch{return null;}
}
function classify(record,profile,site){
 const url=safeListing(record?.url,site);
 if(!url)return null;
 // Indexed records are leads only, never corroborated identity or proof of absence.
 if(record.source==="index"){
  const lead=matchIndexedCandidate({url,title:record.title,content:record.content},profile,site);
  return lead?{url,level:"needs_review",reason:"indexed_lead_only"}:null;
 }
 if(record.source!=="primary"||record.primarySubject!==true)return null;
 const person=record.person;
 if(!same(norm(person?.first_name),norm(profile.first_name))||!same(norm(person?.last_name),norm(profile.last_name)))return null;
 const p=phone(person.phone),a=address(person.address),expectedP=phone(profile.phone),expectedA=address(profile.address);
 // Explicit conflicting or unparseable supplied evidence must not increase confidence.
 if((person.phone!=null&&!same(p,expectedP))||(person.address!=null&&!same(a,expectedA)))return {url,level:"needs_review",reason:"conflicting_identity"};
 if(same(p,expectedP)&&same(a,expectedA))return {url,level:"strong_candidate",reason:"name_phone_address"};
 return {url,level:"needs_review",reason:"insufficient_corroboration"};
}
function providerFor(site,now){
 const base={siteSlug:site.slug,hostname:site.domain,integration_status:"verified",terms_reviewed:true,audit:{
  authorized_agent_status:"explicitly_supported",email_submission_status:"accepted_by_provider",
  evidence_type:"provider_policy",evidence_url:"https://"+site.domain+"/privacy",reviewed_at:new Date(now).toISOString(),
  candidate_email:"removal@"+site.domain}};
 return site.kind==="email"?{...base,channel:{accepted_channel:"email",automated_delivery_approved:true,recipient_email:"removal@"+site.domain}}:
 {...base,supervised_adapter_reviewed:true,channel:{accepted_channel:"form",submission_url:"https://"+site.domain+"/optout"}};
}
export async function runFixtureDiscovery({caseNumber,loadContext,discover,loadReviewedMatches=async()=>[],now=Date.now()}={}){
 if(!Object.hasOwn(owners,caseNumber)||typeof loadContext!=="function"||typeof discover!=="function")throw Error("fixture_context_required");
 const initial=await loadContext(caseNumber);
 if(!contextValid(initial,caseNumber,now))return {sandbox:true,status:"blocked",sites:[],external_requests:0,submitted:false,removed:false};
 const unchanged=async()=>{const current=await loadContext(caseNumber);return contextValid(current,caseNumber,now)&&current.revision===initial.revision;};
 const outcomes=[];
 for(const site of sites){
  if(!await unchanged())return {sandbox:true,status:"authorization_changed",sites:[],external_requests:0,submitted:false,removed:false};
  if(!site.searchApproved){outcomes.push({site:site.slug,status:"manual_required",candidates:[]});continue;}
  let results;
  try{
   // Only ordinary name and coarse location enter the fictional search adapter.
   // Phone/address corroboration is local, not disclosed in the search query.
   results=await discover({fixture:true,site:site.slug,query:{first_name:initial.profile.first_name,last_name:initial.profile.last_name,city:initial.profile.city,state:initial.profile.state}});
   if(!Array.isArray(results)||results.length>20)throw Error("invalid_fixture_result");
  }catch{outcomes.push({site:site.slug,status:"unable_to_check",candidates:[]});continue;}
  if(!await unchanged())return {sandbox:true,status:"authorization_changed",sites:[],external_requests:0,submitted:false,removed:false};
  const candidates=new Map();
  for(const record of results){
   const candidate=classify(record,initial.profile,site);
   if(!candidate)continue;
   const prior=candidates.get(candidate.url);
   if(prior){ // duplicated or conflicting representations cannot strengthen an identity.
    candidates.set(candidate.url,{url:candidate.url,level:"needs_review",reason:"duplicate_listing_evidence"});
   }else candidates.set(candidate.url,candidate);
  }
  const reviewed=await loadReviewedMatches({caseNumber,owner:initial.owner,revision:initial.revision,site:site.slug});
  if(!Array.isArray(reviewed))throw Error("invalid_review_store");
  if(!await unchanged())return {sandbox:true,status:"authorization_changed",sites:[],external_requests:0,submitted:false,removed:false};
  const items=[...candidates.values()].map(c=>{
   // Explicit case-bound, current review is still required for the existing
   // execution gates. A high-confidence match is not itself permission to send.
   const matches=reviewed.filter(r=>r&&r.caseNumber===caseNumber&&r.owner===initial.owner&&r.revision===initial.revision&&r.site===site.slug&&r.url===c.url&&r.confirmed===true);
   const confirmed=c.level==="strong_candidate"&&matches.length===1;
   const route=confirmed?planRemovalTask({caseState:{entitlementVerified:true,signedAuthorizationVerified:true,exactRecordConfirmed:true},provider:providerFor(site,now),now:new Date(now).toISOString()}):null;
   return {...c,confirmed,route:route?{channel:route.channel,state:route.state}:null,submitted:false,removed:false};
  });
  outcomes.push({site:site.slug,status:items.length?"candidates_found":"no_candidates_in_checked_results",candidates:items});
 }
 if(!await unchanged())return {sandbox:true,status:"authorization_changed",sites:[],external_requests:0,submitted:false,removed:false};
 return {sandbox:true,status:outcomes.some(x=>x.status==="unable_to_check")?"partial":"checked",sites:outcomes,external_requests:0,submitted:false,removed:false};
}
