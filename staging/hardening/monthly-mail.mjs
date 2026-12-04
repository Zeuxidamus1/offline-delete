// STAGING ONLY: pure metadata parser, not a live Gmail client.
// Explicit fictional transport; no URLs, bodies, tokens, attachments or real sender addresses.
const allowed={ "receipts@alpha.example.invalid":"fixture-alpha","receipts@beta.example.invalid":"fixture-beta" };
export function parseFixtureGmailMetadata(input,now=Date.now()){
 if(!input||input.fixture!==true||!/^fixture:gmail:[a-z0-9-]{1,80}$/.test(input.id||"")||!Array.isArray(input.payload?.headers)||input.payload.headers.length>20)throw Error("Fictional metadata required");
 const time=Number(input.internalDate);
 if(!Number.isSafeInteger(time)||time<now-30*86400000||time>now+120000)throw Error("Invalid message time");
 const out={p_key:input.id,p_provider:"unknown",p_hint:null,p_received:new Date(time).toISOString(),p_reason:"candidate"};
 const bad=reason=>({...out,p_reason:reason});
 if(!Array.isArray(input.labelIds)||!input.labelIds.includes("INBOX")||input.labelIds.some(x=>["SPAM","TRASH","SENT","DRAFT"].includes(x)))return bad("unavailable_message");
 const headers=input.payload.headers;
 if(headers.some(h=>typeof h?.name!=="string"||typeof h?.value!=="string"||h.value.length>300||/[\r\n\u0000]/.test(h.name+h.value)))return bad("ambiguous_headers");
 const take=name=>{const a=headers.filter(h=>h.name.toLowerCase()===name).map(h=>h.value);return a.length===1?a[0]:null;};
 const from=take("from"),to=take("delivered-to"),subject=take("subject"),auth=take("authentication-results");
 if([from,to,subject,auth].some(x=>x===null))return bad("ambiguous_headers");
 if(!Object.hasOwn(allowed,from))return bad("unverified_sender");
 out.p_provider=allowed[from];
 if(to!=="support@privacyducks.example.invalid")return bad("wrong_recipient");
 const domain=from.split("@")[1];
 if(auth!=="mx.google.com; dmarc=pass header.from="+domain)return bad("untrusted_authentication");
 const match=subject.match(/^Privacy Ducks case ([0-9]{2})-([0-9]{1,6}) receipt$/);
 if(!match)return bad("invalid_case_hint");
 out.p_hint=match[1]+"-"+match[2].padStart(6,"0");
 return out;
}
