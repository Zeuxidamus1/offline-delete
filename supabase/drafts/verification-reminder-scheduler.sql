-- DRAFT ONLY. No cron installation on production by this file.
create table public.verification_scheduler_lease (
 id integer primary key check(id=1),
 token uuid,
 locked_until timestamptz not null default '1970-01-01T00:00:00Z'
);
insert into public.verification_scheduler_lease(id) values(1);
alter table public.verification_scheduler_lease enable row level security;
revoke all on public.verification_scheduler_lease from public,anon,authenticated;
grant select,update on public.verification_scheduler_lease to service_role;
-- After isolated staging and explicit approval, provision dedicated
-- verification_reminder_worker_secret and project_url in Vault.
-- Never put a service-role credential into the HTTP queue.
-- Review net.http_request_queue and Vault grants before activation.
-- Install an hourly job in staging first (uncomment only after review):
/*
select cron.schedule('privacyducks-verification-reminders','17 * * * *',$job$
 select net.http_post(
  url := (select decrypted_secret from vault.decrypted_secrets where name='verification_reminder_project_url') || '/functions/v1/verification-reminder-worker',
  headers := jsonb_build_object('Content-Type','application/json','x-verification-worker-secret',
     (select decrypted_secret from vault.decrypted_secrets where name='verification_reminder_worker_secret')),
  body := '{}'::jsonb, timeout_milliseconds := 180000
 );
$job$);
*/
