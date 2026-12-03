-- STAGING ONLY: read-only deletion scope, not execution or cancellation.
create function public.staging_deletion_preview(p_user uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
select jsonb_build_object('sandbox',true,'mode','inventory_only','deletion_performed',false,'billing_changed',false,
 'account',1,'active_memberships',(select count(*) from public.customer_memberships m where m.user_id=u.user_id and m.status in ('active','trialing','past_due','unpaid','incomplete')),
 'profiles',(select count(*) from public.customer_profiles p where p.user_id=u.user_id),
 'authorizations',(select count(*) from public.subscription_authorizations a where a.user_id=u.user_id),
 'cases',(select count(*) from public.subscription_cases c where c.user_id=u.user_id),
 'tasks',(select count(*) from public.subscription_site_tasks t where t.user_id=u.user_id),
 'support_tickets',(select count(*) from public.support_tickets t where t.user_id=u.user_id),
 'task_history',(select count(*) from public.staging_task_history h join public.subscription_site_tasks t on t.id=h.task_id where t.user_id=u.user_id),
 'verification_requests',(select count(*) from public.staging_verification_requests v join public.subscription_site_tasks t on t.id=v.task_id where t.user_id=u.user_id),
 'unresolved_dependencies',jsonb_build_array('Confirm identity and scope','Resolve billing separately','Revoke active authorization and sessions before execution','Inventory storage, mail, backups, providers and legal holds','Approve retention periods and minimum evidence requirements','No deletion executor enabled'))
from public.staging_phase2_allowed_users u where u.user_id=p_user;
$$;
revoke all on function public.staging_deletion_preview(uuid) from public,anon,authenticated;
grant execute on function public.staging_deletion_preview(uuid) to service_role;
create function public.staging_customer_verification_queue(p_user uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
select jsonb_build_object('sandbox',true,'requests',coalesce((select jsonb_agg(jsonb_build_object('task_id',t.id,'provider',t.site_slug,'case_number',c.case_number,'status',v.status,'deadline',v.deadline_at,'overdue',v.deadline_at<=now() and v.status in ('awaiting_customer','ready_for_operator')) order by v.requested_at desc) from public.staging_verification_requests v join public.subscription_site_tasks t on t.id=v.task_id join public.subscription_cases c on c.id=t.case_id and c.user_id=t.user_id where t.user_id=p_user),'[]'::jsonb))
from public.staging_phase2_allowed_users u where u.user_id=p_user;
$$;
revoke all on function public.staging_customer_verification_queue(uuid) from public,anon,authenticated;
grant execute on function public.staging_customer_verification_queue(uuid) to service_role;
