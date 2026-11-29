import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareApprovedFields} from '../automation/verified-form-preparer.mjs';

const approvals={
 operatorApproved:true,customerAuthorizationVerified:true,exactListingConfirmed:true,
 providerAgentPermissionApproved:true,providerFormReviewed:true
};
const spec={
 hostname:'example.org',formUrl:'https://example.org/privacy-request',
 labels:{full_name:'Full name',email:'Email address',
   listing_url:'Record link',city:'City'}
};
function fakePage({host='https://example.org/privacy-request',
  duplicates=[],hidden=[],disabled=[]}={}) {
 const calls=[];
 return {
  calls,url:()=>host,
  getByLabel:(label,{exact})=>{
   assert.equal(exact,true);
   return {
    count:async()=>duplicates.includes(label)?2:1,
    isVisible:async()=>!hidden.includes(label),
    isEnabled:async()=>!disabled.includes(label),
    fill:async(value)=>{calls.push({label,value});}
   };
  },
  click:()=>{throw Error('no clicking allowed')},
  submit:()=>{throw Error('no submission allowed')}
 };
}
test('can fill uniquely reviewed labels and never submits',async()=>{
 const page=fakePage();
 const result=await prepareApprovedFields(page,spec,
  {full_name:'Test Person',email:'fictional@example.org'},approvals);
 assert.deepEqual([result.status,result.fieldsFilled,result.finalSubmissionPerformed],
   ['prepared_not_submitted',2,false]);
 assert.equal(page.calls.length,2);
});
test('requires every server-vetted approval flag',async()=>{
 for(const field of Object.keys(approvals)){
  const page=fakePage();
  const result=await prepareApprovedFields(page,spec,{full_name:'Test Person'},
    {...approvals,[field]:false});
  assert.equal(result.status,'needs_operator');
  assert.equal(page.calls.length,0);
 }
});
test('rejects site changes, insecure routes and cross-site navigation',async()=>{
 for(const page of [
   fakePage({host:'https://elsewhere.example.org/privacy-request'}),
   fakePage({host:'https://example.org/account'})
 ]){
  const result=await prepareApprovedFields(page,spec,{full_name:'Test Person'},approvals);
  assert.equal(result.status,'needs_operator');
 }
 const page=fakePage();
 const result=await prepareApprovedFields(page,{...spec,formUrl:'http://example.org/privacy-request'},
   {full_name:'Test Person'},approvals);
 assert.equal(result.status,'needs_operator');
});
test('rejects unsupported sensitive fields and malformed input without filling',async()=>{
 for(const values of [
  {ssn:'123-45-6789'}, {birth_date:'2026-01-01'},
  {email:'not an email'}, {full_name:'Test\nPerson'},
  {listing_url:'https://attacker.example/person/test'}
 ]){
  const page=fakePage();
  const result=await prepareApprovedFields(page,spec,values,approvals);
  assert.equal(result.status,'needs_operator');
  assert.equal(page.calls.length,0);
 }
});
test('preflights all fields and fails closed if one label is ambiguous',async()=>{
 const page=fakePage({duplicates:['Email address']});
 const result=await prepareApprovedFields(page,spec,{
  full_name:'Test Person',email:'fictional@example.org'},approvals);
 assert.equal(result.status,'needs_operator');
 assert.equal(page.calls.length,0);
});
test('a disabled or hidden field is never filled',async()=>{
 for(const opts of [{hidden:['Full name']},{disabled:['Full name']}]){
  const page=fakePage(opts);
  const result=await prepareApprovedFields(page,spec,{full_name:'Test Person'},approvals);
  assert.equal(result.status,'needs_operator');
  assert.equal(page.calls.length,0);
 }
});

test('missing approved provider hostname never permits form filling',async()=>{
 const page=fakePage();
 const result=await prepareApprovedFields(page,{...spec,hostname:undefined},
   {full_name:'Test Person'},approvals);
 assert.equal(result.status,'needs_operator');
 assert.equal(page.calls.length,0);
});
