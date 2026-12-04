-- Six-provider supervised agent pilot. Private durable journal, no real dispatch.
create schema if not exists privacyducks_agent_pilot;
revoke all on schema privacyducks_agent_pilot from public,anon,authenticated;
grant usage on schema privacyducks_agent_pilot,privacyducks_provider_review to service_role;
grant select on privacyducks_provider_review.master_registry to service_role;
create table privacyducks_agent_pilot.jobs(
 id uuid primary key default gen_random_uuid(),
 case_id uuid not null references public.subscription_cases(id),
 domain text not null check(domain in ('backgroundcheckers.net','publicsearcher.com','privatereports.com','personsearchers.com','privaterecords.net','peoplesearcher.com')),
 pdf_sha text not null check(pdf_sha ~ '^[0-9a-f]{64}$'),
 state text not null default 'review_needed' check(state in ('review_needed','approved_for_simulation','awaiting_simulated_confirmation','simulated_receipt_recorded')),
 receipt_token uuid unique,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(case_id,domain),
 check((receipt_token is null)=(state in ('review_needed','approved_for_simulation')))
);
create table privacyducks_agent_pilot.events(
 id uuid primary key,
 job_id uuid not null references privacyducks_agent_pilot.jobs(id),
 operator_id uuid not null,
 action text not null check(action in ('prepare','approve','submit','receipt')),
 request_data jsonb not null,
 result_state text not null,
 created_at timestamptz not null default now()
);
alter table privacyducks_agent_pilot.jobs enable row level security;
alter table privacyducks_agent_pilot.events enable row level security;
revoke all on all tables in schema privacyducks_agent_pilot from public,anon,authenticated;
grant select,insert,update on privacyducks_agent_pilot.jobs to service_role;
grant select,insert on privacyducks_agent_pilot.events to service_role;
create function public.staging_agent_pdf_pilot(p_operator uuid,p_action text,p_domain text default null,p_job uuid default null,p_event uuid default null,p_sha text default null,p_receipt uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c record; j privacyducks_agent_pilot.jobs%rowtype; old privacyducks_agent_pilot.events%rowtype; data jsonb; next_state text; result jsonb;
begin
 if not public.staging_named_operator_allowed(p_operator) then raise exception 'Named operator required';end if;
 if p_action not in ('list','context','prepare','approve','submit','receipt') or p_action is null then raise exception 'Unknown action';end if;
 perform pg_catalog.pg_advisory_xact_lock(71939,1);
 select sc.id,sc.user_id,sc.membership_id,sc.authorization_id,sc.case_number,sc.status,
 m.status as membership_status,m.current_period_end,m.plan_code,a.signed_name,a.signed_at,a.version,a.consent_text,a.revoked_at,p.consent_to_search,
 public.staging_plan_allows_work(a.user_id,a.membership_id,a.id,m.plan_code) as authorized_plan
 into strict c from public.subscription_cases sc
 join public.customer_memberships m on m.id=sc.membership_id and m.user_id=sc.user_id
 join public.subscription_authorizations a on a.id=sc.authorization_id and a.user_id=sc.user_id and a.membership_id=m.id
 join public.customer_profiles p on p.user_id=sc.user_id
 join public.staging_phase2_allowed_users u on u.user_id=sc.user_id
 where sc.case_number='26-000004' and sc.user_id='08832044-254c-4b5c-aef1-8fb89435537e'
 and m.stripe_subscription_id='sub_1Uio9Q2HuTlbtd8V5jf80RG1' and m.stripe_customer_id='cus_VkIjfn5W2gCqVp'
 for share of sc,m,a,p;
 if p_action='list' then
 return jsonb_build_object('sandbox',true,'external_requests',0,'case_number',c.case_number,
 'eligible',coalesce(c.status='active' and c.membership_status='active' and c.current_period_end>now() and c.revoked_at is null and c.signed_at is not null and c.authorized_plan and c.consent_to_search,false),
 'jobs',coalesce((select jsonb_agg(jsonb_build_object('id',id,'domain',domain,'state',state,'pdf_sha',pdf_sha,'receipt_token',receipt_token,'updated_at',updated_at) order by domain) from privacyducks_agent_pilot.jobs where case_id=c.id),'[]'::jsonb));
 end if;
 if p_action<>'receipt' and not coalesce(c.status='active' and c.membership_status='active' and c.current_period_end>now() and c.revoked_at is null and c.signed_at is not null and c.authorized_plan and c.consent_to_search,false) then raise exception 'Active authorized fixture required';end if;
 if p_action='context' then
 return jsonb_build_object('sandbox',true,'authorization',jsonb_build_object('id',c.authorization_id,'user_id',c.user_id,'membership_id',c.membership_id,'plan_code',c.plan_code,'signed_name',c.signed_name,'signed_at',c.signed_at,'version',c.version,'consent_text',c.consent_text,'revoked_at',c.revoked_at),'caseRecord',jsonb_build_object('id',c.id,'user_id',c.user_id,'membership_id',c.membership_id,'authorization_id',c.authorization_id,'status',c.status));
 end if;
 if p_event is null then raise exception 'Event ID required';end if;
 data:=jsonb_build_object('domain',p_domain,'job',p_job,'sha',p_sha,'receipt',p_receipt);
 select * into old from privacyducks_agent_pilot.events where id=p_event;
 if found then
 if old.operator_id<>p_operator or old.action<>p_action or old.request_data<>data then raise exception 'Event conflict';end if;
 return jsonb_build_object('sandbox',true,'duplicate',true,'state',old.result_state,'job_id',old.job_id,'external_requests',0);
 end if;
 if p_action='prepare' then
 if p_domain is null or p_domain not in ('backgroundcheckers.net','publicsearcher.com','privatereports.com','personsearchers.com','privaterecords.net','peoplesearcher.com') or p_sha is null or p_sha !~ '^[0-9a-f]{64}$' then raise exception 'Invalid preparation';end if;
 if not exists(select 1 from privacyducks_provider_review.master_registry r where r.domain=p_domain and not r.dispatch_allowed and r.review_state='pending' and r.metadata->'verification_batch_01'->>'candidate_workflow'='supervised_agent_pdf' and r.metadata->'verification_batch_01'->>'evidence_level'='official_form') then raise exception 'Provider review evidence required';end if;
 insert into privacyducks_agent_pilot.jobs(case_id,domain,pdf_sha) values(c.id,p_domain,p_sha) returning * into j;
 next_state:='review_needed';
 else
 select * into strict j from privacyducks_agent_pilot.jobs where id=p_job and case_id=c.id for update;
 if p_action='approve' and j.state='review_needed' and j.pdf_sha=p_sha then next_state:='approved_for_simulation';
 elsif p_action='submit' and j.state='approved_for_simulation' and j.pdf_sha=p_sha then next_state:='awaiting_simulated_confirmation';j.receipt_token:=gen_random_uuid();
 elsif p_action='receipt' and j.state='awaiting_simulated_confirmation' and j.domain=p_domain and j.receipt_token=p_receipt then next_state:='simulated_receipt_recorded';
 else raise exception 'Invalid transition or proof';end if;
 update privacyducks_agent_pilot.jobs set state=next_state,receipt_token=j.receipt_token,updated_at=now() where id=j.id;
 end if;
 insert into privacyducks_agent_pilot.events(id,job_id,operator_id,action,request_data,result_state) values(p_event,j.id,p_operator,p_action,data,next_state);
 return jsonb_build_object('sandbox',true,'duplicate',false,'state',next_state,'job_id',j.id,'external_requests',0);
end $$;
revoke all on function public.staging_agent_pdf_pilot(uuid,text,text,uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.staging_agent_pdf_pilot(uuid,text,text,uuid,uuid,text,uuid) to service_role;
