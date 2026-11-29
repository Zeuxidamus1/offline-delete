import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=()=>readFileSync(new URL('../build-pages.mjs',import.meta.url),'utf8');
function extractBuild() {
  const src=source();
  const first=src.indexOf('const homeMarkup = ');
  const next=src.indexOf('const homeStyle = ',first);
  assert.ok(first>=0&&next>first);
  const home=JSON.parse(src.slice(first+'const homeMarkup = '.length,next).trim().replace(/;$/,''));
  const match=src.match(/const appPages = (\{.*\});\n/);
  assert.ok(match);
  return {src,home,pages:JSON.parse(match[1])};
}

test('public home clearly describes done-for-you rather than user-led scanning',()=>{
  const {home}=extractBuild();
  assert.match(home,/Personal information removal, handled for you\./);
  assert.match(home,/You provide your details once/);
  assert.match(home,/Our team reviews supported providers/);
  assert.ok(!home.includes('<h3>Review potential matches</h3>'));
  assert.ok(!home.includes('pay $25 once through secure checkout'));
});

test('proposed prices do not act as payment buttons or active site coverage claims',()=>{
  const {home}=extractBuild();
  assert.match(home,/\$24\.99/);
  assert.match(home,/\$8\.99/);
  assert.match(home,/Coming soon/);
  assert.match(home,/In development/);
  assert.match(home,/Enrollment opens after launch/);
  assert.ok(!home.includes('Additional subscription packages are under evaluation'));
  const pricing=home.slice(home.indexOf('id="pricing"'));
  assert.ok(!pricing.includes('checkout.stripe.com'));
  assert.ok(!pricing.includes('<button'));
});

test('customer dashboard puts managed cases first and makes scanning optional',()=>{
  const {src,pages}=extractBuild();
  const dash=pages.dashboard;
  assert.ok(dash.indexOf('My Information') < dash.indexOf('My Cases'));
  assert.ok(dash.includes('id="dashboard-profile-status"'));
  assert.ok(dash.includes('id="dashboard-cases-list"'));
  assert.ok(!dash.includes('id="legacy-self-service"'));
  assert.ok(!dash.includes('id="start-scan"'));
  assert.ok(src.includes('<a href="./managed.html">My Cases</a>'));
  assert.ok(src.indexOf('<a href="./managed.html">My Cases</a>') <
    src.indexOf('<a href="./scan-results.html">Optional Scan Results</a>'));
});

test('new orders stay closed while existing paid customers retain case tools',()=>{
  const {pages}=extractBuild();
  assert.ok(pages.managed.includes('id="managed-service-intro"'));
  assert.ok(pages.managed.includes('id="managed-intake" hidden'));
  assert.ok(pages.managed.includes('id="managed-select-basic"'));
  assert.ok(pages.managed.includes('id="managed-case-form"'));
  assert.ok(pages.managed.includes('id="managed-custom-removals" hidden'));
  const client=readFileSync(new URL('../pages/auth.js',import.meta.url),'utf8');
  assert.match(client,/customPanel\.hidden=!eligibleCases\.length&&!customRequests\.length/);
});

test('FAQ differentiates planned coverage and recurring services from active plans',()=>{
  const {src}=extractBuild();
  assert.ok(src.includes('These are proposed launch prices, not active checkout options'));
  assert.ok(src.includes('Recurring monitoring and repeat requests are planned for subscription services'));
  assert.ok(src.includes('The planned paid packages for 10, 20, 35 or 50 providers will not launch'));
});
