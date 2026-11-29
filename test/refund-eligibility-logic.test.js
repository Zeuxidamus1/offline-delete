import test from 'node:test';
import assert from 'node:assert/strict';
import {refundDecision,mostRecentPaidInvoice,DAY_SECONDS} from '../supabase/functions/subscription-cancel/refund-policy.mjs';

const START=1800000000;
function invoice({reason='subscription_create',offset=0,status='paid',paid=true,amount=1299,subscription='sub_test'}={}){
 return {id:'in_'+offset,subscription,billing_reason:reason,status,paid,amount_paid:amount,
   status_transitions:{paid_at:START+offset}};
}
test('first payment guarantee honors exactly 30 days and rejects 31',()=>{
 const inv=invoice();
 assert.equal(refundDecision(inv,START+30*DAY_SECONDS).eligible,true);
 assert.equal(refundDecision(inv,START+30*DAY_SECONDS+1).eligible,false);
 assert.equal(refundDecision(inv,START+31*DAY_SECONDS).eligible,false);
 assert.equal(refundDecision(inv,START-1).eligible,false);
 assert.equal(refundDecision(inv,START+1).category,'initial_30_days');
});
test('renewal refunds end after exactly five 24-hour days',()=>{
 const inv=invoice({reason:'subscription_cycle'});
 assert.equal(refundDecision(inv,START+5*DAY_SECONDS).eligible,true);
 assert.equal(refundDecision(inv,START+5*DAY_SECONDS+1).eligible,false);
 assert.equal(refundDecision(inv,START+6*DAY_SECONDS).eligible,false);
 assert.equal(refundDecision(inv,START+3*DAY_SECONDS).eligible,true);
 assert.equal(refundDecision(inv,START+1).category,'renewal_5_days');
});
test('portal cancellation preserves entitlement if it was recorded during refund period',()=>{
 const inv=invoice({reason:'subscription_cycle'});
 const completedAt=START+8*DAY_SECONDS, canceledAt=START+3*DAY_SECONDS;
 const d=refundDecision(inv,completedAt,canceledAt);
 assert.equal(d.eligible,true);
 assert.equal(d.effectiveRequestAt,canceledAt);
 assert.equal(refundDecision(inv,completedAt,START-1).eligible,false);
 assert.equal(refundDecision(inv,completedAt,completedAt+1).eligible,false);
});
test('unpaid, zero-priced and unrelated invoices never qualify',()=>{
 for(const bad of [
 invoice({paid:false}), invoice({status:'open'}), invoice({amount:0}),
 invoice({reason:'manual'}), invoice({reason:'subscription_update'})
 ])assert.equal(refundDecision(bad,START+1).eligible,false);
 assert.equal(refundDecision(null,START+1).eligible,false);
});
test('most recent paid invoice cannot be taken from another Stripe subscription',()=>{
 const ownInitial=invoice({offset:0});
 const ownRenewal=invoice({offset:31*DAY_SECONDS,reason:'subscription_cycle'});
 const other=invoice({offset:40*DAY_SECONDS,subscription:'sub_other'});
 assert.equal(mostRecentPaidInvoice([ownInitial,other,ownRenewal], 'sub_test').id,ownRenewal.id);
 assert.equal(mostRecentPaidInvoice([other],'sub_test'),null);
 const nested={...ownInitial,subscription:undefined,parent:{subscription_details:{subscription:'sub_test'}}};
 assert.equal(mostRecentPaidInvoice([nested],'sub_test')?.id,ownInitial.id);
 assert.equal(mostRecentPaidInvoice([invoice({paid:false})],'sub_test'),null);
 assert.equal(mostRecentPaidInvoice([invoice({amount:0})],'sub_test'),null);
});
