# Plan switching — staging implementation checkpoint

The two authenticated Stripe invoice previews passed manually: Plus to Basic, -700 cents adjustment and 0 due; Basic to Plus, +680 cents and 680 due at the time of testing. Prior resubscription remains verified.

## Prepared, not deployed
- confirmed-change.mjs constructs an in-place subscription item update with the exact quoted proration timestamp, explicit confirmation, request-bound Stripe idempotency, and error_if_incomplete. It verifies the resulting subscription and paid invoice before reconciliation.
- journal-draft.sql and reconcile-draft.sql define a service-only request journal, one unresolved change per membership, signed plan addendum, and atomic database reconciliation. Original signed authorizations, membership IDs and case IDs remain unchanged.
- Mocked JS regression tests are in test/staging-confirmed-plan-change.test.js.

## Required integration gates before enabling the confirm action
1. Store server-created quotes in the journal and re-preview using the stored timestamp immediately before applying; reject stale amount, changed invoice, or competing state. Serialize cancellation and plan changes. Make ambiguous Stripe responses review_required; never blindly retry an unknown mutation.
2. Route Stripe webhook price changes through the journal and verified reconciliation, rather than allowing a standalone membership upsert. Handle out-of-order payment and cancellation events. Never change membership entitlement on payment failure.
3. Update the existing authorization guards to use the effective signed addendum (staging_ingest_fixture_email, staging_monitor_due_queue, staging_monthly_email_eligible, staging_monthly_mail_review, staging_record_observation, staging_review_custom, staging_submit_custom). Preserve the original signed authorization. Remove fixture-plan assumptions only while retaining the exact fictional user allowlist and owner scope. Update PDF and account export to include signed addenda.
4. Update staging phase2 dashboard and portals to use the current verified membership plan, not a fixed plan tied to test email. Basic must not create Plus custom work, but both plans must retain old custom history.
5. Rework cancellation, refund preview and refund eligibility for mixed invoice amounts, prorated charges and credits; do not automatically issue a refund for a credited amount or count the same payment twice. Handle outstanding custom jobs on downgrade; keep existing history.
6. Run rolled-back database tests and authenticated Stripe test-mode browser acceptance, including declined payment, repeat confirmation, recovery after network failure, downgrade credit, and refund after plan change.

No journal migration or mutation handler is deployed. Existing staging preview stays read-only, and no production changes or Stripe subscription modifications were performed.

## Follow-up checkpoint
- Applied staging-only authorization foundation migration (journal, atomic claim/reconciliation and eight effective-plan fulfillment guards). Before applying, a transaction test exercised both directions, unchanged original signatures/cases, wrong quote, duplicate claims, idempotent completion, downgrade custom-work restriction, and client role grants; rolled back. After migration, verified empty journal, RLS enabled, denied client privileges, and two authorized active cases.
- Updated customer API and both portals to use the current membership plan; added signed addenda PDF support. Committed mixed-invoice refund review classification and cancellation integration for both fictional plans; proration credits never cause automatic refunds. These Edge Function changes remain undeployed until regression results pass.
- Actual confirmed change endpoint and webhook reconciliation are not connected. Keep Stripe plan mutation disabled until concurrency, quote persistence, reconciliation, failure and cancellation/refund acceptance tests pass. No billing records were modified by this work.
