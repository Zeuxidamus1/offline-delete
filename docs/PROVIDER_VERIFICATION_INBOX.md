# PrivacyDucks: read-only provider verification inbox

Status: Phase 2E operator-reviewed Gmail metadata integration, November 29, 2026. This uses the **existing** Google OAuth connection for `support@privacyducks.com`, not the personal Gmail connector in ChatGPT. Gmail scope is strictly `gmail.readonly`. No additional paid mailbox, sending scope, or production billing activation is required.

## Why this is separate

The existing inbound Gmail worker matches replies to cases that already have an authenticated outbound request and actual submitted receipt. Spy Dialer's two-stage opt-out can email an authorized-agent link **before** a removal request is submitted. Such a message must not be falsely treated as an existing submission, a request receipt, or a removal. Therefore, a separate review flow is necessary.

## Components

- `supabase/functions/_shared/provider-verification-mail.js`: verifies header-only Gmail records. Strict known sender domain `spydialer.com`, trusted Gmail DMARC pass, message to the exact support mailbox, actual INBOX labeling, and recent 30-day timestamp. Sender-domain matching makes it only a **candidate**, not proof that a message belongs to a particular person.
- `supabase/functions/gmail-verification-review/index.ts`: JWT-authenticated **admin-only** Edge Function. `status`, `list`, `candidates`, `link` and `review` actions. Uses the encrypted existing refresh token server-side to read only Gmail headers. Never downloads message bodies, parses links, opens attachments, clicks verification URLs, modifies Gmail labels or sends messages.
- `subscription_provider_verification_mail`: private, service-role-only mapping from a real Gmail message ID to a single authorized queue job. Contains provider slug, mailbox, received time, human review state and reviewer; no Gmail subject, customer profile, email body, verification code or link.
- `subscription_provider_verification_mail_events`: audit of status-only transitions, no PII.
- Administrator UI: **Provider Verification Inbox** next to **Gmail Connection**. An administrator clicks **Check Provider Mail**. Each candidate requires a human to inspect the original message in Gmail, select the exact signed/paid customer case, and check the explicit matching attestation before linking.
- Tests: `test/provider-verification-mail.test.js` with fictional Gmail metadata, domains, user IDs and cases.

## Allowed states

- Linked, needs human verification
- Waiting for customer
- Manual review recorded (internal tracking only)
- Expired
- Blocked

**Not states:** verification completed automatically, provider request submitted, or record removed.

## How it works from a phone

1. Log into `https://privacyducks.com/admin.html` as an authorized administrator.
2. Confirm the existing Gmail Connection says read-only monitoring is active.
3. In Provider Verification Inbox, tap **Check Provider Mail** to fetch limited recent metadata for potential Spy Dialer messages.
4. If any candidates are present, open the actual `support@privacyducks.com` Gmail account separately and manually inspect the email. Do not follow links from unfamiliar senders.
5. Select the exact authorized customer case only if the person's identity and request context are independently confirmed. Check the explicit confirmation and select **Link for Manual Review**.
6. Track customer verification or expiration using **Save Review**. If completing provider verification requires a CAPTCHA or emailed link, only the intended authorized human completes that process in Gmail/provider site; this tool does not automate it.

## Operational safety

- Source mailbox `support@privacyducks.com` is connected to Supabase and Google monitoring, with a scope limited to Gmail readonly.
- The direct ChatGPT Gmail plugin is connected to a *different personal Gmail account*. Never assume they are interchangeable or route project mail through that connector.
- No live customer records, provider requests, worker credentials, checkout settings, or existing Gmail messages were changed in this phase.
- Zero active paid subscription cases currently exist, so linking to customer jobs will correctly be unavailable.
- The provider's actual sender email domain is **not yet empirically verified**. The candidate recognizer will reject emails from other sending domains. Before processing real messages, verify sender identity against the provider's independently obtained first-party communication. Do not broaden the domain allowlist based on a single untrusted email.
- Provider emails should be independently reviewed; an authenticated domain alone is insufficient to attribute a message to a specific customer.
- No provider link is displayed or followed, so clicking review controls does not submit a removal.
- Gmail's watch may expire; its existing renewal infrastructure should continue to renew it. If it lapses, use the existing **Renew Gmail Monitoring** admin action.
- Existing browser worker and Spy Dialer production adapter remain disabled. Production billing stays disabled.

## Future enhancements

After a consenting test user and first-party sender verification become available, verify a real provider email via the operator's own mailbox, demonstrate the paid-case association and capture an actual provider response. Add reminder notices for expiring email verification links using metadata only, without storing or opening tokens. Support inbox for general tickets remains a separate issue and is not enabled here.


## Phase 2F: case suggestions and 24-hour deadline triage

This enhancement remains **header only, administrator only and non-automatic**.

- Spy Dialer's official instructions at https://www.spydialer.com/optout say that the emailed link requires a new request after 24 hours. We use the Gmail `internalDate` received timestamp **only as an estimated start time**. The actual issuance time may differ; therefore the displayed deadline is a conservative indication, not guaranteed link validity.
- The private Edge API derives `expires_at`, `deadline_state` (`pending`, `expiring_soon`, `expired`, `manually_reviewed`, `blocked`) and `minutes_remaining` on each list/candidate refresh. Under 3 hours remaining is flagged for attention. **There are no asynchronous alerts, new emails, scheduler jobs, or automatic state changes** in this phase.
- An expired/invalid-date **candidate cannot be newly linked**, even if an operator submits the previous form. Previously linked emails show an estimated expired indicator and may be marked `expired` or `blocked` by an administrator.
- Gmail's `Subject` header is fetched transiently as metadata. Only the strict case marker `PD-YY-NNNNNN` is inspected. The full subject is **never returned to the browser, logged, stored or shown**. No bodies, links, attachments or codes are retrieved.
- A **unique existing** queue job for the case marker may be suggested after the server **rechecks the case payment, signed authorization, exact confirmed listing and provider match**. Ambiguous, duplicate, invalid, absent or unrelated markers produce **no suggestion**.
- A sender-authenticated message with a case marker is **not proof** that the customer is the subject. A marker could have been echoed from untrusted user input. The suggestion is explicitly labeled an **untrusted subject clue**. An administrator must still independently inspect the provider email in Gmail, select the right verified case, and check the identity attestation. No automatic association or provider submission occurs.
- Without a case marker, the matching UI remains manual. At present there are zero active paid customer cases, so no genuine candidate-to-case association can be exercised in production.
- Final-submission, CAPTCHA, verification link interaction, customer updates, automatic matching, production payments, and the actual Spy Dialer browser adapter remain **disabled**.
- No schema change is necessary: deadline values are calculated from the already stored `received_at` values and rendered when the administrator refreshes the page.

**Testing**: `test/provider-verification-triage.test.js` exercises boundary timestamps, multiple/ambiguous case markers, spoofed sender, wrong recipient, expired messages, and the explicit confirmation gate. The existing mail and browser security tests continue to run.
