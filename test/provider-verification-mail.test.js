import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
 candidateFromMetadata,verifiedJobAssociation,
 VERIFIED_MAILBOX,REVIEW_STATES,JOB_REVIEW_STATES
} from '../supabase/functions/_shared/provider-verification-mail.js';
const read=x=>readFileSync(new URL('../'+x,import.meta.url),'utf8');
const now=Date.UTC(2026,10,29,20,0,0);
function mail(overrides={}){
 return {id:'abc1234def5678ab',labelIds:['INBOX'],
  internalDate:String(now-60000),payload:{headers:[
   {name:'From',value:'Spy Dialer <noreply@spydialer.com>'},
   {name:'To',value:'PrivacyDucks <support@privacyducks.com>'},
   {name:'Authentication-Results',
    value:'mx.google.com; dkim=pass header.i=@spydialer.com; dmarc=pass header.from=spydialer.com'}
  ]},...overrides};
}
function withHeader(message,name,value){
 return {...message,payload:{headers:message.payload.headers.map(h=>
  h.name===name?{name,value}:h)}};
}
test('Spy Dialer metadata is classified only after aligned Gmail DMARC and known mailbox',()=>{
 const item=candidateFromMetadata(mail(),now);
 assert.equal(item.site_slug,'spydialer');
 assert.equal(item.sender_domain,'spydialer.com');
 assert.equal(item.status,'unlinked_needs_operator');
 assert.equal(item.gmail_message_id,'abc1234def5678ab');
 assert.equal(item.received_at,new Date(now-60000).toISOString());
 assert.ok(!Object.hasOwn(item,'subject'));
 assert.ok(!Object.hasOwn(item,'body'));
 assert.ok(!Object.hasOwn(item,'url'));
 assert.equal(VERIFIED_MAILBOX,'support@privacyducks.com');
});
test('Unrelated, spoofed, expired and spam email metadata is rejected',()=>{
 const base=mail();
 const invalid=[
  withHeader(base,'From','unknown@outsider.com'),
  withHeader(base,'From','spydialer.com <spammer@attacker.com>'),
  withHeader(base,'Authentication-Results','mx.google.com; dmarc=fail header.from=spydialer.com'),
  withHeader(base,'Authentication-Results','other.host; dmarc=pass header.from=spydialer.com'),
  withHeader(base,'Authentication-Results','mx.google.com; dmarc=pass header.from=attacker.com'),
  withHeader(base,'To','other@example.com'),
  {...base,labelIds:['SPAM','INBOX']},
  {...base,labelIds:['TRASH','INBOX']},
  {...base,labelIds:['ARCHIVE']},
  {...base,id:'1'},
  {...base,internalDate:String(now-31*86400000)},
  {...base,internalDate:String(now+60000)}
 ];
 for(const candidate of invalid)assert.equal(candidateFromMetadata(candidate,now),null);
});
function jobContext(){
 const u='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',id='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
 const c='cccccccc-cccc-4ccc-cccc-cccccccccccc';
 const m='dddddddd-dddd-4ddd-dddd-dddddddddddd';
 const a='eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee';
 const f='ffffffff-ffff-4fff-ffff-ffffffffffff';
 return {
  job:{id:'11111111-1111-4111-8111-111111111111',
   task_id:id,case_id:c,user_id:u,finding_id:f,site_slug:'spydialer',status:'needs_operator'},
  task:{id,case_id:c,user_id:u,site_slug:'spydialer',status:'manual_action'},
  caseRecord:{id:c,user_id:u,membership_id:m,authorization_id:a,status:'active'},
  membership:{id:m,user_id:u,status:'active',plan_code:'basic_monthly',
   stripe_subscription_id:'sub_test_fictional',
   current_period_end:new Date(Date.now()+86400000).toISOString()},
  authorization:{id:a,user_id:u,membership_id:m,plan_code:'basic_monthly',
   signed_at:new Date().toISOString(),signed_name:'Fictional Person',revoked_at:null},
  profile:{user_id:u,consent_to_search:true},
  finding:{id:f,user_id:u,listing_url:'https://www.spydialer.com/profile/fictional',
   match_status:'confirmed'},
  site:{slug:'spydialer',domain:'spydialer.com'}
 };
}
test('Linking review requires exact paid case, signed agent authorization and confirmed match',()=>{
 assert.equal(verifiedJobAssociation(jobContext()).ok,true);
 const cases=[
  c=>{c.job.status='cancelled'},
  c=>{c.job.user_id='other'},
  c=>{c.job.finding_id='other'},
  c=>{c.task.case_id='other'},
  c=>{c.membership.status='past_due'},
  c=>{c.membership.stripe_subscription_id=null},
  c=>{c.membership.current_period_end='2000-01-01T00:00:00Z'},
  c=>{c.authorization.revoked_at=new Date().toISOString()},
  c=>{c.authorization.signed_name=' '},
  c=>{c.profile.consent_to_search=false},
  c=>{c.finding.match_status='unconfirmed'},
  c=>{c.finding.listing_url='https://spydialer.com.attacker.example/profile'},
  c=>{c.caseRecord.status='cancelled'},
  c=>{c.site.slug='other'}
 ];
 for(const mutate of cases){
  const context=jobContext();mutate(context);
  assert.equal(verifiedJobAssociation(context).ok,false);
 }
 assert.ok(JOB_REVIEW_STATES.includes('needs_operator'));
 assert.ok(!JOB_REVIEW_STATES.includes('cancelled'));
});
test('No live Gmail message, customer data or verification link is included in migration',()=>{
 const sql=read('supabase/migrations/20261130012333_admin_reviewed_provider_gmail_verification_links.sql');
 assert.ok(sql.includes('enable row level security'));
 assert.ok(sql.includes('from public,anon,authenticated'));
 assert.ok(sql.includes('grant select,insert,update on public.subscription_provider_verification_mail to service_role'));
 assert.ok(sql.includes('audit_subscription_provider_verification_mail'));
 assert.ok(sql.includes('mailbox_email'));
 for(const forbidden of ['verification_url text','email_body text','token text','customer_name text']){
  assert.ok(!sql.includes(forbidden));
 }
 const edge=read('supabase/functions/gmail-verification-review/index.ts');
 assert.ok(edge.includes('auth.auth.getUser(token)'));
 assert.ok(edge.includes('db.from("case_administrators")'));
 assert.ok(edge.includes('getGmailToken()'));
 assert.ok(edge.includes('format","metadata"'));
 assert.ok(edge.includes('candidateFromMetadata'));
 assert.ok(edge.includes('verifiedJobAssociation'));
 assert.ok(edge.includes('body.confirmed_customer_match!==true'));
 assert.ok(edge.includes('verification_link_opening_enabled:false'));
 assert.ok(edge.includes('provider_submission_enabled:false'));
 assert.ok(!edge.includes('format","full"'));
 assert.ok(!edge.includes('messages/modify'));
 assert.ok(!edge.includes('messages/send'));
});
test('Administrator dashboard makes case matching human-confirmed, without fake messages',()=>{
 const build=read('build-pages.mjs');
 const match=build.match(/const appPages = (\{.*\});\n/);
 assert.ok(match);
 const pages=JSON.parse(match[1]);
 for(const id of ['admin-mail-verification','admin-mail-check',
  'admin-mail-refresh','admin-mail-verification-feedback',
  'admin-mail-verification-candidates','admin-mail-verification-linked'])
  assert.ok(pages.admin.includes('id="'+id+'"'));
 for(const page of ['dashboard','managed','scan-results'])
  assert.ok(!pages[page].includes('admin-mail-verification'));
 const js=read('pages/auth.js');
 assert.ok(js.includes('initializeAdminGmailVerification();'));
 assert.ok(js.includes("'gmail-verification-review'"));
 assert.ok(js.includes('confirmed_customer_match:checkbox.checked'));
 assert.ok(js.includes('I inspected this email in Gmail'));
 assert.ok(js.includes('No provider action occurred.'));
 assert.ok(!pages.admin.includes('example.invalid'));
 assert.ok(!pages.admin.includes('https://www.spydialer.com/verification/'));
});
test('State vocabulary cannot falsely represent submission or removal',()=>{
 assert.ok(REVIEW_STATES.includes('linked_pending_human'));
 assert.ok(REVIEW_STATES.includes('operator_reviewed'));
 assert.ok(!REVIEW_STATES.includes('submitted'));
 assert.ok(!REVIEW_STATES.includes('verified_removed'));
});
