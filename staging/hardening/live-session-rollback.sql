begin;
do $$
declare op uuid:='95da6ab2-79e9-419f-8f4d-2257830f55b0'; cust uuid:='33abdba2-1d4a-4a06-bf4e-521c878007c8'; live_id uuid:=gen_random_uuid(); old_id uuid:=gen_random_uuid(); weak_id uuid:=gen_random_uuid();
begin
 insert into auth.sessions(id,user_id,aal,not_after,created_at,updated_at) values(live_id,op,'aal2',now()+interval '1 hour',now(),now()),(old_id,op,'aal2',now()-interval '1 hour',now(),now()),(weak_id,op,'aal1',now()+interval '1 hour',now(),now());
 if public.staging_live_admin_session(op,live_id) is not true then raise exception 'Active session rejected';end if;
 if public.staging_live_admin_session(op,old_id) is not false or public.staging_live_admin_session(op,weak_id) is not false or public.staging_live_admin_session(cust,live_id) is not false or public.staging_live_admin_session(op,gen_random_uuid()) is not false then raise exception 'Invalid session accepted';end if;
 delete from auth.sessions where id=live_id;
 if public.staging_live_admin_session(op,live_id) is not false then raise exception 'Revoked session accepted';end if;
 if has_function_privilege('authenticated','public.staging_live_admin_session(uuid,uuid)','EXECUTE') or has_function_privilege('anon','public.staging_live_admin_session(uuid,uuid)','EXECUTE') or has_column_privilege('authenticated','auth.sessions','id','SELECT') or has_column_privilege('service_role','auth.sessions','refresh_token_hmac_key','SELECT') then raise exception 'Excess privilege';end if;
end $$;
set local role service_role;
select public.staging_live_admin_session('95da6ab2-79e9-419f-8f4d-2257830f55b0',gen_random_uuid()) as missing_session_denied;
reset role;
rollback;