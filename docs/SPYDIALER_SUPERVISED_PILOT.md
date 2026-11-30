# PrivacyDucks | Phase 2C: Spy Dialer supervised pilot

**Reviewed on November 29, 2026.** This is a draft research/playbook and a test-only agent form adapter. It does **not** enable the production worker, provider submission, live website access, billing or customer fulfillment.

## First-party evidence

- Opt-out instructions, including the first-step form, agent fields, CAPTCHA and emailed link: https://www.spydialer.com/optout
- Authorized agent policy, potential signed delegation and subject identity verification: https://www.spydialer.com/notice-at-collection
- Terms and limits: https://www.spydialer.com/terms.aspx

The provider expressly describes agent-initiated privacy requests, but this alone is **not permission for unattended bot access or submissions**. No first-party source reviewed here explicitly authorizes a Playwright bot to operate this form. A public form is not a server-to-server integration.

## Reviewed workflow

1. Confirm the customer is the exact listed person, holds an active paid plan and has signed a current authorization. A customer's request to opt out of data sale/sharing is not necessarily identical to deleting all copies of a record.
2. A human operator selects the **authorized agent** option on the official first-step page. Keep the agent's first name, last name and email separate from the subject's first, optional middle and last name, and email. The official form's currently published field titles are agent first/last/email, then first/middle/last/email.
3. The human reviews the consent wording and completes the provider's anti-bot step; the bot must not check that box, solve the challenge or click **Continue**.
4. The provider emails a link to the agent; per the provider this link expires after **24 hours**. The full record-matching request occurs in the *emailed-link form*, a distinct later stage which is **not implemented** by the pilot. A successful first-stage fill does not mean a request was submitted.
5. A genuine provider confirmation page or provider email is required to record a submission. Both the agent and data subject may receive correspondence. Further subject verification or written agent authorization may be required.
6. After a provider actually approves a request, its instructions say to allow at least three days for removal from its site; verify the correct record independently, and never mark it removed merely because the form was filled or an email sent.

## Current data gate

The existing provider row has \`slug=spydialer\`, \`integration_status=review_pending\`, \`terms_reviewed=false\`, \`accepted_channel=form\` and \`automated_delivery_approved=false\`. Its first-party audit documents \`authorized_agent_status=explicitly_supported\`, but this does not lift the separate automation or operational release gates.

The deployed \`browser-removal-worker\` endpoint stays disabled without both an independent service credential and \`BROWSER_WORKER_ENABLED=true\`. \`PRODUCTION_ADAPTERS\` remains **empty**. The provider's site is never fetched by the fixture, and **no production customer cases are enqueued or changed**.

## Implemented test-only adapter

- \`automation/spydialer-review-adapter.mjs\`: static first-party process description, seven role-specific draft fields and exact-label checks; refuses any page except the fake \`https://fixture.privacyducks.invalid/spydialer-agent-form\` origin, refuses non-fictional email domains and requires an operator to preselect the fake agent role.
- \`automation/spydialer-fixture.mjs\`: creates a local Playwright Chromium test page with separate agent and subject inputs, a consent checkbox and an inert anti-bot placeholder. Only the fake HTTPS route is fulfilled in memory. All other network requests are aborted.
- \`pages/provider-procedures.js\`: admin-side Spy Dialer manual operator guidance.
- \`test/spydialer-review.test.js\`: checks actor separation and fail-closed behavior for wrong roles, missing approvals, non-test addresses, duplicate labels and changed page paths.
- \`.github/workflows/browser-worker-pilot.yml\`: runs the synthetic Chromium scenario on a supported Ubuntu GitHub runner with no connected Supabase credentials or real provider traffic.

### Expected test output

\`\`\`json
{"status":"prepared_not_submitted","fieldsFilled":7,"agentAndSubjectSeparated":true,"captchaSolved":false,"consentChecked":false,"emailLinkOpened":false,"continueClicked":false,"submitted":false,"removed":false,"liveProviderTraffic":false}
\`\`\`

These are synthetic names and addresses; the test must never log real customer information, send a provider message or create a fake receipt.

## Open release requirements

- Obtain an explicit provider authorization for automated form preparation, or keep all live interactions fully human-operated.
- Verify actual live form selectors *without circumventing protections* and review any frontend terms, content security and contact restrictions.
- Provide a legitimately controlled operator mailbox and a case-based consent process to collect the real data subject's verified email; don't substitute one identity for the other.
- Implement secure, minimal, time-limited transfer of those values into an isolated supervised browser process. Do not load customer PII into CI fixtures or GitHub logs.
- Build a human-intervention workflow for agent selection, CAPTCHA, emailed link, full record-matching form and final submission.
- Capture authentic acknowledgment in the existing case system, then schedule independent rechecks. Human verification can take more than 24 hours to complete; no automatic success guarantee.
- Only after the above, deliberately authorize the provider in the registry and approve deployment; do not infer approval from this document or tests.

The future ticket center remains a separate backlog issue and is not part of this pilot.
