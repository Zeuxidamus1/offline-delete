-- STAGING ONLY. Separate named operator access; never grant the fictional customer admin rights.
create table public.staging_named_operators(
 user_id uuid primary key references auth.users(id) on delete cascade,
 enabled boolean not null default false,
 enrolled_at timestamptz not null default now()
);
create table public.staging_named_operator_events(
 request_id uuid primary key references public.staging_operator_audit(request_id) on delete restrict,
 operator_id uuid not null references auth.users(id) on delete restrict,
 recorded_at timestamptz not null default now()
);
alter table public.staging_named_operators enable row level security;
alter table public.staging_named_operator_events enable row level security;
revoke all on public.staging_named_operators,public.staging_named_operator_events from public,anon,authenticated;
grant select on public.staging_named_operators to service_role;
grant select,insert on public.staging_named_operator_events to service_role;
create function public.staging_named_operator_allowed(p_operator uuid)
returns boolean language sql stable security invoker set search_path='' as $$
select exists(select 1 from public.staging_named_operators o where o.user_id=p_operator and o.enabled)
 and not exists(select 1 from public.staging_phase2_allowed_users u where u.user_id=p_operator);
$$;
create function public.staging_named_control_action(p_operator uuid,p_request uuid,p_action text,p_target uuid,p_expected text,p_message text default '')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r jsonb; actor uuid;
begin
 -- Verified MFA session is an Edge Function precondition; the DB separately enforces current allowlist.
 perform pg_catalog.pg_advisory_xact_lock(71928,1);
 if not public.staging_named_operator_allowed(p_operator) then raise exception 'Named operator required';end if;
 select operator_id into actor from public.staging_named_operator_events where request_id=p_request;
 if exists(select 1 from public.staging_operator_audit where request_id=p_request) and actor is distinct from p_operator then raise exception 'Request belongs to another operator';end if;
 r:=public.staging_control_action(p_request,p_action,p_target,p_expected,p_message);
 insert into public.staging_named_operator_events(request_id,operator_id) values(p_request,p_operator) on conflict(request_id) do nothing;
 return r;
end;$$;
revoke all on function public.staging_named_operator_allowed(uuid),public.staging_named_control_action(uuid,uuid,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.staging_named_operator_allowed(uuid),public.staging_named_control_action(uuid,uuid,text,uuid,text,text) to service_role;
