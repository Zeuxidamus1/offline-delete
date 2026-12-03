-- STAGING ONLY: isolated reminder simulator. No email address, mail provider, or cron.
create table public.staging_reminder_ledger(
 event_key text primary key check(event_key ~ '^fixture:[a-z0-9:_-]+$'),
 status text not null check(status in ('queued','sending','simulated_delivered','needs_review','expired')),
 due_at timestamptz not null,
 expires_at timestamptz,
 opted_in boolean not null,
 attempted_at timestamptz,
 check(expires_at is null or expires_at>due_at)
);
alter table public.staging_reminder_ledger enable row level security;
revoke all on public.staging_reminder_ledger from public,anon,authenticated;
grant select,insert,update on public.staging_reminder_ledger to service_role;
create function public.staging_reminder_tick(p_now timestamptz,p_result text default 'success')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare expired_count int; uncertain_count int; sent_count int; result_status text;
begin
 if p_now is null or p_result is null or p_result not in ('success','failure') then raise exception 'Invalid simulation';end if;
 perform pg_catalog.pg_advisory_xact_lock(71924,1);
 update public.staging_reminder_ledger set status='expired' where status='queued' and expires_at<=p_now;
 get diagnostics expired_count=row_count;
 update public.staging_reminder_ledger set status='needs_review' where status='sending' and attempted_at<=p_now-interval '15 minutes';
 get diagnostics uncertain_count=row_count;
 result_status:=case when p_result='success' then 'simulated_delivered' else 'needs_review' end;
 with due as (select event_key from public.staging_reminder_ledger where status='queued' and opted_in and due_at<=p_now and (expires_at is null or expires_at>p_now) order by due_at,event_key limit 6 for update)
 update public.staging_reminder_ledger l set status=result_status,attempted_at=p_now from due where l.event_key=due.event_key;
 get diagnostics sent_count=row_count;
 return jsonb_build_object('simulated_attempts',sent_count,'expired',expired_count,'uncertain',uncertain_count,'external_emails',0);
end;$$;
revoke all on function public.staging_reminder_tick(timestamptz,text) from public,anon,authenticated;
grant execute on function public.staging_reminder_tick(timestamptz,text) to service_role;
