CREATE OR REPLACE FUNCTION public.staging_submit_renewal_custom(p_user uuid, p_case uuid, p_url text, p_start timestamp with time zone, p_end timestamp with time zone, p_simulated_now timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare cid uuid; slot_number integer; rid uuid;
begin
 if p_user is distinct from '08832044-254c-4b5c-aef1-8fb89435537e'::uuid or p_simulated_now is null or p_start is null or p_end is null or p_simulated_now<now()-interval '30 days' or p_simulated_now>now()+interval '120 days' then raise exception 'Dedicated simulated renewal required';end if;
 if not exists(select 1 from public.staging_phase2_allowed_users where user_id=p_user) then raise exception 'Plus membership required';end if;
 if p_url is null or p_url !~ '^https://custom[.]example[.]invalid/listing/[a-z0-9-]{1,64}$' then raise exception 'Fictional URL required';end if;
 perform pg_catalog.pg_advisory_xact_lock(71932,1);
 select c.id into cid from public.subscription_cases c
 join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
 join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id and public.staging_plan_allows_work(a.user_id,a.membership_id,a.id,m.plan_code)
 join public.customer_profiles p on p.user_id=c.user_id
 join public.staging_phase2_allowed_users u on u.user_id=c.user_id
 where c.id=p_case and c.user_id=p_user and c.status='active' and m.plan_code='plus_monthly' and m.status='active' and m.current_period_end>p_simulated_now
 and m.stripe_subscription_id='sub_1Uio9Q2HuTlbtd8V5jf80RG1' and m.stripe_customer_id='cus_VkIjfn5W2gCqVp' and a.signed_at is not null and a.revoked_at is null and p.consent_to_search
 and p_start<=p_simulated_now and p_end>p_simulated_now and p_end=m.current_period_end and p_start>=p_end-interval '32 days'
 for share of c,m,a,p;
 if cid is null then raise exception 'Active authorized Plus case required';end if;
 if exists(select 1 from public.subscription_custom_requests where case_id=cid and listing_url=p_url) then raise exception 'Duplicate listing';end if;
 select n into slot_number from generate_series(1,5) n where not exists(select 1 from public.subscription_custom_requests r where r.case_id=cid and r.billing_period_start=p_start and r.slot=n) order by n limit 1;
 if slot_number is null then raise exception 'Five request limit reached';end if;
 insert into public.subscription_custom_requests(case_id,user_id,listing_url,site_name,billing_period_start,slot,status) values(cid,p_user,p_url,'Fictional Custom Directory',p_start,slot_number,'review_needed') returning id into rid;
 return jsonb_build_object('sandbox',true,'accepted',true,'status','review_needed','id',rid);
end $function$;
revoke all on function public.staging_submit_renewal_custom(uuid,uuid,text,timestamptz,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.staging_submit_renewal_custom(uuid,uuid,text,timestamptz,timestamptz,timestamptz) to service_role;
