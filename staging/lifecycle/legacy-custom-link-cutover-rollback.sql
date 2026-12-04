begin;
-- Phase 3D PREPARE only: install a service-only atomic replacement.
-- The old browser RPC remains available until a separately tested cutover.
create or replace function public.submit_custom_removal_link_service(
  p_user_id uuid,
  p_case_id uuid,
  p_listing_url text,
  p_site_name text,
  p_customer_note text default null
) returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
 c record;
 safe_url text := trim(p_listing_url);
 safe_site text := trim(p_site_name);
 safe_note text := nullif(trim(coalesce(p_customer_note,'')), '');
 new_id uuid;
begin
 if p_user_id is null or p_case_id is null then raise exception 'Invalid request'; end if;
 -- Serializes the per-case limit for concurrent browser requests.
 perform pg_advisory_xact_lock(71813, hashtext(p_case_id::text));
 select r.id,r.user_id,r.status,r.payment_status,a.revoked_at,a.signed_at
 into c
 from public.removal_cases r
 join public.customer_authorizations a
   on a.id=r.authorization_id and a.user_id=r.user_id
 where r.id=p_case_id and r.user_id=p_user_id
 for share of r, a;
 if not found or c.payment_status <> 'paid' or
    c.status not in ('paid','active') or c.revoked_at is not null or
    c.signed_at is null then
   raise exception 'An active paid authorized case is required';
 end if;
 if safe_site is null or length(safe_site) < 2 or length(safe_site) > 120 or
    safe_url is null or length(safe_url) < 12 or length(safe_url) > 1500 or
    safe_note is not null and length(safe_note) > 500 then
   raise exception 'Invalid listing details';
 end if;
 if safe_url !~* '^https://[a-z0-9][a-z0-9.-]*[a-z0-9](/[[:graph:]]*)?$' or
    safe_url ~ '[[:space:]<>@#]' or strpos(safe_url, chr(92)) > 0 then
   raise exception 'Use a public HTTPS listing link';
 end if;
 if (select count(*) from public.custom_removal_requests
     where case_id=p_case_id) >= 10 then
   raise exception 'Maximum of 10 custom links for this case';
 end if;
 insert into public.custom_removal_requests
   (case_id,user_id,listing_url,site_name,customer_note)
 values (p_case_id,p_user_id,safe_url,safe_site,safe_note)
 on conflict(case_id,listing_url) do nothing
 returning id into new_id;
 if new_id is null then raise exception 'That link was already submitted for this case'; end if;
 insert into public.case_events(case_id,user_id,event_type,detail)
 values(p_case_id,p_user_id,'custom_link_added',
   'Customer submitted a custom listing link for review.');
 return new_id;
end;
$function$;
-- A new Postgres function otherwise grants EXECUTE to PUBLIC by default.
revoke all on function public.submit_custom_removal_link_service(uuid,uuid,text,text,text)
 from public, anon, authenticated;
grant execute on function public.submit_custom_removal_link_service(uuid,uuid,text,text,text)
 to service_role;
comment on function public.submit_custom_removal_link_service(uuid,uuid,text,text,text)
 is 'Service-only custom link intake. Edge validates JWT. Do not grant EXECUTE to signed-in users.';

do $t$ declare u uuid:='33abdba2-1d4a-4a06-bf4e-521c878007c8'; v uuid:='7f4eeec2-a95a-4d72-9b61-d08e4d5d7398'; a uuid; c uuid; i uuid; blocked boolean; begin
insert into public.customer_authorizations(user_id,signed_name,consent_text) values(u,'Fictional Legacy','Fictional signed permission for rollback-only test.') returning id into a;
insert into public.removal_cases(user_id,authorization_id,status,payment_status) values(u,a,'awaiting_payment','pending') returning id into c;
set local role service_role;
blocked:=false;begin perform public.submit_custom_removal_link_service(u,c,'https://fixture.example.invalid/listing/1','Fictional site',null);exception when others then blocked:=sqlerrm='An active paid authorized case is required';end;if not blocked then raise exception 'Unpaid gate failed';end if;
update public.removal_cases set status='active',payment_status='paid' where id=c;
blocked:=false;begin perform public.submit_custom_removal_link_service(v,c,'https://fixture.example.invalid/listing/1','Fictional site',null);exception when others then blocked:=sqlerrm='An active paid authorized case is required';end;if not blocked then raise exception 'Wrong owner';end if;
update public.customer_authorizations set revoked_at=now() where id=a;
blocked:=false;begin perform public.submit_custom_removal_link_service(u,c,'https://fixture.example.invalid/listing/1','Fictional site',null);exception when others then blocked:=sqlerrm='An active paid authorized case is required';end;if not blocked then raise exception 'Revoked accepted';end if;
update public.customer_authorizations set revoked_at=null where id=a;
i:=public.submit_custom_removal_link_service(u,c,'https://fixture.example.invalid/listing/1','Fictional site',null);
if not exists(select 1 from public.custom_removal_requests where id=i and user_id=u and case_id=c and status='review_needed') then raise exception 'Request missing';end if;
blocked:=false;begin perform public.submit_custom_removal_link_service(u,c,'https://fixture.example.invalid/listing/1','Fictional site',null);exception when others then blocked:=sqlerrm='That link was already submitted for this case';end;if not blocked then raise exception 'Duplicate accepted';end if;
for n in 2..10 loop perform public.submit_custom_removal_link_service(u,c,'https://fixture.example.invalid/listing/'||n,'Fictional site',null);end loop;
blocked:=false;begin perform public.submit_custom_removal_link_service(u,c,'https://fixture.example.invalid/listing/11','Fictional site',null);exception when others then blocked:=sqlerrm='Maximum of 10 custom links for this case';end;if not blocked then raise exception 'Limit failed';end if;
if (select count(*) from public.case_events where case_id=c and event_type='custom_link_added')<>10 then raise exception 'Missing audit';end if;
if has_function_privilege('anon','public.submit_custom_removal_link_service(uuid,uuid,text,text,text)','execute') or has_function_privilege('authenticated','public.submit_custom_removal_link_service(uuid,uuid,text,text,text)','execute') then raise exception 'Client exposed';end if;
end $t$;
reset role;select 'PASS: legacy replacement in staging: unpaid, cross-owner, revoked, duplicate, cap, audit and grants' as result;
rollback;
