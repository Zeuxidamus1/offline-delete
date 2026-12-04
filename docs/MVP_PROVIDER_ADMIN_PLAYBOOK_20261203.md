# Privacy Ducks — administrator provider playbook
Version 0.1 | 2026-12-03 | Draft for supervised pilot review, not production authorization.

## Scope
This guide converts the existing provider research into repeatable manual procedures. Sources: [acceptance review](MVP_PROVIDER_ACCEPTANCE_20261203.md), [follow-up review](MVP_PROVIDER_FOLLOWUP_20261203.md), [verification inbox](PROVIDER_VERIFICATION_INBOX.md). These are prior research records, not new independent verification of provider policies. Every route must be checked on the day of use. Zero real provider pilots have been completed. No procedure in this file enables a provider, authorizes automation or permits a real request without separate approval. See [request templates](MVP_PROVIDER_REQUEST_TEMPLATES_20261203.md).

## 1. Before work starts
- Use a named administrator account with MFA. Do not share credentials. Confirm the environment is appropriate; never use staging identities or documents on real sites.
- Check case number, current paid membership and applicable authorization, consent, exact subject identity, and ownership of the specific listing. Confirm provider scope, geographic eligibility and current terms for a commercial agent.
- Record exact provider and host, date of terms/route review, approved channel, required data, agent proof requirements, verification recipient, published deadlines and evidence reference. If any gate is uncertain, keep in research_needed; do not submit.
- Use only the minimum required customer data through the provider's approved secure route. Do not put personal information, credentials, verification links or codes in logs, ticket subjects or ordinary email. Never send a fictional PDF to a real provider.
- Do not automate extraction, submission or verification without explicit permission and separate security review. No CAPTCHA bypass, impersonation, or requesting a customer's OTP or password.
- Approval applies to a particular route, jurisdiction, and procedure. A privacy rights request, account deletion, opt-out of sale, and actual public listing suppression are distinct outcomes.

## 2. Provider-specific working cards
### P01 — PeopleSearchUSA (first pilot candidate)
Prior evidence: official removal form, signed agent authorization accepted; current form must be checked before use.
Route: https://www.peoplesearchusa.org/api/helper/optOutLight/search?type=removal
Mode: supervised human form. Agent inbox candidate; no unattended bot approval.
1. Verify exact matching record, applicable rights, current commercial agent requirements and signed authority.
2. Choose Remove My Information, not just a privacy preference. Enter only required fields (prior form: name, birth date, city, ZIP, state). Confirm agent and subject roles are accurate.
3. Use the approved business verification inbox where explicitly permitted. Upload the genuine signed authorization PDF through the official form (prior form limit 10 MB).
4. Complete any human challenge legitimately. Record the initiation timestamp. A first-stage email is not submission proof.
5. Complete the required confirmation link as its intended authorized recipient. Record the real submission reference and provider response.
6. Prior provider-stated timing: acknowledgement within 10 business days, completion within 45 calendar days. No documented link expiry; check the actual email/form. Proposed internal review: check inbox on next business day, check status by acknowledgement deadline, recheck exact listing after provider reports completion, escalate at documented completion deadline if unresolved.
7. Record a separate listing observation; only independently verified absence of the previously matched listing supports verified_removed. A missing initial match is not_found.
Stop if form scope, authorization or agent inbox permission is unclear.

### P02 — Spy Dialer (manual candidate; direct form recheck needed)
Route: https://www.spydialer.com/optout
Terms: https://www.spydialer.com/terms.aspx
1. Reopen actual form and determine eligibility and agent permissions. Earlier evidence includes an authorized-agent selector; direct access was blocked during the later review.
2. Enter separate operator and subject details as explicitly required; human completes challenge. Do not scrape or automate.
3. Authorized operator monitors agent inbox and manually opens a verified link within the documented 24-hour window. Timestamp from Gmail receipt is an estimate, not the provider's exact issuance time.
4. Complete record matching and remaining provider steps. Save actual submission/confirmation separately; earlier guidance reports confirmation to both agent and subject.
5. Prior guidance: allow at least three days after approval before rechecking, subject to actual provider instructions and applicable deadlines.
6. If expired or unmatched, mark internal verification expired/blocked; investigate before initiating any fresh request.
Stop if current terms or form do not permit the intended agent workflow.

### P03 — FastBackgroundCheck (manual candidate; direct form recheck needed)
Route: https://www.fastbackgroundcheck.com/optout
Policy: https://www.fastbackgroundcheck.com/privacy
1. Reopen current form, confirm subject eligibility, agent route and applicable proof.
2. Follow separate agent and subject fields, legitimate human challenge and authorized inbox instructions.
3. Prior indexed form described 24-hour email link, accurate matching form, confirmation to agent and subject. Verify these details on the live form before scheduling deadlines.
4. Preserve actual receipt and response. Earlier estimate: three days processing; do not promise completion.
5. Independently recheck exact listing. No automated extraction or submission permission inferred.
Stop if direct access remains blocked, required proof cannot be provided securely, or agent scope is uncertain.

### P04 — IDCrawl (conditional manual candidate)
Route: https://www.idcrawl.com/remove-my-information
Policy/terms: https://www.idcrawl.com/privacy ; https://www.idcrawl.com/terms
Confirm commercial agent permission and whether an agent mailbox is accepted for the actual listing suppression (not merely a general statutory rights request). Use exact profile URL and authorized email, complete confirmation through intended recipient, retain actual receipt, and recheck IDCrawl. Suppression there does not remove originating sites. Prior terms prohibit automated access. If scope is unconfirmed use the channel inquiry template only, after approval; no personal data.

### P05 — PublicRecords.info (conditional)
Route discovery: https://www.publicrecords.info/contact-us
Policy: https://www.publicrecords.info/privacy-policy
Prior review found separate public listing suppression and general privacy rights routes. Determine the actual suppression route, applicable eligibility, identity and agent requirements. California agent rights in a general policy are not permission for all listing requests. Form was inaccessible in prior review. Research only until verified.

### P06 — PeopleConnect family (restricted; four brands)
Brands: Intelius, TruthFinder, Instant Checkmate, US Search.
Source: https://suppression.peopleconnect.us/?brand=USSearch ; https://peopleconnect.us/terms-of-use/ ; https://suppression.peopleconnect.us/privacy-center
Prior review documents commercial use restriction for the shared suppression tool. Do not use that tool commercially or automate it. An eligible individual may use their own consumer route subject to current terms. Separate conditional agent privacy channel reported as privacy@peopleconnect.us; reconfirm address, authority, business proof, applicable law and listing-specific scope. Send only an approved no-PII inquiry initially. Do not assume suppression of name-based reports covers reverse searches or all four brands. Verify each brand separately, do not count one shared request as four submissions.

### P07 — InfoPay (conditional agent email)
Policy: https://www.infopay.com/privacy
Prior research identifies privacy@infopay.com and conditional statutory agent rights. Confirm current contact, applicable law, actual listing removal scope and secure authorization proof requirements before any request. Do not assume one parent-company request covers affiliated providers.

### P08 — PropertyChecker (conditional covered-person route)
Route: https://www.propertychecker.com/optout
Prior research identifies privacy@propertychecker.com for applicable protected-person requests. Establish genuine statutory eligibility and agent authority; do not assume eligibility from occupation alone. General privacy choices are separate from public property-record suppression. No sensitive evidence via ordinary email; ask for secure channel. Research only until approved.

### P09 — RecordsFinder (research)
Candidate: https://recordsfinder.com/optout/
Prior provider FAQ indicates a removal form; exact form and agent authority unconfirmed. Confirm identity of entity, route, lawful scope, evidence and verification steps before pilot. No cross-brand assumptions.

## 3. Ten pending provider checks
FastPeopleSearch, TruePeopleSearch, FamilyTreeNow, USPhoneBook, PeopleFinders, Nuwber, Whitepages, BeenVerified, Spokeo, That's Them. Use candidate links and evidence limitations in the follow-up report. Inspect current provider terms and privacy notice, exact form, agent choice, submission scope, human challenge, confirmation recipient, expiry and proof. FamilyTreeNow has conflicting reports; Whitepages phone verification belongs to the intended individual; do not collect codes. Keep research_needed until all gates pass. Do not use the current admin guide alone as permission to submit.

## 4. Verification and evidence rules
| Observed event | Internal disposition | Customer-facing meaning |
|---|---|---|
| Route unverified or terms unclear | research_needed | Research in progress |
| Eligible route approved; actual request not yet sent | ready_to_send (only if system gates allow) | Preparing request |
| Initial verification message only | manual review / customer_action if subject must act | Verification required, not submitted |
| Genuine final submission acknowledgement | submitted | Request submitted |
| Submitted and waiting for provider | awaiting_reply | Awaiting provider response |
| Provider says complete but listing not independently checked | awaiting_reply until verified, or unable_to_verify if blocked | Provider reported completion; verification pending |
| Previously confirmed listing independently absent | verified_removed, with submission and verification evidence | Verified listing removal |
| No exact listing at first search | not_found | No matching listing found |
| Identity ambiguous, site inaccessible, or unresolved response | research_needed or unable_to_verify as appropriate | Review required; no success claim |

Map dispositions to existing supported states and approval gates; no schema changes. Do not manually force transitions where the interface blocks them. No genuine receipt means no submission claim. A CAPTCHA, confirmation link, HTTP error, blocked page or mere search result absence is not proof of removal.

## 5. Inbox and deadline handling
Use the existing business mailbox only; do not use the personal Gmail connector. Existing verification integration is read-only, header-based and Spy Dialer-specific pending real sender validation. Do not extend its domain allowlist without first-party evidence. Inspect original messages manually; check sender authentication, intended recipient, case/provider, verified identity and expected request context. Case number in subject is a clue, not authorization or proof. If ambiguous, quarantine for manual review. Do not persist links, codes or full email bodies in case notes. For documented 24-hour links, mark received time, estimated deadline and verification owner; review before expiry, and only reinitiate if still authorized and provider permits. Customer verifies their own identity directly. Unknown deadline: record unknown, not an invented expiry.

## 6. Internal proposed operating targets (not customer guarantees)
Review new authorized paid cases within two business days; triage provider verification messages at least daily on staffed days and aim to check known short-deadline flows when initiating; if no staff coverage, do not initiate time-critical steps. Recheck verified listings approximately monthly while consent and entitlement remain valid. No new paid service, automated scheduler, or customer promise is created by this guide. Stop further processing on revocation or loss of entitlement; retain only necessary history per approved retention policy. Escalate ambiguous matches, refusal, expired verification and privacy/security incidents to administrator review.

## 7. Pilot acceptance record
Record: provider/entity, approved scope/route/terms date and evidence, operator, case reference, signed authorization reference, exact match evidence reference, entitlement check time, minimum data checklist, verification owner/deadline, actual submission receipt reference/time, provider response, independent recheck reference/time, result, follow-up date, restrictions and approver. Keep sensitive evidence in restricted approved storage, not GitHub, email subjects or this guide. Require genuine independently verified pilot and separate explicit production coverage decision. Never treat this playbook as an approved provider list.
