-- STAGING ONLY: exact fictional Plus customer; no external provider requests.
create table public.staging_custom_review_events(
 request_id uuid not null references public.subscription_custom_requests(id) on delete cascade,
 event_id uuid primary key,
 operator_id uuid not null references public.staging_named_operators(user_id),
 old_state text not null,
 new_state text not null,
 recorded_at timestamptz not null default now()
);
alter table public.staging_custom_review_events enable row level security;
revoke all on public.staging_custom_review_events from public,anon,authenticated;
grant select,insert on public.staging_custom_review_events to service_role;
create function public.staging_submit_custom(p_user uuid,p_case uuid,p_url text,p_start timestamptz,p_end timestamptz)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare cid uuid; slot_number integer; rid uuid;
begin
 if p_user is distinct from '7f4eeec2-a95a-4d72-9b61-d08e4d5d7398'::uuid then raise exception 'Plus membership required';end if;
 if p_url is null or p_url !~ '^https://custom[.]example[.]invalid/listing/[a-z0-9-]{1,64}$' then raise exception 'Fictional URL required';end if;
 perform pg_catalog.pg_advisory_xact_lock(71932,1);
 select c.id into cid from public.subscription_cases c
 join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
 join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id and a.plan_code=m.plan_code
 join public.customer_profiles p on p.user_id=c.user_id
 join public.staging_phase2_allowed_users u on u.user_id=c.user_id
 where c.id=p_case and c.user_id=p_user and c.status='active' and m.plan_code='plus_monthly' and m.status='active' and m.current_period_end>now()
 and m.stripe_subscription_id is not null and m.stripe_customer_id is not null and a.signed_at is not null and a.revoked_at is null and p.consent_to_search
 and p_start<=now() and p_end>now() and p_end=m.current_period_end and p_start>=p_end-interval '32 days'
 for share of c,m,a,p;
 if cid is null then raise exception 'Active authorized Plus case required';end if;
 if exists(select 1 from public.subscription_custom_requests where case_id=cid and listing_url=p_url) then raise exception 'Duplicate listing';end if;
 select n into slot_number from generate_series(1,5) n where not exists(select 1 from public.subscription_custom_requests r where r.case_id=cid and r.billing_period_start=p_start and r.slot=n) order by n limit 1;
 if slot_number is null then raise exception 'Five request limit reached';end if;
 insert into public.subscription_custom_requests(case_id,user_id,listing_url,site_name,billing_period_start,slot,status) values(cid,p_user,p_url,'Fictional Custom Directory',p_start,slot_number,'review_needed') returning id into rid;
 return jsonb_build_object('sandbox',true,'accepted',true,'status','review_needed','id',rid);
end $$;
create function public.staging_review_custom(p_operator uuid,p_event uuid,p_request uuid,p_expected text,p_action text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r record; prev record; eligible uuid; next_state text;
begin
 if not public.staging_named_operator_allowed(p_operator) then raise exception 'Named operator required';end if;
 perform pg_catalog.pg_advisory_xact_lock(71932,1);
 select * into prev from public.staging_custom_review_events where event_id=p_event;
 if found then
  if prev.operator_id<>p_operator or prev.request_id<>p_request or prev.old_state<>p_expected or prev.new_state is distinct from (case p_action when 'accept' then 'research_needed' when 'reject' then 'rejected' when 'prepare' then 'manual_action' when 'receipt' then 'submitted' when 'absence' then 'verified_removed' when 'unable' then 'unable_to_verify' else null end) then raise exception 'Conflicting review event';end if;
  return jsonb_build_object('sandbox',true,'status',prev.new_state,'duplicate',true,'external_requests',0);
 end if;
 select * into r from public.subscription_custom_requests where id=p_request for update;
 if not found or r.user_id<>'7f4eeec2-a95a-4d72-9b61-d08e4d5d7398'::uuid or r.listing_url !~ '^https://custom[.]example[.]invalid/listing/[a-z0-9-]{1,64}$' or r.status is distinct from p_expected then raise exception 'Stale or unavailable request';end if;
 select c.id into eligible from public.subscription_cases c
 join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
 join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id and a.plan_code=m.plan_code
 join public.customer_profiles p on p.user_id=c.user_id join public.staging_phase2_allowed_users u on u.user_id=c.user_id
 where c.id=r.case_id and c.user_id=r.user_id and c.status='active' and m.status='active' and m.plan_code='plus_monthly' and m.current_period_end>now() and a.signed_at is not null and a.revoked_at is null and p.consent_to_search and m.stripe_subscription_id is not null and m.stripe_customer_id is not null for share of c,m,a,p;
 if eligible is null then raise exception 'Active authorized Plus case required';end if;
 next_state:=case
 when r.status='review_needed' and p_action='accept' then 'research_needed'
 when r.status in ('review_needed','research_needed','manual_action') and p_action='reject' then 'rejected'
 when r.status='research_needed' and p_action='prepare' then 'manual_action'
 when r.status='manual_action' and p_action='receipt' then 'submitted'
 when r.status='submitted' and p_action='absence' and exists(select 1 from public.staging_custom_review_events e where e.request_id=r.id and e.new_state='submitted' and r.provider_reference='fixture:custom-receipt:'||e.event_id::text) then 'verified_removed'
 when r.status='submitted' and p_action='unable' then 'unable_to_verify' else null end;
 if next_state is null then raise exception 'Invalid transition';end if;
 update public.subscription_custom_requests set status=next_state,updated_at=now(),
 provider_reference=case when p_action='receipt' then 'fixture:custom-receipt:'||p_event::text else provider_reference end,
 verification_reference=case when p_action='absence' then 'fixture:custom-absence:'||p_event::text else verification_reference end,
 submitted_at=case when p_action='receipt' then now() else submitted_at end,
 verified_at=case when p_action='absence' then now() else verified_at end where id=r.id;
 insert into public.staging_custom_review_events(request_id,event_id,operator_id,old_state,new_state) values(r.id,p_event,p_operator,r.status,next_state);
 return jsonb_build_object('sandbox',true,'status',next_state,'duplicate',false,'external_requests',0);
end $$;
revoke all on function public.staging_submit_custom(uuid,uuid,text,timestamptz,timestamptz),public.staging_review_custom(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.staging_submit_custom(uuid,uuid,text,timestamptz,timestamptz),public.staging_review_custom(uuid,uuid,uuid,text,text) to service_role;