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
  assert.ok(pricing.includes('data-choose-plan="basic_monthly"'));
  assert.ok(pricing.includes('data-choose-plan="plus_monthly"'));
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
  assert.ok(pages.managed.includes('class="plan-compare-grid"'));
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

test('side-by-side Basic and Plus comparison displays all inclusions and exclusions without checkout',()=>{
 const {pages}=extractBuild();
 const managed=pages.managed;
 const js=readFileSync(new URL('../pages/auth.js',import.meta.url),'utf8');
 assert.ok(managed.includes('class="plan-compare-grid"'));
 assert.ok(managed.includes('aria-label="Basic plan"'));
 assert.ok(managed.includes('aria-label="Plus plan"'));
 assert.ok(managed.includes('$12.99'));
 assert.ok(managed.includes('$19.99'));
 assert.ok(!managed.includes('managed-select-basic'));
 assert.ok(!managed.includes('managed-select-plus'));
 assert.ok(!managed.includes('managed-plan-details'));
 assert.ok(!managed.includes('View Basic'));
 assert.ok(!managed.includes('View Plus'));
 assert.ok(managed.includes('id="select-basic-plan"'));
 assert.ok(managed.includes('id="select-plus-plan"'));
 assert.ok(managed.includes('>Select Basic</button>'));
 assert.ok(managed.includes('>Select Plus</button>'));
 assert.ok(managed.includes('id="plan-selection-feedback"'));
 for (const id of ['enrollment-next','enrollment-selected-plan','enrollment-next-status',
  'enrollment-next-action','enrollment-stage-plan','enrollment-stage-profile',
  'enrollment-stage-payment','enrollment-stage-authorization']) {
  assert.ok(managed.includes('id="'+id+'"'),id);
 }
 assert.ok(js.includes("updateOnboarding(code)"));
 assert.ok(js.includes("window.location.assign('./profile.html?onboarding=1')"));
 assert.ok(js.includes("Payment unavailable. Enrollment is not open yet."));
 assert.ok(js.includes("Payment unavailable. Enrollment is not open yet."));
 assert.ok(js.includes("hasAuthorizedCase"));
 assert.ok(managed.includes('aria-pressed="false"'));
 assert.equal((managed.match(/class="plan-feature plan-feature-included"/g)||[]).length,6);
 assert.equal((managed.match(/class="plan-feature plan-feature-excluded"/g)||[]).length,1);
 assert.ok(managed.includes('aria-label="Included">✓'));
 assert.ok(managed.includes('aria-label="Not included">✕'));
 for(const feature of [
  'Managed requests at approved people-search providers',
  'Case progress and submission tracking',
  'Recurring indexed checks while your authorized subscription remains active',
  'Up to five custom website URL reviews each billing period',
  'Tracking for custom website review requests'
 ]) assert.ok(managed.includes(feature),feature);
 for(const unbuilt of ['50+ public information sites (planned)','Multiple emails, addresses & phone numbers','Priority request processing','Detailed monthly reports'])
   assert.ok(!managed.includes(unbuilt),'unverified claim: '+unbuilt);
 assert.ok(managed.includes('Enrollment not open yet'));
 assert.ok(!managed.includes('Coverage and premium features are planned.'));
 assert.ok(!managed.includes('checkout.stripe.com'));
 assert.ok(managed.includes('id="managed-customer-number"'));

 assert.ok(!js.includes("showPlanDetails('basic')"));
 assert.ok(js.includes("if(intake)intake.hidden=true;"));
 assert.ok(js.includes("function formatCustomerNumber(value)"));
 assert.ok(js.includes("'PD-C-'+digits"));
 assert.ok(js.includes("formatCustomerNumber(profile?.customer_number)"));
 assert.ok(js.includes("const onboardingReturn=new URLSearchParams"));
 assert.ok(js.includes("returnToOnboarding()"));
 assert.ok(js.includes("if(onboardingReturn&&payload.consent_to_search)"));
 assert.ok(js.includes(".from('customer_plan_selections')"));
 assert.ok(js.includes(".upsert({user_id:user.id,plan_code:code"));
 assert.ok(js.includes("savePlanSelection('basic_monthly')"));
 assert.ok(js.includes("savePlanSelection('plus_monthly')"));
 assert.ok(js.includes("Payment unavailable. Enrollment is not open yet."));
 assert.ok(!js.includes("from('customer_memberships').upsert"));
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
 assert.ok(js.includes("const nextAction=needsAction&&activeCase"));
 assert.ok(js.includes("!savedSelection?"));
 assert.ok(js.includes("'./profile.html?onboarding=1'"));
 assert.ok(js.includes("const activeMembership=memberships.find"));
 assert.ok(js.includes("activeAuthorization"));
 assert.ok(js.includes("casePanel.hidden=!(paid.length||monthlyCases.length)"));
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
