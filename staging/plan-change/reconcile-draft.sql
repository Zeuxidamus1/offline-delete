-- STAGING DRAFT, depends on journal-draft.sql. Not deployed.
-- A completed journal row is a signed plan-specific addendum, not a rewrite
-- of the original authorization document.
create or replace function public.staging_effective_authorized_plan(p_user uuid,p_membership uuid,p_authorization uuid)
returns text language sql stable set search_path='' as $$
 select coalesce((
  select j.new_plan from public.staging_plan_change_journal j
  where j.user_id=a.user_id and j.membership_id=a.membership_id and j.authorization_id=a.id
    and j.state='applied' and j.signed_at is not null
  order by j.completed_at desc,j.id desc limit 1
 ),a.plan_code)
 from public.subscription_authorizations a
 where a.user_id=p_user and a.membership_id=p_membership and a.id=p_authorization
   and a.signed_at is not null and a.revoked_at is null
$$;
revoke all on function public.staging_effective_authorized_plan(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.staging_effective_authorized_plan(uuid,uuid,uuid) to service_role;

-- Requires prior authenticated server-issued quote and an explicit matching
-- customer confirmation. Never use a client-supplied user id as authentication.
create or replace function public.staging_claim_plan_change(p_user uuid,p_request uuid,p_target text,p_monthly integer,p_due integer,p_proration integer,p_accepted boolean)
returns jsonb language plpgsql set search_path='' as $$
declare j public.staging_plan_change_journal%rowtype; m public.customer_memberships%rowtype;
begin
 if p_accepted is distinct from true or not exists(select 1 from public.staging_phase2_allowed_users where user_id=p_user) then raise exception 'Confirmed fictional customer required'; end if;
 select * into j from public.staging_plan_change_journal where id=p_request and user_id=p_user for update;
 if not found or j.state<>'quoted' or j.expires_at<=now() or j.new_plan is distinct from p_target or j.target_monthly_cents is distinct from p_monthly or j.amount_due_cents is distinct from p_due or j.proration_cents is distinct from p_proration then raise exception 'Quote expired, changed or already claimed';end if;
 select * into m from public.customer_memberships where id=j.membership_id and user_id=p_user for update;
 if not found or m.status<>'active' or m.plan_code<>j.old_plan or m.current_period_end is distinct from j.period_end or m.stripe_subscription_id is distinct from j.subscription_id or m.stripe_customer_id is distinct from j.stripe_customer_id or m.cancel_at_period_end then raise exception 'Membership changed';end if;
 if not exists(select 1 from public.subscription_cases c join public.customer_profiles p on p.user_id=c.user_id where c.id=j.case_id and c.user_id=p_user and c.membership_id=m.id and c.authorization_id=j.authorization_id and c.status='active' and p.consent_to_search and public.staging_effective_authorized_plan(p_user,m.id,c.authorization_id)=m.plan_code) then raise exception 'Current authorized case required';end if;
 update public.staging_plan_change_journal set state='applying',consent_version='plan-change-v1',signed_at=now(),
 consent_text='I confirm the quoted change from '||j.old_plan||' to '||j.new_plan||', new recurring amount '||j.target_monthly_cents||' USD cents, immediate quoted amount '||j.amount_due_cents||' USD cents, proration '||j.proration_cents||' USD cents. I authorize eligible removal services under the new plan, subject to verified payment and existing privacy consent.'
 where id=j.id returning * into j;
 return to_jsonb(j);
end $$;
revoke all on function public.staging_claim_plan_change(uuid,uuid,text,integer,integer,integer,boolean) from public,anon,authenticated;
grant execute on function public.staging_claim_plan_change(uuid,uuid,text,integer,integer,integer,boolean) to service_role;

-- Invoke only after independently retrieving and validating the Stripe test
-- subscription and invoice using the same persisted request id. The webhook
-- must route matching price changes here rather than independently upsert plan.
create or replace function public.staging_complete_plan_change(p_user uuid,p_request uuid,p_subscription text,p_invoice text,p_target text)
returns jsonb language plpgsql set search_path='' as $$
declare j public.staging_plan_change_journal%rowtype; m public.customer_memberships%rowtype;
begin
 select * into j from public.staging_plan_change_journal where id=p_request and user_id=p_user for update;
 if not found or not exists(select 1 from public.staging_phase2_allowed_users where user_id=p_user) or j.subscription_id is distinct from p_subscription or j.new_plan is distinct from p_target or p_invoice is null or p_invoice !~ '^in_[A-Za-z0-9]+$' then raise exception 'Reconciliation mismatch';end if;
 if j.state='applied' then
  if j.new_invoice_id is distinct from p_invoice then raise exception 'Conflicting invoice';end if;
  return jsonb_build_object('sandbox',true,'applied',true,'duplicate',true,'plan',j.new_plan);
 end if;
 if j.state not in ('applying','review_required') or j.signed_at is null then raise exception 'No confirmed request';end if;
 select * into m from public.customer_memberships where id=j.membership_id and user_id=p_user for update;
 if not found or m.status<>'active' or m.plan_code<>j.old_plan or m.stripe_subscription_id is distinct from j.subscription_id or m.stripe_customer_id is distinct from j.stripe_customer_id or m.current_period_end is distinct from j.period_end then raise exception 'Membership needs review';end if;
 if not exists(select 1 from public.subscription_cases c join public.customer_profiles p on p.user_id=c.user_id where c.id=j.case_id and c.user_id=p_user and c.membership_id=m.id and c.authorization_id=j.authorization_id and c.status='active' and p.consent_to_search and public.staging_effective_authorized_plan(p_user,m.id,c.authorization_id)=j.old_plan) then raise exception 'Authorization needs review';end if;
 update public.customer_memberships set plan_code=j.new_plan,updated_at=now() where id=m.id and user_id=p_user;
 update public.staging_plan_change_journal set state='applied',new_invoice_id=p_invoice,completed_at=now() where id=j.id;
 return jsonb_build_object('sandbox',true,'applied',true,'duplicate',false,'plan',j.new_plan,'case_id',j.case_id);
end $$;
revoke all on function public.staging_complete_plan_change(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.staging_complete_plan_change(uuid,uuid,text,text,text) to service_role;
