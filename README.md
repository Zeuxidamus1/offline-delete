# Parish Digital

Intended business domain: **parishdigital.net**. This is the selected domain, not an active production deployment.

An isolated business pivot to website design and maintenance for small businesses. **Development and staging only; not an approved public launch.** The original branch and legacy data are preserved.

## Run the fictional preview

Requires Node.js 24+; there are no dependencies for the local preview.

```sh
npm ci
npm test
npm start
```

Open http://127.0.0.1:3000. Use **Client login** to switch between two fictional customers and a fictional administrator. Complete a project as a customer, then send a preview and record its publication as the administrator, then activate maintenance as the customer. The demo binds to loopback only, stores fictional data in ignored `data/`, and does not charge cards, send email, or deploy websites. Do not enter real customer data. Use a different data directory in tests.

## Commercial model

- $499 one-time development; $249.50 deposit and $249.50 after approval but before publication.
- Up to five standard pages and two reasonable revision rounds.
- $19.99 per month after the site launches, with explicit consent; 15 minutes included monthly, no rollover.
- Extras are quoted and accepted before payment/work. New projects use configurable prices; existing projects preserve the agreed amount.
- Customers own their domains; domain fees and premium integrations are extra.

The public site, six fictional portfolio examples, admin dashboard, customer dashboard and project/maintenance workflow are in `public/`. The central state machine and limits are in `supabase/functions/_shared/domain.mjs`. The local HTTP server and test harness share those rules. The studio uses the selected Parish Digital name and parishdigital.net domain; support details, service agreement, pricing for extras, and public domain configuration still require business approval.

## Staging

Eight new service-only tables, an isolated private Storage bucket, rate limiting and atomic billing event processing have been added to the existing **Privacy Ducks Staging** database, without modifying the legacy tables or copying legacy accounts. The SQL is in `supabase/sql/`; do not reapply these files to the same staging environment. `studio-api` and `studio-webhook` have been deployed under new names; they are intentionally locked until the separate studio configuration is supplied. All database operations use the verified identity and project ownership; admins must have MFA level 2. No customer account is automatically added to the new allowlist.

Stripe is disabled without a separate sandbox key and webhook secret; the code rejects live keys/events. Never use the old live account for testing. The local simulation does not constitute a real Stripe integration test. See [launch checklist](docs/LAUNCH_CHECKLIST.md) and [audit](docs/AUDIT.md).

## Generate independent customer websites

```sh
node scripts/build-client.mjs examples/client-site.json
node scripts/verify-client.mjs client-builds/fictional-cypress/v1
```

The exporter creates a separate version directory with four responsive HTML pages, CSS, and SHA-256 integrity manifest. Increment the version to create a new backup; do not overwrite previous versions. The demo contact form is disabled. A real export requires an explicitly configured HTTPS contact endpoint and valid domain; the endpoint owner must confirm delivery/anti-spam behavior. Deploy the verified output using an approved commercial host, retain the previous version for rollback, then record the verified website URL in the admin dashboard. The proposed host is Cloudflare Pages. Prepare a verified, fictional-only staging upload using `node scripts/prepare-hosting.mjs client-builds/fictional-cypress/v1`. Read [hosting and operating budget](docs/HOSTING.md) for the approval gates and cost model. Provider-side upload, DNS, monitoring, rollback, and independent offsite backup execution still require an approved hosting connection.

## Important

- Never deploy the old main branch or this staging branch to an existing customer-facing domain as part of testing.
- Never add real customer data or secrets to this public repository.
- Do not use the old business's email or user records to operate the replacement service.
- Use draft policies only for review; obtain legal and tax review before accepting customers.

The [pilot checklist and hosting plan](docs/HOSTING.md) covers independent demo generation, staged file verification and local backup restoration. The [first-customer plan](docs/PILOT_SALES.md) contains a draft outreach message and workload limits; no outreach has been sent.
