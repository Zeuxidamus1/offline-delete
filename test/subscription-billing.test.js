import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const extractPages=()=>{
 const s=read('build-pages.mjs');
 const match=s.match(/const appPages = (\{.*\});\n/);
 assert.ok(match,'generated appPages');
 return JSON.parse(match[1]);
};
test('subscription checkout is separate, authenticated, gated, priced on the server',()=>{
 const js=read('supabase/functions/subscription-checkout/index.ts');
 assert.ok(js.includes('SUBSCRIPTION_CHECKOUT_ENABLED'));
 assert.ok(js.includes('SUBSCRIPTION_FULFILLMENT_APPROVED'));
 assert.ok(js.includes('SUBSCRIPTION_LIVE_APPROVED'));
 assert.ok(js.includes('sk_test_'));
 assert.ok(js.includes('auth.auth.getUser(token)'));
 assert.ok(js.includes('customer_plan_selections'));
 assert.ok(js.includes('customer_profiles'));
 assert.ok(js.includes('customer_memberships'));
 assert.ok(js.includes('subscription_checkout_attempts'));
 assert.ok(js.includes('mode:"subscription"'));
 assert.ok(js.includes('price.unit_amount!==cents'));
 assert.ok(js.includes('price.recurring?.interval!=="month"'));
 assert.ok(js.includes('old.status==="complete"'));
 assert.ok(js.includes('return json({checkout_url:session.url})'));
 assert.ok(!js.includes('BASIC10_FULFILLMENT_APPROVED'));
});
test('webhook authenticates Stripe and reconciles verified paid invoice and price',()=>{
 const js=read('supabase/functions/subscription-webhook/index.ts');
 assert.ok(js.includes('stripe-signature'));
 assert.ok(js.includes('crypto.subtle.sign'));
 assert.ok(js.includes('constantTimeEqual'));
 assert.ok(js.includes('subscriptions/'));
 assert.ok(js.includes('checkout/sessions/'));
 assert.ok(js.includes('session.status!=="complete"'));
 assert.ok(js.includes('invoice.paid===true'));
 assert.ok(js.includes('status="incomplete"'));
 assert.ok(js.includes('stripe_subscription_id'));
 assert.ok(js.includes('subscription_billing_events'));
 assert.ok(js.includes('refund.created'));
 assert.ok(js.includes('refund.updated'));
 assert.ok(js.includes('refund.failed'));
 assert.ok(js.includes('subscription_refund_requests'));
 assert.ok(js.includes('stripe_refund_id'));
 assert.ok(js.includes('["canceled","unpaid"].includes(status)'));
 assert.ok(js.includes('.eq("membership_id",member.id)'));
 assert.ok(!js.includes('removal_cases'));
 assert.ok(js.includes('subscription_cases')); // Canceling a paid subscription must stop its active case.
});
test('authorization requires paid membership, explicit full-name signature and approval for case creation',()=>{
 const js=read('supabase/functions/subscription-authorization/index.ts');
 assert.ok(js.includes('auth.auth.getUser(token)'));
 assert.ok(js.includes('m.status==="active"'));
 assert.ok(js.includes('stripeSubscription.status!=="active"'));
 assert.ok(js.includes('stripeSubscription.latest_invoice?.paid!==true'));
 assert.ok(js.includes('signedName.toLocaleLowerCase()!==expected.toLocaleLowerCase()'));
 assert.ok(js.includes("data.consent_accepted!==true"));
 assert.ok(js.includes('SUBSCRIPTION_CASE_CREATION_ENABLED'));
 assert.ok(js.includes('subscription_authorizations'));
 assert.ok(js.includes('subscription_cases'));
 assert.ok(js.includes('revoked_at'));
});
test('portal requires user session and saved Stripe customer',()=>{
 const js=read('supabase/functions/subscription-portal/index.ts');
 assert.ok(js.includes('SUBSCRIPTION_PORTAL_ENABLED'));
 assert.ok(js.includes('auth.auth.getUser(token)'));
 assert.ok(js.includes('customer_memberships'));
 assert.ok(js.includes('billing_portal/sessions'));
 assert.ok(js.includes('STRIPE_PORTAL_SAFE_CONFIGURATION_ID'));
 assert.ok(js.includes('config.features?.subscription_cancel?.enabled!==false'));
 assert.ok(js.includes('config.features?.subscription_update?.enabled!==false'));
 assert.ok(js.includes("billing.stripe.com"));
});
test('customer sees only verified monthly cases and subscription authorization',()=>{
 const pages=extractPages(),js=read('pages/auth.js');
 for(const id of ['subscription-billing','subscription-manage','subscription-authorization-panel',
  'subscription-auth-form','subscription-signed-name','subscription-sign-consent','subscription-case-panel'])
  assert.ok(pages.managed.includes('id="'+id+'"'),id);
 assert.ok(js.includes(".from('subscription_authorizations')"));
 assert.ok(js.includes(".from('subscription_cases')"));
 assert.ok(js.includes("supabase.functions.invoke('subscription-checkout'"));
 assert.ok(js.includes("supabase.functions.invoke('subscription-authorization'"));
 assert.ok(js.includes("supabase.functions.invoke('subscription-portal'"));
 assert.ok(js.includes('monthlyCases'));
 assert.ok(js.includes('monthlyCase?.case_number'));
 assert.ok(!js.includes(".from('customer_memberships').upsert("));
});
