# PrivacyDucks Phase 3A: provider rulebook and customer verification center

Date: 2026-11-29. Scope: no subscription charges, no real opt-out submissions, no new mailbox, no SMS delivery, no simulated production data.

## What was added

- **Provider rules:** Private `public.provider_verification_rules`, with the ten existing supported-site slugs Spy Dialer, Whitepages, TruePeopleSearch, FastPeopleSearch, FamilyTreeNow, Nuwber, USPhoneBook, That's Them, IDCrawl, and LocateFamily. All are initialized as **needs review**. The URL in the catalog is the existing official-form destination from `supported_sites`; the migration does not claim its verification instructions have been checked. An administrator reviews an official page in their browser and confirms the documented methods, permitted agents, retry policy, session-handoff policy and any documented link lifetime. Saved rules remain **instructions only**, and do not authorize automated submissions.
- **Customer readiness:** Private `public.customer_verification_actions` and status-only `customer_verification_action_events`; no email/SMS codes, customer name, bodies, tokens, provider links or browser sessions are stored.
- **API:** The JWT-protected Supabase Edge Function `verification-center` offers customer-owned listing and two state-only actions: `customer_ready` and `customer_later`. All writes check ownership, a valid paid subscription, a signed unrevoked authorization, consent, and a confirmed listing. A customer's button never starts a provider challenge.
- **Admin workflow:** Rule review and explicit task assignment are restricted to `case_administrators`. Assignment requires an existing eligible browser job, confirmed case, confirmed listing, signed active paid membership, verified provider-specific rules and an explicit human case attestation. Admin can close or expire a readiness request, **not** represent removal.
- **Customer dashboard:** A Verification Center panel on `managed.html` shows *only* real, securely owned, administrator-assigned actions. It includes **I'm Ready** and **Remind Me Later** (the latter saves a postponed status but **does not schedule a reminder**). With zero assignments it accurately displays "No verification requests require your attention right now."
- **Admin dashboard:** Two panels for rule research and customer assignment. No fake demo cases appear on the production site.

## Critical semantics

- `ready_for_operator` = the customer says they are available to coordinate a human verification step. It is **not** a code request, CAPTCHA completion, submitted opt-out, verified identity or removed listing.
- `postponed` = customer is not ready; no automated reminder or notification exists yet.
- `provider_deadline_at` remains **NULL** until a genuine provider challenge is issued and its actual deadline is known. The rulebook's `deadline_minutes` is only a researched policy hint and must **never** be treated as a live countdown when no challenge has started.
- Never enter, request, log or store a private one-time SMS code or password. Where a provider requires direct individual verification, show official provider instructions via an authenticated customer workflow and let the customer act on the provider website.
- Provider official URL references must be HTTPS on the provider's known domain, not a user-submitted redirect or lookalike domain.
- Provider automation remains disabled. A rule marked reviewed does **not** enable actual provider submissions, CAPTCHAs, browser handoff, SMS, or billing.
- Direct access to all three tables is denied to `anon` and `authenticated`; `service_role` is used only in the Edge Function after validating the user and case authorization.

## Administration from a phone

1. Sign into `https://privacyducks.com/admin.html`.
2. Open **Provider Verification Rules**, expand a provider, and inspect the official instructions using the link.
3. Record only independently verified facts. If the official policy is ambiguous, leave it **Research required**. Check the confirmation before saving a **Reviewed** rule.
4. When a genuinely paid authorized customer has a confirmed listing and actual browser job, use **Customer Verification Requests** to assign a customer-only verification action.
5. The customer signs into `https://privacyducks.com/managed.html` and records availability. The administrator follows up manually. No messages or provider requests are sent by this release.

## Next gates

1. Confirm specific provider verification methods and their true expiration rules directly, independently and periodically.
2. Implement opt-in email/SMS notification delivery with anti-abuse controls and documented costs; do not claim reminders exist until delivery is verified.
3. Where permitted, build a customer-initiated, short-lived challenge session that checks actual provider expiration and retry limits.
4. End-to-end testing on fictional fixtures first; human-assisted authorized pilot only afterward.

To test locally: `npm test`, `node --check pages/auth.js`, `node build-pages.mjs` with preview-safe build environment variables.

## Phase 3B (2026-11-29): deadline and dashboard follow-up tracking

Research table: [Provider verification evidence](./PROVIDER_VERIFICATION_RESEARCH_2026_11_29.md).

Customer “Save for Later” now records a dashboard check-in target, normally 24 hours later, and earlier when a real recorded provider challenge has a sooner expiration. Admins can see when the check-in becomes due after refreshing the dashboard. **No email, SMS or push notification is sent or scheduled**, and no background cron worker is installed.

Only a human administrator, after actually seeing a provider-issued challenge and after the provider verification rule has been reviewed, may record its issue timestamp. The backend checks the currently eligible signed paid case, verifies the expected version, stores only issue and estimated deadline timestamps, and blocks a challenge that is expired or of unknown lifespan. The resulting status is approximate and not a provider confirmation. If the window has expired, customer readiness controls fail closed and the operator must evaluate a new permitted attempt.

No live provider access, payments, mail changes or customer records were altered during installation. These features were tested with fictional fixtures and an empty production queue.
