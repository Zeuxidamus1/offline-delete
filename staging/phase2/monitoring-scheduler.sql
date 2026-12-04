-- STAGING ONLY. Never invoke a real provider. Pilot is restricted to one fictional case.
create schema if not exists privacyducks_staging_scheduler;
revoke all on schema privacyducks_staging_scheduler from public, anon, authenticated;
create table if not exists privacyducks_staging_scheduler.runs (
 id bigint generated always as identity primary key,
 ran_at timestamptz not null default clock_timestamp(),
 due_count integer not null, paused_count integer not null, completed_count integer not null,
 external_requests integer not null default 0 check (external_requests=0)
);
alter table privacyducks_staging_scheduler.runs enable row level security;
revoke all on privacyducks_staging_scheduler.runs from public, anon, authenticated;
create or replace function privacyducks_staging_scheduler.run_pilot() returns jsonb
language plpgsql security invoker set search_path='' as $$
declare item record; due_count integer:=0; paused_count integer:=0; completed_count integer:=0; stamp timestamptz:=now(); result jsonb;
begin
 -- Serialize with the named-operator monitoring workflow.
 if not pg_try_advisory_xact_lock(71933,1) then return jsonb_build_object('sandbox',true,'busy',true,'external_requests',0); end if;
 for item in
 select t.id, q->>'state' as state, q->>'eligible' as eligible, (q->>'next_check')::timestamptz as next_check
 from jsonb_array_elements(public.staging_monitor_due_queue()->'checks') q
 join public.subscription_site_tasks t on t.id=(q->>'task_id')::uuid
 join public.subscription_cases c on c.id=t.case_id and c.user_id=t.user_id
 join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
 join public.supported_sites v on v.slug=t.site_slug
 where t.user_id='08832044-254c-4b5c-aef1-8fb89435537e' and c.case_number='26-000004'
 and m.stripe_subscription_id='sub_1Uio9Q2HuTlbtd8V5jf80RG1' and m.stripe_customer_id='cus_VkIjfn5W2gCqVp'
 and t.site_slug='fixture-alpha' and v.domain='alpha.example.invalid'
 and t.internal_note='Synthetic monitoring pilot; no real provider evidence'
 order by t.id limit 1
 loop
 if item.eligible is distinct from 'true' then paused_count:=paused_count+1; continue; end if;
 if item.state is distinct from 'due' or item.next_check>stamp then continue; end if;
 due_count:=due_count+1;
 -- Known synthetic absence, not a live lookup. The existing observation RPC
 -- independently rechecks paid status, authorization, consent, and fixture scope.
 result:=public.staging_record_observation(item.id,
 'fixture:scheduled:'||item.id::text||':'||floor(extract(epoch from item.next_check))::bigint::text,
 'absent','fixture:synthetic-scheduled-absence',stamp);
 if result->>'external_requests' is distinct from '0' then raise exception 'Unexpected external request'; end if;
 if result->>'duplicate'='false' then completed_count:=completed_count+1; end if;
 end loop;
 insert into privacyducks_staging_scheduler.runs(due_count,paused_count,completed_count) values(due_count,paused_count,completed_count);
 delete from privacyducks_staging_scheduler.runs where ran_at<stamp-interval '14 days';
 return jsonb_build_object('sandbox',true,'due',due_count,'paused',paused_count,'completed',completed_count,'external_requests',0);
end $$;
revoke all on function privacyducks_staging_scheduler.run_pilot() from public, anon, authenticated;
-- Job registration is separate and requires operator approval after rollback tests.
