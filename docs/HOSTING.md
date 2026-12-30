# Hosting and operating budget — decision record, 2026-12-29

## Recommendation (staging only until approved)

Use Cloudflare Pages for lightweight, independent static HTML/CSS websites, subject to verifying the account terms and managed-client arrangement. Do not use GitHub Pages for commercial hosting; GitHub remains a source/version-control service only. Keep client domains in client-owned registrar accounts. Prefer client-owned Cloudflare zones/accounts with expressly delegated access where practical (and do not resell provider subscriptions without confirming permission). Each website has its own project, artifact, monitoring entry, domain configuration and transfer checklist. One central Parish Digital portal/database, not one Supabase project per client.

Cloudflare Pages static asset requests are currently free/unmetered, but dynamic functions have quota/billing limits. Current account limits include 100 Pages projects and 500 monthly builds on the free tier. Budget before exceeding quotas and reassess around 75 projects if using a shared account; don't evade limits by creating accounts. For larger portfolios consider Workers Static Assets or Workers for Platforms after review. Cloudflare Pages apex domains require Cloudflare nameservers; a separately hosted DNS zone can connect a subdomain via CNAME. Obtain the owner's approval and preserve existing DNS/MX records before any nameserver or record changes.

## Operating budget (illustrative, USD)

| Shared monthly item | Allowance |
| --- | ---: |
| Supabase Pro, one isolated production project | $25 |
| Cloudflare Pages static delivery | $0 within published limits |
| Workers Paid, if needed for shared secure contact/monitoring functions | $5 |
| Resend Pro, if needed for transactional notifications and contact delivery | $20 |
| Parish Digital domain/business mailbox/admin reserve (estimate) | $10 |
| Shared budget | $60 |
| Monitoring, offsite backup storage, extra usage allowance (estimate) | $1.50 per active site |

These are planning assumptions, not quotes or guaranteed rates. Start with free development tiers where appropriate; review quotas and the actual monitoring/backup plan before opening production. Better Stack's 10 free monitors can be used during the pilot if its terms suit the use case; larger tiers must be priced before capacity grows. Provider pricing, traffic, contact volume, client-owned account arrangements and insurance/taxes can change costs. Additional domains, premium integrations, business mailboxes and specialized hosting are customer-paid only with clear disclosure; no unrestricted quotas.

Standard domestic Stripe online card fee: 2.9% + $0.30; pay-as-you-go Billing: 0.7%. On $19.99, these total about $1.02, leaving $18.97 before expenses. Two $249.50 development payments cost about $15.08 total in standard processing, leaving $483.92 before costs. Invoicing, disputes, international cards, tax products and other paid features may add fees.

| Active subscribers | MRR | After estimated processing, shared budget and per-site reserve | Included edit time if fully used |
| ---: | ---: | ---: | ---: |
| 5 | $99.95 | $27.35 | 1h 15m |
| 10 | $199.90 | $114.70 | 2h 30m |
| 25 | $499.75 | $376.75 | 6h 15m |
| 50 | $999.50 | $813.50 | 12h 30m |
| 100 | $1,999.00 | $1,687.00 | 25h |

These balances are before owner's labor, tax, insurance, legal costs, software not listed and other expenses; not net profit. At $30/hour labor valuation, deduct $7.50/site if all included edits are used (plus admin, monitoring and incident time). Four active plans cover the modeled infrastructure/processing but not labor; seven cover those plus 15 minutes of edit labor each at $30/hour, excluding any other labor. Target 4–6 hours of total work for a standard $499 build; quote additional scope separately. Pilot with 3–5 clients, record actual time/fees and expenses monthly, only scale as capacity permits.

## Safe staging release workflow

1. Generate a versioned site from fictional example data and verify integrity:
   ```sh
   node scripts/build-client.mjs examples/client-site.json
   node scripts/verify-client.mjs client-builds/fictional-cypress/v1
   node scripts/prepare-hosting.mjs client-builds/fictional-cypress/v1
   ```
2. The third command checks hashes, rejects non-demo or modified builds, adds restrictive headers and creates a separate upload directory. The release JSON is outside that directory. Retain source and previous versions privately. The script makes no network calls. It only supports fictional demos; real builds need separate reviewed release authorization and a functional form handler.
3. Once an approved Cloudflare account exists, create a dedicated staging Pages project, configure preview access with Cloudflare Access and verify unauthenticated requests fail before sending preview links. Preview branch deployments may otherwise be public; noindex is NOT access control. Do not upload real customer information or connect domains in this pilot.
4. After the user authorizes the staging deployment and private preview has been configured, use the provider's documented direct upload workflow with a least-privilege account-scoped token held in a secret store or CI environment, never in chat or Git. Supply the verified upload directory only. Record deployment ID, client/site mapping, version, timestamp and integrity hashes privately. Never expose provider tokens to browser code.
5. Test HTTPS, public routes (only after public-launch approval), mobile, accessibility, blocked indexing for previews, forms, and external monitoring (for private previews use an approved authenticated synthetic check). Test restoring a prior release, including rebuilding from private offsite backups when provider deployment retention expires.
6. For each actual launch: require documented customer approval and final payment; verify ownership/change authorization, DNS/MX preservation, domain/TLS, forms, performance, monitor and backup. Record verified publication; offer separately consented recurring billing. Do not equate an admin status change with successful deployment.

## Operations and exit

- Schedule routine website checks and batched maintenance during off-duty windows. Avoid promising 24/7 individual support; urgent outages receive provider/monitoring alerts, not guaranteed instant response.
- Use static sites for default plans; booking/ecommerce/custom databases and high-volume forms are separately scoped. Verify the secure shared contact service with tenant-specific routing, validation, anti-spam, rate limits and delivery testing before selling.
- Establish private independent backups of source/configuration, assets and release files; validate restores. Provider rollback is convenient but not an independent backup.
- Monitoring: start with HTTPS availability checks and sensible consecutive failure threshold, send actionable alerts; check certificate/domain renewal and periodic performance. Confirm coverage cost before exceeding the starter monitor quota.
- On cancellation: provide agreed website/source and asset package (subject to licenses), transfer deployment/configuration or assist with independent hosting, preserve domain ownership, avoid breaking existing mail, remove delegated credentials once transfer verified, and handle retained records per reviewed policy.

## Official reference links (pricing checked 2026-12-29)

- https://developers.cloudflare.com/pages/functions/pricing/
- https://developers.cloudflare.com/pages/platform/limits/
- https://developers.cloudflare.com/pages/configuration/custom-domains/
- https://developers.cloudflare.com/pages/configuration/rollbacks/
- https://developers.cloudflare.com/pages/get-started/direct-upload/
- https://developers.cloudflare.com/workers/platform/pricing/
- https://www.cloudflare.com/terms/
- https://supabase.com/pricing
- https://resend.com/pricing
- https://betterstack.com/docs/uptime/monitoring-start/
- https://stripe.com/payments/pricing
- https://stripe.com/billing/pricing
- https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits

No hosting account is connected, no production resources created, no DNS changed, no charges authorized, and no provider-side deployment or restoration tested yet.

## Pilot preparation — 2026-12-30

All six fictional portfolio concepts now export independently with web-optimized illustrative generated photography, service details and working internal navigation. No demonstration accepts contacts or appointments. Keep the photography identified as illustrative; do not represent sample sites as completed client projects.

From the staging branch, use:
```sh
node scripts/build-portfolio.mjs client-builds 2
node scripts/prepare-hosting.mjs client-builds/fictional-cypress/v2
node scripts/restore-release.mjs hosting-artifacts/fictional-cypress/v2 restored-cypress
```
Use a fresh version and destination each time. The prepared upload folder contains only verified public demo files and safety headers. The restore command checks all release hashes and refuses to overwrite existing folders. Local automated testing serves the restored demo and checks every page and asset. This verifies local release integrity and restoration, not Cloudflare delivery, access control, uptime alerts, or an independent offsite backup service. Those remain launch gates after provider account connection.

### Pilot checklist

- Create a dedicated Cloudflare account; enable MFA and verify account/managed-client terms. Do not use the old privacy-business domain.
- Confirm control of parishdigital.net before any DNS changes; review the registrar, renewal cost and existing DNS/MX first.
- Make a dedicated fictional staging Pages project; restrict preview access before any real customer information is uploaded.
- Upload the verified Cypress demo release, confirm HTTPS, check pages and assets and independently confirm authentication restrictions.
- Put the verified release in private offsite backup storage. Restore a fresh release and compare hashes, then test rollback on the staging deployment.
- Configure an external HTTPS availability monitor with failure threshold and verified alert destination; simulate an outage on staging only. Record date, recovery time, cost and delivery result. Never promise 24/7 owner support.
- Once production payment, database, contact form, email, permissions, cancellation and published-domain checks pass, launch a limited 3–5 customer pilot with approval.
