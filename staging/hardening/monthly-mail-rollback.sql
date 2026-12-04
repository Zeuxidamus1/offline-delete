begin;
do $$
declare op uuid:='95da6ab2-79e9-419f-8f4d-2257830f55b0'; cust uuid:='33abdba2-1d4a-4a06-bf4e-521c878007c8'; k text:='fixture:gmail:audit-'||gen_random_uuid()::text; stamp timestamptz:=now(); a uuid; b uuid; plus uuid; mid uuid; r jsonb; blocked boolean; before_tasks jsonb;
begin
 select t.id into a from public.subscription_site_tasks t join public.subscription_cases c on c.id=t.case_id where c.case_number='26-000001' and t.site_slug='fixture-alpha';
 select t.id into b from public.subscription_site_tasks t join public.subscription_cases c on c.id=t.case_id where c.case_number='26-000001' and t.site_slug='fixture-beta';
 select t.id,c.membership_id into plus,mid from public.subscription_site_tasks t join public.subscription_cases c on c.id=t.case_id where c.case_number='26-000002' and t.site_slug='fixture-alpha';
 if a is null or b is null or plus is null then raise exception 'Missing fictional tasks';end if;
 select jsonb_agg(to_jsonb(t) order by t.id) into before_tasks from public.subscription_site_tasks t where id in(a,b,plus);
 r:=public.staging_monthly_mail_ingest(op,k,'fixture-alpha','26-000001',stamp,'candidate');
 if r->>'state'<>'pending_review' or exists(select 1 from public.staging_monthly_mail_candidates where message_key=k and reviewed_task is not null) then raise exception 'Premature association';end if;
 r:=public.staging_monthly_mail_ingest(op,k,'fixture-alpha','26-000001',stamp,'candidate');
 if r->>'duplicate'<>'true' then raise exception 'Duplicate not recognized';end if;
 blocked:=false;begin perform public.staging_monthly_mail_ingest(op,k,'fixture-alpha','26-000002',stamp,'candidate');exception when others then blocked:=sqlerrm='Conflicting message key';end;if not blocked then raise exception 'Conflicting key accepted';end if;
 blocked:=false;begin perform public.staging_monthly_mail_review(cust,k,a,'confirm',true);exception when others then blocked:=sqlerrm='Named operator required';end;if not blocked then raise exception 'Customer review accepted';end if;
 blocked:=false;begin perform public.staging_monthly_mail_review(op,k,a,'confirm',false);exception when others then blocked:=sqlerrm='Human match confirmation required';end;if not blocked then raise exception 'No attestation accepted';end if;
 foreach b in array array[b,plus] loop
 blocked:=false;begin perform public.staging_monthly_mail_review(op,k,b,'confirm',true);exception when others then blocked:=sqlerrm='Current authorized matching task and prior receipt required';end;if not blocked then raise exception 'Wrong provider or owner accepted';end if;end loop;
 r:=public.staging_monthly_mail_review(op,k,a,'confirm',true);if r->>'state'<>'reviewed' or r->>'removed'<>'false' then raise exception 'Review failed';end if;
 r:=public.staging_monthly_mail_ingest(op,k||'-plus','fixture-alpha','26-000002',stamp,'candidate');
 blocked:=false;begin perform public.staging_monthly_mail_review(op,k||'-plus',plus,'confirm',true);exception when others then blocked:=sqlerrm='Current authorized matching task and prior receipt required';end;if not blocked then raise exception 'No receipt accepted';end if;
 r:=public.staging_monthly_mail_ingest(op,k||'-unknown','unknown',null,stamp,'unverified_sender');if r->>'state'<>'quarantined' then raise exception 'Quarantine failed';end if;
 r:=public.staging_monthly_mail_review(op,k||'-unknown',null,'dismiss',false);if r->>'state'<>'dismissed' then raise exception 'Dismiss failed';end if;
 if (select jsonb_agg(to_jsonb(t) order by t.id) from public.subscription_site_tasks t where t.id in(a,plus) or (t.site_slug='fixture-beta' and t.case_id=(select case_id from public.subscription_site_tasks where id=a))) is distinct from before_tasks then raise exception 'Task changed';end if;
end $$;
select 'PASS: independent candidate, duplicate conflict, named actor, attestation, cross-case/provider rejection, prior receipt gate, quarantine and no task change' as result;
rollback;