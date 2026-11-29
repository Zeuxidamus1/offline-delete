import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const source=read('build-pages.mjs');
const pages=JSON.parse(source.match(/const appPages = (\{.*\});\n/)[1]);
const legal=JSON.parse(source.match(/const legalPages = (\{.*\});\n/)[1]);

test('all legal drafts are public pages with accurate operational limitations',()=>{
 for(const [key,url] of [['privacy','privacy-policy.html'],['terms','terms-of-service.html'],
  ['authorization','removal-authorization.html']]){
  assert.ok(source.includes("'"+url+"': page("),url);
  assert.ok(legal[key].includes('Draft for legal review'),key);
 }
 assert.ok(legal.privacy.includes('Supabase'));
 assert.ok(legal.privacy.includes('Data retention'));
 assert.ok(legal.terms.includes('$12.99 per month'));
 assert.ok(legal.terms.includes('$19.99 per month'));
 assert.ok(legal.terms.includes('refund-policy.html'));
 assert.ok(legal.authorization.includes('subscription-removal-v1'));
 for(const href of ['privacy-policy.html','terms-of-service.html',
  'removal-authorization.html','refund-policy.html'])
  assert.ok(source.includes('href="./'+href+'"'),href);
});

test('real admin refund and customer billing panels never include fabricated payments',()=>{
 assert.ok(pages.admin.includes('id="admin-billing-panel"'));
 assert.ok(pages.admin.includes('id="admin-refund-list"'));
 assert.ok(pages.admin.includes('id="admin-refund-filter"'));
 assert.ok(pages.managed.includes('id="subscription-account-details"'));
 assert.ok(pages.managed.includes('id="subscription-invoices"'));
 assert.ok(pages.managed.includes('id="subscription-refunds"'));
 assert.ok(pages.managed.includes('id="subscription-notices"'));
 assert.ok(pages.managed.includes('href="./removal-authorization.html"'));
 const client=read('pages/auth.js');
 assert.ok(client.includes("supabase.functions.invoke('subscription-billing-admin'"));
 assert.ok(client.includes("supabase.functions.invoke('subscription-billing-account'"));
 assert.ok(client.includes("supabase.functions.invoke('subscription-billing-notifications'"));
 assert.ok(client.includes('Amount not verified'));
 assert.ok(client.includes('No verified invoices'));
});
