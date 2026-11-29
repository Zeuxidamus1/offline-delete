// Whitepages supervised adapter.
// No API credentials, no account data access, no final submission, no CAPTCHA handling.
import {vettedUrl} from './supervised-browser.mjs';

export function whitepagesListingUrl(value){
  const href=vettedUrl(value);
  const url=new URL(href);
  if(!['whitepages.com','www.whitepages.com'].includes(url.hostname.toLowerCase()))
    throw Error('not_whitepages');
  // A specific public listing is required; do not accept search, checkout,
  // suppression pages, privacy policies, or generic Whitepages homepage.
  const path=url.pathname;
  if(!/^\/name\/[a-z0-9%._~+-]+(?:\/[a-z0-9%._~+-]+){1,5}\/?$/i.test(path))
    throw Error('not_a_specific_listing');
  if(url.search)throw Error('listing_query_not_approved');
  return href;
}

/**
 * Prepares the initial Whitepages listing URL field in an operator-visible
 * session. No final clicks, network submissions, or verification automation.
 *
 * The verified route may change over time. If the expected field is ambiguous,
 * fail closed and ask the operator to inspect the live form manually.
 */
export async function prepareWhitepagesListing(page, listingUrl, {operatorApproved=false}={}){
  if(operatorApproved!==true)throw Error('operator_approval_required');
  const href=whitepagesListingUrl(listingUrl);
  const host=new URL(page.url()).hostname.toLowerCase();
  if(!['whitepages.com','www.whitepages.com'].includes(host))
    throw Error('not_on_whitepages');
  const locatorFactories=[
    ()=>page.getByLabel(/(?:profile|listing|record)\s*(?:url|link)/i),
    ()=>page.getByPlaceholder(/(?:profile|listing|record)\s*(?:url|link)/i),
    ()=>page.locator('input[type="url"]')
  ];
  for(const getLocator of locatorFactories){
    const locator=getLocator();
    const count=await locator.count();
    if(count!==1)continue;
    const field=locator.first();
    if(!await field.isVisible()||!await field.isEnabled())continue;
    await field.fill(href,{timeout:5000});
    return {state:'prepared_not_submitted',manualStep:'Review the form and complete any required verification personally.'};
  }
  return {state:'needs_operator',manualStep:'No unique listing URL field found. Do not guess selectors or submit anything.'};
}
