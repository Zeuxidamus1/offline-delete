// Operator-only helper for approved forms in a visible Playwright session.
// This module has no browser launcher, navigation, click, submit, CAPTCHA or API code.
// Field labels and approvals must be resolved by a trusted provider-specific adapter.
import {validatedHttpsUrl} from './hybrid-route-planner.mjs';

const ALLOWED_FIELDS = new Set([
  'full_name','first_name','last_name','email','address_line1',
  'city','state','postal_code','listing_url'
]);
function blocked(reason) {
  return Object.freeze({status:'needs_operator',reason,fieldsFilled:0,
    finalSubmissionPerformed:false});
}
function valueIsSafe(key,value,host) {
  if(typeof value!=='string' || !value.trim() ||
    value.length>200 || /[\r\n\u0000-\u001f]/.test(value))return false;
  if(key==='email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value))return false;
  if(key==='listing_url' && !validatedHttpsUrl(value,host))return false;
  return true;
}
/**
 * Prepare ordinary fields on an operator-visible provider form without clicking.
 * A caller MUST verify all approval flags on its trusted backend. Never supply
 * these flags from unauthenticated or customer-editable browser input.
 * Do not pass IDs, SSNs, birth dates, payment information, or CAPTCHA responses.
 */
export async function prepareApprovedFields(page, spec={}, values={}, approvals={}) {
  if(![
    'operatorApproved','customerAuthorizationVerified','exactListingConfirmed',
    'providerAgentPermissionApproved','providerFormReviewed'
  ].every(field=>approvals[field]===true))return blocked('approval_incomplete');

  const {hostname,formUrl,labels}=spec;
  if(typeof hostname!=='string' ||
     !/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/i.test(hostname) ||
     !hostname.includes('.'))
    return blocked('approved_hostname_missing_or_invalid');
  const allowed=validatedHttpsUrl(formUrl,hostname);
  if(!allowed)return blocked('unapproved_form_url');
  let current;
  try { current=new URL(page.url()); } catch { return blocked('invalid_browser_page'); }
  if(current.origin!==new URL(allowed).origin ||
     current.pathname!==new URL(allowed).pathname)
    return blocked('page_did_not_match_approved_route');

  if(!labels || typeof labels!=='object' || Array.isArray(labels))
    return blocked('approved_field_labels_missing');
  const entries=Object.entries(values);
  if(entries.length===0 || entries.length>9)
    return blocked('field_count_invalid');
  const planned=[];
  for(const [field,value] of entries) {
    if(!ALLOWED_FIELDS.has(field) ||
       typeof labels[field]!=='string' ||
       labels[field].trim().length<2 || labels[field].length>100 ||
       !valueIsSafe(field,value,hostname))return blocked('unsupported_or_invalid_field');
    const locator=page.getByLabel(labels[field],{exact:true});
    if(await locator.count()!==1 ||
      !await locator.isVisible() || !await locator.isEnabled())
      return blocked('field_not_unique_visible_or_enabled');
    planned.push([locator,value]);
  }
  let count=0;
  try {
    for(const [locator,value] of planned) {
      await locator.fill(value,{timeout:5000});
      count++;
    }
  } catch {
    return Object.freeze({status:'needs_operator',reason:'field_preparation_interrupted',
      fieldsFilled:count,finalSubmissionPerformed:false});
  }
  return Object.freeze({status:'prepared_not_submitted',fieldsFilled:count,
    finalSubmissionPerformed:false,verificationRequired:'operator_review'});
}
