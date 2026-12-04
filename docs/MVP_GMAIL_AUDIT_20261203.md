# Gmail launch audit — 2026-12-03
Scope: repository review and fictional staging database tests only. No production deployment, mailbox login, Gmail API access, sending, real identities, or real provider submissions.

## Findings
| Severity | Finding | Required before launch |
|---|---|---|
| Blocker | General gmail-mailbox-worker and case-mail-inbound target legacy removal_cases, case_site_tasks, customer_authorizations and case_provider_messages, not monthly subscription cases. | Route monthly receipts to a private subscription-aware human review queue; keep old paths isolated and disabled if not required. |
| Blocker | OAuth and Pub/Sub expect support@privacyducks.com, while general worker filters removals@privacyducks.com. Alias/forwarding/delivery configuration has not been verified. | Confirm actual business mailbox and routing; use existing support mailbox if suitable and avoid buying another mailbox. Verify actual recipient, not merely an untrusted To header. |
| High | Legacy worker can attach an email by a subject/body marker alone after sender and receipt checks; marker may be echoed, ambiguous or unrelated. Legacy forwarder accepts supplied sender and site from shared-secret caller and lacks equivalent sender and submitted receipt validation on threaded path. | Never allow marker alone to bind a real monthly receipt; require reviewed sender, verified intended mailbox, exact owner/case/task context and human attestation. Retire unused shared-secret path before launch. |
| High | Legacy worker fetches full message bodies and persists subject/body; may include personal info, quoted text, verification links or credentials. Text classifier can misread negation, quoted content or ambiguous language. | Use header-only candidates and minimal evidence references; no auto status changes or unreviewed body retention. |
| High | Gmail verification-review endpoint uses case_administrators; code does not require MFA assurance or enforce named operator gate. Review update can advance expired rows without checking received_at again. | Enforce MFA on all sensitive admin routes, terminal expiry/blocked transitions, current entitlement/consent and transactional owner checks. |
| High | Verification inbox is Spy Dialer-specific and candidate sender domain not empirically validated. | No widening of sender allowlist without provider evidence. Do not treat DMARC as subject/case proof. |
| High | History expiry / fixed page and message limits can stall legacy cursor, with no bounded recovery or explicit operator recovery flow. | Alert and reconcile missed mail without skipping pending messages; test duplicate notifications, lease expiry, pagination and 404 recovery. |
| Blocker | Staging database has no Gmail connection, push queue, legacy correspondence, or monthly verification mail tables. | Separate real Gmail transport acceptance is outstanding; do not claim mock/fixture success equals real integration. |

## Existing strengths
Readonly OAuth scope; encrypted refresh token; Pub/Sub JWT issuer/audience/service-account checks; Gmail message ID dedupe; separate provider verification inbox does not open links, parse body or mark removals. Staging receipt intake is service-managed, RLS-enabled and denies direct anonymous/authenticated read and write. The synthetic receipt queue is review-only.

## Implemented staging-only fix
staging/lifecycle/email-matcher-eligibility.sql strengthens existing synthetic matcher with active case, active unexpired membership, linked payment identifiers, matching signed nonrevoked authorization, consent, exact fixture site, and shared locks on eligibility rows. Still accepts fictional senders only. No outbound calls or task changes. Existing duplicate rows remain historical; duplicate acknowledgement must not be treated as renewed authorization. Production files unchanged.
Rollback acceptance: two accounts correctly routed; duplicate replay idempotent; conflicting replay rejected; unknown sender, ambiguous subject, unknown case, overdue membership, revoked authorization, absent consent and canceled case quarantined; no task status/evidence mutation. All temporary test rows and status changes rolled back.

## Next acceptance steps
1. Decide and verify mailbox routing with business account; no personal Gmail connector.
2. Design monthly receipt intake using existing review patterns and exact case ownership, with human confirmation; do not deploy production until explicitly approved.
3. Verify transport in isolated staging via dedicated test configuration or mock; do not attach live mailbox to fictional data. A genuine approved pilot later verifies real sender, receipt, operator match and independent listing check.
4. Resolve history recovery, monitoring and named MFA review gate.
5. Keep public coverage and real provider dispatch disabled until acceptance. Receipt is never proof of removal.
