// Privacyducks supervised browser prototype.
// Local operator-only utility. Not connected to customer APIs or autonomous dispatch.
// Usage: cd automation && npm install && npx playwright install chromium
//        node supervised-browser.mjs https://www.whitepages.com/suppression-requests
// Never add customer PII to command arguments, logs, screenshots, or git.
const ALLOWED_HOSTS = new Set([
  'whitepages.com','www.whitepages.com',
  'truepeoplesearch.com','www.truepeoplesearch.com',
  'fastpeoplesearch.com','www.fastpeoplesearch.com',
  'familytreenow.com','www.familytreenow.com',
  'nuwber.com','www.nuwber.com',
  'clustrmaps.com','www.clustrmaps.com',
  'cocofinder.com','www.cocofinder.com',
  'thatsthem.com','www.thatsthem.com',
  'usphonebook.com','www.usphonebook.com',
  'veripages.com','www.veripages.com'
]);
export function vettedUrl(value){
  let url;
  try{url=new URL(value)}catch{throw Error('invalid_provider_url')}
  if(url.protocol!=='https:'||url.username||url.password||
     !ALLOWED_HOSTS.has(url.hostname.toLowerCase()))throw Error('unapproved_provider_url');
  if(url.port&&url.port!=='443')throw Error('unapproved_provider_port');
  url.hash='';
  return url.href;
}
export function isSubmissionAction(label){
  return /(?:^|\\b)(?:submit|send|remove|confirm|verify|complete|finish|delete|continue)(?:\\b|$)/i.test(String(label));
}
export async function startSupervisedSession(providerUrl){
  const url=vettedUrl(providerUrl);
  const {chromium}=await import('playwright');
  const browser=await chromium.launch({headless:false});
  const context=await browser.newContext({acceptDownloads:false});
  const page=await context.newPage();
  // Prevent accidental navigation from the approved provider to an unrelated site.
  await page.route('**/*',async route=>{
    const request=route.request();
    if(!request.isNavigationRequest())return route.continue();
    try{vettedUrl(request.url());return route.continue();}
    catch{return route.abort();}
  });
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
  console.log('Opened approved provider. No form has been submitted.');
  console.log('Operator must review requirements, authorization, and all verification.');
  // No automatic clicks or submissions. A provider-specific adapter can be added
  // only after its live form, access conditions and authorized-agent policy are verified.
  return {browser,context,page};
}
if(import.meta.url===new URL('file://'+process.argv[1]).href){
  if(!process.argv[2]){console.error('Usage: node supervised-browser.mjs <official-https-url>');process.exitCode=2;}
  else startSupervisedSession(process.argv[2]).catch(e=>{
    console.error('Could not open supervised session:',e.message);
    process.exitCode=1;
  });
}
