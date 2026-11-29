import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';

const files=[
 'subscription-cancel',
 'subscription-checkout',
 'subscription-webhook',
 'subscription-portal',
 'subscription-authorization',
 'subscription-billing-account',
 'subscription-billing-admin',
 'subscription-billing-notifications',
 'subscription-fulfillment'
];
test('Stripe-related Supabase Edge Functions parse as TypeScript',async()=>{
 for(const name of files){
  const src=readFileSync(new URL('../supabase/functions/'+name+'/index.ts',import.meta.url),'utf8');
  const output=await transform(src,{loader:'ts',format:'esm',target:'es2022'});
  assert.ok(output.code.length>200,name);
 }
});
test('cancellation and refund operations cannot be activated by a frontend plan selection',()=>{
 const checkout=readFileSync(new URL('../supabase/functions/subscription-checkout/index.ts',import.meta.url),'utf8');
 const portal=readFileSync(new URL('../supabase/functions/subscription-portal/index.ts',import.meta.url),'utf8');
 const cancellation=readFileSync(new URL('../supabase/functions/subscription-cancel/index.ts',import.meta.url),'utf8');
 assert.ok(checkout.includes('SUBSCRIPTION_CANCELLATION_ENABLED'));
 assert.ok(checkout.includes('SUBSCRIPTION_AUTO_REFUNDS_ENABLED'));
 assert.ok(portal.includes('STRIPE_PORTAL_SAFE_CONFIGURATION_ID'));
 assert.ok(portal.includes('config.features?.subscription_cancel?.enabled!==false'));
 assert.ok(cancellation.includes('mostRecentPaidInvoice(invoices.data,subId)'));
 assert.ok(cancellation.includes('overlapping.length'));
 assert.ok(cancellation.includes('ignoreDuplicates:true'));
 assert.ok(cancellation.includes('Idempotency-Key'));
 assert.ok(cancellation.includes('existing?.stripe_refund_id'));
});

test('administrator refund tools recheck administrator privileges and cannot issue payment writes',()=>{
 const admin=readFileSync(new URL('../supabase/functions/subscription-billing-admin/index.ts',import.meta.url),'utf8');
 const notifier=readFileSync(new URL('../supabase/functions/subscription-billing-notifications/index.ts',import.meta.url),'utf8');
 assert.ok(admin.includes('auth.auth.getUser(token)'));
 assert.ok(admin.includes('case_administrators'));
 assert.ok(admin.includes('subscription_refund_review_notes'));
 assert.ok(admin.includes('inv.customer===member.stripe_customer_id'));
 assert.ok(!admin.includes('POST",new URLSearchParams({charge:'));
 assert.ok(notifier.includes('case_administrators'));
 assert.ok(notifier.includes('RESEND_API_KEY'));
 assert.ok(notifier.includes('Idempotency-Key'));
 assert.ok(notifier.includes('.eq("attempts",item.attempts)'));
});
test('subscription billing records require customer ownership and never invent invoice amounts',()=>{
 const client=readFileSync(new URL('../supabase/functions/subscription-billing-account/index.ts',import.meta.url),'utf8');
 const webhook=readFileSync(new URL('../supabase/functions/subscription-webhook/index.ts',import.meta.url),'utf8');
 assert.ok(client.includes('auth.auth.getUser(token)'));
 assert.ok(client.includes('.eq("user_id",user.id)'));
 assert.ok(client.includes('inv.customer===sub.customer'));
 assert.ok(client.includes('stripe_history_available:false'));
 assert.ok(webhook.includes('scheduleBillingNotices(url,service)'));
});
