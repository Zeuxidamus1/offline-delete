begin;
do $$
declare b uuid:='33abdba2-1d4a-4a06-bf4e-521c878007c8'; p uuid:='7f4eeec2-a95a-4d72-9b61-d08e4d5d7398'; x jsonb;y jsonb; z jsonb; before_rows jsonb; after_rows jsonb; i uuid; c uuid;
begin
 select jsonb_agg(to_jsonb(m) order by m.id) into before_rows from public.customer_memberships m where m.user_id in(b,p);
 x:=public.staging_deletion_preview(b);y:=public.staging_deletion_preview(p);
 if x->>'mode'<>'inventory_only' or y->>'deletion_performed'<>'false' or x->>'execution_enabled'<>'false' or x->>'active_memberships'<>'1' or y->>'active_memberships'<>'1' then raise exception 'Invalid preview';end if;
 if x->>'cases'<>'1' or y->>'cases'<>'2' or x->>'tasks'<>'2' or y->>'tasks'<>'4' then raise exception 'Incorrect owner inventory';end if;
 if public.staging_deletion_preview(gen_random_uuid()) is not null or public.staging_deletion_preview('95da6ab2-79e9-419f-8f4d-2257830f55b0') is not null then raise exception 'Unknown or admin owner exposed';end if;
 if (x->'billing_records'->>'billing_events')::int<1 or (y->'billing_records'->>'billing_events')::int<1 then raise exception 'Billing events missing';end if;
 select id into strict c from public.subscription_cases where user_id=p and case_number='26-000003' and status='active';
 insert into public.subscription_custom_requests(case_id,user_id,listing_url,site_name,billing_period_start,slot,status) values(c,p,'https://custom.example.invalid/listing/retention-test','Fictional Custom Directory',now(),1,'review_needed') returning id into i;
 z:=public.staging_deletion_preview(p);
 if (z->'operational_records'->>'custom_requests')::int<>(y->'operational_records'->>'custom_requests')::int+1 or public.staging_deletion_preview(b)->'operational_records'->>'custom_requests'<>x->'operational_records'->>'custom_requests' then raise exception 'Cross-owner custom inventory';end if;
 select jsonb_agg(to_jsonb(m) order by m.id) into after_rows from public.customer_memberships m where m.user_id in(b,p);
 if before_rows is distinct from after_rows then raise exception 'Billing mutated';end if;
 if has_function_privilege('anon','public.staging_deletion_preview(uuid)','EXECUTE') or has_function_privilege('authenticated','public.staging_deletion_preview(uuid)','EXECUTE') then raise exception 'Public execute';end if;
end $$;
select 'PASS: owner-scoped inventory, expanded billing and custom records, unknown/admin denied, no billing mutations, service-only access' as result;
rollback;