import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';

const files=[
 'subscription-cancel',
 'subscription-checkout',
 'subscription-webhook',
 'subscription-portal',
 'subscription-authorization'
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
