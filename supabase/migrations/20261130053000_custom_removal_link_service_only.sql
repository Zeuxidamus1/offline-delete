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
