-- STAGING ONLY. Rollback-only acceptance on the two existing fictional subscriptions.
begin;
do $$
declare plus_id uuid:='7f4eeec2-a95a-4d72-9b61-d08e4d5d7398'; basic_id uuid:='33abdba2-1d4a-4a06-bf4e-521c878007c8'; task uuid; c uuid; mid uuid; r jsonb; blocked boolean; before_count int;
begin
 select id into mid from public.customer_memberships where user_id=plus_id and status='active' and plan_code='plus_monthly';
 select id into c from public.subscription_cases where user_id=plus_id and membership_id=mid and status='active';
 select id into task from public.subscription_site_tasks where case_id=c and user_id=plus_id and status='research_needed' order by site_slug limit 1;
 if mid is null or c is null or task is null then raise exception 'Expected untouched Plus task';end if;
 select public.staging_account_export(basic_id) into r;
 if r->'cases' @> '[{"case_number":"26-000002"}]'::jsonb then raise exception 'Basic leaked Plus case';end if;
 select public.staging_account_export(plus_id) into r;
 if r->'cases' @> '[{"case_number":"26-000001"}]'::jsonb or not (r->'cases' @> '[{"case_number":"26-000003"}]'::jsonb) or not (r->'cases' @> '[{"case_number":"26-000002"}]'::jsonb) then raise exception 'Plus leaked Basic case';end if;
 if public.staging_named_operator_allowed(basic_id) or public.staging_named_operator_allowed(plus_id) then raise exception 'Customer granted admin';end if;
 select count(*) into before_count from public.staging_operator_audit;
 foreach blocked in array array[false] loop
  update public.customer_memberships set status='past_due' where id=mid;
  begin perform public.staging_control_action(gen_random_uuid(),'approve_task',task,'research_needed','');exception when others then blocked:=sqlerrm='Eligible authorized fictional membership required';end;
  if not blocked then raise exception 'Past due membership allowed task approval';end if;
 end loop;
 blocked:=false;
 begin perform public.staging_verification_action(task,null,'assign',now()+interval '10 minutes');exception when others then blocked:=sqlerrm='Eligible task required';end;
 if not blocked then raise exception 'Past due membership allowed verification';end if;
 if (select count(*) from public.staging_operator_audit)<>before_count then raise exception 'Failed mutation wrote audit';end if;
 update public.customer_memberships set status='active' where id=mid;
 r:=public.staging_control_action(gen_random_uuid(),'approve_task',task,'research_needed','');
 if r->>'state'<>'ready_to_send' then raise exception 'Paid recovery failed';end if;
 if (select count(*) from public.subscription_site_tasks where user_id=basic_id and status='verified_removed')<>2 then raise exception 'Basic evidence changed';end if;
end $$;
select 'PASS: owner-scoped exports, denied customer admin, failed renewal blocked, paid recovery, Basic unchanged' as result;
rollback;