begin;
set local role service_role;
do $test$
declare u uuid;m uuid;c uuid; r jsonb;
begin
 select user_id into strict u from public.staging_phase2_allowed_users;
 select id into strict m from public.customer_memberships where user_id=u and status='active';
 if public.staging_account_export(gen_random_uuid()) is not null then raise exception 'Export owner failure';end if;
 r:=public.staging_account_export(u);
 if r->'profile'->>'first_name'<>'Fictional' or jsonb_array_length(r->'memberships')<>1 then raise exception 'Export account mismatch';end if;
 perform public.staging_phase2_sign(u,m,'Fictional Basic','subscription-removal-v1',true);
 select id into strict c from public.subscription_cases where membership_id=m;
 insert into public.support_tickets(user_id,subscription_case_id,category,subject,message) values(u,c,'other','Synthetic export ticket','Fictional data export test');
 r:=public.staging_account_export(u);
 if jsonb_array_length(r->'cases')<>1 or jsonb_array_length(r->'tasks')<>2 or jsonb_array_length(r->'authorizations')<>1 or jsonb_array_length(r->'tickets')<>1 or jsonb_array_length(r->'history')<>2 then raise exception 'Export record coverage';end if;
 if r::text ~ 'stripe_customer_id|stripe_subscription_id|internal_note|service_role|access_token' then raise exception 'Internal fields leaked';end if;
 if has_function_privilege('anon','public.staging_account_export(uuid)','execute') or has_function_privilege('authenticated','public.staging_account_export(uuid)','execute') then raise exception 'Direct export access';end if;
end;$test$;
reset role;rollback;
select 'PASS: export scope, owner denial, membership, case, tasks, history, consent, ticket data, internal field exclusion, browser privileges' as result;
