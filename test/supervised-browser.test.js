import test from 'node:test';
import assert from 'node:assert/strict';
import {vettedUrl,isSubmissionAction} from '../automation/supervised-browser.mjs';
test('supervised browser limits navigation to exact allowed provider hosts',()=>{
 assert.equal(vettedUrl('https://www.whitepages.com/suppression-requests'),'https://www.whitepages.com/suppression-requests');
 for(const bad of ['http://www.whitepages.com','https://whitepages.com.evil.com/',
 'https://evil.com/','https://user:pass@www.whitepages.com/',
 'https://www.whitepages.com:8443/','javascript:alert(1)']){
   assert.throws(()=>vettedUrl(bad),bad);
 }
});
test('prototype has no automated submission implementation',()=>{
 assert.equal(isSubmissionAction('Submit removal request'),true);
 assert.equal(isSubmissionAction('Fill name'),false);
});
