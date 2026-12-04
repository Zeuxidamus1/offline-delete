-- STAGING ONLY. Owner-scoped count inventory; no delete, revoke, refund or external action.
create or replace function public.staging_deletion_preview(p_user uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
with owned as (select user_id from public.staging_phase2_allowed_users where user_id=p_user and user_id in ('33abdba2-1d4a-4a06-bf4e-521c878007c8'::uuid,'7f4eeec2-a95a-4d72-9b61-d08e4d5d7398'::uuid,'08832044-254c-4b5c-aef1-8fb89435537e'::uuid)),
members as (select m.* from public.customer_memberships m join owned u using(user_id)),
cases as (select c.* from public.subscription_cases c join owned u using(user_id)),
tasks as (select t.* from public.subscription_site_tasks t join cases c on t.case_id=c.id and t.user_id=c.user_id),
tickets as (select t.* from public.support_tickets t join owned u using(user_id)),
custom as (select r.* from public.subscription_custom_requests r join cases c on r.case_id=c.id and r.user_id=c.user_id),
refunds as (select r.* from public.subscription_refund_requests r join owned u using(user_id)),
observations as (select o.* from public.staging_monitor_observations o join tasks t on t.id=o.task_id),
audit as (select a.* from public.staging_operator_audit a where a.target_id in(select id from cases union select id from tasks union select id from tickets union select id from observations))
select jsonb_build_object('sandbox',true,'mode','inventory_only','deletion_performed',false,'billing_changed',false,'execution_enabled',false,
 'account',1,
 'active_memberships',(select count(*) from members where status in ('active','trialing','past_due','unpaid','incomplete')),
 'profiles',(select count(*) from public.customer_profiles p where p.user_id=u.user_id),
 'authorizations',(select count(*) from public.subscription_authorizations a where a.user_id=u.user_id),
 'cases',(select count(*) from cases),'tasks',(select count(*) from tasks),
 'support_tickets',(select count(*) from tickets),
 'task_history',(select count(*) from public.staging_task_history h join tasks t on t.id=h.task_id),
 'verification_requests',(select count(*) from public.staging_verification_requests v join tasks t on t.id=v.task_id),
 'operational_records',jsonb_build_object(
 'custom_requests',(select count(*) from custom),
 'custom_review_events',(select count(*) from public.staging_custom_review_events e join custom r on r.id=e.request_id),
 'monthly_email_outbox',(select count(*) from public.staging_monthly_email_outbox o join tasks t on t.id=o.task_id),
 'agent_pdf_jobs',(select count(*) from privacyducks_agent_pilot.jobs j join cases c on c.id=j.case_id),
 'agent_pdf_events',(select count(*) from privacyducks_agent_pilot.events e join privacyducks_agent_pilot.jobs j on j.id=e.job_id join cases c on c.id=j.case_id),
 'support_replies',(select count(*) from public.staging_support_replies r join tickets t on t.id=r.ticket_id),
 'monitoring_schedules',(select count(*) from public.monitoring_schedules s where s.user_id=u.user_id),
 'monitoring_observations',(select count(*) from observations),
 'observation_reviews',(select count(*) from public.staging_observation_reviews r join observations o on o.id=r.observation_id),
 'provider_receipts',(select count(*) from public.staging_provider_inbox i join tasks t on t.id=i.task_id),
 'linked_email_intake',(select count(*) from public.staging_email_intake e join tasks t on t.id=e.task_id),
 'reviewed_monthly_mail',(select count(*) from public.staging_monthly_mail_candidates e join tasks t on t.id=e.reviewed_task),
 'unverified_monthly_mail_hints',(select count(*) from public.staging_monthly_mail_candidates e join cases c on c.case_number=e.case_hint where e.reviewed_task is null),
 'case_notifications',(select count(*) from public.staging_phase2_admin_notifications n join cases c on c.id=n.case_id),
 'operator_audit',(select count(*) from audit),
 'named_operator_events',(select count(*) from public.staging_named_operator_events e join audit a on a.request_id=e.request_id)),
 'billing_records',jsonb_build_object(
 'memberships',(select count(*) from members),
 'plan_change_journal',(select count(*) from public.staging_plan_change_journal j join members m on m.id=j.membership_id and m.user_id=j.user_id),
 'cancellation_guards',(select count(*) from public.staging_cancellation_guard g join members m on m.id=g.membership_id and m.user_id=g.user_id),
 'checkout_attempts',(select count(*) from public.subscription_checkout_attempts a where a.user_id=u.user_id),
 'billing_events',(select count(*) from public.subscription_billing_events e where exists(select 1 from members m where m.stripe_subscription_id=e.subscription_id)),
 'refund_requests',(select count(*) from refunds),
 'refund_review_notes',(select count(*) from public.subscription_refund_review_notes n join refunds r using(stripe_invoice_id)),
 'billing_notifications',(select count(*) from public.billing_notification_outbox n where n.user_id=u.user_id),
 'plan_selections',(select count(*) from public.customer_plan_selections s where s.user_id=u.user_id)),
 'legacy_records',jsonb_build_object(
 'authorizations',(select count(*) from public.customer_authorizations a where a.user_id=u.user_id),
 'cases',(select count(*) from public.removal_cases c where c.user_id=u.user_id),
 'case_events',(select count(*) from public.case_events e where e.user_id=u.user_id),
 'custom_requests',(select count(*) from public.custom_removal_requests r where r.user_id=u.user_id)),
 'unresolved_dependencies',jsonb_build_array('Confirm identity, request scope and legal holds','Resolve billing separately and reconcile Stripe','Revoke authorization, pause operations and revoke sessions before execution','Inventory storage, Gmail, logs, backups, providers and vendor copies','Review unlinked or ambiguous mail and reminder ledger manually; hints are not proof of ownership','Approve retention periods and minimal billing/consent evidence','No deletion executor enabled'))
from owned u;
$$;
revoke all on function public.staging_deletion_preview(uuid) from public,anon,authenticated;
grant execute on function public.staging_deletion_preview(uuid) to service_role;