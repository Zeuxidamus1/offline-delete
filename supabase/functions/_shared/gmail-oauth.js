// Shared Gmail OAuth helpers. This module contains no credentials.
// The Google OAuth client secret is held only as a Supabase Edge Function secret.
const enc=new TextEncoder();
export const GMAIL_REDIRECT_URI="https://plapeurvvjezzdeoyxmu.supabase.co/functions/v1/gmail-oauth-callback";
export const EXPECTED_MAILBOX="support@privacyducks.com";
export const GMAIL_SCOPE="https://www.googleapis.com/auth/gmail.readonly";
export const GMAIL_TOPIC="projects/privacyducks-mail-integration/topics/privacyducks-gmail-events";
export function base64url(bytes) {
  let raw="";for(const b of bytes)raw+=String.fromCharCode(b);
  return btoa(raw).replace(/\\+/g,"-").replace(/\\//g,"_").replace(/=+$/,"");
}
export function randomUrlSafe(size=32) {
  const bytes=new Uint8Array(size);crypto.getRandomValues(bytes);return base64url(bytes);
}
export async function hexSha256(value) {
  const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(value)));
  return [...bytes].map(v=>v.toString(16).padStart(2,"0")).join("");
}
export async function pkceChallenge(verifier) {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(verifier))));
}
async function tokenKey(clientSecret) {
  // A distinct per-purpose key derived only on the server; rotating the Google
  // client secret means reconnecting Gmail to decrypt its old refresh token.
  const material=await crypto.subtle.importKey("raw",enc.encode(clientSecret),
    "HKDF",false,["deriveKey"]);
  return crypto.subtle.deriveKey({
    name:"HKDF",hash:"SHA-256",
    salt:enc.encode("privacyducks-gmail-token-storage-2026-v1"),
    info:enc.encode("AES-256-GCM Google Workspace refresh token")
  },material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
export async function encryptRefreshToken(plain,clientSecret) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({
    name:"AES-GCM",iv,additionalData:enc.encode(EXPECTED_MAILBOX)
  },await tokenKey(clientSecret),enc.encode(plain));
  return {ciphertext:base64url(new Uint8Array(encrypted)),iv:base64url(iv)};
}
function fromB64url(value) {
  const b64=value.replace(/-/g,"+").replace(/_/g,"/");
  const normalized=b64+"=".repeat((4-(b64.length%4))%4);
  const raw=atob(normalized);return Uint8Array.from(raw,ch=>ch.charCodeAt(0));
}
export async function decryptRefreshToken(ciphertext,iv,clientSecret) {
  const value=await crypto.subtle.decrypt({
    name:"AES-GCM",iv:fromB64url(iv),additionalData:enc.encode(EXPECTED_MAILBOX)
  },await tokenKey(clientSecret),fromB64url(ciphertext));
  return new TextDecoder().decode(value);
}
export function safeGoogleAuthUrl(clientId,state,challenge) {
  const u=new URL("https://accounts.google.com/o/oauth2/v2/auth");
  for(const [k,v] of Object.entries({
    client_id:clientId,redirect_uri:GMAIL_REDIRECT_URI,response_type:"code",
    scope:GMAIL_SCOPE,access_type:"offline",prompt:"consent",
    include_granted_scopes:"false",code_challenge:challenge,
    code_challenge_method:"S256",state,login_hint:EXPECTED_MAILBOX
  }))u.searchParams.set(k,v);
  return u.toString();
}
