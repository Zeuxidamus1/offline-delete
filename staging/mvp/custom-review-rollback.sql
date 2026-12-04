begin;
do $$
declare u uuid:='7f4eeec2-a95a-4d72-9b61-d08e4d5d7398'; basic uuid:='33abdba2-1d4a-4a06-bf4e-521c878007c8'; op uuid:='95da6ab2-79e9-419f-8f4d-2257830f55b0'; c uuid; mid uuid; finish timestamptz; start_at timestamptz; r jsonb; rid uuid; eid uuid:=gen_random_uuid(); k text:='https://custom.example.invalid/listing/test-'||gen_random_uuid()::text; blocked boolean; i int;
begin
 select c1.id,m.id,m.current_period_end into c,mid,finish from public.subscription_cases c1 join public.customer_memberships m on m.id=c1.membership_id where c1.user_id=u and c1.status='active';
 start_at:=finish-interval '31 days';
 if c is null then raise exception 'Missing fixture';end if;
 blocked:=false;begin perform public.staging_submit_custom(basic,c,k,start_at,finish);exception when others then blocked:=sqlerrm='Plus membership required';end;if not blocked then raise exception 'Basic accepted';end if;
 r:=public.staging_submit_custom(u,c,k,start_at,finish);rid:=(r->>'id')::uuid;
 blocked:=false;begin perform public.staging_submit_custom(u,c,k,start_at,finish);exception when others then blocked:=sqlerrm='Duplicate listing';end;if not blocked then raise exception 'Duplicate accepted';end if;
 for i in 2..5 loop perform public.staging_submit_custom(u,c,k||'-'||i,start_at,finish);end loop;
 blocked:=false;begin perform public.staging_submit_custom(u,c,k||'-6',start_at,finish);exception when others then blocked:=sqlerrm='Five request limit reached';end;if not blocked then raise exception 'Limit failed';end if;
 blocked:=false;begin perform public.staging_review_custom(basic,gen_random_uuid(),rid,'review_needed','accept');exception when others then blocked:=sqlerrm='Named operator required';end;if not blocked then raise exception 'Customer review accepted';end if;
 blocked:=false;begin perform public.staging_review_custom(op,gen_random_uuid(),rid,'review_needed','absence');exception when others then blocked:=sqlerrm='Invalid transition';end;if not blocked then raise exception 'Premature removal';end if;
 r:=public.staging_review_custom(op,eid,rid,'review_needed','accept');if r->>'status'<>'research_needed' then raise exception 'Accept failed';end if;
 r:=public.staging_review_custom(op,eid,rid,'review_needed','accept');if r->>'duplicate'<>'true' then raise exception 'Replay failed';end if;
 perform public.staging_review_custom(op,gen_random_uuid(),rid,'research_needed','prepare');
 update public.customer_memberships set status='past_due' where id=mid;
 blocked:=false;begin perform public.staging_review_custom(op,gen_random_uuid(),rid,'manual_action','receipt');exception when others then blocked:=sqlerrm='Active authorized Plus case required';end;if not blocked then raise exception 'Overdue accepted';end if;
 update public.customer_memberships set status='active' where id=mid;
 perform public.staging_review_custom(op,gen_random_uuid(),rid,'manual_action','receipt');
 r:=public.staging_review_custom(op,gen_random_uuid(),rid,'submitted','absence');if r->>'status'<>'verified_removed' or not exists(select 1 from public.subscription_custom_requests where id=rid and verification_reference like 'fixture:custom-absence:%' and provider_reference like 'fixture:custom-receipt:%') then raise exception 'Evidence failed';end if;
end $$;
select 'PASS: Basic denied, duplicate and five cap, named operator, premature absence blocked, idempotency, overdue denied, separate simulated receipt and absence' as result;
rollback;