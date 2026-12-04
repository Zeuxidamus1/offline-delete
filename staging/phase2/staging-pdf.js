// Server-only document renderer. The input must come from a trusted saved
// authorization record, not a browser's asserted name/signature/consent.
const VERSION="subscription-removal-v1";
const CONSENT="I authorize Privacyducks to locate public listings associated with my submitted personal information and submit eligible opt-out requests on my behalf under my selected monthly plan. I understand that websites may require my own verification, that removals cannot be guaranteed, that I may revoke future authorization, and that signing does not by itself create a paid subscription.";
const textEncoder=new TextEncoder();
function requiredText(value,max){
 if(typeof value!=="string"||!value.trim()||value.length>max||/[\u0000-\u001f\u007f]/.test(value))throw Error("Invalid authorization text");
 return value;
}
function winAnsiHex(text){
 // WinAnsi supports printable ASCII and Latin-1; reject unsupported characters
 // rather than silently altering the consumer's signed name.
 return [...text].map(c=>{
  const n=c.codePointAt(0);
  if(!(n>=32&&n<=126)&&!(n>=160&&n<=255))throw Error("Name or consent requires a Unicode-capable PDF renderer");
  return n.toString(16).padStart(2,"0");
 }).join("");
}
function wrap(s,width=78){
 const lines=[];let line="";
 for(const word of s.split(" ")){
  if(word.length>width){if(line){lines.push(line);line="";}for(let i=0;i<word.length;i+=width)lines.push(word.slice(i,i+width));continue;}
  const next=line?line+" "+word:word;
  if(next.length>width){lines.push(line);line=word;}else line=next;
 }
 if(line)lines.push(line);return lines;
}
export function authorizationPdfModel({authorization,caseRecord,verifiedUserId,provider,now=Date.now()}={}){
 if(provider!=="staging-fixture")throw Error("Provider authorization format not reviewed");
 if(!verifiedUserId||!authorization||!caseRecord||authorization.user_id!==verifiedUserId||
  caseRecord.user_id!==verifiedUserId||caseRecord.authorization_id!==authorization.id||
  !authorization.membership_id||authorization.membership_id!==caseRecord.membership_id||
  !["active","awaiting_review"].includes(caseRecord.status)||authorization.revoked_at!=null||authorization.version!==VERSION||
  authorization.consent_text!==CONSENT)throw Error("Active matching signed authorization required");
 const signedAt=Date.parse(authorization.signed_at||"");
 if(!Number.isFinite(signedAt)||!Number.isFinite(now)||signedAt>now)throw Error("Valid signing time required");
 const signedName=requiredText(authorization.signed_name,150);
 return Object.freeze({title:"STAGING ONLY | Fictional authorization",provider:"Synthetic fixture - not valid for submission",
  signedName,signedAt:new Date(signedAt).toISOString(),version:VERSION,consentText:CONSENT,
  note:"Simulated customer record for software testing only. Not a valid authorization for any real provider."});
}
// One-page PDF, no embedded links, scripts, identifiers, addresses, birth dates,
// or external services. Do not automatically send the output to a provider.
export function renderAuthorizationPdf(input){
 const m=authorizationPdfModel(input);
 const lines=[m.title,"Provider: "+m.provider,"",...wrap("Electronically signed name: "+m.signedName),
  "Signed at (UTC): "+m.signedAt,"Consent version: "+m.version,"","Recorded authorization:",
  ...wrap(m.consentText),"",...wrap(m.note)];
 const addenda=input.addenda||[];
 if(!Array.isArray(addenda)||addenda.length>100)throw Error("Authorization history unavailable");
 let prior=input.authorization.plan_code,previousTime=Date.parse(input.authorization.signed_at);
 for(const a of addenda){
  const signed=Date.parse(a.signed_at),completed=Date.parse(a.completed_at);
  if(a.state!=="applied"||a.consent_version!=="plan-change-v1"||a.old_plan!==prior||!["basic_monthly","plus_monthly"].includes(a.new_plan)||a.old_plan===a.new_plan||!Number.isFinite(signed)||!Number.isFinite(completed)||signed<previousTime||completed<signed||completed>(input.now??Date.now()))throw Error("Invalid signed plan addendum");
  lines.push("","Signed plan change addendum",a.old_plan+" -> "+a.new_plan,"Signed at (UTC): "+new Date(signed).toISOString(),"Applied at (UTC): "+new Date(completed).toISOString(),...wrap(requiredText(a.consent_text,1800)));
  prior=a.new_plan;previousTime=completed;
 }
 const pages=[];for(let i=0;i<lines.length;i+=35)pages.push(lines.slice(i,i+35));
 const stream=page=>"BT\n"+page.flatMap((l,i)=>[i===0?"/F1 15 Tf":"/F1 10 Tf","1 0 0 1 48 "+(740-i*19)+" Tm","<"+winAnsiHex(l)+"> Tj"]).join("\n")+"\nET\n";
 const pageIds=pages.map((_,i)=>i===0?3:6+(i-1)*2);
 const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids ["+pageIds.map(n=>n+" 0 R").join(" ")+"] /Count "+pages.length+" >>",null,"<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>"];
 pages.forEach((page,i)=>{
  const id=pageIds[i],contentId=i===0?5:id+1,body=stream(page);
  objects[id-1]="<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents "+contentId+" 0 R >>";
  objects[contentId-1]="<< /Length "+textEncoder.encode(body).length+" >>\nstream\n"+body+"endstream";
 });
 let pdf="%PDF-1.4\n";const offsets=[0];
 objects.forEach((body,i)=>{offsets.push(textEncoder.encode(pdf).length);pdf+=(i+1)+" 0 obj\n"+body+"\nendobj\n";});
 const xref=textEncoder.encode(pdf).length;
 pdf+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(o=>String(o).padStart(10,"0")+" 00000 n \n").join("")+
 "trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
 return textEncoder.encode(pdf);
}
