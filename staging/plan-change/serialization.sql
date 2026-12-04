-- STAGING ONLY. No payment or customer data changes.
create table public.staging_cancellation_guard(
 membership_id uuid primary key references public.customer_memberships(id),
 user_id uuid not null references auth.users(id),
 requested_at timestamptz not null default now()
);
alter table public.staging_cancellation_guard enable row level security;
revoke all on public.staging_cancellation_guard from public,anon,authenticated;
grant select,insert on public.staging_cancellation_guard to service_role;
create or replace function public.staging_reserve_cancellation(p_user uuid,p_membership uuid)
returns boolean language plpgsql set search_path='' as $$
declare m public.customer_memberships%rowtype;
begin
 if not exists(select 1 from public.staging_phase2_allowed_users where user_id=p_user) then raise exception 'Fictional account required';end if;
 select * into m from public.customer_memberships where id=p_membership and user_id=p_user for update;
 if not found then raise exception 'Membership unavailable';end if;
 if exists(select 1 from public.staging_plan_change_journal where membership_id=m.id and state in ('applying','review_required')) then raise exception 'Plan change unresolved';end if;
 insert into public.staging_cancellation_guard(membership_id,user_id) values(m.id,p_user) on conflict(membership_id) do nothing;
 return true;
end $$;
revoke all on function public.staging_reserve_cancellation(uuid,uuid) from public,anon,authenticated;
grant execute on function public.staging_reserve_cancellation(uuid,uuid) to service_role;

create or replace function public.staging_save_plan_quote(p_user uuid,p_membership uuid,p_target text,p_item text,p_invoice text,p_start timestamptz,p_end timestamptz,p_quoted timestamptz,p_due integer,p_proration integer)
returns jsonb language plpgsql set search_path='' as $$
declare m public.customer_memberships%rowtype; c public.subscription_cases%rowtype; j public.staging_plan_change_journal%rowtype;
begin
 if not exists(select 1 from public.staging_phase2_allowed_users where user_id=p_user) or p_target not in ('basic_monthly','plus_monthly') then raise exception 'Invalid quote account or plan';end if;
 select * into m from public.customer_memberships where id=p_membership and user_id=p_user for update;
 if not found or m.status<>'active' or m.plan_code=p_target or m.cancel_at_period_end or m.current_period_end is distinct from p_end or p_end<=now() or p_start>p_quoted or p_quoted>now()+interval '5 seconds' or p_quoted<now()-interval '60 seconds' or p_due<0 then raise exception 'Membership or quote changed';end if;
 if exists(select 1 from public.staging_cancellation_guard where membership_id=m.id) then raise exception 'Cancellation already requested';end if;
 select * into c from public.subscription_cases where membership_id=m.id and user_id=p_user and status='active';
 if not found or public.staging_effective_authorized_plan(p_user,m.id,c.authorization_id) is distinct from m.plan_code or not exists(select 1 from public.customer_profiles where user_id=p_user and consent_to_search) then raise exception 'Active authorization required';end if;
 update public.staging_plan_change_journal set state='expired' where membership_id=m.id and state='quoted';
 if exists(select 1 from public.staging_plan_change_journal where membership_id=m.id and state in ('applying','review_required')) then raise exception 'Prior change unresolved';end if;
 insert into public.staging_plan_change_journal(user_id,membership_id,case_id,authorization_id,old_plan,new_plan,subscription_id,subscription_item_id,stripe_customer_id,prior_invoice_id,period_start,period_end,quoted_at,expires_at,proration_cents,amount_due_cents,target_monthly_cents)
 values(p_user,m.id,c.id,c.authorization_id,m.plan_code,p_target,m.stripe_subscription_id,p_item,m.stripe_customer_id,p_invoice,p_start,p_end,p_quoted,least(p_end,p_quoted+interval '5 minutes'),p_proration,p_due,case p_target when 'plus_monthly' then 1999 else 1299 end) returning * into j;
 return to_jsonb(j);
end $$;
revoke all on function public.staging_save_plan_quote(uuid,uuid,text,text,text,timestamptz,timestamptz,timestamptz,integer,integer) from public,anon,authenticated;
grant execute on function public.staging_save_plan_quote(uuid,uuid,text,text,text,timestamptz,timestamptz,timestamptz,integer,integer) to service_role;

create or replace function public.staging_claim_plan_change(p_user uuid,p_request uuid,p_target text,p_monthly integer,p_due integer,p_proration integer,p_accepted boolean)
returns jsonb language plpgsql set search_path='' as $$
declare j public.staging_plan_change_journal%rowtype; m public.customer_memberships%rowtype;
begin
 if p_accepted is distinct from true or not exists(select 1 from public.staging_phase2_allowed_users where user_id=p_user) then raise exception 'Confirmed fictional customer required'; end if;
 select * into j from public.staging_plan_change_journal where id=p_request and user_id=p_user;
 if not found then raise exception 'Quote unavailable';end if;
 select * into m from public.customer_memberships where id=j.membership_id and user_id=p_user for update;
 if not found then raise exception 'Membership unavailable';end if;
 select * into j from public.staging_plan_change_journal where id=p_request and user_id=p_user for update;
 if not found or j.state<>'quoted' or j.expires_at<=now() or j.new_plan is distinct from p_target or j.target_monthly_cents is distinct from p_monthly or j.amount_due_cents is distinct from p_due or j.proration_cents is distinct from p_proration then raise exception 'Quote expired, changed or already claimed';end if;
 if exists(select 1 from public.staging_cancellation_guard g where g.membership_id=m.id) then raise exception 'Cancellation already requested';end if;
 if m.status<>'active' or m.plan_code<>j.old_plan or m.current_period_end is distinct from j.period_end or m.stripe_subscription_id is distinct from j.subscription_id or m.stripe_customer_id is distinct from j.stripe_customer_id or m.cancel_at_period_end then raise exception 'Membership changed';end if;
 if not exists(select 1 from public.subscription_cases c join public.customer_profiles p on p.user_id=c.user_id where c.id=j.case_id and c.user_id=p_user and c.membership_id=m.id and c.authorization_id=j.authorization_id and c.status='active' and p.consent_to_search and public.staging_effective_authorized_plan(p_user,m.id,c.authorization_id)=m.plan_code) then raise exception 'Current authorized case required';end if;
 update public.staging_plan_change_journal set state='applying',consent_version='plan-change-v1',signed_at=now(),
 consent_text='I confirm the quoted change from '||j.old_plan||' to '||j.new_plan||', new recurring amount '||j.target_monthly_cents||' USD cents, immediate quoted amount '||j.amount_due_cents||' USD cents, proration '||j.proration_cents||' USD cents. I authorize eligible removal services under the new plan, subject to verified payment and existing privacy consent.'
 where id=j.id returning * into j;
 return to_jsonb(j);
end $$;
revoke all on function public.staging_claim_plan_change(uuid,uuid,text,integer,integer,integer,boolean) from public,anon,authenticated;
grant execute on function public.staging_claim_plan_change(uuid,uuid,text,integer,integer,integer,boolean) to service_role;


create or replace function public.staging_plan_allows_work(p_user uuid,p_membership uuid,p_authorization uuid,p_plan text)
returns boolean language sql stable set search_path='' as $$
 select coalesce(public.staging_effective_authorized_plan(p_user,p_membership,p_authorization)=p_plan,false)
 and not exists(select 1 from public.staging_plan_change_journal where user_id=p_user and membership_id=p_membership and state in ('applying','review_required'))
$$;
revoke all on function public.staging_plan_allows_work(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.staging_plan_allows_work(uuid,uuid,uuid,text) to service_role;

-- STAGING DRAFT. Requires journal-draft.sql and reconcile-draft.sql.
-- Existing ownership, profile consent, case, expiry and provider checks remain intact.
CREATE OR REPLACE FUNCTION public.staging_ingest_fixture_email(p_key text, p_sender text, p_subject text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare old_row record; v_slug text; match_parts text[]; normalized text; target uuid; outcome text:='quarantined'; why text:='Unrecognized sender or subject';
begin
 if p_key is null or p_key !~ '^fixture:[a-z0-9:_-]{1,100}$' or p_sender is null or length(p_sender)>120 or p_subject is null or length(p_subject)>200 then raise exception 'Invalid synthetic message';end if;
 -- Reject all non-fictional senders before persisting anything.
 if p_sender not in ('receipts@alpha.example.invalid','receipts@beta.example.invalid','unknown@example.invalid') then raise exception 'Synthetic senders only';end if;
 perform pg_catalog.pg_advisory_xact_lock(71930,1);
 select * into old_row from public.staging_email_intake where message_key=p_key;
 if found then
  if old_row.sender<>p_sender or old_row.subject<>p_subject then raise exception 'Message key conflict';end if;
  return jsonb_build_object('status',old_row.status,'duplicate',true,'external_requests',0);
 end if;
 v_slug:=case p_sender when 'receipts@alpha.example.invalid' then 'fixture-alpha' when 'receipts@beta.example.invalid' then 'fixture-beta' else null end;
 match_parts:=regexp_match(p_subject,'^Privacy Ducks case ([0-9]{2})-([0-9]{1,6}) receipt$');
 if v_slug is not null and match_parts is not null then
  normalized:=match_parts[1]||'-'||lpad(match_parts[2],6,'0');
  select t.id into target from public.subscription_site_tasks t join public.subscription_cases c on c.id=t.case_id and c.user_id=t.user_id join public.staging_phase2_allowed_users u on u.user_id=t.user_id join public.supported_sites s on s.slug=t.site_slug
  join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
  join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id and public.staging_plan_allows_work(a.user_id,a.membership_id,a.id,m.plan_code)
  join public.customer_profiles p on p.user_id=c.user_id
  where c.status='active' and m.status='active' and m.current_period_end>now() and m.stripe_subscription_id is not null and m.stripe_customer_id is not null and a.signed_at is not null and a.revoked_at is null and p.consent_to_search is true and c.case_number=normalized and t.site_slug=v_slug and s.integration_status='verified' and s.terms_reviewed and (s.slug,s.domain) in (('fixture-alpha','alpha.example.invalid'),('fixture-beta','beta.example.invalid')) for share of c,m,a,p;
  if found then outcome:='matched_review';why:='Case and fixture matched; manual review required';else why:='No matching eligible case and fixture';end if;
 end if;
 insert into public.staging_email_intake(message_key,sender,subject,task_id,status,reason) values(p_key,p_sender,p_subject,target,outcome,why);
 return jsonb_build_object('status',outcome,'duplicate',false,'external_requests',0);
end;$function$;

CREATE OR REPLACE FUNCTION public.staging_monitor_due_queue()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with eligible as (
 select t.id,t.site_slug,c.case_number,t.verified_at,
 m.status='active' and m.current_period_end>now() and m.stripe_subscription_id is not null and m.stripe_customer_id is not null and c.status='active' and a.signed_at is not null and a.revoked_at is null and public.staging_plan_allows_work(a.user_id,a.membership_id,a.id,m.plan_code) and p.consent_to_search and v.integration_status='verified' and v.terms_reviewed as allowed
 from public.subscription_site_tasks t join public.subscription_cases c on c.id=t.case_id and c.user_id=t.user_id
 join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
 join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id
 join public.customer_profiles p on p.user_id=c.user_id
 join public.staging_phase2_allowed_users u on u.user_id=c.user_id
 join public.supported_sites v on v.slug=t.site_slug
 where t.status='verified_removed' and t.verified_at is not null and t.provider_reference is not null and t.verification_reference is not null
 and (v.slug,v.domain) in (('fixture-alpha','alpha.example.invalid'),('fixture-beta','beta.example.invalid'))
), checks as (
 select e.*,l.outcome,l.observed_at,d.outcome as definitive_outcome,d.id as definitive_id,
 case when l.outcome='inconclusive' then l.observed_at+interval '7 days'
 else greatest(e.verified_at,coalesce(l.observed_at,e.verified_at))+interval '30 days' end as due_at
 from eligible e
 left join lateral (select o.* from public.staging_monitor_observations o where o.task_id=e.id and o.observed_at>=e.verified_at order by o.observed_at desc,o.id desc limit 1) l on true
 left join lateral (select o.* from public.staging_monitor_observations o where o.task_id=e.id and o.observed_at>=e.verified_at and o.outcome in ('present','absent') order by o.observed_at desc,o.id desc limit 1) d on true
)
select jsonb_build_object('sandbox',true,'external_requests',0,'scheduled_dispatch',false,'checks',coalesce(jsonb_agg(jsonb_build_object('task_id',id,'case_number',case_number,'provider',site_slug,'last_observation',observed_at,'last_outcome',outcome,'next_check',due_at,'eligible',allowed is true,'state',case when allowed is not true then 'paused' when definitive_outcome='present' then 'reappearance_review' when due_at<=now() then 'due' else 'not_due' end,'reappearance',coalesce(definitive_outcome='present',false),'review_acknowledged',exists(select 1 from public.staging_observation_reviews r where r.observation_id=definitive_id)) order by case_number,site_slug),'[]'::jsonb)) from checks;
$function$;

CREATE OR REPLACE FUNCTION public.staging_monthly_email_eligible(p_task uuid, p_operator uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare ok uuid;
begin
 if public.staging_named_operator_allowed(p_operator) is not true then return false;end if;
 select st.id into ok from public.subscription_site_tasks st
 join public.subscription_cases c on c.id=st.case_id and c.user_id=st.user_id
 join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
 join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id and public.staging_plan_allows_work(a.user_id,a.membership_id,a.id,m.plan_code)
 join public.customer_profiles p on p.user_id=c.user_id
 join public.staging_phase2_allowed_users u on u.user_id=c.user_id
 join public.supported_sites s on s.slug=st.site_slug
 where st.id=p_task and st.status='ready_to_send' and st.site_slug='fixture-alpha' and s.domain='alpha.example.invalid'
 and s.integration_status='verified' and s.terms_reviewed and c.status='active' and m.status='active' and m.current_period_end>now()
 and m.stripe_subscription_id is not null and m.stripe_customer_id is not null and a.signed_at is not null and a.revoked_at is null and p.consent_to_search
 for share of st,c,m,a,p,s,u;
 return ok is not null;
end $function$;

CREATE OR REPLACE FUNCTION public.staging_monthly_mail_review(p_operator uuid, p_key text, p_task uuid, p_decision text, p_attested boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r record; t uuid;
begin
 if not public.staging_named_operator_allowed(p_operator) then raise exception 'Named operator required';end if;
 select * into r from public.staging_monthly_mail_candidates where message_key=p_key for update;
 if not found or r.state not in ('pending_review','quarantined') then raise exception 'Review unavailable';end if;
 if p_decision='dismiss' and p_task is null then
  update public.staging_monthly_mail_candidates set state='dismissed',reason='operator_dismissed',reviewed_by=p_operator,reviewed_at=now() where message_key=p_key;
  return jsonb_build_object('sandbox',true,'state','dismissed','external_requests',0);
 end if;
 if p_decision is distinct from 'confirm' or p_attested is distinct from true or r.state<>'pending_review' or r.received_at<now()-interval '30 days' then raise exception 'Human match confirmation required';end if;
 select st.id into t from public.subscription_site_tasks st
 join public.subscription_cases c on c.id=st.case_id and c.user_id=st.user_id
 join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
 join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id and public.staging_plan_allows_work(a.user_id,a.membership_id,a.id,m.plan_code)
 join public.customer_profiles p on p.user_id=c.user_id
 join public.staging_phase2_allowed_users u on u.user_id=c.user_id
 join public.supported_sites s on s.slug=st.site_slug
 where st.id=p_task and c.case_number=r.case_hint and st.site_slug=r.provider and c.status='active' and m.status='active' and m.current_period_end>now()
 and m.stripe_subscription_id is not null and m.stripe_customer_id is not null and a.signed_at is not null and a.revoked_at is null and p.consent_to_search
 and (s.slug,s.domain) in (('fixture-alpha','alpha.example.invalid'),('fixture-beta','beta.example.invalid')) and s.integration_status='verified' and s.terms_reviewed
 and exists(select 1 from public.staging_provider_inbox i where i.task_id=st.id and i.kind='simulated_submission_receipt' and i.evidence_ref=st.provider_reference and i.received_at<=r.received_at)
 for share of st,c,m,a,p;
 if t is null then raise exception 'Current authorized matching task and prior receipt required';end if;
 update public.staging_monthly_mail_candidates set state='reviewed',reason='operator_reviewed',reviewed_task=t,reviewed_by=p_operator,reviewed_at=now() where message_key=p_key;
 return jsonb_build_object('sandbox',true,'state','reviewed','external_requests',0,'removed',false,'task_changed',false);
end $function$;

CREATE OR REPLACE FUNCTION public.staging_phase2_sign(p_user_id uuid, p_membership_id uuid, p_signed_name text, p_consent_version text, p_accepted boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 m record; p record; a record; c record;
 v_name text; v_year text; v_next integer; v_count integer;
 v_consent constant text := 'I authorize Privacyducks to locate public listings associated with my submitted personal information and submit eligible opt-out requests on my behalf under my selected monthly plan. I understand that websites may require my own verification, that removals cannot be guaranteed, that I may revoke future authorization, and that signing does not by itself create a paid subscription.';
begin
 if p_accepted is distinct from true or p_consent_version is distinct from 'subscription-removal-v1' then raise exception 'Explicit authorization required'; end if;
 if not exists(select 1 from public.staging_phase2_allowed_users where user_id=p_user_id) then raise exception 'Fictional staging customer required'; end if;
 select * into m from public.customer_memberships where id=p_membership_id and user_id=p_user_id for update;
 if not found or m.status<>'active' or m.plan_code not in ('basic_monthly','plus_monthly') or m.stripe_subscription_id is null or m.stripe_customer_id is null or m.current_period_end is null or m.current_period_end<=now() then raise exception 'Active paid membership required'; end if;
 select * into p from public.customer_profiles where user_id=p_user_id for share;
 if not found or p.consent_to_search is distinct from true then raise exception 'Profile consent required'; end if;
 v_name:=pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_signed_name,'')),'[[:space:]]+',' ','g');
 if length(v_name)>150 or lower(v_name)<>lower(pg_catalog.btrim(p.first_name||' '||p.last_name)) then raise exception 'Name does not match profile'; end if;
 select * into a from public.subscription_authorizations where membership_id=m.id for update;
 if found then
   if a.user_id<>p_user_id or a.revoked_at is not null or a.consent_text<>v_consent or a.version<>'subscription-removal-v1' or public.staging_effective_authorized_plan(p_user_id,m.id,a.id) is distinct from m.plan_code then raise exception 'Authorization unavailable'; end if;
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
$function$;

CREATE OR REPLACE FUNCTION public.staging_record_observation(p_task uuid, p_key text, p_outcome text, p_evidence text, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare t record; prior record; previous record;
begin
 select s.id,s.user_id,s.site_slug,s.status into t from public.subscription_site_tasks s
 join public.subscription_cases c on c.id=s.case_id and c.user_id=s.user_id
 join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
 join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id
 join public.customer_profiles p on p.user_id=c.user_id
 join public.supported_sites v on v.slug=s.site_slug
 join public.staging_phase2_allowed_users u on u.user_id=s.user_id
 where s.id=p_task and c.status='active' and m.status='active'
 and m.current_period_end>now() and m.stripe_subscription_id is not null and m.stripe_customer_id is not null and a.signed_at is not null and public.staging_plan_allows_work(a.user_id,a.membership_id,a.id,m.plan_code) and a.revoked_at is null and p.consent_to_search
 and (v.slug,v.domain) in (('fixture-alpha','alpha.example.invalid'),('fixture-beta','beta.example.invalid'))
 and v.integration_status='verified' and v.terms_reviewed for update of s for share of c,m,a,p,v;
 if not found then raise exception 'Eligible fictional task required';end if;
 if p_at is null or p_at>now() or p_outcome is null or p_outcome not in ('present','absent','inconclusive') or p_key is null or p_key !~ '^fixture:[a-z0-9:_-]+$' or p_evidence is null or p_evidence !~ '^fixture:[a-z0-9:_-]+$' then raise exception 'Invalid fixture observation';end if;
 select * into prior from public.staging_monitor_observations where observation_key=p_key;
 if found then
  if prior.task_id<>p_task or prior.outcome<>p_outcome or prior.evidence_ref<>p_evidence or prior.observed_at<>p_at then raise exception 'Observation key conflict';end if;
  return jsonb_build_object('duplicate',true,'external_requests',0);
 end if;
 select * into previous from public.staging_monitor_observations where task_id=p_task order by observed_at desc,id desc limit 1;
 if found and previous.observed_at>=p_at then raise exception 'Out of order observation';end if;
 insert into public.staging_monitor_observations(task_id,observation_key,observed_at,outcome,evidence_ref) values(p_task,p_key,p_at,p_outcome,p_evidence);
 return jsonb_build_object('duplicate',false,'review_required',p_outcome='present' and (t.status='verified_removed' or previous.outcome='absent'),'external_requests',0);
end;$function$;

CREATE OR REPLACE FUNCTION public.staging_review_custom(p_operator uuid, p_event uuid, p_request uuid, p_expected text, p_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r record; prev record; eligible uuid; next_state text;
begin
 if not public.staging_named_operator_allowed(p_operator) then raise exception 'Named operator required';end if;
 perform pg_catalog.pg_advisory_xact_lock(71932,1);
 select * into prev from public.staging_custom_review_events where event_id=p_event;
 if found then
  if prev.operator_id<>p_operator or prev.request_id<>p_request or prev.old_state<>p_expected or prev.new_state is distinct from (case p_action when 'accept' then 'research_needed' when 'reject' then 'rejected' when 'prepare' then 'manual_action' when 'receipt' then 'submitted' when 'absence' then 'verified_removed' when 'unable' then 'unable_to_verify' else null end) then raise exception 'Conflicting review event';end if;
  return jsonb_build_object('sandbox',true,'status',prev.new_state,'duplicate',true,'external_requests',0);
 end if;
 select * into r from public.subscription_custom_requests where id=p_request for update;
 if not found or not exists(select 1 from public.staging_phase2_allowed_users where user_id=r.user_id) or r.listing_url !~ '^https://custom[.]example[.]invalid/listing/[a-z0-9-]{1,64}$' or r.status is distinct from p_expected then raise exception 'Stale or unavailable request';end if;
 select c.id into eligible from public.subscription_cases c
 join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
 join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id and public.staging_plan_allows_work(a.user_id,a.membership_id,a.id,m.plan_code)
 join public.customer_profiles p on p.user_id=c.user_id join public.staging_phase2_allowed_users u on u.user_id=c.user_id
 where c.id=r.case_id and c.user_id=r.user_id and c.status='active' and m.status='active' and m.plan_code='plus_monthly' and m.current_period_end>now() and a.signed_at is not null and a.revoked_at is null and p.consent_to_search and m.stripe_subscription_id is not null and m.stripe_customer_id is not null for share of c,m,a,p;
 if eligible is null then raise exception 'Active authorized Plus case required';end if;
 next_state:=case
 when r.status='review_needed' and p_action='accept' then 'research_needed'
 when r.status in ('review_needed','research_needed','manual_action') and p_action='reject' then 'rejected'
 when r.status='research_needed' and p_action='prepare' then 'manual_action'
 when r.status='manual_action' and p_action='receipt' then 'submitted'
 when r.status='submitted' and p_action='absence' and exists(select 1 from public.staging_custom_review_events e where e.request_id=r.id and e.new_state='submitted' and r.provider_reference='fixture:custom-receipt:'||e.event_id::text) then 'verified_removed'
 when r.status='submitted' and p_action='unable' then 'unable_to_verify' else null end;
 if next_state is null then raise exception 'Invalid transition';end if;
 update public.subscription_custom_requests set status=next_state,updated_at=now(),
 provider_reference=case when p_action='receipt' then 'fixture:custom-receipt:'||p_event::text else provider_reference end,
 verification_reference=case when p_action='absence' then 'fixture:custom-absence:'||p_event::text else verification_reference end,
 submitted_at=case when p_action='receipt' then now() else submitted_at end,
 verified_at=case when p_action='absence' then now() else verified_at end where id=r.id;
 insert into public.staging_custom_review_events(request_id,event_id,operator_id,old_state,new_state) values(r.id,p_event,p_operator,r.status,next_state);
 return jsonb_build_object('sandbox',true,'status',next_state,'duplicate',false,'external_requests',0);
end $function$;

CREATE OR REPLACE FUNCTION public.staging_submit_custom(p_user uuid, p_case uuid, p_url text, p_start timestamp with time zone, p_end timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare cid uuid; slot_number integer; rid uuid;
begin
 if not exists(select 1 from public.staging_phase2_allowed_users where user_id=p_user) then raise exception 'Plus membership required';end if;
 if p_url is null or p_url !~ '^https://custom[.]example[.]invalid/listing/[a-z0-9-]{1,64}$' then raise exception 'Fictional URL required';end if;
 perform pg_catalog.pg_advisory_xact_lock(71932,1);
 select c.id into cid from public.subscription_cases c
 join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
 join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id and public.staging_plan_allows_work(a.user_id,a.membership_id,a.id,m.plan_code)
 join public.customer_profiles p on p.user_id=c.user_id
 join public.staging_phase2_allowed_users u on u.user_id=c.user_id
 where c.id=p_case and c.user_id=p_user and c.status='active' and m.plan_code='plus_monthly' and m.status='active' and m.current_period_end>now()
 and m.stripe_subscription_id is not null and m.stripe_customer_id is not null and a.signed_at is not null and a.revoked_at is null and p.consent_to_search
 and p_start<=now() and p_end>now() and p_end=m.current_period_end and p_start>=p_end-interval '32 days'
 for share of c,m,a,p;
 if cid is null then raise exception 'Active authorized Plus case required';end if;
 if exists(select 1 from public.subscription_custom_requests where case_id=cid and listing_url=p_url) then raise exception 'Duplicate listing';end if;
 select n into slot_number from generate_series(1,5) n where not exists(select 1 from public.subscription_custom_requests r where r.case_id=cid and r.billing_period_start=p_start and r.slot=n) order by n limit 1;
 if slot_number is null then raise exception 'Five request limit reached';end if;
 insert into public.subscription_custom_requests(case_id,user_id,listing_url,site_name,billing_period_start,slot,status) values(cid,p_user,p_url,'Fictional Custom Directory',p_start,slot_number,'review_needed') returning id into rid;
 return jsonb_build_object('sandbox',true,'accepted',true,'status','review_needed','id',rid);
end $function$;
