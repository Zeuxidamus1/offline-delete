-- STAGING DESIGN ONLY. Do not apply until the webhook, authorization readers,
-- cancellation/refund logic and customer UI use this journal consistently.
-- The existing signed authorization remains immutable.
create table public.staging_plan_change_journal (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id),
 membership_id uuid not null references public.customer_memberships(id),
 case_id uuid not null references public.subscription_cases(id),
 authorization_id uuid not null references public.subscription_authorizations(id),
 old_plan text not null check(old_plan in ('basic_monthly','plus_monthly')),
 new_plan text not null check(new_plan in ('basic_monthly','plus_monthly') and new_plan<>old_plan),
 subscription_id text not null check(subscription_id ~ '^sub_[A-Za-z0-9]+$'),
 subscription_item_id text not null check(subscription_item_id ~ '^si_[A-Za-z0-9]+$'),
 stripe_customer_id text not null check(stripe_customer_id ~ '^cus_[A-Za-z0-9]+$'),
 prior_invoice_id text not null check(prior_invoice_id ~ '^in_[A-Za-z0-9]+$'),
 new_invoice_id text check(new_invoice_id ~ '^in_[A-Za-z0-9]+$'),
 period_start timestamptz not null,
 period_end timestamptz not null,
 quoted_at timestamptz not null,
 expires_at timestamptz not null,
 proration_cents integer not null,
 amount_due_cents integer not null check(amount_due_cents>=0),
 target_monthly_cents integer not null,
 state text not null default 'quoted' check(state in ('quoted','applying','applied','declined','expired','review_required')),
 consent_version text,
 consent_text text,
 signed_at timestamptz,
 completed_at timestamptz,
 created_at timestamptz not null default now(),
 check(period_start<=quoted_at and quoted_at<expires_at and expires_at<=period_end and expires_at<=quoted_at+interval '5 minutes'),
 check((new_plan='basic_monthly' and target_monthly_cents=1299) or (new_plan='plus_monthly' and target_monthly_cents=1999)),
 check(state in ('quoted','expired') or (consent_version is not null and consent_text is not null and signed_at is not null)),
 check(state<>'applied' or (completed_at is not null and new_invoice_id is not null))
);
alter table public.staging_plan_change_journal enable row level security;
revoke all on public.staging_plan_change_journal from public,anon,authenticated;
grant select,insert,update on public.staging_plan_change_journal to service_role;
-- A second request cannot start while a prior mutation or ambiguous outcome
-- is outstanding. Expired quotes must be explicitly expired under the lock.
create unique index staging_plan_change_one_unresolved
 on public.staging_plan_change_journal(membership_id)
 where state in ('quoted','applying','review_required');
create index staging_plan_change_history on public.staging_plan_change_journal(user_id,membership_id,completed_at desc);
-- No direct client grants or policies. All operations must authenticate the
-- customer, check ownership, and use a service-only atomic claim/reconcile RPC.
