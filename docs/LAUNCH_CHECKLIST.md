# Remaining configuration and launch gates

## Brand and business decisions
- Business name selected: Parish Digital. Intended domain: parishdigital.net. Verify domain ownership/registration and trademark clearance; configure DNS and TLS only after launch approval.
- Confirm customer-facing support address, refund/cancellation terms, additional service fees and transfer timelines.
- Review local business registration, tax, contractual and departmental outside-employment requirements with qualified professionals.
- Review the draft service policies; do not publish them as finalized legal terms.

## Isolated Supabase setup
- Use Privacy Ducks Staging for testing only, or a dedicated replacement project. Production legacy project untouched.
- Configure STUDIO_APP_ORIGIN to the exact HTTPS staging origin; set STUDIO_BRAND if desired.
- Supply the chosen project's URL and publishable key in public/runtime-config.js. No service keys in frontend.
- Allowlist the staging redirect URL in Supabase Auth. Use invited synthetic test accounts, not the legacy profiles; insert their UUIDs in studio_access with appropriate roles. Admin must enroll MFA and establish AAL2; create a staging administrative sign-in/MFA flow before public launch.
- Review Auth registration model and password leak protection. Implement approved production registration/verification workflow in a separate production project before allowing public signups.
- Serve frontend with restrictive CSP including the approved Supabase HTTPS API as connect-src. Use no wildcard origins.
- Verify Storage signed download, authorization boundaries, cross-account ID guessing, rate limiter and billing RPC race tests in the actual staging instance.

## Stripe sandbox
- Create/select a separate Stripe sandbox (not the connected live Privacyducks account).
- Configure restricted test API key as STUDIO_STRIPE_TEST_KEY and webhook signing secret as STUDIO_STRIPE_WEBHOOK_SECRET; do not send them in chat or commit them.
- Enable STUDIO_PAYMENTS_ENABLED only after both are configured. API rejects live prefixes and webhook rejects live events.
- Register studio-webhook endpoint for Checkout completion/async success/failure/expiry, invoice paid/payment failed, subscription updates/deletion, disputed/refunded charges and early fraud warnings. Validate risk-event relationship mapping for subscription invoices and refund reconciliation before launch.
- Test Checkout, abandoned sessions, duplicate webhook delivery, event reorder, renewal, failures, cancellation, quotes, and refund/dispute handling.
- Verify invoice/receipt and customer billing portal settings. The customer dashboard currently shows a payment ledger rather than hosted invoice PDFs.
- Do not switch to live mode until user approves and go-live review passes.

## Hosting and maintenance
- Cloudflare Pages is the proposed commercial static hosting provider (confirm managed-client terms and account arrangement before launch). See [hosting decision and operating budget](HOSTING.md). Local fictional-only upload preparation and integrity tests are implemented; provider account, private preview access, and actual deployment are outstanding. Create a separate project/site per client.
- Configure automated deployment, TLS, custom domain validation, verified contact form handler, availability/performance checks, and rollback to prior verified artifact.
- Test real website contact delivery, backup restoration, website transfer, certificate renewal and monitoring alert delivery.
- Configure new transactional email sender and a durable outbox delivery worker with retries, dedupe and minimal personal data. Old Gmail configuration must not send replacement-business mail.
- Configure recurring reminder jobs (unpaid deposits, pending approvals, domain renewals, request due dates); test opt-in/transactional scope and no duplicate alerts.
- Confirm dashboard visual/mobile/accessibility and cross-browser behavior; fix any layout issues and complete production security review.

## Approval
Do not merge into main, point the old domain to this business, publish the replacement, accept real customer payments, or migrate old personal data without explicit approval.
