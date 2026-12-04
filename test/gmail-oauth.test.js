import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
 EXPECTED_MAILBOX,GMAIL_SCOPE,GMAIL_REDIRECT_URI,
 randomUrlSafe,hexSha256,pkceChallenge,encryptRefreshToken,decryptRefreshToken,safeGoogleAuthUrl
} from '../supabase/functions/_shared/gmail-oauth.js';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('private Gmail connector starts OAuth only for the intended mailbox and scope',async()=>{
 const state=randomUrlSafe(),verifier=randomUrlSafe(48);
 assert.match(state,/^[A-Za-z0-9_-]{43}$/);
 assert.match(await hexSha256(state),/^[0-9a-f]{64}$/);
 const challenge=await pkceChallenge(verifier);
 const url=new URL(safeGoogleAuthUrl('sample.apps.googleusercontent.com',state,challenge));
 assert.equal(url.origin,'https://accounts.google.com');
 assert.equal(url.searchParams.get('scope'),GMAIL_SCOPE);
 assert.equal(url.searchParams.get('login_hint'),EXPECTED_MAILBOX);
 assert.equal(url.searchParams.get('redirect_uri'),GMAIL_REDIRECT_URI);
 assert.equal(url.searchParams.get('access_type'),'offline');
 assert.equal(url.searchParams.get('prompt'),'consent');
 assert.equal(url.searchParams.get('code_challenge_method'),'S256');
 assert.equal(url.searchParams.get('code_challenge'),challenge);
});
test('Google refresh token is authenticated and encrypted before storage',async()=>{
 const mockSecret='fictional-encryption-test-secret-not-an-oauth-credential';
 const token='test-refresh-token-for-encryption-only';
 const {ciphertext,iv}=await encryptRefreshToken(token,mockSecret);
 assert.notEqual(ciphertext,token);
 assert.match(iv,/^[A-Za-z0-9_-]+$/);
 assert.equal(await decryptRefreshToken(ciphertext,iv,mockSecret),token);
 await assert.rejects(decryptRefreshToken(ciphertext,iv,'different secret'));
});
test('server callbacks reject mismatched Google accounts and do not send browser tokens',()=>{
 const start=read('supabase/functions/gmail-oauth-start/index.ts');
 const callback=read('supabase/functions/gmail-oauth-callback/index.ts');
 const adminClient=read('pages/auth.js');
 assert.ok(start.includes('case_administrators'));
 assert.ok(start.includes('admin_user_id:user.id'));
 assert.ok(start.includes('expires_at:new Date(Date.now()+10*60*1000)'));
 assert.ok(callback.includes('google.com')||callback.includes('oauth2.googleapis.com'));
 assert.ok(callback.includes('case_administrators'));
 assert.ok(callback.includes('profile.emailAddress'));
 assert.ok(callback.includes('encryptRefreshToken'));
 assert.ok(callback.includes('refresh_token_ciphertext'));
 assert.ok(callback.includes('gmail_connections'));
 assert.ok(!callback.includes('localStorage'));
 assert.ok(adminClient.includes('initializeAdminGmail()'));
 assert.ok(adminClient.includes("result.authorization_url"));
});
