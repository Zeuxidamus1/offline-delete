begin;
-- No real operator enrollment. Verify a mistaken customer enrollment is denied too.
do $test$ declare u uuid;begin
 select user_id into strict u from public.staging_phase2_allowed_users;
 insert into public.staging_named_operators(user_id,enabled) values(u,true);
 if public.staging_named_operator_allowed(u) then raise exception 'Customer elevated';end if;
 if public.staging_named_operator_allowed(gen_random_uuid()) then raise exception 'Unknown operator allowed';end if;
 if has_table_privilege('authenticated','public.staging_named_operators','INSERT') or has_table_privilege('service_role','public.staging_named_operators','INSERT') or has_function_privilege('authenticated','public.staging_named_control_action(uuid,uuid,text,uuid,text,text)','EXECUTE') then raise exception 'Unsafe grant';end if;
end;$test$;
set local role service_role;
do $test$ begin
 begin perform public.staging_named_control_action(gen_random_uuid(),gen_random_uuid(),'activate_case',gen_random_uuid(),'awaiting_review');raise exception 'TEST_FAIL';exception when raise_exception then if sqlerrm<>'Named operator required' then raise;end if;end;
end;$test$;
reset role;
rollback;
select 'PASS: customer exclusion, unknown operator, non-escalation, browser RPC restriction, service action denial' as result;
