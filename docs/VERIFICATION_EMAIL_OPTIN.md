# PrivacyDucks Phase 3C: Opt-in Verification Email
Date: 2026-11-29

## Consent and delivery
Customers can explicitly enable or disable their own verification-task emails from the authenticated managed dashboard. A confirmed Supabase Auth email is required to enable. Opt-in does not apply to marketing or billing messages. The action never contacts a data broker, requests an SMS code, or confirms removal.

Administrators can manually run "Send Eligible Verification Emails" from the private administrator dashboard. The backend:
1. Requires a signed-in administrator and explicit dispatch confirmation.
2. Requires the customer's opt-in to predate the new assignment or the due follow-up.
3. Rechecks the currently paid active subscription, unrevoked signed consent, confirmed listing, and valid browser review job.
4. Skips all challenges already started or expired; never pretends to send a five-minute code.
5. Requires the destination address to be confirmed by Supabase Auth.
6. Sends generic plain-text notification via the existing Resend integration using RESEND_API_KEY and PRIVACYDUCKS_ALERT_FROM, only when configured.
7. Writes a unique event-key ledger before sending and sends a provider idempotency key. A failed or unconfirmed attempt needs manual review, not automatic duplicate retries.

No recipient address, message body, code, OTP, identity document, or verification link is stored in the new database. The email only instructs the customer to log into https://privacyducks.com/managed.html. Customers can opt out at any time.

## What is NOT automated
No background cron, SMTP setup, SMS, CAPTCHA solving, provider browser handoff, payment or opt-out submission is added. Staff must click Send Eligible Verification Emails. If the existing Resend sender is not configured, the endpoint sends zero messages and reports that state. No current paid cases exist, so actual deliverability cannot be proven by unit tests.

## Provider follow-up
Direct access to the seven official opt-out pages below remained inaccessible from the research environment:
- Whitepages: https://www.whitepages.com/suppression-requests
- TruePeopleSearch: https://www.truepeoplesearch.com/removal
- FastPeopleSearch: https://www.fastpeoplesearch.com/optout
- FamilyTreeNow: https://www.familytreenow.com/optout
- Nuwber: https://nuwber.com/removal/link
- USPhoneBook: https://www.usphonebook.com/removal
- That's Them: https://thatsthem.com/optout

Domain-restricted discovery did not establish official current verification details. Do not invent email/SMS expiry windows, CAPTCHA requirements, third-party authorization or automation permission. These provider rules remain Research Required until manually confirmed from a live official page or authoritative written response. Earlier direct-source research for Spy Dialer, IDCrawl and LocateFamily is separately documented in the provider research file.

## Supabase security review
- The existing public.submit_custom_removal_link function uses SECURITY DEFINER and authenticated EXECUTE. It is actively called from the existing managed customer dashboard. Current source checks auth.uid(), customer ownership, a paid authorized case, URL constraints and a submission limit. Blindly revoking privileges or changing execution mode would break a legitimate workflow. Plan a compatibility-tested migration to a protected Edge Function, then revoke the exposed RPC permission. The function remains unchanged in this release. https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable
- Leaked-password protection remains disabled in Supabase Auth. The available connector does not expose a safe Auth configuration update action. Enable through Supabase Auth password security settings when the plan permits. https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection

## Next steps
Validate the outbound sender with an actual opted-in eligible case and approved provider. Only after real delivery evidence, add a scheduled dispatcher with least-privilege credentials and strict frequency caps. Never put a service-role secret in public GitHub source.
