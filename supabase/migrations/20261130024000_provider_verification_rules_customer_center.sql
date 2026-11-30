-- PrivacyDucks Phase 3A: provider verification rules and customer readiness tracking.
-- No live provider activity, SMS delivery, browser session handoff, billing or customer seed rows.
create table if not exists public.provider_verification_rules(
 site_slug text primary key references public.supported_sites(slug),
 rule_status text not null default 'needs_review'
  check(rule_status in ('needs_review','reviewed','blocked')),
 methods text[] not null default array[]::text[]
  check(methods <@ array['agent_email','customer_email','sms','captcha','identity','phone_call','other']::text[]),
 agent_policy text not null default 'unknown'
  check(agent_policy in ('unknown','permitted','conditional','not_permitted')),
 retry_policy text not null default 'unknown'
  check(retry_policy in ('unknown','permitted','human_review','prohibited')),
 session_handoff text not null default 'unknown'
  check(session_handoff in ('unknown','permitted','prohibited')),
 deadline_minutes integer check(deadline_minutes between 1 and 43200),
 official_url text not null,
 reference_url text,
 verified_by uuid references public.case_administrators(user_id),
 reviewed_at timestamptz,
 version integer not null default 1 check(version between 1 and 1000000),
 updated_at timestamptz not null default now(),
 check ((rule_status <> 'reviewed') or
        (reviewed_at is not null and verified_by is not null and cardinality(methods)>0 and reference_url is not null)),
 check ((rule_status='reviewed') = (reviewed_at is not null)),
 check ((rule_status='reviewed') = (verified_by is not null))
);
insert into public.provider_verification_rules(site_slug,official_url)
select slug,optout_url from public.supported_sites
where slug in ('spydialer','whitepages','truepeoplesearch','fastpeoplesearch',
'familytreenow','nuwber','usphonebook','thatsthem','idcrawl','locatefamily')
on conflict (site_slug) do nothing;
create table if not exists public.customer_verification_actions(
 id uuid primary key default gen_random_uuid(),
 job_id uuid not null unique references public.subscription_browser_jobs(id) on delete restrict,
 user_id uuid not null references auth.users(id) on delete restrict,
 site_slug text not null references public.provider_verification_rules(site_slug),
 verification_method text not null
  check(verification_method in ('agent_email','customer_email','sms','captcha','identity','phone_call','other')),
 state text not null default 'awaiting_customer'
  check(state in ('awaiting_customer','ready_for_operator','postponed','expired','closed')),
 version integer not null default 1 check(version between 1 and 1000000),
 requested_by uuid not null references public.case_administrators(user_id),
 last_actor_id uuid not null references auth.users(id),
 requested_at timestamptz not null default now(),
 ready_at timestamptz,
 updated_at timestamptz not null default now(),
 -- Deadline remains NULL until a provider actually issues an expiring challenge.
 provider_deadline_at timestamptz,
 check ((state='ready_for_operator' and ready_at is not null) or
        (state <> 'ready_for_operator'))
);
create index if not exists customer_verification_actions_user_created_idx
 on public.customer_verification_actions(user_id,requested_at desc);
create table if not exists public.customer_verification_action_events(
 id bigint generated always as identity primary key,
 action_id uuid not null references public.customer_verification_actions(id) on delete restrict,
 state text not null,
 version integer not null,
 actor_id uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
create index if not exists customer_verification_action_events_action_idx
 on public.customer_verification_action_events(action_id,created_at desc);
alter table public.provider_verification_rules enable row level security;
alter table public.customer_verification_actions enable row level security;
alter table public.customer_verification_action_events enable row level security;
revoke all on public.provider_verification_rules from public,anon,authenticated;
revoke all on public.customer_verification_actions from public,anon,authenticated;
revoke all on public.customer_verification_action_events from public,anon,authenticated;
revoke all on sequence public.customer_verification_action_events_id_seq from public,anon,authenticated;
grant select,insert,update on public.provider_verification_rules to service_role;
grant select,insert,update on public.customer_verification_actions to service_role;
grant select,insert on public.customer_verification_action_events to service_role;
grant usage,select on sequence public.customer_verification_action_events_id_seq to service_role;
create or replace function public.record_customer_verification_action_change()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' or old.version is distinct from new.version then
  insert into public.customer_verification_action_events(action_id,state,version,actor_id)
  values(new.id,new.state,new.version,new.last_actor_id);
 end if;
 return new;
end;$$;
revoke all on function public.record_customer_verification_action_change()
 from public,anon,authenticated;
drop trigger if exists customer_verification_action_changed on public.customer_verification_actions;
create trigger customer_verification_action_changed
 after insert or update of version on public.customer_verification_actions
 for each row execute function public.record_customer_verification_action_change();
comment on table public.provider_verification_rules is
 'Private reviewed provider verification facts. A reviewed rule alone never grants automated provider submission.';
comment on table public.customer_verification_actions is
 'Authorized human readiness requests. No OTP, email links, personal identifiers beyond existing case association, or sessions. Customer ready does NOT trigger a provider challenge.';
comment on table public.customer_verification_action_events is
 'Customer readiness status audit only. No codes, tokens, messages or provider outcomes.';
