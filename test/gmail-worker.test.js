import test from "node:test";
import assert from "node:assert/strict";
import {fromBase64url,emailsFromHeader,senderAddress,sentToRemovalMailbox,
 authResultsPassForSender,normalizeMessageId,referencedRfcMessageIds,markedCaseNumber,
 extractHistoryAdded,readableText,classifyProviderText} from "../supabase/functions/_shared/gmail-worker.js";
const header=(name,value)=>({name,value});
const meta=(results)=>({payload:{headers:results},labelIds:["INBOX"]});
test("Gmail history deduplicates newly added messages and inbox label additions",()=>{
 const history=[
  {messagesAdded:[{message:{id:"one"}},{message:{id:"two"}}]},
  {messagesAdded:[{message:{id:"one"}}],labelsAdded:[{labelIds:["INBOX"],message:{id:"three"}},{labelIds:["STARRED"],message:{id:"skip"}}]}
 ];
 assert.deepEqual(extractHistoryAdded(history),["one","two","three"]);
});
test("Only the removals mailbox is eligible for automated case routing",()=>{
 const m=meta([header("From","A <reply@provider.example>"),header("To","removals@privacyducks.com")]);
 assert.equal(senderAddress(m),"reply@provider.example");
 assert.equal(sentToRemovalMailbox(m),true);
 assert.equal(sentToRemovalMailbox(meta([header("To","support@privacyducks.com")])),false);
 assert.deepEqual(emailsFromHeader("example <Address+test@Provider.Example>"),["address+test@provider.example"]);
});
test("Gmail authentication results must pass aligned DMARC on Google's MX",()=>{
 const base=[header("From","reply@provider.example")];
 const trusted=meta([...base,header("Authentication-Results",
  "mx.google.com; dkim=pass header.i=@provider.example; dmarc=pass (p=NONE) header.from=provider.example")]);
 assert.equal(authResultsPassForSender(trusted,"reply@provider.example"),true);
 assert.equal(authResultsPassForSender(meta([...base,header("Authentication-Results",
 "mx.google.com; dmarc=fail header.from=provider.example")]),"reply@provider.example"),false);
 assert.equal(authResultsPassForSender(meta([...base,header("Authentication-Results",
 "some-attacker.example; dmarc=pass header.from=provider.example")]),"reply@provider.example"),false);
 assert.equal(authResultsPassForSender(meta([...base,header("Authentication-Results",
 "mx.google.com; dmarc=pass header.from=other.example")]),"reply@provider.example"),false);
 assert.equal(authResultsPassForSender(meta([...base,
   header("Authentication-Results","mx.google.com; dmarc=fail header.from=provider.example"),
   header("Authentication-Results","mx.google.com; dmarc=pass header.from=provider.example")
 ]),"reply@provider.example"),false);
});
test("Outgoing RFC message IDs and real case markers are normalized",()=>{
 const m=meta([header("References","<first@provider.example> <last@provider.example>"),header("In-Reply-To","<last@provider.example>")]);
 assert.deepEqual(referencedRfcMessageIds(m),["last@provider.example","first@provider.example"]);
 assert.equal(normalizeMessageId("<example@domain.test>"),"example@domain.test");
 assert.equal(markedCaseNumber("RE: PD-26-000123 removal"),"26-000123");
 assert.equal(markedCaseNumber("Random support email"),null);
});
test("Message plain text decodes base64url without touching attachment data",()=>{
 const payload={mimeType:"multipart/alternative",parts:[{mimeType:"text/plain",
  body:{data:"V2UgcmVjZWl2ZWQgeW91ciByZXF1ZXN0Lg"}},{mimeType:"application/pdf",
  body:{data:"bW9jay1hdHRhY2htZW50"}}]};
 assert.equal(readableText(payload),"We received your request.");
 assert.equal(classifyProviderText(readableText(payload)),"receipt_acknowledged");
 assert.equal(classifyProviderText("Your record has been removed"),"removal_claimed");
 assert.equal(fromBase64url("4piD"),"☃");
});
