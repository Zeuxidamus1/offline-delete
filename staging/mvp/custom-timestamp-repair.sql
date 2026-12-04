-- STAGING ONLY: backfill the exact fictional receipt audit timestamp, never an invented time.
create or replace function public.staging_review_custom(p_operator uuid,p_event uuid,p_request uuid,p_expected text,p_action text)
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

update public.subscription_custom_requests r set submitted_at=e.recorded_at
from public.staging_custom_review_events e
where r.id=e.request_id and r.user_id='7f4eeec2-a95a-4d72-9b61-d08e4d5d7398'::uuid
and r.listing_url='https://custom.example.invalid/listing/fictional-plus'
and r.status in ('submitted','verified_removed') and r.submitted_at is null
and e.new_state='submitted' and r.provider_reference='fixture:custom-receipt:'||e.event_id::text;
