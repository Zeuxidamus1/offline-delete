import test from "node:test";
import assert from "node:assert/strict";
import {OfflineAgentPdfPilot} from "../staging/phase2/offline-agent-pdf-pilot.mjs";
const approve=(p,j)=>p.review(j.id,{actor:"fixture-operator",approve:true,pdfSha256:j.pdfSha256});
const envelope=(j,overrides={})=>({messageId:"fixture:receipt-"+j.id,sender:"receipt@example.invalid",recipient:"agent@example.invalid",receiptToken:j.receiptToken,caseNumber:j.caseNumber,domain:j.domain,kind:"request_received",...overrides});
test("six official-form candidates use one isolated PDF and confirmation workflow",()=>{
 const p=new OfflineAgentPdfPilot();const providers=p.listProviders();assert.equal(providers.length,6);
 for(const provider of providers){
  const j=p.prepare(provider.domain);assert.equal(j.state,"review_needed");assert.equal(j.dispatchAllowed,false);
  assert.equal(j.formTarget,"https://agent-pdf.example.invalid/mock-form");assert.notEqual(j.referenceRoute,j.formTarget);
  const pdf=p.getPdf(j.id);assert.equal(new TextDecoder().decode(pdf.slice(0,8)),"%PDF-1.4");
  assert.ok(pdf.length<10_000_000);assert.equal(j.fields.agent_email,"agent@example.invalid");
  assert.throws(()=>p.simulateSubmission(j.id),/Review required/);
  approve(p,j);const s=p.simulateSubmission(j.id);assert.equal(s.state,"awaiting_simulated_confirmation");
  const e=envelope(s);const receipt=p.ingestFixtureEmail(e);assert.equal(receipt.job.state,"simulated_receipt_recorded");assert.equal(receipt.job.externalRequests,0);
  assert.equal(p.ingestFixtureEmail(e).duplicate,true);
  assert.throws(()=>p.simulateSubmission(j.id));
 }
 assert.equal(p.listJobs().length,6);assert.ok(p.listJobs().every(j=>j.state!=="verified_removed"));
});
test("unknown providers, missing review, PDF digest mismatch, duplicate prep and fake live events rejected",()=>{
 const p=new OfflineAgentPdfPilot();assert.throws(()=>p.prepare("spokeo.com"));assert.throws(()=>p.prepare("https://backgroundcheckers.net/"));
 const j=p.prepare("backgroundcheckers.net");assert.throws(()=>p.prepare(j.domain));assert.throws(()=>p.review(j.id,{actor:"admin",approve:true,pdfSha256:j.pdfSha256}));assert.throws(()=>p.review(j.id,{actor:"fixture-operator",approve:true,pdfSha256:"wrong"}));
 const copy=p.getPdf(j.id);copy[0]=0;assert.equal(p.getPdf(j.id)[0],37);approve(p,j);
 const s=p.simulateSubmission(j.id);assert.throws(()=>p.ingestFixtureEmail(envelope(s,{sender:"support@backgroundcheckers.net"})));assert.throws(()=>p.ingestFixtureEmail(envelope(s,{domain:"publicsearcher.com"})));assert.throws(()=>p.ingestFixtureEmail(envelope(s,{receiptToken:"wrong"})));assert.throws(()=>p.ingestFixtureEmail(envelope(s,{caseNumber:"other-case"})));assert.throws(()=>p.ingestFixtureEmail({...envelope(s),link:"https://example.com"}));assert.throws(()=>p.ingestFixtureEmail(envelope(s,{kind:"verified_removed"})));
 const e=envelope(s);p.ingestFixtureEmail(e);assert.throws(()=>p.ingestFixtureEmail({...e,domain:"publicsearcher.com"}),/Conflicting duplicate/);
 assert.throws(()=>p.ingestFixtureEmail({...e,messageId:"fixture:second-message"}),/Unexpected|unexpected/);
});
test("past due, unpaid, canceled and revoked fixtures cannot prepare, approve or submit new work",()=>{
 for(const state of ["past_due","unpaid","canceled"]){const p=new OfflineAgentPdfPilot();const j=p.prepare("backgroundcheckers.net");p.setFixtureMembership(state);assert.throws(()=>p.prepare("publicsearcher.com"));assert.throws(()=>approve(p,j));p.setFixtureMembership("active");approve(p,j);p.setFixtureMembership(state);assert.throws(()=>p.simulateSubmission(j.id));p.setFixtureMembership("active");const s=p.simulateSubmission(j.id);p.setFixtureMembership(state);assert.equal(p.ingestFixtureEmail(envelope(s)).job.state,"simulated_receipt_recorded");}
 const p=new OfflineAgentPdfPilot();const j=p.prepare("backgroundcheckers.net");approve(p,j);p.revokeFixtureAuthorization();assert.throws(()=>p.simulateSubmission(j.id));assert.throws(()=>p.prepare("publicsearcher.com"));
});
