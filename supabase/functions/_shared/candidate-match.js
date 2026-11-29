// Conservative identity screening for third-party search-index hits.
// A search-engine mention is not a verified person match.
// Pure JavaScript so the same rules can be tested under Node and used by Deno functions.
function normalized(value) {
  return String(value ?? '').normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function beginsWithIdentity(text, first, last) {
  if (!text) return false;
  const name = first + ' ' + last;
  if (text === name || text.startsWith(name + ' ')) return true;
  // An optional single-letter middle initial is allowed. Do not match partial names.
  const initial = text.slice(first.length);
  return initial.startsWith(' ') &&
    /^[ ][a-z] /.test(initial) &&
    (initial.slice(3) === last || initial.slice(3).startsWith(last + ' '));
}

const TITLE_INTRODUCTIONS = [
  'people records for ', 'public records for ', 'public records of ',
  'research ', 'profile for ', 'profile of ', 'record for ',
  'information on ', 'about '
];

function titleLead(text) {
  for (const prefix of TITLE_INTRODUCTIONS) {
    if (text.startsWith(prefix)) return {prefixed:true, lead:text.slice(prefix.length)};
  }
  return {prefixed:false, lead:text};
}

function hasIdentityInPath(path, first, last) {
  const tokens = normalized(path).split(' ');
  const firstTokens = first.split(' ');
  const lastTokens = last.split(' ');
  const testAt = (start, middleLength) => {
    const leading = tokens.slice(start, start + firstTokens.length).join(' ') === first;
    if (!leading) return false;
    const middleAt = start + firstTokens.length;
    if (middleLength && !/^[a-z]$/.test(tokens[middleAt]||'')) return false;
    return tokens.slice(middleAt + middleLength, middleAt + middleLength + lastTokens.length).join(' ') === last;
  };
  for (let i=0;i<tokens.length;i++) if (testAt(i,0) || testAt(i,1)) return true;
  return false;
}

/**
 * Returns a {url, match_evidence} candidate or null.
 * Deliberately does NOT inspect result.content: descriptions often mention relatives,
 * neighbors, and search-form names unrelated to the primary record.
 * All accepted results remain possible, never verified, until a user confirms.
 */
export function matchIndexedCandidate(result, profile, site) {
  if (!result || typeof result.url !== 'string') return null;
  const first = normalized(profile?.first_name);
  const last = normalized(profile?.last_name);
  if (!first || !last) return null;
  let url;
  try { url = new URL(result.url); } catch { return null; }
  const host = url.hostname.toLowerCase();
  const domain = String(site?.domain||'').toLowerCase().replace(/^www\./,'');
  if (!domain || url.protocol !== 'https:' ||
      url.username || url.password ||
      !(host === domain || host === 'www.' + domain)) return null;
  const path = url.pathname.toLowerCase();
  if (path === '/' || [
    '/checkout','/optout','/opt-out','/removal','/search',
    '/suppression','/privacy','/login','/register','/terms',
    '/contact','/help','/faq'
  ].some(blocked => path === blocked || path.startsWith(blocked + '/') || path.startsWith(blocked + '-'))) return null;
  if (site.slug === 'whitepages') {
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length !== 4 || parts[0].toLowerCase() !== 'name' ||
        !/^[a-z0-9]{6,40}$/i.test(parts[3])) return null;
  }
  const title = normalized(result.title);
  const {prefixed,lead} = titleLead(title);
  const titleMatch = beginsWithIdentity(lead,first,last);
  // Also reject a title explicitly headed by another person's name even when
  // a search-index URL was built with the searched name.
  const anotherPersonHeading=/^[A-Z][a-zA-Z'-]+\s+[A-Z][a-zA-Z'-]+(?:['’]s|\s*[-|,:]|\s+(?:Public|Phone|Records|Address|Profile|Age)\b)/.test(
    String(result.title||'').trim());
  if(anotherPersonHeading && !titleMatch) return null;
  // When a page expressly names its subject in the title, do not accept a different
  // person's profile merely because the searched name appears in its URL or excerpt.
  if (prefixed && !titleMatch) return null;
  // A provider may label the primary record's name inside its indexed excerpt.
  // Use that solely as a veto if it explicitly conflicts, never as positive proof.
  const labeledSubject=String(result.content||'').match(
    /(?:^|[\n\r|])\s*(?:NAME|FULL NAME)\s*:\s*([^\n\r|,]{3,85})/i);
  if(labeledSubject && !beginsWithIdentity(normalized(labeledSubject[1]),first,last))
    return null;
  let decodedPath;
  try { decodedPath = decodeURIComponent(url.pathname); } catch { decodedPath = url.pathname; }
  const urlMatch = hasIdentityInPath(decodedPath,first,last);
  if (!titleMatch && !urlMatch) return null;
  url.hash = '';
  return {url:url.href,match_evidence:titleMatch?'primary_title':'profile_url'};
}
