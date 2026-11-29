# Stripe Sandbox and Test Purchase Runbook

Last reviewed: November 29, 2026

## Purpose

Validate the entire Privacyducks Basic $12.99/month and Plus $19.99/month subscription lifecycle with **no real-money transactions**.

The connected Stripe plugin currently exposes **only the live Privacyducks account**. Do not create live products, prices, subscriptions, or charges while preparing these tests.

## Work already done without a Stripe sandbox

The CI test suite in `test/subscription-flow-mock.test.js` exercises bundled production Supabase Edge Function handlers with a fake network and fake database, including checkout, signed webhooks, refunds, retries, cancellation, and simulated Stripe Test Clock time. Tests **never send a request to Stripe or Supabase**. `test/refund-eligibility-logic.test.js` verifies precise guarantee boundaries.

These simulations do **not** prove that actual Stripe Test Mode webhooks, payment methods, or subscription objects work. The real sandbox walkthrough below is mandatory before launch.

## Staging safety design

1. Add/connect **Stripe sandbox (livemode=false)** to the Stripe plugin. The current connection (livemode=true) must not be used for tests.
2. Use a separate Supabase staging project/branch with independent service credentials and a staging website URL. Do **not** put test subscriptions or Stripe test keys into the production Supabase project that authenticates ordinary customers.
3. In the sandbox, create a Basic product with recurring USD $12.99 monthly price and Plus product with recurring USD $19.99 monthly price. Save their generated test price IDs in server-side staging secrets only.
4. Configure and verify the business's tax obligations, product tax code if appropriate, and Stripe Tax settings before constructing live billing products. Do not infer a taxable category or assume zero tax.
5. Register a **sandbox** webhook endpoint pointing to the staging `subscription-webhook`, with the exact events: `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `refund.created`, `refund.updated`, `refund.failed`.
6. Use the sandbox webhook signing secret specific to that endpoint. Never reuse the live signing secret or put API keys into GitHub or client code.
7. Create a sandbox Billing Portal configuration that permits payment-method management and invoice viewing if appropriate, but has subscription cancellation and plan updates **disabled**. Store its `bpc_...` identifier in `STRIPE_PORTAL_SAFE_CONFIGURATION_ID` on staging.
8. Enable `SUBSCRIPTION_CANCELLATION_ENABLED`, `SUBSCRIPTION_AUTO_REFUNDS_ENABLED`, `SUBSCRIPTION_CHECKOUT_ENABLED`, and `SUBSCRIPTION_FULFILLMENT_APPROVED` **on staging only**, after reviewing the fulfillment limitations. Keep `SUBSCRIPTION_LIVE_APPROVED` off. Leave production gates unchanged.
9. Create a disposable test customer account in staging, not the real customer database. Use Stripe's documented test card **4242 4242 4242 4242**, a future expiry, and an arbitrary CVC in sandbox Checkout only.
10. Confirm webhook delivery, record ownership, exact price, active membership, and separate signed authorization. Without successful payment the subscription may not be treated as active, and no removal case may be created.

## Billing and refund acceptance scenarios

| Scenario | Expected outcome |
| --- | --- |
| Basic initial checkout | $12.99 simulated charge, active only after verified paid invoice |
| Plus initial checkout | $19.99 simulated charge, same verification |
| Checkout canceled before payment | No paid membership or case |
| Initial payment fails | Not active; no fabricated payment success |
| Double-click Checkout | At most one reusable open session, no duplicate subscription |
| First payment canceled after 2 days | Entire initial payment refunded; subscription canceled |
| First payment canceled at exactly 30 days | Entire initial payment refunded |
| First payment canceled at 30 days and 1 second | Outside guaranteed window |
| Renewal canceled after 3 days | Entire renewal refunded, subscription canceled |
| Renewal canceled at exactly 5 days | Entire renewal refunded |
| Renewal canceled at 5 days and 1 second | Outside guaranteed window; future renewals stop |
| Cancellation repeated | At most one refund on each invoice; idempotent receipt |
| Old successful refund later fails | User is not falsely shown a successful refund |
| Stripe Portal cancellation | Account still honors timely refund claim |
| Pending or failed refund | Explicit processing or staff-review state, never silent success |
| Both first and renewal invoices qualify | Each claim preserved, human support review |
| Cancel and then try authorization | No new authorized case when Stripe is no longer paid and active |

### Stripe Test Clocks

Test Clocks advance Stripe's own billing time without waiting weeks. A test subscription must belong to a test-clock-associated customer. The test-key-only cancellation handler reads Stripe's `test_helpers/test_clocks/{id}` `frozen_time` and uses it for refund eligibility and staging request timestamps; live-key accounts never use simulated time.

Test Clock setup is distinct from the normal disposable-customer Checkout walkthrough; an existing non-clock customer cannot simply be attached to a Test Clock after the fact.

### Required sign-off

Run the browser checkout walkthrough and the timed test clock scenarios. Review support handling, cancellation/refund language, sales tax configuration, charge/refund matching, and verification of all Stripe webhook event types.

**Production billing must remain disabled** until these real sandbox results pass and the owner explicitly approves launch. No step in this runbook authorizes live product creation, customer charging, or refunds.
