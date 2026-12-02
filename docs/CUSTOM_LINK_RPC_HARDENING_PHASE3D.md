# Phase 3D: Service-only custom-link submission

**State: code preparation only. Not deployed. No customer records changed.**

The Supabase advisor flags public.submit_custom_removal_link as a SECURITY DEFINER
function callable by authenticated users. The legacy function checks ownership,
paid case and authorization and must not be revoked without a compatible
replacement because the managed customer dashboard still calls it.

## Prepared components

* A new SECURITY INVOKER SQL RPC whose EXECUTE is granted to service_role only.
  The SQL retains owner/payment/authorization checks, the 10-link cap, duplicate
  protection, an audit event, and adds a per-case transaction lock.
* A Supabase Edge Function that checks the Supabase Auth JWT and passes the
  authenticated user ID to the service-only RPC.
* A tested pure validator to reject unsafe links and invalid input.
* No provider submission, scanning, emails, SMS, subscription billing, or
  bypass of human verification.

## Coordinated deployment required, in this order

1. Test in an isolated Supabase project with authorized fictional fixtures:
   unpaid case, paid owner, another user, revoked consent, duplicate, 10-link
   cap and concurrent requests. Do not use real customer data for test records.
2. Apply migration 20261130053000_custom_removal_link_service_only.sql.
   Prove service_role can call the new RPC, but anon/authenticated cannot.
3. Deploy Edge Function custom-removal-link. Test with a signed-in fictional
   user and with no/invalid JWT. Verify Edge logs do not contain user links.
4. Update pages/auth.js from supabase.rpc('submit_custom_removal_link', ...)
   to supabase.functions.invoke('custom-removal-link', ...) and deploy UI
   only after backend success. Keep old RPC during client transition.
5. After confirming no old browser sessions still use the legacy route, revoke
   authenticated EXECUTE on legacy public.submit_custom_removal_link and rerun
   the security advisor. Provide a rollback path throughout the transition.

Leaked-password protection is a separate Auth setting. Supabase currently
documents it as a Pro-plan feature; do not create a paid upgrade without
explicit owner approval.

The seven providers whose live official pages were inaccessible remain
unreviewed. No provider is enabled for automated submissions by this work.
