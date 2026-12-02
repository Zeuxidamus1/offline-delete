import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseCustomRemovalLink} from '../supabase/functions/_shared/custom-removal-link-policy.js';
const valid={case_id:'00000000-0000-4000-8000-000000000001',listing_url:'https://somebroker.com/listing?x=1',site_name:'Some Broker',customer_note:'review'};
test('accepts valid HTTPS listing for human review only',()=>{
 const data=parseCustomRemovalLink(valid);
 assert.equal(data.listingUrl,valid.listing_url);
 assert.equal(data.siteName,'Some Broker');
});
test('rejects invalid case, nonpublic or credential-bearing URLs and too-long fields',()=>{
 for(const listing_url of [
  'http://somebroker.com/listing','https://localhost/listing',
  'https://192.168.1.2/listing','https://somebroker.com:8443/listing',
  'https://user:pass@somebroker.com/listing','https://somebroker.com/listing#secret',
  'https://somebroker.local/listing','https://somebroker.com\\@127.0.0.1/',
  'https://somebroker.com:443@host.evil.test/listing','javascript:alert(1)'
 ])assert.throws(()=>parseCustomRemovalLink({...valid,listing_url}),listing_url);
 for(const value of [null,{},[],{...valid,case_id:'bad'}, {...valid,site_name:'x'},
  {...valid,customer_note:'x'.repeat(501)}, {...valid,listing_url:'x'.repeat(1501)}]){
   assert.throws(()=>parseCustomRemovalLink(value));
 }
});
test('new database route is service-only and preserves legacy route until cutover',()=>{
 const sql=readFileSync(new URL('../supabase/migrations/20261130053000_custom_removal_link_service_only.sql',import.meta.url),'utf8');
 const edge=readFileSync(new URL('../supabase/functions/custom-removal-link/index.ts',import.meta.url),'utf8');
 assert.match(sql,/security invoker/i);
 assert.match(sql,/revoke all on function[\s\S]*from public, anon, authenticated/i);
 assert.match(sql,/to service_role/i);
 assert.match(sql,/pg_advisory_xact_lock/i);
 assert.doesNotMatch(sql,/drop function public\.submit_custom_removal_link\(/i);
 assert.match(edge,/auth\.auth\.getUser\(token\)/);
 assert.match(edge,/p_user_id:user\.id/);
 assert.doesNotMatch(edge,/fetch\(parsed\.listingUrl/);
});
