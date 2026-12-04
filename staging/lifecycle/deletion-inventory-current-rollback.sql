begin;
set local role service_role;
do $test$ declare u uuid:='08832044-254c-4b5c-aef1-8fb89435537e'; b uuid:='33abdba2-1d4a-4a06-bf4e-521c878007c8'; p uuid:='7f4eeec2-a95a-4d72-9b61-d08e4d5d7398'; x jsonb; before_b jsonb; before_p jsonb; j uuid; op uuid; begin
x:=public.staging_deletion_preview(u);
if x is null or x->>'execution_enabled'<>'false' or x->>'cases'<>'1' or x->'operational_records'->>'agent_pdf_jobs'<>'0' then raise exception 'Renewal inventory missing';end if;
before_b:=public.staging_deletion_preview(b);before_p:=public.staging_deletion_preview(p);
if (before_b->'billing_records'->>'plan_change_journal')::integer+(before_p->'billing_records'->>'plan_change_journal')::integer<>2 then raise exception 'Plan changes missing';end if;
select user_id into strict op from public.staging_named_operators where enabled;
x:=public.staging_agent_pdf_pilot(op,'prepare','backgroundcheckers.net',null,gen_random_uuid(),repeat('a',64),null);
j:=(x->>'job_id')::uuid;
perform public.staging_agent_pdf_pilot(op,'approve',null,j,gen_random_uuid(),repeat('a',64),null);
x:=public.staging_deletion_preview(u);
if x->'operational_records'->>'agent_pdf_jobs'<>'1' or x->'operational_records'->>'agent_pdf_events'<>'2' then raise exception 'Pilot inventory mismatch';end if;
if before_b is distinct from public.staging_deletion_preview(b) or before_p is distinct from public.staging_deletion_preview(p) then raise exception 'Cross owner inventory';end if;
if public.staging_deletion_preview(gen_random_uuid()) is not null then raise exception 'Unknown owner';end if;
if has_function_privilege('authenticated','public.staging_deletion_preview(uuid)','execute') then raise exception 'Client access';end if;
end $test$;select 'PASS: current fixture inventory, pilot counts, plan history, isolation, no deletion' as result;
rollback;
