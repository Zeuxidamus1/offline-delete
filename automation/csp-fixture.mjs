// Isolated browser CSP test. All browser network requests intercepted.
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const html=readFileSync(new URL('../pages-dist/index.html',import.meta.url),'utf8');
const policy=html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1];
assert.ok(policy?.includes("script-src 'self'"));
assert.ok(policy.includes("https://csp-fixture.supabase.co"));
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage();
 const hits=[];
 const violations=[];
 await page.addInitScript(()=>{window.__violations=[];document.addEventListener('securitypolicyviolation',e=>window.__violations.push({directive:e.effectiveDirective,blocked:e.blockedURI}));});
 // Use the exact emitted policy in a controlled document. The injected script tests
 // policy enforcement by the browser, not JS evaluate's privileged execution.
 const doc='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'"><style>body{color:rgb(1,2,3)}</style><script>window.inlineExecuted=true</script><script src="/allowed.js"></script><script src="https://blocked.example.invalid/injected.js"></script><body>Fixture</body>';
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());hits.push(u.origin+u.pathname);
  if(u.href==='https://site.example.invalid/')return route.fulfill({contentType:'text/html',body:doc});
  if(u.href==='https://site.example.invalid/allowed.js')return route.fulfill({contentType:'application/javascript',body:"window.allowedExecuted=true; fetch('https://csp-fixture.supabase.co/fixture').then(r=>r.json()).then(()=>window.allowedConnect=true);fetch('https://blocked.example.invalid/exfil').catch(()=>window.blockedConnect=true);"});
  if(u.href==='https://csp-fixture.supabase.co/fixture')return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'https://site.example.invalid'},body:'{}'});
  return route.abort();
 });
 await page.goto('https://site.example.invalid/');
 await page.waitForFunction(()=>window.allowedExecuted&&window.allowedConnect&&window.blockedConnect);
 const result=await page.evaluate(()=>({inline:window.inlineExecuted,style:getComputedStyle(document.body).color,violations:window.__violations}));
 assert.equal(result.inline,undefined);
 assert.equal(result.style,'rgb(1, 2, 3)');
 assert.ok(result.violations.some(x=>x.directive.startsWith('script-src')));
 assert.ok(result.violations.some(x=>x.directive==='connect-src'));
 assert.ok(!hits.some(x=>x.includes('blocked.example.invalid')));
 console.log('PASS: generated CSP blocks inline and third-party scripts, blocks unapproved network destinations, permits local scripts/styles and configured Supabase API (mocked).');
}finally{await browser.close();}
