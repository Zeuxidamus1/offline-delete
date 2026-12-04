// Offline pilot only: provider names/routes are research metadata; no network or real customer input.
import {readFileSync} from "node:fs";
import {createHash,randomUUID} from "node:crypto";
import {renderAuthorizationPdf} from "./staging-pdf.js";
const evidence=JSON.parse(readFileSync(new URL("./provider-verification-batch-01.json",import.meta.url),"utf8"));
const domains=Object.freeze(["backgroundcheckers.net","publicsearcher.com","privatereports.com","personsearchers.com","privaterecords.net","peoplesearcher.com"]);
const allowed=new Map(domains.map(domain=>{
 const e=evidence.records.find(x=>x.domain===domain);
 if(!e||e.evidence_level!=="official_form"||e.candidate_workflow!=="supervised_agent_pdf"||e.dispatch_allowed!==false||e.terms_review_complete!==false)throw Error("Unexpected provider research state");
 return [domain,Object.freeze({domain,referenceRoute:e.route,requiredFields:Object.freeze([...e.required_fields])})];
}));
const user="offline-fixture-user",membershipId="offline-fixture-membership",authorizationId="offline-fixture-auth";
const caseNumber="FIXTURE-72";
const consent="I authorize Privacyducks to locate public listings associated with my submitted personal information and submit eligible opt-out requests on my behalf under my selected monthly plan. I understand that websites may require my own verification, that removals cannot be guaranteed, that I may revoke future authorization, and that signing does not by itself create a paid subscription.";
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const clone=x=>structuredClone(x);
function requireExactKeys(o,keys){if(!o||typeof o!=="object"||Array.isArray(o)||Object.keys(o).sort().join("|")!==keys.slice().sort().join("|"))throw Error("Unexpected fixture input");}
export class OfflineAgentPdfPilot {
 #jobs=new Map();#events=new Map();#state="active";#revoked=false;
 #signedAt=new Date().toISOString();
 #assertEligible(){if(this.#state!=="active"||this.#revoked)throw Error("Active authorized fixture required");}
 #job(id){const j=this.#jobs.get(id);if(!j)throw Error("Unknown pilot job");return j;}
 #snapshot(j){const {pdf,...rest}=j;return clone(rest);}
 #transition(j,state){j.state=state;j.history.push({state,at:new Date().toISOString()});}
 listProviders(){return domains.map(d=>clone(allowed.get(d)));}
 setFixtureMembership(state){if(!["active","past_due","unpaid","canceled"].includes(state))throw Error("Unknown simulated membership status");this.#state=state;}
 revokeFixtureAuthorization(){this.#revoked=true;}
 prepare(domain){
  this.#assertEligible();const e=allowed.get(domain);if(!e)throw Error("Provider not in six-site pilot");
  if([...this.#jobs.values()].some(j=>j.domain===domain))throw Error("Provider already prepared for fixture");
  const authorization={id:authorizationId,user_id:user,membership_id:membershipId,plan_code:"plus_monthly",signed_name:"Fictional Pilot",signed_at:this.#signedAt,revoked_at:null,version:"subscription-removal-v1",consent_text:consent};
  const caseRecord={user_id:user,membership_id:membershipId,authorization_id:authorizationId,status:"active"};
  const pdf=renderAuthorizationPdf({authorization,caseRecord,verifiedUserId:user,provider:"staging-fixture"});
  if(pdf.byteLength>10_000_000)throw Error("PDF exceeds 10 MB limit");
  const id=randomUUID();
  const j={id,caseNumber,domain,referenceRoute:e.referenceRoute,formTarget:"https://agent-pdf.example.invalid/mock-form",
   sandbox:true,dispatchAllowed:false,externalRequests:0,state:"review_needed",
   fields:{first_name:"Fictional",last_name:"Pilot",birth_date:"1990-01-01",city:"Fictional City",zip:"00000",state:"LA",agent_email:"agent@example.invalid",signed_authorization_pdf:"STAGING-ONLY.pdf"},
   pdfSha256:digest(pdf),pdfBytes:pdf.byteLength,pdf,history:[{state:"review_needed",at:new Date().toISOString()}]};
  // No real provider URL may be a form target. PDF is watermarked by the existing renderer.
  for(const key of e.requiredFields)if(!Object.hasOwn(j.fields,key))throw Error("Missing form field: "+key);
  this.#jobs.set(id,j);return this.#snapshot(j);
 }
 getPdf(id){return new Uint8Array(this.#job(id).pdf);}
 review(id,decision){
  this.#assertEligible();requireExactKeys(decision,["actor","approve","pdfSha256"]);
  if(decision.actor!=="fixture-operator"||decision.approve!==true)throw Error("Explicit simulated operator approval required");
  const j=this.#job(id);if(j.state!=="review_needed"||decision.pdfSha256!==j.pdfSha256)throw Error("Review state or PDF digest mismatch");
  this.#transition(j,"approved_for_simulation");return this.#snapshot(j);
 }
 simulateSubmission(id){
  this.#assertEligible();const j=this.#job(id);if(j.state!=="approved_for_simulation")throw Error("Review required before simulated submission");
  if(digest(j.pdf)!==j.pdfSha256||j.formTarget!=="https://agent-pdf.example.invalid/mock-form")throw Error("Fixture integrity failure");
  j.receiptToken=randomUUID();this.#transition(j,"awaiting_simulated_confirmation");return this.#snapshot(j);
 }
 // The event is a synthetic envelope, not Gmail and not proof of provider removal.
 ingestFixtureEmail(e){
  requireExactKeys(e,["messageId","sender","recipient","receiptToken","caseNumber","domain","kind"]);
  if(typeof e.messageId!=="string"||!/^fixture:[a-zA-Z0-9_-]{1,100}$/.test(e.messageId)||e.sender!=="receipt@example.invalid"||e.recipient!=="agent@example.invalid"||e.kind!=="request_received")throw Error("Only synthetic confirmation envelopes allowed");
  const eventHash=digest(JSON.stringify(Object.fromEntries(Object.keys(e).sort().map(k=>[k,e[k]]))));
  const prior=this.#events.get(e.messageId);
  if(prior){if(prior.eventHash!==eventHash)throw Error("Conflicting duplicate message");return {duplicate:true,job:this.#snapshot(this.#job(prior.jobId))};}
  const j=[...this.#jobs.values()].find(x=>x.receiptToken===e.receiptToken&&x.domain===e.domain&&x.caseNumber===e.caseNumber);
  if(!j||j.state!=="awaiting_simulated_confirmation")throw Error("Unmatched or unexpected confirmation");
  // An already submitted receipt may arrive while the subscription is paused. Record history only.
  this.#transition(j,"simulated_receipt_recorded");this.#events.set(e.messageId,{eventHash,jobId:j.id});
  return {duplicate:false,job:this.#snapshot(j)};
 }
 listJobs(){return [...this.#jobs.values()].map(j=>this.#snapshot(j));}
}
