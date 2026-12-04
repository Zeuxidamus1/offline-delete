-- STAGING ONLY. Metadata-only candidates, never a removal receipt or task mutation.
create table public.staging_monthly_mail_candidates(
 message_key text primary key check(message_key ~ '^fixture:gmail:[a-z0-9-]{1,80}$'),
 provider text not null check(provider in ('fixture-alpha','fixture-beta','unknown')),
 case_hint text check(case_hint ~ '^[0-9]{2}-[0-9]{6}$'),
 received_at timestamptz not null,
 state text not null check(state in ('pending_review','quarantined','reviewed','dismissed')),
 reason text not null check(reason in ('candidate','unverified_sender','wrong_recipient','ambiguous_headers','untrusted_authentication','invalid_case_hint','unavailable_message','stale_message','operator_reviewed','operator_dismissed')),
 reviewed_task uuid references public.subscription_site_tasks(id),
 reviewed_by uuid references public.staging_named_operators(user_id),
 reviewed_at timestamptz,
 created_at timestamptz not null default now(),
 check((state='reviewed')=(reviewed_task is not null)),
 check((state in ('reviewed','dismissed'))=(reviewed_by is not null and reviewed_at is not null))
);
alter table public.staging_monthly_mail_candidates enable row level security;
revoke all on public.staging_monthly_mail_candidates from public,anon,authenticated;
grant select,insert,update on public.staging_monthly_mail_candidates to service_role;
create function public.staging_monthly_mail_ingest(p_operator uuid,p_key text,p_provider text,p_hint text,p_received timestamptz,p_reason text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r record;
begin
 if not public.staging_named_operator_allowed(p_operator) then raise exception 'Named operator required';end if;
 if p_received is null or p_received>now()+interval '2 minutes' or p_received<now()-interval '30 days' then raise exception 'Invalid receipt time';end if;
 if p_reason='candidate' and (p_provider not in ('fixture-alpha','fixture-beta') or p_hint is null) then raise exception 'Invalid candidate';end if;
 if p_reason not in ('candidate','unverified_sender','wrong_recipient','ambiguous_headers','untrusted_authentication','invalid_case_hint','unavailable_message','stale_message') then raise exception 'Invalid intake reason';end if;
 perform pg_catalog.pg_advisory_xact_lock(71931,1);
 select * into r from public.staging_monthly_mail_candidates where message_key=p_key;
 if found then
  if r.provider is distinct from p_provider or r.case_hint is distinct from p_hint or r.received_at is distinct from p_received then raise exception 'Conflicting message key';end if;
  return jsonb_build_object('sandbox',true,'state',r.state,'duplicate',true,'external_requests',0);
 end if;
 insert into public.staging_monthly_mail_candidates(message_key,provider,case_hint,received_at,state,reason)
 values(p_key,p_provider,p_hint,p_received,case when p_reason='candidate' then 'pending_review' else 'quarantined' end,p_reason)
 returning * into r;
 return jsonb_build_object('sandbox',true,'state',r.state,'duplicate',false,'external_requests',0);
end $$;
create function public.staging_monthly_mail_review(p_operator uuid,p_key text,p_task uuid,p_decision text,p_attested boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r record; t uuid;
begin
 if not public.staging_named_operator_allowed(p_operator) then raise exception 'Named operator required';end if;
 select * into r from public.staging_monthly_mail_candidates where message_key=p_key for update;
 if not found or r.state not in ('pending_review','quarantined') then raise exception 'Review unavailable';end if;
 if p_decision='dismiss' and p_task is null then
  update public.staging_monthly_mail_candidates set state='dismissed',reason='operator_dismissed',reviewed_by=p_operator,reviewed_at=now() where message_key=p_key;
  return jsonb_build_object('sandbox',true,'state','dismissed','external_requests',0);
 end if;
 if p_decision is distinct from 'confirm' or p_attested is distinct from true or r.state<>'pending_review' or r.received_at<now()-interval '30 days' then raise exception 'Human match confirmation required';end if;
 select st.id into t from public.subscription_site_tasks st
 join public.subscription_cases c on c.id=st.case_id and c.user_id=st.user_id
 join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
 join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id and a.plan_code=m.plan_code
 join public.customer_profiles p on p.user_id=c.user_id
 join public.staging_phase2_allowed_users u on u.user_id=c.user_id
 join public.supported_sites s on s.slug=st.site_slug
 where st.id=p_task and c.case_number=r.case_hint and st.site_slug=r.provider and c.status='active' and m.status='active' and m.current_period_end>now()
 and m.stripe_subscription_id is not null and m.stripe_customer_id is not null and a.signed_at is not null and a.revoked_at is null and p.consent_to_search
 and (s.slug,s.domain) in (('fixture-alpha','alpha.example.invalid'),('fixture-beta','beta.example.invalid')) and s.integration_status='verified' and s.terms_reviewed
 and exists(select 1 from public.staging_provider_inbox i where i.task_id=st.id and i.kind='simulated_submission_receipt' and i.evidence_ref=st.provider_reference and i.received_at<=r.received_at)
 for share of st,c,m,a,p;
 if t is null then raise exception 'Current authorized matching task and prior receipt required';end if;
 update public.staging_monthly_mail_candidates set state='reviewed',reason='operator_reviewed',reviewed_task=t,reviewed_by=p_operator,reviewed_at=now() where message_key=p_key;
 return jsonb_build_object('sandbox',true,'state','reviewed','external_requests',0,'removed',false,'task_changed',false);
end $$;
revoke all on function public.staging_monthly_mail_ingest(uuid,text,text,text,timestamptz,text),public.staging_monthly_mail_review(uuid,text,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.staging_monthly_mail_ingest(uuid,text,text,text,timestamptz,text),public.staging_monthly_mail_review(uuid,text,uuid,text,boolean) to service_role;