# Subscription operations, transactional notifications, and policy review

Implementation date: 2026-11-29

## Release status and safeguards

The live Stripe connector currently exposes only the live Privacyducks account, and no live recurring subscription products/prices have been created. Checkout and automatic refunds remain disabled by their independent Supabase feature gates. The new operations screens are read-only for payment outcomes.

Two authenticated administrators exist in `public.case_administrators` at implementation time. They can access `/admin.html`, where the billing panel loads a server-side administrator-only queue. Non-admin users cannot retrieve refund records from the administrator function.

No artificial memberships, refund requests, notification rows or customer payment histories have been inserted into the real database.

## Administrator refund operations (#1)

- `subscription-billing-admin` validates the caller's Supabase JWT and rechecks their membership in `case_administrators` server-side.
- The admin UI displays recent real subscription/refund records, their processor status, requested date, eligibility, and verified invoice amount *only when Stripe's invoice matches the user's subscription and customer ID*. Missing Stripe data is shown as `Amount not verified`; no prices are inferred.
- Administrators can add internal review notes to `subscription_refund_review_notes` without changing a charge, a refund status, or a customer authorization. Notes are never exposed through customer RLS queries.
- Staff must complete manually-reviewed refunds in Stripe when appropriate and reconcile outcomes. This panel does not issue charges or discretionary refunds.

## Transactional email notifications (#2)

- `billing_notification_outbox` is populated by trusted SQL triggers when `customer_memberships` or `subscription_refund_requests` records change.
- Customer event types: subscription activation, cancellation scheduled, cancellation final, payment issue, refund processing, refund confirmed, and refund support review. Administrators also receive a distinct notification when support review is required.
- `subscription-billing-notifications` can send queued transactional messages through Resend. It requires a service-role token or a verified administrator, and uses `RESEND_API_KEY`, `PRIVACYDUCKS_ALERT_FROM`, and `PRIVACYDUCKS_ALERT_TO`. No API key is stored in GitHub.
- The signed Stripe webhook and refund-cancellation handler request notification delivery after a successful account change, without making email delivery a condition of successful billing.
- Each notification uses a unique database event key and provider idempotency key. Failed deliveries remain queued for further attempts, including an admin-only manual retry action.
- If sending credentials are absent, event records are retained but no claim is made that email was sent. Billing events may exist even when email delivery is unavailable.
- Customer notification history shows whether an actual email was confirmed sent. It never displays undelivered messages as sent.

## Legal documents (#3)

Public draft pages:
- `/privacy-policy.html`
- `/terms-of-service.html`
- `/removal-authorization.html`
- `/refund-policy.html` (already adopted policy)

The first three pages are plainly identified as *Draft for legal review*. Before adoption, verify the registered legal entity, mailing address, actual cookies and analytics, specific data retention/deletion schedules, governing law and dispute provisions, and the actual supported services. Legal counsel should review final language. Do not treat draft text as a binding, approved replacement for the signed authorization version.

## Customer billing (#4)

- `subscription-billing-account` requires a genuine Supabase session and restricts all customer queries by server-derived `user.id`.
- When Stripe is configured, it validates customer, subscription, and signed metadata before returning verified invoice amounts and dates. It also returns stored status and history when Stripe is not configured, but marks live Stripe invoice history as unavailable.
- The customer workspace now displays actual plan and renewal/cancellation status, verified invoices, recorded refund requests and current refund states, and billing-event notices.
- A refund marked `pending` or `review_required` is never described as successfully paid.
- Renewal and cancellation displays are informational. The existing refund-aware cancellation controls and Stripe portal restrictions remain in force.

## Validation

GitHub Actions executes application tests, TypeScript parsing checks, and simulated Stripe/Supabase contract tests without contacting payment APIs. RLS was checked on new tables: `subscription_refund_review_notes` has no client policy; `billing_notification_outbox` permits customers to read only their own recipient-role=customer rows. No live customer payments or transactional billing emails were initiated during development.

## Remaining prelaunch actions

1. Obtain legal and operational approval for the Privacy Policy, Terms and Authorization documents.
2. Verify Resend transactional sending configuration and domain authentication before customer email delivery.
3. Create isolated Stripe Test Mode prices, a staging Supabase environment and a safe Stripe billing portal configuration.
4. Run real sandbox checkout, test clock renewals, refunds, failures and email-delivery acceptance tests.
5. Configure legal agreement consent and approved checkout disclosures before live recurring billing.
6. Only enable live billing after test evidence and explicit business approval.
