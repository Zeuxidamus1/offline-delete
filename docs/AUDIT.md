# Infrastructure and validation audit

## Existing system

GitHub repository: Zeuxidamus1/offline-delete. Original main commit: 8fc6a023124efb3e3ed7e3c8b4a43367ccea5f37. It contains a Node demo, a static Pages build, Supabase auth, multiple removal-specific workflows, and Stripe Checkout/webhook code. Main is intentionally preserved. This clean branch retains the development architecture (Node/static site, Supabase Auth/PostgreSQL/Storage/Edge Functions, Stripe Checkout and signed webhook pattern), but does not inherit the former workflows or expose the former branding and customer records.

Existing Supabase projects: Offline Delete (production) and Privacy Ducks Staging. The table metadata was reviewed without reading customer rows. The policy metadata query returned no rows, so this is not a completed review of legacy individual policy predicates. No production schema or data modified. New schema uses service-only access and explicit identity/ownership checks; no legacy accounts are copied.

New staging objects:
- studio_access, studio_config, studio_projects, studio_inquiries, studio_checkout_attempts, studio_billing_events, studio_notification_outbox, studio_rate_limits.
- studio-private, private file bucket with MIME/size controls and restrictive client policy.
- studio_rate_limit and studio_record_event, invoker functions with execute granted only to service_role.
- studio-api and studio-webhook as separate functions with explicit authentication/signature guards.

Verified all eight new tables have RLS enabled, anonymous/authenticated SELECT denied, and service_role SELECT enabled. Pricing seeded to $499 and $19.99; no projects or authorized accounts were populated. Private bucket flag false. Existing security advisor reported leaked password protection disabled; resolving it is a launch prerequisite. The broader pre-existing policies and other settings should not be assumed secure.

Stripe connector exposed only a live Privacyducks account. No Stripe writes, charges, account settings, new live products, or production credentials were used. Stripe sandbox secrets and a webhook destination must be configured separately and verified.

## Local tests

- Development deposit/balance amount and sequence, two-party approval, review version and publish gates.
- Maintenance payment gate, no-rollover allowance, accepted and paid quote for excess time, renewal idempotency.
- Customer isolation, unauthenticated access, administrator-only actions and private notes, duplicate payments, invalid upload types, fixed project pricing, invalid URL checks.
- Node project source syntax checks, independent static website build and manifest hash verification.
- Headless local Chromium was unavailable, but the managed browser subsequently rendered the owner-only preview. Verified desktop homepage, client onboarding, simulated $249.50 deposit, administrator dashboard receipts and project status, and preview submission advancing to customer review. The deployed URL is owner-only and redirects unauthenticated browser sessions to ChatGPT sign-in. Full mobile, accessibility and cross-browser audits remain outstanding.

## Staging limitations

Edge Functions were uploaded successfully; actual authenticated invocation, provider signature delivery, live DNS/hosting, email, and remote end-to-end tests have not been completed. Do not treat deployed function status as integration verification. A separate sandbox Stripe account, authorized test accounts, a staging origin and MFA are required. The notification queue exists but its mail transport and recurring scheduled jobs are not configured. Only use synthetic data until staging has passed its production-like security and integration checks.

## Owner-only review version

https://bayou-web-studio-sandbox.jrusso332623.chatgpt.site is a separately hosted, private fictional demonstration using the same UI and shared business rules. Demo state and uploads stay in the browser; it is not connected to the staging database, Stripe, or email. Do not enter real customer or payment data. The original GitHub main branch remains unchanged.

## Branding decision

Parish Digital is the chosen business name; parishdigital.net is the intended production domain. The owner-only preview keeps its existing temporary URL to preserve access and browser-local demo data. No DNS, registration, public deployment, or live billing changes were made.
