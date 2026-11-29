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
  assert.match(home,/\$12\.99/);
  assert.match(home,/\$19\.99/);
  assert.match(home,/Enrollment not yet open/);
  assert.match(home,/Proposed plan/);
  assert.match(home,/Enrollment opens after launch/);
  assert.ok(!home.includes('Additional subscription packages are under evaluation'));
  const pricing=home.slice(home.indexOf('id="pricing"'));
  assert.ok(!pricing.includes('checkout.stripe.com'));
  assert.ok(!pricing.includes('<button'));
});

test('customer dashboard has one action and removes redundant paid-case cards',()=>{
 const {src,pages}=extractBuild();
 const dash=pages.dashboard;
 for(const id of ['dashboard-next-step-panel','dashboard-progress-heading','dashboard-summary-heading',
  'dashboard-summary-action','dashboard-cases-list','dashboard-case-panel']){
  assert.ok(dash.includes('id="'+id+'"'),id);
 }
 assert.ok(!dash.includes('Paid Cases'));
 assert.ok(!dash.includes('dashboard-cases-count'));
 assert.ok(!dash.includes('dashboard-profile-status'));
 assert.ok(!dash.includes('dashboard-profile-detail'));
 assert.ok(!dash.includes('id="dashboard-profile-link"'));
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
  assert.ok(src.includes('Subscription checkout is not yet open'));
  assert.ok(src.includes('Recurring monitoring and repeat removal requests are planned while a subscription is active'));
  assert.ok(src.includes('Sites under research are not yet supported removal sites'));
});

test('proposed monthly plans cannot accidentally start the old one-time checkout',()=>{
 const {pages}=extractBuild();
 const managed=pages.managed;
 assert.match(managed,/\$12\.99/);
 assert.match(managed,/\$19\.99/);
 assert.ok(managed.includes('id="managed-select-basic"'));
 assert.ok(managed.includes('id="managed-select-plus"'));
 assert.ok(!managed.includes('id="managed-plan-preview"'));
 assert.ok(!managed.includes('id="managed-onboarding"'));
 const js=readFileSync(new URL('../pages/auth.js',import.meta.url),'utf8');
 assert.ok(js.includes("plusButton?.addEventListener('click',()=>showPlanDetails('plus'))"));
 assert.ok(js.includes("planButton?.addEventListener('click',()=>showPlanDetails('basic'))"));
 assert.ok(js.includes("detailBenefits.replaceChildren()"));
 assert.ok(managed.includes('id="managed-plan-details"'));
 assert.ok(managed.includes('id="managed-plan-detail-title"'));
 assert.ok(managed.includes('id="managed-plan-benefits"'));
 assert.ok(managed.includes('id="managed-plan-benefits-heading"'));
 assert.ok(js.includes("Stay off public information sites, hassle-free"));
 assert.ok(js.includes("50+ public information sites targeted for coverage"));
 assert.ok(js.includes("Removal of multiple emails, addresses and phone numbers"));
 assert.ok(js.includes("Recurring removals"));
 assert.ok(js.includes("Automated data removal"));
 assert.ok(!managed.includes('up to 5 custom website URL reviews each month'));
 assert.ok(!managed.includes('Standard supported removal sites, monitoring, and case tracking.'));
 assert.ok(!managed.includes('PLAN DETAILS'));
 for(const feature of [
   'Up to 5 custom website URL requests per month for review and eligible removal',
   'Priority review of removal requests',
   'Google and Bing search results',
   'Detailed monthly reports',
   'Priority customer support',
   'Planned features. Custom URLs require review.'
 ]) assert.ok(js.includes(feature),feature);
 assert.ok(!managed.includes('id="managed-checkout-plus"'));
 assert.ok(managed.includes('id="managed-plan-close"'));
 assert.ok(!managed.includes('Choose the plan that fits your needs.'));
 assert.ok(js.includes("if(intake)intake.hidden=true;"));
 assert.ok(js.includes("function formatCustomerNumber(value)"));
 assert.ok(js.includes("'PD-C-'+digits"));
 assert.ok(js.includes("formatCustomerNumber(profile?.customer_number)"));
 assert.ok(managed.includes('id="managed-customer-number"'));
});

test('dashboard renders verified progress, account summary, and real cases only',()=>{
 const {pages}=extractBuild();
 const dash=pages.dashboard;
 for(const id of ['dashboard-next-step-panel','dashboard-next-step-heading','dashboard-next-step-detail',
  'dashboard-next-step-link','dashboard-progress-count',
  'dashboard-step-authorization-status','dashboard-summary-subscription','dashboard-summary-case',
  'dashboard-case-panel','dashboard-updates-panel']){
  assert.ok(dash.includes('id="'+id+'"'),id);
 }
 const js=readFileSync(new URL('../pages/auth.js',import.meta.url),'utf8');
 assert.ok(!dash.includes('dashboard-customer-number'));
 assert.ok(!dash.includes('dashboard-account-status'));
 assert.ok(dash.includes('<div class="customer-dashboard-header">'));
 assert.ok(!dash.includes('<header class="customer-dashboard-header">'));
 assert.ok(js.includes("const nextAction=!complete"));
 assert.ok(js.includes("const activeMembership=memberships.find"));
 assert.ok(js.includes("activeAuthorization"));
 assert.ok(js.includes("casePanel.hidden=!paid.length"));
 assert.ok(js.includes("const updates=(updatesRes.data||[]).filter"));
 assert.ok(!dash.includes('Paid Cases'));
});

test('plan page omits the onboarding card and hides My Cases until genuine cases exist',()=>{
 const {pages}=extractBuild();
 const managed=pages.managed;
 assert.ok(!managed.includes('Getting started'));
 assert.ok(!managed.includes('managed-onboarding'));
 assert.ok(!managed.includes('enroll-authorization-terms'));
 assert.ok(!managed.includes('managed-plan-preview'));
 assert.ok(managed.includes('id="managed-cases-panel" hidden'));
 assert.ok(managed.includes('id="managed-cases-list"'));
 const js=readFileSync(new URL('../pages/auth.js',import.meta.url),'utf8');
 assert.ok(js.includes("casesPanel.hidden=cases.length===0"));
 assert.ok(js.includes("if(!cases.length)list.replaceChildren()"));
 assert.ok(js.includes("form.hidden=true; // Legacy one-time order intake"));
});
