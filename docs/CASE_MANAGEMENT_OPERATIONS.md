# Privacyducks Case Management | Implementation status
Updated 2026-11-29. This file documents implemented behavior, configuration still needed, and non-negotiable launch safeguards.

## Actual customer journey

1. Customer creates an account with email/password or GitHub; successful sign-in/confirmation redirects to dashboard.
2. Customer saves a profile under **My Information**. The owner-only profile record persists under Supabase RLS.
3. A first profile submission queues a private administrator notification; material changes also notify, rate-limited to one per 15 minutes.
4. Customer opens **My Cases**, chooses **Basic Cleanup** ($24.99 once, 10 designated provider tasks), and signs the displayed authorization. The database creates an unpaid order with a UUID internally **but no public case number**. The $8.99 monthly plan is displayed as coming soon and cannot be purchased.
5. Stripe checkout remains disabled until the merchant secrets and both `STRIPE_CHECKOUT_ENABLED=true` and `BASIC10_FULFILLMENT_APPROVED=true` are configured. Do not set the latter until the selected 10 provider routes, refund terms, and fulfillment process are operational.
6. The existing Stripe webhook validates its signed raw request, Stripe session, user, amount ($24.99 for Basic), service type, and stored payment session ID. Only that signed paid transition causes the database to assign a case number and enqueue a payment notification.
7. A customer sees their case number, actual task states and sanitized updates, never raw internal correspondence. No fake provider success states are created.

## Case numbers

Canonical format is `YY-NNNNNN`, e.g. `26-000001`. Case number is NULL until a database UPDATE first changes the payment state to `paid`. Database upserts a counter by Central Time payment year and reserves an increment atomically; only 1–999999 per year. Counters reset each January 1, Central Time. Once assigned, the number cannot change. Existing paid records with a stored Stripe payment-event receipt were backfilled safely; no new orders were fabricated.

Admin case lookup uses `normalizeCaseNumber`; examples:
- `26-1` ⇒ `26-000001`
- `26-00000001` ⇒ `26-000001`
- `27-1` ⇒ `27-000001`
- `26-0`, malformed values, and more than six significant digits are rejected.

Search is only in the role-protected `case-admin` function after an administrator-role lookup.

## Administrator

`/admin.html` contains a case-number search and notification inbox. A paid case file includes owner contact data, signed authorization, paid amount and date, site-specific tasks, logged provider messages, evidence, and customer-visible updates. Customer personal information never appears in notification emails.

To log actual manual provider form submissions, use the established **Record Manual Submission** flow; it requires a verified submission route, paid case, valid authorization, and a real receipt. This now also creates a sanitized customer status update.

The admin reply review supports `acknowledged`, `needs_customer`, `request_rejected`, and `verified_removed`. A verified removal requires an actual prior submission and a substantive evidence note; a provider statement alone should not be accepted without verification. The evidence is saved to the private provider-message record.

## Administrator emails (not fully operational until configured)

`supabase/functions/case-alerts` sends minimal notifications through Resend and uses server-side secrets. It can be invoked by the authenticated customer's client after saving a profile and by the signed Stripe webhook after payment. It will simply keep a DB notification queued if email configuration is absent. Environment variables:
- `RESEND_API_KEY`
- `PRIVACYDUCKS_ALERT_FROM`: verified sender at the business domain
- `PRIVACYDUCKS_ALERT_TO`: business administrator inbox

The email contains the date and time (Central), assigned case number if paid, confirmed amount, package and a link to the protected dashboard. **It does not send customer contact information.** No email sending has been validated against a real business mailbox in this release.

## Provider email correspondence (inbound adapter built; mailbox forwarding pending)

`supabase/functions/case-mail-inbound` is a private HTTP endpoint, requiring a server-side `INBOUND_MAIL_FORWARD_SECRET` of at least 32 characters on every call in the `x-mail-forward-secret` header. Use it **only** behind a trusted mailbox forwarding adapter or signed email provider webhook that converts the inbound message to this JSON schema:

```json
{
  "message_id": "unique-provider-message-id",
  "in_reply_to": "recorded-outbound-message-id-if-present",
  "from": "privacy-team@provider.example",
  "to": "removals@privacyducks.com",
  "subject": "Re: Privacyducks PD-26-000001 [provider-slug]",
  "text": "Response text",
  "site_slug": "provider-slug",
  "received_at": "2026-11-29T12:00:00Z"
}
```

The system accepts a response only if it matches a previously logged outbound email or a real submitted provider receipt with an exact case-number marker and site slug. Incoming text and headers are kept in `case_provider_messages`, a service-role-only RLS table; duplicate message IDs are idempotently ignored. A DB trigger writes **Provider response received; under review** to the customer-facing updates and queues a private admin notification.

A conservative phrase classifier suggests `receipt_acknowledged`, `more_information`, `request_rejected`, `removal_claimed`, or `unclear`. **It never automatically changes a task to Verified Removed.** Admin review and evidence are required.

The email forwarder is not configured by this code change. No real provider reply has been ingested through the new endpoint yet. Email service logs and attachment ingestion need separate verification.

## Outbound messages

Existing `removal-dispatch` remains separately disabled by `REMOVAL_DISPATCH_ENABLED` and the approved-provider audit. Every provider email must have verified acceptance and authorized-agent permission before any automatic sending. After a confirmed outbound send, the worker now writes the provider message into the private case file and a sanitized customer update. Manual submission references still require evidence and admin actions.

## Security and launch checklist

- Customer profiles, signed authorizations and case tasks are scoped to owner under RLS.
- Administrator notifications, raw provider emails, case-number counters and provider audit records cannot be selected by ordinary authenticated users.
- `customer_case_updates` is owner-readable but not client-writable.
- Admin lookups check `case_administrators` server-side; typeahead search is never anonymous.
- A customer can start only a `basic_10` $24.99 unpaid order; there is a unique constraint preventing duplicate open orders for that package.
- No automatic payment confirmation from returning to the success URL. No case number until the signed Stripe webhook confirms paid.
- No monthly subscriptions or 35/50-provider active entitlement has been implemented.
- Before launch: validate 10 accepted provider channels, legal authorization and refund policy, Stripe test mode, live business mailbox/Resend sending, trusted inbound forwarding and thread matching, response QA, and end-to-end browser testing with a real test account.

**Operational truth:** Database, frontend, admin search and secured email intake infrastructure are deployed. Payments, external admin email delivery and live email forwarding are still gated by missing operational configuration. Do not claim complete end-to-end automation.
