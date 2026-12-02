# Provider review — 2026-12-02

No provider is approved for production fulfillment by this review. The live directory contains 37 configured providers, all review_pending with terms_reviewed=false. Existing audit: 2 explicit agent routes, 2 conditional policy routes, 33 unverified.

## Direct-source rechecks

| Provider | Finding | Remaining gate |
|---|---|---|
| PeopleSearchUSA | Official removal form distinguishes suppression from privacy choices. Agent may use their own confirmation email; signed consumer PDF (up to 10 MB), identity fields including DOB and human confirmation required. | Review authorization language and applicable terms; authorized supervised pilot and proof. |
| Spy Dialer | Agent and subject fields separate; initial human anti-bot step; emailed form link expires after 24 hours; both receive processing confirmation. | Verify sender, terms, human flow, exact match and proof. |
| PublicRecords.info | Sept 24 2026 privacy policy describes verifiable agent requests for California consumers with written proof. | Do not generalize to every jurisdiction or public listing removal; confirm correct route. |
| IDCrawl | Existing conditional policy evidence; requires provider-specific manual review. | Confirm current first-party policy and no automation where prohibited. |

Sources:
- https://www.peoplesearchusa.org/api/helper/optOutLight/search?type=removal
- https://www.spydialer.com/optout
- https://www.publicrecords.info/privacy-policy
- https://www.idcrawl.com/privacy (existing audit evidence, not reverified today)

## Secondary leads only — no approval

PeopleConnect parent policy (https://peopleconnect.us/privacy-policy/) describes state-dependent agent rights and signed proof, but is not itself proof that Intelius, TruthFinder or Instant Checkmate public-record suppression accepts agents. The shared suppression site did not expose readable form instructions; competitor DeleteMe describes direct customer suppression and limitations on agent submission (https://help.joindeleteme.com/hc/en-us/articles/15943393220755-How-do-I-remove-information-from-Intelius-Truthfinder-and-InstantCheckmate). Treat the three brands as one potential shared suppression workflow until verified; do not triple-count a single request as proof of three removals.

BeenVerified, PeopleFinders and Spokeo: third-party guides indicate potential agent routes. The first-party policy pages could not be opened in this environment. Keep unverified and obtain current provider instructions manually.

## Inventory triage for all 37

Explicit agent route: PeopleSearchUSA, Spy Dialer.
Conditional policy: PublicRecords.info, IDCrawl.
Priority manual recheck (secondary leads/shared suppression): BeenVerified, PeopleFinders, Spokeo, Intelius, TruthFinder, Instant Checkmate.
Remaining unverified configured providers: 411.com, AdvancedBackgroundChecks, AllPeople, AnyWho, ClustrMaps, CocoFinder, CyberBackgroundChecks, FamilyTreeNow, FastBackgroundCheck, FastPeopleSearch, InfoTracer, LocateFamily, MyLife, Nuwber, OfficialUSA, PeopleLooker, PeopleSearchNow, Radaris, SearchPeopleFree, SearchQuarry, SmartBackgroundChecks, That's Them, TruePeopleSearch, USA People Search, USPhoneBook, Veripages, Whitepages.

All 37 inventory records were reviewed by status; only three direct sources were rechecked and the remaining sites still need individual first-party validation. No account data, provider requests, identity documents or emails were sent. No paid coverage changed. The three direct-source findings were appended to the live provider audit, without changing approval flags.
