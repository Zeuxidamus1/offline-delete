// PrivacyDucks provider-email triage helpers.
// Only authenticated, intended-recipient Gmail metadata may suggest a case.
// A subject case marker is UNTRUSTED and never authorizes a link or submission.
import {mailHeader} from './gmail-worker.js';
import {candidateFromMetadata,JOB_REVIEW_STATES} from './provider-verification-mail.js';

export const SPYDIALER_EMAIL_WINDOW_HOURS=24;
const WINDOW_MS=SPYDIALER_EMAIL_WINDOW_HOURS*60*60*1000;
const SOON_MS=3*60*60*1000;
const MAX_CLOCK_SKEW_MS=120000;

export function verificationDeadline(receivedAt,reviewState='linked_pending_human',now=Date.now()){
 const start=Date.parse(receivedAt||'');
 if(!Number.isFinite(start)||!Number.isFinite(now)||start>now+MAX_CLOCK_SKEW_MS)
  return Object.freeze({expires_at:null,deadline_state:'unknown',minutes_remaining:null});
 const expiry=start+WINDOW_MS;
 if(!Number.isSafeInteger(expiry))
  return Object.freeze({expires_at:null,deadline_state:'unknown',minutes_remaining:null});
 const remaining=Math.max(0,Math.ceil((expiry-now)/60000));
 let state=expiry<=now?'expired':(expiry-now<=SOON_MS?'expiring_soon':'pending');
 if(reviewState==='operator_reviewed')state='manually_reviewed';
 if(reviewState==='blocked')state='blocked';
 if(reviewState==='expired')state='expired';
 return Object.freeze({
  expires_at:new Date(expiry).toISOString(),
  deadline_state:state,
  minutes_remaining:remaining
 });
}

/** Strict unique subject marker hint. Returns null if ambiguous or absent. */
export function caseHintFromSubject(message){
 const subjects=mailHeader(message,'Subject');
 if(subjects.length!==1||typeof subjects[0]!=='string'||
    subjects[0].length>300)return null;
 const tokens=[...subjects[0].matchAll(/\bPD-([0-9]{2})-([0-9]{6})\b/gi)];
 if(tokens.length!==1)return null;
 return tokens[0][1]+'-'+tokens[0][2];
}

/**
 * Suggest a pre-existing queue job only if exactly one current job matches
 * a case marker in the authenticated provider email metadata.
 * This is a HINT only. The API must verify full case eligibility both when
 * displaying suggestions and again at link time. Never persist subject text.
 */
export function suggestedCaseFromMetadata(message,jobs,now=Date.now()){
 const candidate=candidateFromMetadata(message,now);
 if(!candidate)return null;
 const hint=caseHintFromSubject(message);
 if(!hint||!Array.isArray(jobs))return null;
 const matches=jobs.filter(item=>item&&item.case_number===hint&&
   item.site_slug===candidate.site_slug&&
   JOB_REVIEW_STATES.includes(item.status));
 if(matches.length!==1||typeof matches[0].id!=='string')return null;
 return Object.freeze({
  job_id:matches[0].id,
  case_number:hint,
  evidence:'untrusted_subject_case_marker',
  requires_manual_confirmation:true,
  verified_customer_match:false
 });
}
