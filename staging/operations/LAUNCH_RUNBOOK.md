# Operations and launch runbook
No production deployment or live billing in this branch.
## Daily operator sequence
1. Read centralized staging snapshot. Review paid but unsigned customers, cases awaiting review, customer-action tasks, support tickets, and reminder review queue. Never treat absence of a task as removal.
2. Verify payment and valid signed authorization; confirm specific provider approval and exact match before any real work. Do not use fictional PDFs or .invalid fixtures outside tests.
3. Assign approved providers only; preserve separate evidence of submission and independent verified removal. Human verification must be performed by authorized person on official provider site.
4. Review reappearance flags; an observation is not a submitted request or verified removal. Inconclusive search is not proof. No automated retries, scans or external email in staging.
5. Review support tickets and billing discrepancies, prioritize revoked authorizations and failed/uncertain deliveries. Export a current case report if requested; historical monthly reports require dated event history.
6. Review recurring costs from actual vendor invoices; projected monthly plan value is not cash revenue or profit. Never estimate unknown operating costs as zero.
## Launch gates (all required)
- Named production administrator with MFA, resolved permission findings and approved security/retention procedures.
- First-party provider terms/agent authorization individually reviewed, supervised successful submissions and verification on initial approved cohort; no unsupported coverage claims.
- Test signed-in Basic authorization, case, dashboard, PDF, ticket replies and admin view using existing fixture.
- Test Plus checkout, declined payment, duplicate checkout, cancellation, both refund windows, failed renewals and recovery, portal, webhook replay and failure reconciliation in sandbox.
- Test real scheduled reminder delivery only in approved isolated environment; no send to fictional addresses. Configure provider inbox and email separately.
- Legal/business approval of published disclosures, cancellation, refund, retention, authorization and pricing; tax/entity review.
- Responsive desktop/mobile UI and accessibility, links, checkout, privacy and authentication audit; backup/restore and incident response drill.
- Explicit owner approval before any production promotion or billing activation. Start one supervised customer, verify actual work and stop if any safety gate fails.
