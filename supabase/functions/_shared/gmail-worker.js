// Privacyducks Gmail ingestion helpers. No secret values, database access, or side effects.
export const REMOVALS_MAILBOX="removals@privacyducks.com";
export const SUPPORT_MAILBOX="support@privacyducks.com";
export const GMAIL_HISTORY_URL="https://gmail.googleapis.com/gmail/v1/users/me/history";
export function fromBase64url(input) {
  const normalized=input.replace(/-/g,"+").replace(/_/g,"/");
  const raw=atob(normalized+"=".repeat((4-normalized.length%4)%4));
  return new TextDecoder("utf-8").decode(Uint8Array.from(raw,ch=>ch.charCodeAt(0)));
}
export function mailHeader(message,name){
  return (message?.payload?.headers||[]).filter(x=>String(x.name||"").toLowerCase()===name.toLowerCase())
    .map(x=>String(x.value||""));
}
export function emailsFromHeader(value){
  return [...new Set(String(value||"").match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)||[])].map(x=>x.toLowerCase());
}
export function senderAddress(message){
  const addresses=mailHeader(message,"From").flatMap(emailsFromHeader);
  return addresses.length===1?addresses[0]:null;
}
export function sentToRemovalMailbox(message){
  return ["To","Cc","Delivered-To","X-Original-To"].some(header=>
    mailHeader(message,header).some(value=>emailsFromHeader(value).includes(REMOVALS_MAILBOX)));
}
export function authResultsPassForSender(message,sender){
  const domain=sender?.split("@")[1]?.toLowerCase();
  if(!domain)return false;
  // Gmail inserts its authentication result before any sender-supplied
  // Authentication-Results header. Only the FIRST Google result is trusted.
  const googleResult=mailHeader(message,"Authentication-Results")
    .find(value=>/^\s*mx\.google\.com\s*;/i.test(value));
  if(!googleResult)return false;
  const m=googleResult.match(/\bdmarc=pass\b[\s\S]{0,350}?\bheader\.from=([a-z0-9.-]+)/i);
  return !!m&&m[1].toLowerCase()===domain;
}
export function normalizeMessageId(value){
  return String(value||"").trim().replace(/^<|>$/g,"").slice(0,255);
}
export function referencedRfcMessageIds(message){
  const values=[...mailHeader(message,"In-Reply-To"),...mailHeader(message,"References")];
  const ids=[];
  for(const v of values){
    for(const match of v.matchAll(/<([^<>]{3,255})>/g)){
      const id=normalizeMessageId(match[1]);
      if(id&&!ids.includes(id))ids.push(id);
    }
    if(!v.includes("<")){
      const id=normalizeMessageId(v);
      if(id.length>=3&&!ids.includes(id))ids.push(id);
    }
  }
  return ids.slice(-12);
}
export function markedCaseNumber(subjectOrBody){
  const m=String(subjectOrBody||"").match(/\bPD-([0-9]{2})-([0-9]{6})\b/i);
  return m?m[1]+"-"+m[2]:null;
}
export function extractHistoryAdded(history){
  const unique=new Set();
  for(const row of history||[]){
    for(const added of row.messagesAdded||[]){
      if(typeof added?.message?.id==="string")unique.add(added.message.id);
    }
    for(const added of row.labelsAdded||[]){
      if((added?.labelIds||[]).includes("INBOX")&&typeof added?.message?.id==="string")
        unique.add(added.message.id);
    }
  }
  return [...unique];
}
export function readableText(payload,limit=25000){
  const contents=[];
  function descend(part,depth){
    if(!part||depth>8||contents.join("").length>limit)return;
    const type=String(part.mimeType||"").toLowerCase().split(";")[0];
    if(type==="text/plain"&&typeof part.body?.data==="string"&&part.body.data.length<90000){
      try{contents.push(fromBase64url(part.body.data))}catch{}
    }
    for(const item of (part.parts||[]).slice(0,24))descend(item,depth+1);
  }
  descend(payload,0);
  return contents.join("\n").slice(0,limit);
}
export function classifyProviderText(body){
 const lower=String(body).toLowerCase();
 if(/(?:unable to remove|cannot remove|we cannot remove|request (?:has been )?denied|request rejected)/.test(lower))return "request_rejected";
 if(/(?:additional (?:details|information)|verify (?:your|the) (?:identity|email)|please confirm (?:your|the) identity|verification required)/.test(lower))return "more_information";
 if(/(?:your (?:record|listing|information) (?:has been |was )?removed|we (?:have |successfully )?removed (?:your|the) (?:record|listing|information)|opt.out (?:is )?complete)/.test(lower))return "removal_claimed";
 if(/(?:request received|received your request|we have received|under review|request submitted)/.test(lower))return "receipt_acknowledged";
 return "unclear";
}
