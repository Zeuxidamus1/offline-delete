// Fictional local fixture only. Never connects to the live provider or selects
// a privacy choice, attaches a signed PDF, fills DOB, verifies or submits.
export const FIXTURE_URL="https://fixture.privacyducks.invalid/peoplesearchusa-removal";
const LABELS=Object.freeze({first_name:"First name",last_name:"Last name",city:"City",postal_code:"ZIP code",email:"Email address"});
const fail=reason=>({status:"needs_operator",reason,submitted:false,removed:false});
export async function preparePeopleSearchUSAFixture(page,values,{fixtureOnly=false,operatorApproved=false}={}){
 if(!fixtureOnly||!operatorApproved||page?.url?.()!==FIXTURE_URL)return fail("fixture_approval_required");
 if(!values||Object.keys(values).length!==Object.keys(LABELS).length||
 Object.keys(LABELS).some(k=>typeof values[k]!=="string"||!values[k].trim()||values[k].length>120||/[\r\n\u0000-\u001f]/.test(values[k]))||
 !/^[a-z0-9._+-]+@example\.invalid$/i.test(values.email)||!/^\d{5}$/.test(values.postal_code))return fail("fictional_values_required");
 const mode=page.getByLabel("Remove My Information",{exact:true});
 const agent=page.getByLabel("Submitting on behalf of the person",{exact:true});
 if(await mode.count()!==1||await agent.count()!==1||!await mode.isChecked()||!await agent.isChecked())return fail("operator_must_choose_removal_and_agent");
 const fields=[];
 for(const [key,label] of Object.entries(LABELS)){
  const field=page.getByLabel(label,{exact:true});
  if(await field.count()!==1||!await field.isVisible()||!await field.isEnabled())return fail("unverified_fixture_field");
  fields.push([field,values[key]]);
 }
 let filled=0;
 try{for(const [field,value] of fields){await field.fill(value,{timeout:3000});filled++;}}
 catch{return {...fail("preparation_interrupted"),fieldsFilled:filled};}
 return {status:"prepared_not_submitted",fieldsFilled:filled,submitted:false,removed:false,
  manualSteps:["state_and_date_of_birth","signed_authorization_pdf","operator_submission","email_confirmation","independent_recheck"]};
}

 // Attachment preparation remains deliberately confined to the intercepted fictional
 // browser. The PDF originates from the selected fictional authorization record,
 // not from a filesystem path or arbitrary URL supplied by a customer.
import {createHash} from "node:crypto";
const fixtureOwners=Object.freeze({"26-000001":"fictional-basic","26-000002":"fictional-plus"});
export function fixtureAuthorizationPdf(caseNumber,owner){
 if(fixtureOwners[caseNumber]!==owner)throw Error("fixture_owner_mismatch");
 const stream="BT /F1 12 Tf 40 740 Td (FICTIONAL TEST ONLY - NOT VALID AUTHORIZATION) Tj 0 -20 Td (Case "+caseNumber+" / "+owner+") Tj ET\n";
 const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Length "+Buffer.byteLength(stream)+" >>\nstream\n"+stream+"endstream"];
 let pdf="%PDF-1.4\n",offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+" 0 obj\n"+objects[i]+"\nendobj\n";}
 const xref=Buffer.byteLength(pdf);pdf+="xref\n0 6\n0000000000 65535 f \n"+offsets.slice(1).map(o=>String(o).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
 const bytes=Buffer.from(pdf,"ascii");return {caseNumber,owner,signed:true,revoked:false,bytes,sha256:createHash("sha256").update(bytes).digest("hex")};
}
export async function attachPeopleSearchUSAFixtureAuthorization(page,record,{fixtureOnly=false,operatorApproved=false,caseNumber,owner}={}){
 if(!fixtureOnly||!operatorApproved||page?.url?.()!==FIXTURE_URL||fixtureOwners[caseNumber]!==owner)return fail("fixture_approval_required");
 const expected=fixtureAuthorizationPdf(caseNumber,owner);
 if(!record||record.caseNumber!==caseNumber||record.owner!==owner||record.signed!==true||record.revoked!==false||!Buffer.isBuffer(record.bytes)||record.bytes.length>10*1024*1024||record.sha256!==expected.sha256||!record.bytes.equals(expected.bytes))return fail("fixture_authorization_invalid");
 const mode=page.getByLabel("Remove My Information",{exact:true}),agent=page.getByLabel("Submitting on behalf of the person",{exact:true}),field=page.getByLabel("Signed authorization (PDF)",{exact:true});
 if(await mode.count()!==1||await agent.count()!==1||!await mode.isChecked()||!await agent.isChecked()||await field.count()!==1||!await field.isVisible()||!await field.isEnabled()||await field.getAttribute("type")!=="file")return fail("fixture_form_not_verified");
 try{await field.setInputFiles({name:"fictional-authorization.pdf",mimeType:"application/pdf",buffer:record.bytes},{timeout:3000});}
 catch{return fail("fixture_attachment_failed");}
 return {status:"prepared_not_submitted",attachmentPrepared:true,submitted:false,removed:false};
}
