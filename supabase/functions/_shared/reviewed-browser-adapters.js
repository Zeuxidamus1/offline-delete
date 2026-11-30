// Trusted, source-reviewed provider form mapping.
// Never accept CSS selectors, field labels or approval flags from worker input.
// No live providers have passed an authorized-agent and end-to-end form review.
export const PRODUCTION_ADAPTERS=Object.freeze({});
export function reviewedAdapterFor({site,formUrl}={}){
 if(!site||!formUrl||typeof site.slug!=='string')return null;
 const adapter=PRODUCTION_ADAPTERS[site.slug];
 if(!adapter||adapter.operationallyApproved!==true)return null;
 try{
  const url=new URL(formUrl);
  if(url.protocol!=='https:'||url.username||url.password||url.hash||
    url.hostname!==adapter.hostname||url.pathname!==adapter.pathname||
    url.search!=='')return null;
 }catch{return null;}
 return Object.freeze({
  hostname:adapter.hostname,formUrl,
  labels:Object.freeze({...adapter.labels})
 });
}
