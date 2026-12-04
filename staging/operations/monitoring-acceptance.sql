-- STAGING ONLY. No scheduler, provider request or live search.
create or replace function public.staging_record_observation(p_task uuid,p_key text,p_outcome text,p_evidence text,p_at timestamptz)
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
 where s.id=p_task and c.status='active' and m.status='active'
 and m.current_period_end>now() and m.stripe_subscription_id is not null and m.stripe_customer_id is not null and a.signed_at is not null and a.plan_code=m.plan_code and a.revoked_at is null and p.consent_to_search
 and (v.slug,v.domain) in (('fixture-alpha','alpha.example.invalid'),('fixture-beta','beta.example.invalid'))
 and v.integration_status='verified' and v.terms_reviewed for update of s for share of c,m,a,p,v;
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

alter table public.staging_monitor_observations add column operator_id uuid references public.staging_named_operators(user_id);
grant update(operator_id) on public.staging_monitor_observations to service_role;
create function public.staging_monitor_due_queue()
returns jsonb language sql stable security invoker set search_path='' as $$
with eligible as (
 select t.id,t.site_slug,c.case_number,t.verified_at,
 m.status='active' and m.current_period_end>now() and m.stripe_subscription_id is not null and m.stripe_customer_id is not null and c.status='active' and a.signed_at is not null and a.revoked_at is null and a.plan_code=m.plan_code and p.consent_to_search and v.integration_status='verified' and v.terms_reviewed as allowed
 from public.subscription_site_tasks t join public.subscription_cases c on c.id=t.case_id and c.user_id=t.user_id
 join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
 join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id
 join public.customer_profiles p on p.user_id=c.user_id
 join public.staging_phase2_allowed_users u on u.user_id=c.user_id
 join public.supported_sites v on v.slug=t.site_slug
 where t.status='verified_removed' and t.verified_at is not null and t.provider_reference is not null and t.verification_reference is not null
 and (v.slug,v.domain) in (('fixture-alpha','alpha.example.invalid'),('fixture-beta','beta.example.invalid'))
), checks as (
 select e.*,l.outcome,l.observed_at,d.outcome as definitive_outcome,d.id as definitive_id,
 case when l.outcome='inconclusive' then l.observed_at+interval '7 days'
 else greatest(e.verified_at,coalesce(l.observed_at,e.verified_at))+interval '30 days' end as due_at
 from eligible e
 left join lateral (select o.* from public.staging_monitor_observations o where o.task_id=e.id and o.observed_at>=e.verified_at order by o.observed_at desc,o.id desc limit 1) l on true
 left join lateral (select o.* from public.staging_monitor_observations o where o.task_id=e.id and o.observed_at>=e.verified_at and o.outcome in ('present','absent') order by o.observed_at desc,o.id desc limit 1) d on true
)
select jsonb_build_object('sandbox',true,'external_requests',0,'scheduled_dispatch',false,'checks',coalesce(jsonb_agg(jsonb_build_object('task_id',id,'case_number',case_number,'provider',site_slug,'last_observation',observed_at,'last_outcome',outcome,'next_check',due_at,'eligible',allowed is true,'state',case when allowed is not true then 'paused' when definitive_outcome='present' then 'reappearance_review' when due_at<=now() then 'due' else 'not_due' end,'reappearance',coalesce(definitive_outcome='present',false),'review_acknowledged',exists(select 1 from public.staging_observation_reviews r where r.observation_id=definitive_id)) order by case_number,site_slug),'[]'::jsonb)) from checks;
$$;
create function public.staging_named_monitor_check(p_operator uuid,p_task uuid,p_event uuid,p_outcome text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare k text:='fixture:monitor:'||p_event::text; prior record; item jsonb; r jsonb;
begin
 if not public.staging_named_operator_allowed(p_operator) then raise exception 'Named operator required';end if;
 if p_event is null or p_task is null or p_outcome is null or p_outcome not in ('present','absent','inconclusive') then raise exception 'Invalid observation';end if;
 perform pg_catalog.pg_advisory_xact_lock(71933,1);
 select * into prior from public.staging_monitor_observations where observation_key=k;
 if found then
  if prior.operator_id is distinct from p_operator or prior.task_id<>p_task or prior.outcome<>p_outcome then raise exception 'Observation key conflict';end if;
  return jsonb_build_object('sandbox',true,'duplicate',true,'external_requests',0);
 end if;
 select q into item from jsonb_array_elements(public.staging_monitor_due_queue()->'checks') q where q->>'task_id'=p_task::text;
 if item is null or item->>'eligible'<>'true' or (item->>'next_check')::timestamptz>now() then raise exception 'Eligible due check required';end if;
 r:=public.staging_record_observation(p_task,k,p_outcome,'fixture:monitor-proof:'||p_event::text,now());
 update public.staging_monitor_observations set operator_id=p_operator where observation_key=k;
 return r||jsonb_build_object('sandbox',true,'task_changed',false);
end $$;
revoke all on function public.staging_monitor_due_queue(),public.staging_named_monitor_check(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.staging_monitor_due_queue(),public.staging_named_monitor_check(uuid,uuid,uuid,text) to service_role;