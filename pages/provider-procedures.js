// Internal manual operations guides. These do not enable scans, submissions, or public coverage.
export const PROVIDER_PROCEDURES = Object.freeze({
  "whitepages": Object.freeze({
    title: "Whitepages",
    source: "https://www.whitepages.com/suppression-requests",
    evidence: "https://www.whitepages.com/privacy/consumer-rights",
    customerStep: "Listing URL and phone verification may be required. A person must complete the verification call; do not automate phone verification.",
    steps: Object.freeze([
      "Verify the exact Whitepages listing URL and customer authorization.",
      "Open the official suppression request form and confirm the displayed identity.",
      "Complete the required phone verification through the customer or authorized person.",
      "Save a genuine submission confirmation and schedule a separate listing recheck."
    ])
  }),
  "truepeoplesearch": Object.freeze({
    title: "TruePeopleSearch",
    source: "https://www.truepeoplesearch.com/removal",
    evidence: "https://www.truepeoplesearch.com/",
    customerStep: "A CAPTCHA and emailed confirmation link may be required; use an address approved for the request and complete verification legitimately.",
    steps: Object.freeze([
      "Validate the matching public profile and authorization.",
      "Use the official removal flow, including any authorization representation and CAPTCHA.",
      "Complete the email verification link through its intended recipient.",
      "Retain actual acknowledgment and verify the listing separately."
    ])
  }),
  "fastpeoplesearch": Object.freeze({
    title: "FastPeopleSearch",
    source: "https://www.fastpeoplesearch.com/optout",
    evidence: "https://www.fastpeoplesearch.com/",
    customerStep: "The current opt-out begins with an email verification link and CAPTCHA. Do not bypass either requirement.",
    steps: Object.freeze([
      "Identify the correct public record and authorized requester.",
      "Use the current provider opt-out form, not an unverified support email.",
      "Complete the provider email link and any human verification.",
      "Record the actual receipt and independently confirm eventual suppression."
    ])
  }),
  "familytreenow": Object.freeze({
    title: "FamilyTreeNow",
    source: "https://www.familytreenow.com/optout",
    evidence: "https://www.familytreenow.com/privacy",
    customerStep: "The official form can require a CAPTCHA or other human verification. Check the live page; an automated reader may be blocked.",
    steps: Object.freeze([
      "Check that the indexed listing is the customer's own record.",
      "Open the official opt-out form and inspect current eligibility and agent rules.",
      "Have the authorized person complete any CAPTCHA or verification steps.",
      "Log only a genuine acknowledgment; recheck because records may reappear."
    ])
  }),
  "nuwber": Object.freeze({
    title: "Nuwber",
    source: "https://nuwber.com/removal/link",
    evidence: "https://nuwber.com/privacy",
    customerStep: "The process starts with a specific public profile URL and may require email confirmation; live pages can block automated access.",
    steps: Object.freeze([
      "Find the correct Nuwber person profile and copy its exact URL.",
      "Open the official removal link and check current submission requirements.",
      "Complete any emailed verification through an authorized mailbox.",
      "Document the provider's actual response; recheck the public URL."
    ])
  }),
  "clustrmaps": Object.freeze({
    title: "ClustrMaps",
    source: "https://clustrmaps.com/bl/opt-out",
    evidence: "https://clustrmaps.com/bl/policy",
    customerStep: "The provider domain was reported offline in November 2026. Treat the route as unavailable until directly checked; do not claim a submission.",
    steps: Object.freeze([
      "Check whether the official ClustrMaps website currently resolves and offers a real removal form.",
      "If unavailable, record site unavailable; do not invent a submission or use speculative addresses.",
      "If restored, establish current agent eligibility, exact record URL, and verification requirements.",
      "Record only a real provider confirmation and separately verify removal."
    ])
  }),
  "cocofinder": Object.freeze({
    title: "CocoFinder",
    source: "https://cocofinder.com/remove-my-info",
    evidence: "https://cocofinder.com/privacy",
    customerStep: "The removal form may lead to a hosted external form and may require a Google session. The support email is an unverified candidate for agent automation.",
    steps: Object.freeze([
      "Find the exact listing URL and confirm the customer's authorization.",
      "Open the official Remove My Info page and follow its current linked form.",
      "Confirm whether an authorized agent may submit and complete any verification legitimately.",
      "Keep the real submission receipt; email alone is not evidence of deletion."
    ])
  }),
  "thatsthem": Object.freeze({
    title: "That's Them",
    source: "https://thatsthem.com/optout",
    evidence: "https://thatsthem.com/",
    customerStep: "Use the provider's opt-out form. Confirm its current agent policy before submitting for a customer.",
    steps: Object.freeze([
      "Identify and verify the customer's exact That's Them listing.",
      "Open the official opt-out route and check current identity and agent conditions.",
      "Submit only if an authorized agent is permitted and the form can be completed as required.",
      "Record the real request outcome, then revisit the listing URL to verify."
    ])
  }),
  "usphonebook": Object.freeze({
    title: "USPhoneBook",
    source: "https://www.usphonebook.com/removal",
    evidence: "https://www.usphonebook.com/",
    customerStep: "The form requires email confirmation and CAPTCHA; any link may expire after 24 hours. Never mark suppression complete solely from its submission.",
    steps: Object.freeze([
      "Verify the correct record and authorization for this individual.",
      "Open the official removal form and complete its requester identity and CAPTCHA fields.",
      "Have the intended email recipient open the verification link and finish the provider flow.",
      "Capture the in-progress and processed notices if received; separately verify the listing."
    ])
  }),
  "veripages": Object.freeze({
    title: "Veripages",
    source: "https://veripages.com/inner/control-privacy",
    evidence: "https://veripages.com/",
    customerStep: "The provider removal form appears to require profile URL, name, and email verification. Alternative URLs are reported; confirm the live official route.",
    steps: Object.freeze([
      "Check the current Veripages official privacy removal form and exact record URL.",
      "Confirm whether the customer's authorized agent may use the route.",
      "Complete the requested email verification without bypassing challenges.",
      "Save an authentic response and verify disappearance of the same listing."
    ])
  }),
  spydialer: Object.freeze({
    title: 'Spy Dialer',
    source: 'https://www.spydialer.com/optout',
    evidence: 'https://www.spydialer.com/notice-at-collection',
    customerStep: 'A human must complete the anti-bot challenge. The initial request emails a link to the authorized agent, which expires after 24 hours. The consumer may also be required to verify identity or authorization.',
    steps: Object.freeze([
      'Check the exact customer record, signed authorization, eligibility and current provider instructions. Agent support does not constitute permission for unattended bots.',
      'Open the official opt-out page. A human chooses the authorized-agent option and enters separate agent first name, last name and email fields, followed by the subject name and email.',
      'Have an operator review the consent statement and complete the site human-verification challenge. Only the operator may click Continue.',
      'Open the opt-out link received at the authorized agent mailbox within 24 hours, and complete the record-matching form as instructed. Do not automate verification.',
      'Save a real submission receipt or confirmation email. A filled first-stage form and emailed link are not proof of submission.',
      'If the provider approves the request, allow its stated processing period, then independently verify the listing is no longer present before marking removed.'
    ])
  }),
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

/**
 * Admin task guidance only. The guide is informational; a reviewed registry
 * record, current customer authorization and server checks decide eligibility.
 * Never treat viewing a provider guide as permission to submit.
 */
export function providerTaskGuidance(slug,channel,deliveryStatus,paid,revoked) {
  const guide=getProviderProcedure(slug);
  const approved=canRecordManualSubmission(channel);
  if(deliveryStatus==='submitted')return {
    state:'submission_recorded',
    headline:'Request recorded. Verify the public listing before claiming removal.',
    detail:'Use the real provider receipt and response to determine the next step.',
    customerStep:guide?.customerStep||null,
    approved,
    instructionsUrl:guide?.source||null
  };
  if(!paid)return {
    state:'payment_required',headline:'Awaiting payment. Do not submit a request.',
    detail:'A paid customer case is required before processing.',
    customerStep:guide?.customerStep||null,approved:false,instructionsUrl:guide?.source||null
  };
  if(revoked)return {
    state:'authorization_revoked',headline:'Authorization revoked. Do not submit a request.',
    detail:'Customer authorization must be valid before processing.',
    customerStep:guide?.customerStep||null,approved:false,instructionsUrl:guide?.source||null
  };
  if(!approved)return {
    state:'verify_channel',headline:'Research provider channel before submitting.',
    detail:guide
      ?'Instructions are available, but agent submission permission has not been approved in the registry.'
      :'No documented procedure or approved submission route for this provider.',
    customerStep:guide?.customerStep||null,approved:false,instructionsUrl:guide?.source||null
  };
  return {
    state:'manual_processing',headline:'Manual provider action required.',
    detail:'Use the reviewed submission route. Complete required verification and record only a real receipt.',
    customerStep:guide?.customerStep||null,approved:true,
    instructionsUrl:channel?.accepted_channel==='form'
      ?channel.submission_url:(guide?.source||null)
  };
}
