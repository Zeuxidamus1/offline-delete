# Privacy Ducks: Phase 1 monthly fulfillment integration

Implementation: November 29, 2026. This is an additive gated release, NOT an authorization to launch billing.

## Completed
- Subscription fulfillment Edge Function deployed with authenticated customer reads and administrator-only review actions.
- Dedicated subscription_site_tasks and subscription_custom_requests tables with RLS enabled and client grants revoked.
- Real paid subscription and signed authorization verified before activating tasks or accepting Plus URL reviews.
- Standard provider tasks are created only for supported_sites rows where integration_status=verified and terms_reviewed=true.
- Plus review requests are capped at five per Stripe billing period using unique database slots.
- Submission evidence and independent removal proof are required before recording submitted or verified_removed status.
- Monthly subscription case statuses, provider work and Plus reviews are shown in the authenticated customer portal.
- Administrator portal displays only real monthly cases and provides evidence-gated updates.
- Signed subscription authorization and webhook reconciliation synchronize monitoring eligibility; no monitoring job runs until the dedicated feature gate permits it.
- Public pricing selection links carry the customer's Basic or Plus choice into authenticated onboarding.
- Unsupported 50+ provider, multiple-address and priority support claims have been removed from the subscription comparison.
- Subscription checkout now refuses new paid sessions unless fulfillment, monitoring, custom review, cancellation, refund and case creation switches are enabled and at least one provider is approved.

## Production activation switches (leave OFF)
- SUBSCRIPTION_FULFILLMENT_ENABLED
- SUBSCRIPTION_CUSTOM_REVIEWS_ENABLED
- SUBSCRIPTION_MONITORING_ENABLED
- SUBSCRIPTION_CASE_CREATION_ENABLED
- Existing checkout, billing, auto-refund and live-approval switches

## Operational contract
Provider research records are not approved provider coverage. Never set a site's integration_status to verified or terms_reviewed to true without independent review of the official opt-out procedure, authorized-agent terms, and evidence. A website added to the database does not constitute a successful opt-out.
Review requests are not provider submissions. Only actual accepted submission evidence may be marked submitted; only independent verification evidence may be marked verified_removed.
Customer-facing monthly reports and automated prioritized support are not available and must not be advertised.

## Test contract
GitHub CI runs HTTP contract simulations for checkout, refund boundaries, authorized case activation, provider approval gates, Plus URL limits, and proof requirements; none contact Stripe or modify customer accounts.
After each release, inspect GitHub Actions and the Supabase Edge Function deployed versions.

## Remaining prelaunch acceptance gates
1. Verify and approve official removal routes for a manageable starter cohort of provider websites.
2. Confirm staffing, capacity, and response procedures to fulfill monthly removal requests.
3. Connect isolated Stripe Test Mode and Supabase staging; run real recurring charge, webhook, cancellation and refund tests.
4. Confirm monitoring and notification delivery, error recovery and customer privacy/account deletion behavior.
5. Review Terms, Privacy Policy, Removal Authorization, taxes and refund disclosures with qualified counsel.
6. Enable live billing only following documented operator approval.

No existing customer data was backfilled or edited as part of this schema rollout.