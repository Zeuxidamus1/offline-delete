-- Defense against broad pre-existing Storage policies. Other buckets are unaffected.
create policy studio_deny_direct_client_storage on storage.objects
as restrictive for all to anon, authenticated
using (bucket_id <> 'studio-private')
with check (bucket_id <> 'studio-private');
