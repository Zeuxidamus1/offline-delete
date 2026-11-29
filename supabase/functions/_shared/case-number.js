// Friendly case lookup; canonical numbers are stored only after verified payment.
// This never generates a case number or changes a database sequence.
export function normalizeCaseNumber(input) {
  if(typeof input!=='string')return null;
  const match=/^([0-9]{2})-0*([1-9][0-9]{0,5})$/.exec(input.trim());
  if(!match)return null;
  const sequence=Number(match[2]);
  if(!Number.isSafeInteger(sequence)||sequence<1||sequence>999999)return null;
  return match[1]+'-'+String(sequence).padStart(6,'0');
}
