import test from "node:test";
import assert from "node:assert/strict";
import {runFixtureDiscovery} from "../staging/lifecycle/discovery-routing.mjs";
const now=Date.parse("2026-12-03T22:00:00Z");
const owner="fictional-basic",caseNumber="26-000001";
const profile={first_name:"Fictional",last_name:"Basic",city:"Test City",state:"ZZ",phone:"+1 202-555-0101",address:{line1:"Fixture 1 Test Road",city:"Test City",state:"ZZ",zip:"00000"}};
const context={fixture:true,caseNumber,owner,active:true,paid:true,signed:true,consent:true,revoked:false,revision:"fixture-revision-1",periodEnd:"2027-01-03T22:00:00Z",profile};
const listing=(site,slug="fictional-basic")=>"https://"+site.replace("fixture-","")+".example.invalid/listing/"+slug;
const primary=(site,person=profile,slug)=>({source:"primary",primarySubject:true,url:listing(site,slug),person});
const review=(site,url,override={})=>({caseNumber,owner,revision:context.revision,site,url,confirmed:true,...override});
const run=(overrides={})=>runFixtureDiscovery({caseNumber,now,loadContext:async()=>structuredClone(context),discover:async()=>[],...overrides});
test("bounded discovery, strong match, and case-bound routing use existing route planner",async()=>{
 const called=[];
 const r=await run({discover:async x=>{called.push(x);return [primary(x.site)];},loadReviewedMatches:async ({site})=>[review(site,listing(site))]});
 assert.equal(called.length,2);assert.ok(called.every(x=>!Object.hasOwn(x.query,"phone")&&!Object.hasOwn(x.query,"address")));
 assert.deepEqual(r.sites.map(s=>[s.site,s.status]),[["fixture-alpha","candidates_found"],["fixture-beta","candidates_found"],["fixture-restricted","manual_required"]]);
 assert.deepEqual(r.sites[0].candidates[0].route,{channel:"email",state:"eligible_for_existing_dispatch_gate"});
 assert.deepEqual(r.sites[1].candidates[0].route,{channel:"browser",state:"supervised_prepare"});
 assert.equal(r.external_requests,0);assert.equal(r.submitted,false);assert.equal(r.removed,false);
 assert.ok(!JSON.stringify(r).includes(profile.phone));assert.ok(!JSON.stringify(r).includes(profile.address.line1));
});
test("same name, relatives, misleading titles, conflicting details and offsite URLs cannot route",async()=>{
 const r=await run({discover:async({site})=>[
  primary(site,{...profile,phone:"+1 202-555-0102"},"same-name"),
  primary(site,{first_name:"Fictional",last_name:"Basic"},"name-only"),
  {...primary(site,profile,"relative"),primarySubject:false},
  primary(site,{...profile,last_name:"Different"},"other"),
  {...primary(site),url:"https://alpha.example.invalid.evil.invalid/listing/fake"},
  {...primary(site),url:listing(site,"with-query")+"?token=fiction"},
  {source:"index",url:listing(site,"indexed"),title:"Fictional Basic - Public Records"},
  primary(site,profile,"duplicate"),primary(site,profile,"duplicate")
 ],loadReviewedMatches:async({site})=>["same-name","name-only","indexed","duplicate"].map(x=>review(site,listing(site,x)))});
 assert.equal(r.sites[0].candidates.length,4);
 assert.ok(r.sites[0].candidates.every(x=>!x.confirmed&&x.route===null&&x.level==="needs_review"));
});
test("strong matches remain unconfirmed without current, owner-bound, unique review",async()=>{
 for(const change of [{owner:"fictional-plus"},{caseNumber:"26-000002"},{revision:"old"},{confirmed:false}]){
  const r=await run({discover:async({site})=>[primary(site)],loadReviewedMatches:async({site})=>[review(site,listing(site),change)]});
  assert.equal(r.sites[0].candidates[0].level,"strong_candidate");assert.equal(r.sites[0].candidates[0].route,null);
 }
 const r=await run({discover:async({site})=>[primary(site)]});assert.equal(r.sites[0].candidates[0].confirmed,false);
});
test("revocation and expired, unpaid or wrong-owner cases never query sources",async()=>{
 for(const changes of [{paid:false},{signed:false},{consent:false},{revoked:true},{active:false},{periodEnd:"2026-12-01T00:00:00Z"},{owner:"fictional-plus"},{fixture:false}]){
  let count=0;const r=await run({loadContext:async()=>({...context,...changes}),discover:async()=>{count++;return []}});
  assert.equal(r.status,"blocked");assert.equal(count,0);
 }
 let calls=0,revoked=false;
 const r=await run({loadContext:async()=>({...context,revoked}),discover:async()=>{calls++;revoked=true;return []}});
 assert.equal(r.status,"authorization_changed");assert.equal(calls,1);assert.deepEqual(r.sites,[]);
});
test("partial errors and no candidates do not imply removal or provider absence",async()=>{
 const r=await run({discover:async({site})=>{if(site==="fixture-alpha")throw Error("mock blocked");return [];}});
 assert.equal(r.status,"partial");assert.equal(r.sites[0].status,"unable_to_check");assert.equal(r.sites[1].status,"no_candidates_in_checked_results");assert.equal(r.removed,false);
 const bounded=await run({discover:async({site})=>Array.from({length:21},()=>primary(site))});assert.equal(bounded.sites[0].status,"unable_to_check");
});
