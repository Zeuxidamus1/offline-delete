// REVIEW-ONLY release candidate. Not deployed and never called by staging endpoints.
// Server-side only; fetchImpl injected for acceptance tests. No token is logged or persisted.
const ROOT="https://gmail.googleapis.com/gmail/v1/users/me/";
const expected="support@privacyducks.com";
const scope="https://www.googleapis.com/auth/gmail.readonly";
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{8,64}$/.test(x);
const cursor=x=>typeof x==="string"&&/^[0-9]{1,24}$/.test(x);
export async function openMonthlyGmailApi({approved=false,mailbox,authorizedScope,accessToken,fetchImpl=globalThis.fetch}={}){
 if(approved!==true||mailbox!==expected||authorizedScope!==scope||typeof accessToken!=="string"||accessToken.length<16||/[\s\r\n]/.test(accessToken))throw Error("mailbox_not_approved");
 const get=async(path,params=[])=>{
  const u=new URL(ROOT+path);
  for(const [k,v] of params)u.searchParams.append(k,v);
  const r=await fetchImpl(u.href,{method:"GET",redirect:"error",headers:{Authorization:"Bearer "+accessToken},signal:AbortSignal.timeout(12000)});
  if(r.status===404)return{status:404};
  if(!r.ok)throw Error("gmail_read_unavailable");
  return{status:r.status,body:await r.json()};
 };
 const p=await get("profile");
 if(p.status!==200||p.body?.emailAddress!==expected)throw Error("mailbox_identity_mismatch");
 return Object.freeze({
  async history({startHistoryId,pageToken,maxResults=100}){
   if(!cursor(startHistoryId)||!Number.isInteger(maxResults)||maxResults<1||maxResults>100||pageToken!=null&&(typeof pageToken!=="string"||!pageToken||pageToken.length>2048))throw Error("history_request_invalid");
   return get("history",[["startHistoryId",startHistoryId],["maxResults",String(maxResults)],...(pageToken?[["pageToken",pageToken]]:[])]);
  },
  async message({id:messageId}){
   if(!id(messageId))throw Error("message_id_invalid");
   return get("messages/"+encodeURIComponent(messageId),[["format","metadata"],...["From","Delivered-To","Subject","Authentication-Results"].map(h=>["metadataHeaders",h])]);
  }
 });
}
// Candidate only, never a receipt or proof of suppression. approvedSenders must be
// a server-controlled mapping obtained from separately verified provider evidence.
// No default sender approvals and no automatic association. Missing case number is
// permitted for manual research; ambiguous case markers are not suggested.
export function realMonthlyMailCandidate(message,approvedSenders={},now=Date.now()){
 if(!message||!id(message.id)||!Array.isArray(message.labelIds)||!message.labelIds.includes("INBOX")||message.labelIds.some(x=>["SPAM","TRASH","SENT","DRAFT"].includes(x)))return null;
 const time=Number(message.internalDate);
 if(!Number.isSafeInteger(time)||time>now+120000||time<now-30*86400000)return null;
 const h=message.payload?.headers;
 if(!Array.isArray(h)||h.length>80||h.some(x=>typeof x?.name!=="string"||typeof x?.value!=="string"||x.value.length>5000||/[\r\n\u0000]/.test(x.name+x.value)))return null;
 const one=n=>{const a=h.filter(x=>x.name.toLowerCase()===n).map(x=>x.value);return a.length===1?a[0]:null;};
 const from=one("from"),delivered=one("delivered-to"),auth=one("authentication-results"),subject=one("subject");
 if(!from||delivered!==expected||!auth||subject===null)return null;
 // Strictly accept a single bare address or simple display-name address.
 const m=from.match(/^(?:[A-Za-z0-9 ._-]{1,80} <([A-Za-z0-9._+-]+@[A-Za-z0-9.-]+)>|([A-Za-z0-9._+-]+@[A-Za-z0-9.-]+))$/);
 if(!m)return null;
 const sender=(m[1]||m[2]).toLowerCase(),domain=sender.split("@")[1];
 if(!Object.hasOwn(approvedSenders,sender)||!/^[a-z0-9-]{1,80}$/.test(approvedSenders[sender]))return null;
 // Only a single Google Authentication-Results field obtained via the verified
 // mailbox API is accepted. DMARC remains a sender signal, not customer identity.
 if(!/^mx\.google\.com\s*;/i.test(auth))return null;
 const results=[...auth.matchAll(/\bdmarc=([a-z]+)\b[^;]*?\bheader\.from=([a-z0-9.-]+)(?=\s|;|$)/gi)];
 if(results.length!==1||results[0][1].toLowerCase()!=="pass"||results[0][2].toLowerCase()!==domain)return null;
 const markers=[...subject.matchAll(/\b(?:PD-|Privacy Ducks case )([0-9]{2})-([0-9]{1,6})\b/gi)];
 const hint=markers.length===1?markers[0][1]+"-"+markers[0][2].padStart(6,"0"):null;
 return Object.freeze({gmail_message_id:message.id,site_slug:approvedSenders[sender],case_hint:hint,received_at:new Date(time).toISOString(),state:"pending_review"});
}
