-- STAGING ONLY: one unresolved membership per customer. Do not merge into production.
create unique index staging_one_open_membership_per_user on public.customer_memberships(user_id)
 where status in ('incomplete','trialing','active','past_due','unpaid');
