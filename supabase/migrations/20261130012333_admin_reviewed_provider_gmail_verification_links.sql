-- Deployed 20261130012333: private agent mailbox verification tracking.
-- Empty tables and immutable audit states; no messages, links, tokens or identities stored.
create table if not exists public.subscription_provider_verification_mail (
 id uuid primary key default gen_random_uuid(),
 gmail_message_id text not null unique check (gmail_message_id ~ '^[A-Za-z0-9_-]{8,64}$'),
 job_id uuid not null references public.subscription_browser_jobs(id) on delete cascade,
 site_slug text not null default 'spydialer' check (site_slug='spydialer'),
 mailbox_email text not null default 'support@privacyducks.com'
  check (mailbox_email='support@privacyducks.com'),
 received_at timestamptz not null,
 state text not null default 'linked_pending_human'
  check (state in ('linked_pending_human','waiting_for_customer','operator_reviewed','expired','blocked')),
 version integer not null default 1 check (version between 1 and 1000000),
 created_by uuid not null references public.case_administrators(user_id),
 updated_by uuid not null references public.case_administrators(user_id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists subscription_provider_verification_mail_job_idx
 on public.subscription_provider_verification_mail(job_id,updated_at desc);
create table if not exists public.subscription_provider_verification_mail_events (
 id bigint generated always as identity primary key,
 verification_id uuid not null
  references public.subscription_provider_verification_mail(id) on delete cascade,
 job_id uuid not null references public.subscription_browser_jobs(id) on delete cascade,
 state text not null,
 version integer not null,
 actor_id uuid not null references public.case_administrators(user_id),
 created_at timestamptz not null default now()
);
create index if not exists subscription_provider_verification_mail_events_job_idx
 on public.subscription_provider_verification_mail_events(job_id,created_at desc);
alter table public.subscription_provider_verification_mail enable row level security;
alter table public.subscription_provider_verification_mail_events enable row level security;
revoke all on public.subscription_provider_verification_mail from public,anon,authenticated;
revoke all on public.subscription_provider_verification_mail_events from public,anon,authenticated;
revoke all on sequence public.subscription_provider_verification_mail_events_id_seq from public,anon,authenticated;
grant select,insert,update on public.subscription_provider_verification_mail to service_role;
grant select,insert on public.subscription_provider_verification_mail_events to service_role;
grant usage,select on sequence public.subscription_provider_verification_mail_events_id_seq to service_role;
create or replace function public.audit_subscription_provider_verification_mail()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' or old.version is distinct from new.version then
  insert into public.subscription_provider_verification_mail_events
    (verification_id,job_id,state,version,actor_id)
  values (new.id,new.job_id,new.state,new.version,new.updated_by);
 end if;
 return new;
end; $$;
revoke all on function public.audit_subscription_provider_verification_mail()
 from public,anon,authenticated;
drop trigger if exists subscription_provider_verification_mail_changed
 on public.subscription_provider_verification_mail;
create trigger subscription_provider_verification_mail_changed
 after insert or update of version on public.subscription_provider_verification_mail
 for each row execute function public.audit_subscription_provider_verification_mail();
comment on table public.subscription_provider_verification_mail is
 'Private association of Gmail metadata ID with authorized operator review. Never evidence of a submitted removal request.';
comment on table public.subscription_provider_verification_mail_events is
 'Status audit only: no Gmail body, link, code, customer details or provider token.';