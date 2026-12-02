import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('managed service pages exist and do not advertise working checkout',()=>{
 const src=read('build-pages.mjs');
 const match=src.match(/const appPages = (\{.*\});\n/);
 assert.ok(match);
 const pages=JSON.parse(match[1]);
 for(const id of ['managed-case-form','managed-signed-name','managed-consent','managed-cases-list']){
  assert.ok(pages.managed.includes('id="'+id+'"'),id);
 }
 for(const id of ['admin-access-state','admin-dashboard','admin-cases-list','admin-tasks-list']){
  assert.ok(pages.admin.includes('id="'+id+'"'),id);
 }
 assert.ok(!pages.managed.includes('22 Covered Websites'));
 assert.ok(!pages.managed.includes('managed-covered-sites'));
 assert.ok(pages.managed.includes('class="plan-compare-grid"'));
 assert.ok(!pages.managed.includes('managed-select-basic'));
 assert.ok(src.includes("'managed.html': page('managed'"));
 assert.ok(src.includes("'admin.html': page('admin'"));
});
test('new enrollment does not create legacy cases and preserves existing paid case workflow',()=>{
 const js=read('pages/auth.js');
 assert.ok(js.includes("form.hidden=true; // Legacy one-time order intake must not create new monthly cases."));
 assert.ok(js.includes(".from('customer_authorizations')"));
 assert.ok(js.includes(".from('removal_cases')"));
 assert.ok(js.includes("payment_status==='paid'"));
 assert.ok(js.includes("Revoke authorization"));
 assert.ok(js.includes("casesPanel.hidden=cases.length===0"));
});
test('admin task updates require server-verified admin role',()=>{
 const api=read('supabase/functions/case-admin/index.ts');
 assert.ok(api.includes('auth.getUser(token)'));
 assert.ok(api.includes('from("case_administrators")'));
 assert.ok(api.includes('Administrator access required'));
 assert.ok(api.includes('allowed=["research_needed"'));
 assert.ok(!api.includes('SUPABASE_SERVICE_ROLE_KEY')||api.includes('auth.getUser(token)'));
});
test('admin request drafting is not an email submission',()=>{
 const js=read('pages/auth.js');
 assert.ok(js.includes('Copy Prepared Request'));
 assert.ok(js.includes('navigator.clipboard.writeText'));
 assert.ok(js.includes('Submit using the verified provider channel'));
});

test('checkout stays disabled until signed webhook and explicit activation',()=>{
 const api=read('supabase/functions/case-checkout/index.ts');
 assert.ok(api.includes('STRIPE_SECRET_KEY'));
 assert.ok(api.includes('STRIPE_WEBHOOK_SECRET'));
 assert.ok(api.includes('STRIPE_CHECKOUT_ENABLED'));
 assert.ok(api.includes('auth.getUser(token)'));
 assert.ok(api.includes('caseRow.price_cents!==2499'));
 assert.ok(api.includes('BASIC10_FULFILLMENT_APPROVED'));
 assert.ok(api.includes('caseRow.payment_status==="paid"'));
});
test('payment confirmation validates Stripe signature and checkout amount',()=>{
 const webhook=read('supabase/functions/case-payment-webhook/index.ts');
 assert.ok(webhook.includes('crypto.subtle.sign("HMAC"'));
 assert.ok(webhook.includes('stripe-signature'));
 assert.ok(webhook.includes('session.payment_status!=="paid"'));
 assert.ok(webhook.includes('session.amount_total!==caseRow.price_cents'));
 assert.ok(webhook.includes('session.metadata?.plan_code==="basic_10"'));
 assert.ok(webhook.includes('caseRow.payment_provider_id!==session.id'));
 assert.ok(webhook.includes('case_payment_events'));
});

test('admin API accepts manual submission receipts only for paid authorized cases',()=>{
 const api=read('supabase/functions/case-admin/index.ts');
 assert.ok(api.includes('record_manual_submission'));
 assert.ok(api.includes('caseRow.payment_status!=="paid"'));
 assert.ok(api.includes('Customer authorization is missing or revoked'));
 assert.ok(api.includes('delivery_reference:receipt'));
 assert.ok(api.includes('manual_submission_recorded'));
 assert.ok(api.includes('The provider submission channel is unverified'));
});
test('customers see correspondence progress without drafts or payment secrets',()=>{
 const js=read('pages/auth.js');
 assert.ok(js.includes(".from('case_removal_correspondence')"));
 assert.ok(js.includes(".select('case_id,site_slug,channel,delivery_status,submitted_at')"));
 assert.ok(js.includes("letterMap=new Map"));
 assert.ok(js.includes('Official Removal Form'));
});

test('automatic removal messages require paid campaigns, verified channels and explicit sender activation',()=>{
 const worker=read('supabase/functions/removal-dispatch/index.ts');
 assert.ok(worker.includes('REMOVAL_DISPATCH_ENABLED'));
 assert.ok(worker.includes('RESEND_API_KEY'));
 assert.ok(worker.includes('REMOVAL_SENDER_EMAIL'));
 assert.ok(worker.includes('verifyJobToken'));
 assert.ok(worker.includes('claim_approved_removal_emails'));
 assert.ok(worker.includes('Idempotency-Key'));
 assert.ok(worker.includes('status:"failed"'));
});
test('paid case preparation exposes manual form links and records submission evidence',()=>{
 const api=read('supabase/functions/case-admin/index.ts');
 const js=read('pages/auth.js');
 assert.ok(api.includes('record_manual_submission'));
 assert.ok(api.includes('delivery_reference:receipt'));
 assert.ok(api.includes('manual_submission_recorded'));
 assert.ok(api.includes('caseRow.payment_status!=="paid"'));
 assert.ok(api.includes('Submitted or completed work cannot be overwritten'));
 assert.ok(js.includes('Copy Prepared Request'));
 assert.ok(js.includes('Official Removal Form'));
 assert.ok(js.includes('Record Manual Submission'));
});

test('home has one graphic in the hero, detailed service steps below, and no top How It Works link',()=>{
 const src=read('build-pages.mjs');
 const marker='const homeMarkup = ';
 const start=src.indexOf(marker)+marker.length;
 const end=src.indexOf(';\nconst homeStyle',start);
 const home=JSON.parse(src.slice(start,end));
 const navStart=src.indexOf('const homeNavigation = ')+ 'const homeNavigation = '.length;
 const navEnd=src.indexOf(';\n\nconst profileMarkup',navStart);
 const nav=src.slice(navStart,navEnd);
 assert.ok(home.includes('class="privacy-process"'));
 assert.ok(home.includes('What happens after you get started'));
 assert.ok(home.includes('Give us permission to help'));
 assert.ok(home.includes('We do the research and submissions'));
 assert.ok(home.includes('Track verified results'));
 assert.ok(!nav.includes('href="./home.html#how-it-works"'));
 assert.ok(home.includes('Open dashboard'));
});

test('public domain root displays homepage and an in-page sign in and signup card',()=>{
 const build=read('build-pages.mjs');
 const client=read('pages/auth.js');
 assert.ok(build.includes("'index.html': page('home'"));
 assert.ok(build.includes("'signin.html': accountPage('signin'"));
 assert.ok(build.includes('home-auth-card'));
 assert.ok(build.includes('home-signin-tab'));
 assert.ok(build.includes('home-signup-tab'));
 assert.ok(build.includes('home-auth-submit'));
 assert.ok(build.includes('privacy-process-list'));
 assert.ok(client.includes("(page === 'home' || page === 'why' || page === 'faq' || page === 'refund-policy' || ['privacy-policy','terms-of-service','removal-authorization'].includes(page)) && !user"));
 assert.ok(client.includes("page === 'home' && homeAuthMode === 'signup'"));
 assert.ok(client.includes("auth.signInWithPassword(credentials)"));
 assert.ok(client.includes("auth.signUp({ ...credentials"));
 assert.ok(client.includes("go(dashboard)"));
 assert.ok(client.includes("document.querySelectorAll('[data-auth-only]')"));
});

test('custom removals have customer intake, paid authorization and admin review',()=>{
 const html=read('build-pages.mjs');
 const ui=read('pages/auth.js');
 const api=read('supabase/functions/case-admin/index.ts');
 for(const id of ['custom-removal-form','custom-case-select','custom-removal-list','admin-custom-list']){
  assert.ok(html.includes(id),id);
 }
 assert.ok(ui.includes("supabase.functions.invoke('custom-removal-link'"));
 assert.ok(!ui.includes("supabase.rpc('submit_custom_removal_link'"));
 const intake=read('supabase/functions/custom-removal-link/index.ts');
 assert.ok(intake.includes('auth.auth.getUser(token)'));
 assert.ok(intake.includes('p_user_id:user.id'));
 assert.ok(ui.includes("custom_removal_requests"));
 assert.ok(ui.includes("update_custom_request"));
 assert.ok(ui.includes("verification_reference"));
 assert.ok(api.includes('caseRow.payment_status!=="paid"'));
 assert.ok(api.includes('Authorization revoked'));
 assert.ok(api.includes('Removal verification evidence is required'));
 assert.ok(api.includes('An actual submission reference is required'));
});

test('custom requests are included in owner progress and have scheduled followup reviews',()=>{
 const js=read('pages/auth.js');
 const api=read('supabase/functions/case-admin/index.ts');
 assert.ok(js.includes("custom_removal_followups"));
 assert.ok(js.includes("customFollowups"));
 assert.ok(js.includes("customForCase"));
 assert.ok(js.includes("review_custom_followup"));
 assert.ok(api.includes('review_custom_followup'));
 assert.ok(api.includes('custom_removal_followups'));
 assert.ok(api.includes('verification_reference'));
});

test('public privacy menu links to a two-column card and grounded benefit/feature details',()=>{
 const build=read('build-pages.mjs');
 const auth=read('pages/auth.js');
 assert.ok(build.includes("'why.html': page('why'"));
 assert.ok(build.includes('Why PrivacyDucks'));
 assert.ok(build.includes('privacy-mega-card'));
 assert.ok(build.includes('privacy-mega-column'));
 assert.ok(build.includes('protectionBenefits.map('));
 assert.ok(build.includes('protectionFeatures.map('));
 assert.ok(build.includes("id:'online-privacy'"));
 assert.ok(build.includes("id:'custom-removal'"));
 assert.ok(!build.includes("id:'family-removal'"));
 assert.ok(!build.includes("Family data removal"));
 assert.ok(!build.includes("id:'identity-protection',name:'Identity theft protection',status:'Not included'"));
 assert.ok(!build.includes("id:'automated-removal',name:'Automated data removal',status:'Partial'"));
 assert.ok(auth.includes("page !== 'home' && page !== 'why'"));
 assert.ok(auth.includes("(page === 'home' || page === 'why' || page === 'faq' || page === 'refund-policy' || ['privacy-policy','terms-of-service','removal-authorization'].includes(page)) && !user"));
});

test('public FAQ has dedicated expandable question cards, founder information and truthful service terms',()=>{
 const build=read('build-pages.mjs');
 const client=read('pages/auth.js');
 assert.ok(build.includes("'faq.html': page('faq'"));
 assert.ok(build.includes("const faqItems = ["));
 assert.ok(build.includes("class=\"faq-card\""));
 assert.ok(build.includes('name="privacyducks-faq"'));
 assert.ok(build.includes("Who owns PrivacyDucks?"));
 assert.ok(build.includes("founded by Jacob Russo"));
 assert.ok(build.includes("a decade of law enforcement experience"));
 assert.ok(build.includes('Subscription checkout is not yet open'));
 assert.ok(build.includes("Which websites does PrivacyDucks cover?"));
 assert.ok(!build.includes("Does PrivacyDucks remove listings automatically?"));
 assert.ok(client.includes("(page === 'home' || page === 'why' || page === 'faq' || page === 'refund-policy' || ['privacy-policy','terms-of-service','removal-authorization'].includes(page)) && !user"));
});
test('provider research catalog is admin only, and does not silently enable unsupported sites',()=>{
 const src=read('build-pages.mjs');
 const api=read('supabase/functions/case-admin/index.ts');
 const client=read('pages/auth.js');
 assert.ok(src.includes('admin-provider-catalog'));
 assert.ok(src.includes('provider-search'));
 assert.ok(src.includes('admin-provider-results'));
 assert.ok(api.includes('list_provider_research'));
 assert.ok(api.includes('review_provider_research'));
 assert.ok(api.includes('Record actual verification evidence'));
 assert.ok(client.includes('loadProviderResearch'));
 assert.ok(client.includes('Not added to scans.'));
});

test('277 people-search research sources are prioritized before the remaining broker backlog',()=>{
 const page=read('build-pages.mjs');
 const js=read('pages/auth.js');
 const admin=read('supabase/functions/case-admin/index.ts');
 const match=page.match(/^const appPages = (.*);$/m);
 assert.ok(match);
 const rendered=JSON.parse(match[1]).admin;
 assert.ok(rendered.includes('People Search Research Queue'));
 assert.ok(rendered.includes('provider-wave-1'));
 assert.ok(rendered.includes('provider-wave-2'));
 assert.ok(rendered.includes('provider-wave-3'));
 assert.ok(rendered.includes('provider-wave-9'));
 assert.ok(rendered.includes('<option value="People Search Site" selected>People Search Site</option>'));
 assert.ok(rendered.includes('id="provider-wave"'));
 assert.ok(js.includes("source_category==='People Search Site'"));
 assert.ok(js.includes("const researchedPeople=people.filter("));
 assert.ok(js.includes("duplicate_of_source_row"));
 assert.ok(js.includes("item.priority_wave"));
 assert.ok(admin.includes("order(\"priority_wave\",{ascending:true})"));
 assert.ok(admin.includes("duplicate_of_source_row"));
});

test('private 277-provider research has structured evidence and cannot silently become supported coverage',()=>{
 const page=read('build-pages.mjs');
 const js=read('pages/auth.js');
 const api=read('supabase/functions/case-admin/index.ts');
 assert.ok(page.includes('id=\\"provider-channel\\"'));
 assert.ok(page.includes('Removal route research'));
 assert.ok(js.includes('Record removal route'));
 assert.ok(js.includes('save_provider_channel'));
 assert.ok(js.includes('Opt-out route'));
 assert.ok(js.includes('Evidence source'));
 assert.ok(js.includes('customer_verification'));
 assert.ok(js.includes("researchedPeople"));
 assert.ok(api.includes('provider_optout_research'));
 assert.ok(api.includes('An official documented provider removal route is required'));
 assert.ok(api.includes('ready_for_customer_coverage:false'));
 assert.ok(api.includes('provider_page'));
 assert.ok(api.includes('provider_correspondence'));
});
