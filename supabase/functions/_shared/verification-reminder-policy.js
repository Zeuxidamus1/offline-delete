// Pure, testable verification deadline and dashboard-only follow-up policies.
// No SMS/email delivery, provider interaction, browser handoff, OTP or fake deadline.
export const DASHBOARD_FOLLOWUP_HOURS=24;
export const MAX_PROVIDER_MINUTES=43200;
export function challengeTiming({
 provider_challenge_started_at:started=null,
 provider_deadline_at:deadline=null,
 dashboard_followup_at:followup=null,
 state='awaiting_customer'
}={},now=Date.now()){
 const start=started?Date.parse(started):NaN;
 const until=deadline?Date.parse(deadline):NaN;
 const next=followup?Date.parse(followup):NaN;
 const validPair=Number.isFinite(start)&&Number.isFinite(until)&&
  until>start&&until-start<=MAX_PROVIDER_MINUTES*60000;
 const providerStatus=!validPair?'not_started':
  now>=until?'expired':
  until-now<=60*60000?'urgent':
  until-now<=3*60*60000?'expiring_soon':'active';
 const due=state==='postponed'&&Number.isFinite(next)&&now>=next;
 return Object.freeze({
  provider_status:providerStatus,
  provider_deadline_at:validPair?new Date(until).toISOString():null,
  dashboard_followup_at:Number.isFinite(next)&&state==='postponed'?
   new Date(next).toISOString():null,
  dashboard_followup_due:due,
  minutes_left:validPair?Math.max(0,Math.ceil((until-now)/60000)):null,
  notification_sent:false,
  automated_verification_started:false
 });
}
export function verifiedChallengeWindow(issuedAt,deadlineMinutes,now=Date.now()){
 if(!Number.isInteger(deadlineMinutes)||deadlineMinutes<1||
    deadlineMinutes>MAX_PROVIDER_MINUTES)return null;
 const issued=Date.parse(issuedAt||'');
 if(!Number.isFinite(issued)||issued>now+120000||
    issued<now-48*60*60*1000)return null;
 const deadline=issued+deadlineMinutes*60000;
 if(!Number.isSafeInteger(deadline)||deadline<=now)return null;
 return Object.freeze({
  provider_challenge_started_at:new Date(issued).toISOString(),
  provider_deadline_at:new Date(deadline).toISOString()
 });
}
export function nextDashboardFollowup(now=Date.now(),providerDeadline=null){
 if(!Number.isFinite(now)||now<0)return null;
 let next=now+DASHBOARD_FOLLOWUP_HOURS*60*60*1000;
 if(providerDeadline){
  const end=Date.parse(providerDeadline);
  if(!Number.isFinite(end)||end<=now+60*60*1000)return null;
  next=Math.min(next,end-60*60*1000);
 }
 return new Date(next).toISOString();
}
