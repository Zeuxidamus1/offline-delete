-- DRAFT: not a migration. Apply only after isolated fixture tests.
-- Browser roles get no direct access; authenticated Edge endpoint checks
-- ownership and operator membership before any service-role query.
create table public.support_tickets (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 legacy_case_id uuid references public.removal_cases(id) on delete set null,
 subscription_case_id uuid references public.subscription_cases(id) on delete set null,
 category text not null check(category in ('account','billing','removal','verification','other')),
 subject text not null check(char_length(subject) between 3 and 120),
 message text not null check(char_length(message) between 5 and 2000),
 status text not null default 'open' check(status in ('open','waiting_customer','closed')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (num_nonnulls(legacy_case_id,subscription_case_id)<=1)
);
create index support_tickets_user_created_idx on public.support_tickets(user_id,created_at desc);
create index support_tickets_status_created_idx on public.support_tickets(status,created_at);
alter table public.support_tickets enable row level security;
revoke all on public.support_tickets from public,anon,authenticated;
grant select,insert,update on public.support_tickets to service_role;
-- Server-side ownership guard is also checked atomically inside the database.
create function public.validate_support_ticket_case() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.legacy_case_id is not null and not exists (
 select 1 from public.removal_cases r where r.id=new.legacy_case_id and r.user_id=new.user_id
 ) then raise exception 'Case is not available'; end if;
 if new.subscription_case_id is not null and not exists (
 select 1 from public.subscription_cases r where r.id=new.subscription_case_id and r.user_id=new.user_id
 ) then raise exception 'Case is not available'; end if;
 return new;
end; $$;
revoke all on function public.validate_support_ticket_case() from public,anon,authenticated;
grant execute on function public.validate_support_ticket_case() to service_role;
create trigger support_ticket_case_owner before insert or update of user_id,legacy_case_id,subscription_case_id
on public.support_tickets for each row execute function public.validate_support_ticket_case();

-- Bound new intake per account, serialized so concurrent submissions cannot
-- bypass the rate limit. No automatic email or external side effects.
create function public.limit_support_ticket_intake() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 perform pg_catalog.pg_advisory_xact_lock(71914,pg_catalog.hashtext(new.user_id::text));
 if (select count(*) from public.support_tickets t where t.user_id=new.user_id and t.created_at>=now()-interval '24 hours')>=5 then
  raise exception 'Ticket limit reached';
 end if;
 return new;
end; $$;
revoke all on function public.limit_support_ticket_intake() from public,anon,authenticated;
grant execute on function public.limit_support_ticket_intake() to service_role;
create trigger support_ticket_intake_limit before insert on public.support_tickets
for each row execute function public.limit_support_ticket_intake();

-- Staging-only reply ledger, no external delivery. Browser cannot write directly.
create table public.staging_support_replies(
 id uuid primary key default gen_random_uuid(),
 ticket_id uuid not null references public.support_tickets(id) on delete cascade,
 author_role text not null check(author_role in ('customer','operator')),
 message text not null check(char_length(btrim(message)) between 5 and 2000),
 created_at timestamptz not null default now()
);
alter table public.staging_support_replies enable row level security;
revoke all on public.staging_support_replies from public,anon,authenticated;
grant select,insert on public.staging_support_replies to service_role;
create function public.staging_support_reply(p_ticket uuid,p_user uuid,p_role text,p_message text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare t record; r uuid;
begin
 select * into t from public.support_tickets where id=p_ticket for update;
 if not found or t.status='closed' or not exists(select 1 from public.staging_phase2_allowed_users where user_id=t.user_id) then raise exception 'Ticket unavailable';end if;
 if p_role='customer' then
  if p_user is distinct from t.user_id then raise exception 'Ticket unavailable';end if;
 elsif p_role='operator' then
  -- Only the service endpoint may invoke this after separate operator token verification.
  if p_user is not null then raise exception 'Operator context invalid';end if;
 else raise exception 'Invalid role';end if;
 if p_message is null or length(btrim(p_message)) not between 5 and 2000 then raise exception 'Invalid message';end if;
 if (select count(*) from public.staging_support_replies where ticket_id=t.id)>=50 then raise exception 'Reply limit reached';end if;
 insert into public.staging_support_replies(ticket_id,author_role,message) values(t.id,p_role,btrim(p_message)) returning id into r;
 update public.support_tickets set status=case when p_role='operator' then 'waiting_customer' else 'open' end,updated_at=now() where id=t.id;
 return jsonb_build_object('reply_id',r,'sandbox',true);
end;$$;
revoke all on function public.staging_support_reply(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.staging_support_reply(uuid,uuid,text,text) to service_role;
