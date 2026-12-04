# Staging security audit — 2026-12-03
Scope: repository review, deployed staging functions and database metadata. No live penetration test, production changes, external requests, customer record edits or payments. Main head at audit: 8fc6a023124efb3e3ed7e3c8b4a43367ccea5f37.
## Verified
- All 35 public staging tables have RLS enabled; no anonymous or authenticated table-level SELECT/INSERT/UPDATE/DELETE grants observed (anon SELECT and authenticated all four checked; anonymous other writes checked separately). No public-schema function executable by anonymous/authenticated roles.
- Named operator endpoint verifies Auth user, confirmed email, AAL2 and server-managed named operator allowlist before any dashboard operation. Staging customer endpoints restrict exact fixture identities and server-scoped ownership. Application authorization, not CORS alone, is the security boundary.
- Pages workflow publishes pages-dist from main, not the staging fixture branch by default. Manual dispatch also exists, so deployment environment/branch rules and artifact content need explicit verification.
- Prior Stripe test payment and refund-policy unit coverage do not establish real refund, failed-payment recovery or production billing readiness.
## Changes
Five former shared-token-only admin endpoints now use staging/mvp/retired-admin/index.ts: staging-admin-support, staging-phase2-admin-queue, staging-control-center, staging-billing-check, staging-billing-preview. Three mixed endpoints use staging/mvp/customer-only/<slug>/index.ts and retain the existing authenticated customer actions; old administrator branches removed. Historical code remains in earlier fixture directories for regression/history, not the current deploy map. Do not redeploy obsolete sources. The new named MFA endpoint remains unchanged. No shared token recreated. No production deployment.
## Remaining high-priority gates
- Verify latest regression/browser run and perform authenticated acceptance after retirement, including password-only admin denial, Basic/Plus cross-owner checks, customer export and support, and rejected old endpoint calls.
- Verify actual Stripe sandbox cancellation/refund and failed-payment recovery; production enablement stays disabled.
- Production repository contains legacy case, scan, Gmail and operator routes; review actual production deployments, disable obsolete routes, enforce named MFA, eliminate unsafe automatic dispatch, and validate current subscription/consent checks before approved rollout.
- Auth leaked-password protection disabled (existing warning); review free-plan settings, session revocation/stale JWTs, rate limits and recovery. RLS coverage alone is not proof of full security.
- Full repository/history secret scanning, dependency advisory audit, deployed TLS/CSP/security headers, storage and backups, production runtime configuration, actual browser and API negative tests remain outstanding. Public Supabase publishable keys are not privileged secrets. No claim that credentials are absent across history.
- Gmail transport, real provider permissions/removals, monitoring scheduler, deletion execution and truthful coverage remain launch blockers.
