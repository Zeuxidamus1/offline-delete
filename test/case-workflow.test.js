import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeCaseNumber} from '../supabase/functions/_shared/case-number.js';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('case number shorthand ignores placeholder zeros but preserves year',()=>{
  assert.equal(normalizeCaseNumber('26-1'),'26-000001');
  assert.equal(normalizeCaseNumber('26-000001'),'26-000001');
  assert.equal(normalizeCaseNumber('26-00000001'),'26-000001');
  assert.equal(normalizeCaseNumber('26-125'),'26-000125');
  assert.equal(normalizeCaseNumber('27-1'),'27-000001');
  for(const value of ['26-0','26-000000','26-1000000','2026-1','26-abc','26-1 OR true','2-1','26--1']){
    assert.equal(normalizeCaseNumber(value),null,value);
  }
});

test('browser sends successful sign-ins and confirmations to dashboard',()=>{
  const client=read('pages/auth.js');
  assert.ok(client.includes('go(dashboard);'));
  assert.ok(client.includes('emailRedirectTo: dashboard.href'));
  assert.ok(client.includes('options: { redirectTo: dashboard.href }'));
  assert.ok(client.includes("async function initializeCustomerDashboard(user)"));
  assert.ok(client.includes("'customer_case_updates'"));
});

test('new subscription checkout stays disabled while legacy paid cases remain supported',()=>{
 const client=read('pages/auth.js');
 const checkout=read('supabase/functions/case-checkout/index.ts');
 assert.ok(client.includes('form.hidden=true; // Legacy one-time order intake must not create new monthly cases.'));
 assert.ok(client.includes("casesPanel.hidden=cases.length===0"));
 assert.ok(client.includes("if(intake)intake.hidden=true;"));
 assert.ok(client.includes("showPlanDetails('basic')"));
 assert.ok(client.includes("closePlanDetails()"));
 assert.ok(checkout.includes('BASIC10_FULFILLMENT_APPROVED'));
 assert.ok(checkout.includes('caseRow.service_type!=="basic_10"'));
 assert.ok(checkout.includes('caseRow.price_cents!==2499'));
 assert.ok(checkout.includes('STRIPE_CHECKOUT_ENABLED'));
 const webhook=read('supabase/functions/case-payment-webhook/index.ts');
 assert.ok(webhook.includes('session.amount_total!==caseRow.price_cents'));
 assert.ok(webhook.includes('session.metadata?.plan_code==="basic_10"'));
 assert.ok(webhook.includes('verify(raw,header,signingSecret)'));
});

test('administrator lookup is authenticated and exposes protected case details only after admin role check',()=>{
 const api=read('supabase/functions/case-admin/index.ts');
 assert.ok(api.indexOf('Administrator access required')<api.indexOf('if(body.action==="lookup_case")'));
 assert.ok(api.includes('normalizeCaseNumber(String(body.case_query||""))'));
 assert.ok(api.includes('.eq("payment_status","paid").maybeSingle()'));
 assert.ok(api.includes('case_provider_messages'));
 assert.ok(api.includes('list_notifications'));
 assert.ok(api.includes('mark_notification_read'));
 assert.ok(api.includes('review_provider_reply'));
 const client=read('pages/auth.js');
 assert.ok(client.includes('initializeAdminCaseTools()'));
 assert.ok(client.includes("'admin-case-search-form'"));
 assert.ok(client.includes("'admin-case-file'"));
});

test('inbound provider email is private, matched to paid requests and never auto-verifies a removal',()=>{
 const inbound=read('supabase/functions/case-mail-inbound/index.ts');
 assert.ok(inbound.includes('INBOUND_MAIL_FORWARD_SECRET'));
 assert.ok(inbound.includes('constantTimeSecret'));
 assert.ok(inbound.includes('case_provider_messages'));
 assert.ok(inbound.includes('delivery_status","submitted"'));
 assert.ok(inbound.includes('requires_admin_review:true'));
 assert.ok(inbound.includes('removal_claimed'));
 assert.ok(!inbound.includes('status:"verified_removed"'));
 const admin=read('supabase/functions/case-admin/index.ts');
 assert.ok(admin.includes('review_evidence:evidence||null'));
 assert.ok(admin.includes('Record the real submission receipt before linking an outgoing email'));
 assert.ok(admin.includes('provider_submission_audit'));
 const out=read('supabase/functions/removal-dispatch/index.ts');
 assert.ok(out.includes('claim_approved_removal_emails'));
 assert.ok(out.includes('case_provider_messages'));
});

test('profile submission alerts are minimal, require authentication and use configured mail only',()=>{
 const worker=read('supabase/functions/case-alerts/index.ts');
 assert.ok(worker.includes('RESEND_API_KEY'));
 assert.ok(worker.includes('PRIVACYDUCKS_ALERT_TO'));
 assert.ok(worker.includes('PRIVACYDUCKS_ALERT_FROM'));
 assert.ok(worker.includes('admin_notifications'));
 assert.ok(worker.includes('auth.auth.getUser(authorization)'));
 assert.ok(worker.includes('case_number'));
 assert.ok(worker.includes('email_configured:false'));
 assert.ok(worker.includes('Idempotency-Key'));
 assert.ok(!worker.includes('street_address'));
 const client=read('pages/auth.js');
 assert.ok(client.includes("functions.invoke('case-alerts'"));
});
