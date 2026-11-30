-- PrivacyDucks Phase 3B: customer dashboard follow-up and verified provider challenge timing.
-- No customer rows inserted; no messages, codes, links, jobs, schedules or provider calls.
alter table public.customer_verification_actions
 add column if not exists dashboard_followup_at timestamptz,
 add column if not exists provider_challenge_started_at timestamptz;
alter table public.customer_verification_actions
 add constraint customer_verification_challenge_timestamps_pair
 check ((provider_challenge_started_at is null) = (provider_deadline_at is null));
create index if not exists customer_verification_followup_lookup
 on public.customer_verification_actions(dashboard_followup_at)
 where state='postponed' and dashboard_followup_at is not null;
create index if not exists customer_verification_challenge_deadline_lookup
 on public.customer_verification_actions(provider_deadline_at)
 where provider_deadline_at is not null;
comment on column public.customer_verification_actions.dashboard_followup_at is
 'Dashboard-only suggested check-in date. NOT an email/SMS reminder and NOT a notification queue.';
comment on column public.customer_verification_actions.provider_challenge_started_at is
 'Human-verified provider challenge issue time. No code, token, link, or email body retained.';
comment on column public.customer_verification_actions.provider_deadline_at is
 'Estimated deadline based on a real human-attested provider challenge and manually reviewed provider rule, never the signup time.';
