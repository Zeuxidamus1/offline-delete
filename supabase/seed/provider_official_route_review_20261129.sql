-- Provider-owned opt-out research verified on 2026-11-29.
-- This does not approve any customer coverage or send any submission.
BEGIN;

UPDATE public.supported_sites SET optout_url='https://www.idcrawl.com/remove-my-information'
WHERE slug='idcrawl' AND integration_status='review_pending';
UPDATE public.supported_sites SET optout_url='https://www.locatefamily.com/removal.html'
WHERE slug='locatefamily' AND integration_status='review_pending';

UPDATE public.provider_submission_audit SET
 evidence_url='https://www.idcrawl.com/privacy',
 evidence_type='provider_policy',
 authorized_agent_status='conditional_policy',
 reviewed_at=now(),
 updated_at=now(),
 review_notes=trim(both ' ' from concat_ws(' | ',nullif(review_notes,''),
  '2026-11-29 first party policy: IDCrawl provides a profile URL + email confirmation removal form, and recognizes authorized agents where law permits with possible proof. Terms prohibit automated site access. Do not send requests until legitimate agent authority, consent verification and manual workflow are checked.'))
WHERE site_slug='idcrawl';

UPDATE public.removal_channel_registry SET
 accepted_channel='form',
 submission_url='https://www.idcrawl.com/remove-my-information',
 reviewed_at=now(),
 updated_at=now(),
 review_notes='Official form confirmed 2026-11-29. Exact IDCrawl listing URL and a verification email link are required. Authorized agents permitted where law allows, but terms prohibit automated access; approval remains pending and auto delivery disabled.'
WHERE site_slug='idcrawl';

UPDATE public.provider_submission_audit SET
 evidence_url='https://www.locatefamily.com/removal.html',
 evidence_type='provider_policy',
 reviewed_at=now(),
 updated_at=now(),
 review_notes=trim(both ' ' from concat_ws(' | ',nullif(review_notes,''),
  '2026-11-29 first party removal page: use gray trash icon beside listing; alternate route when no trash icon. Official agent permission remains unverified. Consumer verification may be needed; no automated submission.'))
WHERE site_slug='locatefamily';

UPDATE public.removal_channel_registry SET
 accepted_channel='form',
 submission_url='https://www.locatefamily.com/removal.html',
 reviewed_at=now(),
 updated_at=now(),
 review_notes='First party removal instructions checked 2026-11-29. Use per-listing trash icon; use alternate form only where site directs. Agent submissions have not been confirmed; do not automate.'
WHERE site_slug='locatefamily';

UPDATE public.provider_optout_research SET
 channel_state='official_route_documented',
 method='web_form',
 optout_candidate_url='https://www.peoplesearchusa.org/api/helper/optOutLight/search?type=removal',
 evidence_url='https://www.peoplesearchusa.org/api/helper/optOutLight/search?type=removal',
 evidence_basis='provider_page',
 agent_support='explicit',
 customer_verification='Authorized agent must attach consumer signed permission PDF, max 10 MB; full date of birth, location details and email confirmation are required. Business workflow for legally valid signed PDF not yet available.',
 research_notes='2026-11-29 first-party removal page explicitly supports authorized-agent requests. Record removal is different from Do Not Sell. Case remains not approved for service fulfillment pending signed PDF handling and terms/legal review.',
 researched_at=now(),ready_for_customer_coverage=false,updated_at=now()
 WHERE source_row=286;

UPDATE public.provider_optout_research SET
 channel_state='official_route_documented',
 method='web_form',
 optout_candidate_url='https://www.spydialer.com/optout',
 evidence_url='https://www.spydialer.com/optout',
 evidence_basis='provider_page',
 agent_support='explicit',
 customer_verification='Separate authorized-agent and record-subject fields; email link and CAPTCHA; possible signed authorization and direct consumer verification.',
 research_notes='2026-11-29 official Spy Dialer opt-out form accepts authorized agents and describes removal after processing. No completed opt-out, no automation permission; remain under manual operational review.',
 researched_at=now(),ready_for_customer_coverage=false,updated_at=now()
 WHERE source_row=350;

UPDATE public.provider_optout_research SET
 channel_state='official_route_documented',
 method='web_form',
 optout_candidate_url='https://www.publicrecords.info/contact-us',
 evidence_url='https://www.publicrecords.info/contact-us',
 evidence_basis='provider_page',
 agent_support='needs_customer_confirmation',
 customer_verification='Official page provides Remove My Info portal and a separate authorized-agent privacy rights request. Subject identity checks and written agent authorization may be required; direct portal URL is dynamic.',
 research_notes='2026-11-29 first-party contact page identifies a dedicated record removal path distinct from marketing opt-out. Contact form is not proof of listing removal. California privacy notice requires evidence of agent authority. No customer coverage approval.',
 researched_at=now(),ready_for_customer_coverage=false,updated_at=now()
 WHERE source_row=303;

COMMIT;