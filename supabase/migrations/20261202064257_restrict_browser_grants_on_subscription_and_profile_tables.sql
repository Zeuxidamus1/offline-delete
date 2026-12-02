-- Applied to production on 2026-12-02; no data changes.
-- Preserve customer-facing SELECT policies and intended profile/plan writes.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE
 public.billing_notification_outbox, public.subscription_authorizations,
 public.subscription_cases, public.subscription_refund_requests
 FROM PUBLIC, anon, authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE
 public.customer_profiles, public.customer_plan_selections
 FROM PUBLIC, anon, authenticated;
