# Staging monitoring scheduler pilot
Status: installed and verified on Dec 3, 2026 CST (Dec 4 UTC).
- Scope: fictional renewal case 26-000004, fixture-alpha only, explicitly tagged synthetic monitoring pilot. No provider network calls, no billing changes.
- Job name: privacyducks-staging-monitoring-pilot. Daily schedule: 0 12 * * * (cron timezone per database).
- Existing eligibility and observation RPCs enforce paid active membership, signed authorization, consent, verified fictional provider and monthly cadence. The synthetic absence result is not real evidence.
- Rollback testing: past_due skipped, active recovered, duplicate prevention, 30-day cadence and denied client permissions all passed.
- Cron recorded two successful runs, first completed one synthetic observation, second completed zero (not due); external_requests=0 on both. First observed 2026-12-04 05:10:19 UTC, next due 2027-01-03 05:10:19 UTC.
- A fictional site task was explicitly seeded with synthetic verification references and internal note so the first scheduled run had eligible work.
- Pause only this job: `select cron.alter_job(job_id:=jobid,active:=false) from cron.job where jobname='privacyducks-staging-monitoring-pilot';`
- Inspect runs: `select * from privacyducks_staging_scheduler.runs order by ran_at desc limit 10;`
- The run log retains 14 days. The private schema is intentionally inaccessible to client roles.
- Production launch requires separate approved real provider adapters, live dispatch and billing approval; this pilot is not an automated real-world scan. Global subscription monitoring enablement is unchanged.
