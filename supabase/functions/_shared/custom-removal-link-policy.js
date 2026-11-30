// Validate customer supplied links before forwarding them to the service-only
// atomic database function. Nothing here fetches a customer-supplied URL.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parseCustomRemovalLink(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid request');
  const caseId = input.case_id;
  const rawUrl = input.listing_url;
  const rawSite = input.site_name;
  const rawNote = input.customer_note;
  if (typeof caseId !== 'string' || !uuid.test(caseId) ||
      typeof rawUrl !== 'string' || typeof rawSite !== 'string' ||
      (rawNote != null && typeof rawNote !== 'string')) throw Error('Invalid listing details');
  const listingUrl = rawUrl.trim(), siteName = rawSite.trim();
  const customerNote = rawNote == null ? null : (rawNote.trim() || null);
  if (siteName.length < 2 || siteName.length > 120 ||
      listingUrl.length < 12 || listingUrl.length > 1500 ||
      (customerNote != null && customerNote.length > 500)) throw Error('Invalid listing details');
  let url;
  try { url = new URL(listingUrl); } catch { throw Error('Enter a public HTTPS listing URL'); }
  const host = url.hostname.toLowerCase();
  // This is an input boundary, not permission to scan or visit a website.
  if (url.protocol !== 'https:' || url.username || url.password || url.hash ||
      url.port || /[\\<>\s]/.test(listingUrl) ||
      !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(host) ||
      host === 'localhost' || host.endsWith('.localhost') ||
      host.endsWith('.local') || host.endsWith('.internal') ||
      host.endsWith('.example') || host.endsWith('.test') ||
      host.endsWith('.invalid')) throw Error('Enter a public HTTPS listing URL');
  return {caseId, listingUrl: url.href, siteName, customerNote};
}
