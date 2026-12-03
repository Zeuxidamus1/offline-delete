-- STAGING ONLY. Customer-owned export, limited to the known fictional subscription workflow.
create function public.staging_account_export(p_user uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
with owned as (select user_id from public.staging_phase2_allowed_users where user_id=p_user),
cases as (select c.* from public.subscription_cases c join owned u using(user_id)),
tasks as (select t.* from public.subscription_site_tasks t join cases c on c.id=t.case_id and c.user_id=t.user_id),
tickets as (select t.* from public.support_tickets t join owned u using(user_id))
select jsonb_build_object('sandbox',true,'generated_at',now(),'scope','fictional subscription workflow only; excludes external systems and internal security records',
'profile',(select jsonb_build_object('first_name',p.first_name,'middle_name',p.middle_name,'last_name',p.last_name,'customer_number',p.customer_number,'consent_to_search',p.consent_to_search) from public.customer_profiles p where p.user_id=u.user_id),
'memberships',coalesce((select jsonb_agg(jsonb_build_object('plan',m.plan_code,'status',m.status,'current_period_end',m.current_period_end,'cancel_at_period_end',m.cancel_at_period_end)) from public.customer_memberships m where m.user_id=u.user_id),'[]'::jsonb),
'authorizations',coalesce((select jsonb_agg(jsonb_build_object('signed_name',a.signed_name,'version',a.version,'consent_text',a.consent_text,'signed_at',a.signed_at,'revoked_at',a.revoked_at)) from public.subscription_authorizations a where a.user_id=u.user_id),'[]'::jsonb),
'cases',coalesce((select jsonb_agg(jsonb_build_object('case_number',case_number,'status',status,'created_at',created_at)) from cases),'[]'::jsonb),
'tasks',coalesce((select jsonb_agg(jsonb_build_object('case_number',c.case_number,'provider',t.site_slug,'status',t.status,'verified_at',t.verified_at)) from tasks t join cases c on c.id=t.case_id),'[]'::jsonb),
'history',coalesce((select jsonb_agg(jsonb_build_object('provider',t.site_slug,'from',h.old_status,'to',h.new_status,'recorded_at',h.recorded_at)) from public.staging_task_history h join tasks t on t.id=h.task_id),'[]'::jsonb),
'tickets',coalesce((select jsonb_agg(jsonb_build_object('subject',t.subject,'message',t.message,'status',t.status,'replies',coalesce((select jsonb_agg(jsonb_build_object('author_role',r.author_role,'message',r.message,'created_at',r.created_at) order by r.created_at) from public.staging_support_replies r where r.ticket_id=t.id),'[]'::jsonb))) from tickets t),'[]'::jsonb),
'verification',coalesce((select jsonb_agg(jsonb_build_object('provider',t.site_slug,'status',v.status,'deadline',v.deadline_at)) from public.staging_verification_requests v join tasks t on t.id=v.task_id),'[]'::jsonb),
'refund_requests',coalesce((select jsonb_agg(jsonb_build_object('status',r.status,'eligibility',r.eligibility,'requested_at',r.requested_at)) from public.subscription_refund_requests r where r.user_id=u.user_id),'[]'::jsonb))
from owned u;
$$;
revoke all on function public.staging_account_export(uuid) from public,anon,authenticated;
grant execute on function public.staging_account_export(uuid) to service_role;
