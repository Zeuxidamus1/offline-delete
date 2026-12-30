import {remoteConfig} from './runtime-config.js';
let session=null;
const local=()=>!remoteConfig;
if(!local()){
 try{session=JSON.parse(sessionStorage.getItem('studio.session')||'null')}catch{}
 const hash=new URLSearchParams(location.hash.slice(1));
 if(hash.has('access_token')&&hash.has('refresh_token')){
  session={access_token:hash.get('access_token'),refresh_token:hash.get('refresh_token'),expires_at:Date.now()/1000+Number(hash.get('expires_in')||3600)};
  try{sessionStorage.setItem('studio.session',JSON.stringify(session))}catch{}
  history.replaceState(null,'',location.pathname+location.search+(hash.get('type')==='recovery'?'#reset':'#dashboard'));
 }
}
function persist(data){session=data;if(data?.access_token&&!data.expires_at)data.expires_at=Date.now()/1000+Number(data.expires_in||3600);try{if(data)sessionStorage.setItem('studio.session',JSON.stringify(data));else sessionStorage.removeItem('studio.session')}catch{}}
async function refresh(){if(!session?.refresh_token||!session.expires_at||session.expires_at>Date.now()/1000+60)return;const r=await fetch(remoteConfig.url+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:remoteConfig.key,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:session.refresh_token})});if(!r.ok){persist(null);return}persist(await r.json())}
export async function api(path,body){
 if(local()){const res=await fetch('./api/'+path,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const data=await res.json();if(!res.ok)throw Error(data.error||'Request failed');return data}
 await refresh();if(path==='me'&&!session?.access_token)return {user:null};
 const headers={'Content-Type':'application/json','apikey':remoteConfig.key};if(session?.access_token)headers.Authorization='Bearer '+session.access_token;
 const res=await fetch(remoteConfig.url+'/functions/v1/studio-api',{method:'POST',headers,body:JSON.stringify({path,method:body===undefined?'GET':'POST',body:body??{}})});const data=await res.json();if(!res.ok)throw Error(data.error||'Request failed');return data;
}
export async function remoteAuth(action,input={}){
 if(!remoteConfig)throw Error('Supabase is not configured in this preview');
 const redirect=encodeURIComponent(location.origin+location.pathname),urls={login:'token?grant_type=password',register:'signup?redirect_to='+redirect,recover:'recover?redirect_to='+redirect,logout:'logout',reset:'user'};const endpoint=urls[action];if(!endpoint)throw Error('Invalid authentication action');
 const res=await fetch(remoteConfig.url+'/auth/v1/'+endpoint,{method:action==='reset'?'PUT':'POST',headers:{apikey:remoteConfig.key,'Content-Type':'application/json',...(session?.access_token?{Authorization:'Bearer '+session.access_token}:{})},body:JSON.stringify(input)});const data=await res.json().catch(()=>({}));if(!res.ok)throw Error(data.msg||data.message||'Authentication failed');if(action==='logout')persist(null);else if(data.access_token)persist(data);return data
}
export function isDemo(){return local()}
