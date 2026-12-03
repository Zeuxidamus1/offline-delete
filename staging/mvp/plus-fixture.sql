-- STAGING ONLY: prepare the already-created synthetic Plus identity; no membership or case.
insert into public.customer_profiles(user_id,first_name,last_name,customer_id,customer_number,consent_to_search)
select id,'Fictional','Plus',2,'900002',true from auth.users where id='7f4eeec2-a95a-4d72-9b61-d08e4d5d7398' and email='test.plus@example.com' and email_confirmed_at is not null on conflict(user_id) do nothing;
insert into public.customer_plan_selections(user_id,plan_code)
select id,'plus_monthly' from auth.users where id='7f4eeec2-a95a-4d72-9b61-d08e4d5d7398' and email='test.plus@example.com' and email_confirmed_at is not null on conflict(user_id) do nothing;