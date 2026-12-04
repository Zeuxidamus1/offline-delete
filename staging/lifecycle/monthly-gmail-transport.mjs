// STAGING acceptance harness: real Gmail API response shapes, fictional transport only.
// No network, OAuth credentials, or live Gmail API calls. Caller supplies mocked API and durable store.
import {parseFixtureGmailMetadata} from "../hardening/monthly-mail.mjs";
const historyId=x=>typeof x==="string"&&/^[0-9]{1,24}$/.test(x);
const messageId=x=>typeof x==="string"&&/^[a-z0-9-]{1,80}$/.test(x);
const headers=["From","Delivered-To","Subject","Authentication-Results"];
export async function syncFixtureMonthlyMail({api,store,now=Date.now(),maxPages=20,maxMessages=300}){
 const cursor=await store.cursor();
 if(!historyId(cursor))throw Error("invalid_cursor");
 let next,latest=cursor,pages=0;const seen=new Set(),tokens=new Set();
 do{
  if(++pages>maxPages)throw Error("history_page_limit");
  const h=await api.history({startHistoryId:cursor,pageToken:next,maxResults:100});
  if(h.status===404)throw Error("history_expired_manual_reconciliation");
  if(h.status!==200||!historyId(h.body?.historyId)||BigInt(h.body.historyId)<BigInt(latest))throw Error("history_unavailable");
  latest=h.body.historyId;
  for(const row of h.body.history||[]){
   for(const event of [...(row.messagesAdded||[]),...(row.labelsAdded||[]).filter(e=>e.labelIds?.includes("INBOX"))]){
    const id=event.message?.id;
    if(!messageId(id))throw Error("invalid_message_id");
    if(seen.has(id))continue;
    seen.add(id);
    if(seen.size>maxMessages)throw Error("history_message_limit");
    if(await store.has(id))continue;
    const m=await api.message({id,format:"metadata",metadataHeaders:headers});
    if(m.status===404){await store.unavailable(id);continue;}
    if(m.status!==200||m.body?.id!==id)throw Error("message_unavailable");
    // No body, links, subject text, attachments, or address retained.
    let candidate;
    try{candidate=parseFixtureGmailMetadata({...m.body,id:"fixture:gmail:"+id,fixture:true},now);}
    catch{throw Error("metadata_invalid_manual_reconciliation");}
    await store.ingest(id,candidate);
   }
  }
  next=h.body.nextPageToken;
  if(next!==undefined&&next!==null&&(typeof next!=="string"||!next||next.length>2048||tokens.has(next)))throw Error("invalid_page_token");
  if(next)tokens.add(next);
 }while(next);
 // Cursor must be compare-and-set, only after all messages are durably recorded.
 if(await store.advance(cursor,latest)!==true)throw Error("cursor_conflict");
 return {sandbox:true,processed:seen.size,latest,external_requests:0,task_changed:false};
}
