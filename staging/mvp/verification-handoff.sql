-- STAGING ONLY. Manual handoff, never claim actual verification or submission.
alter table public.staging_verification_requests drop constraint staging_verification_requests_status_check;
alter table public.staging_verification_requests add constraint staging_verification_requests_status_check check(status in ('awaiting_customer','ready_for_operator','expired','canceled','operator_reviewed'));
create or replace function public.staging_verification_action(p_task uuid,p_user uuid,p_action text,p_deadline timestamptz default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare t record; v record; new_state text;
begin
 if p_action is null or p_action not in ('assign','ready','expire','cancel','resume') then raise exception 'Invalid verification action';end if;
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
  elsif p_action='resume' and v.status='ready_for_operator' and v.deadline_at>now() and t.status='customer_action' then
   new_state:='operator_reviewed';
   update public.subscription_site_tasks set status='ready_to_send',updated_at=now(),last_action_at=now() where id=p_task;
  else raise exception 'Verification transition unavailable';end if;
  update public.staging_verification_requests set status=new_state,updated_at=now() where id=v.id;
 end if;
 return jsonb_build_object('sandbox',true,'status',new_state,'request_id',v.id,'external_requests',0);
end;$$;
