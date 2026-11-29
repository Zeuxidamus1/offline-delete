# Privacyducks | Managed-service product direction
Decision date: 2026-11-29. Internal roadmap; the prices and website counts below are **proposals, not paid product entitlements**.

## Product principle

**Privacyducks is a personalized, done-for-you privacy removal service, not a do-it-yourself scanning tool.** Customers provide their information once, authorize a defined service scope and then review actual request status. Privacyducks researches the relevant providers, identifies records where necessary, submits only through verified and permitted channels, follows up and verifies outcomes. The customer acts only where the provider requires their direct identity or email verification.

Existing self-service indexed search is a beta tool and must not be a prerequisite for a managed case. The public dashboard and navigation should foreground **My Removal Cases**, not a Start Scan button. Do not market search-index matches as confirmed identity matches or imply 100% coverage.

## Proposed initial launch catalog (pricing still subject to validation)

| Package | Proposed price | Target scope | Cadence | Status |
|---|---:|---:|---|---|
| Basic Cleanup | $24.99 once | Up to 10 named priority people-search providers | One campaign with defined follow-up window | Prelaunch |
| Privacyducks Plus | $8.99/month | Up to 35 named providers | Recurring service; interval and allowed repeat removals need operational validation | Development |
| Essential | $4.99/month | Up to 20 named providers | Less frequent rechecks than Plus or Premium; exact terms TBD | Later |
| Complete | $12.99/month | Up to 50 named providers | Recurring service; intervals and case limits TBD | Later |
| Premium Protection | $19.99/month | Up to 50 named providers + prioritized manual assistance | Monthly rechecks and reappearance handling, subject to defined limits | Later |

Prices are **not displayed as available for purchase**, and no subscription functionality is activated by this document. The public launch page currently illustrates the two likely launch products as coming soon.

The candidate top 10 for operational validation follow the current provider priority order, not guaranteed new coverage: TruePeopleSearch, FastPeopleSearch, USPhoneBook, FamilyTreeNow, That's Them, SearchPeopleFree, AdvancedBackgroundChecks, CyberBackgroundChecks, Nuwber and Whitepages. **Final coverage roster must be approved by verified per-provider workflow, pricing unit economics and legal terms, not by inclusion in the registry.** A provider count measures websites reviewed/serviced, not removal success.

## Customer journey

1. Customer sees pricing, eligibility, delivery boundaries, refund terms and clear monthly or one-time billing before checkout.
2. Customer creates an account, enters only data necessary for the purchased service, and signs a specific, revocable authorization.
3. Following confirmed payment, the system creates the selected package's provider tasks. **A customer's own scan is never required.**
4. Automated evidence gathering prepares a candidate where supported. A customer name appearing in a search snippet alone is not sufficient proof of identity.
5. Staff or an approved automated process verifies allowed submission channel and authority, checks if a particular listing URL is required, and submits through accepted forms or approved email channels. No credential sharing, CAPTCHAs bypass, or unauthorized impersonation.
6. Provider receipts and customer-required actions are recorded. The customer sees separate states for *researching*, *ready*, *submitted*, *awaiting provider*, *needs your verification*, *unable to process*, and *verified removed*. No fake cases or results.
7. Follow-ups and rechecks happen on the purchased service cadence. "Verified removed" requires an independent record check or trustworthy provider confirmation, not merely sending a request.

## Operational guardrails

- Do not enable new payments by default. The current backend implements a legacy fixed 22-site / $25 campaign; it is **not** yet compatible with the proposed 10/35/50-provider package tiers. It must be migrated and regression tested before enabling charges.
- The customer must never be forced to locate their own records or complete a self-service scan as an enrollment requirement.
- No active provider count should include research-only entries without a tested accepted workflow.
- Automated outbound email requires provider-approved address and authorized-agent policy. The database and worker currently require explicit verified evidence; leave delivery off until all conditions are met.
- Respect customer authorization revocation, provider verification requirements, suppression limitations, and data retention/deletion requests.
- Define what happens when a provider refuses removal, requires customer action, changes form, or cannot be reached. Do not promise guaranteed removal.
- Measure true cost per customer: payment costs, manual minutes per provider, recheck frequency, mail infrastructure and support. Validate $4.99 before publishing a high-labor recurring service.
- Public marketing must distinguish **planned** coverage from **operational** coverage.

## Recommended build sequence

**Phase 1 — Managed UX**: Homepage explains done-for-you. Customer dashboard prioritizes My Cases. Optional self-service scan is nested in advanced tools. Pricing is labeled prelaunch. No checkout activation.

**Phase 2 — Fulfillment-ready 10**: Establish and test 10 accepted provider routes, agent/authorization requirements, evidence logs, actual case status updates, follow-up windows and support/refund process. Move existing 22-site fixed backend to an explicit 10-provider package snapshot with idempotent task generation.

**Phase 3 — Billing**: Build and verify one-time checkout, payment lifecycle, receipts and refunds under the new package, including revocation and no duplicate charges. Only then activate Basic Cleanup.

**Phase 4 — Scale**: Expand provider roster and operationally validate 35-provider recurring subscription, renewal cancellation, pausing, retry behavior, customer notices and legitimate periodic work. Launch Plus when unit economics and quality are demonstrated.

**Phase 5 — Additional tiers**: Roll out Essential/Complete/Premium only after source rosters, cadences and manual-work ceilings are defined and tested.

## Acceptance requirements

- A non-admin signed-in customer can complete the future intake process without running a scan.
- An admin can clearly see authorization, package, provider workflow, request evidence, next due date and customer action.
- No charge occurs while prelaunch. No automatic email goes to a speculative address.
- Legacy customer case history and older self-service scan records are preserved; no fake sample case is created.
- Every public pricing statement is transparent about whether the package is actually available and what its provider limits represent.
