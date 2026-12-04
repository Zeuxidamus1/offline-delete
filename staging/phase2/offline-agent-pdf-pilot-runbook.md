# Step 72: Offline authorized-agent PDF pilot

Scope: six reviewed provider form patterns, not live integrations. The official form research is in provider-verification-batch-01.json. The worker reads that registry and refuses domains outside its six-entry allowlist. All real URLs are reference metadata. No network, live browser session, Gmail access, database writes, actual customer data, or production billing.

## Reproduce
Run `node --test test/offline-agent-pdf-pilot.test.js` from repository root (Node 24). The tests exercise the existing staging-only PDF renderer, six form manifests, PDF integrity, explicit fictional operator review, submission simulation, correlated synthetic receipt, duplicate prevention, membership suspension/recovery and revocation.

## State transitions
review_needed -> approved_for_simulation -> awaiting_simulated_confirmation -> simulated_receipt_recorded.
A receipt is not a verified removal. The worker does not mark removal complete or schedule a real scan. Its in-memory history is not durable customer case history. The fixture operator string is a simulated approval, not real operator authentication.

## Before live development
- Confirm current provider-specific terms and automation permission, including any restrictions on reuse or affiliated domains.
- Review the required minimum customer fields and provider-specific authorization wording; obtain appropriate authority before any real test.
- Use authenticated named-operator controls, durable case/task journal, existing server-owned membership/authorization verification and an approved PDF generator. Never submit the current watermarked PDF to real providers.
- Wire an isolated browser runner to local mock forms, then separately test approved live forms with explicit consent. Never bypass CAPTCHA or identity verification.
- Integrate authenticated Gmail intake only after verifying sender and domain, correlation, replay and malicious-link handling. Receipt recording must not imply removal.
- Production billing and all real dispatch remain disabled. No change to existing scheduler.
