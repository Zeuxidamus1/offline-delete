-- STAGING ONLY. Do not apply to production. No external actions.
create table public.staging_monitor_observations(
 id uuid primary key default gen_random_uuid(),
 task_id uuid not null references public.subscription_site_tasks(id) on delete cascade,
 observation_key text not null unique check(observation_key ~ '^fixture:[a-z0-9:_-]+$'),
 observed_at timestamptz not null,
 outcome text not null check(outcome in ('present','absent','inconclusive')),
 evidence_ref text not null check(evidence_ref ~ '^fixture:[a-z0-9:_-]+$'),
 created_at timestamptz not null default now()
);
alter table public.staging_monitor_observations enable row level security;
revoke all on public.staging_monitor_observations from public,anon,authenticated;
grant select,insert on public.staging_monitor_observations to service_role;
create function public.staging_record_observation(p_task uuid,p_key text,p_outcome text,p_evidence text,p_at timestamptz)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare t record; prior record; previous record;
begin
 select s.id,s.user_id,s.site_slug,s.status into t from public.subscription_site_tasks s
 join public.subscription_cases c on c.id=s.case_id and c.user_id=s.user_id
 join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
 join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id
 join public.customer_profiles p on p.user_id=c.user_id
 join public.supported_sites v on v.slug=s.site_slug
 join public.staging_phase2_allowed_users u on u.user_id=s.user_id
 where s.id=p_task and c.status in ('active','awaiting_review') and m.status='active'
 and m.current_period_end>now() and a.revoked_at is null and p.consent_to_search
 and (v.slug,v.domain) in (('fixture-alpha','alpha.example.invalid'),('fixture-beta','beta.example.invalid'))
 and v.integration_status='verified' and v.terms_reviewed for update of s;
 if not found then raise exception 'Eligible fictional task required';end if;
 if p_at is null or p_at>now() or p_outcome is null or p_outcome not in ('present','absent','inconclusive') or p_key is null or p_key !~ '^fixture:[a-z0-9:_-]+$' or p_evidence is null or p_evidence !~ '^fixture:[a-z0-9:_-]+$' then raise exception 'Invalid fixture observation';end if;
 select * into prior from public.staging_monitor_observations where observation_key=p_key;
 if found then
  if prior.task_id<>p_task or prior.outcome<>p_outcome or prior.evidence_ref<>p_evidence or prior.observed_at<>p_at then raise exception 'Observation key conflict';end if;
  return jsonb_build_object('duplicate',true,'external_requests',0);
 end if;
 select * into previous from public.staging_monitor_observations where task_id=p_task order by observed_at desc,id desc limit 1;
 if found and previous.observed_at>=p_at then raise exception 'Out of order observation';end if;
 insert into public.staging_monitor_observations(task_id,observation_key,observed_at,outcome,evidence_ref) values(p_task,p_key,p_at,p_outcome,p_evidence);
 return jsonb_build_object('duplicate',false,'review_required',p_outcome='present' and (t.status='verified_removed' or previous.outcome='absent'),'external_requests',0);
end;$$;
revoke all on function public.staging_record_observation(uuid,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.staging_record_observation(uuid,text,text,text,timestamptz) to service_role;
-- Current snapshot only; historical status transitions are not available in this schema.
create function public.staging_operations_snapshot()
returns jsonb language sql stable security invoker set search_path='' as $$
with owners as (select user_id from public.staging_phase2_allowed_users),
members as (select m.* from public.customer_memberships m join owners u using(user_id)),
cases as (select c.* from public.subscription_cases c join owners u using(user_id)),
tasks as (select t.* from public.subscription_site_tasks t join cases c on c.id=t.case_id and c.user_id=t.user_id),
tickets as (select t.* from public.support_tickets t join owners u using(user_id)),
latest as (select distinct on (o.task_id) o.* from public.staging_monitor_observations o join tasks t on t.id=o.task_id order by o.task_id,o.observed_at desc,o.id desc)
select jsonb_build_object(
 'sandbox',true,'generated_at',now(),
 'metrics',jsonb_build_object('active_customers',(select count(distinct user_id) from members where status='active'),
 'awaiting_authorization',(select count(*) from members m where status='active' and not exists(select 1 from public.subscription_authorizations a where a.membership_id=m.id and a.user_id=m.user_id and a.revoked_at is null)),
 'active_cases',(select count(*) from cases where status='active'),'review_cases',(select count(*) from cases where status='awaiting_review'),
 'tasks',(select count(*) from tasks),'verified_removed',(select count(*) from tasks where status='verified_removed' and provider_reference is not null and verification_reference is not null and verified_at is not null),
 'customer_action',(select count(*) from tasks where status='customer_action'),'open_tickets',(select count(*) from tickets where status<>'closed'),
 'synthetic_monthly_plan_value_cents',(select coalesce(sum(case plan_code when 'basic_monthly' then 1299 when 'plus_monthly' then 1999 else 0 end),0) from members where status='active'),
 'actual_revenue_cents',0,'operating_cost_cents',null),
 'customers',coalesce((select jsonb_agg(jsonb_build_object('customer_number',p.customer_number,'plan',m.plan_code,'status',m.status,'renewal',m.current_period_end)) from members m join public.customer_profiles p using(user_id)),'[]'::jsonb),
 'cases',coalesce((select jsonb_agg(jsonb_build_object('case_number',c.case_number,'status',c.status,'customer_number',p.customer_number,'created_at',c.created_at)) from cases c join public.customer_profiles p using(user_id)),'[]'::jsonb),
 'task_counts',coalesce((select jsonb_object_agg(status,n) from (select status,count(*) n from tasks group by status) x),'{}'::jsonb),
 'tasks',coalesce((select jsonb_agg(jsonb_build_object('case_number',c.case_number,'site_slug',t.site_slug,'status',t.status,'verified_at',t.verified_at)) from tasks t join cases c on c.id=t.case_id),'[]'::jsonb),
 'tickets',coalesce((select jsonb_agg(jsonb_build_object('ticket_id',t.id,'case_number',c.case_number,'customer_number',p.customer_number,'category',t.category,'status',t.status)) from tickets t join public.customer_profiles p using(user_id) left join cases c on c.id=t.subscription_case_id),'[]'::jsonb),
 'monitoring',coalesce((select jsonb_agg(jsonb_build_object('case_number',c.case_number,'provider',t.site_slug,'outcome',l.outcome,'observed_at',l.observed_at,'review_required',l.outcome='present' and (t.status='verified_removed' or exists(select 1 from public.staging_monitor_observations o where o.task_id=t.id and o.outcome='absent' and o.observed_at<l.observed_at)))) from latest l join tasks t on t.id=l.task_id join cases c on c.id=t.case_id),'[]'::jsonb),
 'admin_notifications',(select count(*) from public.staging_phase2_admin_notifications n join cases c on c.id=n.case_id),
 'reminder_counts',coalesce((select jsonb_object_agg(status,n) from (select status,count(*) n from public.staging_reminder_ledger group by status) x),'{}'::jsonb),
 'provider_fixtures', (select count(*) from public.supported_sites where domain like '%.example.invalid'),
 'provider_inbox','not_connected','external_dispatch',false);
$$;
revoke all on function public.staging_operations_snapshot() from public,anon,authenticated;
grant execute on function public.staging_operations_snapshot() to service_role;
create function public.staging_customer_report(p_user uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
select jsonb_build_object('sandbox',true,'report_type','current_status_snapshot','generated_at',now(),
 'customer_number',p.customer_number,'case_number',c.case_number,'case_status',c.status,
 'counts',coalesce((select jsonb_object_agg(status,n) from (select status,count(*) n from public.subscription_site_tasks t where t.case_id=c.id and t.user_id=p_user group by status) q),'{}'::jsonb),
 'tasks',coalesce((select jsonb_agg(jsonb_build_object('provider',t.site_slug,'status',t.status,'verified_at',t.verified_at) order by t.site_slug) from public.subscription_site_tasks t where t.case_id=c.id and t.user_id=p_user),'[]'::jsonb))
from public.staging_phase2_allowed_users u join public.customer_profiles p using(user_id)
join public.subscription_cases c on c.user_id=u.user_id
join public.customer_memberships m on m.id=c.membership_id and m.user_id=u.user_id
where u.user_id=p_user order by c.created_at desc limit 1;
$$;
revoke all on function public.staging_customer_report(uuid) from public,anon,authenticated;
grant execute on function public.staging_customer_report(uuid) to service_role;
