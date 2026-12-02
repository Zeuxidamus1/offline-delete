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
