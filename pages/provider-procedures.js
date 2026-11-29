// Internal manual operations guides. These do not enable scans, submissions, or public coverage.
export const PROVIDER_PROCEDURES = Object.freeze({
  idcrawl: Object.freeze({
    title: 'IDCrawl',
    source: 'https://www.idcrawl.com/remove-my-information',
    evidence: 'https://www.idcrawl.com/privacy',
    customerStep: 'The individual must complete the emailed verification link. Agents may need to show authorization; support is not automatic.',
    steps: Object.freeze([
      'Match the exact IDCrawl profile URL to the consenting customer before acting.',
      'Open the official removal form and enter the profile URL and an email address authorized for this request.',
      'Ask the customer or authorized mailbox owner to open the verification email and complete its link.',
      'Save a real provider acknowledgment or confirmation. An emailed link alone is not proof of completed suppression.',
      'Recheck the same public listing later and record the outcome independently.'
    ])
  }),
  locatefamily: Object.freeze({
    title: 'LocateFamily',
    source: 'https://www.locatefamily.com/removal.html',
    evidence: 'https://www.locatefamily.com/privacy_policy.html',
    customerStep: 'A valid, deliverable email is required. The provider may reject disposable emails, mismatched identities, or forms without exact entry numbers.',
    steps: Object.freeze([
      'Locate the exact public record page and note the entry number(s) for the consenting customer.',
      'Use the small removal/trash icon beside the entry. If absent, follow the official removal page to its alternate request form.',
      'Supply the exact LocateFamily listing URL, correct entry number(s), and a valid email address; check the form requirements before any agent submission.',
      'Complete any email confirmation and retain the actual acknowledgment or rejection details. Do not substitute a generic legal/support email.',
      'Revisit the same record page after processing; do not mark removed merely because a form was submitted.'
    ])
  })
});

export function getProviderProcedure(slug) {
  return Object.prototype.hasOwnProperty.call(PROVIDER_PROCEDURES, slug)
    ? PROVIDER_PROCEDURES[slug] : null;
}

export function canRecordManualSubmission(channel) {
  if (!channel || !channel.reviewed_at ||
      !['form', 'email', 'api'].includes(channel.accepted_channel)) return false;
  if (channel.accepted_channel === 'form') {
    try {
      const url = new URL(channel.submission_url);
      return url.protocol === 'https:' && !url.username && !url.password;
    } catch { return false; }
  }
  return true;
}
