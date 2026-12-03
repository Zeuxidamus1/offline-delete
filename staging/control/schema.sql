-- STAGING ONLY: never apply to production. No external provider or billing actions.
create table public.staging_operator_audit(
 request_id uuid primary key,
 action text not null,
 target_id uuid not null,
 expected_state text not null,
 result jsonb not null,
 created_at timestamptz not null default now()
);
create table public.staging_provider_inbox(
 id uuid primary key default gen_random_uuid(),
 task_id uuid not null references public.subscription_site_tasks(id) on delete cascade,
 kind text not null check(kind in ('simulated_submission_receipt','simulated_absence_confirmation')),
 evidence_ref text not null unique check(evidence_ref ~ '^fixture:[a-z0-9:_-]+$'),
 received_at timestamptz not null default now(),
 unique(task_id,kind)
);
create table public.staging_observation_reviews(
 observation_id uuid primary key references public.staging_monitor_observations(id) on delete cascade,
 reviewed_at timestamptz not null default now(),
 disposition text not null check(disposition='acknowledged_for_manual_review')
);
alter table public.staging_operator_audit enable row level security;
alter table public.staging_provider_inbox enable row level security;
alter table public.staging_observation_reviews enable row level security;
revoke all on public.staging_operator_audit,public.staging_provider_inbox,public.staging_observation_reviews from public,anon,authenticated;
grant select,insert on public.staging_operator_audit,public.staging_provider_inbox,public.staging_observation_reviews to service_role;
create function public.staging_control_action(p_request uuid,p_action text,p_target uuid,p_expected text,p_message text default '')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare previous record; c record; t record; o record; ticket record; ref text; new_state text; result jsonb;
begin
 if p_request is null or p_target is null or p_expected is null or p_action is null or p_action not in ('activate_case','approve_task','simulate_receipt','simulate_absence','acknowledge_observation','reply_ticket','close_ticket') then raise exception 'Invalid action';end if;
 perform pg_catalog.pg_advisory_xact_lock(71928,1);
 select * into previous from public.staging_operator_audit where request_id=p_request;
 if found then
  if previous.action<>p_action or previous.target_id<>p_target or previous.expected_state<>p_expected or p_action='reply_ticket' then raise exception 'Request already used';end if;
  return previous.result||jsonb_build_object('duplicate',true);
 end if;
 if p_action in ('reply_ticket','close_ticket') then
  select st.* into ticket from public.support_tickets st join public.staging_phase2_allowed_users u on u.user_id=st.user_id where st.id=p_target for update of st;
  if not found or ticket.status='closed' or ticket.status<>p_expected then raise exception 'Ticket unavailable or stale';end if;
  if p_action='reply_ticket' then
   perform public.staging_support_reply(p_target,null,'operator',p_message);
   new_state:='waiting_customer';
  else
   update public.support_tickets set status='closed',updated_at=now() where id=p_target;
   new_state:='closed';
  end if;
 else
  if p_action='activate_case' then
   select sc.* into c from public.subscription_cases sc where sc.id=p_target;
  else
   if p_action='acknowledge_observation' then
    select * into o from public.staging_monitor_observations where id=p_target;
    if not found or o.outcome<>'present' then raise exception 'Observation unavailable';end if;
    select * into t from public.subscription_site_tasks where id=o.task_id;
   else select * into t from public.subscription_site_tasks where id=p_target; end if;
   if t.id is null then raise exception 'Task unavailable';end if;
   select sc.* into c from public.subscription_cases sc where sc.id=t.case_id and sc.user_id=t.user_id;
  end if;
  if c.id is null then raise exception 'Case unavailable';end if;
  -- Lock the eligibility rows so concurrent revocation and billing updates serialize.
  perform 1 from public.subscription_cases sc
  join public.customer_memberships m on m.id=sc.membership_id and m.user_id=sc.user_id
  join public.subscription_authorizations a on a.id=sc.authorization_id and a.user_id=sc.user_id and a.membership_id=m.id
  join public.customer_profiles p on p.user_id=sc.user_id
  join public.staging_phase2_allowed_users u on u.user_id=sc.user_id
  where sc.id=c.id and sc.status in ('active','awaiting_review') and m.status='active'
   and m.current_period_end>now() and a.revoked_at is null and a.signed_at is not null and p.consent_to_search
  for update of sc,m,a,p;
  if not found then raise exception 'Eligible authorized fictional membership required';end if;
  select * into c from public.subscription_cases where id=c.id;
  if p_action='activate_case' then
   if c.status<>'awaiting_review' or c.status<>p_expected then raise exception 'Case unavailable or stale';end if;
   if (select count(*) from public.subscription_site_tasks st join public.supported_sites v on v.slug=st.site_slug where st.case_id=c.id and st.user_id=c.user_id and (v.slug,v.domain) in (('fixture-alpha','alpha.example.invalid'),('fixture-beta','beta.example.invalid')) and v.integration_status='verified' and v.terms_reviewed)<>2 then raise exception 'Approved fixtures required';end if;
   update public.subscription_cases set status='active',updated_at=now() where id=c.id;
   new_state:='active';
  else
   if c.status<>'active' then raise exception 'Activate case first';end if;
   select st.* into t from public.subscription_site_tasks st join public.supported_sites v on v.slug=st.site_slug
    where st.id=t.id and st.case_id=c.id and st.user_id=c.user_id and (v.slug,v.domain) in (('fixture-alpha','alpha.example.invalid'),('fixture-beta','beta.example.invalid')) and v.integration_status='verified' and v.terms_reviewed for update of st,v;
   if not found then raise exception 'Approved fixture required';end if;
   if p_action='acknowledge_observation' then
    if p_expected<>'unreviewed' or exists(select 1 from public.staging_observation_reviews where observation_id=o.id) or exists(select 1 from public.staging_monitor_observations newer where newer.task_id=t.id and newer.observed_at>o.observed_at) or not (t.status='verified_removed' or exists(select 1 from public.staging_monitor_observations earlier where earlier.task_id=t.id and earlier.outcome='absent' and earlier.observed_at<o.observed_at)) then raise exception 'Review unavailable or stale';end if;
    insert into public.staging_observation_reviews(observation_id,disposition) values(o.id,'acknowledged_for_manual_review');
    new_state:='acknowledged_for_manual_review';
   else
    if t.status<>p_expected then raise exception 'Task unavailable or stale';end if;
    if p_action='approve_task' and t.status='research_needed' then
     new_state:='ready_to_send';
     update public.subscription_site_tasks set status=new_state,last_action_at=now(),updated_at=now() where id=t.id;
    elsif p_action='simulate_receipt' and t.status='ready_to_send' then
     ref:='fixture:receipt:'||p_request::text;
     insert into public.staging_provider_inbox(task_id,kind,evidence_ref) values(t.id,'simulated_submission_receipt',ref);
     new_state:='submitted';
     update public.subscription_site_tasks set status=new_state,provider_reference=ref,last_action_at=now(),updated_at=now() where id=t.id;
    elsif p_action='simulate_absence' and t.status='submitted' then
     if not exists(select 1 from public.staging_provider_inbox where task_id=t.id and kind='simulated_submission_receipt' and evidence_ref=t.provider_reference) then raise exception 'Simulated receipt required';end if;
     ref:='fixture:absence:'||p_request::text;
     insert into public.staging_provider_inbox(task_id,kind,evidence_ref) values(t.id,'simulated_absence_confirmation',ref);
     new_state:='verified_removed';
     update public.subscription_site_tasks set status=new_state,verification_reference=ref,verified_at=now(),last_action_at=now(),updated_at=now() where id=t.id;
    else raise exception 'Transition unavailable';end if;
   end if;
  end if;
 end if;
 result:=jsonb_build_object('sandbox',true,'action',p_action,'state',new_state,'external_requests',0,'duplicate',false);
 insert into public.staging_operator_audit(request_id,action,target_id,expected_state,result) values(p_request,p_action,p_target,p_expected,result);
 return result;
end;$$;
revoke all on function public.staging_control_action(uuid,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.staging_control_action(uuid,text,uuid,text,text) to service_role;
create function public.staging_control_queue()
returns jsonb language sql stable security invoker set search_path='' as $$
with cases as (select c.* from public.subscription_cases c join public.staging_phase2_allowed_users u using(user_id)),
tasks as (select t.* from public.subscription_site_tasks t join cases c on c.id=t.case_id and c.user_id=t.user_id),
tickets as (select t.* from public.support_tickets t join public.staging_phase2_allowed_users u using(user_id))
select jsonb_build_object('sandbox',true,
'cases',coalesce((select jsonb_agg(jsonb_build_object('id',id,'case_number',case_number,'status',status)) from cases),'[]'::jsonb),
'tasks',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'case_number',c.case_number,'site_slug',t.site_slug,'status',t.status)) from tasks t join cases c on c.id=t.case_id),'[]'::jsonb),
'tickets',coalesce((select jsonb_agg(jsonb_build_object('id',id,'subject',subject,'message',message,'status',status,'replies',coalesce((select jsonb_agg(jsonb_build_object('author_role',r.author_role,'message',r.message,'created_at',r.created_at) order by r.created_at) from public.staging_support_replies r where r.ticket_id=tickets.id),'[]'::jsonb))) from tickets),'[]'::jsonb),
'alerts',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'site_slug',t.site_slug,'case_number',c.case_number,'observed_at',o.observed_at,'status',case when r.observation_id is null then 'unreviewed' else 'acknowledged_for_manual_review' end)) from public.staging_monitor_observations o join tasks t on t.id=o.task_id join cases c on c.id=t.case_id left join public.staging_observation_reviews r on r.observation_id=o.id where o.outcome='present' and not exists(select 1 from public.staging_monitor_observations n where n.task_id=t.id and n.observed_at>o.observed_at) and (t.status='verified_removed' or exists(select 1 from public.staging_monitor_observations a where a.task_id=t.id and a.outcome='absent' and a.observed_at<o.observed_at))),'[]'::jsonb),
'inbox',coalesce((select jsonb_agg(jsonb_build_object('site_slug',t.site_slug,'case_number',c.case_number,'kind',i.kind,'evidence_ref',i.evidence_ref,'received_at',i.received_at) order by i.received_at desc) from public.staging_provider_inbox i join tasks t on t.id=i.task_id join cases c on c.id=t.case_id),'[]'::jsonb),
'audit',coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at desc) from (select action,created_at,result from public.staging_operator_audit order by created_at desc limit 50) a),'[]'::jsonb),'external_dispatch',false);
$$;
revoke all on function public.staging_control_queue() from public,anon,authenticated;
grant execute on function public.staging_control_queue() to service_role;
