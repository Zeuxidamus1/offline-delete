# Privacyducks subscription onboarding specification

Status: **design and database foundation only**. No subscription Checkout or new recurring billing is enabled.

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
