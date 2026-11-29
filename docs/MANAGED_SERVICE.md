# Offline Delete 2.0 — Managed Removal Operations

> **Historical beta document.** For the current information-first customer flow, $24.99 Basic Cleanup order, payment-assigned case number, administrator notifications, and email case file, see [CASE_MANAGEMENT_OPERATIONS.md](CASE_MANAGEMENT_OPERATIONS.md). Legacy 22-site / $25 assumptions below are retained for historical and existing-case compatibility, not the new public offer.



## Current state (beta)

The application now supports a managed service campaign with **22 fixed people-search source targets**. Every customer starts with a separate, RLS-isolated case and 22 independent tasks. Existing scanner and self-service removals remain intact.

### Customer flow

1. Sign in and complete My Profile, including search authorization.
2. Open **My Cases**.
3. Type the first and last name as stored in My Profile and affirm the specific agent authorization.
4. Save the authorization and create a **draft** case. Database triggers generate exactly 22 site tasks.
5. The customer sees site-level statuses and can revoke authorization. Revoking cancels uncharged drafts and prevents further administrative updates to cases signed under that authorization.
6. Hosted Stripe payment is available only if all merchant credentials are configured and the explicit activation flag is enabled.
7. The customer can track their case status and task progress.

### Admin flow

- Administrator roles are assigned server-side in `case_administrators`; a customer cannot self-promote.
- The Admin page lists cases and the 22-site manual work queue.
- Authorized admins can mark tasks as researching, awaiting manual action, ready for submission, awaiting customer action, not found, or unable to verify.
- Admins can copy an individually drafted privacy request for a specific customer and broker.
- This **does not send emails**. A verified accepted submission channel and paid campaign are prerequisites for actual delivery.
- Updates are recorded in `case_events`.
- The admin API rejects task changes after authorization revocation.

### Payment readiness (not active by default)

- `case-checkout` requires a signed-in customer and a draft belonging to them.
- Price and currency are set on the server ($25.00 USD one-time) and cannot be supplied by the browser.
- Checkout uses a Stripe-hosted session; existing open sessions are reused to reduce duplicate charges.
- `case-payment-webhook` validates the Stripe signature against the exact raw payload and the event timestamp.
- Only a session with the expected session ID, case ID, owner, currency, amount, and paid payment status can change a case to paid.
- Payment events are recorded in `case_payment_events` to support idempotent reconciliation.
- No payment is marked paid merely because the customer returns to the success page.
- **Checkout is OFF** until all three Supabase Edge Function environment variables are configured:
  - `STRIPE_SECRET_KEY` (Stripe secret key; start in test mode)
  - `STRIPE_WEBHOOK_SECRET` (secret for the corresponding webhook endpoint)
  - `STRIPE_CHECKOUT_ENABLED=true` (last, only after validated end-to-end test)
- Register the webhook endpoint in Stripe:
  `https://plapeurvvjezzdeoyxmu.supabase.co/functions/v1/case-payment-webhook`
- Subscribe the endpoint to `checkout.session.completed` and `checkout.session.async_payment_succeeded`.
- Before allowing live charges, test successful payment, cancellation, failed payment, expired session, duplicate webhook, revoked authorization, and cross-customer access.
- Implement and test refunds, chargebacks, and customer-service dispute policy before public launch.

### Backend tables

- `case_administrators`: explicit administrator allowlist.
- `customer_authorizations`: signed authorizations and revocations.
- `removal_cases`: one case per campaign, payment and fulfillment status.
- `managed_service_sites`: fixed source coverage snapshot of the 22 sites.
- `case_site_tasks`: individual source-level work queue and status.
- `case_events`: audit history.
- `case_payment_events`: Stripe webhook receipt records.

### Admin provider procedure library (2026-11-28)

The internal Operations page now has a single selector for source-specific procedures. It displays the currently registered 22 managed targets without opening a stack of new cards. IDCrawl and LocateFamily have first-party, step-by-step runbooks. Other sites show the source registry state and conservative review checklist until their procedures are documented. A collapsed procedure is also attached to each admin case task.

- **IDCrawl**: official removal form https://www.idcrawl.com/remove-my-information asks for the exact IDCrawl page URL and the requester's email; an emailed link must be opened to complete the request. Provider policy https://www.idcrawl.com/privacy recognizes authorized agents where permitted and may demand proof.
- **LocateFamily**: official instructions https://www.locatefamily.com/removal.html tell users to use the listing's trash icon or a fallback form with specific entry number(s), record URL and valid email. Its FAQ https://locatefamily.com/faq.html describes rejection risks for disposable/invalid email. An agent's authorization for specific requests remains to be confirmed.
- Both entries were changed in `removal_channel_registry` from `unverified` to `form` only after published provider instructions were reviewed. `automated_delivery_approved=false` for both.
- The admin frontend disables recording a submission if the registry lacks a documented acceptable channel. The `case-admin` Edge Function independently rejects these receipts server-side for unreviewed/unverified channels or a form without a valid HTTPS URL. This does **not** submit a request, mark removal verified or enable a new website.
- This release must be tested in GitHub Actions and the updated `case-admin` function deployed; merging GitHub code alone does not update a Supabase Edge Function.

### Remaining work before any paying launch

- Connect a Stripe merchant account, configure secrets, run Stripe test-mode and signed webhook integration tests.
- Complete manual verification of the removal channel for each of the 22 sites. Some customer-service emails explicitly refuse privacy requests.
- Implement a dedicated outbound mailer from a domain-owned service mailbox, an idempotent correspondence outbox, inbox reply matching, and authorized submission adapters.
- Build a verification and escalation system with evidence, retry windows and manual QA. Never equate submission with verified removal.
- Define duration and legal terms for the $25 campaign; have counsel review the service authorization and privacy policy.
- Test multi-customer isolation and full signed-in browser workflows, including accessibility and mobile.
- Add secret rotation, payment reconciliation, support tools and abuse/rate limits.

**No broker requests are automatically sent by this new managed-service implementation. No checkout can accept payments until explicitly enabled.**

## Automated removal preparation and outbound delivery (November 28, 2026)

**Implemented and active for paid cases:**
- A database trigger prepares 22 personalized, individually keyed removal requests immediately when a Stripe webhook changes a case from unpaid to paid. It is idempotent.
- `case_removal_correspondence` stores the prepared request, delivery state and receipt. Customers have RLS-restricted access only to progress fields, not to full internal correspondence.
- `removal_channel_registry` is a controlled, server-side per-provider register. Fifteen sites now have documented provider-form routes, queued for manual opt-out and customer verification. Seven remain under channel research. This does not establish 15 successfully completed test submissions. The routes are sourced from provider responses, public first-party pages, and recent third-party published instructions; anti-bot controls prevented fully testing every live form.
- The administrator dashboard displays stored per-customer request drafts, verified official form links, and a **Record Manual Submission** action. This requires a paid case, active authorization and actual submission reference. It does not itself send a request.
- `case_followup_reminders` schedules a review 14 days after an actual recorded submission. The admin can mark due follow-ups reviewed. No follow-up is falsely described as having been sent.
- Outbound worker `removal-dispatch` executes from private server-side Cron every six hours. It verifies the preexisting private job token and checks approval and configuration before sending anything.
- `claim_approved_removal_emails` atomically locks and creates unique dispatch claims only for a paid campaign, unrevoked customer authorization, search consent and a reviewed email contact with `automated_delivery_approved=true`. Duplicates are blocked by a unique database constraint and an email-provider idempotency key.
- Delivery attempts and provider message IDs are stored in `case_email_dispatches`. Uncertain network failures go to manual review rather than triggering automatic duplicate transmissions.

**Outbound email is currently disabled.** A dedicated sender from a verified domain is not configured and no provider email channel has been approved. To enable it in the future, set valid server-side Edge Function secrets `RESEND_API_KEY`, `REMOVAL_SENDER_EMAIL` (a verified sending domain) and, only after tests and broker channel validation, `REMOVAL_DISPATCH_ENABLED=true`. The worker uses the Resend transactional email API; no personal Gmail account is used.

Only a verified accepted privacy request channel may be approved in the registry. Do not substitute general support mailboxes for websites that require designated opt-out forms. No automation bypasses CAPTCHA, payment gates, consent verification or access controls.

**QA performed:** verified 22 correspondence rows generated from the existing paid case, thirteen documented form tasks, nine held for research, and owner-versus-other-user RLS (22 vs 0 rows). The outbound worker returned HTTP 200 with `enabled:false`, `attempted:0`, `sent:0` when invoked with its private server token. Checked the claim RPC with no approved email destinations; it returned zero eligible messages. Live browser end-to-end and Resend deliverability remain untested.

**Provider form research update:** Additional documented forms include USPhoneBook, SearchPeopleFree, AdvancedBackgroundChecks, CyberBackgroundChecks, That's Them, FastBackgroundCheck, PeopleSearchNow, SmartBackgroundChecks, Nuwber and Whitepages. These are manually operated; no CAPTCHA or email verification is automated. Published guides were cross-checked against provider materials where accessible; live site automation was blocked on several sources, so links require hands-on validation before a customer claims submission.

## People-search feature expansion (Incogni feature comparison, November 2026)

Implemented:
- **Custom removals:** A paid, authorized customer may add up to **10 additional HTTPS listing URLs per case**, including websites outside the registered provider list. Inputs are validated server-side and accepted via a security-definer RPC with explicit account ownership, payment, and signed-authorization checks. URLs are not automatically fetched or submitted.
- **Administrator review queue:** Each custom link has an independent state: review needed, under review, customer verification needed, submission recorded, not found, unable to process, or verified removed. Submitted status requires an actual submission reference. Verified removal requires prior submission and explicit verification evidence.
- **Customer progress:** Owners can see their own custom links and statuses, and combined paid case totals include standard and custom requests. Other customers cannot modify or read another user's cases. Customer-facing records omit private administrative notes.
- **Follow-up review:** A custom link marked submitted automatically schedules a review after 14 days. Only a paid, authorized campaign can have the due review marked checked by an admin. The system does not claim the follow-up was emailed.
- **Custom domain service:** The browser-facing Edge Functions were changed to allow the production origin `https://privacyducks.com` and the Stripe Checkout success/cancel destinations now return to the PrivacyDucks domain.

Not yet implemented or offered:
- Automated delivery to websites that require manual opt-out forms, CAPTCHA or first-party email confirmation.
- Unlimited custom removals (the current cap is 10 per paid case).
- Guaranteed removal or real-time source-specific verification of every listing.
- Automatic recurring scans/removals after one-time payment. Existing monthly-monitoring infrastructure remains conditional on an active subscription entitlement and is not a feature of the $25 one-time offer.

QA: verified a transaction-rolled-back authorized RPC insert succeeded, with no persisted test records; the registered customer currently has zero custom links. Static and GitHub Pages build checks are running on the updated frontend.
