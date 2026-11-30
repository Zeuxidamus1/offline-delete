-- Applied in Supabase as migration 20261130011711
-- Private human-verification checkpoints, no customer data migration or seed rows.
create table if not exists public.subscription_operator_reviews (
 job_id uuid primary key references public.subscription_browser_jobs(id) on delete cascade,
 stage text not null default 'human_challenge'
   check (stage in ('human_challenge','agent_email_link','customer_identity',
     'final_submission_review','manual_followup','on_hold')),
 state text not null default 'needs_operator'
   check (state in ('needs_operator','waiting_customer','waiting_provider',
     'reviewed_manual_step','blocked')),
 version integer not null default 1 check (version between 1 and 1000000),
 created_by uuid not null references public.case_administrators(user_id),
 updated_by uuid not null references public.case_administrators(user_id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.subscription_operator_review_events (
 id bigint generated always as identity primary key,
 job_id uuid not null references public.subscription_browser_jobs(id) on delete cascade,
 stage text not null,
 state text not null,
 version integer not null,
 actor_id uuid not null references public.case_administrators(user_id),
 recorded_at timestamptz not null default now()
);
create index if not exists subscription_operator_review_events_job_created_idx
 on public.subscription_operator_review_events (job_id,recorded_at desc);
alter table public.subscription_operator_reviews enable row level security;
alter table public.subscription_operator_review_events enable row level security;
revoke all on public.subscription_operator_reviews from public,anon,authenticated;
revoke all on public.subscription_operator_review_events from public,anon,authenticated;
revoke all on sequence public.subscription_operator_review_events_id_seq from public,anon,authenticated;
grant select,insert,update on public.subscription_operator_reviews to service_role;
grant select,insert on public.subscription_operator_review_events to service_role;
grant usage,select on sequence public.subscription_operator_review_events_id_seq to service_role;
create or replace function public.log_subscription_operator_review_event()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' or old.version is distinct from new.version then
  insert into public.subscription_operator_review_events
    (job_id,stage,state,version,actor_id)
  values(new.job_id,new.stage,new.state,new.version,new.updated_by);
 end if;
 return new;
end; $$;
revoke all on function public.log_subscription_operator_review_event()
 from public,anon,authenticated;
drop trigger if exists subscription_operator_review_change on public.subscription_operator_reviews;
create trigger subscription_operator_review_change
 after insert or update of version on public.subscription_operator_reviews
 for each row execute function public.log_subscription_operator_review_event();
comment on table public.subscription_operator_reviews is
 'Admin-only, internal human verification checkpoint. Never evidence of provider submission or deletion.';
comment on table public.subscription_operator_review_events is
 'Immutable status-only review audit. No name, email, identity documents, tokens or notes.';