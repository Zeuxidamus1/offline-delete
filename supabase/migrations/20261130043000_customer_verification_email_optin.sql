-- PrivacyDucks opt-in verification email: consent and exactly-once manual dispatch ledger.
-- No real customer rows, email messages, provider submissions, or scheduling.
create table if not exists public.customer_verification_email_preferences (
 user_id uuid primary key references auth.users(id) on delete cascade,
 enabled boolean not null default false,
 consented_at timestamptz,
 disabled_at timestamptz,
 updated_at timestamptz not null default now(),
 check (not enabled or consented_at is not null)
);
create table if not exists public.customer_verification_email_deliveries (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete restrict,
 action_id uuid not null references public.customer_verification_actions(id) on delete restrict,
 event_key text not null unique,
 event_kind text not null check(event_kind in ('assignment','followup')),
 status text not null default 'sending'
   check(status in ('sending','sent','needs_review')),
 attempted_at timestamptz not null default now(),
 sent_at timestamptz,
 failure_kind text,
 check((status='sent' and sent_at is not null) or
       (status<>'sent' and sent_at is null))
);
create index if not exists verification_email_deliveries_user_idx
 on public.customer_verification_email_deliveries(user_id,attempted_at desc);
alter table public.customer_verification_email_preferences enable row level security;
alter table public.customer_verification_email_deliveries enable row level security;
revoke all on public.customer_verification_email_preferences from public,anon,authenticated;
revoke all on public.customer_verification_email_deliveries from public,anon,authenticated;
grant select,insert,update on public.customer_verification_email_preferences to service_role;
grant select,insert,update on public.customer_verification_email_deliveries to service_role;
comment on table public.customer_verification_email_preferences is
 'Customer-only explicit email opt-in. Do not use for marketing or provider verification codes.';
comment on table public.customer_verification_email_deliveries is
 'Admin-triggered generic notification attempt ledger, event-key dedupe. No addresses, subjects, OTPs, provider links, customer names, or email bodies.';
