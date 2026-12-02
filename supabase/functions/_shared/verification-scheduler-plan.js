// Pure dry-run planner. No database, mail, cron, or provider access.
const time=v=>typeof v==="string"?Date.parse(v):NaN;
export function verificationSchedulePlan({actions=[],preferences=[],deliveries=[],now,limit=6}={}){
 if(!Number.isFinite(now)||!Number.isInteger(limit)||limit<1||limit>6)throw Error("Invalid bounded reminder run");
 const prefs=new Map(preferences.map(p=>[p.user_id,p]));
 const delivered=new Set(deliveries.map(d=>d.event_key));
 const pending=[],expired=[],uncertain=[];
 for(const d of deliveries){
  if(d.status==="sending"&&Number.isFinite(time(d.attempted_at))&&time(d.attempted_at)<=now-15*60*1000)uncertain.push(d.id);
 }
 for(const a of actions){
  if(!a.id||!a.user_id||!Number.isInteger(a.version)||!["awaiting_customer","postponed","ready_for_operator"].includes(a.state))continue;
  const end=time(a.provider_deadline_at),started=time(a.provider_challenge_started_at);
  if(Number.isFinite(started)){
   if(Number.isFinite(end)&&end>started&&end-started<=43200*60000&&end<=now)expired.push({id:a.id,version:a.version});
   continue; // Never email a live or unknown-length provider challenge.
  }
  if(a.provider_challenge_started_at||a.provider_deadline_at||a.state==="ready_for_operator")continue;
  const pref=prefs.get(a.user_id);
  const due=a.state==="postponed"?time(a.dashboard_followup_at):time(a.requested_at);
  const consent=time(pref?.consented_at);
  if(pref?.enabled!==true||!Number.isFinite(consent)||!Number.isFinite(due)||consent>due||due>now)continue;
  const kind=a.state==="postponed"?"followup":"assignment";
  const key="v1:"+a.id+":"+kind+":"+a.version;
  if(delivered.has(key))continue;
  // Avoid repeated automatic attempts across version changes; manual review
  // is needed when a previous attempt failed or is still uncertain.
  if(deliveries.some(d=>d.action_id===a.id&&["sending","needs_review"].includes(d.status)))continue;
  pending.push({id:a.id,user_id:a.user_id,version:a.version,event_kind:kind,event_key:key,due});
 }
 pending.sort((a,b)=>a.due-b.due||a.id.localeCompare(b.id));
 const seen=new Set();const candidates=[];
 for(const item of pending){
  if(candidates.length>=limit)break;
  if(seen.has(item.user_id))continue;
  seen.add(item.user_id);candidates.push(item);
 }
 return {candidates,expired,uncertain,dispatch:false};
}
