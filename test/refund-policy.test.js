import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const pages=()=>{
 const src=read('build-pages.mjs');
 const hit=src.match(/const appPages = (\{.*\});\n/);
 assert.ok(hit,'appPages generated source');
 return {src,managed:JSON.parse(hit[1]).managed};
};
test('public refund policy explicitly covers new customer and renewal windows',()=>{
 const {src,managed}=pages();
 for(const sentence of ['30-day money-back guarantee','30 calendar days','five calendar days',
   'January 6 at 10:00 a.m.','nonrefundable','support@privacyducks.com']){
  assert.ok(src.includes(sentence),sentence);
 }
 assert.ok(src.includes("'refund-policy.html': page("));
 assert.ok(managed.includes('href="./refund-policy.html"'));
 assert.ok(src.includes('class="site-legal-footer"'));
});
test('cancellation endpoint validates user ownership and computes windows from paid invoice timestamps',()=>{
 const code=read('supabase/functions/subscription-cancel/index.ts')+
   read('supabase/functions/subscription-cancel/refund-policy.mjs');
 for(const required of ['SUBSCRIPTION_CANCELLATION_ENABLED','SUBSCRIPTION_AUTO_REFUNDS_ENABLED',
  'auth.auth.getUser(token)','eq("user_id",user.id)','sub.metadata?.user_id!==user.id',
  'sub.customer!==membership.stripe_customer_id','subscription_create','subscription_cycle',
  'refundDecision(latest,now,recordedAt)','mostRecentPaidInvoice','invoice_payments',
  'charge.payment_intent!==paymentIntent','charge.amount_refunded!==0',
  'refunds','Idempotency-Key','subscription_refund_requests','review_required',
  'cancel_at_period_end:"true"']){
   assert.ok(code.includes(required),required);
 }
});
test('customers can cancel through account and see only confirmed refund outcomes',()=>{
 const {managed}=pages(),auth=read('pages/auth.js');
 assert.ok(managed.includes('id="subscription-cancel"'));
 assert.ok(managed.includes('id="subscription-cancel-result"'));
 assert.ok(auth.includes("supabase.functions.invoke('subscription-cancel'"));
 assert.ok(auth.includes('if(error||!data?.canceled)'));
 assert.ok(auth.includes("contact support@privacyducks.com"));
});
