# Privacyducks subscription and refund security audit

Audit date: November 29, 2026. Scope: monthly subscription Checkout, Stripe webhook, Stripe customer portal, cancellation, refunds, authorization and subscription cases.

## Current release posture

**DO NOT ENABLE LIVE CHECKOUT.** Billing products and prices have not been created in the currently connected live-mode Stripe account. Read-only database review returned zero monthly memberships, zero saved subscription checkout attempts, zero billing events and zero refund records at audit time. No test or live charges were created during the audit.

The existing one-time `case-checkout` and `case-payment-webhook` functions are separate and were not changed during this audit.

## Identified and mitigated risks

1. **Unclaimed refunds after a subscription was already canceled.** The cancellation handler now accepts authenticated members whose Stripe subscription is already canceled, looks up eligible invoices, and checks saved refund records. This includes cancellation performed before the request or through a previous Stripe billing portal session.
2. **Refund deadline lost if a Stripe call fails.** The handler saves a service-only refund request and timestamp before irreversible cancellation, so the date of a timely request can be used for retry and review.
3. **Refund deadlines and paid-charge verification.** Executable tests cover the exact 30-day first-purchase and 5-day renewal boundaries. Refund execution checks the retrieved Stripe PaymentIntent and Charge including owner, amount, currency and timestamp; missing or mismatched payment records require manual review rather than a false refund-success claim.
4. **Double refunds and stale status.** Invoice identifiers are unique in `subscription_refund_requests`. Existing Stripe refund IDs are reconciled before attempting another; refund submissions use deterministic Stripe idempotency keys. Signed `refund.created`, `refund.updated`, and `refund.failed` events reconcile asynchronous refund states.
5. **Stripe Portal cancellation bypass.** The portal function now requires an approved, active Stripe portal configuration with both `features.subscription_cancel.enabled` and `features.subscription_update.enabled` set to false. Cancellation and refund review are routed through the account. **Do not publish any alternative customer cancellation link without applying the guarantee.**
6. **Overlapping first-payment and renewal windows.** A 28-day month can result in both an initial payment and a renewal being eligible at once. The system retains claims for both, cancels the subscription, and requires manual support processing instead of refunding only one while displaying success.
7. **New paid subscriptions starting before refund capability exists.** Hosted Checkout now requires both `SUBSCRIPTION_CANCELLATION_ENABLED=true` and `SUBSCRIPTION_AUTO_REFUNDS_ENABLED=true` along with its original independent activation gates.
8. **Expired or repriced Checkout reuse.** Existing open Stripe sessions are checked against the server-selected current price before they are reused.
9. **Revoked subscriptions and fake active cases.** Authorizations recheck current Stripe payment state. Subscription webhook reconciliation cancels active monthly cases when the subscription is canceled or unpaid.
10. **Static-only tests.** Executable pure-logic tests and Edge Function syntax checks were added. They do not replace end-to-end Stripe integration tests.

## Nonnegotiable activation checklist

- Configure Stripe **test-mode** products, the correct two monthly prices, and test-mode Supabase keys/secrets separately from live credentials.
- Register the signed `subscription-webhook` endpoint for `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `refund.created`, `refund.updated`, and `refund.failed`.
- Create a safe Stripe Customer Portal configuration with subscription cancellation and subscription plan changes disabled. Set `STRIPE_PORTAL_SAFE_CONFIGURATION_ID` to its verified identifier and enable the portal only after confirmation.
- Verify Stripe test purchases for Basic ($12.99/month) and Plus ($19.99/month), duplicate clicks, expired/repriced checkout sessions, failed initial payment, payment recovery and cancellation.
- Use Stripe Test Clocks to simulate 30-day and 5-day boundaries, short-month overlapping renewals, and canceled-before-refund retries. Test charge verification failures and refund events.
- Verify that manual support escalation and refund status reconciliation works in the event of a payment API outage or an unusually complex invoice.
- Confirm sales tax treatment, refund disclosures, customer support response practices and legal review.
- Only after those tests should the owner authorize live-mode keys, prices and explicit production activation. Live charging and refund execution were **not** enabled by this audit.

## Known limitations

- Eligible claims involving two qualifying invoices are sent for human review. They are not yet fully automatic.
- If Stripe lacks reliable payment evidence or a refund is pending/failed, the claim requires support investigation.
- Customer refund and cancellation choices still require a full browser walkthrough with a test customer.
- The account-scoped cancellation endpoint targets the current active subscription or latest canceled one; overlapping historical subscriptions may require support.
- The billing portal is intentionally restricted to prevent a refund-bypass path. Its final settings must be verified before launch.
