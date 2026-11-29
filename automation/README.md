# Supervised browser prototype

This is a **local prototype**, not a running robot or customer processing service. Install with `npm install` in the `automation` directory and then `npx playwright install chromium`. Start an approved provider URL using `node supervised-browser.mjs https://www.whitepages.com/suppression-requests`.

It opens a visible browser on an allowlisted HTTPS provider page and **does not submit forms or fill personal data**. The operator must inspect current provider terms and authorization requirements and complete all CAPTCHA, email or phone verification personally. Use test data on provider-approved test environments when building adapters. Never store real customer data in command lines, screenshots, repositories, or logs.

## Next development milestones

1. Test each provider manually and record its official form URL, accepted agent permissions, input labels, and any blocking verification.
2. Build a per-provider adapter only after its route is approved; add fixture-driven unit tests. An adapter may fill ordinary fields with user-authorized data but must stop before the final submission.
3. Add an authenticated admin launch API with per-case authorization and audit trails; do not expose browser endpoints publicly.
4. Send final submissions only through a provider-approved route with a real acknowledgment, and require human approval for CAPTCHA, MFA, phone, email verification, policy changes, or ambiguous matching.
5. Check removal separately after the provider processes the request. Never claim removal because an HTML button was clicked.

This utility intentionally lacks customer data access, API credentials, external AI calls, headless scraping and autonomous submission.

## First supervised Whitepages session

After installing Playwright dependencies, run `npm run whitepages` inside `automation`. The operator is prompted to paste a real listing URL (not supplied as a shell argument) and type `PREPARE` after verifying customer identity and permission. This opens the current official suppression page and fills a uniquely identified public profile URL input if possible, then stops. No final request is submitted, and any phone verification or other human step must be completed manually.

This workflow has **not** been validated against the current live Whitepages form in an end-to-end browser session, so it may return `needs_operator`. That is intentional fail-closed behavior, not a completed removal.
