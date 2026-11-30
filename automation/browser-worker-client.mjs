// HTTPS-only service bridge, separate from the public customer/admin Edge API.
// It never sends the worker credential to any website in Playwright.
const JOB_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function assertEndpoint(url){
 let u;
 try{u=new URL(url);}catch{throw Error('invalid_worker_endpoint');}
 if(u.protocol!=='https:'||u.username||u.password||u.hash||u.search||
    u.port||!u.hostname.toLowerCase().startsWith('plapeurvvjezzdeoyxmu.supabase.co')||
    u.hostname.toLowerCase()!=='plapeurvvjezzdeoyxmu.supabase.co'||
    !/^\/functions\/v1\/browser-removal-worker\/?$/.test(u.pathname))
  throw Error('invalid_worker_endpoint');
 return u.href;
}
export function createBrowserWorkerClient({
 endpoint,workerKey,fetchImpl=fetch,timeoutMs=15000
}={}){
 const target=assertEndpoint(endpoint);
 if(typeof workerKey!=='string'||workerKey.length<32||workerKey.length>512)
  throw Error('worker_credential_not_configured');
 if(!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>30000)
  throw Error('invalid_worker_timeout');
 async function invoke(action,fields={}){
  const res=await fetchImpl(target,{
   method:'POST',
   headers:{'Content-Type':'application/json','x-privacyducks-worker-key':workerKey},
   body:JSON.stringify({action,...fields}),
   signal:AbortSignal.timeout(timeoutMs),
   redirect:'error'
  });
  if(!res.ok)throw Error('worker_api_rejected_'+res.status);
  const payload=await res.json();
  if(!payload||typeof payload!=='object'||payload.error)
   throw Error('worker_api_bad_response');
  return payload;
 }
 return Object.freeze({
  claim:async jobId=>{
   if(!JOB_ID.test(jobId||''))throw Error('invalid_job_id');
   return invoke('claim',{job_id:jobId});
  },
  complete:async(jobId,leaseKey,result,reasonCode)=>{
   if(!JOB_ID.test(jobId||'')||!/^[a-f0-9]{64}$/.test(leaseKey||''))
    throw Error('invalid_lease_completion');
   return invoke('complete',{
    job_id:jobId,lease_key:leaseKey,result,reason_code:reasonCode
   });
  }
 });
}
