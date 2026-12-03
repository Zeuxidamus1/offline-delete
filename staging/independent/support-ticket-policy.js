const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parseSupportTicket(input){
 if(!input||typeof input!=="object"||Array.isArray(input))throw Error("Invalid ticket");
 const {category,subject,message,case_kind,case_id}=input;
 if(!["account","billing","removal","verification","other"].includes(category)||
 typeof subject!=="string"||typeof message!=="string"||
 subject.trim().length<3||subject.trim().length>120||message.trim().length<5||message.trim().length>2000||
 /[\u0000-\u001f\u007f]/.test(subject)||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(message))
 throw Error("Invalid ticket");
 if((case_kind==null)!==(case_id==null)||case_kind!=null&&(!["legacy","subscription"].includes(case_kind)||typeof case_id!=="string"||!UUID.test(case_id)))
 throw Error("Invalid case reference");
 return {category,subject:subject.trim(),message:message.trim(),legacy_case_id:case_kind==="legacy"?case_id:null,subscription_case_id:case_kind==="subscription"?case_id:null};
}
export function attachTicketContext(ticket,profile,caseRecord){
 if(!ticket||!profile||ticket.user_id!==profile.user_id)throw Error("Invalid ticket owner");
 const id=ticket.legacy_case_id||ticket.subscription_case_id;
 if(id&&(!caseRecord||caseRecord.id!==id||caseRecord.user_id!==ticket.user_id))throw Error("Invalid case owner");
 return {...ticket,customer_number:profile.customer_number??null,case_number:caseRecord?.case_number??null};
}
