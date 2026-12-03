-- STAGING ONLY. Rollback all fictional signature and case tests.
begin;
set local role service_role;
do $test$
declare u uuid; m uuid; r jsonb; again jsonb; c uuid; n int; fake uuid:=gen_random_uuid();
begin
 select user_id into strict u from public.staging_phase2_allowed_users;
 select id into strict m from public.customer_memberships where user_id=u and plan_code='basic_monthly' and status='active';
 if exists(select 1 from public.subscription_authorizations where membership_id=m) then raise exception 'Run rollback test before actual signing';end if;
 if has_function_privilege('anon','public.staging_phase2_sign(uuid,uuid,text,text,boolean)','execute') or has_function_privilege('authenticated','public.staging_phase2_sign(uuid,uuid,text,text,boolean)','execute') then raise exception 'Browser RPC access';end if;
 begin perform public.staging_phase2_sign(u,m,'Fictional Basic','subscription-removal-v1',false);raise exception 'TEST_FAIL';exception when raise_exception then if sqlerrm<>'Explicit authorization required' then raise;end if;end;
 begin perform public.staging_phase2_sign(u,m,'Wrong Name','subscription-removal-v1',true);raise exception 'TEST_FAIL';exception when raise_exception then if sqlerrm<>'Name does not match profile' then raise;end if;end;
 begin perform public.staging_phase2_sign(fake,m,'Fictional Basic','subscription-removal-v1',true);raise exception 'TEST_FAIL';exception when raise_exception then if sqlerrm<>'Fictional staging customer required' then raise;end if;end;
 update public.customer_memberships set status='past_due' where id=m;
 begin perform public.staging_phase2_sign(u,m,'Fictional Basic','subscription-removal-v1',true);raise exception 'TEST_FAIL';exception when raise_exception then if sqlerrm<>'Active paid membership required' then raise;end if;end;
 update public.customer_memberships set status='active' where id=m;
 r:=public.staging_phase2_sign(u,m,'Fictional Basic','subscription-removal-v1',true);
 again:=public.staging_phase2_sign(u,m,'Fictional Basic','subscription-removal-v1',true);
 if r<>again or r->>'task_count'<>'2' or r->>'case_status'<>'awaiting_review' or r->>'case_number' !~ '^[0-9]{2}-[0-9]{6}$' then raise exception 'Case generation/idempotency failed';end if;
 select id into strict c from public.subscription_cases where membership_id=m;
 select count(*) into n from public.subscription_site_tasks where case_id=c and status='research_needed' and site_slug in ('fixture-alpha','fixture-beta');
 if n<>2 or exists(select 1 from public.subscription_site_tasks where case_id=c and site_slug='fixture-unreviewed') then raise exception 'Provider gate failed';end if;
 if (select count(*) from public.staging_phase2_admin_notifications where case_id=c and status='queued_fixture')<>1 then raise exception 'Notification idempotency failed';end if;
 if (select count(*) from public.subscription_authorizations where membership_id=m)<>1 then raise exception 'Authorization duplicated';end if;
 begin update public.subscription_site_tasks set status='verified_removed' where case_id=c;raise exception 'TEST_FAIL';exception when check_violation then null;end;
 update public.subscription_authorizations set revoked_at=now() where membership_id=m;
 begin perform public.staging_phase2_sign(u,m,'Fictional Basic','subscription-removal-v1',true);raise exception 'TEST_FAIL';exception when raise_exception then if sqlerrm<>'Authorization unavailable' then raise;end if;end;
end;
$test$;
reset role;
rollback;
select 'PASS: consent, name, owner, paid gate, case number, repeat sign, provider gate, admin queue, evidence constraint, revocation, browser permissions' as result;
