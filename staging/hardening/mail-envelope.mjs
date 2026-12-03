// Only normalized synthetic envelopes, not live Gmail messages. No body, URL or attachment processing.
const senders=new Set(["receipts@alpha.example.invalid","receipts@beta.example.invalid","unknown@example.invalid"]);
export function parseSyntheticEnvelope(value){
 if(!value||value.fixture!==true||typeof value.messageId!=="string"||!/^fixture:[a-z0-9:_-]{1,100}$/.test(value.messageId)||!Array.isArray(value.headers)||value.headers.length>30)throw Error("Synthetic envelope required");
 const take=name=>{const values=value.headers.filter(h=>typeof h?.name==="string"&&h.name.toLowerCase()===name).map(h=>h.value);if(values.length!==1||typeof values[0]!=="string"||/[\r\n\u0000]/.test(values[0]))throw Error("Ambiguous header");return values[0];};
 const from=take("from"),subject=take("subject");
 if(!senders.has(from)||subject.length>200)throw Error("Synthetic sender and subject required");
 return {p_key:value.messageId,p_sender:from,p_subject:subject};
}
