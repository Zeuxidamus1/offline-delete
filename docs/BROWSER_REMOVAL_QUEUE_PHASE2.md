# PrivacyDucks: Phase 2 browser removal queue

Research/deployment: November 29, 2026 (America/Chicago). GitHub draft PR #3 is based on draft Phase 1 PR #1; these branches are **not** deployed to the live website. The database tables and JWT-protected browser-removal-queue Edge Function have been deployed to the existing Supabase project. This changes no customer records and does not allow an unattended submission.

## What is live at the backend

- Empty, private \`subscription_browser_jobs\` and \`subscription_browser_job_events\` tables.
- The SQL migration \`20261130005712_browser_removal_queue_review_only\` is applied to Supabase; its versioned copy is retained in GitHub. No customer data was seeded.
- RLS enabled and \`anon\` / \`authenticated\` table privileges revoked. Only service-role code may select/insert/update queue records. Event rows log status transitions without storing names, addresses, listing URLs or screenshots.
- The \`browser-removal-queue\` Edge Function has \`verify_jwt=true\`; it also checks the authenticated user is a current \`case_administrators\` member before accessing the service-role database client. Its response never returns a customer's profile or listing URL.
- API actions \`list\`, \`enqueue\` and \`review\` work entirely in Supabase. No email, webhook or external browser navigation happens in the API. Queue state is not shown as a provider removal state.

## Exactly who may be queued

\`enqueue\` requires a server-verified active subscription case, a membership with \`status=active\`, a stored Stripe subscription reference and an unexpired paid period, an unrevoked signed authorization for the same user/member/plan, current customer permission to search, a confirmed listing belonging to that customer, a matching official provider hostname, and a subscription site task belonging to the same active case.

The database additionally has same-owner foreign keys for task and finding, a unique one-job-per-task constraint, state checks, an immutable audit trail of status changes, and no client write privileges.

\`approve_prepare\` separately requires an operationally verified supported site, documented reviewed terms, a current first-party policy source, explicit permission for authorized agents, and a provider-owned HTTPS web-form URL. Approval only authorizes an operator's future supervised *preparation*. It does not trigger execution.

The existing Phase 1 \`automation/verified-form-preparer.mjs\` uses exact public field labels, refuses unsupported personal identifiers, prepares reviewed fields but never clicks Submit, and stops for CAPTCHA and human verification.

## Operator interface (draft PR, not yet on live site)

Admin dashboard > **Browser Removal Queue**:
1. Loads real eligible paid case/confirmed listing pairs.
2. Lets an administrator queue a single provider task for review. Duplicate attempts are idempotent.
3. Shows real queue state, case number, provider and review actions.
4. Allows operator needs-attention/block/cancel; preparation approval is gate-checked again server-side.
5. Uses no fabricated matches, cases, success claims, provider receipts or progress.

Today the queue should be empty because no paid monthly subscription cases exist. This is correct, not a defect.

## What is not built or enabled

- No hosted headless browser worker, provider account access or Playwright runtime on Supabase Edge Functions. Browsers need an isolated authorized execution environment; Edge Functions only coordinate the queue.
- No worker lease/token, secure delivery of short-lived encrypted customer fields, nor operationally reviewed live provider selectors.
- No automatic form submission, CAPTCHA bypass, phone/email verification bypass, SMS, outgoing removal emails, or completed-removal claims.
- No monthly checkout activation or production payment changes.
- The existing customer-facing website will not show the new admin panel until the draft branches are tested and merged.

## Release criteria for browser preparation pilot

1. Choose one provider with explicit authorized-agent permission and obtain current first-party form instructions.
2. Test a permitted synthetic/test identity in an operator-visible isolated Playwright environment with all network requests scoped to the approved host.
3. Add server-side approved selectors. Do not accept user-provided form selectors, arbitrary URLs, or authorization flags as proof.
4. Add a narrowly scoped worker lease with concurrency limit, redacted logs, minimal field retrieval, revocation checks at claim time and short-lived credentials.
5. Retain an explicit human final submit for the pilot. Save only a real provider acknowledgment before switching the customer-facing case status to "submitted".
6. Independently verify the record is absent before showing "verified removed". Do not infer a removal from an unreturned search result.

## Verification

Run \`npm test\` from the repository root. The new pure helper and structural regression tests use fictional identifiers and no real customer information.

Run Supabase security validation: both queue tables have RLS enabled, \`anon\` cannot select, \`authenticated\` cannot insert, and the queue starts empty. The security advisor's \`rls_enabled_no_policy\` informational finding on these tables is intentional: they are service-role-only tables with no direct client access.
