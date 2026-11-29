import test from 'node:test';
import assert from 'node:assert/strict';
import {whitepagesListingUrl,prepareWhitepagesListing} from '../automation/whitepages-adapter.mjs';

test('Whitepages adapter accepts only specific on-provider listing URLs',()=>{
 assert.equal(whitepagesListingUrl('https://www.whitepages.com/name/Example-Person/Seattle-WA'),
   'https://www.whitepages.com/name/Example-Person/Seattle-WA');
 for(const bad of ['https://www.whitepages.com/','https://www.whitepages.com/suppression-requests',
  'https://www.whitepages.com/name','https://www.whitepages.com/search',
  'https://www.whitepages.com/name/Example-Person/Seattle-WA?next=anything',
  'https://www.whitepages.com.evil.com/name/Example-Person/Seattle-WA',
  'https://nuwber.com/name/Example-Person/Seattle-WA']){
   assert.throws(()=>whitepagesListingUrl(bad),bad);
 }
});
test('Whitepages adapter cannot fill a field without explicit operator approval',async()=>{
 await assert.rejects(prepareWhitepagesListing({},'https://www.whitepages.com/name/Example-Person/Seattle-WA'),/operator_approval_required/);
});
test('Whitepages adapter fills a uniquely identified field but never submits',async()=>{
 let filled=null;
 const locator={
   count:async()=>1,
   first:()=>({isVisible:async()=>true,isEnabled:async()=>true,fill:async v=>{filled=v;}})
 };
 const page={
   url:()=> 'https://www.whitepages.com/suppression-requests',
   getByLabel:()=>locator,
   getByPlaceholder:()=>{throw Error('should not need fallback')},
   locator:()=>{throw Error('should not need fallback')}
 };
 const result=await prepareWhitepagesListing(page,'https://www.whitepages.com/name/Example-Person/Seattle-WA',{operatorApproved:true});
 assert.equal(result.state,'prepared_not_submitted');
 assert.equal(filled,'https://www.whitepages.com/name/Example-Person/Seattle-WA');
});
