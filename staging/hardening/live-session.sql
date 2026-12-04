-- STAGING ONLY. Service-side live session check, no browser privileges.
-- Grant only nonsecret columns required to test whether a verified session still exists.
grant select (id,user_id,aal,not_after) on auth.sessions to service_role;
create function public.staging_live_admin_session(p_user uuid,p_session uuid)
returns boolean language sql stable security invoker set search_path='' as $$
select public.staging_named_operator_allowed(p_user) and exists(
 select 1 from auth.sessions s where s.id=p_session and s.user_id=p_user
 and s.aal='aal2' and (s.not_after is null or s.not_after>now())
);
$$;
revoke all on function public.staging_live_admin_session(uuid,uuid) from public,anon,authenticated;
grant execute on function public.staging_live_admin_session(uuid,uuid) to service_role;