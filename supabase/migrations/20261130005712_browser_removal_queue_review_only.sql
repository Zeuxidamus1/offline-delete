-- Applied to Supabase project plapeurvvjezzdeoyxmu as
-- migration 20261130005712_browser_removal_queue_review_only.
-- Additive, review-only. No jobs are seeded; no customer data, billing,
-- provider submissions or worker runtime are modified.
create unique index if not exists subscription_site_tasks_id_case_owner_key
 on public.subscription_site_tasks(id,case_id,user_id);
create unique index if not exists privacy_findings_id_owner_key
 on public.privacy_findings(id,user_id);

create table if not exists public.subscription_browser_jobs (
 id uuid primary key default gen_random_uuid(),
 task_id uuid not null,
 case_id uuid not null,
 user_id uuid not null,
 finding_id uuid not null,
 site_slug text not null references public.supported_sites(slug),
 status text not null default 'review_pending'
  check(status in ('review_pending','approved_to_prepare','needs_operator',
    'prepared_not_submitted','blocked','cancelled')),
 requested_by uuid not null references public.case_administrators(user_id),
 reviewed_by uuid references public.case_administrators(user_id),
 reviewed_at timestamptz,
 approved_at timestamptz,
 reason_code text not null default 'awaiting_provider_review'
  check(char_length(reason_code) between 3 and 80 and reason_code ~ '^[a-z0-9_]+$'),
 prepared_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint subscription_browser_jobs_task_owner_fkey
  foreign key(task_id,case_id,user_id)
  references public.subscription_site_tasks(id,case_id,user_id) on delete cascade,
 constraint subscription_browser_jobs_finding_owner_fkey
  foreign key(finding_id,user_id)
  references public.privacy_findings(id,user_id) on delete cascade,
 constraint subscription_browser_jobs_one_per_task unique(task_id),
 constraint subscription_browser_jobs_approval_check
  check(status not in ('approved_to_prepare','prepared_not_submitted') or
    (reviewed_by is not null and approved_at is not null)),
 constraint subscription_browser_jobs_prep_check
  check(status <> 'prepared_not_submitted' or prepared_at is not null)
);
create index if not exists subscription_browser_jobs_status_created_idx
 on public.subscription_browser_jobs(status,created_at);
create index if not exists subscription_browser_jobs_owner_idx
 on public.subscription_browser_jobs(user_id,created_at desc);

create table if not exists public.subscription_browser_job_events (
 id bigint generated always as identity primary key,
 job_id uuid not null references public.subscription_browser_jobs(id) on delete cascade,
 previous_status text,
 current_status text not null,
 reason_code text not null check(char_length(reason_code) between 3 and 80),
 actor_id uuid not null references public.case_administrators(user_id),
 created_at timestamptz not null default now()
);
create index if not exists subscription_browser_job_events_job_idx
 on public.subscription_browser_job_events(job_id,created_at desc);

alter table public.subscription_browser_jobs enable row level security;
alter table public.subscription_browser_job_events enable row level security;
revoke all privileges on public.subscription_browser_jobs from public, anon, authenticated;
revoke all privileges on public.subscription_browser_job_events from public, anon, authenticated;
revoke all privileges on sequence public.subscription_browser_job_events_id_seq from public, anon, authenticated;
grant select,insert,update,delete on public.subscription_browser_jobs to service_role;
grant select,insert on public.subscription_browser_job_events to service_role;
grant usage,select on sequence public.subscription_browser_job_events_id_seq to service_role;

create or replace function public.subscription_browser_job_audit_trigger()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
 if tg_op = 'INSERT' or old.status is distinct from new.status then
  insert into public.subscription_browser_job_events
   (job_id,previous_status,current_status,reason_code,actor_id)
  values (new.id,
    case when tg_op = 'INSERT' then null else old.status end,
    new.status,new.reason_code,coalesce(new.reviewed_by,new.requested_by));
 end if;
 return new;
end; $$;
revoke all on function public.subscription_browser_job_audit_trigger() from public, anon, authenticated;
drop trigger if exists subscription_browser_job_audit on public.subscription_browser_jobs;
create trigger subscription_browser_job_audit
 after insert or update of status on public.subscription_browser_jobs
 for each row execute function public.subscription_browser_job_audit_trigger();

comment on table public.subscription_browser_jobs is
 'Private review-only subscription browser preparation queue. Never means provider submitted or removed.';
comment on table public.subscription_browser_job_events is
 'Private no-PII review state history; accessible only to the service role.';
