create or replace function public.staging_ingest_fixture_email(p_key text,p_sender text,p_subject text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare old_row record; v_slug text; match_parts text[]; normalized text; target uuid; outcome text:='quarantined'; why text:='Unrecognized sender or subject';
begin
 if p_key is null or p_key !~ '^fixture:[a-z0-9:_-]{1,100}$' or p_sender is null or length(p_sender)>120 or p_subject is null or length(p_subject)>200 then raise exception 'Invalid synthetic message';end if;
 -- Reject all non-fictional senders before persisting anything.
 if p_sender not in ('receipts@alpha.example.invalid','receipts@beta.example.invalid','unknown@example.invalid') then raise exception 'Synthetic senders only';end if;
 perform pg_catalog.pg_advisory_xact_lock(71930,1);
 select * into old_row from public.staging_email_intake where message_key=p_key;
 if found then
  if old_row.sender<>p_sender or old_row.subject<>p_subject then raise exception 'Message key conflict';end if;
  return jsonb_build_object('status',old_row.status,'duplicate',true,'external_requests',0);
 end if;
 v_slug:=case p_sender when 'receipts@alpha.example.invalid' then 'fixture-alpha' when 'receipts@beta.example.invalid' then 'fixture-beta' else null end;
 match_parts:=regexp_match(p_subject,'^Privacy Ducks case ([0-9]{2})-([0-9]{1,6}) receipt$');
 if v_slug is not null and match_parts is not null then
  normalized:=match_parts[1]||'-'||lpad(match_parts[2],6,'0');
  select t.id into target from public.subscription_site_tasks t join public.subscription_cases c on c.id=t.case_id and c.user_id=t.user_id join public.staging_phase2_allowed_users u on u.user_id=t.user_id join public.supported_sites s on s.slug=t.site_slug
  join public.customer_memberships m on m.id=c.membership_id and m.user_id=c.user_id
  join public.subscription_authorizations a on a.id=c.authorization_id and a.user_id=c.user_id and a.membership_id=m.id and a.plan_code=m.plan_code
  join public.customer_profiles p on p.user_id=c.user_id
  where c.status='active' and m.status='active' and m.current_period_end>now() and m.stripe_subscription_id is not null and m.stripe_customer_id is not null and a.signed_at is not null and a.revoked_at is null and p.consent_to_search is true and c.case_number=normalized and t.site_slug=v_slug and s.integration_status='verified' and s.terms_reviewed and (s.slug,s.domain) in (('fixture-alpha','alpha.example.invalid'),('fixture-beta','beta.example.invalid')) for share of c,m,a,p;
  if found then outcome:='matched_review';why:='Case and fixture matched; manual review required';else why:='No matching eligible case and fixture';end if;
 end if;
 insert into public.staging_email_intake(message_key,sender,subject,task_id,status,reason) values(p_key,p_sender,p_subject,target,outcome,why);
 return jsonb_build_object('status',outcome,'duplicate',false,'external_requests',0);
end;$$;
