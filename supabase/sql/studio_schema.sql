-- Isolated, additive staging schema. No legacy tables, roles, data or functions changed.
-- Apply to a dedicated test project or the existing staging project only.
begin;
create table public.studio_access (
 user_id uuid primary key references auth.users(id) on delete cascade,
 role text not null check(role in ('customer','admin')),
 created_at timestamptz not null default now()
);
create table public.studio_config (
 id boolean primary key default true check(id),
 pricing jsonb not null,
 updated_at timestamptz not null default now()
);
insert into public.studio_config(id,pricing) values(true,'{"development":49900,"maintenance":1999,"minutes":15,"revisionRounds":2,"extraPage":9000,"extraRevision":4000,"extraMinutes":2000,"redesign":24900,"logo":7500,"booking":9900,"email":4900,"integration":9900}');
create table public.studio_projects (
 id uuid primary key,
 owner_id uuid not null references auth.users(id),
 payload jsonb not null,
 version bigint not null default 0 check(version>=0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(payload->>'id'=id::text and payload->>'userId'=owner_id::text)
);
create index studio_projects_owner_idx on public.studio_projects(owner_id);
create table public.studio_inquiries(id uuid primary key default gen_random_uuid(),name text not null,email text not null,message text not null,created_at timestamptz not null default now());
create table public.studio_checkout_attempts(
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references public.studio_projects(id),
 kind text not null check(kind in ('deposit','balance','maintenance','quote')),
 quote_id uuid,
 amount_cents integer not null check(amount_cents>0),
 status text not null default 'creating' check(status in ('creating','open','paid','expired','failed')),
 stripe_session_id text unique,
 created_at timestamptz not null default now(),
 check((kind='quote')=(quote_id is not null))
);
create unique index studio_one_open_attempt on public.studio_checkout_attempts(project_id,kind,coalesce(quote_id,'00000000-0000-0000-0000-000000000000'::uuid)) where status in ('creating','open');
create table public.studio_billing_events(event_id text primary key,project_id uuid references public.studio_projects(id),event_type text not null,created_at timestamptz not null default now());
create table public.studio_notification_outbox(
 id bigint generated always as identity primary key,
 project_id uuid references public.studio_projects(id),
 dedupe_key text not null unique,
 kind text not null,
 status text not null default 'pending' check(status in ('pending','sent','failed')),
 created_at timestamptz not null default now()
);
create table public.studio_rate_limits(rate_key text primary key,window_start timestamptz not null default now(),hits integer not null default 1);
-- Serialized rate counters, callable only by server role. No definer privileges.
create function public.studio_rate_limit(p_key text,p_max integer,p_seconds integer) returns boolean
language plpgsql security invoker set search_path='' as $$
declare n integer; begin
 insert into public.studio_rate_limits(rate_key,window_start,hits) values(p_key,now(),1)
 on conflict(rate_key) do update set
 window_start=case when public.studio_rate_limits.window_start<now()-make_interval(secs=>p_seconds) then now() else public.studio_rate_limits.window_start end,
 hits=case when public.studio_rate_limits.window_start<now()-make_interval(secs=>p_seconds) then 1 else public.studio_rate_limits.hits+1 end
 returning hits into n;
 return n<=p_max;
end $$;
-- Atomically persist a verified billing event, state transition, checkout status and outbox.
create function public.studio_record_event(p_event text,p_type text,p_project uuid,p_version bigint,p_payload jsonb,p_attempt uuid default null,p_attempt_status text default null) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.studio_billing_events where event_id=p_event) then return true; end if;
 update public.studio_projects set payload=p_payload, version=version+1,updated_at=now()
 where id=p_project and version=p_version;
 if not found then return false; end if;
 insert into public.studio_billing_events(event_id,project_id,event_type) values(p_event,p_project,p_type) on conflict do nothing;
 if p_attempt is not null then
  update public.studio_checkout_attempts set status=p_attempt_status where id=p_attempt and project_id=p_project;
  if not found then raise exception 'Invalid checkout attempt'; end if;
 end if;
 insert into public.studio_notification_outbox(project_id,dedupe_key,kind) values(p_project,p_event,p_type) on conflict do nothing;
 return true;
end $$;
-- Service-only data: all browser roles denied by RLS and explicit grants.
alter table public.studio_access enable row level security;
alter table public.studio_config enable row level security;
alter table public.studio_projects enable row level security;
alter table public.studio_inquiries enable row level security;
alter table public.studio_checkout_attempts enable row level security;
alter table public.studio_billing_events enable row level security;
alter table public.studio_notification_outbox enable row level security;
alter table public.studio_rate_limits enable row level security;
revoke all on public.studio_access,public.studio_config,public.studio_projects,public.studio_inquiries,public.studio_checkout_attempts,public.studio_billing_events,public.studio_notification_outbox,public.studio_rate_limits from public,anon,authenticated;
grant select,insert,update,delete on public.studio_access,public.studio_config,public.studio_projects,public.studio_inquiries,public.studio_checkout_attempts,public.studio_billing_events,public.studio_notification_outbox,public.studio_rate_limits to service_role;
grant usage,select on sequence public.studio_notification_outbox_id_seq to service_role;
revoke all on function public.studio_rate_limit(text,integer,integer) from public,anon,authenticated;
grant execute on function public.studio_rate_limit(text,integer,integer) to service_role;
revoke all on function public.studio_record_event(text,text,uuid,bigint,jsonb,uuid,text) from public,anon,authenticated;
grant execute on function public.studio_record_event(text,text,uuid,bigint,jsonb,uuid,text) to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('studio-private','studio-private',false,1000000,array['image/png','image/jpeg','image/webp','application/pdf']);
-- No client storage policies: upload and signed download exclusively via studio-api after ownership checks.
commit;
