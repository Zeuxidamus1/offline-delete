# Privacyducks | Managed provider submission and agent audit

Research snapshot: 2026-11-28. Canonical operational data lives in the **admin-only** `public.provider_submission_audit` table, visible and editable only through the admin-verified `case-admin` Edge Function. This document is a snapshot, not an authorization to submit requests, a completed removal ledger, or a public coverage claim.

## Definitions

- **Email accepted** means the provider itself explicitly approves privacy-removal requests by email for the relevant customer/agent class, with direct proof. This is different from sending a confirmation email after an online form.
- **Email rejected** means the provider directs removals to another channel. Customer support acknowledgement is not removal acceptance.
- **Email lead** means a third-party guide or historical reference points to a possible mailbox; **do not send a customer request** until verified from a provider-owned source or direct provider reply.
- **Unverified** means no evidence yet that direct email is accepted, not that the site never accepts email.
- **Agent conditional** means a privacy policy recognizes agent requests where permitted and/or with signed authorization; **not** blanket permission to bypass first-party steps.

## Current audited state

22 managed service targets; 0 email addresses cleared for actual privacy-removal submission; 4 explicit email rejections recorded; 3 candidate addresses to verify; 15 with no confirmed email channel. 15 existing providers have a documented form route; 7 remain unverified in `removal_channel_registry`. All `automated_delivery_approved` flags remain false. No customer requests were sent.

| Managed provider | Direct email route | Agent authority | Operational note |
|---|---|---|---|
| TruePeopleSearch | Rejected by support | Unknown | Provider email instructs https://www.truepeoplesearch.com/removal |
| FastPeopleSearch | Rejected by support (prior correspondence) | Unknown | https://www.fastpeoplesearch.com/removal |
| USPhoneBook | Unverified | Unknown | https://www.usphonebook.com/removal |
| FamilyTreeNow | Rejected by support | Unknown | Provider email directs https://www.familytreenow.com/optout |
| That's Them | Unverified | Unknown | https://thatsthem.com/optout; CAPTCHA |
| SearchPeopleFree | Unverified | Unknown | https://www.searchpeoplefree.com/opt-out; verification link |
| AdvancedBackgroundChecks | Unverified | Unknown | https://www.advancedbackgroundchecks.com/opt-out |
| CyberBackgroundChecks | Unverified | Unknown | https://www.cyberbackgroundchecks.com/removal |
| Nuwber | Unverified | Unknown | https://www.nuwber.com/removal/link |
| Whitepages | Unverified (prior acknowledgment is not opt-out acceptance) | Unknown | https://www.whitepages.com/suppression-requests; phone verification may be involved |
| FastBackgroundCheck | Unverified | Unknown | https://www.fastbackgroundcheck.com/optout |
| SmartBackgroundChecks | Unverified | Unknown | https://www.smartbackgroundchecks.com/remove |
| PeopleSearchNow | Unverified | Unknown | https://www.peoplesearchnow.com/opt-out |
| AnyWho | Unverified | Unknown | https://www.anywho.com/help; privacy link redirected to Spokeo but no cross-domain removal coverage verified |
| 411.com | Unverified | Unknown | https://www.411.com/privacy; Whitepages relationship needs proof of suppression scope |
| LocateFamily | Generic email refused per provider instructions | Unknown | https://www.locatefamily.com/removal.html; exact entry/form and validation |
| IDCrawl | Unverified | Conditional provider policy | https://www.idcrawl.com/privacy; https://www.idcrawl.com/remove-my-information; customer confirmation |
| CocoFinder | **Third-party lead**: support@cocofinder.com | Unknown | https://www.cocofinder.com/remove-my-info; direct provider confirmation needed |
| ClustrMaps | **Historical third-party lead**: support@clustrmaps.com | Unknown | https://clustrmaps.com/bl/opt-out; contradictory 2026 availability evidence |
| OfficialUSA | Unverified | Unknown | https://www.officialusa.com/opt-out only via independent reports |
| VeriPages | **Third-party lead**: removal@veripages.com | Unknown | https://veripages.com/inner/removal-service; direct acceptance unconfirmed |
| USA People Search | Unverified | Unknown | https://www.usa-people-search.com/manage/ cited in older official safety reference; live route inaccessible |

## Evidence and investigation notes

- Direct provider replies received 2026-11-28 from TruePeopleSearch and FamilyTreeNow explicitly reject privacy requests by support email; replies reside in project mailbox and correspond to the exact URLs listed above.
- The repository's pre-existing managed-service research records also document earlier FastPeopleSearch provider correspondence and LocateFamily provider instructions.
- IDCrawl's current privacy policy discusses agents where legally permitted but its actual opt-out form still uses a customer email confirmation link.
- Independent research leads, **not provider permission**, for CocoFinder: https://www.ghostvault.live/remove-from/cocofinder and https://blog.newreputation.com/cocofinder-opt-out/
- ClustrMaps sources conflict about operational status: https://protractor.net/data-removal/clustrmaps-opt-out/ and https://www.security.org/data-removal/opt-out/clustrmaps/
- VeriPages has independent 2026 form walkthrough and proposed support channel: https://redact.dev/data-brokers/veripages-com/remove and https://redact.dev/data-brokers/veripages-com
- A direct link to an opt-out form being documented **does not confirm** that an agent can submit it or that it is currently reachable.

## Operational acceptance workflow

1. Revisit the provider-owned privacy page in a normal browser and capture the exact page URL, timestamp and instructions. Note HTTP failures instead of treating them as a working service.
2. Ask the provider, without sending customer data, whether it accepts authorized-agent listing suppression requests and whether signed authorization is needed. Request its exact submission address, subject/format and accepted proof.
3. If the provider confirms email acceptance in writing, save the reply location in the private correspondence log and change the audit status using the admin UI. **Do not** automatically enable `automated_delivery_approved` or change public coverage.
4. For forms, determine which steps can be completed by a duly authorized operator and which require the customer's own verification. Never bypass CAPTCHA or identity controls.
5. On a *paid, explicitly authorized* customer case, submit via the accepted channel, record the genuine provider receipt and check the actual listing later. Never label an email handoff as verified removal.
6. Verify through ordinary, permitted channels and review any unusual sensitive categories, retention, or legal obligations before scaling.

## System protection

`provider_submission_audit` is not readable by `anon` or `authenticated` roles directly; RLS is enabled and privileges revoked. Only the Edge Function, after verifying the caller is a `case_administrators` member, serves or updates records. The audit editor cannot change `removal_channel_registry.automated_delivery_approved`, add new scan sites, mark a removal submitted, or create a paid case. Its "accepted by provider" status additionally requires a provider policy or correspondence source and an explicit address with descriptive notes.


## Defense-in-depth dispatch safeguards

The database function `claim_approved_removal_emails` now requires **all** of the following, in addition to pre-existing paid-case, consent and explicit sender activation checks: an audit row with `email_submission_status='accepted_by_provider'`, `authorized_agent_status='explicitly_supported'`, provider-source evidence, a review timestamp, and exact alignment between the recorded accepted email and the dispatch recipient. Conditional or uncertain agent rights are *not* enough for automated email. This was implemented as a separate live Supabase migration.

The `case-admin` manual receipt endpoint likewise refuses to record an email submission unless the audit confirms provider email acceptance and explicit or conditional agent permission, in addition to the existing paid and authorized case gate. Neither safety check sends anything or unlocks delivery.

The admin panel includes a **Copy provider policy inquiry** action that copies a privacy-safe general inquiry containing no consumer information. The operator must confirm the recipient independently and send the inquiry themselves; this action does not initiate an email.
