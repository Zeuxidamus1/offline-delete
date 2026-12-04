-- STAGING ONLY. Monthly email delivery simulation. No network/credential access.
-- Only Alpha has a fictional email route. Beta is deliberately not email-enabled.
create table public.staging_monthly_email_outbox(
 id uuid primary key default gen_random_uuid(),
 task_id uuid not null unique references public.subscription_site_tasks(id) on delete cascade,
 approved_by uuid not null references public.staging_named_operators(user_id),
 approval_id uuid not null unique,
 state text not null default 'queued' check(state in ('queued','claimed','transport_accepted','rejected','uncertain','blocked')),
 claimed_at timestamptz,
 completed_at timestamptz,
 created_at timestamptz not null default now(),
 check((state in ('claimed','transport_accepted','rejected','uncertain'))=(claimed_at is not null)),
 check((state in ('transport_accepted','rejected','uncertain','blocked'))=(completed_at is not null))
);
alter table public.staging_monthly_email_outbox enable row level security;
revoke all on public.staging_monthly_email_outbox from public,anon,authenticated;
grant select,insert,update on public.staging_monthly_email_outbox to service_role;
create function public.staging_monthly_email_eligible(p_task uuid,p_operator uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare ok uuid;
begin
 if public.staging_named_operator_allowed(p_operator) is not true then return false;end if;
 select st.id into ok from public.subscription_site_tasks st
 join public.subscription_cases c on c.id=st.case_id and c.user_id=st.user_id
 join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
 join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id and a.plan_code=m.plan_code
 join public.customer_profiles p on p.user_id=c.user_id
 join public.staging_phase2_allowed_users u on u.user_id=c.user_id
 join public.supported_sites s on s.slug=st.site_slug
 where st.id=p_task and st.status='ready_to_send' and st.site_slug='fixture-alpha' and s.domain='alpha.example.invalid'
 and s.integration_status='verified' and s.terms_reviewed and c.status='active' and m.status='active' and m.current_period_end>now()
 and m.stripe_subscription_id is not null and m.stripe_customer_id is not null and a.signed_at is not null and a.revoked_at is null and p.consent_to_search
 for share of st,c,m,a,p,s,u;
 return ok is not null;
end $$;
create function public.staging_monthly_email_enqueue(p_operator uuid,p_task uuid,p_approval uuid,p_attested boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r record;
begin
 if p_approval is null or p_attested is distinct from true or public.staging_monthly_email_eligible(p_task,p_operator) is not true then raise exception 'Fictional approval required';end if;
 perform pg_catalog.pg_advisory_xact_lock(71932,1);
 select * into r from public.staging_monthly_email_outbox where task_id=p_task or approval_id=p_approval limit 1;
 if found then
  if r.task_id<>p_task or r.approval_id<>p_approval or r.approved_by<>p_operator then raise exception 'Conflicting or duplicate work';end if;
  return jsonb_build_object('id',r.id,'state',r.state,'duplicate',true,'sandbox',true,'external_requests',0);
 end if;
 insert into public.staging_monthly_email_outbox(task_id,approved_by,approval_id) values(p_task,p_operator,p_approval) returning * into r;
 return jsonb_build_object('id',r.id,'state',r.state,'duplicate',false,'sandbox',true,'external_requests',0);
end $$;
create function public.staging_monthly_email_claim(p_operator uuid,p_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r record;
begin
 if public.staging_named_operator_allowed(p_operator) is not true then raise exception 'Named operator required';end if;
 select * into r from public.staging_monthly_email_outbox where id=p_id for update;
 if not found or r.state<>'queued' then raise exception 'Work not claimable';end if;
 if public.staging_monthly_email_eligible(r.task_id,r.approved_by) is not true then
  update public.staging_monthly_email_outbox set state='blocked',completed_at=now() where id=p_id;
  return jsonb_build_object('state','blocked','sandbox',true,'external_requests',0);
 end if;
 update public.staging_monthly_email_outbox set state='claimed',claimed_at=now() where id=p_id;
 return jsonb_build_object('state','claimed','sandbox',true,'recipient','removal@alpha.example.invalid','idempotency_key','fixture-mail-'||p_id::text,'external_requests',0);
end $$;
create function public.staging_monthly_email_finish(p_operator uuid,p_id uuid,p_result text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r record;
begin
 if public.staging_named_operator_allowed(p_operator) is not true or p_result is null or p_result not in ('transport_accepted','rejected','uncertain') then raise exception 'Invalid fictional result';end if;
 select * into r from public.staging_monthly_email_outbox where id=p_id for update;
 if not found or r.state<>'claimed' then raise exception 'Work not claimed';end if;
 update public.staging_monthly_email_outbox set state=p_result,completed_at=now() where id=p_id;
 -- A mail API acceptance is not a provider receipt or proof of removal.
 return jsonb_build_object('state',p_result,'sandbox',true,'task_changed',false,'submitted',false,'removed',false,'external_requests',0);
end $$;
revoke all on function public.staging_monthly_email_eligible(uuid,uuid),public.staging_monthly_email_enqueue(uuid,uuid,uuid,boolean),public.staging_monthly_email_claim(uuid,uuid),public.staging_monthly_email_finish(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.staging_monthly_email_eligible(uuid,uuid),public.staging_monthly_email_enqueue(uuid,uuid,uuid,boolean),public.staging_monthly_email_claim(uuid,uuid),public.staging_monthly_email_finish(uuid,uuid,text) to service_role;