-- STAGING ONLY. Never apply to production.
create table public.staging_phase2_admin_notifications (
 id uuid primary key default gen_random_uuid(),
 case_id uuid not null references public.subscription_cases(id) on delete cascade,
 event_type text not null check(event_type='synthetic_case_ready'),
 status text not null default 'queued_fixture' check(status='queued_fixture'),
 created_at timestamptz not null default now(),
 unique(case_id,event_type)
);
alter table public.staging_phase2_admin_notifications enable row level security;
revoke all on public.staging_phase2_admin_notifications from public,anon,authenticated;
grant select,insert on public.staging_phase2_admin_notifications to service_role;
insert into public.supported_sites(slug,name,domain,search_url,optout_url,search_mode,optout_mode,integration_status,terms_reviewed,guide_steps) values
 ('fixture-alpha','Fictional Directory Alpha','alpha.example.invalid','https://alpha.example.invalid/search','https://alpha.example.invalid/optout','manual_only','guided','verified',true,'["Synthetic fixture only","No external access","No real data","No submission","No removal claim"]'),
 ('fixture-beta','Fictional Directory Beta','beta.example.invalid','https://beta.example.invalid/search','https://beta.example.invalid/optout','manual_only','guided','verified',true,'["Synthetic fixture only","No external access","No real data","No submission","No removal claim"]'),
 ('fixture-unreviewed','Fictional Directory Unreviewed','unreviewed.example.invalid','https://unreviewed.example.invalid/search','https://unreviewed.example.invalid/optout','manual_only','guided','review_pending',false,'["Synthetic fixture only","No external access","No real data","No submission","No removal claim"]');
-- Private allowlist avoids granting service role broad access to auth.users.
create table public.staging_phase2_allowed_users(user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.staging_phase2_allowed_users enable row level security;
revoke all on public.staging_phase2_allowed_users from public,anon,authenticated;
grant select on public.staging_phase2_allowed_users to service_role;
insert into public.staging_phase2_allowed_users select id from auth.users where email='test.basic@example.com' and email_confirmed_at is not null;
-- Caller must authenticate user and verify paid Stripe sandbox subscription.
create function public.staging_phase2_sign(p_user_id uuid,p_membership_id uuid,p_signed_name text,p_consent_version text,p_accepted boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 m record; p record; a record; c record;
 v_name text; v_year text; v_next integer; v_count integer;
 v_consent constant text := 'I authorize Privacyducks to locate public listings associated with my submitted personal information and submit eligible opt-out requests on my behalf under my selected monthly plan. I understand that websites may require my own verification, that removals cannot be guaranteed, that I may revoke future authorization, and that signing does not by itself create a paid subscription.';
begin
 if p_accepted is distinct from true or p_consent_version is distinct from 'subscription-removal-v1' then raise exception 'Explicit authorization required'; end if;
 if not exists(select 1 from public.staging_phase2_allowed_users where user_id=p_user_id) then raise exception 'Fictional staging customer required'; end if;
 select * into m from public.customer_memberships where id=p_membership_id and user_id=p_user_id for update;
 if not found or m.status<>'active' or m.plan_code<>'basic_monthly' or m.stripe_subscription_id is null or m.stripe_customer_id is null or m.current_period_end is null or m.current_period_end<=now() then raise exception 'Active paid membership required'; end if;
 select * into p from public.customer_profiles where user_id=p_user_id for share;
 if not found or p.consent_to_search is distinct from true then raise exception 'Profile consent required'; end if;
 v_name:=pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_signed_name,'')),'[[:space:]]+',' ','g');
 if length(v_name)>150 or lower(v_name)<>lower(pg_catalog.btrim(p.first_name||' '||p.last_name)) then raise exception 'Name does not match profile'; end if;
 select * into a from public.subscription_authorizations where membership_id=m.id for update;
 if found then
   if a.user_id<>p_user_id or a.revoked_at is not null or a.consent_text<>v_consent or a.version<>'subscription-removal-v1' then raise exception 'Authorization unavailable'; end if;
 else
   insert into public.subscription_authorizations(user_id,membership_id,plan_code,signed_name,version,consent_text)
   values(p_user_id,m.id,m.plan_code,v_name,'subscription-removal-v1',v_consent) returning * into a;
 end if;
 select * into c from public.subscription_cases where membership_id=m.id for update;
 if found then
   if c.user_id<>p_user_id or c.authorization_id<>a.id or c.status not in ('awaiting_review','active') then raise exception 'Case unavailable'; end if;
 else
   v_year:=to_char(now() at time zone 'America/Chicago','YY');
   perform pg_catalog.pg_advisory_xact_lock(71923, v_year::integer);
   select coalesce(max(substring(x.case_number from 4)::integer),0)+1 into v_next from (
     select case_number from public.subscription_cases where case_number like v_year||'-%'
     union all select case_number from public.removal_cases where case_number like v_year||'-%'
   ) x;
   if v_next>999999 then raise exception 'Case sequence exhausted';end if;
   insert into public.subscription_cases(user_id,membership_id,authorization_id,case_number,status)
   values(p_user_id,m.id,a.id,v_year||'-'||lpad(v_next::text,6,'0'),'awaiting_review') returning * into c;
 end if;
 insert into public.subscription_site_tasks(case_id,user_id,site_slug,status)
 select c.id,p_user_id,s.slug,'research_needed' from public.supported_sites s
 where (s.slug,s.domain) in (('fixture-alpha','alpha.example.invalid'),('fixture-beta','beta.example.invalid'))
 and s.integration_status='verified' and s.terms_reviewed is true
 on conflict(case_id,site_slug) do nothing;
 select count(*) into v_count from public.subscription_site_tasks where case_id=c.id and user_id=p_user_id;
 if v_count<>2 then raise exception 'Expected two synthetic tasks';end if;
 insert into public.staging_phase2_admin_notifications(case_id,event_type) values(c.id,'synthetic_case_ready') on conflict(case_id,event_type) do nothing;
 return jsonb_build_object('authorized',true,'case_number',c.case_number,'case_status',c.status,'task_count',v_count,'sandbox',true);
end;
$$;
revoke all on function public.staging_phase2_sign(uuid,uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.staging_phase2_sign(uuid,uuid,text,text,boolean) to service_role;
