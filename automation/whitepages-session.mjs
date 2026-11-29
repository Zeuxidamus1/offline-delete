// First runnable supervised Whitepages session. No automatic submission.
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {startSupervisedSession} from './supervised-browser.mjs';
import {prepareWhitepagesListing,whitepagesListingUrl} from './whitepages-adapter.mjs';

const rl=createInterface({input:stdin,output:stdout});
let browser;
try{
  const raw=await rl.question('Paste the exact public Whitepages listing URL: ');
  const url=whitepagesListingUrl(raw.trim());
  const ack=await rl.question('Have you verified the identity, authorization and correct listing? Type PREPARE: ');
  if(ack!=='PREPARE')throw Error('operator_approval_required');
  ({browser}=await startSupervisedSession('https://www.whitepages.com/suppression-requests'));
  const page=browser.contexts()[0].pages()[0];
  const result=await prepareWhitepagesListing(page,url,{operatorApproved:true});
  stdout.write(result.state+': '+result.manualStep+'\n');
  stdout.write('No request has been submitted. Complete any phone or identity verification manually.\n');
  await rl.question('Press Enter to close the browser. ');
}catch(e){
  process.stderr.write('Stopped safely: '+(e instanceof Error?e.message:'unavailable')+'\n');
  process.exitCode=1;
}finally{
  if(browser)await browser.close();
  rl.close();
}
