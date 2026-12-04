-- Staging provider onboarding. Public policy URLs are metadata only, never fetched by this code.
-- Current provider terms could not be retrieved; no real provider is approved.
begin;
create schema if not exists privacyducks_provider_review;
revoke all on schema privacyducks_provider_review from public, anon, authenticated;
create table if not exists privacyducks_provider_review.candidates (
 slug text primary key references public.supported_sites(slug),
 policy_url text not null,
 source_url text not null,
 evidence_level text not null check(evidence_level in ('historical_official_filing','secondary_reference')),
 reviewed_on date not null,
 approval_state text not null default 'pending' check(approval_state='pending'),
 automated_monitoring boolean not null default false check(not automated_monitoring),
 review_note text not null
);
alter table privacyducks_provider_review.candidates enable row level security;
revoke all on privacyducks_provider_review.candidates from public, anon, authenticated;
insert into public.supported_sites(slug,name,domain,search_url,optout_url,search_mode,optout_mode,integration_status,terms_reviewed,guide_steps)
values
('spokeo','Spokeo','spokeo.com','https://www.spokeo.com/','https://www.spokeo.com/optout','manual_only','guided','review_pending',false,
'["Review current provider terms and agent requirements","Obtain and verify customer authorization before any search","Use only the provider-approved route after approval","Require customer verification when necessary","Record confirmed evidence before assigning a monitoring date"]'::jsonb),
('whitepages','Whitepages','whitepages.com','https://www.whitepages.com/','https://www.whitepages.com/privacy/consumer-rights','manual_only','guided','review_pending',false,
'["Confirm current consumer rights and agent requirements","Obtain and verify customer authorization before any search","Confirm the matching listing using an approved method","Use the approved removal and verification process","Record confirmed evidence before assigning a monitoring date"]'::jsonb),
('beenverified','BeenVerified','beenverified.com','https://www.beenverified.com/','https://www.beenverified.com/app/optout/search','manual_only','guided','review_pending',false,
'["Confirm current privacy policy and agent proof requirements","Obtain and verify customer authorization before any search","Confirm the matching listing using an approved method","Use the approved removal and verification process","Record confirmed evidence before assigning a monitoring date"]'::jsonb)
on conflict(slug) do nothing;
insert into privacyducks_provider_review.candidates(slug,policy_url,source_url,evidence_level,reviewed_on,review_note) values
('spokeo','https://www.spokeo.com/privacy-policy','https://oag.ca.gov/node/186310','historical_official_filing','2026-12-03','California filing approved 2020-01-30 documents opt-out route; current terms and monitoring permission unverified.'),
('whitepages','https://www.whitepages.com/privacy/consumer-rights','https://databrokertracker.com/opt-out/whitepages/','secondary_reference','2026-12-03','Current secondary reference identifies consumer rights page; direct policy access failed. Agent requirements and monitoring permission unverified.'),
('beenverified','https://www.beenverified.com/privacy/','https://databrokertracker.com/opt-out/beenverified/','secondary_reference','2026-12-03','Secondary reference identifies agent request routes; policy URL and opt-out form must be verified directly. No automated monitoring permission established.')
on conflict(slug) do nothing;
-- Fail-closed private routing interface for the monitoring review pipeline.
-- No customer identifiers, external calls, task writes, or approval switches.
create or replace function privacyducks_provider_review.monitoring_route(p_slug text) returns jsonb
language sql stable security invoker set search_path='' as $$
select coalesce(
 (select jsonb_build_object('provider',s.slug,'state','review_required','dispatch_allowed',false,
 'external_requests',0,'search_mode',s.search_mode,'optout_mode',s.optout_mode,
 'policy_url',c.policy_url,'source_url',c.source_url,'evidence_level',c.evidence_level,
 'reason',c.review_note,'next_action','Confirm current terms, authorized-agent process and permitted monitoring method')
 from public.supported_sites s join privacyducks_provider_review.candidates c using(slug) where s.slug=p_slug),
 jsonb_build_object('state','unknown_provider','dispatch_allowed',false,'external_requests',0))
$$;
revoke all on function privacyducks_provider_review.monitoring_route(text) from public, anon, authenticated;
commit;
