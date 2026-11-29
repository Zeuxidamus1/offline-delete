# Privacyducks subscription onboarding specification

Status: **checkout, signed webhook, authorization, portal and subscription-case foundation deployed behind feature gates**. No live monthly checkout is enabled. No customer has been charged by this integration.

## Proposed monthly tiers

- **Basic: $12.99/month**. Supported standard people-search sites, managed removal requests, and ongoing monitoring while active.
- **Plus: $19.99/month**. All Basic services, plus custom customer-submitted URLs subject to provider and identity verification.
- Do not advertise exact site counts or claim all websites on the internet are eligible. Show the currently verified provider catalog and the limitations before purchase.
- A custom URL is a request for review, not a guarantee of acceptance, submission or removal.

## Stable identifiers

- One Supabase auth user is the permanent account identity.
- `customer_profiles.customer_number` stores a unique, randomly generated six-digit number. The customer portal displays it with a `PD-C-` prefix (for example, `PD-C-583914`). This identifier remains stable across cases and subscriptions.
- Each new paid, authorized removal campaign receives its own `removal_cases.case_number` using the existing yearly case numbering scheme.
- Canceling, resubscribing, switching plans, or adding a new campaign **does not reissue the customer number** and does not overwrite earlier case records.
- Account deletion or lawful data-erasure requests follow the privacy retention policy, rather than retaining identifiers forever against customer wishes.

## Deployment and activation checklist

The new Supabase Edge Functions are separate from the legacy one-time payment system:
- `subscription-checkout` (JWT required): reads the saved selected plan, verifies profile, validates Stripe price ID/amount/interval, reuses existing open sessions and creates hosted subscription Checkout only when activated
- `subscription-webhook` (JWT disabled intentionally): validates raw Stripe signature, re-reads current subscription, verifies signed-in user's original checkout attempt and paid latest invoice, and reconciles memberships idempotently
- `subscription-authorization` (JWT required): validates signed name and explicit terms for verified active membership; holds case creation until independently approved
- `subscription-portal` (JWT required): opens Stripe Customer Portal for the authenticated user's verified billing customer using only a separately verified no-cancellation configuration

Data: `subscription_checkout_attempts` and `subscription_billing_events` are service-only; `subscription_authorizations` and `subscription_cases` are read-only for their owners. They never mint a membership from client selection or a redirect parameter.

**Required Supabase server secrets** (no values in GitHub/browser):
- `STRIPE_SECRET_KEY` — start with a `sk_test_` key
- `STRIPE_SUBSCRIPTION_WEBHOOK_SECRET` — Stripe signing secret for the **subscription-webhook** endpoint, distinct from legacy payment webhook
- `STRIPE_BASIC_MONTHLY_PRICE_ID` — a real recurring USD price at 1299 cents/month
- `STRIPE_PLUS_MONTHLY_PRICE_ID` — a real recurring USD price at 1999 cents/month

**Activation gates** (all default closed):
- `SUBSCRIPTION_CHECKOUT_ENABLED=true`
- `SUBSCRIPTION_FULFILLMENT_APPROVED=true` (requires operational capacity and verified coverage)
- `SUBSCRIPTION_CANCELLATION_ENABLED=true` and `SUBSCRIPTION_AUTO_REFUNDS_ENABLED=true` (customer guarantees must be operational before charging)
- `SUBSCRIPTION_LIVE_APPROVED=true` only after test-mode end-to-end verification and an explicit live-launch decision; test keys do not need this
- `SUBSCRIPTION_PORTAL_ENABLED=true` after Stripe Customer Portal configuration
- `SUBSCRIPTION_CASE_CREATION_ENABLED=true` only when real authorized case fulfillment is operational

Stripe webhook URL: `https://plapeurvvjezzdeoyxmu.supabase.co/functions/v1/subscription-webhook`.

Subscribe the webhook to `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.created`, `customer.subscription.updated`, and `customer.subscription.deleted`. The webhook must be signed using the configured endpoint signing secret. The legacy one-time webhook is unchanged.

**Do not enable any live gate** until: Stripe products/prices exist; correct tax handling and refund/cancellation terms have been reviewed; webhook receiving tests pass; multiple-click and retry tests pass; customers can manage/cancel subscriptions; and the promised provider coverage plus fulfillment have been verified.

### Test cases required before opening payments

1. With flags disabled, checkout GET reports `ready: false` and POST returns a non-charging error
2. Test-mode Basic and Plus checkout validate $12.99 and $19.99 monthly, reject forged prices and unverified profiles
3. A Checkout return redirect **without** a verified paid invoice grants no access
4. A signed Stripe event updates subscription status; unsigned, mismatched, and duplicate events do not
5. Signing authorization requires the authenticated member's exact profile name, consent text and verified active membership
6. Case creation cannot occur until `SUBSCRIPTION_CASE_CREATION_ENABLED` is explicitly approved; repeat signing remains idempotent
7. Cancellation, payment failure and authorization revocation preserve history and stop new case actions
8. Stripe Customer Portal manages payment methods and cancellation with no client-side Stripe secret

## Refund and cancellation policy (adopted November 29, 2026)

Customer-facing policy: [Refund Policy](https://privacyducks.com/refund-policy.html).

- The first paid subscription invoice has a guaranteed **full refund for 30 calendar days**, measured from the successful payment timestamp.
- Each subsequent monthly renewal payment has a guaranteed **full refund for five calendar days** after its successful charge timestamp.
- Outside the relevant window, charges are not routinely refundable except where law requires; support may issue a discretionary courtesy refund.
- Eligible cancellations end that subscription immediately and refund the charge to the original payment method. Otherwise cancellation schedules the subscription to end at the current paid period expiration.
- Subscription cancellation, refund, authorization revocation, and account deletion remain separate processes.
- A refund must never be displayed as completed unless the payment processor confirms the result.

### Implementation

- `subscription-cancel` requires a real signed-in account, matches the membership's Stripe customer and subscription IDs, checks the latest paid invoice's `billing_reason` and `status_transitions.paid_at`, uses `30 * 86400` and `5 * 86400` second windows, verifies invoice payment and charge, and creates a Stripe refund with a deterministic idempotency key.
- Only successful Stripe refund responses are recorded as successful; pending and unverifiable refunds are shown as pending or requiring support review.
- Customer-readable, server-written `subscription_refund_requests` records requests and outcomes; no direct client-side refund operations.
- `SUBSCRIPTION_CANCELLATION_ENABLED=true` enables online cancellation; `SUBSCRIPTION_AUTO_REFUNDS_ENABLED=true` separately enables refund execution after testing. Both are closed by default. Subscription Checkout additionally requires both flags to be enabled before it can charge anyone.
- Refund requests from Stripe Portal cancellations may still qualify. We honor the verified Stripe `canceled_at` timestamp if cancellation was recorded during the guarantee window, even if the customer requests reconciliation later.
- When an initial charge and monthly renewal both fall within their respective refund windows (possible after a 28-day month), we preserve requests for both invoices and require staff review rather than automatically refunding only one.
- Only refund requests linked to the authenticated Stripe subscription owner and the correct Stripe customer are processed. For normal cases, Stripe refund idempotency keys prevent duplicate refunds; signed `refund.created`, `refund.updated`, and `refund.failed` events reconcile the stored refund status.
- `subscription-portal` requires `STRIPE_PORTAL_SAFE_CONFIGURATION_ID` pointing to a verified Stripe billing portal configuration with `subscription_cancel.enabled=false` and `subscription_update.enabled=false`. This prevents Portal actions from bypassing refund-aware cancellation. The account Cancel Subscription button performs cancellation/refund processing; canceled members can also request refund reconciliation. A customer who cancels by contacting support must also receive their guaranteed refund if eligible.
- Test normal cancellation, renewal refund exactly at the 120-hour boundary, full 30-day initial refund, missing invoice payments, duplicate clicks, Stripe retry/idempotency, charge mismatches, and webhook reconciliation before enabling gates.
- Refunds should be reviewed for local consumer protection law and tax implications before charging customers.

## Planned customer journey

1. Sign up and verify email. Customer number is assigned when profile is created.
2. Choose Basic or Plus; present accurate supported-provider scope, recurring price, renewal frequency and cancellation terms.
3. Start Stripe Checkout **subscription mode** with a server-selected plan/price ID. Never trust a client-provided price or entitlement.
4. On a verified `checkout.session.completed` plus appropriate subscription and invoice events, reconcile membership. Checkout return URL alone is NOT a payment confirmation.
5. Request profile details and separate, versioned signed authorization from the customer. Do not submit any provider requests before verified consent.
6. Create a new case for the active membership only after billing is verified and authorization is valid. Use one idempotent creation operation; return an existing case for duplicate events.
7. Begin supported provider work, record actual receipts, and show case number and verified progress in the portal.

## Membership storage and entitlement

- `customer_memberships` is populated/updated by trusted billing webhook processing only; customer-facing access is SELECT-only through owner-restricted RLS.
- Store Stripe customer and subscription identifiers privately for reconciliation.
- Use lifecycle states `incomplete`, `trialing`, `active`, `past_due`, `unpaid`, and `canceled`.
- For Plus-only custom URLs, enforce eligibility **server-side**, not just by hiding a browser button.
- Never claim a paid membership when no verified webhook has recorded it.
- One customer may have multiple historical memberships and cases; define active entitlement from Stripe state and local reconciliation.
- No automated case processing if authorization has been revoked, case eligibility is invalid, or billing entitlement has ended.

## Cancellation and return

- Customers should have a Stripe Customer Portal link to cancel or update their card. Show the exact paid-through date and explain whether service continues to period end.
- Handle `customer.subscription.updated`, `customer.subscription.deleted`, and invoice payment events with signature verification and idempotent event storage.
- After cancellation, retain historical case progress according to policy, stop future service at the contractual effective date, and never erase the case automatically.
- On resubscription six months later, reuse the customer number and create a **new** authorization and case when a new campaign begins.
- A subscription renewal is not automatically a brand-new case; continued monitoring belongs to the same campaign until the agreement defines otherwise.
- Upgrades/downgrades need clear proration terms and must update custom-URL entitlement only after verified billing state.

## Safety requirements and deployment gates

- Existing one-time `basic_10` and `managed_22` cases must remain readable and actionable under their original terms.
- Do not repurpose the existing one-time `case-checkout` and `case-payment-webhook` as subscription billing without implementing separate session mode, price IDs, event validation and recurring invoicing.
- Use test-mode Stripe billing first. Confirm the **Privacyducks** Stripe account before any live-mode product or price is created.
- Verify supported-provider coverage, authorization wording, refund terms, disclosures, and privacy policy before opening enrollment.
- Do not collect full payment card details in Privacyducks; use hosted Stripe Checkout and customer portal.
- Keep the first Whitepages Playwright adapter supervised: no CAPTCHA bypass, no automatic phone/email verification and no submission without explicit authorization and an approved provider process.
