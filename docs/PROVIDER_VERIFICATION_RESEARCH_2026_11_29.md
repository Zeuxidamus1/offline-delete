# PrivacyDucks: first 10 provider verification research (2026-11-29)

Research-only inventory. **Nothing below enables automated submissions or qualifies a provider as reviewed.** All `provider_verification_rules.rule_status` rows stay `needs_review` until a PrivacyDucks administrator personally checks and attests to current, official provider instructions and permission. Do not infer SMS/email expiry from a general processing-time promise.

## Directly accessible official instructions

| Provider | Official evidence | Facts supported by official page | What remains unknown |
| --- | --- | --- | --- |
| **Spy Dialer** | https://www.spydialer.com/optout | Agent option and separate agent email; initial human anti-bot check; confirmation email/link; link must be opened within **24 hours**; customer and agent receive confirmation after request is submitted | Whether an automated agent may interact with live forms; whether a provider-issued link's exact issuance timestamp is in mail; whether further customer-specific challenges are required |
| **IDCrawl** | https://www.idcrawl.com/remove-my-information | Requires exact IDCrawl profile URL and valid email; sends a link the person must open to complete the request | Link TTL, agent eligibility, CAPTCHA, resend rate and session handoff |
| **LocateFamily** | https://www.locatefamily.com/removal.html ; https://www.locatefamily.com/faq.html | Removal begins by clicking the trash icon on the exact listing; alternate removal page where no trash icon; FAQ says valid requester email matters | Whether a separate link is issued, exact email/SMS verification, link TTL, agent policy and retry/handoff |

## Sources found but official form could not be independently inspected

These are **leads for manual confirmation**, not validated automated rules:

| Provider | Working starting point | Observations requiring confirmation | Never assume |
| --- | --- | --- | --- |
| **Whitepages** | https://www.whitepages.com/suppression-requests | Norton and DuckDuckGo describe an automated phone verification call after submitting a listing for suppression: https://safe.duckduckgo.com/duckduckgo-help-pages/whitepages-opt-out | Call/code expiry, customer versus agent verification, automatic submission |
| **TruePeopleSearch** | https://www.truepeoplesearch.com/removal | Norton's customer instructions mention an emailed confirmation link: https://support.norton.com/sp/en/us/home/current/solutions/v2023040613553951 | Link lifetime, whether direct agent address is allowed, bot/CAPTCHA enforcement |
| **FastPeopleSearch** | https://www.fastpeoplesearch.com/optout | Secondary 2026 guide describes email confirmation and CAPTCHA: https://erase-yourself.com/guides/how-to-remove-yourself-from-fastpeoplesearch/ | Link TTL, exact current form, agent eligibility, bot permission |
| **FamilyTreeNow** | https://www.familytreenow.com/optout | Third-party November 2026 checks report an anti-bot screen and differing subsequent steps: https://erase-yourself.com/guides/how-to-remove-yourself-from-familytreenow/ | Specific email/SMS steps, link expiry, agent eligibility |
| **Nuwber** | https://nuwber.com/removal/link | Norton instructions describe emailed confirmation; Nov 2026 sources report Nuwber's website may be blocked or intermittently unavailable: https://support.norton.com/sp/en/us/home/current/solutions/v2023040613553951 | Whether the official opt-out page is reachable, link lifetime, current process |
| **USPhoneBook** | https://www.usphonebook.com/removal | Norton instructions describe an emailed verification link following a human challenge: https://support.norton.com/sp/en/us/home/current/solutions/v2023040613553951 | Link TTL and agent rules; do not confuse three-day processing estimates with challenge lifetime |
| **That's Them** | https://thatsthem.com/optout | Several 2026 guides disagree about CAPTCHA versus email-confirmation requirements: https://erase-yourself.com/guides/how-to-remove-yourself-from-thatsthem/ | Current live form, CAPTCHA/OTP issuance, link TTL and agent policy |

## Research approvals checklist

For each provider, verify from the actual official form, privacy notice or direct written communication:
- Correct canonical HTTPS opt-out page and exact accepted requester type; whether an authorized agent may submit
- Whether a challenge is CAPTCHA, emailed link, phone call, SMS, ID upload, or a combination
- Who must receive/solve it and whether a separate email address or handset is accepted
- True time window beginning at challenge issuance versus the deadline for the full removal request; **do not guess**
- Whether verification is tied to the originating browser session
- What constitutes a genuine submission receipt and how the public listing must be rechecked
- What happens if the challenge expires; permitted resend count, cool-down and human escalation
- Date of check, original official source, and reviewer

Production rule status should remain `needs_review` whenever any required approval is uncertain. The operator may still keep a research note with a clearly labeled unverified procedure, but may not enable automatic removal through it.

## Reminder and expiration implementation

Phase 3B adds `dashboard_followup_at` (next internal customer/admin dashboard check-in) and `provider_challenge_started_at` to existing private customer readiness actions. The `provider_deadline_at` field is meaningful **only** when an administrator attests that a real challenge was issued at the recorded time and the provider's reviewed rule documents a finite deadline. A deadline is **estimated**, not a provider-confirmed status.

- Customer **Save for Later** creates a dashboard-only follow-up target, normally within 24 hours, never past a verified challenge's deadline and never within an urgent 3-hour provider deadline.
- Customer **I'm Ready** stops the pending check-in; no challenge or code is requested.
- Any already-expired verification challenge is blocked from customer-ready actions. Administrator must decide if a fresh, authorized request is permissible.
- Administrator can see real follow-ups coming due or past due and real challenge deadlines approaching expiry. This works by reading the server's computed status at dashboard refresh; there is **no background cron or automatic email/SMS delivery**.
- After an actual challenge, a human can attest the exact issue time once. The backend validates reviewed provider rule, case validity, deduplicated action, time bounds and version, then computes the deadline. No code, email body, link or CAPTCHA data is stored.
- Provider-specific unknown TTL stays unknown. No invented countdowns, no customer notification claims.

Implementation tests: `test/verification-deadline-reminders.test.js`. Existing test suite and preview/production build must pass before merge.
