-- STAGING ONLY; no persistent customer changes.
begin;
set local role service_role;
do $test$
declare u uuid; m uuid; sub text; c uuid; t uuid; j jsonb; i int; n int; fake uuid:=gen_random_uuid();
begin
 select user_id into strict u from public.staging_phase2_allowed_users;
 select id,stripe_subscription_id into strict m,sub from public.customer_memberships where user_id=u and status='active';
 -- Duplicate open membership and duplicate webhook receipt constraints.
 begin insert into public.customer_memberships(user_id,plan_code,status,stripe_subscription_id) values(u,'plus_monthly','active','sub_fixture_duplicate');raise exception 'TEST_FAIL';exception when unique_violation then null;end;
 insert into public.subscription_billing_events(stripe_event_id,event_type,subscription_id) values('evt_fixture_regression','invoice.paid',sub);
 begin insert into public.subscription_billing_events(stripe_event_id,event_type,subscription_id) values('evt_fixture_regression','invoice.paid',sub);raise exception 'TEST_FAIL';exception when unique_violation then null;end;
 insert into public.subscription_refund_requests(user_id,stripe_subscription_id,stripe_invoice_id,eligibility,status) values(u,sub,'in_fixture_regression','initial_30_days','pending');
 begin insert into public.subscription_refund_requests(user_id,stripe_subscription_id,stripe_invoice_id,eligibility,status) values(u,sub,'in_fixture_regression','initial_30_days','pending');raise exception 'TEST_FAIL';exception when unique_violation then null;end;
 -- Existing membership remains active; create a simulated case only inside rollback.
 perform public.staging_phase2_sign(u,m,'Fictional Basic','subscription-removal-v1',true);
 select id into strict c from public.subscription_cases where membership_id=m;
 insert into public.support_tickets(user_id,subscription_case_id,category,subject,message) values(u,c,'removal','Fixture question','Synthetic support ticket only') returning id into t;
 if not exists(select 1 from public.support_tickets st join public.customer_profiles p on p.user_id=st.user_id join public.subscription_cases sc on sc.id=st.subscription_case_id where st.id=t and p.customer_number is not null and sc.case_number is not null) then raise exception 'Ticket context failed';end if;
 begin insert into public.support_tickets(user_id,subscription_case_id,category,subject,message) values(u,fake,'removal','Fixture question','Synthetic support ticket only');raise exception 'TEST_FAIL';exception when raise_exception then if sqlerrm<>'Case is not available' then raise;end if;end;
 begin perform public.staging_support_reply(t,fake,'customer','Synthetic reply');raise exception 'TEST_FAIL';exception when raise_exception then if sqlerrm<>'Ticket unavailable' then raise;end if;end;
 perform public.staging_support_reply(t,null,'operator','Synthetic operator response');
 if (select status from public.support_tickets where id=t)<>'waiting_customer' then raise exception 'Operator reply failed';end if;
 perform public.staging_support_reply(t,u,'customer','Synthetic customer response');
 if (select status from public.support_tickets where id=t)<>'open' then raise exception 'Customer reply failed';end if;
 for i in 1..4 loop insert into public.support_tickets(user_id,category,subject,message) values(u,'other','Fixture question','Synthetic support ticket only');end loop;
 begin insert into public.support_tickets(user_id,category,subject,message) values(u,'other','Fixture question','Synthetic support ticket only');raise exception 'TEST_FAIL';exception when raise_exception then if sqlerrm<>'Ticket limit reached' then raise;end if;end;
 if has_table_privilege('authenticated','public.support_tickets','INSERT') or has_function_privilege('authenticated','public.staging_support_reply(uuid,uuid,text,text)','EXECUTE') then raise exception 'Ticket browser privilege';end if;
 insert into public.staging_reminder_ledger(event_key,status,due_at,expires_at,opted_in,attempted_at) values
 ('fixture:due','queued','2026-12-01','2026-12-05',true,null),
 ('fixture:expired','queued','2026-12-01','2026-12-02',true,null),
 ('fixture:optout','queued','2026-12-01',null,false,null),
 ('fixture:future','queued','2026-12-05',null,true,null),
 ('fixture:uncertain','sending','2026-12-01',null,true,'2026-12-02');
 j:=public.staging_reminder_tick('2026-12-03','success');
 if j->>'simulated_attempts'<>'1' or j->>'expired'<>'1' or j->>'uncertain'<>'1' or j->>'external_emails'<>'0' then raise exception 'Reminder selection failed';end if;
 j:=public.staging_reminder_tick('2026-12-03','success');
 if j->>'simulated_attempts'<>'0' then raise exception 'Duplicate reminder';end if;
 insert into public.staging_reminder_ledger(event_key,status,due_at,opted_in) values('fixture:failure','queued','2026-12-01',true);
 j:=public.staging_reminder_tick('2026-12-03','failure');
 if (select status from public.staging_reminder_ledger where event_key='fixture:failure')<>'needs_review' then raise exception 'Failure handling failed';end if;
 j:=public.staging_reminder_tick('2026-12-03','success');
 if j->>'simulated_attempts'<>'0' then raise exception 'Unsafe retry';end if;
end;$test$;
reset role;
rollback;
select 'PASS: duplicate membership, duplicate webhook, duplicate refund, ticket case/customer context, case ownership, reply ownership, operator/customer reply transitions, daily cap, browser restrictions, reminder due/expiry/opt-out/future/uncertain, duplicate prevention, failed delivery, no retry' as result;
