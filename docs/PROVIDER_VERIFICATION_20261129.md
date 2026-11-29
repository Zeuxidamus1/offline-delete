# Privacy Ducks: Provider Verification Review

Research date: November 29, 2026
Scope: preexisting 22 supported-site directory records, plus 15 newly added research-only sites. This review is not evidence of completed consumer opt-outs.

## Outcome

- Database provider directory: 37 total (22 existing, 15 added).
- New manual-only research records: 15. No additional automated search integrations.
- Official-route research marked in provider_optout_research: 16 entries; this is NOT the number of paid-service-approved websites.
- Sites meeting the paid-fulfillment gate `integration_status = verified AND terms_reviewed = true`: 0.
- Documented authorized-agent support in site submission audits: 2 explicit and 2 conditional.
- All inbound customer cases, payment settings, monitoring schedules, and existing one-time case tasks remain unchanged.

## Newly added providers (all remain review_pending)

| Name | Candidate / official research URL | Evidence status | Next blocker |
|---|---|---|---|
| Spy Dialer | https://www.spydialer.com/optout | Official site expressly provides agent fields | Confirm complete identity/authorization and manual success path |
| PeopleSearchUSA | https://www.peoplesearchusa.org/api/helper/optOutLight/search?type=removal | Official site expressly provides agent flow | A consumer-signed authorization PDF up to 10 MB, DOB and identity details needed |
| PublicRecords.info | https://www.publicrecords.info/contact-us | First-party form with agent option; record removal linked to a separate portal | Verify written authority, correct portal, applicable state and customer steps |
| Spokeo | https://www.spokeo.com/optout | California data broker filing corroborates link | Direct provider page and agent instructions not verified |
| PeopleFinders | https://www.peoplefinders.com/opt-out | Norton documents a manual email-confirmed removal process | Provider terms/agent authority and actual workflow test pending |
| AllPeople | https://allpeople.com/removal | Provider footer links a Removal Tool | Direct page was throttled; terms prohibit automated site access |
| InfoTracer | https://infotracer.com/optout/ | Third-party documented | Official first-party agent and current removal flow confirmation |
| MyLife | https://www.mylife.com/privacyrequest | Third-party documented | Confirm the provider's live privacy request path and agent acceptance |
| PeopleLooker | https://www.peoplelooker.com/svc/optout/search/optouts | Third-party documented | Confirm relationship to BeenVerified and separate coverage |
| SearchQuarry | https://members.searchquarry.com/opt-out | Third-party documented | Official route and authorized-agent confirmation |
| BeenVerified | https://www.beenverified.com/svc/optout/search/optouts | Third-party documented | Direct form verification, CAPTCHA and email confirmation |
| Intelius | https://suppression.peopleconnect.us/login | PeopleConnect route described by independent vendor | Customer verification and shared-coverage confirmation |
| TruthFinder | https://suppression.peopleconnect.us/login | PeopleConnect route described by independent vendor | Customer verification and shared-coverage confirmation |
| Instant Checkmate | https://suppression.peopleconnect.us/login | PeopleConnect route described by independent vendor | Customer verification and shared-coverage confirmation |
| Radaris | https://radaris.com/control-privacy | Third-party documented | Official form and agent authority unknown |

## Existing provider policy reviews updated

**IDCrawl**: https://www.idcrawl.com/privacy and https://www.idcrawl.com/remove-my-information show removal by exact IDCrawl profile URL and email link. Policy allows authorized agents where law permits and may require proof. Terms at https://www.idcrawl.com/terms prohibit automated accesses. Its official opt-out link in supported_sites was corrected. Still review_pending.

**LocateFamily**: https://www.locatefamily.com/removal.html says use the trash icon beside each listing, with alternative route if missing. Official opt-out link in supported_sites was corrected. Provider permission for Privacy Ducks to submit on behalf of a customer remains unresolved. Still review_pending.

## Two distinct verification milestones

1. **Policy and route documented**: official site has an opt-out route and agent terms that can be described accurately. Record this in provider_submission_audit, provider_optout_research, and removal_channel_registry. This does NOT authorize automatic delivery, or prove the request was accepted.
2. **Operationally approved for customer service**: operator reviews applicable terms; a legally sufficient signed authorization and required identity details can be provided securely; customer actions and CAPTCHA are handled legitimately; manual workflow can produce a valid submission receipt; staffing and follow-up verification are ready. Only then may supported_sites be marked verified and terms_reviewed true, after explicit approval.

## Priority work before first paid customer

- Implement secure signed PDF authorization export when the provider explicitly requires a PDF (e.g. PeopleSearchUSA). Avoid saving DOB or IDs unless necessary with a retention plan.
- Confirm proper authorized-agent workflow for Spy Dialer and IDCrawl with real provider instructions before anyone acts for customers.
- Clarify shared parent suppression across PeopleConnect brands; do not report one request as four independent verified removals.
- Review AllPeople's anti-automation terms. Never use scrapers, automated CAPTCHA bypass, or unapproved account credentials.
- Keep a clear distinction among candidate found, request prepared, submitted, acknowledged, and independently verified removed.
- Record evidence URLs, review dates, customer follow-up requirements, and any provider refusal.
- Finalize service boundaries and the number of sites included in Basic/Plus before turning on Stripe.

## Implementation references

- Provider directory and research-only inserts: supabase/seed/provider_review_expansion_20261129.sql
- Updated original routes and primary-source evidence: supabase/seed/provider_official_route_review_20261129.sql
- Admin queue API: supabase/functions/case-admin/index.ts, action list_submission_audit (includes all 37 sites)
- Admin review UI: pages/auth.js, Provider Submission Audit

Sources consulted (provider-owned where possible):
- https://www.spydialer.com/optout
- https://www.spydialer.com/privacy.aspx
- https://www.peoplesearchusa.org/api/helper/optOutLight/search?type=removal
- https://www.publicrecords.info/contact-us
- https://www.publicrecords.info/privacy-policy
- https://www.idcrawl.com/privacy
- https://www.idcrawl.com/remove-my-information
- https://www.idcrawl.com/terms
- https://www.locatefamily.com/removal.html
- https://allpeople.com/terms
- https://oag.ca.gov/node/186310
- https://help.cloaked.com/en/articles/15197669-how-to-opt-out-of-peopleconnect-radaris-beenverified-spokeo-and-other-brokers-manually
- https://support.norton.com/sp/pt/pt/home/current/solutions/v2023040613553951

No provider requests, policy inquiries or test opt-outs were sent as part of this research.