# PrivacyDucks | Phase 2B supervised browser worker pilot

## Status
Development branch `feature/supervised-browser-worker-20261129`, draft PR #4, layered on draft Phase 2 PR #3 (which is layered on Phase 1 PR #1). No GitHub Pages deployment. No production Stripe/billing changes.

**Back-end preparation only**: Supabase has the additive migration `20261130010516_browser_worker_one_attempt_lease` and an Edge Function named `browser-removal-worker`. The function is deployed with platform JWT verification disabled because it uses a **separate** machine credential checked inside the handler (not a browser auth session). It is **not operational** without `BROWSER_WORKER_ENABLED=true` and a high-entropy `BROWSER_WORKER_SHARED_SECRET` configured on the server. Neither credential nor activation has been provisioned as part of this phase.

There are **zero approved live adapters** in `reviewed-browser-adapters.js`. Therefore even if a worker credential existed, the backend rejects all provider claims until a named provider is source-reviewed and explicitly enabled.

No customer PII, real customer tasks, provider forms or emails were used for development tests.

## Components

* `supabase/functions/browser-removal-worker/index.ts`: service-only claim and completion endpoint, server-side rechecks for membership, signed authorization, confirmed exact customer listing, consent, provider policies and current form review.
* `subscription_browser_jobs`: private queue adds a one-attempt lease, expires in 15 minutes, stores only a SHA-256 hash of the one-time lease key, and never lets ordinary customers write jobs.
* `automation/browser-worker-client.mjs`: a HTTPS-only endpoint client pinned to this PrivacyDucks Supabase project. Credential is kept in runtime environment and is never forwarded to the third-party browser.
* `automation/browser-worker-runner.mjs`: Playwright Chromium session with all non-GET/HEAD methods and off-host requests aborted; download, service worker and permission defaults disabled. It runs the existing `verified-form-preparer.mjs` field-matching helper, **never clicks Submit**, and completes the queue job only with `prepared_not_submitted` or `needs_operator`.
* `.github/workflows/browser-worker-pilot.yml`: an isolated CI Chromium test using a synthetic `.invalid` hostname, fixture form and fictional record. It requires no Supabase key and generates no requests to real data brokers.
* `test/browser-worker-pilot.test.js`: URL/key/lease/fixture safety regressions.

## Integration boundaries

* Queue approval only means operator-reviewed **preparation**, not a submitted or successful opt-out.
* Any authorized real provider will need a source-controlled adapter with exact reviewed host, URL path and form labels, documented first-party agent permissions, an operationally tested review, and explicit site/registry approval.
* The worker must not create or change customer subscriptions, send email, solve CAPTCHAs, enter government identifiers, issue network POSTs, or report removal success.
* The worker lease has an explicit single-attempt cap; a failed or expired preparation must go back to an operator for evaluation.
* No personally identifiable form values, screenshots, browser traces, cookies, URL query strings, or worker keys are printed into CI logs.
* A provider's opt-out receipt must be independently recorded before any submission state becomes customer visible. Verification requires a later independent absence check.

## How to run without a computer (CI fixture)

Open draft PR #4 and inspect the `Supervised browser worker pilot` check. It runs on GitHub-hosted Ubuntu 24.04 because Playwright 1.57.0 does not support Ubuntu 26.04. The check installs pinned Playwright and Chromium and executes:

```bash
cd automation
npm install --no-package-lock --ignore-scripts
npx playwright install --with-deps chromium
node browser-worker-runner.mjs --fixture
```

Expected sanitized output: `{"status":"prepared_not_submitted","reason":"form_prepared","fieldsFilled":1,"submitted":false,"removed":false}`.

The fixture intercepts the synthetic HTTPS form with Playwright `route.fulfill` and aborts every other request. It asserts that no form submit event occurred. No webhook, Stripe, Supabase production case or remote provider is accessed.

## Before first real provider pilot

1. Verify an actual provider's current right-to-opt-out workflow and written acceptance of authorized agents, plus review limitations in its terms. The research directory is not proof of permission.
2. Add approved provider adapter in source code with specific hostname, exact form path and exact accessible labels. Review its security requirements and deploy only after testing.
3. Provision a separate scoped worker credential securely into the Supabase Edge Function and isolated worker host. **Never** paste it into GitHub source or a chat, and never place a Supabase service-role key in Playwright.
4. Set operational enable flags only following approval; schedule a deliberately supervised one-job test rather than unattended bulk requests.
5. Build a persistent restricted browser host and operator review process; GitHub Actions here only tests a local fixture, it is not the production worker runtime.
6. Review provider response; preserve real acknowledgment and later recheck the record before telling customers removal succeeded.

The previously discussed customer support ticket system remains a deferred future feature, outside this phase.
