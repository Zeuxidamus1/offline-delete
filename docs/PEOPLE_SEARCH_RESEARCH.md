# PrivacyDucks — People-search provider channel research

Last initial source review: 2026-11-28 (US Central). This is an internal operations reference, **not** marketing copy and not a verified removal-completion log.

## Scope and truth in advertising

The uploaded source list has 420 entries / 417 unique domains. Of those, 277 are categorized people-search entries / 276 unique domains. 14 of those 277 overlap our existing 22 registered managed-service targets. The other 263 source rows contain 262 additional unique domains (one duplicate FloridaParcels domain).

Research priority wave 1 = 14 existing-list overlaps; wave 2 = 15 additional prominent websites; wave 3 = remaining 248 people-search entries; wave 9 = the other 143 entries.

**None of the newly researched providers has been added to the production 22-target managed service.** Documentation of a submission route does not mean a request has been made, a removal completed, or an automatic scanning integration deployed.

Provider channel review data lives in `public.provider_optout_research` with admin-only access through the JWT-protected `case-admin` function. All 277 people-search entries have research rows. Proof sources, manual requirements and agent support can be recorded and edited in `admin.html`. The `ready_for_customer_coverage` flag is false for all rows; the admin route editor also forces that flag to false. The existing case site table and scan discovery allowlist were **not** expanded.

## First 18 source investigations

| Provider | Channel research | Observed route | Main evidence |
|---|---|---|---|
| Spy Dialer | Provider-published route documented | https://www.spydialer.com/optout | https://www.spydialer.com/optout |
| PeopleSearch.com | Provider-published route documented (links to Whitepages) | https://www.whitepages.com/privacy/consumer-rights | https://peoplesearch.com/privacy-policy/ |
| AllPeople | Provider-published route documented; form blocked by 429 on retrieval | https://allpeople.com/removal | https://allpeople.com/ |
| Spokeo | Government reference, direct form inaccessible during research | https://www.spokeo.com/optout | https://oag.ca.gov/node/186310 |
| PeopleFinders | Secondary lead, direct form inaccessible | https://www.peoplefinders.com/opt-out | https://www.security.org/data-removal/opt-out/peoplefinders/ |
| PeopleLooker | Secondary lead, needs direct form confirmation | https://www.peoplelooker.com/svc/optout/search/optouts | https://www.defynta.com/blogs/how-to-remove-yourself-from-peoplelooker |
| InfoTracer | Secondary lead; separately verify special covered-person route | https://infotracer.com/optout | https://brokerremoval.org/infotracer-opt-out/ |
| MyLife | Secondary lead, profile link + confirmation email | https://www.mylife.com/privacyrequest | https://blog.incogni.com/mylife-opt-out/ |
| AdvancedBackgroundChecks | Secondary lead; compare /opt-out vs /removal | https://www.advancedbackgroundchecks.com/opt-out | https://www.whatismy-ipaddress.com/advancedbackgroundchecks-opt-out |
| FamilyTreeNow | Direct provider email previously directed requester to this portal | https://www.familytreenow.com/optout | Provider reply preserved in project mail; portal URL |
| FastPeopleSearch | Direct provider email previously directed requester to this portal | https://www.fastpeoplesearch.com/removal | Provider reply preserved in project mail; portal URL |
| Nuwber | Secondary lead; Cloudflare blocks may affect availability | https://www.nuwber.com/removal/link | https://www.defynta.com/blogs/how-to-remove-yourself-from-nuwber |
| SearchPeopleFree | Secondary lead, email-link form | https://www.searchpeoplefree.com/opt-out | https://www.ghostvault.live/remove-from/searchpeoplefree |
| SmartBackgroundChecks | Older secondary guide; must recheck | https://www.smartbackgroundchecks.com/opt-out | https://www.idstrong.com/remove-my-information/smartbackgroundchecks-opt-out/ |
| That's Them | Secondary lead; human-check, separate from Spokeo optout | https://thatsthem.com/optout | https://stateofsurveillance.org/guides/basic/thatsthem-opt-out/ |
| TruePeopleSearch | Direct provider email previously directed requester to this portal | https://www.truepeoplesearch.com/removal | Provider reply preserved in project mail; portal URL |
| USPhoneBook | Secondary lead, URL redirects to /removal per independent researchers | https://www.usphonebook.com/removal | https://databrokerfiles.com/usphonebook-opt-out |
| Whitepages | Provider previously acknowledged a privacy email request, not a completed removal | https://www.whitepages.com/privacy/consumer-rights | Provider reply preserved in project mail; privacy portal URL |

## Additional 11 source investigations (completes the two priority waves)

| Provider | Research status | Observed route / limitation | Primary evidence |
|---|---|---|---|
| PeopleSearchUSA | Provider route documented, agent explicitly supported | [Removal form](https://www.peoplesearchusa.org/api/helper/optOutLight/search?type=removal) demands signed authorization PDF for agent, and confirmation email | [Official removal form](https://www.peoplesearchusa.org/api/helper/optOutLight/search?type=removal) |
| PublicRecords.info | Provider route documented, case restrictions apply | Official [contact/privacy choices](https://www.publicrecords.info/contact-us) links dynamic record suppression portal; agent authorization may vary by state | [Official privacy notice](https://www.publicrecords.info/privacy-policy) |
| IDStrong | Independent lead, classification pending | [Opt-out portal candidate](https://members.idstrong.com/opt-out); IDStrong mostly sells identity monitoring, not necessarily standalone public profile listings | [IDStrong privacy](https://www.idstrong.com/privacy/), [2026 third party](https://www.serus.ai/data-brokers/idstrong/) |
| PeopleWin | Independent lead, partner mapping pending | [Spokeo opt-out](https://www.spokeo.com/optout) suggested for syndicated records; not verified as covering PeopleWin listings | [PeopleWin help](https://peoplewin.com/help), [independent guide](https://myprivacyagent.com/remove/peoplewin) |
| PrivateEye | Conflicting instructions, manual research | May redirect searches to PeopleFinders rather than host its own opt-out | [2026 research](https://www.recordinglaw.com/us-laws/data-privacy-laws/data-broker-opt-out/smaller-data-broker-sites-opt-out/) |
| Reunion | Stale linked route, manual research | [Reunion](https://www.reunion.com/) links its Do Not Sell control to MyLife's older /ccpa/index.pubview form, which may no longer work | [Official Reunion homepage](https://www.reunion.com/) |
| SearchQuarry | Conflicting third-party routes | [Members optout candidate](https://members.searchquarry.com/opt-out); distinguish member account removal and public listing suppression | [2026 third-party guide](https://www.encovert.com/opt-out/searchquarry) |
| 411.com | Whitepages-linked secondary route | [411 privacy](https://www.411.com/privacy) likely uses Whitepages suppression; confirm whether 411-specific listing IDs are included | [Guide](https://www.encovert.com/opt-out/411) |
| FastBackgroundCheck | Indexed official opt-out form; client got HTTP 403 | [Opt-out](https://www.fastbackgroundcheck.com/optout) appears on official site and official privacy notice; manual completion and agent policy pending | [Official optout](https://www.fastbackgroundcheck.com/optout), [privacy notice](https://www.fastbackgroundcheck.com/privacy) |
| PeopleSearchNow | Independent lead only | [Opt-out](https://www.peoplesearchnow.com/opt-out); direct route blocked in research session | [Guide](https://www.ghostvault.live/remove-from/peoplesearchnow) |
| USA People Search | Historical agency reference; current URL to verify | [Manage](https://www.usa-people-search.com/manage/); form inaccessible during current research | [Pennsylvania victim-services guide](https://www.pa.gov/content/dam/copapwp-pagov/en/pccd/documents/victim-services/documents/2023-stop-conference/digital_exhaust_guide-law_enforcement_partners_version_2.0_final.pdf) |

**Priority wave review:** 29 of 29 entries in waves 1 and 2 now have a recorded research finding; 235 wave-3 entries remain unresearched; 13 wave-3 entries have preliminary findings. These are preliminary source investigations, not 29 operational broker integrations or verified submissions. At initial review, 10 routes are documented in provider-published materials or provider correspondence, one is supported by a government record, and the remainder are third-party leads or require reconciliation. None were activated for customer coverage.

The records above contain research evidence but **do not** certify that a submitted customer request will be accepted. Only Spy Dialer's observed official form explicitly had an authorized-agent option in this research session; for all other providers authorized-agent processing needs separate confirmation.

## Wave 3 — first 13 additional investigations (2026-11-28)

These records were added to the admin-only `provider_optout_research` table. They are **research evidence only**, not new live managed-service integrations. No customer data or removal requests were submitted.

| Provider | Evidence class / research outcome | Proposed route and limitation |
|---|---|---|
| InfoPay | Official provider privacy policy; authorized agent explicitly permitted with possible written permission and identity check | https://www.infopay.com/privacy ; privacy@infopay.com |
| PropertyChecker | Provider-published privacy rights page; official form links to TrustArc | https://www.propertychecker.com/optout ; owner is InfoPay, Inc.; cross-brand suppression not assumed |
| RecordsFinder | Provider-published optout page; privacy and covered-person routes | https://recordsfinder.com/optout/ ; owner is InfoPay, Inc.; do not treat parent request as verified site-specific removal |
| StateRecords.org | Provider-published optout page and covered-person email route | https://staterecords.org/optout ; distinguish data-sale rights from actual public-record listing suppression |
| National Public Data (current domain) | Provider-published optout route, HTTP 403 in research session | https://nationalpublicdata.com/optout.html ; operator states it is **not** the 2024-breach operator |
| OurStates | Provider-published optout search-and-select form, network fetch timed out | https://ourstates.org/opt-out ; no live customer flow test |
| SearchBug | California DOJ registration describes route for protected individuals; direct form inaccessible | https://www.searchbug.com/ccpa.aspx ; https://oag.ca.gov/node/186690 |
| Names and Facts | Independent lead; provider page returned 403 | https://namesandfacts.com/do-not-sell-my-info ; needs direct verification |
| RealtyHop | Independent lead; official redaction form inaccessible to research client | https://www.realtyhop.com/redaction/property-record ; likely property-record redaction rather than global deletion |
| PhoneNumbers.org | Official state FAQ mentions data opt-out, but tested /optout URLs were 404 | No functional accepted removal endpoint yet verified |
| Alabama People Records | Independent state-network lead; opt-out returned 404 | https://alabamapeoplerecords.org/opt-out ; investigate separate network ownership |
| Alaska People Records | Independent state-network lead; opt-out returned 404 | https://alaskapeoplerecords.org/opt-out ; no working submission verified |
| Louisiana People Records | Independent state-network lead; opt-out returned 404 | https://louisianapeoplerecords.org/opt-out ; not the same site as Louisiana.StateRecords.org |

**Operational note:** The current research records demonstrate that InfoPay publishes an agent authorization policy and operates multiple distinct data sites. A single parent company does not demonstrate that one request removes records from its affiliates. Likewise, privacy links that only disable ad targeting are not proof of public listing deletion. All wave-3 `ready_for_customer_coverage` flags remain false.

## Required before enabling each site

1. Verify the domain and actual listing/search workflow with no mock or fabricated person data.
2. Confirm the **official, current** accepted route for public record suppression; distinguish from marketing cookie optouts or account deletion.
3. Identify what an authorized agent may submit, what a customer must do personally, and whether signed authorization must be presented.
4. Note CAPTCHA, human checks, email links, consent requirements, state-specific rights, profile URL handling and response timelines. Do not bypass anti-bot systems.
5. Record live form tests only with properly authorized real information; never submit customer data without permission or claim submissions were made during research.
6. Make a human decision about whether that website may be added to customer coverage, then implement a site-specific integration or manual procedure and test RLS, case task creation, evidence logs, status transitions and accurate disclosures.
7. Only then change the supported-site registry and communicate genuinely expanded coverage; avoid an automatic bulk insertion of the remaining 277 research rows.

Research queue statuses (`provider_research_catalog.review_status`) are separate from channel evidence stages (`provider_optout_research.channel_state`). A new admin evidence record never automatically flips a provider into the production registry or charges a customer.
