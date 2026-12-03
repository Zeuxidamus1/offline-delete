-- STAGING ONLY. No external sends, provider calls, account deletion or live billing.
create table public.staging_task_history(
 id bigint generated always as identity primary key,
 task_id uuid not null references public.subscription_site_tasks(id) on delete cascade,
 old_status text, new_status text not null,
 recorded_at timestamptz not null default clock_timestamp()
);
create table public.staging_email_intake(
 message_key text primary key check(message_key ~ '^fixture:[a-z0-9:_-]{1,100}$'),
 sender text not null check(length(sender)<=120),
 subject text not null check(length(subject)<=200),
 task_id uuid references public.subscription_site_tasks(id) on delete set null,
 status text not null check(status in ('matched_review','quarantined')),
 reason text not null,
 received_at timestamptz not null default now()
);
create table public.staging_verification_requests(
 id uuid primary key default gen_random_uuid(),
 task_id uuid not null references public.subscription_site_tasks(id) on delete cascade,
 status text not null default 'awaiting_customer' check(status in ('awaiting_customer','ready_for_operator','expired','canceled')),
 requested_at timestamptz not null default now(),
 deadline_at timestamptz not null,
 updated_at timestamptz not null default now(),
 check(deadline_at>requested_at)
);
create unique index staging_one_open_verification on public.staging_verification_requests(task_id) where status in ('awaiting_customer','ready_for_operator');
alter table public.staging_task_history enable row level security;
alter table public.staging_email_intake enable row level security;
alter table public.staging_verification_requests enable row level security;
revoke all on public.staging_task_history,public.staging_email_intake,public.staging_verification_requests from public,anon,authenticated;
grant select,insert on public.staging_task_history,public.staging_email_intake to service_role;
grant usage,select on sequence public.staging_task_history_id_seq to service_role;
grant select,insert,update on public.staging_verification_requests to service_role;
create index staging_task_history_task_time on public.staging_task_history(task_id,recorded_at);
create function public.staging_history_capture() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.staging_phase2_allowed_users where user_id=new.user_id) then
  if tg_op='INSERT' then
   insert into public.staging_task_history(task_id,new_status) values(new.id,new.status);
  elsif old.status is distinct from new.status then
   insert into public.staging_task_history(task_id,old_status,new_status) values(new.id,old.status,new.status);
  end if;
 end if;
 return new;
end;$$;
revoke all on function public.staging_history_capture() from public,anon,authenticated;
grant execute on function public.staging_history_capture() to service_role;
create trigger staging_task_history_capture after insert or update of status on public.subscription_site_tasks for each row execute function public.staging_history_capture();
create function public.staging_monthly_report(p_user uuid,p_month date)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare start_at timestamptz;end_at timestamptz; result jsonb;
begin
 if p_month is null or extract(day from p_month)<>1 or p_month>current_date then raise exception 'Month start required';end if;
 start_at:=p_month::timestamp at time zone 'America/Chicago';
 end_at:=(p_month+interval '1 month')::timestamp at time zone 'America/Chicago';
 if not exists(select 1 from public.staging_phase2_allowed_users where user_id=p_user) then return null;end if;
 select jsonb_build_object('sandbox',true,'month',p_month,'timezone','America/Chicago','coverage','captured events only; no pre-installation history','events',coalesce(jsonb_agg(jsonb_build_object('case_number',c.case_number,'provider',t.site_slug,'from',h.old_status,'to',h.new_status,'recorded_at',h.recorded_at) order by h.recorded_at,h.id),'[]'::jsonb),'counts',jsonb_build_object('events',count(*),'submitted',count(*) filter(where h.new_status='submitted'),'verified_removed',count(*) filter(where h.new_status='verified_removed'))) into result
 from public.staging_task_history h join public.subscription_site_tasks t on t.id=h.task_id
 join public.subscription_cases c on c.id=t.case_id and c.user_id=t.user_id
 where t.user_id=p_user and h.recorded_at>=start_at and h.recorded_at<end_at;
 return result;
end;$$;
create function public.staging_ingest_fixture_email(p_key text,p_sender text,p_subject text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare old_row record; slug text; match_parts text[]; normalized text; target uuid; outcome text:='quarantined'; why text:='Unrecognized sender or subject';
begin
 if p_key is null or p_key !~ '^fixture:[a-z0-9:_-]{1,100}$' or p_sender is null or length(p_sender)>120 or p_subject is null or length(p_subject)>200 then raise exception 'Invalid synthetic message';end if;
 -- Reject all non-fictional senders before persisting anything.
 if p_sender not in ('receipts@alpha.example.invalid','receipts@beta.example.invalid','unknown@example.invalid') then raise exception 'Synthetic senders only';end if;
 perform pg_catalog.pg_advisory_xact_lock(71930,1);
 select * into old_row from public.staging_email_intake where message_key=p_key;
 if found then
  if old_row.sender<>p_sender or old_row.subject<>p_subject then raise exception 'Message key conflict';end if;
  return jsonb_build_object('status',old_row.status,'duplicate',true,'external_requests',0);
 end if;
 slug:=case p_sender when 'receipts@alpha.example.invalid' then 'fixture-alpha' when 'receipts@beta.example.invalid' then 'fixture-beta' else null end;
 match_parts:=regexp_match(p_subject,'^Privacy Ducks case ([0-9]{2})-([0-9]{1,6}) receipt$');
 if slug is not null and match_parts is not null then
  normalized:=match_parts[1]||'-'||lpad(match_parts[2],6,'0');
  select t.id into target from public.subscription_site_tasks t join public.subscription_cases c on c.id=t.case_id and c.user_id=t.user_id join public.staging_phase2_allowed_users u on u.user_id=t.user_id join public.supported_sites s on s.slug=t.site_slug
  where c.case_number=normalized and t.site_slug=slug and s.integration_status='verified' and s.terms_reviewed and (s.slug,s.domain) in (('fixture-alpha','alpha.example.invalid'),('fixture-beta','beta.example.invalid'));
  if found then outcome:='matched_review';why:='Case and fixture matched; manual review required';else why:='No matching eligible case and fixture';end if;
 end if;
 insert into public.staging_email_intake(message_key,sender,subject,task_id,status,reason) values(p_key,p_sender,p_subject,target,outcome,why);
 return jsonb_build_object('status',outcome,'duplicate',false,'external_requests',0);
end;$$;
create function public.staging_verification_action(p_task uuid,p_user uuid,p_action text,p_deadline timestamptz default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare t record; v record; new_state text;
begin
 if p_action is null or p_action not in ('assign','ready','expire','cancel') then raise exception 'Invalid verification action';end if;
 select st.* into t from public.subscription_site_tasks st
 join public.subscription_cases c on c.id=st.case_id and c.user_id=st.user_id
 join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
 join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id
 join public.customer_profiles p on p.user_id=c.user_id join public.staging_phase2_allowed_users u on u.user_id=st.user_id
 join public.supported_sites s on s.slug=st.site_slug
 where st.id=p_task and c.status='active' and m.status='active' and m.current_period_end>now() and a.revoked_at is null and p.consent_to_search
 and (s.slug,s.domain) in (('fixture-alpha','alpha.example.invalid'),('fixture-beta','beta.example.invalid')) and s.integration_status='verified' and s.terms_reviewed
 for update of st,c,m,a,p,s;
 if not found then raise exception 'Eligible task required';end if;
 if p_action='ready' then
  if p_user is distinct from t.user_id then raise exception 'Verification unavailable';end if;
 elsif p_user is not null then raise exception 'Operator context required';end if;
 select * into v from public.staging_verification_requests where task_id=p_task and status in ('awaiting_customer','ready_for_operator') for update;
 if p_action='assign' then
  if found or t.status not in ('ready_to_send','customer_action') or p_deadline is null or p_deadline<=now() or p_deadline>now()+interval '24 hours' then raise exception 'Assignment unavailable';end if;
  insert into public.staging_verification_requests(task_id,deadline_at) values(p_task,p_deadline) returning * into v;
  update public.subscription_site_tasks set status='customer_action',updated_at=now() where id=p_task;
  new_state:='awaiting_customer';
 else
  if not found then raise exception 'Verification unavailable';end if;
  if p_action='ready' and v.status='awaiting_customer' and v.deadline_at>now() then new_state:='ready_for_operator';
  elsif p_action='expire' and v.deadline_at<=now() then new_state:='expired';
  elsif p_action='cancel' then new_state:='canceled';
  else raise exception 'Verification transition unavailable';end if;
  update public.staging_verification_requests set status=new_state,updated_at=now() where id=v.id;
 end if;
 return jsonb_build_object('sandbox',true,'status',new_state,'request_id',v.id,'external_requests',0);
end;$$;
create function public.staging_lifecycle_queue()
returns jsonb language sql stable security invoker set search_path='' as $$
select jsonb_build_object('sandbox',true,
 'email',coalesce((select jsonb_agg(to_jsonb(x) order by received_at desc) from (select message_key,status,reason,received_at from public.staging_email_intake order by received_at desc limit 50) x),'[]'::jsonb),
 'verification',coalesce((select jsonb_agg(jsonb_build_object('task_id',t.id,'case_number',c.case_number,'provider',t.site_slug,'status',v.status,'deadline',v.deadline_at,'overdue',v.deadline_at<=now() and v.status in ('awaiting_customer','ready_for_operator')) order by v.requested_at desc) from public.staging_verification_requests v join public.subscription_site_tasks t on t.id=v.task_id join public.subscription_cases c on c.id=t.case_id and c.user_id=t.user_id join public.staging_phase2_allowed_users u on u.user_id=t.user_id),'[]'::jsonb),
 'workload',coalesce((select jsonb_object_agg(status,n) from (select t.status,count(*) n from public.subscription_site_tasks t join public.staging_phase2_allowed_users u using(user_id) group by t.status) x),'{}'::jsonb),'external_dispatch',false);
$$;
revoke all on function public.staging_monthly_report(uuid,date),public.staging_ingest_fixture_email(text,text,text),public.staging_verification_action(uuid,uuid,text,timestamptz),public.staging_lifecycle_queue() from public,anon,authenticated;
grant execute on function public.staging_monthly_report(uuid,date),public.staging_ingest_fixture_email(text,text,text),public.staging_verification_action(uuid,uuid,text,timestamptz),public.staging_lifecycle_queue() to service_role;
