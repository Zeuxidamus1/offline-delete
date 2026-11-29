# PrivacyDucks hybrid removal routing: Phase 1 (review-only)

Date: 2026-11-29. This work is a *routing and safety foundation*, not a live opt-out robot. It does not create paid entitlements, submit requests, send mail, retrieve customer PII, alter customer records, or enable billing.

## Architecture

- Existing \`provider_research_catalog\` (420 items) and \`provider_optout_research\` (277 people-search research records) remain the research inventory, not a claim of deliverable coverage.
- Existing \`provider_submission_audit\` and \`removal_channel_registry\` are the independent approval and operational gate for the managed provider subset. Changing research documentation **must not** change delivery approval.
- Existing \`supabase/functions/removal-dispatch\` already contains the disabled outbound email worker. It requires the approval database RPC, an authenticated job token, a configured sender, and \`REMOVAL_DISPATCH_ENABLED=true\`. Keep that flag **false** during testing.
- Existing \`automation/supervised-browser.mjs\` and \`automation/whitepages-adapter.mjs\` demonstrate a locally visible, stop-before-submit Playwright workflow, not production infrastructure.
- New \`automation/hybrid-route-planner.mjs\` is **pure**: it classifies verified metadata to a candidate email queue, supervised browser preparation, operator review, or additional research. It never reads customer information or connects to any network.

- New `automation/verified-form-preparer.mjs` can fill a small allowlist of ordinary fields in a **visible approved provider form** after explicit operator, customer, and agent-permission gates. It uses exact accessible labels, preflights all fields, and cannot click or submit. It rejects DOB, ID and SSN fields. Current provider-specific live selectors are not approved, so no live form is ready for use yet.

## The 49 Court Records network entries are NOT 49 general-purpose email routes

Official network policy: https://courtrecords.us/optout/ . As of November 29, 2026, it publishes \`privacy@courtrecords.us\` for requests by eligible covered persons and inquiries involving expunged/sealed records. Ordinary state data-subject rights requests are directed to a linked online rights form. The Louisiana and Florida state pages repeat these distinctions. It is **incorrect** to count each state brand as an independently accepted ordinary email removal request, or to assume that covered-person status applies to every customer.

The router recognizes the 49 state domain *research candidates* (correct spelling \`massachusettscourtrecords.us\`, while the user-provided source contained \`massachusetsscourtrecords.us\`). Recognition never proves a site is live or authorizes submissions. Every special-category email route returns \`needs_operator\`, even when the supplied metadata says eligibility was checked. Per-site verification and provider acceptance of commercial authorized agents remain outstanding.

## Release conditions

1. Customer explicitly grants signed agent authority and confirms the *exact* source record. The backend verifies payment or legitimate entitlement, not just a plan-selection preference.
2. Provider policy and current accepted route are recorded, with first-party evidence, date, recipient/URL, the request category, and agency permission. Separate **email submission** from **email confirmation** and **right-to-delete** from **do-not-sell**.
3. Email becomes a candidate only if the existing provider-audit and channel-registry approval records agree: recipient, explicit agent authority, reviewed direct evidence, integration verified, terms reviewed, and automated delivery approved. The existing database claim must revalidate every requirement before live sending.
4. Browser adapters must use approved HTTPS hosts, reviewed selectors, confirmed record links, visible sessions, and a human stop for CAPTCHA, email/phone verification, ambiguous identity, legal representations and the final submit. No CAPTCHA bypass or anti-bot evasion. No auto form submissions without separate provider approval and end-to-end tests.
5. Never mark "removed" solely because a draft was created, a button was clicked, or an email service accepted a message. Preserve actual provider receipt, then independently recheck. Shared network controllers are not independent removal successes.
6. Keep production checkout and outbound submission flags off. No real customer PII in fixtures, filenames, logs, URLs passed to shell commands, or screenshots.

## Tests

Run \`node --test test/hybrid-route-planner.test.js\` or \`npm test\` from the project root. These are isolated unit tests with fictional metadata. They do not call providers, send any mail, charge money, or require browser installation.

## Next integration step

Build a service-role-only, idempotent browser-preparation queue referencing existing authorized case/task IDs, and an admin-only worker launch control. Deploy an isolated browser worker after a provider's authorized-agent use and live form are manually verified. Do not let the customer browser trigger arbitrary navigation, supply its own approvals, or invoke the mail dispatch directly.
