# Customer data retention and deletion — launch audit (2026-12-03)
Scope: staging schema and repository only. No account deletion, revocation, billing changes, live customer access, storage deletion or vendor requests. Not a legal compliance opinion.
## Findings
- 35 staging public tables have RLS; app-owned records span current subscription and legacy case tables, billing history, tasks, authorizations, tickets and indirect evidence/audit records.
- Existing deletion preview omitted custom requests, provider evidence, monitoring, support replies, billing events and legacy records. Expanded owner-scoped inventory counts these without returning secrets or raw content.
- Cascading deletion of auth.users could delete profile, memberships, consent, refund records and other evidence needed for disputes/accounting. Some foreign keys prevent deletion; others leave detached mail records. Do not use blanket account deletion.
- Billing event records link by Stripe subscription ID; unlinking first can orphan the ownership mapping. Unreviewed mail hints are not confirmed identity; unlinked email, reminder keys, legacy audit references, external stores require manual resolution. Counts are not a complete erasure inventory.
- Current export covers a subset of fictional records, not a complete statutory access export. Production storage, Gmail, external search vendor, Stripe, logs, backups and retention settings were not inspected. Real privacy-rights deadlines, residency scope, tax/legal retention and deletion exceptions require legal/accounting approval.
## Proposed internal retention schedule (not approved policy; no automatic purges)
| Data class | Proposed target | Exception/handling |
|---|---|---|
| Profile/search identifiers, matched listing evidence | Only while needed for authorized work; review deletion within 30 days after case closure | Earlier valid deletion/revocation, legal hold, required evidence; minimize immediately |
| Verification secrets and identity documents | Do not collect OTPs/passwords; avoid document storage; if approved documents are necessary, remove working copies promptly after verification | Provider secure channel only; retain minimal verification result |
| Support conversation | Review deletion 180 days after closure | Open disputes, legal obligations; redact unnecessary personal data |
| Billing/refund and minimal signed authorization/audit evidence | Separate restricted retention class; duration to be approved by accountant/legal review | Keep only necessary records; no blanket cascade |
| Email, exports, vendor copies, backups | Inventory and define actual expiry and access restrictions before launch | Backup deletion may lag active system; restore must not reintroduce erased data |
## Operating procedure
1. Receive authenticated request through existing support ticket. Verify identity and authority through proportionate means, without requesting passwords, OTPs or sensitive documents in ordinary email.
2. Clarify deletion vs subscription cancellation vs revoking future agent authority; do not conflate. Record request time, scope, applicable deadlines and legal holds. Pause new search/submission work on withdrawal, review pending provider actions; do not promise third-party erasure.
3. Reconcile cancellation/refund and recurring billing independently. Stop pending dispatch and monitoring; revoke consent and active sessions for full deletion; ensure stale JWTs cannot access data.
4. Use the owner-scoped inventory and foreign key map; reconcile indirect and external stores (including Gmail attachments and exports, Stripe, search vendor, backups and logs). Preserve approved minimal legal/financial evidence separately, with limited access and expiry.
5. Obtain named MFA administrator approval of exact scope and retention exceptions. Deletion executor remains disabled. Future implementation must test disposable synthetic account erasure, failed/partial operations and cross-account isolation before activation.
6. Verify active-store removal, external deletion outcomes and backup handling; record a minimal receipt and explain retained categories and reasons. Do not claim permanent deletion unless verified.
## Acceptance
Expanded preview is read-only and service-role only; exact fictional customer identity enforced by existing staging-consolidated authenticated endpoint. No additional deletion route added. Temporary synthetic custom request used in rollback test; no persisted test rows or account changes. Real deletion and retention schedules remain disabled until policy approval and separate execution testing.
