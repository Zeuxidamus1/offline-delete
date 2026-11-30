-- Applied to the existing Supabase project as migration 20261130010516.
-- No existing jobs or customer records are changed.
alter table public.subscription_browser_jobs
 add column if not exists lease_token_sha256 text,
 add column if not exists lease_expires_at timestamptz,
 add column if not exists lease_attempts smallint not null default 0,
 add column if not exists worker_result_reason text;

alter table public.subscription_browser_jobs
 add constraint subscription_browser_worker_lease_pair
 check ((lease_token_sha256 is null) = (lease_expires_at is null)),
 add constraint subscription_browser_worker_lease_hash
 check (lease_token_sha256 is null or lease_token_sha256 ~ '^[a-f0-9]{64}$'),
 add constraint subscription_browser_worker_attempts
 check (lease_attempts between 0 and 1),
 add constraint subscription_browser_worker_reason
 check (worker_result_reason is null or (char_length(worker_result_reason) between 3 and 80 and worker_result_reason ~ '^[a-z0-9_]+$'));

comment on column public.subscription_browser_jobs.lease_token_sha256 is
 'Single-use 15-minute lease hash; plaintext is never persisted. One attempt per review.';
comment on column public.subscription_browser_jobs.worker_result_reason is
 'Non-personal worker outcome code; never store provider form values or PII.';
