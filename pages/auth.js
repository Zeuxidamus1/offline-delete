import { createClient } from '@supabase/supabase-js';
import { checkoutRecordId, candidateProfileLink, profileLink } from './whitepages-links.js';
import { getProviderProcedure, canRecordManualSubmission } from './provider-procedures.js';

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    flowType: 'pkce',
    storageKey: 'offline-delete-auth',
    detectSessionInUrl: true,
    persistSession: true
  }
});

const { auth } = supabase;
const signIn = new URL('./signin.html', window.location.href);
const home = new URL('./', window.location.href);
const dashboard = new URL('./dashboard.html', home);
const page = document.body.dataset.page;
const signInButton = document.querySelector('#github-signin');
const passwordForm = document.querySelector('#password-auth');
const status = document.querySelector('#status');
const callback = new URL(window.location.href);
const confirmationFailed = callback.searchParams.has('error') ||
  new URLSearchParams(callback.hash.slice(1)).has('error');

function withTimeout(promise, milliseconds = 12000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), milliseconds))
  ]);
}

function go(destination) {
  window.location.replace(destination.href);
}

let recoveryUserId;
let homeAuthMode = 'signin';
if (page === 'home') {
  const signinTab = document.querySelector('#home-signin-tab');
  const signupTab = document.querySelector('#home-signup-tab');
  const submit = document.querySelector('#home-auth-submit');
  const title = document.querySelector('#home-auth-title');
  const password = document.querySelector('#password');
  const switchMode = mode => {
    homeAuthMode = mode;
    signinTab.setAttribute('aria-pressed', String(mode === 'signin'));
    signupTab.setAttribute('aria-pressed', String(mode === 'signup'));
    submit.textContent = mode === 'signup' ? 'Create account' : 'Sign in';
    title.textContent = mode === 'signup' ? 'Create your account' : 'Welcome to PrivacyDucks';
    password.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    status.textContent = '';
  };
  signinTab?.addEventListener('click', () => switchMode('signin'));
  signupTab?.addEventListener('click', () => switchMode('signup'));
}
if (page === 'signin') {
  const recovery = document.createElement('div');
  recovery.innerHTML = `
    <form id="request-password-reset" method="post" hidden>
      <label for="recovery-email">Email address</label>
      <input id="recovery-email" name="email" type="email" autocomplete="email" required>
      <button type="submit">Send reset link</button>
    </form>
    <form id="reset-password" method="post" style="display:none" hidden>
      <label for="new-password">New password</label>
      <input id="new-password" name="password" type="password" autocomplete="new-password" minlength="8" required>
      <label for="confirm-password">Confirm new password</label>
      <input id="confirm-password" name="confirmation" type="password" autocomplete="new-password" minlength="8" required>
      <button type="submit">Update password</button>
    </form>`;
  passwordForm.after(recovery);
  const requestForm = recovery.querySelector('#request-password-reset');
  const resetForm = recovery.querySelector('#reset-password');
  const heading = document.querySelector('#title');
  const footer = document.querySelector('.account-switch');
  const mode = callback.searchParams.get('view');
  const requestingReset = mode === 'reset';
  const usingGitHub = mode === 'github';
  const alternateView = requestingReset || usingGitHub;

  function viewLink(label, view) {
    const link = document.createElement('a');
    const url = new URL(signIn);
    if (view) url.searchParams.set('view', view);
    link.href = url.href;
    link.textContent = label;
    return link;
  }

  document.querySelector('.auth-divider').hidden = true;
  passwordForm.hidden = alternateView;
  signInButton.hidden = !usingGitHub;
  requestForm.hidden = !requestingReset;
  if (alternateView) {
    heading.textContent = requestingReset ? 'Reset your password' : 'Sign in with GitHub';
    footer.replaceChildren(viewLink('Back to email sign-in'));
  } else {
    const options = document.createElement('nav');
    options.className = 'account-switch';
    options.setAttribute('aria-label', 'Other sign-in options');
    options.style.cssText = 'flex-wrap:wrap;column-gap:1.25rem';
    options.append(viewLink('Sign in with GitHub', 'github'), viewLink('Forgot password?', 'reset'));
    footer.before(options);
  }

  // Register before querying the session so an incoming recovery callback
  // can take precedence over the normal signed-in redirect.
  auth.onAuthStateChange((event, session) => {
    if (event !== 'PASSWORD_RECOVERY' || !session) return;
    recoveryUserId = session.user.id;
    for (const control of [passwordForm, requestForm, signInButton, ...document.querySelectorAll('.account-switch')]) {
      control.hidden = true;
      control.style.display = 'none';
    }
    heading.textContent = 'Set a new password';
    resetForm.hidden = false;
    resetForm.style.removeProperty('display');
    status.textContent = '';
    resetForm.elements.password.focus();
  });

  requestForm.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = requestForm.querySelector('button');
    submit.disabled = true;
    status.textContent = 'Requesting a reset link…';
    try {
      const email = requestForm.elements.email.value.trim();
      const { error } = await withTimeout(auth.resetPasswordForEmail(email, { redirectTo: signIn.href }));
      if (error && error.code !== 'user_not_found') throw error;
      status.textContent = 'If an account exists for that email, check your inbox. Open the reset link in the same browser.';
    } catch (error) {
      status.textContent = error.status === 429
        ? 'Too many requests. Wait a few minutes and try again.'
        : 'We couldn’t request a reset link. Try again.';
    } finally {
      submit.disabled = false;
    }
  });

  resetForm.addEventListener('submit', async event => {
    event.preventDefault();
    const { password, confirmation } = resetForm.elements;
    if (password.value !== confirmation.value) {
      status.textContent = 'The passwords don’t match.';
      confirmation.focus();
      return;
    }
    const submit = resetForm.querySelector('button');
    submit.disabled = true;
    status.textContent = 'Updating your password…';
    try {
      const { data, error: sessionError } = await withTimeout(auth.getUser());
      if (sessionError || data.user?.id !== recoveryUserId) {
        status.textContent = 'Your reset session has ended. Reopen sign-in and request a new link.';
        return;
      }
      const { error } = await withTimeout(auth.updateUser({ password: password.value }));
      if (error) throw error;
      resetForm.reset();
      resetForm.hidden = true;
      resetForm.style.display = 'none';
      status.textContent = 'Password updated.';
      const continueLink = document.createElement('a');
      continueLink.href = home.href;
      continueLink.textContent = 'Continue to your account';
      status.after(continueLink);
      continueLink.focus();
    } catch (error) {
      const messages = {
        weak_password: 'Choose a stronger password.',
        same_password: 'Choose a password different from your current password.'
      };
      status.textContent = messages[error.code] ?? 'We couldn’t update your password. Try again.';
    } finally {
      submit.disabled = false;
    }
  });
}

if (passwordForm) {
  passwordForm.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = passwordForm.querySelector('button');
    const values = new FormData(passwordForm);
    const credentials = { email: values.get('email').trim(), password: values.get('password') };
    const signingUp = page === 'signup' || (page === 'home' && homeAuthMode === 'signup');
    submit.disabled = true;
    if (signInButton) signInButton.disabled = true;
    status.textContent = signingUp ? 'Creating your account…' : 'Signing you in…';
    try {
      const { data, error } = await withTimeout(signingUp
        ? auth.signUp({ ...credentials, options: { emailRedirectTo: home.href } })
        : auth.signInWithPassword(credentials));
      if (error) {
        const messages = {
          email_not_confirmed: 'Confirm your email before signing in.',
          invalid_credentials: 'Incorrect email address or password. Try again or select Forgot password?',
          weak_password: 'Choose a stronger password.',
          over_email_send_rate_limit: 'Too many attempts. Try again in a few minutes.',
          over_request_rate_limit: 'Too many attempts. Try again in a few minutes.',
          email_address_not_authorized: 'Email signup is temporarily unavailable. Use GitHub to continue.'
        };
        status.textContent = messages[error.code] ??
          (signingUp ? 'We couldn’t create your account. Try again.' : 'We couldn’t sign you in. Try again.');
      } else if (data.session) {
        go(dashboard);
      } else if (signingUp) {
        status.textContent = 'Check your email to confirm your account.';
      } else {
        status.textContent = 'We couldn’t sign you in. Try again.';
      }
    } catch (error) {
      status.textContent = error.message === 'timeout' ? 'Sign-in is taking too long. Check your connection and try again.' : 'Authentication is temporarily unavailable. Try again.';
    } finally {
      submit.disabled = false;
      if (signInButton) signInButton.disabled = false;
    }
  });
}

if (signInButton) {
  signInButton.addEventListener('click', async () => {
    signInButton.disabled = true;
    status.textContent = 'Connecting to GitHub…';
    try {
      const { error } = await withTimeout(auth.signInWithOAuth({
        provider: 'github',
        options: { redirectTo: home.href }
      }));
      if (error) throw error;
    } catch {
      status.textContent = 'GitHub sign-in is temporarily unavailable. Try again.';
      signInButton.disabled = false;
    }
  });
}


async function initializeProfile(user) {
  const form = document.querySelector('#profile-form');
  const feedback = document.querySelector('#status');
  const save = document.querySelector('#save-profile');
  const remove = document.querySelector('#delete-profile');
  if (!form) return;
  const toast = document.querySelector('#profile-toast');
  const toastMessage = document.querySelector('#profile-toast-message');
  const toastClose = document.querySelector('#profile-toast-close');
  let toastTimer;
  function hideToast() {
    clearTimeout(toastTimer);
    toast.hidden = true;
    toast.classList.remove('is-visible');
  }
  function showToast(message, type = 'success') {
    clearTimeout(toastTimer);
    toastMessage.textContent = message;
    toast.classList.toggle('is-error', type === 'error');
    toast.querySelector('.profile-toast-icon').textContent = type === 'error' ? '!' : '✓';
    toast.hidden = false;
    toast.classList.remove('is-visible');
    requestAnimationFrame(() => toast.classList.add('is-visible'));
    if (type === 'success') toastTimer = setTimeout(hideToast, 4500);
  }
  toastClose?.addEventListener('click', hideToast);
  const fields = ['first_name','middle_name','last_name','alternate_name','phone','street_address','city','state','postal_code'];
  function errorMessage(error) {
    if (error?.code === '42501') return 'You do not have permission to access this profile.';
    return 'Unable to save or load your profile. Please try again.';
  }
  async function loadProfile() {
    feedback.textContent = 'Loading profile…';
    form.querySelectorAll('input').forEach(input => input.disabled = true);
    try {
      const { data, error } = await withTimeout(supabase.from('customer_profiles')
        .select('first_name, middle_name, last_name, alternate_name, phone, street_address, city, state, postal_code, consent_to_search')
        .eq('user_id', user.id).maybeSingle());
      if (error) throw error;
      for (const name of fields) form.elements[name].value = data?.[name] ?? '';
      form.elements.consent_to_search.checked = data?.consent_to_search === true;
      remove.hidden = !data;
      const nextLink=document.getElementById('profile-continue');if(nextLink)nextLink.hidden=!data;
      feedback.textContent = data ? '' : 'No profile saved yet.';
    } catch (error) {
      feedback.textContent = error.message === 'timeout' ? 'Profile request timed out. Refresh and try again.' : errorMessage(error);
    } finally {
      form.querySelectorAll('input').forEach(input => input.disabled = false);
    }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const firstName = form.elements.first_name.value.trim();
    const lastName = form.elements.last_name.value.trim();
    if (!firstName || !lastName || firstName.length > 80 || lastName.length > 80) {
      feedback.textContent = 'Enter your first and last name.';
      return;
    }
    const payload = { user_id: user.id, first_name: firstName, last_name: lastName,
      consent_to_search: form.elements.consent_to_search.checked };
    for (const name of fields.filter(name => !['first_name','last_name'].includes(name))) {
      const value = form.elements[name].value.trim();
      payload[name] = value || null;
    }
    hideToast();
    save.disabled = true;
    remove.disabled = true;
    feedback.textContent = 'Saving profile…';
    save.textContent = 'Saving…';
    try {
      const { error } = await withTimeout(supabase.from('customer_profiles')
        .upsert(payload, { onConflict: 'user_id' }));
      if (error) throw error;
      remove.hidden = false;
      const nextLink=document.getElementById('profile-continue');if(nextLink)nextLink.hidden=false;
      feedback.textContent = '';
      showToast('Information saved');
      // Private admin alert is enqueued by the database on the first profile save.
      // Email delivery is optional and does not block saving the profile.
      supabase.functions.invoke('case-alerts',{method:'POST'}).catch(()=>{});
    } catch (error) {
      feedback.textContent = '';
      showToast(error.message === 'timeout' ? 'Save timed out. Check your connection.' : errorMessage(error), 'error');
    } finally {
      save.disabled = false;
      save.textContent = 'Save Profile';
      remove.disabled = false;
    }
  });
  remove.addEventListener('click', async () => {
    if (!window.confirm('Delete your saved profile details? This will not delete your login account.')) return;
    hideToast();
    remove.disabled = true;
    save.disabled = true;
    feedback.textContent = 'Deleting profile…';
    try {
      const { error } = await withTimeout(supabase.from('customer_profiles')
        .delete().eq('user_id', user.id));
      if (error) throw error;
      form.reset();
      remove.hidden = true;
      const nextLink=document.getElementById('profile-continue');if(nextLink)nextLink.hidden=true;
      feedback.textContent = '';
      showToast('Profile deleted successfully');
    } catch (error) {
      feedback.textContent = '';
      showToast(error.message === 'timeout' ? 'Delete request timed out. Try again.' : errorMessage(error), 'error');
    } finally {
      remove.disabled = false;
      save.disabled = false;
    }
  });
  await loadProfile();
}


const appPageNames = new Set(['dashboard','scan-results','removals','monitoring','managed','admin']);
function appText(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = value;
}
function formatDate(value) {
  if (!value) return 'Not yet';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Unknown' : parsed.toLocaleDateString(undefined, {year:'numeric',month:'short',day:'numeric'});
}
function displayItems(id, records, emptyText, makeRow) {
  const container = document.getElementById(id);
  if (!container) return;
  container.replaceChildren();
  if (!records.length) {
    container.className = 'app-empty';
    container.textContent = emptyText;
    return;
  }
  container.className = 'app-items';
  for (const record of records) container.append(makeRow(record));
}
function buildRow(title, detail, statusLabel, url) {
  const row = document.createElement('div');
  row.className = 'app-item';
  const column = document.createElement('div');
  const name = document.createElement('strong');
  name.textContent = title;
  const description = document.createElement('small');
  description.textContent = detail;
  column.append(name, description);
  const right = document.createElement('div');
  right.className = 'app-item-right';
  const tag = document.createElement('span');
  tag.className = 'app-pill';
  tag.textContent = statusLabel;
  right.append(tag);
  if (url) {
    try {
      const u = new URL(url);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        const link = document.createElement('a');
        link.href = u.href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'View Listing';
        right.append(link);
      }
    } catch { /* ignore invalid URLs */ }
  }
  row.append(column, right);
  return row;
}
function makeAction(label, style, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = style;
  button.textContent = label;
  button.addEventListener('click', action);
  return button;
}
function listingUrl(value) {
  try {
    const url = new URL(value);
    const allowed = ['truepeoplesearch.com','fastpeoplesearch.com','usphonebook.com',
      'familytreenow.com','thatsthem.com','searchpeoplefree.com',
      'advancedbackgroundchecks.com','cyberbackgroundchecks.com',
      'nuwber.com','whitepages.com','fastbackgroundcheck.com',
      'smartbackgroundchecks.com','peoplesearchnow.com','anywho.com',
      '411.com','locatefamily.com','idcrawl.com','cocofinder.com',
      'clustrmaps.com','officialusa.com','veripages.com','usa-people-search.com'];
    const host=url.hostname.toLowerCase();
    if (url.protocol==='https:' && !url.username && !url.password &&
        allowed.some(domain=>host===domain||host==='www.'+domain)) return url.href;
  } catch {}
  return null;
}
function whitepagesProfileUrl(value) { return profileLink(value); }
function initializeFindingReview(user, findings, removals, sites) {
  const activeTab = document.getElementById('filter-active');
  const dismissedTab = document.getElementById('filter-dismissed');
  const container = document.getElementById('findings-list');
  if (!container) return;
  const guide = document.getElementById('removal-guide');
  const guideEmpty = document.getElementById('guide-empty');
  function closeGuide(){guide.hidden=true; if(guideEmpty) guideEmpty.hidden=false; selectedFinding=null;}
  const guideSteps = document.getElementById('guide-steps');
  const guideShowAll = document.getElementById('guide-show-all');
  const guideFinish = document.getElementById('guide-finish');
  const guideSubmitted = document.getElementById('guide-submitted');
  const guideFeedback = document.getElementById('guide-feedback');
  let showAll = false;
  let savingStep = false;
  const fallbackSteps = [
    {title:'Click View Listing',hint:'Open your Whitepages result.',action:'listing'},
    {title:'Select View Report',hint:'Choose View Report for the correct person.'},
    {title:'Copy the URL',hint:'Copy the address from the new Whitepages window.'},
    {title:'Click Opt-Out',hint:'Open the Whitepages opt-out form.',action:'optout'},
    {title:'Paste the URL and follow the directions',hint:'Finish the request and any required verification.'}
  ];
  let currentFilter = 'active';
  let selectedFinding = null;
  const requestMap = new Map(removals.map(x=>[x.finding_id,x]));
  const siteByName = new Map(sites.map(site=>[site.name,site]));

  function notify(message) { appText('app-status', message); }
  function currentRequest() {
    return selectedFinding ? requestMap.get(selectedFinding.id) : null;
  }
  function stepCount() {
    const n = Number(currentRequest()?.guide_steps_completed ?? 0);
    return Number.isInteger(n) ? Math.max(0,Math.min(5,n)) : 0;
  }
  function renderGuide() {
    if (!selectedFinding) return;
    const done = stepCount();
    appText('guide-progress-label',done+' of 5 steps completed');
    appText('guide-progress-number',done+'/5');
    document.getElementById('guide-progress-track')?.setAttribute('aria-valuenow',String(done));
    const fill=document.getElementById('guide-progress-fill');
    if (fill) fill.style.width=(done*20)+'%';
    guideShowAll.textContent=showAll?'Show fewer steps':'Show all steps';
    guideShowAll.setAttribute('aria-expanded',String(showAll));
    guideFinish.hidden=done!==5;
    guideSteps.replaceChildren();
    const site=siteByName.get(selectedFinding.source_name);
    const steps=Array.isArray(site?.guide_steps)&&site.guide_steps.length===5?site.guide_steps:fallbackSteps;
    steps.forEach((step,index)=>{
      if (!showAll && index>done) return;
      const complete=index<done;
      const available=index<=done;
      const line=document.createElement('div');
      line.className='guided-step '+(complete?'step-done':available?'step-current':'step-locked');
      const circle=document.createElement('button');
      circle.type='button';
      circle.className='guide-step-circle';
      circle.textContent=complete?'✓':String(index+1);
      circle.setAttribute('aria-label',(complete?'Undo':'Complete')+' step '+(index+1)+': '+step.title);
      circle.setAttribute('aria-pressed',String(complete));
      circle.disabled=savingStep || !available || currentRequest()?.status!=='needs_action';
      circle.addEventListener('click',()=>saveProgress(complete?index:index+1));
      const content=document.createElement('div');
      content.className='guide-step-body';
      const title=document.createElement('strong');
      title.textContent=step.title;
      const description=document.createElement('p');
      description.textContent=step.hint;
      content.append(title,description);
      const url=step.action==='listing'?listingUrl(selectedFinding.listing_url):
        step.action==='optout' && site?.optout_url && site.optout_url!==site.search_url
          ?listingUrl(site.optout_url):null;
      if (url) {
        const link=document.createElement('a');
        link.className='guide-step-link';
        link.href=url;
        link.target='_blank';
        link.rel='noopener noreferrer';
        link.textContent=step.action==='listing'?'View Listing ↗':'Open '+(site?.name||'Website')+' Opt-Out ↗';
        content.append(link);
      }
      line.append(circle,content);
      guideSteps.append(line);
    });
  }
  async function saveProgress(next) {
    const request=currentRequest();
    if (!request || savingStep || request.status!=='needs_action') return;
    const previous=stepCount();
    if (next<0 || next>5 || (next!==previous+1 && next>=previous)) return;
    savingStep=true;
    guideFeedback.textContent='Saving progress…';
    renderGuide();
    const {data,error}=await withTimeout(supabase.from('privacy_removals')
      .update({guide_steps_completed:next}).eq('id',request.id).eq('user_id',user.id)
      .select('guide_steps_completed').single()).catch(err=>({error:err}));
    if (error || !data) guideFeedback.textContent='Unable to save progress. Try again.';
    else {request.guide_steps_completed=data.guide_steps_completed;guideFeedback.textContent='';}
    savingStep=false;
    renderGuide();
  }

  function paint() {
    // Earlier search results were admitted when the names appeared anywhere in a
    // snippet, including other people's relatives. Keep them reviewable, not as
    // current possible exposures, and never silently mark them as dismissed.
    const legacy = findings.filter(x=>x.match_status==='possible' &&
      (!x.match_evidence || x.match_evidence==='legacy_unverified'));
    const visible = findings.filter(x=>currentFilter==='dismissed'
      ? x.match_status==='dismissed'
      : x.match_status!=='dismissed' && !legacy.includes(x));
    appText('finding-count',String(visible.length));
    activeTab?.classList.toggle('selected',currentFilter==='active');
    dismissedTab?.classList.toggle('selected',currentFilter==='dismissed');
    activeTab?.setAttribute('aria-pressed',String(currentFilter==='active'));
    dismissedTab?.setAttribute('aria-pressed',String(currentFilter==='dismissed'));
    const rowRenderer=finding=>{
      const row = document.createElement('div');
      row.className = 'app-item listing-result'+(finding.match_status==='confirmed'?' listing-confirmed':'');
      if (selectedFinding?.id===finding.id) row.classList.add('listing-selected');
      const info = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = finding.source_name;
      info.append(title);
      const date = document.createElement('small');
      date.textContent = formatDate(finding.detected_at);
      const request = requestMap.get(finding.id);
      const isFinalStatus = finding.match_status === 'confirmed' &&
        (request?.status === 'submitted' || request?.status === 'verified_removed');
      if (!isFinalStatus) {
        const sourceCaption = document.createElement('span');
        sourceCaption.className = 'listing-source-caption';
        sourceCaption.textContent = finding.match_status === 'confirmed' ? 'Your listing' :
          finding.match_status === 'dismissed' ? 'Dismissed listing' :
          finding.match_evidence==='legacy_unverified' ? 'Older result, not verified' : 'Potential match';
        info.append(sourceCaption);
      }
      info.append(date);
      const controls = document.createElement('div');
      controls.className = 'app-item-right listing-actions';
      if (isFinalStatus) {
        const status = document.createElement('span');
        status.className = 'app-pill confirmed-pill';
        status.textContent = request.status === 'submitted' ? 'Submitted' : 'Verified Removed';
        controls.append(status);
      } else {
        const pill = document.createElement('span');
        pill.className = 'app-pill' + (finding.match_status === 'confirmed' ? ' confirmed-pill' : '');
        pill.textContent = finding.match_status === 'confirmed' ? 'Confirmed' :
          finding.match_status === 'dismissed' ? 'Not Me' :
          finding.match_evidence==='legacy_unverified' ? 'Needs Review' : 'Possible';
        controls.append(pill);
        const url = listingUrl(finding.listing_url);
        if (url) {
          const link = document.createElement('a');
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = 'View Listing';
          controls.append(link);
        }
        if (finding.match_status === 'dismissed') {
          controls.append(makeAction('Undo','listing-secondary',()=>classify(finding,'possible')));
        } else if (finding.match_status === 'possible') {
          controls.append(makeAction('This Is Me','listing-confirm',()=>classify(finding,'confirmed')));
          controls.append(makeAction('Not Me','listing-secondary',()=>classify(finding,'dismissed')));
        } else {
          controls.append(makeAction('Continue Removal','listing-continue',()=>continueRemoval(finding)));
          if (!request) controls.append(makeAction('Not Me','listing-secondary',()=>classify(finding,'dismissed')));
        }
      }
      row.append(info,controls);
      return row;
    };
    displayItems('findings-list',visible,
      currentFilter==='dismissed'?'No dismissed listings.':'No current possible matches. Check previous results separately.',
      rowRenderer);
    const legacySection=document.getElementById('older-scan-results');
    if(legacySection){
      legacySection.hidden=currentFilter!=='active'||legacy.length===0;
      appText('older-scan-count',String(legacy.length));
      if(!legacySection.hidden)displayItems('older-findings-list',legacy,
        'No earlier results to review.',rowRenderer);
    }
  }
  async function classify(finding,next) {
    notify('');
    const old = finding.match_status;
    if (old===next) return;
    const {data,error}=await withTimeout(supabase.from('privacy_findings')
      .update({match_status:next}).eq('id',finding.id).eq('user_id',user.id)
      .select('match_status').single()).catch(e=>({error:e}));
    if (error || !data) {notify('Unable to update listing. Try again.'); return;}
    finding.match_status=next;
    if (next!=='confirmed' && selectedFinding?.id===finding.id) closeGuide();
    notify(next==='dismissed' ? 'Listing dismissed. Open Dismissed to undo.' : next==='confirmed' ? 'Listing confirmed.' : 'Listing restored.');
    paint();
  }
  async function continueRemoval(finding) {
    notify('');
    const url = listingUrl(finding.listing_url);
    if (!url) {notify('The listing URL could not be verified.');return;}
    if (!requestMap.has(finding.id)) {
      const {data,error}=await withTimeout(supabase.from('privacy_removals')
        .insert({user_id:user.id,finding_id:finding.id,status:'needs_action'})
        .select('id,finding_id,status,updated_at,guide_steps_completed').single()).catch(e=>({error:e}));
      if (error) {
        if (error.code!=='23505') {notify('Unable to start removal. Try again.');return;}
        const existing=await withTimeout(supabase.from('privacy_removals').select('id,finding_id,status,updated_at,guide_steps_completed')
          .eq('user_id',user.id).eq('finding_id',finding.id).single()).catch(problem=>({error:problem}));
        if (existing.error || !existing.data) {notify('Unable to resume removal. Refresh to try again.');return;}
        requestMap.set(finding.id,existing.data);
      } else {requestMap.set(finding.id,data);}
    }
    selectedFinding=finding;
    showAll=false;
    guideFeedback.textContent='';
    guide.hidden=false;
    if (guideEmpty) guideEmpty.hidden=true;
    renderGuide();
    guide.scrollIntoView({behavior:'smooth',block:'nearest'});
    paint();
  }
  document.getElementById('close-removal-guide')?.addEventListener('click',closeGuide);
  guideShowAll?.addEventListener('click',()=>{showAll=!showAll;renderGuide();});
  guideSubmitted?.addEventListener('click',async()=>{
    if (!selectedFinding) return;
    const request=requestMap.get(selectedFinding.id);
    if (!request) {guideFeedback.textContent='Could not find removal request. Refresh the page.';return;}
    if (stepCount()!==5 || request.status!=='needs_action') return;
    guideSubmitted.disabled=true;
    guideFeedback.textContent='Saving request status…';
    const {data,error}=await withTimeout(supabase.from('privacy_removals')
      .update({status:'submitted'})
      .eq('id',request.id).eq('user_id',user.id)
      .select('status').single()).catch(e=>({error:e}));
    guideSubmitted.disabled=false;
    if (error || !data) {guideFeedback.textContent='Unable to save request status. Try again.';return;}
    request.status='submitted';
    guideFeedback.textContent='Request marked submitted.';
    closeGuide();
    notify('Removal request marked submitted. Track it under Removals.');
    paint();
  });
  activeTab?.addEventListener('click',()=>{currentFilter='active';paint();});
  dismissedTab?.addEventListener('click',()=>{currentFilter='dismissed';closeGuide();paint();});
  paint();
}

function initializeSourceCoverage(sites, sourceChecks, latestScan) {
  const container=document.getElementById('source-check-list');
  if(!container)return;
  container.replaceChildren();
  const checks=new Map(sourceChecks.filter(x=>x.scan_id===latestScan?.id).map(x=>[x.site_slug,x]));
  for(const site of sites){
    const row=document.createElement('div');
    row.className='source-check-row';
    const name=document.createElement('span');
    name.textContent=site.name;
    const status=document.createElement('span');
    const check=checks.get(site.slug);
    status.textContent=!check?'Not checked':check.status==='indexed_checked'?'Index searched':
      check.status==='manual_required'?'Manual check needed':'Unable to check';
    status.className='source-check-state'+(check?.status==='unable_to_check'?' state-unavailable':'');
    row.append(name,status);
    container.append(row);
  }
}

function initializeSiteDirectory(sites) {
  const links=document.getElementById('supported-source-links');
  const form=document.getElementById('manual-listing-form');
  if (!links || !form) return;
  const selector=document.getElementById('manual-source');
  const urlField=document.getElementById('manual-url');
  const status=document.getElementById('manual-status');
  const save=document.getElementById('manual-save');
  links.replaceChildren();
  selector.replaceChildren();
  for(const site of sites) {
    const option=document.createElement('option');
    option.value=site.slug;
    option.textContent=site.name;
    selector.append(option);
    const url=listingUrl(site.search_url);
    if (url) {
      const anchor=document.createElement('a');
      anchor.href=url;
      anchor.target='_blank';
      anchor.rel='noopener noreferrer';
      anchor.textContent=site.name+' ↗';
      links.append(anchor);
    }
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    status.textContent='';
    save.disabled=true;
    save.textContent='Saving…';
    try {
      const {data,error}=await supabase.functions.invoke('add-manual-listing',{
        method:'POST',body:{site_slug:selector.value,listing_url:urlField.value.trim()}
      });
      if(error) {
        let message='Unable to save listing.';
        try {const response=await error.context?.json();if(response?.error)message=response.error;} catch {}
        throw new Error(message);
      }
      if(!data?.finding_id) throw new Error('Unable to save listing.');
      status.textContent=data.already_saved?'This listing is already saved.':'Listing saved. Refreshing…';
      if(!data.already_saved) window.location.reload();
    }catch(error){status.textContent=error.message||'Unable to save listing.';}
    finally{save.disabled=false;save.textContent='Save Listing';}
  });
}

function initializeRemovalVerification(user,removals,findings,checks) {
  const container=document.getElementById('removals-list');
  if(!container)return;
  const feedback=document.getElementById('verification-feedback');
  const findingMap=new Map(findings.map(f=>[f.id,f]));
  const latest=new Map();
  for(const check of checks) if(!latest.has(check.removal_id))latest.set(check.removal_id,check);
  displayItems('removals-list',removals,'No removal requests recorded yet.',removal=>{
    const finding=findingMap.get(removal.finding_id);
    const row=document.createElement('div');
    row.className='removal-tracking-item';
    const heading=document.createElement('div');
    heading.className='removal-tracking-heading';
    const title=document.createElement('strong');
    title.textContent=finding?.source_name||'Removal request';
    const badge=document.createElement('span');
    badge.className='app-pill';
    badge.textContent=removal.status==='needs_action'?'Action Required':
      removal.status==='verified_removed'?'Verified Removed':
      removal.status==='submitted'?'Submitted':'Pending';
    heading.append(title,badge);
    const date=document.createElement('small');
    date.textContent='Updated '+formatDate(removal.updated_at);
    row.append(heading,date);
    const recent=latest.get(removal.id);
    if(recent){
      const detail=document.createElement('p');
      const labels={still_visible:'Still visible',unable_to_verify:'Unable to verify',
        user_reported_absent:'Customer reported absent',provider_confirmed_removed:'Provider-confirmed removal',
        index_reference_found:'Indexed listing found',index_reference_missing:'Not found in search index'};
      detail.textContent='Last check: '+(labels[recent.outcome]||recent.outcome)+' · '+formatDate(recent.checked_at);
      row.append(detail);
    }
    if(removal.status==='submitted' || removal.status==='pending'){
      const tool=document.createElement('div');
      tool.className='verification-actions';
      const valid=listingUrl(finding?.listing_url);
      if(valid){
        const link=document.createElement('a');
        link.href=valid;link.target='_blank';link.rel='noopener noreferrer';link.textContent='View Listing ↗';
        tool.append(link);
      }
      const select=document.createElement('select');
      select.setAttribute('aria-label','Result of checking '+(finding?.source_name||'listing'));
      for(const [value,label] of [
        ['still_visible','Still visible'],
        ['user_reported_absent','I cannot find the listing'],
        ['unable_to_verify','Unable to verify']]){
        const opt=document.createElement('option');opt.value=value;opt.textContent=label;select.append(opt);
      }
      const button=document.createElement('button');
      button.type='button';button.textContent='Record Check';
      button.addEventListener('click',async()=>{
        button.disabled=true;
        feedback.textContent='Saving check…';
        const outcome=select.value;
        const {error}=await withTimeout(supabase.from('verification_checks')
          .insert({user_id:user.id,removal_id:removal.id,method:'customer_report',outcome}))
          .catch(problem=>({error:problem}));
        button.disabled=false;
        if(error){feedback.textContent='Unable to save check. Try again.';return;}
        feedback.textContent='Check saved. This does not confirm removal.';
        window.location.reload();
      });
      tool.append(select,button);
      const recheck=document.createElement('button');
      recheck.type='button';recheck.textContent='Check Search Index';
      recheck.addEventListener('click',async()=>{
        recheck.disabled=true;
        feedback.textContent='Checking indexed listing…';
        try {
          const {data,error}=await supabase.functions.invoke('verify-listing',{method:'POST',body:{removal_id:removal.id}});
          if(error){
            let message='Could not check listing.';
            try{const response=await error.context?.json();if(response?.error)message=response.error;}catch{}
            throw new Error(message);
          }
          if(!data?.outcome)throw new Error('Could not check listing.');
          feedback.textContent='Index check recorded. This does not verify removal.';
          window.location.reload();
        }catch(error){feedback.textContent=error.message||'Could not check listing.';}
        finally{recheck.disabled=false;}
      });
      tool.append(recheck);
      row.append(tool);
    }
    return row;
  });
}

async function initializeCustomerDashboard(user) {
 const state=document.getElementById('app-status');
 if(state)state.textContent='Loading dashboard…';
 const [profileRes,casesRes,updatesRes,tasksRes]=await Promise.all([
  withTimeout(supabase.from('customer_profiles').select('first_name,last_name,consent_to_search,updated_at').eq('user_id',user.id).maybeSingle()).catch(error=>({error})),
  withTimeout(supabase.from('removal_cases').select('id,case_number,service_type,price_cents,created_at,paid_at,status,payment_status').eq('user_id',user.id).order('created_at',{ascending:false}).limit(100)).catch(error=>({error})),
  withTimeout(supabase.from('customer_case_updates').select('case_id,site_slug,status,message,created_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(25)).catch(error=>({error})),
  withTimeout(supabase.from('case_site_tasks').select('case_id,status').eq('user_id',user.id)).catch(error=>({error}))
 ]);
 if(profileRes.error||casesRes.error||updatesRes.error||tasksRes.error){
   if(state)state.textContent='Dashboard information could not be loaded. Refresh to try again.';
   return;
 }
 if(state)state.textContent='';
 const profile=profileRes.data;
 const cases=casesRes.data||[];
 const paid=cases.filter(c=>c.payment_status==='paid');
 const tasks=tasksRes.data||[];
 const complete=Boolean(profile?.first_name&&profile?.last_name&&profile?.consent_to_search);
 appText('profile-greeting',profile?.first_name?'Welcome, '+profile.first_name:'');
 appText('dashboard-profile-status',complete?'Saved':'Not completed');
 appText('dashboard-cases-count',String(paid.length));
 appText('dashboard-action-count',String(tasks.filter(t=>paid.some(c=>c.id===t.case_id)&&t.status==='customer_action').length));
 appText('dashboard-profile-detail',complete?'Information saved.':'Complete your information to select a removal package.');
 const profileLink=document.getElementById('dashboard-profile-link');
 if(profileLink)profileLink.textContent=complete?'Edit Information':'Complete My Information';
 displayItems('dashboard-cases-list',cases,
  complete?'No paid cases yet. Choose a plan to continue.':'No cases yet. Complete My Information to continue.',c=>{
    const label=c.case_number?'Case '+c.case_number:'Order awaiting payment';
    const description=(c.service_type==='basic_10'?'Basic Cleanup':c.service_type==='managed_22'?'Legacy Managed Service':'Selected Plan')+
      ' · 
  const statusElement = document.getElementById('app-status');
  if (statusElement) statusElement.textContent = 'Loading your account…';
  const queries = await Promise.allSettled([
    withTimeout(supabase.from('customer_profiles').select('first_name,last_name,city,state,consent_to_search').eq('user_id',user.id).maybeSingle()),
    withTimeout(supabase.from('privacy_scans').select('id,status,started_at,completed_at,match_version').eq('user_id',user.id).order('started_at',{ascending:false}).limit(100)),
    withTimeout(supabase.from('privacy_findings').select('id,source_name,listing_url,match_status,match_evidence,detected_at').eq('user_id',user.id).order('detected_at',{ascending:false}).limit(200)),
    withTimeout(supabase.from('privacy_removals').select('id,finding_id,status,updated_at,guide_steps_completed').eq('user_id',user.id).order('updated_at',{ascending:false}).limit(200)),
    withTimeout(supabase.from('supported_sites').select('slug,name,domain,search_url,optout_url,search_mode,guide_steps,integration_status').order('name')),
    withTimeout(supabase.from('scan_source_results').select('scan_id,site_slug,status,findings_count,checked_at').eq('user_id',user.id).order('checked_at',{ascending:false}).limit(200)),
    withTimeout(supabase.from('verification_checks').select('id,removal_id,outcome,method,checked_at').eq('user_id',user.id).order('checked_at',{ascending:false}).limit(200)),
    withTimeout(supabase.from('monitoring_schedules').select('enabled,subscription_active,next_check_at').eq('user_id',user.id).maybeSingle()),
    withTimeout(supabase.from('monitoring_notifications').select('id,event,message,created_at,read_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(100))
  ]);
  const failed = queries.some(item=>item.status==='rejected'||item.value.error);
  if (failed) {
    if (statusElement) statusElement.textContent = 'Some account information could not be loaded. Refresh to try again.';
    return;
  }
  if (statusElement) statusElement.textContent = '';
  const [profile,scans,findings,removals,sites,sourceChecks,verificationChecks,monitoringSchedule,monitoringNotifications] = queries.map(x=>x.value.data);
  const latest = scans[0];
  const pending = removals.filter(x=>x.status!=='verified_removed').length;
  const removed = removals.filter(x=>x.status==='verified_removed').length;
  const activeFindings = findings.filter(x=>x.match_status==='confirmed' ||
    (x.match_status==='possible' && x.match_evidence!=='legacy_unverified'));
  // Earlier unreviewed results are excluded from the exposure count.
  appText('count-exposures',String(activeFindings.length));
  appText('count-pending',String(pending));
  appText('count-removed',String(removed));
  appText('profile-greeting',profile?.first_name ? 'Welcome, '+profile.first_name : '');
  appText('profile-state',!profile ? 'Complete your profile to prepare for scans.' :
    profile.consent_to_search ? 'Profile saved and search authorization enabled.' : 'Profile saved. Search authorization is not enabled.');
  const scanButton = document.getElementById('start-scan');
  if (scanButton) {
    scanButton.disabled = true;
    appText('scan-action-note','Checking search availability…');
    const {data:availability,error:availabilityError} = await supabase.functions.invoke('privacy-scan',{method:'GET'});
    if (availabilityError || !availability?.ready) {
      appText('scan-action-note','Search service is not connected.');
    } else if (!profile) {
      appText('scan-action-note','Save your profile before searching.');
    } else if (!profile.consent_to_search) {
      appText('scan-action-note','Authorize searches in My Profile first.');
    } else {
      const lastRun = latest?.started_at ? new Date(latest.started_at).getTime() : 0;
      if (latest?.match_version===2 && lastRun && Date.now()-lastRun < 86400000) {
        appText('scan-action-note','You can run another search 24 hours after your previous attempt.');
      } else {
        scanButton.disabled = false;
        appText('scan-action-note','');
        scanButton.addEventListener('click',async()=>{
          scanButton.disabled = true;
          scanButton.textContent = 'Scanning…';
          appText('scan-action-note','Searching supported sites through the search index…');
          try {
            const {data,error}=await supabase.functions.invoke('privacy-scan',{method:'POST'});
            if (error) {
              let message = 'Search could not be completed. Try again later.';
              try { const payload = await error.context?.json(); if (payload?.error) message=payload.error; } catch {}
              throw new Error(message);
            }
            if (data?.status !== 'completed') throw new Error('Search did not finish successfully.');
            appText('scan-action-note','Scan completed. Refreshing results…');
            window.location.assign('./scan-results.html');
          } catch(error) {
            scanButton.textContent = 'Start Privacy Scan';
            appText('scan-action-note',error.message || 'Unable to run scan.');
            scanButton.disabled = false;
          }
        });
      }
    }
  }
  appText('scan-state',latest ? latest.status : 'Not started');
  appText('scan-summary',latest ? 'Latest scan: '+formatDate(latest.started_at)+' · '+latest.status : '');
  appText('finding-count',String(findings.length));
  appText('removal-count',String(removals.length));
  appText('monitor-last',latest ? formatDate(latest.started_at)+' · '+latest.status : 'No scan completed yet.');
  const checksForLastScan = latest ? sourceChecks.filter(x=>x.scan_id===latest.id) : [];
  const checked = checksForLastScan.filter(x=>x.status==='indexed_checked').length;
  const missed = checksForLastScan.filter(x=>x.status==='unable_to_check').length;
  appText('scan-coverage', checksForLastScan.length
    ? checked+' of '+sites.length+' sources searched via index'+(missed ? ' · '+missed+' unavailable' : '')
    : '');
  appText('monitor-pill', monitoringSchedule?.enabled ? 'Enabled' : 'Not enabled');
  appText('monitor-schedule-state', monitoringSchedule?.enabled && monitoringSchedule?.next_check_at
    ? 'Next scan: '+formatDate(monitoringSchedule.next_check_at) : '');
  appText('monitor-alert-count',String(monitoringNotifications.length));
  displayItems('monitor-alerts',monitoringNotifications,'No alerts.',item=>
    buildRow(item.message,formatDate(item.created_at),item.event==='possible_exposure'?'Potential Match':'Notice'));

  displayItems('recent-activity',scans.slice(0,5),'No scan activity yet.',x=>buildRow('Privacy scan',formatDate(x.started_at),x.status));
  displayItems('monitor-history',scans,'No scans yet.',x=>buildRow('Privacy scan',formatDate(x.started_at),x.status));
  initializeFindingReview(user,findings,removals,sites);
  initializeSiteDirectory(sites);
  initializeSourceCoverage(sites,sourceChecks,latest);
  initializeRemovalVerification(user,removals,findings,verificationChecks);

}

const managedConsentStatement = 'I authorize Privacyducks to act as my agent for the purpose of locating records about me and preparing and submitting privacy or opt-out requests to supported data brokers. I understand that some sites require my own verification and that removal is not guaranteed. I can request revocation of this authorization.';

async function initializeManagedCases(user) {
  const [profiles,casesResponse,authorizationsResponse,sitesResponse]=await Promise.all([
    withTimeout(supabase.from('customer_profiles').select('first_name,last_name,consent_to_search').eq('user_id',user.id).maybeSingle()),
    withTimeout(supabase.from('removal_cases').select('id,case_number,service_type,status,payment_status,price_cents,authorization_id,created_at,paid_at').eq('user_id',user.id).order('created_at',{ascending:false})),
    withTimeout(supabase.from('customer_authorizations').select('id,signed_name,signed_at,revoked_at').eq('user_id',user.id).order('signed_at',{ascending:false})),
    withTimeout(supabase.from('supported_sites').select('name,slug,search_url').order('name'))
  ]);
  const feedback=document.getElementById('managed-case-feedback');
  if(profiles.error||casesResponse.error||authorizationsResponse.error||sitesResponse.error) {
    if(feedback) feedback.textContent='Unable to load case information. Refresh to try again.';
    return;
  }
  const profile=profiles.data;
  const cases=casesResponse.data||[];
  const authorizations=authorizationsResponse.data||[];
  const sites=sitesResponse.data||[];
  const tasksResponse=await withTimeout(supabase.from('case_site_tasks').select('case_id,site_slug,status').eq('user_id',user.id));
  if(tasksResponse.error){if(feedback)feedback.textContent='Unable to load case progress.';return;}
  const allTasks=tasksResponse.data||[];
  const correspondenceResponse=await withTimeout(supabase.from('case_removal_correspondence')
    .select('case_id,site_slug,channel,delivery_status,submitted_at').eq('user_id',user.id));
  const correspondence=correspondenceResponse.error?[]:correspondenceResponse.data||[];
  const followupResponse=await withTimeout(supabase.from('case_followup_reminders')
    .select('case_id,site_slug,due_at,status').eq('user_id',user.id));
  const followups=followupResponse.error?[]:followupResponse.data||[];
  const customResponse=await withTimeout(supabase.from('custom_removal_requests')
    .select('id,case_id,listing_url,site_name,customer_note,status,created_at,submitted_at')
    .eq('user_id',user.id).order('created_at',{ascending:false}));
  const customRequests=customResponse.error?[]:customResponse.data||[];
  const customFollowupsResponse=await withTimeout(supabase.from('custom_removal_followups')
    .select('request_id,due_at,status').eq('user_id',user.id));
  const customFollowups=customFollowupsResponse.error?[]:customFollowupsResponse.data||[];



  let checkoutReady=false;
  try{
    const {data,error}=await withTimeout(supabase.functions.invoke('case-checkout',{method:'GET'}));
    checkoutReady=!error && Boolean(data?.ready);
  }catch{}
  const checkoutMessage=new URL(window.location.href).searchParams.get('checkout');
  if(feedback && checkoutMessage==='success'){
    feedback.textContent=cases.some(c=>c.payment_status==='paid')
      ? 'Payment confirmed. Your case is awaiting processing.'
      : 'Checkout returned. Payment is pending verification by the payment provider.';
  } else if(feedback && checkoutMessage==='cancelled'){
    feedback.textContent='Checkout cancelled. No new payment was confirmed.';
  }
  const list=document.getElementById('managed-cases-list');
  if(list){
    list.replaceChildren();
    for(const item of cases){
      const tasks=allTasks.filter(t=>t.case_id===item.id);
      const authRow=authorizations.find(a=>a.id===item.authorization_id);
      const card=document.createElement('details');card.className='managed-case-card';
      const head=document.createElement('summary');
      head.textContent=(item.case_number?'Case '+item.case_number:'Order awaiting payment')+' · '+formatDate(item.created_at)+' · '+
        (item.payment_status==='paid'?'Paid':item.payment_status==='pending'?'Payment pending':'Not paid');
      const note=document.createElement('p');
      const customForCase=customRequests.filter(x=>x.case_id===item.id);
      const removed=tasks.filter(t=>t.status==='verified_removed').length+
        customForCase.filter(x=>x.status==='verified_removed').length;
      const submitted=tasks.filter(t=>t.status==='sent').length+
        customForCase.filter(x=>x.status==='submitted').length;
      const needsYou=tasks.filter(t=>t.status==='customer_action').length+
        customForCase.filter(x=>x.status==='needs_customer').length;
      note.textContent='Package: '+(item.service_type==='basic_10'?'Basic Cleanup':'Managed Service')+' · 
        submitted+' submitted · '+removed+' verified removed'+(needsYou?' · '+needsYou+' need your action':'');
      card.append(head,note);
      if(checkoutReady && item.service_type==='basic_10' && item.payment_status!=='paid' && authRow && !authRow.revoked_at){
        const pay=makeAction('Pay $24.99 Securely','listing-confirm',async()=>{
          pay.disabled=true;pay.textContent='Opening secure checkout…';
          if(feedback)feedback.textContent='';
          try{
            const {data,error}=await supabase.functions.invoke('case-checkout',{
              method:'POST',body:{case_id:item.id}
            });
            if(error || !data?.checkout_url){
              let reason='Secure checkout is not currently available.';
              try{const payload=await error?.context?.json();if(payload?.error)reason=payload.error;}catch{}
              throw new Error(reason);
            }
            const url=new URL(data.checkout_url);
            if(url.protocol!=='https:'||url.hostname!=='checkout.stripe.com')
              throw new Error('Unexpected checkout destination.');
            window.location.assign(url.href);
          }catch(error){
            if(feedback)feedback.textContent=error.message||'Unable to open checkout.';
            pay.disabled=false;pay.textContent='Pay $24.99 Securely';
          }
        });
        card.append(pay);
      } else if(item.payment_status!=='paid' && !checkoutReady) {
        const coming=document.createElement('small');
        coming.textContent='Secure checkout is not configured yet.';
        card.append(coming);
      }
      if(authRow && !authRow.revoked_at){
        const revoke=makeAction('Revoke authorization','listing-secondary',async()=>{
          if(!window.confirm('Revoke this authorization? Future managed requests under this authorization must stop.'))return;
          revoke.disabled=true;
          const {error}=await withTimeout(supabase.from('customer_authorizations')
            .update({revoked_at:new Date().toISOString()}).eq('id',authRow.id).eq('user_id',user.id));
          if(error){if(feedback)feedback.textContent='Could not revoke authorization.';revoke.disabled=false;}
          else window.location.reload();
        });
        card.append(revoke);
      } else if(authRow?.revoked_at) {
        const rev=document.createElement('small');rev.textContent='Authorization revoked';card.append(rev);
      }
      const ul=document.createElement('div');ul.className='managed-case-sites';
      for(const siteTask of tasks){
        const line=document.createElement('div');line.className='managed-case-site';
        const name=document.createElement('span');name.textContent=sites.find(x=>x.slug===siteTask.site_slug)?.name||siteTask.site_slug;
        const badge=document.createElement('span');badge.className='app-pill';
        const sent=correspondence.find(c=>c.case_id===item.id&&c.site_slug===siteTask.site_slug);
        badge.textContent=sent?.delivery_status==='submitted'?'Submitted':siteTask.status.replaceAll('_',' ');
        const reminder=followups.find(x=>x.case_id===item.id && x.site_slug===siteTask.site_slug);
        if(reminder?.status==='scheduled'&&sent?.delivery_status==='submitted'){
          badge.title='Scheduled follow-up review: '+formatDate(reminder.due_at);
        }
        line.append(name,badge);ul.append(line);
      }
      card.append(ul);list.append(card);
    }
    if(!cases.length)list.textContent='No managed cases yet.';
  }
  appText('custom-link-count',String(customRequests.length)+'/10');
  const customList=document.getElementById('custom-removal-list');
  if(customList){
    customList.replaceChildren();
    for(const request of customRequests){
      const line=document.createElement('div');line.className='managed-case-site';
      const info=document.createElement('span');
      const name=document.createElement('strong');name.textContent=request.site_name;
      const link=document.createElement('span');link.textContent=' · '+new URL(request.listing_url).hostname;
      info.append(name,link);
      const state=document.createElement('span');state.className='app-pill';
      state.textContent=request.status.replaceAll('_',' ');
      const reminder=customFollowups.find(f=>f.request_id===request.id);
      if(reminder?.status==='scheduled')state.title='Follow-up review scheduled for '+formatDate(reminder.due_at);
      line.append(info,state);customList.append(line);
    }
    if(!customRequests.length)customList.textContent='No custom links submitted.';
  }
  const customForm=document.getElementById('custom-removal-form');
  const customCase=document.getElementById('custom-case-select');
  const customFeedback=document.getElementById('custom-removal-feedback');
  if(customForm&&customCase){
    const eligibleCases=cases.filter(c=>c.payment_status==='paid'&&['paid','active'].includes(c.status)
      &&!authorizations.find(a=>a.id===c.authorization_id)?.revoked_at);
    // Do not show custom removal submission to new visitors with no paid case.
    // Existing customers retain visibility of their previously submitted links.
    const customPanel=document.getElementById('managed-custom-removals');
    if(customPanel)customPanel.hidden=!eligibleCases.length&&!customRequests.length;
    customCase.replaceChildren();
    for(const c of eligibleCases){
      const opt=document.createElement('option');opt.value=c.id;
      opt.textContent='Case '+c.id.slice(0,8).toUpperCase();customCase.append(opt);
    }
    customForm.hidden=!eligibleCases.length;
    if(!eligibleCases.length && customFeedback)customFeedback.textContent='Custom links are available with an active paid removal case.';
    customForm.addEventListener('submit',async event=>{
      event.preventDefault();
      const button=document.getElementById('custom-submit');button.disabled=true;
      if(customFeedback)customFeedback.textContent='Adding your link…';
      const link=document.getElementById('custom-listing-url').value.trim();
      let u;
      try{
        u=new URL(link);
        if(u.protocol!=='https:'||!u.hostname.includes('.')||u.username||u.password||u.hash)
          throw Error('invalid');
      }catch{
        if(customFeedback)customFeedback.textContent='Enter a public HTTPS listing URL without credentials or fragments.';
        button.disabled=false;return;
      }
      try{
        const {error}=await withTimeout(supabase.rpc('submit_custom_removal_link',{
          p_case_id:customCase.value,
          p_listing_url:u.href,
          p_site_name:document.getElementById('custom-site-name').value.trim(),
          p_customer_note:document.getElementById('custom-link-note').value.trim()||null
        }));
        if(error)throw error;
        if(customFeedback)customFeedback.textContent='Link received for review. No removal request has been sent yet.';
        window.location.reload();
      }catch(error){
        if(customFeedback)customFeedback.textContent=error.message||'Could not submit this listing.';
        button.disabled=false;
      }
    });
  }
  appText('managed-case-count',String(cases.length));
  const form=document.getElementById('managed-case-form');
  if(!form)return;
  const planButton=document.getElementById('managed-select-basic');
  const intake=document.getElementById('managed-intake');
  planButton?.addEventListener('click',()=>{
    if(!profile?.first_name||!profile?.last_name||!profile.consent_to_search){
      if(feedback)feedback.textContent='Complete My Information before selecting a plan.';
      return;
    }
    if(intake)intake.hidden=false;
    document.getElementById('managed-signed-name')?.focus();
  });
  const nameField=document.getElementById('managed-signed-name');
  if(profile?.first_name && profile?.last_name){
    nameField.placeholder='Type '+profile.first_name+' '+profile.last_name;
  }
  const currentOpen=cases.find(c=>c.status==='draft'||c.status==='awaiting_payment');
  if(currentOpen){
    form.hidden=true;
    if(planButton)planButton.disabled=true;
    if(intake)intake.hidden=true;
    if(feedback && checkoutMessage!=='success' && checkoutMessage!=='cancelled'){
      feedback.textContent=currentOpen.status==='awaiting_payment'
        ?'Payment pending. Open your order to view checkout status.'
        :checkoutReady?'Order ready. Open your order to pay securely.'
        :'Order saved. Checkout is not available yet.';
    }
    return;
  }
  if(!profile?.first_name||!profile?.last_name||!profile.consent_to_search){
    const button=document.getElementById('managed-create-case');button.disabled=true;
    if(planButton)planButton.disabled=true;
    if(feedback)feedback.textContent='Complete your profile and enable search authorization before starting a case.';
    return;
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const signed=nameField.value.trim().replace(/\s+/g,' ');
    const expected=(profile.first_name+' '+profile.last_name).trim().replace(/\s+/g,' ');
    if(signed.toLocaleLowerCase()!==expected.toLocaleLowerCase()){
      feedback.textContent='Enter your legal name exactly as shown on your profile.';return;
    }
    if(!document.getElementById('managed-consent').checked)return;
    const button=document.getElementById('managed-create-case');
    button.disabled=true;feedback.textContent='Saving authorization…';
    try{
      const {data:authorization,error:authError}=await withTimeout(supabase.from('customer_authorizations')
        .insert({user_id:user.id,signed_name:signed,consent_text:managedConsentStatement})
        .select('id').single());
      if(authError||!authorization)throw new Error('Unable to save your authorization.');
      const {data:caseRow,error:caseError}=await withTimeout(supabase.from('removal_cases')
        .insert({user_id:user.id,authorization_id:authorization.id,service_type:'basic_10',price_cents:2499})
        .select('id,status').single());
      if(caseError||!caseRow)throw new Error('Authorization saved, but the case could not be created. Please retry.');
      feedback.textContent='Order saved. No case number is issued until payment is confirmed.';
      window.location.reload();
    }catch(err){feedback.textContent=err.message||'Unable to save case.';button.disabled=false;}
  });
}

async function initializeAdminOperations(user) {
  const access=document.getElementById('admin-access-state');
  const {data:role,error:roleError}=await withTimeout(supabase.from('case_administrators').select('user_id').eq('user_id',user.id).maybeSingle());
  const nav=document.getElementById('admin-nav');
  if(role&&!roleError&&nav)nav.hidden=false;
  if(roleError||!role){if(access)access.textContent='Administrator access required.';return;}
  const load=async()=>{
    const {data,error}=await supabase.functions.invoke('case-admin',{method:'POST',body:{action:'list'}});
    if(error||!data){if(access)access.textContent='Could not load administrator queue.';return;}
    if(access)access.hidden=true;
    const root=document.getElementById('admin-dashboard');
    if(root)root.hidden=false;
    const cases=(data.cases||[]).filter(item=>item.status!=='draft'||item.payment_status==='paid');
    const visibleCaseIds=new Set(cases.map(item=>item.id));
    const tasks=(data.tasks||[]).filter(task=>visibleCaseIds.has(task.case_id));
    const people=new Map((data.customers||[]).map(x=>[x.user_id,x])),sourceMap=new Map((data.sites||[]).map(x=>[x.slug,x])),authorizationMap=new Map((data.authorizations||[]).map(x=>[x.id,x])),letterMap=new Map((data.correspondence||[]).map(x=>[x.task_id,x])),channelMap=new Map((data.channels||[]).map(x=>[x.site_slug,x])),followupMap=new Map((data.followups||[]).map(x=>[x.case_id+'|'+x.site_slug,x]));
    // Admin-only procedure library: provider evidence does not imply automated fulfillment.
    const procedurePanel=document.getElementById('admin-procedure-detail');
    const procedureSelect=document.getElementById('admin-procedure-site');
    function procedureCard(slug,channel) {
      const guide=getProviderProcedure(slug);
      const wrapper=document.createElement('div');
      wrapper.className='provider-research-entry';
      const status=document.createElement('p');
      const documented=canRecordManualSubmission(channel);
      status.textContent=documented
        ? 'Provider route documented. Manual processing and customer verification may still be required.'
        : 'No approved submission channel yet. Research this provider before processing a customer request.';
      wrapper.append(status);
      if(guide?.customerStep){
        const warning=document.createElement('p');
        warning.textContent='Customer action: '+guide.customerStep;
        wrapper.append(warning);
      }
      const route=guide?.source || (documented?channel?.submission_url:null);
      if(route) {
        try {
          const u=new URL(route);
          if(u.protocol==='https:'){
            const link=document.createElement('a');
            link.href=u.href;link.target='_blank';link.rel='noopener noreferrer';
            link.textContent='Open provider removal instructions';
            wrapper.append(link);
          }
        } catch {}
      }
      if(guide?.evidence){
        const proof=document.createElement('a');proof.href=guide.evidence;
        proof.target='_blank';proof.rel='noopener noreferrer';proof.textContent='Provider privacy policy';
        wrapper.append(proof);
      }
      const steps=document.createElement('ol');
      const checklist=guide?.steps||[
        'Confirm the customer and exact public listing are correctly matched.',
        'Verify the provider\'s current official form and whether authorized agents may use it.',
        'Identify any customer-only CAPTCHA, email confirmation, identity or consent requirements.',
        'Only after a real permitted submission, save an actual receipt and follow up on the public record.'
      ];
      for(const step of checklist){
        const li=document.createElement('li');li.textContent=step;steps.append(li);
      }
      wrapper.append(steps);
      if(channel?.review_notes){
        const detail=document.createElement('small');
        detail.textContent='Registry notes: '+channel.review_notes;
        wrapper.append(detail);
      }
      return wrapper;
    }
    if(procedurePanel&&procedureSelect){
      procedureSelect.replaceChildren();
      for(const channel of (data.channels||[])){
        const option=document.createElement('option');option.value=channel.site_slug;
        option.textContent=sourceMap.get(channel.site_slug)?.name||
          channel.site_slug.replaceAll('-',' ').replace(/\b\w/g,c=>c.toUpperCase());
        procedureSelect.append(option);
      }
      const update=()=>{
        procedurePanel.replaceChildren();
        if(procedureSelect.value) procedurePanel.append(procedureCard(
          procedureSelect.value,channelMap.get(procedureSelect.value)));
      };
      procedureSelect.addEventListener('change',update);
      update();
    }
    appText('admin-actives',String(cases.filter(x=>x.status==='active').length));
    appText('admin-queue-count',String(tasks.filter(x=>['research_needed','manual_action','customer_action'].includes(x.status)).length));
    appText('admin-task-total',String(tasks.length));
    const customRequests=(data.custom_requests||[]).filter(item=>visibleCaseIds.has(item.case_id));
    const customReminderMap=new Map((data.custom_followups||[]).map(x=>[x.request_id,x]));
    appText('admin-custom-total',String(customRequests.length));
    const customRoot=document.getElementById('admin-custom-list');
    if(customRoot){
      customRoot.replaceChildren();
      for(const item of customRequests){
        const caseRow=cases.find(c=>c.id===item.case_id);
        const revoked=Boolean(caseRow && authorizationMap.get(caseRow.authorization_id)?.revoked_at);
        const entry=document.createElement('div');entry.className='admin-task-entry';
        const heading=document.createElement('strong');heading.textContent=item.site_name+' · Case '+item.case_id.slice(0,8).toUpperCase();
        const detail=document.createElement('small');detail.textContent=item.status.replaceAll('_',' ');
        const reminder=customReminderMap.get(item.id);
        if(reminder?.status==='scheduled')detail.textContent+=' · Follow-up review: '+formatDate(reminder.due_at);
        const url=document.createElement('a');
        url.textContent='Open customer-submitted listing';url.target='_blank';url.rel='noopener noreferrer';
        try{const u=new URL(item.listing_url);if(u.protocol==='https:')url.href=u.href;}catch{}
        const select=document.createElement('select');
        for(const v of ['review_needed','in_review','needs_customer','not_found','unable_to_process','submitted','verified_removed']){
          const opt=document.createElement('option');opt.value=v;opt.textContent=v.replaceAll('_',' ');
          opt.selected=v===item.status;select.append(opt);
        }
        const save=makeAction('Save Status','listing-confirm',async()=>{
          let receipt=null;
          if(select.value==='submitted'){
            receipt=window.prompt('Enter the actual submission confirmation or receipt reference (at least 8 characters).');
            if(receipt===null)return;
          }
          let verification=null;
          if(select.value==='verified_removed'){
            verification=window.prompt('Enter the verification evidence or confirmation that the public listing is no longer available (at least 8 characters).');
            if(verification===null)return;
          }
          save.disabled=true;
          const {data:result,error}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:{action:'update_custom_request',custom_id:item.id,status:select.value,
              submission_reference:receipt,verification_reference:verification}
          });
          if(error||!result?.request){
            detail.textContent='Status update failed. Check paid authorization and evidence.';
            save.disabled=false;return;
          }
          detail.textContent=result.request.status.replaceAll('_',' ');
          if(result.request.status==='verified_removed')save.disabled=true;
        });
        if(!caseRow||caseRow.payment_status!=='paid'||revoked||item.status==='verified_removed')save.disabled=true;
        const controls=document.createElement('div');controls.className='admin-task-controls';
        controls.append(select,save);
        if(reminder?.status==='scheduled'&&new Date(reminder.due_at).getTime()<=Date.now()){
          const review=makeAction('Follow-up Reviewed','listing-secondary',async()=>{
            if(!window.confirm('Mark reviewed only after checking the provider response. No message is sent by this action.'))return;
            review.disabled=true;
            const {data:result,error}=await supabase.functions.invoke('case-admin',{
              method:'POST',body:{action:'review_custom_followup',custom_followup_id:reminder.id}
            });
            if(error||!result?.reminder){review.disabled=false;detail.textContent='Follow-up review failed.';return;}
            detail.textContent='Follow-up reviewed';
          });
          if(!caseRow||caseRow.payment_status!=='paid'||revoked)review.disabled=true;
          controls.append(review);
        }
        if(url.href)entry.append(heading,url,detail,controls);
        else entry.append(heading,detail,controls);
        customRoot.append(entry);
      }
      if(!customRequests.length)customRoot.textContent='No custom requests.';
    }

    displayItems('admin-cases-list',cases,'No customer cases yet.',c=>{
      const person=people.get(c.user_id);
      return buildRow(person?[person.first_name,person.last_name].filter(Boolean).join(' '):'Customer',
        formatDate(c.created_at)+' · '+tasks.filter(t=>t.case_id===c.id).length+' sites · '+c.payment_status+
          (authorizationMap.get(c.authorization_id)?.revoked_at?' · authorization revoked':''),
        c.status);
    });
    const container=document.getElementById('admin-tasks-list');
    if(!container)return;
    container.replaceChildren();
    for(const task of tasks){
      const caseRow=cases.find(c=>c.id===task.case_id);
      const person=people.get(task.user_id);
      const item=document.createElement('div');item.className='admin-task-entry';
      const title=document.createElement('strong');
      const source=sourceMap.get(task.site_slug);
      const customerName=person?[person.first_name,person.last_name].filter(Boolean).join(' '):'Customer';
      title.textContent=customerName+' · '+(source?.name||task.site_slug);
      const revoked=Boolean(caseRow && authorizationMap.get(caseRow.authorization_id)?.revoked_at);
      const paid=caseRow?.payment_status==='paid';
      const letter=letterMap.get(task.id);
      const followup=followupMap.get(task.case_id+'|'+task.site_slug);
      const channel=channelMap.get(task.site_slug);
      const meta=document.createElement('small');meta.textContent=(caseRow?.payment_status||'not_configured')+' · '+task.status+
        (letter?' · '+letter.delivery_status.replaceAll('_',' '):'')+(followup?' · Follow-up '+formatDate(followup.due_at)+' ('+followup.status+')':'')+(revoked?' · authorization revoked':'');
      const row=document.createElement('div');row.className='admin-task-controls';
      const select=document.createElement('select');
      for(const v of ['research_needed','manual_action','ready_to_send','customer_action','unable_to_verify','not_found']){
        const option=document.createElement('option');option.value=v;option.textContent=v.replaceAll('_',' ');option.selected=v===task.status;select.append(option);
      }
      const note=document.createElement('input');note.placeholder='Internal task note';note.maxLength=1500;note.value=task.internal_note||'';
      const save=makeAction('Save','listing-confirm',async()=>{
        save.disabled=true;
        const {data:updated,error}=await supabase.functions.invoke('case-admin',{
          method:'POST',body:{action:'update_task',task_id:task.id,status:select.value,note:note.value}
        });
        save.disabled=false;
        if(error||!updated?.task){meta.textContent='Unable to save task.';return;}
        meta.textContent=(caseRow?.payment_status||'not_configured')+' · '+updated.task.status;
      });
      const draft=makeAction('Copy Prepared Request','listing-secondary',async()=>{
        if(!paid||revoked||!letter){meta.textContent='Prepare and pay for this case before copying correspondence.';return;}
        try{
          await navigator.clipboard.writeText('Subject: '+letter.subject+'\n\n'+letter.body);
          meta.textContent='Draft copied. Submit using the verified provider channel, not an unverified support address.';
        }catch{meta.textContent='Clipboard unavailable. Use a supported browser.';}
      });
      if(channel?.submission_url && channel.accepted_channel==='form'){
        try{
          const u=new URL(channel.submission_url);
          if(u.protocol==='https:'){
            const link=document.createElement('a');link.href=u.href;link.target='_blank';link.rel='noopener noreferrer';
            link.className='app-link-button';link.textContent='Official Removal Form';row.append(link);
          }
        }catch{}
      }
      const record=makeAction(letter?.delivery_status==='submitted'?'Submission Recorded':'Record Manual Submission','listing-confirm',async()=>{
        const receipt=window.prompt('Enter the real submission confirmation, receipt number, or official request reference (minimum 8 characters). Only do this AFTER submitting the request.');
        if(receipt===null)return;
        if(receipt.trim().length<8){meta.textContent='A valid submission confirmation is required.';return;}
        record.disabled=true;
        const {data:outcome,error}=await supabase.functions.invoke('case-admin',{
          method:'POST',body:{action:'record_manual_submission',task_id:task.id,delivery_reference:receipt.trim()}
        });
        if(error||!outcome?.correspondence){meta.textContent='Could not record submission. Check payment and authorization.';record.disabled=false;return;}
        meta.textContent='Manual submission recorded · receipt saved';
        record.textContent='Submission Recorded';
        record.disabled=true;
      });
      if(!paid||revoked||!letter){
        save.disabled=true;draft.disabled=true;record.disabled=true;
      }
      if(letter?.delivery_status==='submitted'||!canRecordManualSubmission(channel))record.disabled=true;
      row.append(select,note,save,draft,record);
      if(followup?.status==='scheduled'&&new Date(followup.due_at).getTime()<=Date.now()){
        const review=makeAction('Mark Follow-up Reviewed','listing-secondary',async()=>{
          if(!window.confirm('Only mark reviewed after you have checked the provider response and recorded any necessary action. Continue?'))return;
          review.disabled=true;
          const {data:result,error}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:{action:'review_followup',reminder_id:followup.id}
          });
          if(error||!result?.reminder){meta.textContent='Could not mark follow-up reviewed.';review.disabled=false;return;}
          review.textContent='Follow-up Reviewed';
          meta.textContent='Follow-up reviewed. No extra message was sent automatically.';
        });
        if(!paid||revoked)review.disabled=true;
        row.append(review);
      }
      item.append(title,meta,row);
      const procedure=document.createElement('details');
      procedure.className='provider-channel-editor';
      const procedureTitle=document.createElement('summary');procedureTitle.textContent='Manual provider procedure';
      procedure.append(procedureTitle,procedureCard(task.site_slug,channel));
      item.append(procedure);
      container.append(item);

    }
    if(!tasks.length)container.textContent='No tasks in queue.';
  };
  const loadProviderResearch=async()=>{
    const root=document.getElementById('admin-provider-results');
    const feedback=document.getElementById('admin-provider-feedback');
    const search=document.getElementById('provider-search');
    const category=document.getElementById('provider-category');
    const filterStatus=document.getElementById('provider-status');
    const channelFilter=document.getElementById('provider-channel');
    const wave=document.getElementById('provider-wave');
    const more=document.getElementById('admin-provider-more');
    if(!root||!feedback||!search||!category||!filterStatus||!channelFilter||!wave||!more)return;
    const {data,error}=await withTimeout(supabase.functions.invoke('case-admin',{
      method:'POST',body:{action:'list_provider_research'}
    }),20000).catch(()=>({data:null,error:true}));
    if(error||!Array.isArray(data?.items)){
      feedback.textContent='Research catalog could not be loaded.';return;
    }
    const items=data.items;
    const people=items.filter(x=>x.source_category==='People Search Site');
    const researchStage=item=>item.channel?.channel_state||'unresearched';
    appText('admin-provider-total',String(people.length));
    for(const priority of [1,2,3,9]){
      appText('provider-wave-'+priority,String(items.filter(x=>Number(x.priority_wave)===priority).length));
    }
    let pageSize=30;
    const statuses=['pending_review','website_verified','removal_channel_verified','inaccessible','not_applicable'];
    const renderRows=()=>{
      const term=search.value.trim().toLowerCase();
      const matches=items.filter(item=>
        (!term||(item.provider_name+' '+item.canonical_hostname).toLowerCase().includes(term))&&
        (!category.value||item.source_category===category.value)&&
        (!wave.value||Number(item.priority_wave)===Number(wave.value))&&
        (!channelFilter.value||researchStage(item)===channelFilter.value)&&
        (!filterStatus.value||item.review_status===filterStatus.value)
      );
      const reviewedPeople=people.filter(x=>x.review_status!=='pending_review').length;
      const researchedPeople=people.filter(x=>researchStage(x)!=='unresearched').length;
      feedback.textContent=matches.length+' entries shown · '+researchedPeople+' of '+people.length+
        ' people-search removal routes researched · '+reviewedPeople+' administratively reviewed. '+
        'Not added to scans.';
      root.replaceChildren();
      for(const item of matches.slice(0,pageSize)){
        const card=document.createElement('div');card.className='provider-research-entry';
        const top=document.createElement('div');top.className='provider-research-title';
        const title=document.createElement('strong');title.textContent=item.provider_name;
        const categoryTag=document.createElement('span');categoryTag.className='app-pill';categoryTag.textContent=item.source_category;
        const waveTag=document.createElement('span');waveTag.className='app-pill';
        const waveNames={1:'Current target',2:'New priority',3:'Research queue',9:'Backlog'};
        waveTag.textContent=waveNames[Number(item.priority_wave)]||'Backlog';
        top.append(title,waveTag,categoryTag);
        if(item.duplicate_of_source_row){
          const duplicate=document.createElement('small');duplicate.textContent='Same domain as source #'+item.duplicate_of_source_row;
          top.append(duplicate);
        }
        const channel=item.channel||null;
        const stateTag=document.createElement('span');
        stateTag.className='app-pill';
        const stateLabels={
          unresearched:'Research needed',
          official_route_documented:'Provider route documented',
          government_reference:'Government reference',
          secondary_lead:'Independent source · check manually',
          manual_verification_needed:'Manual verification',
          not_applicable:'Not applicable'
        };
        stateTag.textContent=stateLabels[researchStage(item)]||'Research needed';
        top.append(stateTag);
        const link=document.createElement('a');
        link.textContent=item.canonical_hostname;
        link.rel='noopener noreferrer';link.target='_blank';
        try{
          const u=new URL(item.website_url);
          if(['http:','https:'].includes(u.protocol))link.href=u.href;
        }catch{}
        const selector=document.createElement('select');selector.setAttribute('aria-label','Review status for '+item.provider_name);
        for(const v of statuses){
          const option=document.createElement('option');
          option.value=v;option.textContent=v.replaceAll('_',' ');
          if(item.review_status===v)option.selected=true;
          selector.append(option);
        }
        const note=document.createElement('textarea');
        note.rows=2;note.maxLength=1200;note.placeholder='Verification evidence or research notes';
        note.value=item.review_notes||'';
        note.setAttribute('aria-label','Review notes for '+item.provider_name);
        const message=document.createElement('small');message.setAttribute('role','status');
        const button=document.createElement('button');button.type='button';
        button.className='listing-secondary';button.textContent='Save review';
        button.addEventListener('click',async()=>{
          const content=note.value.trim();
          if(selector.value!=='pending_review'&&content.length<12){
            message.textContent='Enter at least 12 characters of actual evidence or reasoning.';return;
          }
          button.disabled=true;message.textContent='Saving…';
          const {data:out,error:saveError}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:{action:'review_provider_research',
              provider_row:item.source_row,provider_review_status:selector.value,note:content}
          });
          if(saveError||!out?.item){button.disabled=false;message.textContent='Review could not be saved.';return;}
          item.review_status=out.item.review_status;
          item.review_notes=out.item.review_notes;
          button.disabled=false;message.textContent='Review saved.';
          feedback.textContent=items.filter(x=>x.review_status!=='pending_review').length+' of '+items.length+' reviewed.';
        });
        card.append(top,link);
        if(channel){
          const references=document.createElement('div');references.className='provider-research-references';
          const addReference=(urlText,label)=>{
            try{
              const u=new URL(urlText);
              if(u.protocol!=='https:')return;
              const a=document.createElement('a');
              a.href=u.href;a.textContent=label;a.rel='noopener noreferrer';a.target='_blank';
              references.append(a);
            }catch{}
          };
          addReference(channel.optout_candidate_url,'Opt-out route');
          addReference(channel.evidence_url,'Evidence source');
          if(references.childNodes.length)card.append(references);
          if(channel.customer_verification){
            const action=document.createElement('small');
            action.textContent='Requirements: '+channel.customer_verification;
            card.append(action);
          }
          if(channel.research_notes){
            const details=document.createElement('details');
            const summary=document.createElement('summary');summary.textContent='Research notes';
            const body=document.createElement('p');body.textContent=channel.research_notes;
            details.append(summary,body);card.append(details);
          }
        }
        const editor=document.createElement('details');
        editor.className='provider-channel-editor';
        const editSummary=document.createElement('summary');editSummary.textContent='Record removal route';
        const editorForm=document.createElement('form');editorForm.className='provider-channel-form';
        const addField=(labelText,field)=>{
          const label=document.createElement('label');label.textContent=labelText;
          label.append(field);editorForm.append(label);return field;
        };
        const selectField=(choices,value)=>{
          const sel=document.createElement('select');
          for(const [v,label] of choices){
            const opt=document.createElement('option');
            opt.value=v;opt.textContent=label;
            if(v===value)opt.selected=true;
            sel.append(opt);
          }
          return sel;
        };
        const state=addField('Research stage',selectField([
          ['unresearched','Not researched'],['official_route_documented','Provider route documented'],
          ['government_reference','Government reference'],['secondary_lead','Independent lead'],
          ['manual_verification_needed','Manual verification needed'],['not_applicable','Not applicable']
        ],researchStage(item)));
        const method=addField('Submission method',selectField([
          ['unknown','Unknown'],['web_form','Web form'],['privacy_portal','Privacy portal'],
          ['email','Email'],['phone','Phone'],['mixed','Multiple methods']
        ],channel?.method||'unknown'));
        const basis=addField('Evidence type',selectField([
          ['none','None'],['provider_page','Provider website'],['government_page','Government'],
          ['independent_guide','Independent source'],['provider_correspondence','Provider correspondence']
        ],channel?.evidence_basis||'none'));
        const agent=addField('Authorized agent',selectField([
          ['unknown','Unknown'],['explicit','Explicitly supported'],
          ['needs_customer_confirmation','Customer must confirm'],['not_supported','Not supported']
        ],channel?.agent_support||'unknown'));
        const textField=(value,placeholder,max=1500)=>{
          const inp=document.createElement('input');inp.type='url';
          inp.placeholder=placeholder;inp.maxLength=max;inp.value=value||'';return inp;
        };
        const route=addField('Official opt-out route',textField(channel?.optout_candidate_url,'https://example.com/optout'));
        const proof=addField('Evidence URL',textField(channel?.evidence_url,'https://example.com/privacy'));
        const customerSteps=document.createElement('textarea');customerSteps.rows=2;
        customerSteps.maxLength=700;customerSteps.value=channel?.customer_verification||'';
        addField('Customer verification requirements',customerSteps);
        const researchNotes=document.createElement('textarea');researchNotes.rows=3;
        researchNotes.maxLength=2000;researchNotes.value=channel?.research_notes||'';
        addField('Research notes',researchNotes);
        const editActions=document.createElement('div');
        editActions.className='provider-channel-actions';
        const saveRoute=document.createElement('button');saveRoute.type='submit';
        saveRoute.textContent='Save route evidence';saveRoute.className='listing-secondary';
        const routeFeedback=document.createElement('small');routeFeedback.setAttribute('role','status');
        editActions.append(saveRoute,routeFeedback);
        editorForm.append(editActions);
        editorForm.addEventListener('submit',async event=>{
          event.preventDefault();
          saveRoute.disabled=true;routeFeedback.textContent='Saving…';
          const payload={
            action:'save_provider_channel',provider_row:item.source_row,
            channel_state:state.value,method:method.value,evidence_basis:basis.value,
            agent_support:agent.value,optout_candidate_url:route.value.trim(),
            evidence_url:proof.value.trim(),customer_verification:customerSteps.value.trim(),
            research_notes:researchNotes.value.trim()
          };
          const {data:result,error:saveError}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:payload
          });
          if(saveError||!result?.channel){
            routeFeedback.textContent=result?.error||'Route could not be saved. Check source evidence.';
            saveRoute.disabled=false;return;
          }
          item.channel=result.channel;
          saveRoute.disabled=false;routeFeedback.textContent='Evidence saved.';
          renderRows();
        });
        editor.append(editSummary,editorForm);
        card.append(editor,selector,note,button,message);
        root.append(card);
      }
      more.hidden=matches.length<=pageSize;
    };
    for(const control of [search,category,wave,channelFilter,filterStatus]){
      control.addEventListener(control===search?'input':'change',()=>{
        pageSize=30;renderRows();
      });
    }
    more.addEventListener('click',()=>{pageSize+=30;renderRows();});
    renderRows();
  };

  const loadSubmissionAudit=async()=>{
    const root=document.getElementById('audit-results');
    const feedback=document.getElementById('audit-feedback');
    const search=document.getElementById('audit-search');
    const filter=document.getElementById('audit-filter');
    if(!root||!feedback||!search||!filter)return;
    const {data,error}=await withTimeout(supabase.functions.invoke('case-admin',{
      method:'POST',body:{action:'list_submission_audit'}
    }),20000).catch(()=>({data:null,error:true}));
    if(error||!Array.isArray(data?.items)){
      feedback.textContent='Submission audit unavailable. No provider approval should be inferred.';return;
    }
    const items=data.items;
    const emailLabels={
      accepted_by_provider:'Provider accepts email',
      rejected_by_provider:'Email not accepted',
      candidate_unverified:'Possible email route, unverified',
      unverified:'Email route not confirmed'
    };
    const agentLabels={
      explicitly_supported:'Agent explicitly supported',
      conditional_policy:'Agent allowed conditionally',
      customer_must_complete:'Customer must complete',
      not_supported:'Agent not supported',
      unverified:'Agent status unverified'
    };
    const updateCounts=()=>{
      const statuses=items.map(i=>i.audit?.email_submission_status||'unverified');
      appText('audit-total',String(items.length));
      appText('audit-email-approved',String(statuses.filter(s=>s==='accepted_by_provider').length));
      appText('audit-email-rejected',String(statuses.filter(s=>s==='rejected_by_provider').length));
      appText('audit-email-leads',String(statuses.filter(s=>s==='candidate_unverified').length));
      appText('audit-agent-policy',String(items.filter(i=>['explicitly_supported','conditional_policy'].includes(i.audit?.authorized_agent_status)).length));
    };
    const optionControl=(choices,value)=>{
      const control=document.createElement('select');
      for(const [key,title] of choices){
        const option=document.createElement('option');option.value=key;option.textContent=title;
        if(key===value)option.selected=true;
        control.append(option);
      }
      return control;
    };
    const controlField=(form,name,control)=>{
      const label=document.createElement('label');
      label.textContent=name;
      label.append(control);form.append(label);
      return control;
    };
    const render=()=>{
      const term=search.value.trim().toLowerCase();
      const matches=items.filter(item=>
        (!term||(item.name+' '+item.site_slug).toLowerCase().includes(term))&&
        (!filter.value||(item.audit?.email_submission_status||'unverified')===filter.value));
      feedback.textContent=matches.length+' providers shown. Research status is separate from permission to deliver customer requests.';
      root.replaceChildren();
      for(const item of matches){
        const audit=item.audit||{};
        const details=document.createElement('details');
        details.className='provider-channel-editor';
        const summary=document.createElement('summary');
        const describe=()=>item.name+' · '+(emailLabels[item.audit?.email_submission_status]||emailLabels.unverified)+
          ' · '+(agentLabels[item.audit?.authorized_agent_status]||agentLabels.unverified);
        summary.textContent=describe();
        const form=document.createElement('form');
        form.className='provider-channel-form';
        const status=controlField(form,'Email submission status',
          optionControl(Object.entries(emailLabels),audit.email_submission_status||'unverified'));
        const agent=controlField(form,'Authorized agent status',
          optionControl(Object.entries(agentLabels),audit.authorized_agent_status||'unverified'));
        const actions=[
          ['unknown','Unknown'],['email_confirmation','Customer email confirmation'],
          ['phone_verification','Customer phone verification'],
          ['captcha_or_form','CAPTCHA or manual form'],
          ['customer_form','Customer-facing form']
        ];
        const customer=controlField(form,'Customer participation',optionControl(actions,audit.customer_action||'unknown'));
        const candidate=document.createElement('input');
        candidate.type='email';candidate.autocomplete='off';candidate.maxLength=254;
        candidate.placeholder='Only enter a provider-published address';
        candidate.value=audit.candidate_email||'';
        controlField(form,'Provider email (candidate until verified)',candidate);
        const evidence=document.createElement('input');evidence.type='url';evidence.maxLength=1500;
        evidence.placeholder='https://provider.example/privacy';
        evidence.value=audit.evidence_url||'';
        controlField(form,'Evidence URL',evidence);
        const sources=[
          ['none','No evidence yet'],['provider_policy','Provider policy or removal page'],
          ['provider_correspondence','Provider reply'],['independent_guide','Third-party research'],
          ['government_reference','Government source']
        ];
        const basis=controlField(form,'Evidence class',
          optionControl(sources,audit.evidence_type||'none'));
        const notes=document.createElement('textarea');notes.rows=3;notes.maxLength=2000;
        notes.value=audit.review_notes||'';
        controlField(form,'Audit notes and authorization limits',notes);
        const channel=document.createElement('p');channel.className='app-hint';
        channel.textContent='Registered channel: '+item.accepted_channel+
          '. Automated delivery: '+(item.automated_delivery_approved?'enabled':'disabled')+
          '. This audit cannot change the delivery setting.';
        form.prepend(channel);
        const sourceLink=audit.evidence_url;
        if(sourceLink){
          try{
            const url=new URL(sourceLink);
            if(url.protocol==='https:'){
              const link=document.createElement('a');link.href=url.href;
              link.target='_blank';link.rel='noopener noreferrer';
              link.textContent='Open research evidence';
              form.prepend(link);
            }
          }catch{}
        }
        const button=document.createElement('button');button.type='submit';
        button.className='listing-secondary';button.textContent='Save audit';
        const result=document.createElement('small');result.setAttribute('role','status');
        form.append(button,result);
        const inquiry=document.createElement('button');
        inquiry.type='button';inquiry.className='listing-secondary';
        inquiry.textContent='Copy provider policy inquiry';
        inquiry.addEventListener('click',async()=>{
          const text='Subject: Confirmation of authorized-agent privacy removal process - '+item.name+
            '\n\nHello,\n\nPrivacyducks assists individuals with privacy and public-listing removal requests. We are researching your current process and are NOT submitting a consumer request with this inquiry.\n\n'+
            '1. Do you accept public listing suppression or opt-out requests from an authorized agent with the person\'s signed permission?\n'+
            '2. Do you accept requests by email? If yes, which verified address and required subject should an agent use?\n'+
            '3. If not by email, what is the official opt-out form or privacy portal?\n'+
            '4. What documents, profile URLs, email/phone confirmations or other first-party actions are required?\n'+
            '5. Does the request suppress the public listing, or only opt out of sale/sharing?\n\n'+
            'Please share a link to the current policy or documented submission instructions. No personal information is included in this message.\n\nThank you,\nPrivacyducks';
          try{
            await navigator.clipboard.writeText(text);
            result.textContent='Policy inquiry copied. Confirm the provider contact before sending; no request was submitted.';
          }catch{result.textContent='Clipboard unavailable in this browser.';}
        });
        form.append(inquiry);
        form.addEventListener('submit',async event=>{
          event.preventDefault();
          button.disabled=true;result.textContent='Saving…';
          const payload={
            action:'save_submission_audit',site_slug:item.site_slug,
            email_submission_status:status.value,authorized_agent_status:agent.value,
            customer_action:customer.value,candidate_email:candidate.value.trim(),
            evidence_url:evidence.value.trim(),evidence_type:basis.value,
            review_notes:notes.value.trim()
          };
          const {data:updated,error:saveError}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:payload
          });
          if(saveError||!updated?.audit){
            result.textContent=updated?.error||'Unable to save research audit.';
            button.disabled=false;return;
          }
          item.audit=updated.audit;
          summary.textContent=describe();
          updateCounts();
          result.textContent='Audit saved. Customer coverage and automatic submission remain unchanged.';
          button.disabled=false;
        });
        details.append(summary,form);
        details.addEventListener('toggle',()=>{
          if(!details.open)return;
          for(const other of root.querySelectorAll('details')){
            if(other!==details)other.open=false;
          }
        });
        root.append(details);
      }
    };
    search.addEventListener('input',render);
    filter.addEventListener('change',render);
    updateCounts();render();
  };
  await Promise.all([load(),loadProviderResearch(),loadSubmissionAudit()]);
}

try {
  const { data: { user }, error } = await withTimeout(auth.getUser());
  if (page !== 'home' && page !== 'why' && page !== 'faq' && page !== 'profile' && !appPageNames.has(page)) {
    // Supabase dispatches callback auth events on the next task.
    if (page === 'signin' && callback.searchParams.has('code')) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (!recoveryUserId && ((callback.searchParams.has('code') && !user) || confirmationFailed)) {
      window.history.replaceState(null, '', signIn.href);
      status.textContent = 'We couldn’t verify this link. Open it in the same browser, or request a new link.';
    } else if (user && !recoveryUserId) {
      go(home);
    }
  } else if ((page === 'home' || page === 'why' || page === 'faq') && !user) {
    // The homepage is public. Visitors may browse and use the account card without a session.
  } else if (!user && (!error || error.name === 'AuthSessionMissingError' || error.status === 401 || error.status === 403)) {
    go(signIn);
  } else if (!user) {
    const authFeedback = status || document.querySelector('#app-status');
    if (authFeedback) authFeedback.textContent = 'We couldn’t verify your session. Refresh to try again.';
  } else {
    if (page === 'home' || page === 'why' || page === 'faq') {
      const card = document.getElementById('home-auth-card');
      const signedIn = document.getElementById('home-signedin-card');
      if (card) card.hidden = true;
      if (signedIn) signedIn.hidden = false;
      document.querySelectorAll('[data-auth-only]').forEach(node => { node.hidden = false; });
      document.querySelectorAll('[data-guest-only]').forEach(node => { node.hidden = true; });
    }
    // Attach logout immediately, even if the page's account data takes time to load.
    const button = document.querySelector('#signout');
    const authFeedback = document.querySelector('#status') || document.querySelector('#app-status');
    if (button) {
      button.hidden = false;
      button.addEventListener('click', async () => {
        if (button.disabled) return;
        button.disabled = true;
        button.textContent = 'Signing out…';
        if (authFeedback) authFeedback.textContent = '';
        try {
          const { error: signOutError } = await withTimeout(auth.signOut({ scope: 'local' }));
          if (signOutError) throw signOutError;
          go(home);
        } catch {
          if (authFeedback) authFeedback.textContent = 'We couldn’t sign you out. Try again.';
          button.disabled = false;
          button.textContent = 'Log Out';
        }
      });
    }
    if (page === 'profile') await initializeProfile(user);
    if (page === 'dashboard') await initializeCustomerDashboard(user);
    else if (page === 'managed') await initializeManagedCases(user);
    else if (page === 'admin') await initializeAdminOperations(user);
    else if (appPageNames.has(page)) await initializeCustomerApp(user);
    if(page !== 'admin'){
      const nav=document.getElementById('admin-nav');
      if(nav) {
        supabase.from('case_administrators').select('user_id').eq('user_id',user.id).maybeSingle()
          .then(({data})=>{if(data)nav.hidden=false;}).catch(()=>{});
      }
    }
    window.addEventListener('pageshow', event => {
      if (event.persisted) window.location.reload();
    });
  }
} catch {
  const authFeedback = status || document.querySelector('#app-status');
  if (authFeedback) authFeedback.textContent = 'Authentication is temporarily unavailable. Refresh to try again.';
}
+(c.price_cents/100).toFixed(2)+' · '+(c.payment_status==='paid'?'Paid':c.payment_status==='pending'?'Payment pending':'Payment not completed');
    return buildRow(label,description,c.payment_status==='paid'?c.status:'Not active');
  });
 displayItems('dashboard-case-updates',updatesRes.data||[],'No case updates yet.',u=>
   buildRow(u.message,(u.site_slug||'Case')+' · '+formatDate(u.created_at),u.status.replaceAll('_',' ')));
}

async function initializeCustomerApp(user) {
  const statusElement = document.getElementById('app-status');
  if (statusElement) statusElement.textContent = 'Loading your account…';
  const queries = await Promise.allSettled([
    withTimeout(supabase.from('customer_profiles').select('first_name,last_name,city,state,consent_to_search').eq('user_id',user.id).maybeSingle()),
    withTimeout(supabase.from('privacy_scans').select('id,status,started_at,completed_at,match_version').eq('user_id',user.id).order('started_at',{ascending:false}).limit(100)),
    withTimeout(supabase.from('privacy_findings').select('id,source_name,listing_url,match_status,match_evidence,detected_at').eq('user_id',user.id).order('detected_at',{ascending:false}).limit(200)),
    withTimeout(supabase.from('privacy_removals').select('id,finding_id,status,updated_at,guide_steps_completed').eq('user_id',user.id).order('updated_at',{ascending:false}).limit(200)),
    withTimeout(supabase.from('supported_sites').select('slug,name,domain,search_url,optout_url,search_mode,guide_steps,integration_status').order('name')),
    withTimeout(supabase.from('scan_source_results').select('scan_id,site_slug,status,findings_count,checked_at').eq('user_id',user.id).order('checked_at',{ascending:false}).limit(200)),
    withTimeout(supabase.from('verification_checks').select('id,removal_id,outcome,method,checked_at').eq('user_id',user.id).order('checked_at',{ascending:false}).limit(200)),
    withTimeout(supabase.from('monitoring_schedules').select('enabled,subscription_active,next_check_at').eq('user_id',user.id).maybeSingle()),
    withTimeout(supabase.from('monitoring_notifications').select('id,event,message,created_at,read_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(100))
  ]);
  const failed = queries.some(item=>item.status==='rejected'||item.value.error);
  if (failed) {
    if (statusElement) statusElement.textContent = 'Some account information could not be loaded. Refresh to try again.';
    return;
  }
  if (statusElement) statusElement.textContent = '';
  const [profile,scans,findings,removals,sites,sourceChecks,verificationChecks,monitoringSchedule,monitoringNotifications] = queries.map(x=>x.value.data);
  const latest = scans[0];
  const pending = removals.filter(x=>x.status!=='verified_removed').length;
  const removed = removals.filter(x=>x.status==='verified_removed').length;
  const activeFindings = findings.filter(x=>x.match_status==='confirmed' ||
    (x.match_status==='possible' && x.match_evidence!=='legacy_unverified'));
  // Earlier unreviewed results are excluded from the exposure count.
  appText('count-exposures',String(activeFindings.length));
  appText('count-pending',String(pending));
  appText('count-removed',String(removed));
  appText('profile-greeting',profile?.first_name ? 'Welcome, '+profile.first_name : '');
  appText('profile-state',!profile ? 'Complete your profile to prepare for scans.' :
    profile.consent_to_search ? 'Profile saved and search authorization enabled.' : 'Profile saved. Search authorization is not enabled.');
  const scanButton = document.getElementById('start-scan');
  if (scanButton) {
    scanButton.disabled = true;
    appText('scan-action-note','Checking search availability…');
    const {data:availability,error:availabilityError} = await supabase.functions.invoke('privacy-scan',{method:'GET'});
    if (availabilityError || !availability?.ready) {
      appText('scan-action-note','Search service is not connected.');
    } else if (!profile) {
      appText('scan-action-note','Save your profile before searching.');
    } else if (!profile.consent_to_search) {
      appText('scan-action-note','Authorize searches in My Profile first.');
    } else {
      const lastRun = latest?.started_at ? new Date(latest.started_at).getTime() : 0;
      if (latest?.match_version===2 && lastRun && Date.now()-lastRun < 86400000) {
        appText('scan-action-note','You can run another search 24 hours after your previous attempt.');
      } else {
        scanButton.disabled = false;
        appText('scan-action-note','');
        scanButton.addEventListener('click',async()=>{
          scanButton.disabled = true;
          scanButton.textContent = 'Scanning…';
          appText('scan-action-note','Searching supported sites through the search index…');
          try {
            const {data,error}=await supabase.functions.invoke('privacy-scan',{method:'POST'});
            if (error) {
              let message = 'Search could not be completed. Try again later.';
              try { const payload = await error.context?.json(); if (payload?.error) message=payload.error; } catch {}
              throw new Error(message);
            }
            if (data?.status !== 'completed') throw new Error('Search did not finish successfully.');
            appText('scan-action-note','Scan completed. Refreshing results…');
            window.location.assign('./scan-results.html');
          } catch(error) {
            scanButton.textContent = 'Start Privacy Scan';
            appText('scan-action-note',error.message || 'Unable to run scan.');
            scanButton.disabled = false;
          }
        });
      }
    }
  }
  appText('scan-state',latest ? latest.status : 'Not started');
  appText('scan-summary',latest ? 'Latest scan: '+formatDate(latest.started_at)+' · '+latest.status : '');
  appText('finding-count',String(findings.length));
  appText('removal-count',String(removals.length));
  appText('monitor-last',latest ? formatDate(latest.started_at)+' · '+latest.status : 'No scan completed yet.');
  const checksForLastScan = latest ? sourceChecks.filter(x=>x.scan_id===latest.id) : [];
  const checked = checksForLastScan.filter(x=>x.status==='indexed_checked').length;
  const missed = checksForLastScan.filter(x=>x.status==='unable_to_check').length;
  appText('scan-coverage', checksForLastScan.length
    ? checked+' of '+sites.length+' sources searched via index'+(missed ? ' · '+missed+' unavailable' : '')
    : '');
  appText('monitor-pill', monitoringSchedule?.enabled ? 'Enabled' : 'Not enabled');
  appText('monitor-schedule-state', monitoringSchedule?.enabled && monitoringSchedule?.next_check_at
    ? 'Next scan: '+formatDate(monitoringSchedule.next_check_at) : '');
  appText('monitor-alert-count',String(monitoringNotifications.length));
  displayItems('monitor-alerts',monitoringNotifications,'No alerts.',item=>
    buildRow(item.message,formatDate(item.created_at),item.event==='possible_exposure'?'Potential Match':'Notice'));

  displayItems('recent-activity',scans.slice(0,5),'No scan activity yet.',x=>buildRow('Privacy scan',formatDate(x.started_at),x.status));
  displayItems('monitor-history',scans,'No scans yet.',x=>buildRow('Privacy scan',formatDate(x.started_at),x.status));
  initializeFindingReview(user,findings,removals,sites);
  initializeSiteDirectory(sites);
  initializeSourceCoverage(sites,sourceChecks,latest);
  initializeRemovalVerification(user,removals,findings,verificationChecks);

}

const managedConsentStatement = 'I authorize Privacyducks to act as my agent for the purpose of locating records about me and preparing and submitting privacy or opt-out requests to supported data brokers. I understand that some sites require my own verification and that removal is not guaranteed. I can request revocation of this authorization.';

async function initializeManagedCases(user) {
  const [profiles,casesResponse,authorizationsResponse,sitesResponse]=await Promise.all([
    withTimeout(supabase.from('customer_profiles').select('first_name,last_name,consent_to_search').eq('user_id',user.id).maybeSingle()),
    withTimeout(supabase.from('removal_cases').select('id,status,payment_status,price_cents,authorization_id,created_at').eq('user_id',user.id).order('created_at',{ascending:false})),
    withTimeout(supabase.from('customer_authorizations').select('id,signed_name,signed_at,revoked_at').eq('user_id',user.id).order('signed_at',{ascending:false})),
    withTimeout(supabase.from('supported_sites').select('name,slug,search_url').order('name'))
  ]);
  const feedback=document.getElementById('managed-case-feedback');
  if(profiles.error||casesResponse.error||authorizationsResponse.error||sitesResponse.error) {
    if(feedback) feedback.textContent='Unable to load case information. Refresh to try again.';
    return;
  }
  const profile=profiles.data;
  const cases=(casesResponse.data||[]).filter(item=>item.status!=='draft'||item.payment_status==='paid');
  const authorizations=authorizationsResponse.data||[];
  const sites=sitesResponse.data||[];
  const tasksResponse=await withTimeout(supabase.from('case_site_tasks').select('case_id,site_slug,status').eq('user_id',user.id));
  if(tasksResponse.error){if(feedback)feedback.textContent='Unable to load case progress.';return;}
  const allTasks=tasksResponse.data||[];
  const correspondenceResponse=await withTimeout(supabase.from('case_removal_correspondence')
    .select('case_id,site_slug,channel,delivery_status,submitted_at').eq('user_id',user.id));
  const correspondence=correspondenceResponse.error?[]:correspondenceResponse.data||[];
  const followupResponse=await withTimeout(supabase.from('case_followup_reminders')
    .select('case_id,site_slug,due_at,status').eq('user_id',user.id));
  const followups=followupResponse.error?[]:followupResponse.data||[];
  const customResponse=await withTimeout(supabase.from('custom_removal_requests')
    .select('id,case_id,listing_url,site_name,customer_note,status,created_at,submitted_at')
    .eq('user_id',user.id).order('created_at',{ascending:false}));
  const customRequests=customResponse.error?[]:customResponse.data||[];
  const customFollowupsResponse=await withTimeout(supabase.from('custom_removal_followups')
    .select('request_id,due_at,status').eq('user_id',user.id));
  const customFollowups=customFollowupsResponse.error?[]:customFollowupsResponse.data||[];



  let checkoutReady=false;
  try{
    const {data,error}=await withTimeout(supabase.functions.invoke('case-checkout',{method:'GET'}));
    checkoutReady=!error && Boolean(data?.ready);
  }catch{}
  const checkoutMessage=new URL(window.location.href).searchParams.get('checkout');
  if(feedback && checkoutMessage==='success'){
    feedback.textContent=cases.some(c=>c.payment_status==='paid')
      ? 'Payment confirmed. Your case is awaiting processing.'
      : 'Checkout returned. Payment is pending verification by the payment provider.';
  } else if(feedback && checkoutMessage==='cancelled'){
    feedback.textContent='Checkout cancelled. No new payment was confirmed.';
  }
  const list=document.getElementById('managed-cases-list');
  if(list){
    list.replaceChildren();
    for(const item of cases){
      const tasks=allTasks.filter(t=>t.case_id===item.id);
      const authRow=authorizations.find(a=>a.id===item.authorization_id);
      const card=document.createElement('details');card.className='managed-case-card';
      const head=document.createElement('summary');
      head.textContent='Case '+item.id.slice(0,8).toUpperCase()+' · '+formatDate(item.created_at)+' · '+
        (item.payment_status==='paid'?'Paid':item.payment_status==='pending'?'Payment pending':'Not paid');
      const note=document.createElement('p');
      const customForCase=customRequests.filter(x=>x.case_id===item.id);
      const removed=tasks.filter(t=>t.status==='verified_removed').length+
        customForCase.filter(x=>x.status==='verified_removed').length;
      const submitted=tasks.filter(t=>t.status==='sent').length+
        customForCase.filter(x=>x.status==='submitted').length;
      const needsYou=tasks.filter(t=>t.status==='customer_action').length+
        customForCase.filter(x=>x.status==='needs_customer').length;
      note.textContent='Status: '+item.status+' · '+(tasks.length+customForCase.length)+' requests · '+
        submitted+' submitted · '+removed+' verified removed'+(needsYou?' · '+needsYou+' need your action':'');
      card.append(head,note);
      if(checkoutReady && item.payment_status!=='paid' && authRow && !authRow.revoked_at){
        const pay=makeAction('Pay $25 Securely','listing-confirm',async()=>{
          pay.disabled=true;pay.textContent='Opening secure checkout…';
          if(feedback)feedback.textContent='';
          try{
            const {data,error}=await supabase.functions.invoke('case-checkout',{
              method:'POST',body:{case_id:item.id}
            });
            if(error || !data?.checkout_url){
              let reason='Secure checkout is not currently available.';
              try{const payload=await error?.context?.json();if(payload?.error)reason=payload.error;}catch{}
              throw new Error(reason);
            }
            const url=new URL(data.checkout_url);
            if(url.protocol!=='https:'||url.hostname!=='checkout.stripe.com')
              throw new Error('Unexpected checkout destination.');
            window.location.assign(url.href);
          }catch(error){
            if(feedback)feedback.textContent=error.message||'Unable to open checkout.';
            pay.disabled=false;pay.textContent='Pay $25 Securely';
          }
        });
        card.append(pay);
      } else if(item.payment_status!=='paid' && !checkoutReady) {
        const coming=document.createElement('small');
        coming.textContent='Secure checkout is not configured yet.';
        card.append(coming);
      }
      if(authRow && !authRow.revoked_at){
        const revoke=makeAction('Revoke authorization','listing-secondary',async()=>{
          if(!window.confirm('Revoke this authorization? Future managed requests under this authorization must stop.'))return;
          revoke.disabled=true;
          const {error}=await withTimeout(supabase.from('customer_authorizations')
            .update({revoked_at:new Date().toISOString()}).eq('id',authRow.id).eq('user_id',user.id));
          if(error){if(feedback)feedback.textContent='Could not revoke authorization.';revoke.disabled=false;}
          else window.location.reload();
        });
        card.append(revoke);
      } else if(authRow?.revoked_at) {
        const rev=document.createElement('small');rev.textContent='Authorization revoked';card.append(rev);
      }
      const ul=document.createElement('div');ul.className='managed-case-sites';
      for(const siteTask of tasks){
        const line=document.createElement('div');line.className='managed-case-site';
        const name=document.createElement('span');name.textContent=sites.find(x=>x.slug===siteTask.site_slug)?.name||siteTask.site_slug;
        const badge=document.createElement('span');badge.className='app-pill';
        const sent=correspondence.find(c=>c.case_id===item.id&&c.site_slug===siteTask.site_slug);
        badge.textContent=sent?.delivery_status==='submitted'?'Submitted':siteTask.status.replaceAll('_',' ');
        const reminder=followups.find(x=>x.case_id===item.id && x.site_slug===siteTask.site_slug);
        if(reminder?.status==='scheduled'&&sent?.delivery_status==='submitted'){
          badge.title='Scheduled follow-up review: '+formatDate(reminder.due_at);
        }
        line.append(name,badge);ul.append(line);
      }
      card.append(ul);list.append(card);
    }
    if(!cases.length)list.textContent='No managed cases yet.';
  }
  appText('custom-link-count',String(customRequests.length)+'/10');
  const customList=document.getElementById('custom-removal-list');
  if(customList){
    customList.replaceChildren();
    for(const request of customRequests){
      const line=document.createElement('div');line.className='managed-case-site';
      const info=document.createElement('span');
      const name=document.createElement('strong');name.textContent=request.site_name;
      const link=document.createElement('span');link.textContent=' · '+new URL(request.listing_url).hostname;
      info.append(name,link);
      const state=document.createElement('span');state.className='app-pill';
      state.textContent=request.status.replaceAll('_',' ');
      const reminder=customFollowups.find(f=>f.request_id===request.id);
      if(reminder?.status==='scheduled')state.title='Follow-up review scheduled for '+formatDate(reminder.due_at);
      line.append(info,state);customList.append(line);
    }
    if(!customRequests.length)customList.textContent='No custom links submitted.';
  }
  const customForm=document.getElementById('custom-removal-form');
  const customCase=document.getElementById('custom-case-select');
  const customFeedback=document.getElementById('custom-removal-feedback');
  if(customForm&&customCase){
    const eligibleCases=cases.filter(c=>c.payment_status==='paid'&&['paid','active'].includes(c.status)
      &&!authorizations.find(a=>a.id===c.authorization_id)?.revoked_at);
    // Do not show custom removal submission to new visitors with no paid case.
    // Existing customers retain visibility of their previously submitted links.
    const customPanel=document.getElementById('managed-custom-removals');
    if(customPanel)customPanel.hidden=!eligibleCases.length&&!customRequests.length;
    customCase.replaceChildren();
    for(const c of eligibleCases){
      const opt=document.createElement('option');opt.value=c.id;
      opt.textContent='Case '+c.id.slice(0,8).toUpperCase();customCase.append(opt);
    }
    customForm.hidden=!eligibleCases.length;
    if(!eligibleCases.length && customFeedback)customFeedback.textContent='Custom links are available with an active paid removal case.';
    customForm.addEventListener('submit',async event=>{
      event.preventDefault();
      const button=document.getElementById('custom-submit');button.disabled=true;
      if(customFeedback)customFeedback.textContent='Adding your link…';
      const link=document.getElementById('custom-listing-url').value.trim();
      let u;
      try{
        u=new URL(link);
        if(u.protocol!=='https:'||!u.hostname.includes('.')||u.username||u.password||u.hash)
          throw Error('invalid');
      }catch{
        if(customFeedback)customFeedback.textContent='Enter a public HTTPS listing URL without credentials or fragments.';
        button.disabled=false;return;
      }
      try{
        const {error}=await withTimeout(supabase.rpc('submit_custom_removal_link',{
          p_case_id:customCase.value,
          p_listing_url:u.href,
          p_site_name:document.getElementById('custom-site-name').value.trim(),
          p_customer_note:document.getElementById('custom-link-note').value.trim()||null
        }));
        if(error)throw error;
        if(customFeedback)customFeedback.textContent='Link received for review. No removal request has been sent yet.';
        window.location.reload();
      }catch(error){
        if(customFeedback)customFeedback.textContent=error.message||'Could not submit this listing.';
        button.disabled=false;
      }
    });
  }
  appText('managed-case-count',String(cases.length));
  const form=document.getElementById('managed-case-form');
  if(!form || form.closest('[hidden]'))return;
  const nameField=document.getElementById('managed-signed-name');
  if(profile?.first_name && profile?.last_name){
    nameField.placeholder='Type '+profile.first_name+' '+profile.last_name;
  }
  const currentOpen=cases.find(c=>c.status==='draft'||c.status==='awaiting_payment');
  if(currentOpen){
    form.hidden=true;
    if(feedback && checkoutMessage!=='success' && checkoutMessage!=='cancelled'){
      feedback.textContent=currentOpen.status==='awaiting_payment'
        ?'Payment is pending. Open your case to view checkout status.'
        :checkoutReady?'Draft ready. Open your case to pay securely.'
        :'Draft created. Checkout has not been connected yet.';
    }
    return;
  }
  if(!profile?.first_name||!profile?.last_name||!profile.consent_to_search){
    const button=document.getElementById('managed-create-case');button.disabled=true;
    if(feedback)feedback.textContent='Complete your profile and enable search authorization before starting a case.';
    return;
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const signed=nameField.value.trim().replace(/\s+/g,' ');
    const expected=(profile.first_name+' '+profile.last_name).trim().replace(/\s+/g,' ');
    if(signed.toLocaleLowerCase()!==expected.toLocaleLowerCase()){
      feedback.textContent='Enter your legal name exactly as shown on your profile.';return;
    }
    if(!document.getElementById('managed-consent').checked)return;
    const button=document.getElementById('managed-create-case');
    button.disabled=true;feedback.textContent='Saving authorization…';
    try{
      const {data:authorization,error:authError}=await withTimeout(supabase.from('customer_authorizations')
        .insert({user_id:user.id,signed_name:signed,consent_text:managedConsentStatement})
        .select('id').single());
      if(authError||!authorization)throw new Error('Unable to save your authorization.');
      const {data:caseRow,error:caseError}=await withTimeout(supabase.from('removal_cases')
        .insert({user_id:user.id,authorization_id:authorization.id})
        .select('id,status').single());
      if(caseError||!caseRow)throw new Error('Authorization saved, but the case could not be created. Please retry.');
      feedback.textContent='Your draft case is ready. No charge or requests have been sent.';
      window.location.reload();
    }catch(err){feedback.textContent=err.message||'Unable to save case.';button.disabled=false;}
  });
}

async function initializeAdminOperations(user) {
  const access=document.getElementById('admin-access-state');
  const {data:role,error:roleError}=await withTimeout(supabase.from('case_administrators').select('user_id').eq('user_id',user.id).maybeSingle());
  const nav=document.getElementById('admin-nav');
  if(role&&!roleError&&nav)nav.hidden=false;
  if(roleError||!role){if(access)access.textContent='Administrator access required.';return;}
  const load=async()=>{
    const {data,error}=await supabase.functions.invoke('case-admin',{method:'POST',body:{action:'list'}});
    if(error||!data){if(access)access.textContent='Could not load administrator queue.';return;}
    if(access)access.hidden=true;
    const root=document.getElementById('admin-dashboard');
    if(root)root.hidden=false;
    const cases=(data.cases||[]).filter(item=>item.status!=='draft'||item.payment_status==='paid');
    const visibleCaseIds=new Set(cases.map(item=>item.id));
    const tasks=(data.tasks||[]).filter(task=>visibleCaseIds.has(task.case_id));
    const people=new Map((data.customers||[]).map(x=>[x.user_id,x])),sourceMap=new Map((data.sites||[]).map(x=>[x.slug,x])),authorizationMap=new Map((data.authorizations||[]).map(x=>[x.id,x])),letterMap=new Map((data.correspondence||[]).map(x=>[x.task_id,x])),channelMap=new Map((data.channels||[]).map(x=>[x.site_slug,x])),followupMap=new Map((data.followups||[]).map(x=>[x.case_id+'|'+x.site_slug,x]));
    // Admin-only procedure library: provider evidence does not imply automated fulfillment.
    const procedurePanel=document.getElementById('admin-procedure-detail');
    const procedureSelect=document.getElementById('admin-procedure-site');
    function procedureCard(slug,channel) {
      const guide=getProviderProcedure(slug);
      const wrapper=document.createElement('div');
      wrapper.className='provider-research-entry';
      const status=document.createElement('p');
      const documented=canRecordManualSubmission(channel);
      status.textContent=documented
        ? 'Provider route documented. Manual processing and customer verification may still be required.'
        : 'No approved submission channel yet. Research this provider before processing a customer request.';
      wrapper.append(status);
      if(guide?.customerStep){
        const warning=document.createElement('p');
        warning.textContent='Customer action: '+guide.customerStep;
        wrapper.append(warning);
      }
      const route=guide?.source || (documented?channel?.submission_url:null);
      if(route) {
        try {
          const u=new URL(route);
          if(u.protocol==='https:'){
            const link=document.createElement('a');
            link.href=u.href;link.target='_blank';link.rel='noopener noreferrer';
            link.textContent='Open provider removal instructions';
            wrapper.append(link);
          }
        } catch {}
      }
      if(guide?.evidence){
        const proof=document.createElement('a');proof.href=guide.evidence;
        proof.target='_blank';proof.rel='noopener noreferrer';proof.textContent='Provider privacy policy';
        wrapper.append(proof);
      }
      const steps=document.createElement('ol');
      const checklist=guide?.steps||[
        'Confirm the customer and exact public listing are correctly matched.',
        'Verify the provider\'s current official form and whether authorized agents may use it.',
        'Identify any customer-only CAPTCHA, email confirmation, identity or consent requirements.',
        'Only after a real permitted submission, save an actual receipt and follow up on the public record.'
      ];
      for(const step of checklist){
        const li=document.createElement('li');li.textContent=step;steps.append(li);
      }
      wrapper.append(steps);
      if(channel?.review_notes){
        const detail=document.createElement('small');
        detail.textContent='Registry notes: '+channel.review_notes;
        wrapper.append(detail);
      }
      return wrapper;
    }
    if(procedurePanel&&procedureSelect){
      procedureSelect.replaceChildren();
      for(const channel of (data.channels||[])){
        const option=document.createElement('option');option.value=channel.site_slug;
        option.textContent=sourceMap.get(channel.site_slug)?.name||
          channel.site_slug.replaceAll('-',' ').replace(/\b\w/g,c=>c.toUpperCase());
        procedureSelect.append(option);
      }
      const update=()=>{
        procedurePanel.replaceChildren();
        if(procedureSelect.value) procedurePanel.append(procedureCard(
          procedureSelect.value,channelMap.get(procedureSelect.value)));
      };
      procedureSelect.addEventListener('change',update);
      update();
    }
    appText('admin-actives',String(cases.filter(x=>x.status==='active').length));
    appText('admin-queue-count',String(tasks.filter(x=>['research_needed','manual_action','customer_action'].includes(x.status)).length));
    appText('admin-task-total',String(tasks.length));
    const customRequests=(data.custom_requests||[]).filter(item=>visibleCaseIds.has(item.case_id));
    const customReminderMap=new Map((data.custom_followups||[]).map(x=>[x.request_id,x]));
    appText('admin-custom-total',String(customRequests.length));
    const customRoot=document.getElementById('admin-custom-list');
    if(customRoot){
      customRoot.replaceChildren();
      for(const item of customRequests){
        const caseRow=cases.find(c=>c.id===item.case_id);
        const revoked=Boolean(caseRow && authorizationMap.get(caseRow.authorization_id)?.revoked_at);
        const entry=document.createElement('div');entry.className='admin-task-entry';
        const heading=document.createElement('strong');heading.textContent=item.site_name+' · Case '+item.case_id.slice(0,8).toUpperCase();
        const detail=document.createElement('small');detail.textContent=item.status.replaceAll('_',' ');
        const reminder=customReminderMap.get(item.id);
        if(reminder?.status==='scheduled')detail.textContent+=' · Follow-up review: '+formatDate(reminder.due_at);
        const url=document.createElement('a');
        url.textContent='Open customer-submitted listing';url.target='_blank';url.rel='noopener noreferrer';
        try{const u=new URL(item.listing_url);if(u.protocol==='https:')url.href=u.href;}catch{}
        const select=document.createElement('select');
        for(const v of ['review_needed','in_review','needs_customer','not_found','unable_to_process','submitted','verified_removed']){
          const opt=document.createElement('option');opt.value=v;opt.textContent=v.replaceAll('_',' ');
          opt.selected=v===item.status;select.append(opt);
        }
        const save=makeAction('Save Status','listing-confirm',async()=>{
          let receipt=null;
          if(select.value==='submitted'){
            receipt=window.prompt('Enter the actual submission confirmation or receipt reference (at least 8 characters).');
            if(receipt===null)return;
          }
          let verification=null;
          if(select.value==='verified_removed'){
            verification=window.prompt('Enter the verification evidence or confirmation that the public listing is no longer available (at least 8 characters).');
            if(verification===null)return;
          }
          save.disabled=true;
          const {data:result,error}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:{action:'update_custom_request',custom_id:item.id,status:select.value,
              submission_reference:receipt,verification_reference:verification}
          });
          if(error||!result?.request){
            detail.textContent='Status update failed. Check paid authorization and evidence.';
            save.disabled=false;return;
          }
          detail.textContent=result.request.status.replaceAll('_',' ');
          if(result.request.status==='verified_removed')save.disabled=true;
        });
        if(!caseRow||caseRow.payment_status!=='paid'||revoked||item.status==='verified_removed')save.disabled=true;
        const controls=document.createElement('div');controls.className='admin-task-controls';
        controls.append(select,save);
        if(reminder?.status==='scheduled'&&new Date(reminder.due_at).getTime()<=Date.now()){
          const review=makeAction('Follow-up Reviewed','listing-secondary',async()=>{
            if(!window.confirm('Mark reviewed only after checking the provider response. No message is sent by this action.'))return;
            review.disabled=true;
            const {data:result,error}=await supabase.functions.invoke('case-admin',{
              method:'POST',body:{action:'review_custom_followup',custom_followup_id:reminder.id}
            });
            if(error||!result?.reminder){review.disabled=false;detail.textContent='Follow-up review failed.';return;}
            detail.textContent='Follow-up reviewed';
          });
          if(!caseRow||caseRow.payment_status!=='paid'||revoked)review.disabled=true;
          controls.append(review);
        }
        if(url.href)entry.append(heading,url,detail,controls);
        else entry.append(heading,detail,controls);
        customRoot.append(entry);
      }
      if(!customRequests.length)customRoot.textContent='No custom requests.';
    }

    displayItems('admin-cases-list',cases,'No customer cases yet.',c=>{
      const person=people.get(c.user_id);
      return buildRow(person?[person.first_name,person.last_name].filter(Boolean).join(' '):'Customer',
        formatDate(c.created_at)+' · '+tasks.filter(t=>t.case_id===c.id).length+' sites · '+c.payment_status+
          (authorizationMap.get(c.authorization_id)?.revoked_at?' · authorization revoked':''),
        c.status);
    });
    const container=document.getElementById('admin-tasks-list');
    if(!container)return;
    container.replaceChildren();
    for(const task of tasks){
      const caseRow=cases.find(c=>c.id===task.case_id);
      const person=people.get(task.user_id);
      const item=document.createElement('div');item.className='admin-task-entry';
      const title=document.createElement('strong');
      const source=sourceMap.get(task.site_slug);
      const customerName=person?[person.first_name,person.last_name].filter(Boolean).join(' '):'Customer';
      title.textContent=customerName+' · '+(source?.name||task.site_slug);
      const revoked=Boolean(caseRow && authorizationMap.get(caseRow.authorization_id)?.revoked_at);
      const paid=caseRow?.payment_status==='paid';
      const letter=letterMap.get(task.id);
      const followup=followupMap.get(task.case_id+'|'+task.site_slug);
      const channel=channelMap.get(task.site_slug);
      const meta=document.createElement('small');meta.textContent=(caseRow?.payment_status||'not_configured')+' · '+task.status+
        (letter?' · '+letter.delivery_status.replaceAll('_',' '):'')+(followup?' · Follow-up '+formatDate(followup.due_at)+' ('+followup.status+')':'')+(revoked?' · authorization revoked':'');
      const row=document.createElement('div');row.className='admin-task-controls';
      const select=document.createElement('select');
      for(const v of ['research_needed','manual_action','ready_to_send','customer_action','unable_to_verify','not_found']){
        const option=document.createElement('option');option.value=v;option.textContent=v.replaceAll('_',' ');option.selected=v===task.status;select.append(option);
      }
      const note=document.createElement('input');note.placeholder='Internal task note';note.maxLength=1500;note.value=task.internal_note||'';
      const save=makeAction('Save','listing-confirm',async()=>{
        save.disabled=true;
        const {data:updated,error}=await supabase.functions.invoke('case-admin',{
          method:'POST',body:{action:'update_task',task_id:task.id,status:select.value,note:note.value}
        });
        save.disabled=false;
        if(error||!updated?.task){meta.textContent='Unable to save task.';return;}
        meta.textContent=(caseRow?.payment_status||'not_configured')+' · '+updated.task.status;
      });
      const draft=makeAction('Copy Prepared Request','listing-secondary',async()=>{
        if(!paid||revoked||!letter){meta.textContent='Prepare and pay for this case before copying correspondence.';return;}
        try{
          await navigator.clipboard.writeText('Subject: '+letter.subject+'\n\n'+letter.body);
          meta.textContent='Draft copied. Submit using the verified provider channel, not an unverified support address.';
        }catch{meta.textContent='Clipboard unavailable. Use a supported browser.';}
      });
      if(channel?.submission_url && channel.accepted_channel==='form'){
        try{
          const u=new URL(channel.submission_url);
          if(u.protocol==='https:'){
            const link=document.createElement('a');link.href=u.href;link.target='_blank';link.rel='noopener noreferrer';
            link.className='app-link-button';link.textContent='Official Removal Form';row.append(link);
          }
        }catch{}
      }
      const record=makeAction(letter?.delivery_status==='submitted'?'Submission Recorded':'Record Manual Submission','listing-confirm',async()=>{
        const receipt=window.prompt('Enter the real submission confirmation, receipt number, or official request reference (minimum 8 characters). Only do this AFTER submitting the request.');
        if(receipt===null)return;
        if(receipt.trim().length<8){meta.textContent='A valid submission confirmation is required.';return;}
        record.disabled=true;
        const {data:outcome,error}=await supabase.functions.invoke('case-admin',{
          method:'POST',body:{action:'record_manual_submission',task_id:task.id,delivery_reference:receipt.trim()}
        });
        if(error||!outcome?.correspondence){meta.textContent='Could not record submission. Check payment and authorization.';record.disabled=false;return;}
        meta.textContent='Manual submission recorded · receipt saved';
        record.textContent='Submission Recorded';
        record.disabled=true;
      });
      if(!paid||revoked||!letter){
        save.disabled=true;draft.disabled=true;record.disabled=true;
      }
      if(letter?.delivery_status==='submitted'||!canRecordManualSubmission(channel))record.disabled=true;
      row.append(select,note,save,draft,record);
      if(followup?.status==='scheduled'&&new Date(followup.due_at).getTime()<=Date.now()){
        const review=makeAction('Mark Follow-up Reviewed','listing-secondary',async()=>{
          if(!window.confirm('Only mark reviewed after you have checked the provider response and recorded any necessary action. Continue?'))return;
          review.disabled=true;
          const {data:result,error}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:{action:'review_followup',reminder_id:followup.id}
          });
          if(error||!result?.reminder){meta.textContent='Could not mark follow-up reviewed.';review.disabled=false;return;}
          review.textContent='Follow-up Reviewed';
          meta.textContent='Follow-up reviewed. No extra message was sent automatically.';
        });
        if(!paid||revoked)review.disabled=true;
        row.append(review);
      }
      item.append(title,meta,row);
      const procedure=document.createElement('details');
      procedure.className='provider-channel-editor';
      const procedureTitle=document.createElement('summary');procedureTitle.textContent='Manual provider procedure';
      procedure.append(procedureTitle,procedureCard(task.site_slug,channel));
      item.append(procedure);
      container.append(item);

    }
    if(!tasks.length)container.textContent='No tasks in queue.';
  };
  const loadProviderResearch=async()=>{
    const root=document.getElementById('admin-provider-results');
    const feedback=document.getElementById('admin-provider-feedback');
    const search=document.getElementById('provider-search');
    const category=document.getElementById('provider-category');
    const filterStatus=document.getElementById('provider-status');
    const channelFilter=document.getElementById('provider-channel');
    const wave=document.getElementById('provider-wave');
    const more=document.getElementById('admin-provider-more');
    if(!root||!feedback||!search||!category||!filterStatus||!channelFilter||!wave||!more)return;
    const {data,error}=await withTimeout(supabase.functions.invoke('case-admin',{
      method:'POST',body:{action:'list_provider_research'}
    }),20000).catch(()=>({data:null,error:true}));
    if(error||!Array.isArray(data?.items)){
      feedback.textContent='Research catalog could not be loaded.';return;
    }
    const items=data.items;
    const people=items.filter(x=>x.source_category==='People Search Site');
    const researchStage=item=>item.channel?.channel_state||'unresearched';
    appText('admin-provider-total',String(people.length));
    for(const priority of [1,2,3,9]){
      appText('provider-wave-'+priority,String(items.filter(x=>Number(x.priority_wave)===priority).length));
    }
    let pageSize=30;
    const statuses=['pending_review','website_verified','removal_channel_verified','inaccessible','not_applicable'];
    const renderRows=()=>{
      const term=search.value.trim().toLowerCase();
      const matches=items.filter(item=>
        (!term||(item.provider_name+' '+item.canonical_hostname).toLowerCase().includes(term))&&
        (!category.value||item.source_category===category.value)&&
        (!wave.value||Number(item.priority_wave)===Number(wave.value))&&
        (!channelFilter.value||researchStage(item)===channelFilter.value)&&
        (!filterStatus.value||item.review_status===filterStatus.value)
      );
      const reviewedPeople=people.filter(x=>x.review_status!=='pending_review').length;
      const researchedPeople=people.filter(x=>researchStage(x)!=='unresearched').length;
      feedback.textContent=matches.length+' entries shown · '+researchedPeople+' of '+people.length+
        ' people-search removal routes researched · '+reviewedPeople+' administratively reviewed. '+
        'Not added to scans.';
      root.replaceChildren();
      for(const item of matches.slice(0,pageSize)){
        const card=document.createElement('div');card.className='provider-research-entry';
        const top=document.createElement('div');top.className='provider-research-title';
        const title=document.createElement('strong');title.textContent=item.provider_name;
        const categoryTag=document.createElement('span');categoryTag.className='app-pill';categoryTag.textContent=item.source_category;
        const waveTag=document.createElement('span');waveTag.className='app-pill';
        const waveNames={1:'Current target',2:'New priority',3:'Research queue',9:'Backlog'};
        waveTag.textContent=waveNames[Number(item.priority_wave)]||'Backlog';
        top.append(title,waveTag,categoryTag);
        if(item.duplicate_of_source_row){
          const duplicate=document.createElement('small');duplicate.textContent='Same domain as source #'+item.duplicate_of_source_row;
          top.append(duplicate);
        }
        const channel=item.channel||null;
        const stateTag=document.createElement('span');
        stateTag.className='app-pill';
        const stateLabels={
          unresearched:'Research needed',
          official_route_documented:'Provider route documented',
          government_reference:'Government reference',
          secondary_lead:'Independent source · check manually',
          manual_verification_needed:'Manual verification',
          not_applicable:'Not applicable'
        };
        stateTag.textContent=stateLabels[researchStage(item)]||'Research needed';
        top.append(stateTag);
        const link=document.createElement('a');
        link.textContent=item.canonical_hostname;
        link.rel='noopener noreferrer';link.target='_blank';
        try{
          const u=new URL(item.website_url);
          if(['http:','https:'].includes(u.protocol))link.href=u.href;
        }catch{}
        const selector=document.createElement('select');selector.setAttribute('aria-label','Review status for '+item.provider_name);
        for(const v of statuses){
          const option=document.createElement('option');
          option.value=v;option.textContent=v.replaceAll('_',' ');
          if(item.review_status===v)option.selected=true;
          selector.append(option);
        }
        const note=document.createElement('textarea');
        note.rows=2;note.maxLength=1200;note.placeholder='Verification evidence or research notes';
        note.value=item.review_notes||'';
        note.setAttribute('aria-label','Review notes for '+item.provider_name);
        const message=document.createElement('small');message.setAttribute('role','status');
        const button=document.createElement('button');button.type='button';
        button.className='listing-secondary';button.textContent='Save review';
        button.addEventListener('click',async()=>{
          const content=note.value.trim();
          if(selector.value!=='pending_review'&&content.length<12){
            message.textContent='Enter at least 12 characters of actual evidence or reasoning.';return;
          }
          button.disabled=true;message.textContent='Saving…';
          const {data:out,error:saveError}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:{action:'review_provider_research',
              provider_row:item.source_row,provider_review_status:selector.value,note:content}
          });
          if(saveError||!out?.item){button.disabled=false;message.textContent='Review could not be saved.';return;}
          item.review_status=out.item.review_status;
          item.review_notes=out.item.review_notes;
          button.disabled=false;message.textContent='Review saved.';
          feedback.textContent=items.filter(x=>x.review_status!=='pending_review').length+' of '+items.length+' reviewed.';
        });
        card.append(top,link);
        if(channel){
          const references=document.createElement('div');references.className='provider-research-references';
          const addReference=(urlText,label)=>{
            try{
              const u=new URL(urlText);
              if(u.protocol!=='https:')return;
              const a=document.createElement('a');
              a.href=u.href;a.textContent=label;a.rel='noopener noreferrer';a.target='_blank';
              references.append(a);
            }catch{}
          };
          addReference(channel.optout_candidate_url,'Opt-out route');
          addReference(channel.evidence_url,'Evidence source');
          if(references.childNodes.length)card.append(references);
          if(channel.customer_verification){
            const action=document.createElement('small');
            action.textContent='Requirements: '+channel.customer_verification;
            card.append(action);
          }
          if(channel.research_notes){
            const details=document.createElement('details');
            const summary=document.createElement('summary');summary.textContent='Research notes';
            const body=document.createElement('p');body.textContent=channel.research_notes;
            details.append(summary,body);card.append(details);
          }
        }
        const editor=document.createElement('details');
        editor.className='provider-channel-editor';
        const editSummary=document.createElement('summary');editSummary.textContent='Record removal route';
        const editorForm=document.createElement('form');editorForm.className='provider-channel-form';
        const addField=(labelText,field)=>{
          const label=document.createElement('label');label.textContent=labelText;
          label.append(field);editorForm.append(label);return field;
        };
        const selectField=(choices,value)=>{
          const sel=document.createElement('select');
          for(const [v,label] of choices){
            const opt=document.createElement('option');
            opt.value=v;opt.textContent=label;
            if(v===value)opt.selected=true;
            sel.append(opt);
          }
          return sel;
        };
        const state=addField('Research stage',selectField([
          ['unresearched','Not researched'],['official_route_documented','Provider route documented'],
          ['government_reference','Government reference'],['secondary_lead','Independent lead'],
          ['manual_verification_needed','Manual verification needed'],['not_applicable','Not applicable']
        ],researchStage(item)));
        const method=addField('Submission method',selectField([
          ['unknown','Unknown'],['web_form','Web form'],['privacy_portal','Privacy portal'],
          ['email','Email'],['phone','Phone'],['mixed','Multiple methods']
        ],channel?.method||'unknown'));
        const basis=addField('Evidence type',selectField([
          ['none','None'],['provider_page','Provider website'],['government_page','Government'],
          ['independent_guide','Independent source'],['provider_correspondence','Provider correspondence']
        ],channel?.evidence_basis||'none'));
        const agent=addField('Authorized agent',selectField([
          ['unknown','Unknown'],['explicit','Explicitly supported'],
          ['needs_customer_confirmation','Customer must confirm'],['not_supported','Not supported']
        ],channel?.agent_support||'unknown'));
        const textField=(value,placeholder,max=1500)=>{
          const inp=document.createElement('input');inp.type='url';
          inp.placeholder=placeholder;inp.maxLength=max;inp.value=value||'';return inp;
        };
        const route=addField('Official opt-out route',textField(channel?.optout_candidate_url,'https://example.com/optout'));
        const proof=addField('Evidence URL',textField(channel?.evidence_url,'https://example.com/privacy'));
        const customerSteps=document.createElement('textarea');customerSteps.rows=2;
        customerSteps.maxLength=700;customerSteps.value=channel?.customer_verification||'';
        addField('Customer verification requirements',customerSteps);
        const researchNotes=document.createElement('textarea');researchNotes.rows=3;
        researchNotes.maxLength=2000;researchNotes.value=channel?.research_notes||'';
        addField('Research notes',researchNotes);
        const editActions=document.createElement('div');
        editActions.className='provider-channel-actions';
        const saveRoute=document.createElement('button');saveRoute.type='submit';
        saveRoute.textContent='Save route evidence';saveRoute.className='listing-secondary';
        const routeFeedback=document.createElement('small');routeFeedback.setAttribute('role','status');
        editActions.append(saveRoute,routeFeedback);
        editorForm.append(editActions);
        editorForm.addEventListener('submit',async event=>{
          event.preventDefault();
          saveRoute.disabled=true;routeFeedback.textContent='Saving…';
          const payload={
            action:'save_provider_channel',provider_row:item.source_row,
            channel_state:state.value,method:method.value,evidence_basis:basis.value,
            agent_support:agent.value,optout_candidate_url:route.value.trim(),
            evidence_url:proof.value.trim(),customer_verification:customerSteps.value.trim(),
            research_notes:researchNotes.value.trim()
          };
          const {data:result,error:saveError}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:payload
          });
          if(saveError||!result?.channel){
            routeFeedback.textContent=result?.error||'Route could not be saved. Check source evidence.';
            saveRoute.disabled=false;return;
          }
          item.channel=result.channel;
          saveRoute.disabled=false;routeFeedback.textContent='Evidence saved.';
          renderRows();
        });
        editor.append(editSummary,editorForm);
        card.append(editor,selector,note,button,message);
        root.append(card);
      }
      more.hidden=matches.length<=pageSize;
    };
    for(const control of [search,category,wave,channelFilter,filterStatus]){
      control.addEventListener(control===search?'input':'change',()=>{
        pageSize=30;renderRows();
      });
    }
    more.addEventListener('click',()=>{pageSize+=30;renderRows();});
    renderRows();
  };

  const loadSubmissionAudit=async()=>{
    const root=document.getElementById('audit-results');
    const feedback=document.getElementById('audit-feedback');
    const search=document.getElementById('audit-search');
    const filter=document.getElementById('audit-filter');
    if(!root||!feedback||!search||!filter)return;
    const {data,error}=await withTimeout(supabase.functions.invoke('case-admin',{
      method:'POST',body:{action:'list_submission_audit'}
    }),20000).catch(()=>({data:null,error:true}));
    if(error||!Array.isArray(data?.items)){
      feedback.textContent='Submission audit unavailable. No provider approval should be inferred.';return;
    }
    const items=data.items;
    const emailLabels={
      accepted_by_provider:'Provider accepts email',
      rejected_by_provider:'Email not accepted',
      candidate_unverified:'Possible email route, unverified',
      unverified:'Email route not confirmed'
    };
    const agentLabels={
      explicitly_supported:'Agent explicitly supported',
      conditional_policy:'Agent allowed conditionally',
      customer_must_complete:'Customer must complete',
      not_supported:'Agent not supported',
      unverified:'Agent status unverified'
    };
    const updateCounts=()=>{
      const statuses=items.map(i=>i.audit?.email_submission_status||'unverified');
      appText('audit-total',String(items.length));
      appText('audit-email-approved',String(statuses.filter(s=>s==='accepted_by_provider').length));
      appText('audit-email-rejected',String(statuses.filter(s=>s==='rejected_by_provider').length));
      appText('audit-email-leads',String(statuses.filter(s=>s==='candidate_unverified').length));
      appText('audit-agent-policy',String(items.filter(i=>['explicitly_supported','conditional_policy'].includes(i.audit?.authorized_agent_status)).length));
    };
    const optionControl=(choices,value)=>{
      const control=document.createElement('select');
      for(const [key,title] of choices){
        const option=document.createElement('option');option.value=key;option.textContent=title;
        if(key===value)option.selected=true;
        control.append(option);
      }
      return control;
    };
    const controlField=(form,name,control)=>{
      const label=document.createElement('label');
      label.textContent=name;
      label.append(control);form.append(label);
      return control;
    };
    const render=()=>{
      const term=search.value.trim().toLowerCase();
      const matches=items.filter(item=>
        (!term||(item.name+' '+item.site_slug).toLowerCase().includes(term))&&
        (!filter.value||(item.audit?.email_submission_status||'unverified')===filter.value));
      feedback.textContent=matches.length+' providers shown. Research status is separate from permission to deliver customer requests.';
      root.replaceChildren();
      for(const item of matches){
        const audit=item.audit||{};
        const details=document.createElement('details');
        details.className='provider-channel-editor';
        const summary=document.createElement('summary');
        const describe=()=>item.name+' · '+(emailLabels[item.audit?.email_submission_status]||emailLabels.unverified)+
          ' · '+(agentLabels[item.audit?.authorized_agent_status]||agentLabels.unverified);
        summary.textContent=describe();
        const form=document.createElement('form');
        form.className='provider-channel-form';
        const status=controlField(form,'Email submission status',
          optionControl(Object.entries(emailLabels),audit.email_submission_status||'unverified'));
        const agent=controlField(form,'Authorized agent status',
          optionControl(Object.entries(agentLabels),audit.authorized_agent_status||'unverified'));
        const actions=[
          ['unknown','Unknown'],['email_confirmation','Customer email confirmation'],
          ['phone_verification','Customer phone verification'],
          ['captcha_or_form','CAPTCHA or manual form'],
          ['customer_form','Customer-facing form']
        ];
        const customer=controlField(form,'Customer participation',optionControl(actions,audit.customer_action||'unknown'));
        const candidate=document.createElement('input');
        candidate.type='email';candidate.autocomplete='off';candidate.maxLength=254;
        candidate.placeholder='Only enter a provider-published address';
        candidate.value=audit.candidate_email||'';
        controlField(form,'Provider email (candidate until verified)',candidate);
        const evidence=document.createElement('input');evidence.type='url';evidence.maxLength=1500;
        evidence.placeholder='https://provider.example/privacy';
        evidence.value=audit.evidence_url||'';
        controlField(form,'Evidence URL',evidence);
        const sources=[
          ['none','No evidence yet'],['provider_policy','Provider policy or removal page'],
          ['provider_correspondence','Provider reply'],['independent_guide','Third-party research'],
          ['government_reference','Government source']
        ];
        const basis=controlField(form,'Evidence class',
          optionControl(sources,audit.evidence_type||'none'));
        const notes=document.createElement('textarea');notes.rows=3;notes.maxLength=2000;
        notes.value=audit.review_notes||'';
        controlField(form,'Audit notes and authorization limits',notes);
        const channel=document.createElement('p');channel.className='app-hint';
        channel.textContent='Registered channel: '+item.accepted_channel+
          '. Automated delivery: '+(item.automated_delivery_approved?'enabled':'disabled')+
          '. This audit cannot change the delivery setting.';
        form.prepend(channel);
        const sourceLink=audit.evidence_url;
        if(sourceLink){
          try{
            const url=new URL(sourceLink);
            if(url.protocol==='https:'){
              const link=document.createElement('a');link.href=url.href;
              link.target='_blank';link.rel='noopener noreferrer';
              link.textContent='Open research evidence';
              form.prepend(link);
            }
          }catch{}
        }
        const button=document.createElement('button');button.type='submit';
        button.className='listing-secondary';button.textContent='Save audit';
        const result=document.createElement('small');result.setAttribute('role','status');
        form.append(button,result);
        const inquiry=document.createElement('button');
        inquiry.type='button';inquiry.className='listing-secondary';
        inquiry.textContent='Copy provider policy inquiry';
        inquiry.addEventListener('click',async()=>{
          const text='Subject: Confirmation of authorized-agent privacy removal process - '+item.name+
            '\n\nHello,\n\nPrivacyducks assists individuals with privacy and public-listing removal requests. We are researching your current process and are NOT submitting a consumer request with this inquiry.\n\n'+
            '1. Do you accept public listing suppression or opt-out requests from an authorized agent with the person\'s signed permission?\n'+
            '2. Do you accept requests by email? If yes, which verified address and required subject should an agent use?\n'+
            '3. If not by email, what is the official opt-out form or privacy portal?\n'+
            '4. What documents, profile URLs, email/phone confirmations or other first-party actions are required?\n'+
            '5. Does the request suppress the public listing, or only opt out of sale/sharing?\n\n'+
            'Please share a link to the current policy or documented submission instructions. No personal information is included in this message.\n\nThank you,\nPrivacyducks';
          try{
            await navigator.clipboard.writeText(text);
            result.textContent='Policy inquiry copied. Confirm the provider contact before sending; no request was submitted.';
          }catch{result.textContent='Clipboard unavailable in this browser.';}
        });
        form.append(inquiry);
        form.addEventListener('submit',async event=>{
          event.preventDefault();
          button.disabled=true;result.textContent='Saving…';
          const payload={
            action:'save_submission_audit',site_slug:item.site_slug,
            email_submission_status:status.value,authorized_agent_status:agent.value,
            customer_action:customer.value,candidate_email:candidate.value.trim(),
            evidence_url:evidence.value.trim(),evidence_type:basis.value,
            review_notes:notes.value.trim()
          };
          const {data:updated,error:saveError}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:payload
          });
          if(saveError||!updated?.audit){
            result.textContent=updated?.error||'Unable to save research audit.';
            button.disabled=false;return;
          }
          item.audit=updated.audit;
          summary.textContent=describe();
          updateCounts();
          result.textContent='Audit saved. Customer coverage and automatic submission remain unchanged.';
          button.disabled=false;
        });
        details.append(summary,form);
        details.addEventListener('toggle',()=>{
          if(!details.open)return;
          for(const other of root.querySelectorAll('details')){
            if(other!==details)other.open=false;
          }
        });
        root.append(details);
      }
    };
    search.addEventListener('input',render);
    filter.addEventListener('change',render);
    updateCounts();render();
  };
  await Promise.all([load(),loadProviderResearch(),loadSubmissionAudit()]);
}

try {
  const { data: { user }, error } = await withTimeout(auth.getUser());
  if (page !== 'home' && page !== 'why' && page !== 'faq' && page !== 'profile' && !appPageNames.has(page)) {
    // Supabase dispatches callback auth events on the next task.
    if (page === 'signin' && callback.searchParams.has('code')) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (!recoveryUserId && ((callback.searchParams.has('code') && !user) || confirmationFailed)) {
      window.history.replaceState(null, '', signIn.href);
      status.textContent = 'We couldn’t verify this link. Open it in the same browser, or request a new link.';
    } else if (user && !recoveryUserId) {
      go(home);
    }
  } else if ((page === 'home' || page === 'why' || page === 'faq') && !user) {
    // The homepage is public. Visitors may browse and use the account card without a session.
  } else if (!user && (!error || error.name === 'AuthSessionMissingError' || error.status === 401 || error.status === 403)) {
    go(signIn);
  } else if (!user) {
    const authFeedback = status || document.querySelector('#app-status');
    if (authFeedback) authFeedback.textContent = 'We couldn’t verify your session. Refresh to try again.';
  } else {
    if (page === 'home' || page === 'why' || page === 'faq') {
      const card = document.getElementById('home-auth-card');
      const signedIn = document.getElementById('home-signedin-card');
      if (card) card.hidden = true;
      if (signedIn) signedIn.hidden = false;
      document.querySelectorAll('[data-auth-only]').forEach(node => { node.hidden = false; });
      document.querySelectorAll('[data-guest-only]').forEach(node => { node.hidden = true; });
    }
    // Attach logout immediately, even if the page's account data takes time to load.
    const button = document.querySelector('#signout');
    const authFeedback = document.querySelector('#status') || document.querySelector('#app-status');
    if (button) {
      button.hidden = false;
      button.addEventListener('click', async () => {
        if (button.disabled) return;
        button.disabled = true;
        button.textContent = 'Signing out…';
        if (authFeedback) authFeedback.textContent = '';
        try {
          const { error: signOutError } = await withTimeout(auth.signOut({ scope: 'local' }));
          if (signOutError) throw signOutError;
          go(home);
        } catch {
          if (authFeedback) authFeedback.textContent = 'We couldn’t sign you out. Try again.';
          button.disabled = false;
          button.textContent = 'Log Out';
        }
      });
    }
    if (page === 'profile') await initializeProfile(user);
    if (page === 'managed') await initializeManagedCases(user);
    else if (page === 'admin') await initializeAdminOperations(user);
    else if (appPageNames.has(page)) await initializeCustomerApp(user);
    if(page !== 'admin'){
      const nav=document.getElementById('admin-nav');
      if(nav) {
        supabase.from('case_administrators').select('user_id').eq('user_id',user.id).maybeSingle()
          .then(({data})=>{if(data)nav.hidden=false;}).catch(()=>{});
      }
    }
    window.addEventListener('pageshow', event => {
      if (event.persisted) window.location.reload();
    });
  }
} catch {
  const authFeedback = status || document.querySelector('#app-status');
  if (authFeedback) authFeedback.textContent = 'Authentication is temporarily unavailable. Refresh to try again.';
}
+(item.price_cents/100).toFixed(2)+' · Status: '+item.status+' · '+(item.payment_status==='paid'?(tasks.length+customForCase.length)+' provider tasks · ':'')+
        submitted+' submitted · '+removed+' verified removed'+(needsYou?' · '+needsYou+' need your action':'');
      card.append(head,note);
      if(checkoutReady && item.payment_status!=='paid' && authRow && !authRow.revoked_at){
        const pay=makeAction('Pay $25 Securely','listing-confirm',async()=>{
          pay.disabled=true;pay.textContent='Opening secure checkout…';
          if(feedback)feedback.textContent='';
          try{
            const {data,error}=await supabase.functions.invoke('case-checkout',{
              method:'POST',body:{case_id:item.id}
            });
            if(error || !data?.checkout_url){
              let reason='Secure checkout is not currently available.';
              try{const payload=await error?.context?.json();if(payload?.error)reason=payload.error;}catch{}
              throw new Error(reason);
            }
            const url=new URL(data.checkout_url);
            if(url.protocol!=='https:'||url.hostname!=='checkout.stripe.com')
              throw new Error('Unexpected checkout destination.');
            window.location.assign(url.href);
          }catch(error){
            if(feedback)feedback.textContent=error.message||'Unable to open checkout.';
            pay.disabled=false;pay.textContent='Pay $25 Securely';
          }
        });
        card.append(pay);
      } else if(item.payment_status!=='paid' && !checkoutReady) {
        const coming=document.createElement('small');
        coming.textContent='Secure checkout is not configured yet.';
        card.append(coming);
      }
      if(authRow && !authRow.revoked_at){
        const revoke=makeAction('Revoke authorization','listing-secondary',async()=>{
          if(!window.confirm('Revoke this authorization? Future managed requests under this authorization must stop.'))return;
          revoke.disabled=true;
          const {error}=await withTimeout(supabase.from('customer_authorizations')
            .update({revoked_at:new Date().toISOString()}).eq('id',authRow.id).eq('user_id',user.id));
          if(error){if(feedback)feedback.textContent='Could not revoke authorization.';revoke.disabled=false;}
          else window.location.reload();
        });
        card.append(revoke);
      } else if(authRow?.revoked_at) {
        const rev=document.createElement('small');rev.textContent='Authorization revoked';card.append(rev);
      }
      const ul=document.createElement('div');ul.className='managed-case-sites';
      for(const siteTask of tasks){
        const line=document.createElement('div');line.className='managed-case-site';
        const name=document.createElement('span');name.textContent=sites.find(x=>x.slug===siteTask.site_slug)?.name||siteTask.site_slug;
        const badge=document.createElement('span');badge.className='app-pill';
        const sent=correspondence.find(c=>c.case_id===item.id&&c.site_slug===siteTask.site_slug);
        badge.textContent=sent?.delivery_status==='submitted'?'Submitted':siteTask.status.replaceAll('_',' ');
        const reminder=followups.find(x=>x.case_id===item.id && x.site_slug===siteTask.site_slug);
        if(reminder?.status==='scheduled'&&sent?.delivery_status==='submitted'){
          badge.title='Scheduled follow-up review: '+formatDate(reminder.due_at);
        }
        line.append(name,badge);ul.append(line);
      }
      card.append(ul);list.append(card);
    }
    if(!cases.length)list.textContent='No managed cases yet.';
  }
  appText('custom-link-count',String(customRequests.length)+'/10');
  const customList=document.getElementById('custom-removal-list');
  if(customList){
    customList.replaceChildren();
    for(const request of customRequests){
      const line=document.createElement('div');line.className='managed-case-site';
      const info=document.createElement('span');
      const name=document.createElement('strong');name.textContent=request.site_name;
      const link=document.createElement('span');link.textContent=' · '+new URL(request.listing_url).hostname;
      info.append(name,link);
      const state=document.createElement('span');state.className='app-pill';
      state.textContent=request.status.replaceAll('_',' ');
      const reminder=customFollowups.find(f=>f.request_id===request.id);
      if(reminder?.status==='scheduled')state.title='Follow-up review scheduled for '+formatDate(reminder.due_at);
      line.append(info,state);customList.append(line);
    }
    if(!customRequests.length)customList.textContent='No custom links submitted.';
  }
  const customForm=document.getElementById('custom-removal-form');
  const customCase=document.getElementById('custom-case-select');
  const customFeedback=document.getElementById('custom-removal-feedback');
  if(customForm&&customCase){
    const eligibleCases=cases.filter(c=>c.payment_status==='paid'&&['paid','active'].includes(c.status)
      &&!authorizations.find(a=>a.id===c.authorization_id)?.revoked_at);
    // Do not show custom removal submission to new visitors with no paid case.
    // Existing customers retain visibility of their previously submitted links.
    const customPanel=document.getElementById('managed-custom-removals');
    if(customPanel)customPanel.hidden=!eligibleCases.length&&!customRequests.length;
    customCase.replaceChildren();
    for(const c of eligibleCases){
      const opt=document.createElement('option');opt.value=c.id;
      opt.textContent='Case '+c.id.slice(0,8).toUpperCase();customCase.append(opt);
    }
    customForm.hidden=!eligibleCases.length;
    if(!eligibleCases.length && customFeedback)customFeedback.textContent='Custom links are available with an active paid removal case.';
    customForm.addEventListener('submit',async event=>{
      event.preventDefault();
      const button=document.getElementById('custom-submit');button.disabled=true;
      if(customFeedback)customFeedback.textContent='Adding your link…';
      const link=document.getElementById('custom-listing-url').value.trim();
      let u;
      try{
        u=new URL(link);
        if(u.protocol!=='https:'||!u.hostname.includes('.')||u.username||u.password||u.hash)
          throw Error('invalid');
      }catch{
        if(customFeedback)customFeedback.textContent='Enter a public HTTPS listing URL without credentials or fragments.';
        button.disabled=false;return;
      }
      try{
        const {error}=await withTimeout(supabase.rpc('submit_custom_removal_link',{
          p_case_id:customCase.value,
          p_listing_url:u.href,
          p_site_name:document.getElementById('custom-site-name').value.trim(),
          p_customer_note:document.getElementById('custom-link-note').value.trim()||null
        }));
        if(error)throw error;
        if(customFeedback)customFeedback.textContent='Link received for review. No removal request has been sent yet.';
        window.location.reload();
      }catch(error){
        if(customFeedback)customFeedback.textContent=error.message||'Could not submit this listing.';
        button.disabled=false;
      }
    });
  }
  appText('managed-case-count',String(cases.length));
  const form=document.getElementById('managed-case-form');
  if(!form || form.closest('[hidden]'))return;
  const nameField=document.getElementById('managed-signed-name');
  if(profile?.first_name && profile?.last_name){
    nameField.placeholder='Type '+profile.first_name+' '+profile.last_name;
  }
  const currentOpen=cases.find(c=>c.status==='draft'||c.status==='awaiting_payment');
  if(currentOpen){
    form.hidden=true;
    if(feedback && checkoutMessage!=='success' && checkoutMessage!=='cancelled'){
      feedback.textContent=currentOpen.status==='awaiting_payment'
        ?'Payment is pending. Open your case to view checkout status.'
        :checkoutReady?'Draft ready. Open your case to pay securely.'
        :'Draft created. Checkout has not been connected yet.';
    }
    return;
  }
  if(!profile?.first_name||!profile?.last_name||!profile.consent_to_search){
    const button=document.getElementById('managed-create-case');button.disabled=true;
    if(feedback)feedback.textContent='Complete your profile and enable search authorization before starting a case.';
    return;
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const signed=nameField.value.trim().replace(/\s+/g,' ');
    const expected=(profile.first_name+' '+profile.last_name).trim().replace(/\s+/g,' ');
    if(signed.toLocaleLowerCase()!==expected.toLocaleLowerCase()){
      feedback.textContent='Enter your legal name exactly as shown on your profile.';return;
    }
    if(!document.getElementById('managed-consent').checked)return;
    const button=document.getElementById('managed-create-case');
    button.disabled=true;feedback.textContent='Saving authorization…';
    try{
      const {data:authorization,error:authError}=await withTimeout(supabase.from('customer_authorizations')
        .insert({user_id:user.id,signed_name:signed,consent_text:managedConsentStatement})
        .select('id').single());
      if(authError||!authorization)throw new Error('Unable to save your authorization.');
      const {data:caseRow,error:caseError}=await withTimeout(supabase.from('removal_cases')
        .insert({user_id:user.id,authorization_id:authorization.id})
        .select('id,status').single());
      if(caseError||!caseRow)throw new Error('Authorization saved, but the case could not be created. Please retry.');
      feedback.textContent='Your draft case is ready. No charge or requests have been sent.';
      window.location.reload();
    }catch(err){feedback.textContent=err.message||'Unable to save case.';button.disabled=false;}
  });
}

async function initializeAdminOperations(user) {
  const access=document.getElementById('admin-access-state');
  const {data:role,error:roleError}=await withTimeout(supabase.from('case_administrators').select('user_id').eq('user_id',user.id).maybeSingle());
  const nav=document.getElementById('admin-nav');
  if(role&&!roleError&&nav)nav.hidden=false;
  if(roleError||!role){if(access)access.textContent='Administrator access required.';return;}
  const load=async()=>{
    const {data,error}=await supabase.functions.invoke('case-admin',{method:'POST',body:{action:'list'}});
    if(error||!data){if(access)access.textContent='Could not load administrator queue.';return;}
    if(access)access.hidden=true;
    const root=document.getElementById('admin-dashboard');
    if(root)root.hidden=false;
    const cases=(data.cases||[]).filter(item=>item.status!=='draft'||item.payment_status==='paid');
    const visibleCaseIds=new Set(cases.map(item=>item.id));
    const tasks=(data.tasks||[]).filter(task=>visibleCaseIds.has(task.case_id));
    const people=new Map((data.customers||[]).map(x=>[x.user_id,x])),sourceMap=new Map((data.sites||[]).map(x=>[x.slug,x])),authorizationMap=new Map((data.authorizations||[]).map(x=>[x.id,x])),letterMap=new Map((data.correspondence||[]).map(x=>[x.task_id,x])),channelMap=new Map((data.channels||[]).map(x=>[x.site_slug,x])),followupMap=new Map((data.followups||[]).map(x=>[x.case_id+'|'+x.site_slug,x]));
    // Admin-only procedure library: provider evidence does not imply automated fulfillment.
    const procedurePanel=document.getElementById('admin-procedure-detail');
    const procedureSelect=document.getElementById('admin-procedure-site');
    function procedureCard(slug,channel) {
      const guide=getProviderProcedure(slug);
      const wrapper=document.createElement('div');
      wrapper.className='provider-research-entry';
      const status=document.createElement('p');
      const documented=canRecordManualSubmission(channel);
      status.textContent=documented
        ? 'Provider route documented. Manual processing and customer verification may still be required.'
        : 'No approved submission channel yet. Research this provider before processing a customer request.';
      wrapper.append(status);
      if(guide?.customerStep){
        const warning=document.createElement('p');
        warning.textContent='Customer action: '+guide.customerStep;
        wrapper.append(warning);
      }
      const route=guide?.source || (documented?channel?.submission_url:null);
      if(route) {
        try {
          const u=new URL(route);
          if(u.protocol==='https:'){
            const link=document.createElement('a');
            link.href=u.href;link.target='_blank';link.rel='noopener noreferrer';
            link.textContent='Open provider removal instructions';
            wrapper.append(link);
          }
        } catch {}
      }
      if(guide?.evidence){
        const proof=document.createElement('a');proof.href=guide.evidence;
        proof.target='_blank';proof.rel='noopener noreferrer';proof.textContent='Provider privacy policy';
        wrapper.append(proof);
      }
      const steps=document.createElement('ol');
      const checklist=guide?.steps||[
        'Confirm the customer and exact public listing are correctly matched.',
        'Verify the provider\'s current official form and whether authorized agents may use it.',
        'Identify any customer-only CAPTCHA, email confirmation, identity or consent requirements.',
        'Only after a real permitted submission, save an actual receipt and follow up on the public record.'
      ];
      for(const step of checklist){
        const li=document.createElement('li');li.textContent=step;steps.append(li);
      }
      wrapper.append(steps);
      if(channel?.review_notes){
        const detail=document.createElement('small');
        detail.textContent='Registry notes: '+channel.review_notes;
        wrapper.append(detail);
      }
      return wrapper;
    }
    if(procedurePanel&&procedureSelect){
      procedureSelect.replaceChildren();
      for(const channel of (data.channels||[])){
        const option=document.createElement('option');option.value=channel.site_slug;
        option.textContent=sourceMap.get(channel.site_slug)?.name||
          channel.site_slug.replaceAll('-',' ').replace(/\b\w/g,c=>c.toUpperCase());
        procedureSelect.append(option);
      }
      const update=()=>{
        procedurePanel.replaceChildren();
        if(procedureSelect.value) procedurePanel.append(procedureCard(
          procedureSelect.value,channelMap.get(procedureSelect.value)));
      };
      procedureSelect.addEventListener('change',update);
      update();
    }
    appText('admin-actives',String(cases.filter(x=>x.status==='active').length));
    appText('admin-queue-count',String(tasks.filter(x=>['research_needed','manual_action','customer_action'].includes(x.status)).length));
    appText('admin-task-total',String(tasks.length));
    const customRequests=(data.custom_requests||[]).filter(item=>visibleCaseIds.has(item.case_id));
    const customReminderMap=new Map((data.custom_followups||[]).map(x=>[x.request_id,x]));
    appText('admin-custom-total',String(customRequests.length));
    const customRoot=document.getElementById('admin-custom-list');
    if(customRoot){
      customRoot.replaceChildren();
      for(const item of customRequests){
        const caseRow=cases.find(c=>c.id===item.case_id);
        const revoked=Boolean(caseRow && authorizationMap.get(caseRow.authorization_id)?.revoked_at);
        const entry=document.createElement('div');entry.className='admin-task-entry';
        const heading=document.createElement('strong');heading.textContent=item.site_name+' · Case '+item.case_id.slice(0,8).toUpperCase();
        const detail=document.createElement('small');detail.textContent=item.status.replaceAll('_',' ');
        const reminder=customReminderMap.get(item.id);
        if(reminder?.status==='scheduled')detail.textContent+=' · Follow-up review: '+formatDate(reminder.due_at);
        const url=document.createElement('a');
        url.textContent='Open customer-submitted listing';url.target='_blank';url.rel='noopener noreferrer';
        try{const u=new URL(item.listing_url);if(u.protocol==='https:')url.href=u.href;}catch{}
        const select=document.createElement('select');
        for(const v of ['review_needed','in_review','needs_customer','not_found','unable_to_process','submitted','verified_removed']){
          const opt=document.createElement('option');opt.value=v;opt.textContent=v.replaceAll('_',' ');
          opt.selected=v===item.status;select.append(opt);
        }
        const save=makeAction('Save Status','listing-confirm',async()=>{
          let receipt=null;
          if(select.value==='submitted'){
            receipt=window.prompt('Enter the actual submission confirmation or receipt reference (at least 8 characters).');
            if(receipt===null)return;
          }
          let verification=null;
          if(select.value==='verified_removed'){
            verification=window.prompt('Enter the verification evidence or confirmation that the public listing is no longer available (at least 8 characters).');
            if(verification===null)return;
          }
          save.disabled=true;
          const {data:result,error}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:{action:'update_custom_request',custom_id:item.id,status:select.value,
              submission_reference:receipt,verification_reference:verification}
          });
          if(error||!result?.request){
            detail.textContent='Status update failed. Check paid authorization and evidence.';
            save.disabled=false;return;
          }
          detail.textContent=result.request.status.replaceAll('_',' ');
          if(result.request.status==='verified_removed')save.disabled=true;
        });
        if(!caseRow||caseRow.payment_status!=='paid'||revoked||item.status==='verified_removed')save.disabled=true;
        const controls=document.createElement('div');controls.className='admin-task-controls';
        controls.append(select,save);
        if(reminder?.status==='scheduled'&&new Date(reminder.due_at).getTime()<=Date.now()){
          const review=makeAction('Follow-up Reviewed','listing-secondary',async()=>{
            if(!window.confirm('Mark reviewed only after checking the provider response. No message is sent by this action.'))return;
            review.disabled=true;
            const {data:result,error}=await supabase.functions.invoke('case-admin',{
              method:'POST',body:{action:'review_custom_followup',custom_followup_id:reminder.id}
            });
            if(error||!result?.reminder){review.disabled=false;detail.textContent='Follow-up review failed.';return;}
            detail.textContent='Follow-up reviewed';
          });
          if(!caseRow||caseRow.payment_status!=='paid'||revoked)review.disabled=true;
          controls.append(review);
        }
        if(url.href)entry.append(heading,url,detail,controls);
        else entry.append(heading,detail,controls);
        customRoot.append(entry);
      }
      if(!customRequests.length)customRoot.textContent='No custom requests.';
    }

    displayItems('admin-cases-list',cases,'No customer cases yet.',c=>{
      const person=people.get(c.user_id);
      return buildRow(person?[person.first_name,person.last_name].filter(Boolean).join(' '):'Customer',
        formatDate(c.created_at)+' · '+tasks.filter(t=>t.case_id===c.id).length+' sites · '+c.payment_status+
          (authorizationMap.get(c.authorization_id)?.revoked_at?' · authorization revoked':''),
        c.status);
    });
    const container=document.getElementById('admin-tasks-list');
    if(!container)return;
    container.replaceChildren();
    for(const task of tasks){
      const caseRow=cases.find(c=>c.id===task.case_id);
      const person=people.get(task.user_id);
      const item=document.createElement('div');item.className='admin-task-entry';
      const title=document.createElement('strong');
      const source=sourceMap.get(task.site_slug);
      const customerName=person?[person.first_name,person.last_name].filter(Boolean).join(' '):'Customer';
      title.textContent=customerName+' · '+(source?.name||task.site_slug);
      const revoked=Boolean(caseRow && authorizationMap.get(caseRow.authorization_id)?.revoked_at);
      const paid=caseRow?.payment_status==='paid';
      const letter=letterMap.get(task.id);
      const followup=followupMap.get(task.case_id+'|'+task.site_slug);
      const channel=channelMap.get(task.site_slug);
      const meta=document.createElement('small');meta.textContent=(caseRow?.payment_status||'not_configured')+' · '+task.status+
        (letter?' · '+letter.delivery_status.replaceAll('_',' '):'')+(followup?' · Follow-up '+formatDate(followup.due_at)+' ('+followup.status+')':'')+(revoked?' · authorization revoked':'');
      const row=document.createElement('div');row.className='admin-task-controls';
      const select=document.createElement('select');
      for(const v of ['research_needed','manual_action','ready_to_send','customer_action','unable_to_verify','not_found']){
        const option=document.createElement('option');option.value=v;option.textContent=v.replaceAll('_',' ');option.selected=v===task.status;select.append(option);
      }
      const note=document.createElement('input');note.placeholder='Internal task note';note.maxLength=1500;note.value=task.internal_note||'';
      const save=makeAction('Save','listing-confirm',async()=>{
        save.disabled=true;
        const {data:updated,error}=await supabase.functions.invoke('case-admin',{
          method:'POST',body:{action:'update_task',task_id:task.id,status:select.value,note:note.value}
        });
        save.disabled=false;
        if(error||!updated?.task){meta.textContent='Unable to save task.';return;}
        meta.textContent=(caseRow?.payment_status||'not_configured')+' · '+updated.task.status;
      });
      const draft=makeAction('Copy Prepared Request','listing-secondary',async()=>{
        if(!paid||revoked||!letter){meta.textContent='Prepare and pay for this case before copying correspondence.';return;}
        try{
          await navigator.clipboard.writeText('Subject: '+letter.subject+'\n\n'+letter.body);
          meta.textContent='Draft copied. Submit using the verified provider channel, not an unverified support address.';
        }catch{meta.textContent='Clipboard unavailable. Use a supported browser.';}
      });
      if(channel?.submission_url && channel.accepted_channel==='form'){
        try{
          const u=new URL(channel.submission_url);
          if(u.protocol==='https:'){
            const link=document.createElement('a');link.href=u.href;link.target='_blank';link.rel='noopener noreferrer';
            link.className='app-link-button';link.textContent='Official Removal Form';row.append(link);
          }
        }catch{}
      }
      const record=makeAction(letter?.delivery_status==='submitted'?'Submission Recorded':'Record Manual Submission','listing-confirm',async()=>{
        const receipt=window.prompt('Enter the real submission confirmation, receipt number, or official request reference (minimum 8 characters). Only do this AFTER submitting the request.');
        if(receipt===null)return;
        if(receipt.trim().length<8){meta.textContent='A valid submission confirmation is required.';return;}
        record.disabled=true;
        const {data:outcome,error}=await supabase.functions.invoke('case-admin',{
          method:'POST',body:{action:'record_manual_submission',task_id:task.id,delivery_reference:receipt.trim()}
        });
        if(error||!outcome?.correspondence){meta.textContent='Could not record submission. Check payment and authorization.';record.disabled=false;return;}
        meta.textContent='Manual submission recorded · receipt saved';
        record.textContent='Submission Recorded';
        record.disabled=true;
      });
      if(!paid||revoked||!letter){
        save.disabled=true;draft.disabled=true;record.disabled=true;
      }
      if(letter?.delivery_status==='submitted'||!canRecordManualSubmission(channel))record.disabled=true;
      row.append(select,note,save,draft,record);
      if(followup?.status==='scheduled'&&new Date(followup.due_at).getTime()<=Date.now()){
        const review=makeAction('Mark Follow-up Reviewed','listing-secondary',async()=>{
          if(!window.confirm('Only mark reviewed after you have checked the provider response and recorded any necessary action. Continue?'))return;
          review.disabled=true;
          const {data:result,error}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:{action:'review_followup',reminder_id:followup.id}
          });
          if(error||!result?.reminder){meta.textContent='Could not mark follow-up reviewed.';review.disabled=false;return;}
          review.textContent='Follow-up Reviewed';
          meta.textContent='Follow-up reviewed. No extra message was sent automatically.';
        });
        if(!paid||revoked)review.disabled=true;
        row.append(review);
      }
      item.append(title,meta,row);
      const procedure=document.createElement('details');
      procedure.className='provider-channel-editor';
      const procedureTitle=document.createElement('summary');procedureTitle.textContent='Manual provider procedure';
      procedure.append(procedureTitle,procedureCard(task.site_slug,channel));
      item.append(procedure);
      container.append(item);

    }
    if(!tasks.length)container.textContent='No tasks in queue.';
  };
  const loadProviderResearch=async()=>{
    const root=document.getElementById('admin-provider-results');
    const feedback=document.getElementById('admin-provider-feedback');
    const search=document.getElementById('provider-search');
    const category=document.getElementById('provider-category');
    const filterStatus=document.getElementById('provider-status');
    const channelFilter=document.getElementById('provider-channel');
    const wave=document.getElementById('provider-wave');
    const more=document.getElementById('admin-provider-more');
    if(!root||!feedback||!search||!category||!filterStatus||!channelFilter||!wave||!more)return;
    const {data,error}=await withTimeout(supabase.functions.invoke('case-admin',{
      method:'POST',body:{action:'list_provider_research'}
    }),20000).catch(()=>({data:null,error:true}));
    if(error||!Array.isArray(data?.items)){
      feedback.textContent='Research catalog could not be loaded.';return;
    }
    const items=data.items;
    const people=items.filter(x=>x.source_category==='People Search Site');
    const researchStage=item=>item.channel?.channel_state||'unresearched';
    appText('admin-provider-total',String(people.length));
    for(const priority of [1,2,3,9]){
      appText('provider-wave-'+priority,String(items.filter(x=>Number(x.priority_wave)===priority).length));
    }
    let pageSize=30;
    const statuses=['pending_review','website_verified','removal_channel_verified','inaccessible','not_applicable'];
    const renderRows=()=>{
      const term=search.value.trim().toLowerCase();
      const matches=items.filter(item=>
        (!term||(item.provider_name+' '+item.canonical_hostname).toLowerCase().includes(term))&&
        (!category.value||item.source_category===category.value)&&
        (!wave.value||Number(item.priority_wave)===Number(wave.value))&&
        (!channelFilter.value||researchStage(item)===channelFilter.value)&&
        (!filterStatus.value||item.review_status===filterStatus.value)
      );
      const reviewedPeople=people.filter(x=>x.review_status!=='pending_review').length;
      const researchedPeople=people.filter(x=>researchStage(x)!=='unresearched').length;
      feedback.textContent=matches.length+' entries shown · '+researchedPeople+' of '+people.length+
        ' people-search removal routes researched · '+reviewedPeople+' administratively reviewed. '+
        'Not added to scans.';
      root.replaceChildren();
      for(const item of matches.slice(0,pageSize)){
        const card=document.createElement('div');card.className='provider-research-entry';
        const top=document.createElement('div');top.className='provider-research-title';
        const title=document.createElement('strong');title.textContent=item.provider_name;
        const categoryTag=document.createElement('span');categoryTag.className='app-pill';categoryTag.textContent=item.source_category;
        const waveTag=document.createElement('span');waveTag.className='app-pill';
        const waveNames={1:'Current target',2:'New priority',3:'Research queue',9:'Backlog'};
        waveTag.textContent=waveNames[Number(item.priority_wave)]||'Backlog';
        top.append(title,waveTag,categoryTag);
        if(item.duplicate_of_source_row){
          const duplicate=document.createElement('small');duplicate.textContent='Same domain as source #'+item.duplicate_of_source_row;
          top.append(duplicate);
        }
        const channel=item.channel||null;
        const stateTag=document.createElement('span');
        stateTag.className='app-pill';
        const stateLabels={
          unresearched:'Research needed',
          official_route_documented:'Provider route documented',
          government_reference:'Government reference',
          secondary_lead:'Independent source · check manually',
          manual_verification_needed:'Manual verification',
          not_applicable:'Not applicable'
        };
        stateTag.textContent=stateLabels[researchStage(item)]||'Research needed';
        top.append(stateTag);
        const link=document.createElement('a');
        link.textContent=item.canonical_hostname;
        link.rel='noopener noreferrer';link.target='_blank';
        try{
          const u=new URL(item.website_url);
          if(['http:','https:'].includes(u.protocol))link.href=u.href;
        }catch{}
        const selector=document.createElement('select');selector.setAttribute('aria-label','Review status for '+item.provider_name);
        for(const v of statuses){
          const option=document.createElement('option');
          option.value=v;option.textContent=v.replaceAll('_',' ');
          if(item.review_status===v)option.selected=true;
          selector.append(option);
        }
        const note=document.createElement('textarea');
        note.rows=2;note.maxLength=1200;note.placeholder='Verification evidence or research notes';
        note.value=item.review_notes||'';
        note.setAttribute('aria-label','Review notes for '+item.provider_name);
        const message=document.createElement('small');message.setAttribute('role','status');
        const button=document.createElement('button');button.type='button';
        button.className='listing-secondary';button.textContent='Save review';
        button.addEventListener('click',async()=>{
          const content=note.value.trim();
          if(selector.value!=='pending_review'&&content.length<12){
            message.textContent='Enter at least 12 characters of actual evidence or reasoning.';return;
          }
          button.disabled=true;message.textContent='Saving…';
          const {data:out,error:saveError}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:{action:'review_provider_research',
              provider_row:item.source_row,provider_review_status:selector.value,note:content}
          });
          if(saveError||!out?.item){button.disabled=false;message.textContent='Review could not be saved.';return;}
          item.review_status=out.item.review_status;
          item.review_notes=out.item.review_notes;
          button.disabled=false;message.textContent='Review saved.';
          feedback.textContent=items.filter(x=>x.review_status!=='pending_review').length+' of '+items.length+' reviewed.';
        });
        card.append(top,link);
        if(channel){
          const references=document.createElement('div');references.className='provider-research-references';
          const addReference=(urlText,label)=>{
            try{
              const u=new URL(urlText);
              if(u.protocol!=='https:')return;
              const a=document.createElement('a');
              a.href=u.href;a.textContent=label;a.rel='noopener noreferrer';a.target='_blank';
              references.append(a);
            }catch{}
          };
          addReference(channel.optout_candidate_url,'Opt-out route');
          addReference(channel.evidence_url,'Evidence source');
          if(references.childNodes.length)card.append(references);
          if(channel.customer_verification){
            const action=document.createElement('small');
            action.textContent='Requirements: '+channel.customer_verification;
            card.append(action);
          }
          if(channel.research_notes){
            const details=document.createElement('details');
            const summary=document.createElement('summary');summary.textContent='Research notes';
            const body=document.createElement('p');body.textContent=channel.research_notes;
            details.append(summary,body);card.append(details);
          }
        }
        const editor=document.createElement('details');
        editor.className='provider-channel-editor';
        const editSummary=document.createElement('summary');editSummary.textContent='Record removal route';
        const editorForm=document.createElement('form');editorForm.className='provider-channel-form';
        const addField=(labelText,field)=>{
          const label=document.createElement('label');label.textContent=labelText;
          label.append(field);editorForm.append(label);return field;
        };
        const selectField=(choices,value)=>{
          const sel=document.createElement('select');
          for(const [v,label] of choices){
            const opt=document.createElement('option');
            opt.value=v;opt.textContent=label;
            if(v===value)opt.selected=true;
            sel.append(opt);
          }
          return sel;
        };
        const state=addField('Research stage',selectField([
          ['unresearched','Not researched'],['official_route_documented','Provider route documented'],
          ['government_reference','Government reference'],['secondary_lead','Independent lead'],
          ['manual_verification_needed','Manual verification needed'],['not_applicable','Not applicable']
        ],researchStage(item)));
        const method=addField('Submission method',selectField([
          ['unknown','Unknown'],['web_form','Web form'],['privacy_portal','Privacy portal'],
          ['email','Email'],['phone','Phone'],['mixed','Multiple methods']
        ],channel?.method||'unknown'));
        const basis=addField('Evidence type',selectField([
          ['none','None'],['provider_page','Provider website'],['government_page','Government'],
          ['independent_guide','Independent source'],['provider_correspondence','Provider correspondence']
        ],channel?.evidence_basis||'none'));
        const agent=addField('Authorized agent',selectField([
          ['unknown','Unknown'],['explicit','Explicitly supported'],
          ['needs_customer_confirmation','Customer must confirm'],['not_supported','Not supported']
        ],channel?.agent_support||'unknown'));
        const textField=(value,placeholder,max=1500)=>{
          const inp=document.createElement('input');inp.type='url';
          inp.placeholder=placeholder;inp.maxLength=max;inp.value=value||'';return inp;
        };
        const route=addField('Official opt-out route',textField(channel?.optout_candidate_url,'https://example.com/optout'));
        const proof=addField('Evidence URL',textField(channel?.evidence_url,'https://example.com/privacy'));
        const customerSteps=document.createElement('textarea');customerSteps.rows=2;
        customerSteps.maxLength=700;customerSteps.value=channel?.customer_verification||'';
        addField('Customer verification requirements',customerSteps);
        const researchNotes=document.createElement('textarea');researchNotes.rows=3;
        researchNotes.maxLength=2000;researchNotes.value=channel?.research_notes||'';
        addField('Research notes',researchNotes);
        const editActions=document.createElement('div');
        editActions.className='provider-channel-actions';
        const saveRoute=document.createElement('button');saveRoute.type='submit';
        saveRoute.textContent='Save route evidence';saveRoute.className='listing-secondary';
        const routeFeedback=document.createElement('small');routeFeedback.setAttribute('role','status');
        editActions.append(saveRoute,routeFeedback);
        editorForm.append(editActions);
        editorForm.addEventListener('submit',async event=>{
          event.preventDefault();
          saveRoute.disabled=true;routeFeedback.textContent='Saving…';
          const payload={
            action:'save_provider_channel',provider_row:item.source_row,
            channel_state:state.value,method:method.value,evidence_basis:basis.value,
            agent_support:agent.value,optout_candidate_url:route.value.trim(),
            evidence_url:proof.value.trim(),customer_verification:customerSteps.value.trim(),
            research_notes:researchNotes.value.trim()
          };
          const {data:result,error:saveError}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:payload
          });
          if(saveError||!result?.channel){
            routeFeedback.textContent=result?.error||'Route could not be saved. Check source evidence.';
            saveRoute.disabled=false;return;
          }
          item.channel=result.channel;
          saveRoute.disabled=false;routeFeedback.textContent='Evidence saved.';
          renderRows();
        });
        editor.append(editSummary,editorForm);
        card.append(editor,selector,note,button,message);
        root.append(card);
      }
      more.hidden=matches.length<=pageSize;
    };
    for(const control of [search,category,wave,channelFilter,filterStatus]){
      control.addEventListener(control===search?'input':'change',()=>{
        pageSize=30;renderRows();
      });
    }
    more.addEventListener('click',()=>{pageSize+=30;renderRows();});
    renderRows();
  };

  const loadSubmissionAudit=async()=>{
    const root=document.getElementById('audit-results');
    const feedback=document.getElementById('audit-feedback');
    const search=document.getElementById('audit-search');
    const filter=document.getElementById('audit-filter');
    if(!root||!feedback||!search||!filter)return;
    const {data,error}=await withTimeout(supabase.functions.invoke('case-admin',{
      method:'POST',body:{action:'list_submission_audit'}
    }),20000).catch(()=>({data:null,error:true}));
    if(error||!Array.isArray(data?.items)){
      feedback.textContent='Submission audit unavailable. No provider approval should be inferred.';return;
    }
    const items=data.items;
    const emailLabels={
      accepted_by_provider:'Provider accepts email',
      rejected_by_provider:'Email not accepted',
      candidate_unverified:'Possible email route, unverified',
      unverified:'Email route not confirmed'
    };
    const agentLabels={
      explicitly_supported:'Agent explicitly supported',
      conditional_policy:'Agent allowed conditionally',
      customer_must_complete:'Customer must complete',
      not_supported:'Agent not supported',
      unverified:'Agent status unverified'
    };
    const updateCounts=()=>{
      const statuses=items.map(i=>i.audit?.email_submission_status||'unverified');
      appText('audit-total',String(items.length));
      appText('audit-email-approved',String(statuses.filter(s=>s==='accepted_by_provider').length));
      appText('audit-email-rejected',String(statuses.filter(s=>s==='rejected_by_provider').length));
      appText('audit-email-leads',String(statuses.filter(s=>s==='candidate_unverified').length));
      appText('audit-agent-policy',String(items.filter(i=>['explicitly_supported','conditional_policy'].includes(i.audit?.authorized_agent_status)).length));
    };
    const optionControl=(choices,value)=>{
      const control=document.createElement('select');
      for(const [key,title] of choices){
        const option=document.createElement('option');option.value=key;option.textContent=title;
        if(key===value)option.selected=true;
        control.append(option);
      }
      return control;
    };
    const controlField=(form,name,control)=>{
      const label=document.createElement('label');
      label.textContent=name;
      label.append(control);form.append(label);
      return control;
    };
    const render=()=>{
      const term=search.value.trim().toLowerCase();
      const matches=items.filter(item=>
        (!term||(item.name+' '+item.site_slug).toLowerCase().includes(term))&&
        (!filter.value||(item.audit?.email_submission_status||'unverified')===filter.value));
      feedback.textContent=matches.length+' providers shown. Research status is separate from permission to deliver customer requests.';
      root.replaceChildren();
      for(const item of matches){
        const audit=item.audit||{};
        const details=document.createElement('details');
        details.className='provider-channel-editor';
        const summary=document.createElement('summary');
        const describe=()=>item.name+' · '+(emailLabels[item.audit?.email_submission_status]||emailLabels.unverified)+
          ' · '+(agentLabels[item.audit?.authorized_agent_status]||agentLabels.unverified);
        summary.textContent=describe();
        const form=document.createElement('form');
        form.className='provider-channel-form';
        const status=controlField(form,'Email submission status',
          optionControl(Object.entries(emailLabels),audit.email_submission_status||'unverified'));
        const agent=controlField(form,'Authorized agent status',
          optionControl(Object.entries(agentLabels),audit.authorized_agent_status||'unverified'));
        const actions=[
          ['unknown','Unknown'],['email_confirmation','Customer email confirmation'],
          ['phone_verification','Customer phone verification'],
          ['captcha_or_form','CAPTCHA or manual form'],
          ['customer_form','Customer-facing form']
        ];
        const customer=controlField(form,'Customer participation',optionControl(actions,audit.customer_action||'unknown'));
        const candidate=document.createElement('input');
        candidate.type='email';candidate.autocomplete='off';candidate.maxLength=254;
        candidate.placeholder='Only enter a provider-published address';
        candidate.value=audit.candidate_email||'';
        controlField(form,'Provider email (candidate until verified)',candidate);
        const evidence=document.createElement('input');evidence.type='url';evidence.maxLength=1500;
        evidence.placeholder='https://provider.example/privacy';
        evidence.value=audit.evidence_url||'';
        controlField(form,'Evidence URL',evidence);
        const sources=[
          ['none','No evidence yet'],['provider_policy','Provider policy or removal page'],
          ['provider_correspondence','Provider reply'],['independent_guide','Third-party research'],
          ['government_reference','Government source']
        ];
        const basis=controlField(form,'Evidence class',
          optionControl(sources,audit.evidence_type||'none'));
        const notes=document.createElement('textarea');notes.rows=3;notes.maxLength=2000;
        notes.value=audit.review_notes||'';
        controlField(form,'Audit notes and authorization limits',notes);
        const channel=document.createElement('p');channel.className='app-hint';
        channel.textContent='Registered channel: '+item.accepted_channel+
          '. Automated delivery: '+(item.automated_delivery_approved?'enabled':'disabled')+
          '. This audit cannot change the delivery setting.';
        form.prepend(channel);
        const sourceLink=audit.evidence_url;
        if(sourceLink){
          try{
            const url=new URL(sourceLink);
            if(url.protocol==='https:'){
              const link=document.createElement('a');link.href=url.href;
              link.target='_blank';link.rel='noopener noreferrer';
              link.textContent='Open research evidence';
              form.prepend(link);
            }
          }catch{}
        }
        const button=document.createElement('button');button.type='submit';
        button.className='listing-secondary';button.textContent='Save audit';
        const result=document.createElement('small');result.setAttribute('role','status');
        form.append(button,result);
        const inquiry=document.createElement('button');
        inquiry.type='button';inquiry.className='listing-secondary';
        inquiry.textContent='Copy provider policy inquiry';
        inquiry.addEventListener('click',async()=>{
          const text='Subject: Confirmation of authorized-agent privacy removal process - '+item.name+
            '\n\nHello,\n\nPrivacyducks assists individuals with privacy and public-listing removal requests. We are researching your current process and are NOT submitting a consumer request with this inquiry.\n\n'+
            '1. Do you accept public listing suppression or opt-out requests from an authorized agent with the person\'s signed permission?\n'+
            '2. Do you accept requests by email? If yes, which verified address and required subject should an agent use?\n'+
            '3. If not by email, what is the official opt-out form or privacy portal?\n'+
            '4. What documents, profile URLs, email/phone confirmations or other first-party actions are required?\n'+
            '5. Does the request suppress the public listing, or only opt out of sale/sharing?\n\n'+
            'Please share a link to the current policy or documented submission instructions. No personal information is included in this message.\n\nThank you,\nPrivacyducks';
          try{
            await navigator.clipboard.writeText(text);
            result.textContent='Policy inquiry copied. Confirm the provider contact before sending; no request was submitted.';
          }catch{result.textContent='Clipboard unavailable in this browser.';}
        });
        form.append(inquiry);
        form.addEventListener('submit',async event=>{
          event.preventDefault();
          button.disabled=true;result.textContent='Saving…';
          const payload={
            action:'save_submission_audit',site_slug:item.site_slug,
            email_submission_status:status.value,authorized_agent_status:agent.value,
            customer_action:customer.value,candidate_email:candidate.value.trim(),
            evidence_url:evidence.value.trim(),evidence_type:basis.value,
            review_notes:notes.value.trim()
          };
          const {data:updated,error:saveError}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:payload
          });
          if(saveError||!updated?.audit){
            result.textContent=updated?.error||'Unable to save research audit.';
            button.disabled=false;return;
          }
          item.audit=updated.audit;
          summary.textContent=describe();
          updateCounts();
          result.textContent='Audit saved. Customer coverage and automatic submission remain unchanged.';
          button.disabled=false;
        });
        details.append(summary,form);
        details.addEventListener('toggle',()=>{
          if(!details.open)return;
          for(const other of root.querySelectorAll('details')){
            if(other!==details)other.open=false;
          }
        });
        root.append(details);
      }
    };
    search.addEventListener('input',render);
    filter.addEventListener('change',render);
    updateCounts();render();
  };
  await Promise.all([load(),loadProviderResearch(),loadSubmissionAudit()]);
}

try {
  const { data: { user }, error } = await withTimeout(auth.getUser());
  if (page !== 'home' && page !== 'why' && page !== 'faq' && page !== 'profile' && !appPageNames.has(page)) {
    // Supabase dispatches callback auth events on the next task.
    if (page === 'signin' && callback.searchParams.has('code')) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (!recoveryUserId && ((callback.searchParams.has('code') && !user) || confirmationFailed)) {
      window.history.replaceState(null, '', signIn.href);
      status.textContent = 'We couldn’t verify this link. Open it in the same browser, or request a new link.';
    } else if (user && !recoveryUserId) {
      go(home);
    }
  } else if ((page === 'home' || page === 'why' || page === 'faq') && !user) {
    // The homepage is public. Visitors may browse and use the account card without a session.
  } else if (!user && (!error || error.name === 'AuthSessionMissingError' || error.status === 401 || error.status === 403)) {
    go(signIn);
  } else if (!user) {
    const authFeedback = status || document.querySelector('#app-status');
    if (authFeedback) authFeedback.textContent = 'We couldn’t verify your session. Refresh to try again.';
  } else {
    if (page === 'home' || page === 'why' || page === 'faq') {
      const card = document.getElementById('home-auth-card');
      const signedIn = document.getElementById('home-signedin-card');
      if (card) card.hidden = true;
      if (signedIn) signedIn.hidden = false;
      document.querySelectorAll('[data-auth-only]').forEach(node => { node.hidden = false; });
      document.querySelectorAll('[data-guest-only]').forEach(node => { node.hidden = true; });
    }
    // Attach logout immediately, even if the page's account data takes time to load.
    const button = document.querySelector('#signout');
    const authFeedback = document.querySelector('#status') || document.querySelector('#app-status');
    if (button) {
      button.hidden = false;
      button.addEventListener('click', async () => {
        if (button.disabled) return;
        button.disabled = true;
        button.textContent = 'Signing out…';
        if (authFeedback) authFeedback.textContent = '';
        try {
          const { error: signOutError } = await withTimeout(auth.signOut({ scope: 'local' }));
          if (signOutError) throw signOutError;
          go(home);
        } catch {
          if (authFeedback) authFeedback.textContent = 'We couldn’t sign you out. Try again.';
          button.disabled = false;
          button.textContent = 'Log Out';
        }
      });
    }
    if (page === 'profile') await initializeProfile(user);
    if (page === 'dashboard') await initializeCustomerDashboard(user);
    else if (page === 'managed') await initializeManagedCases(user);
    else if (page === 'admin') await initializeAdminOperations(user);
    else if (appPageNames.has(page)) await initializeCustomerApp(user);
    if(page !== 'admin'){
      const nav=document.getElementById('admin-nav');
      if(nav) {
        supabase.from('case_administrators').select('user_id').eq('user_id',user.id).maybeSingle()
          .then(({data})=>{if(data)nav.hidden=false;}).catch(()=>{});
      }
    }
    window.addEventListener('pageshow', event => {
      if (event.persisted) window.location.reload();
    });
  }
} catch {
  const authFeedback = status || document.querySelector('#app-status');
  if (authFeedback) authFeedback.textContent = 'Authentication is temporarily unavailable. Refresh to try again.';
}
+(c.price_cents/100).toFixed(2)+' · '+(c.payment_status==='paid'?'Paid':c.payment_status==='pending'?'Payment pending':'Payment not completed');
    return buildRow(label,description,c.payment_status==='paid'?c.status:'Not active');
  });
 displayItems('dashboard-case-updates',updatesRes.data||[],'No case updates yet.',u=>
   buildRow(u.message,(u.site_slug||'Case')+' · '+formatDate(u.created_at),u.status.replaceAll('_',' ')));
}

async function initializeCustomerApp(user) {
  const statusElement = document.getElementById('app-status');
  if (statusElement) statusElement.textContent = 'Loading your account…';
  const queries = await Promise.allSettled([
    withTimeout(supabase.from('customer_profiles').select('first_name,last_name,city,state,consent_to_search').eq('user_id',user.id).maybeSingle()),
    withTimeout(supabase.from('privacy_scans').select('id,status,started_at,completed_at,match_version').eq('user_id',user.id).order('started_at',{ascending:false}).limit(100)),
    withTimeout(supabase.from('privacy_findings').select('id,source_name,listing_url,match_status,match_evidence,detected_at').eq('user_id',user.id).order('detected_at',{ascending:false}).limit(200)),
    withTimeout(supabase.from('privacy_removals').select('id,finding_id,status,updated_at,guide_steps_completed').eq('user_id',user.id).order('updated_at',{ascending:false}).limit(200)),
    withTimeout(supabase.from('supported_sites').select('slug,name,domain,search_url,optout_url,search_mode,guide_steps,integration_status').order('name')),
    withTimeout(supabase.from('scan_source_results').select('scan_id,site_slug,status,findings_count,checked_at').eq('user_id',user.id).order('checked_at',{ascending:false}).limit(200)),
    withTimeout(supabase.from('verification_checks').select('id,removal_id,outcome,method,checked_at').eq('user_id',user.id).order('checked_at',{ascending:false}).limit(200)),
    withTimeout(supabase.from('monitoring_schedules').select('enabled,subscription_active,next_check_at').eq('user_id',user.id).maybeSingle()),
    withTimeout(supabase.from('monitoring_notifications').select('id,event,message,created_at,read_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(100))
  ]);
  const failed = queries.some(item=>item.status==='rejected'||item.value.error);
  if (failed) {
    if (statusElement) statusElement.textContent = 'Some account information could not be loaded. Refresh to try again.';
    return;
  }
  if (statusElement) statusElement.textContent = '';
  const [profile,scans,findings,removals,sites,sourceChecks,verificationChecks,monitoringSchedule,monitoringNotifications] = queries.map(x=>x.value.data);
  const latest = scans[0];
  const pending = removals.filter(x=>x.status!=='verified_removed').length;
  const removed = removals.filter(x=>x.status==='verified_removed').length;
  const activeFindings = findings.filter(x=>x.match_status==='confirmed' ||
    (x.match_status==='possible' && x.match_evidence!=='legacy_unverified'));
  // Earlier unreviewed results are excluded from the exposure count.
  appText('count-exposures',String(activeFindings.length));
  appText('count-pending',String(pending));
  appText('count-removed',String(removed));
  appText('profile-greeting',profile?.first_name ? 'Welcome, '+profile.first_name : '');
  appText('profile-state',!profile ? 'Complete your profile to prepare for scans.' :
    profile.consent_to_search ? 'Profile saved and search authorization enabled.' : 'Profile saved. Search authorization is not enabled.');
  const scanButton = document.getElementById('start-scan');
  if (scanButton) {
    scanButton.disabled = true;
    appText('scan-action-note','Checking search availability…');
    const {data:availability,error:availabilityError} = await supabase.functions.invoke('privacy-scan',{method:'GET'});
    if (availabilityError || !availability?.ready) {
      appText('scan-action-note','Search service is not connected.');
    } else if (!profile) {
      appText('scan-action-note','Save your profile before searching.');
    } else if (!profile.consent_to_search) {
      appText('scan-action-note','Authorize searches in My Profile first.');
    } else {
      const lastRun = latest?.started_at ? new Date(latest.started_at).getTime() : 0;
      if (latest?.match_version===2 && lastRun && Date.now()-lastRun < 86400000) {
        appText('scan-action-note','You can run another search 24 hours after your previous attempt.');
      } else {
        scanButton.disabled = false;
        appText('scan-action-note','');
        scanButton.addEventListener('click',async()=>{
          scanButton.disabled = true;
          scanButton.textContent = 'Scanning…';
          appText('scan-action-note','Searching supported sites through the search index…');
          try {
            const {data,error}=await supabase.functions.invoke('privacy-scan',{method:'POST'});
            if (error) {
              let message = 'Search could not be completed. Try again later.';
              try { const payload = await error.context?.json(); if (payload?.error) message=payload.error; } catch {}
              throw new Error(message);
            }
            if (data?.status !== 'completed') throw new Error('Search did not finish successfully.');
            appText('scan-action-note','Scan completed. Refreshing results…');
            window.location.assign('./scan-results.html');
          } catch(error) {
            scanButton.textContent = 'Start Privacy Scan';
            appText('scan-action-note',error.message || 'Unable to run scan.');
            scanButton.disabled = false;
          }
        });
      }
    }
  }
  appText('scan-state',latest ? latest.status : 'Not started');
  appText('scan-summary',latest ? 'Latest scan: '+formatDate(latest.started_at)+' · '+latest.status : '');
  appText('finding-count',String(findings.length));
  appText('removal-count',String(removals.length));
  appText('monitor-last',latest ? formatDate(latest.started_at)+' · '+latest.status : 'No scan completed yet.');
  const checksForLastScan = latest ? sourceChecks.filter(x=>x.scan_id===latest.id) : [];
  const checked = checksForLastScan.filter(x=>x.status==='indexed_checked').length;
  const missed = checksForLastScan.filter(x=>x.status==='unable_to_check').length;
  appText('scan-coverage', checksForLastScan.length
    ? checked+' of '+sites.length+' sources searched via index'+(missed ? ' · '+missed+' unavailable' : '')
    : '');
  appText('monitor-pill', monitoringSchedule?.enabled ? 'Enabled' : 'Not enabled');
  appText('monitor-schedule-state', monitoringSchedule?.enabled && monitoringSchedule?.next_check_at
    ? 'Next scan: '+formatDate(monitoringSchedule.next_check_at) : '');
  appText('monitor-alert-count',String(monitoringNotifications.length));
  displayItems('monitor-alerts',monitoringNotifications,'No alerts.',item=>
    buildRow(item.message,formatDate(item.created_at),item.event==='possible_exposure'?'Potential Match':'Notice'));

  displayItems('recent-activity',scans.slice(0,5),'No scan activity yet.',x=>buildRow('Privacy scan',formatDate(x.started_at),x.status));
  displayItems('monitor-history',scans,'No scans yet.',x=>buildRow('Privacy scan',formatDate(x.started_at),x.status));
  initializeFindingReview(user,findings,removals,sites);
  initializeSiteDirectory(sites);
  initializeSourceCoverage(sites,sourceChecks,latest);
  initializeRemovalVerification(user,removals,findings,verificationChecks);

}

const managedConsentStatement = 'I authorize Privacyducks to act as my agent for the purpose of locating records about me and preparing and submitting privacy or opt-out requests to supported data brokers. I understand that some sites require my own verification and that removal is not guaranteed. I can request revocation of this authorization.';

async function initializeManagedCases(user) {
  const [profiles,casesResponse,authorizationsResponse,sitesResponse]=await Promise.all([
    withTimeout(supabase.from('customer_profiles').select('first_name,last_name,consent_to_search').eq('user_id',user.id).maybeSingle()),
    withTimeout(supabase.from('removal_cases').select('id,status,payment_status,price_cents,authorization_id,created_at').eq('user_id',user.id).order('created_at',{ascending:false})),
    withTimeout(supabase.from('customer_authorizations').select('id,signed_name,signed_at,revoked_at').eq('user_id',user.id).order('signed_at',{ascending:false})),
    withTimeout(supabase.from('supported_sites').select('name,slug,search_url').order('name'))
  ]);
  const feedback=document.getElementById('managed-case-feedback');
  if(profiles.error||casesResponse.error||authorizationsResponse.error||sitesResponse.error) {
    if(feedback) feedback.textContent='Unable to load case information. Refresh to try again.';
    return;
  }
  const profile=profiles.data;
  const cases=(casesResponse.data||[]).filter(item=>item.status!=='draft'||item.payment_status==='paid');
  const authorizations=authorizationsResponse.data||[];
  const sites=sitesResponse.data||[];
  const tasksResponse=await withTimeout(supabase.from('case_site_tasks').select('case_id,site_slug,status').eq('user_id',user.id));
  if(tasksResponse.error){if(feedback)feedback.textContent='Unable to load case progress.';return;}
  const allTasks=tasksResponse.data||[];
  const correspondenceResponse=await withTimeout(supabase.from('case_removal_correspondence')
    .select('case_id,site_slug,channel,delivery_status,submitted_at').eq('user_id',user.id));
  const correspondence=correspondenceResponse.error?[]:correspondenceResponse.data||[];
  const followupResponse=await withTimeout(supabase.from('case_followup_reminders')
    .select('case_id,site_slug,due_at,status').eq('user_id',user.id));
  const followups=followupResponse.error?[]:followupResponse.data||[];
  const customResponse=await withTimeout(supabase.from('custom_removal_requests')
    .select('id,case_id,listing_url,site_name,customer_note,status,created_at,submitted_at')
    .eq('user_id',user.id).order('created_at',{ascending:false}));
  const customRequests=customResponse.error?[]:customResponse.data||[];
  const customFollowupsResponse=await withTimeout(supabase.from('custom_removal_followups')
    .select('request_id,due_at,status').eq('user_id',user.id));
  const customFollowups=customFollowupsResponse.error?[]:customFollowupsResponse.data||[];



  let checkoutReady=false;
  try{
    const {data,error}=await withTimeout(supabase.functions.invoke('case-checkout',{method:'GET'}));
    checkoutReady=!error && Boolean(data?.ready);
  }catch{}
  const checkoutMessage=new URL(window.location.href).searchParams.get('checkout');
  if(feedback && checkoutMessage==='success'){
    feedback.textContent=cases.some(c=>c.payment_status==='paid')
      ? 'Payment confirmed. Your case is awaiting processing.'
      : 'Checkout returned. Payment is pending verification by the payment provider.';
  } else if(feedback && checkoutMessage==='cancelled'){
    feedback.textContent='Checkout cancelled. No new payment was confirmed.';
  }
  const list=document.getElementById('managed-cases-list');
  if(list){
    list.replaceChildren();
    for(const item of cases){
      const tasks=allTasks.filter(t=>t.case_id===item.id);
      const authRow=authorizations.find(a=>a.id===item.authorization_id);
      const card=document.createElement('details');card.className='managed-case-card';
      const head=document.createElement('summary');
      head.textContent='Case '+item.id.slice(0,8).toUpperCase()+' · '+formatDate(item.created_at)+' · '+
        (item.payment_status==='paid'?'Paid':item.payment_status==='pending'?'Payment pending':'Not paid');
      const note=document.createElement('p');
      const customForCase=customRequests.filter(x=>x.case_id===item.id);
      const removed=tasks.filter(t=>t.status==='verified_removed').length+
        customForCase.filter(x=>x.status==='verified_removed').length;
      const submitted=tasks.filter(t=>t.status==='sent').length+
        customForCase.filter(x=>x.status==='submitted').length;
      const needsYou=tasks.filter(t=>t.status==='customer_action').length+
        customForCase.filter(x=>x.status==='needs_customer').length;
      note.textContent='Status: '+item.status+' · '+(tasks.length+customForCase.length)+' requests · '+
        submitted+' submitted · '+removed+' verified removed'+(needsYou?' · '+needsYou+' need your action':'');
      card.append(head,note);
      if(checkoutReady && item.payment_status!=='paid' && authRow && !authRow.revoked_at){
        const pay=makeAction('Pay $25 Securely','listing-confirm',async()=>{
          pay.disabled=true;pay.textContent='Opening secure checkout…';
          if(feedback)feedback.textContent='';
          try{
            const {data,error}=await supabase.functions.invoke('case-checkout',{
              method:'POST',body:{case_id:item.id}
            });
            if(error || !data?.checkout_url){
              let reason='Secure checkout is not currently available.';
              try{const payload=await error?.context?.json();if(payload?.error)reason=payload.error;}catch{}
              throw new Error(reason);
            }
            const url=new URL(data.checkout_url);
            if(url.protocol!=='https:'||url.hostname!=='checkout.stripe.com')
              throw new Error('Unexpected checkout destination.');
            window.location.assign(url.href);
          }catch(error){
            if(feedback)feedback.textContent=error.message||'Unable to open checkout.';
            pay.disabled=false;pay.textContent='Pay $25 Securely';
          }
        });
        card.append(pay);
      } else if(item.payment_status!=='paid' && !checkoutReady) {
        const coming=document.createElement('small');
        coming.textContent='Secure checkout is not configured yet.';
        card.append(coming);
      }
      if(authRow && !authRow.revoked_at){
        const revoke=makeAction('Revoke authorization','listing-secondary',async()=>{
          if(!window.confirm('Revoke this authorization? Future managed requests under this authorization must stop.'))return;
          revoke.disabled=true;
          const {error}=await withTimeout(supabase.from('customer_authorizations')
            .update({revoked_at:new Date().toISOString()}).eq('id',authRow.id).eq('user_id',user.id));
          if(error){if(feedback)feedback.textContent='Could not revoke authorization.';revoke.disabled=false;}
          else window.location.reload();
        });
        card.append(revoke);
      } else if(authRow?.revoked_at) {
        const rev=document.createElement('small');rev.textContent='Authorization revoked';card.append(rev);
      }
      const ul=document.createElement('div');ul.className='managed-case-sites';
      for(const siteTask of tasks){
        const line=document.createElement('div');line.className='managed-case-site';
        const name=document.createElement('span');name.textContent=sites.find(x=>x.slug===siteTask.site_slug)?.name||siteTask.site_slug;
        const badge=document.createElement('span');badge.className='app-pill';
        const sent=correspondence.find(c=>c.case_id===item.id&&c.site_slug===siteTask.site_slug);
        badge.textContent=sent?.delivery_status==='submitted'?'Submitted':siteTask.status.replaceAll('_',' ');
        const reminder=followups.find(x=>x.case_id===item.id && x.site_slug===siteTask.site_slug);
        if(reminder?.status==='scheduled'&&sent?.delivery_status==='submitted'){
          badge.title='Scheduled follow-up review: '+formatDate(reminder.due_at);
        }
        line.append(name,badge);ul.append(line);
      }
      card.append(ul);list.append(card);
    }
    if(!cases.length)list.textContent='No managed cases yet.';
  }
  appText('custom-link-count',String(customRequests.length)+'/10');
  const customList=document.getElementById('custom-removal-list');
  if(customList){
    customList.replaceChildren();
    for(const request of customRequests){
      const line=document.createElement('div');line.className='managed-case-site';
      const info=document.createElement('span');
      const name=document.createElement('strong');name.textContent=request.site_name;
      const link=document.createElement('span');link.textContent=' · '+new URL(request.listing_url).hostname;
      info.append(name,link);
      const state=document.createElement('span');state.className='app-pill';
      state.textContent=request.status.replaceAll('_',' ');
      const reminder=customFollowups.find(f=>f.request_id===request.id);
      if(reminder?.status==='scheduled')state.title='Follow-up review scheduled for '+formatDate(reminder.due_at);
      line.append(info,state);customList.append(line);
    }
    if(!customRequests.length)customList.textContent='No custom links submitted.';
  }
  const customForm=document.getElementById('custom-removal-form');
  const customCase=document.getElementById('custom-case-select');
  const customFeedback=document.getElementById('custom-removal-feedback');
  if(customForm&&customCase){
    const eligibleCases=cases.filter(c=>c.payment_status==='paid'&&['paid','active'].includes(c.status)
      &&!authorizations.find(a=>a.id===c.authorization_id)?.revoked_at);
    // Do not show custom removal submission to new visitors with no paid case.
    // Existing customers retain visibility of their previously submitted links.
    const customPanel=document.getElementById('managed-custom-removals');
    if(customPanel)customPanel.hidden=!eligibleCases.length&&!customRequests.length;
    customCase.replaceChildren();
    for(const c of eligibleCases){
      const opt=document.createElement('option');opt.value=c.id;
      opt.textContent='Case '+c.id.slice(0,8).toUpperCase();customCase.append(opt);
    }
    customForm.hidden=!eligibleCases.length;
    if(!eligibleCases.length && customFeedback)customFeedback.textContent='Custom links are available with an active paid removal case.';
    customForm.addEventListener('submit',async event=>{
      event.preventDefault();
      const button=document.getElementById('custom-submit');button.disabled=true;
      if(customFeedback)customFeedback.textContent='Adding your link…';
      const link=document.getElementById('custom-listing-url').value.trim();
      let u;
      try{
        u=new URL(link);
        if(u.protocol!=='https:'||!u.hostname.includes('.')||u.username||u.password||u.hash)
          throw Error('invalid');
      }catch{
        if(customFeedback)customFeedback.textContent='Enter a public HTTPS listing URL without credentials or fragments.';
        button.disabled=false;return;
      }
      try{
        const {error}=await withTimeout(supabase.rpc('submit_custom_removal_link',{
          p_case_id:customCase.value,
          p_listing_url:u.href,
          p_site_name:document.getElementById('custom-site-name').value.trim(),
          p_customer_note:document.getElementById('custom-link-note').value.trim()||null
        }));
        if(error)throw error;
        if(customFeedback)customFeedback.textContent='Link received for review. No removal request has been sent yet.';
        window.location.reload();
      }catch(error){
        if(customFeedback)customFeedback.textContent=error.message||'Could not submit this listing.';
        button.disabled=false;
      }
    });
  }
  appText('managed-case-count',String(cases.length));
  const form=document.getElementById('managed-case-form');
  if(!form || form.closest('[hidden]'))return;
  const nameField=document.getElementById('managed-signed-name');
  if(profile?.first_name && profile?.last_name){
    nameField.placeholder='Type '+profile.first_name+' '+profile.last_name;
  }
  const currentOpen=cases.find(c=>c.status==='draft'||c.status==='awaiting_payment');
  if(currentOpen){
    form.hidden=true;
    if(feedback && checkoutMessage!=='success' && checkoutMessage!=='cancelled'){
      feedback.textContent=currentOpen.status==='awaiting_payment'
        ?'Payment is pending. Open your case to view checkout status.'
        :checkoutReady?'Draft ready. Open your case to pay securely.'
        :'Draft created. Checkout has not been connected yet.';
    }
    return;
  }
  if(!profile?.first_name||!profile?.last_name||!profile.consent_to_search){
    const button=document.getElementById('managed-create-case');button.disabled=true;
    if(feedback)feedback.textContent='Complete your profile and enable search authorization before starting a case.';
    return;
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const signed=nameField.value.trim().replace(/\s+/g,' ');
    const expected=(profile.first_name+' '+profile.last_name).trim().replace(/\s+/g,' ');
    if(signed.toLocaleLowerCase()!==expected.toLocaleLowerCase()){
      feedback.textContent='Enter your legal name exactly as shown on your profile.';return;
    }
    if(!document.getElementById('managed-consent').checked)return;
    const button=document.getElementById('managed-create-case');
    button.disabled=true;feedback.textContent='Saving authorization…';
    try{
      const {data:authorization,error:authError}=await withTimeout(supabase.from('customer_authorizations')
        .insert({user_id:user.id,signed_name:signed,consent_text:managedConsentStatement})
        .select('id').single());
      if(authError||!authorization)throw new Error('Unable to save your authorization.');
      const {data:caseRow,error:caseError}=await withTimeout(supabase.from('removal_cases')
        .insert({user_id:user.id,authorization_id:authorization.id})
        .select('id,status').single());
      if(caseError||!caseRow)throw new Error('Authorization saved, but the case could not be created. Please retry.');
      feedback.textContent='Your draft case is ready. No charge or requests have been sent.';
      window.location.reload();
    }catch(err){feedback.textContent=err.message||'Unable to save case.';button.disabled=false;}
  });
}

async function initializeAdminOperations(user) {
  const access=document.getElementById('admin-access-state');
  const {data:role,error:roleError}=await withTimeout(supabase.from('case_administrators').select('user_id').eq('user_id',user.id).maybeSingle());
  const nav=document.getElementById('admin-nav');
  if(role&&!roleError&&nav)nav.hidden=false;
  if(roleError||!role){if(access)access.textContent='Administrator access required.';return;}
  const load=async()=>{
    const {data,error}=await supabase.functions.invoke('case-admin',{method:'POST',body:{action:'list'}});
    if(error||!data){if(access)access.textContent='Could not load administrator queue.';return;}
    if(access)access.hidden=true;
    const root=document.getElementById('admin-dashboard');
    if(root)root.hidden=false;
    const cases=(data.cases||[]).filter(item=>item.status!=='draft'||item.payment_status==='paid');
    const visibleCaseIds=new Set(cases.map(item=>item.id));
    const tasks=(data.tasks||[]).filter(task=>visibleCaseIds.has(task.case_id));
    const people=new Map((data.customers||[]).map(x=>[x.user_id,x])),sourceMap=new Map((data.sites||[]).map(x=>[x.slug,x])),authorizationMap=new Map((data.authorizations||[]).map(x=>[x.id,x])),letterMap=new Map((data.correspondence||[]).map(x=>[x.task_id,x])),channelMap=new Map((data.channels||[]).map(x=>[x.site_slug,x])),followupMap=new Map((data.followups||[]).map(x=>[x.case_id+'|'+x.site_slug,x]));
    // Admin-only procedure library: provider evidence does not imply automated fulfillment.
    const procedurePanel=document.getElementById('admin-procedure-detail');
    const procedureSelect=document.getElementById('admin-procedure-site');
    function procedureCard(slug,channel) {
      const guide=getProviderProcedure(slug);
      const wrapper=document.createElement('div');
      wrapper.className='provider-research-entry';
      const status=document.createElement('p');
      const documented=canRecordManualSubmission(channel);
      status.textContent=documented
        ? 'Provider route documented. Manual processing and customer verification may still be required.'
        : 'No approved submission channel yet. Research this provider before processing a customer request.';
      wrapper.append(status);
      if(guide?.customerStep){
        const warning=document.createElement('p');
        warning.textContent='Customer action: '+guide.customerStep;
        wrapper.append(warning);
      }
      const route=guide?.source || (documented?channel?.submission_url:null);
      if(route) {
        try {
          const u=new URL(route);
          if(u.protocol==='https:'){
            const link=document.createElement('a');
            link.href=u.href;link.target='_blank';link.rel='noopener noreferrer';
            link.textContent='Open provider removal instructions';
            wrapper.append(link);
          }
        } catch {}
      }
      if(guide?.evidence){
        const proof=document.createElement('a');proof.href=guide.evidence;
        proof.target='_blank';proof.rel='noopener noreferrer';proof.textContent='Provider privacy policy';
        wrapper.append(proof);
      }
      const steps=document.createElement('ol');
      const checklist=guide?.steps||[
        'Confirm the customer and exact public listing are correctly matched.',
        'Verify the provider\'s current official form and whether authorized agents may use it.',
        'Identify any customer-only CAPTCHA, email confirmation, identity or consent requirements.',
        'Only after a real permitted submission, save an actual receipt and follow up on the public record.'
      ];
      for(const step of checklist){
        const li=document.createElement('li');li.textContent=step;steps.append(li);
      }
      wrapper.append(steps);
      if(channel?.review_notes){
        const detail=document.createElement('small');
        detail.textContent='Registry notes: '+channel.review_notes;
        wrapper.append(detail);
      }
      return wrapper;
    }
    if(procedurePanel&&procedureSelect){
      procedureSelect.replaceChildren();
      for(const channel of (data.channels||[])){
        const option=document.createElement('option');option.value=channel.site_slug;
        option.textContent=sourceMap.get(channel.site_slug)?.name||
          channel.site_slug.replaceAll('-',' ').replace(/\b\w/g,c=>c.toUpperCase());
        procedureSelect.append(option);
      }
      const update=()=>{
        procedurePanel.replaceChildren();
        if(procedureSelect.value) procedurePanel.append(procedureCard(
          procedureSelect.value,channelMap.get(procedureSelect.value)));
      };
      procedureSelect.addEventListener('change',update);
      update();
    }
    appText('admin-actives',String(cases.filter(x=>x.status==='active').length));
    appText('admin-queue-count',String(tasks.filter(x=>['research_needed','manual_action','customer_action'].includes(x.status)).length));
    appText('admin-task-total',String(tasks.length));
    const customRequests=(data.custom_requests||[]).filter(item=>visibleCaseIds.has(item.case_id));
    const customReminderMap=new Map((data.custom_followups||[]).map(x=>[x.request_id,x]));
    appText('admin-custom-total',String(customRequests.length));
    const customRoot=document.getElementById('admin-custom-list');
    if(customRoot){
      customRoot.replaceChildren();
      for(const item of customRequests){
        const caseRow=cases.find(c=>c.id===item.case_id);
        const revoked=Boolean(caseRow && authorizationMap.get(caseRow.authorization_id)?.revoked_at);
        const entry=document.createElement('div');entry.className='admin-task-entry';
        const heading=document.createElement('strong');heading.textContent=item.site_name+' · Case '+item.case_id.slice(0,8).toUpperCase();
        const detail=document.createElement('small');detail.textContent=item.status.replaceAll('_',' ');
        const reminder=customReminderMap.get(item.id);
        if(reminder?.status==='scheduled')detail.textContent+=' · Follow-up review: '+formatDate(reminder.due_at);
        const url=document.createElement('a');
        url.textContent='Open customer-submitted listing';url.target='_blank';url.rel='noopener noreferrer';
        try{const u=new URL(item.listing_url);if(u.protocol==='https:')url.href=u.href;}catch{}
        const select=document.createElement('select');
        for(const v of ['review_needed','in_review','needs_customer','not_found','unable_to_process','submitted','verified_removed']){
          const opt=document.createElement('option');opt.value=v;opt.textContent=v.replaceAll('_',' ');
          opt.selected=v===item.status;select.append(opt);
        }
        const save=makeAction('Save Status','listing-confirm',async()=>{
          let receipt=null;
          if(select.value==='submitted'){
            receipt=window.prompt('Enter the actual submission confirmation or receipt reference (at least 8 characters).');
            if(receipt===null)return;
          }
          let verification=null;
          if(select.value==='verified_removed'){
            verification=window.prompt('Enter the verification evidence or confirmation that the public listing is no longer available (at least 8 characters).');
            if(verification===null)return;
          }
          save.disabled=true;
          const {data:result,error}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:{action:'update_custom_request',custom_id:item.id,status:select.value,
              submission_reference:receipt,verification_reference:verification}
          });
          if(error||!result?.request){
            detail.textContent='Status update failed. Check paid authorization and evidence.';
            save.disabled=false;return;
          }
          detail.textContent=result.request.status.replaceAll('_',' ');
          if(result.request.status==='verified_removed')save.disabled=true;
        });
        if(!caseRow||caseRow.payment_status!=='paid'||revoked||item.status==='verified_removed')save.disabled=true;
        const controls=document.createElement('div');controls.className='admin-task-controls';
        controls.append(select,save);
        if(reminder?.status==='scheduled'&&new Date(reminder.due_at).getTime()<=Date.now()){
          const review=makeAction('Follow-up Reviewed','listing-secondary',async()=>{
            if(!window.confirm('Mark reviewed only after checking the provider response. No message is sent by this action.'))return;
            review.disabled=true;
            const {data:result,error}=await supabase.functions.invoke('case-admin',{
              method:'POST',body:{action:'review_custom_followup',custom_followup_id:reminder.id}
            });
            if(error||!result?.reminder){review.disabled=false;detail.textContent='Follow-up review failed.';return;}
            detail.textContent='Follow-up reviewed';
          });
          if(!caseRow||caseRow.payment_status!=='paid'||revoked)review.disabled=true;
          controls.append(review);
        }
        if(url.href)entry.append(heading,url,detail,controls);
        else entry.append(heading,detail,controls);
        customRoot.append(entry);
      }
      if(!customRequests.length)customRoot.textContent='No custom requests.';
    }

    displayItems('admin-cases-list',cases,'No customer cases yet.',c=>{
      const person=people.get(c.user_id);
      return buildRow(person?[person.first_name,person.last_name].filter(Boolean).join(' '):'Customer',
        formatDate(c.created_at)+' · '+tasks.filter(t=>t.case_id===c.id).length+' sites · '+c.payment_status+
          (authorizationMap.get(c.authorization_id)?.revoked_at?' · authorization revoked':''),
        c.status);
    });
    const container=document.getElementById('admin-tasks-list');
    if(!container)return;
    container.replaceChildren();
    for(const task of tasks){
      const caseRow=cases.find(c=>c.id===task.case_id);
      const person=people.get(task.user_id);
      const item=document.createElement('div');item.className='admin-task-entry';
      const title=document.createElement('strong');
      const source=sourceMap.get(task.site_slug);
      const customerName=person?[person.first_name,person.last_name].filter(Boolean).join(' '):'Customer';
      title.textContent=customerName+' · '+(source?.name||task.site_slug);
      const revoked=Boolean(caseRow && authorizationMap.get(caseRow.authorization_id)?.revoked_at);
      const paid=caseRow?.payment_status==='paid';
      const letter=letterMap.get(task.id);
      const followup=followupMap.get(task.case_id+'|'+task.site_slug);
      const channel=channelMap.get(task.site_slug);
      const meta=document.createElement('small');meta.textContent=(caseRow?.payment_status||'not_configured')+' · '+task.status+
        (letter?' · '+letter.delivery_status.replaceAll('_',' '):'')+(followup?' · Follow-up '+formatDate(followup.due_at)+' ('+followup.status+')':'')+(revoked?' · authorization revoked':'');
      const row=document.createElement('div');row.className='admin-task-controls';
      const select=document.createElement('select');
      for(const v of ['research_needed','manual_action','ready_to_send','customer_action','unable_to_verify','not_found']){
        const option=document.createElement('option');option.value=v;option.textContent=v.replaceAll('_',' ');option.selected=v===task.status;select.append(option);
      }
      const note=document.createElement('input');note.placeholder='Internal task note';note.maxLength=1500;note.value=task.internal_note||'';
      const save=makeAction('Save','listing-confirm',async()=>{
        save.disabled=true;
        const {data:updated,error}=await supabase.functions.invoke('case-admin',{
          method:'POST',body:{action:'update_task',task_id:task.id,status:select.value,note:note.value}
        });
        save.disabled=false;
        if(error||!updated?.task){meta.textContent='Unable to save task.';return;}
        meta.textContent=(caseRow?.payment_status||'not_configured')+' · '+updated.task.status;
      });
      const draft=makeAction('Copy Prepared Request','listing-secondary',async()=>{
        if(!paid||revoked||!letter){meta.textContent='Prepare and pay for this case before copying correspondence.';return;}
        try{
          await navigator.clipboard.writeText('Subject: '+letter.subject+'\n\n'+letter.body);
          meta.textContent='Draft copied. Submit using the verified provider channel, not an unverified support address.';
        }catch{meta.textContent='Clipboard unavailable. Use a supported browser.';}
      });
      if(channel?.submission_url && channel.accepted_channel==='form'){
        try{
          const u=new URL(channel.submission_url);
          if(u.protocol==='https:'){
            const link=document.createElement('a');link.href=u.href;link.target='_blank';link.rel='noopener noreferrer';
            link.className='app-link-button';link.textContent='Official Removal Form';row.append(link);
          }
        }catch{}
      }
      const record=makeAction(letter?.delivery_status==='submitted'?'Submission Recorded':'Record Manual Submission','listing-confirm',async()=>{
        const receipt=window.prompt('Enter the real submission confirmation, receipt number, or official request reference (minimum 8 characters). Only do this AFTER submitting the request.');
        if(receipt===null)return;
        if(receipt.trim().length<8){meta.textContent='A valid submission confirmation is required.';return;}
        record.disabled=true;
        const {data:outcome,error}=await supabase.functions.invoke('case-admin',{
          method:'POST',body:{action:'record_manual_submission',task_id:task.id,delivery_reference:receipt.trim()}
        });
        if(error||!outcome?.correspondence){meta.textContent='Could not record submission. Check payment and authorization.';record.disabled=false;return;}
        meta.textContent='Manual submission recorded · receipt saved';
        record.textContent='Submission Recorded';
        record.disabled=true;
      });
      if(!paid||revoked||!letter){
        save.disabled=true;draft.disabled=true;record.disabled=true;
      }
      if(letter?.delivery_status==='submitted'||!canRecordManualSubmission(channel))record.disabled=true;
      row.append(select,note,save,draft,record);
      if(followup?.status==='scheduled'&&new Date(followup.due_at).getTime()<=Date.now()){
        const review=makeAction('Mark Follow-up Reviewed','listing-secondary',async()=>{
          if(!window.confirm('Only mark reviewed after you have checked the provider response and recorded any necessary action. Continue?'))return;
          review.disabled=true;
          const {data:result,error}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:{action:'review_followup',reminder_id:followup.id}
          });
          if(error||!result?.reminder){meta.textContent='Could not mark follow-up reviewed.';review.disabled=false;return;}
          review.textContent='Follow-up Reviewed';
          meta.textContent='Follow-up reviewed. No extra message was sent automatically.';
        });
        if(!paid||revoked)review.disabled=true;
        row.append(review);
      }
      item.append(title,meta,row);
      const procedure=document.createElement('details');
      procedure.className='provider-channel-editor';
      const procedureTitle=document.createElement('summary');procedureTitle.textContent='Manual provider procedure';
      procedure.append(procedureTitle,procedureCard(task.site_slug,channel));
      item.append(procedure);
      container.append(item);

    }
    if(!tasks.length)container.textContent='No tasks in queue.';
  };
  const loadProviderResearch=async()=>{
    const root=document.getElementById('admin-provider-results');
    const feedback=document.getElementById('admin-provider-feedback');
    const search=document.getElementById('provider-search');
    const category=document.getElementById('provider-category');
    const filterStatus=document.getElementById('provider-status');
    const channelFilter=document.getElementById('provider-channel');
    const wave=document.getElementById('provider-wave');
    const more=document.getElementById('admin-provider-more');
    if(!root||!feedback||!search||!category||!filterStatus||!channelFilter||!wave||!more)return;
    const {data,error}=await withTimeout(supabase.functions.invoke('case-admin',{
      method:'POST',body:{action:'list_provider_research'}
    }),20000).catch(()=>({data:null,error:true}));
    if(error||!Array.isArray(data?.items)){
      feedback.textContent='Research catalog could not be loaded.';return;
    }
    const items=data.items;
    const people=items.filter(x=>x.source_category==='People Search Site');
    const researchStage=item=>item.channel?.channel_state||'unresearched';
    appText('admin-provider-total',String(people.length));
    for(const priority of [1,2,3,9]){
      appText('provider-wave-'+priority,String(items.filter(x=>Number(x.priority_wave)===priority).length));
    }
    let pageSize=30;
    const statuses=['pending_review','website_verified','removal_channel_verified','inaccessible','not_applicable'];
    const renderRows=()=>{
      const term=search.value.trim().toLowerCase();
      const matches=items.filter(item=>
        (!term||(item.provider_name+' '+item.canonical_hostname).toLowerCase().includes(term))&&
        (!category.value||item.source_category===category.value)&&
        (!wave.value||Number(item.priority_wave)===Number(wave.value))&&
        (!channelFilter.value||researchStage(item)===channelFilter.value)&&
        (!filterStatus.value||item.review_status===filterStatus.value)
      );
      const reviewedPeople=people.filter(x=>x.review_status!=='pending_review').length;
      const researchedPeople=people.filter(x=>researchStage(x)!=='unresearched').length;
      feedback.textContent=matches.length+' entries shown · '+researchedPeople+' of '+people.length+
        ' people-search removal routes researched · '+reviewedPeople+' administratively reviewed. '+
        'Not added to scans.';
      root.replaceChildren();
      for(const item of matches.slice(0,pageSize)){
        const card=document.createElement('div');card.className='provider-research-entry';
        const top=document.createElement('div');top.className='provider-research-title';
        const title=document.createElement('strong');title.textContent=item.provider_name;
        const categoryTag=document.createElement('span');categoryTag.className='app-pill';categoryTag.textContent=item.source_category;
        const waveTag=document.createElement('span');waveTag.className='app-pill';
        const waveNames={1:'Current target',2:'New priority',3:'Research queue',9:'Backlog'};
        waveTag.textContent=waveNames[Number(item.priority_wave)]||'Backlog';
        top.append(title,waveTag,categoryTag);
        if(item.duplicate_of_source_row){
          const duplicate=document.createElement('small');duplicate.textContent='Same domain as source #'+item.duplicate_of_source_row;
          top.append(duplicate);
        }
        const channel=item.channel||null;
        const stateTag=document.createElement('span');
        stateTag.className='app-pill';
        const stateLabels={
          unresearched:'Research needed',
          official_route_documented:'Provider route documented',
          government_reference:'Government reference',
          secondary_lead:'Independent source · check manually',
          manual_verification_needed:'Manual verification',
          not_applicable:'Not applicable'
        };
        stateTag.textContent=stateLabels[researchStage(item)]||'Research needed';
        top.append(stateTag);
        const link=document.createElement('a');
        link.textContent=item.canonical_hostname;
        link.rel='noopener noreferrer';link.target='_blank';
        try{
          const u=new URL(item.website_url);
          if(['http:','https:'].includes(u.protocol))link.href=u.href;
        }catch{}
        const selector=document.createElement('select');selector.setAttribute('aria-label','Review status for '+item.provider_name);
        for(const v of statuses){
          const option=document.createElement('option');
          option.value=v;option.textContent=v.replaceAll('_',' ');
          if(item.review_status===v)option.selected=true;
          selector.append(option);
        }
        const note=document.createElement('textarea');
        note.rows=2;note.maxLength=1200;note.placeholder='Verification evidence or research notes';
        note.value=item.review_notes||'';
        note.setAttribute('aria-label','Review notes for '+item.provider_name);
        const message=document.createElement('small');message.setAttribute('role','status');
        const button=document.createElement('button');button.type='button';
        button.className='listing-secondary';button.textContent='Save review';
        button.addEventListener('click',async()=>{
          const content=note.value.trim();
          if(selector.value!=='pending_review'&&content.length<12){
            message.textContent='Enter at least 12 characters of actual evidence or reasoning.';return;
          }
          button.disabled=true;message.textContent='Saving…';
          const {data:out,error:saveError}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:{action:'review_provider_research',
              provider_row:item.source_row,provider_review_status:selector.value,note:content}
          });
          if(saveError||!out?.item){button.disabled=false;message.textContent='Review could not be saved.';return;}
          item.review_status=out.item.review_status;
          item.review_notes=out.item.review_notes;
          button.disabled=false;message.textContent='Review saved.';
          feedback.textContent=items.filter(x=>x.review_status!=='pending_review').length+' of '+items.length+' reviewed.';
        });
        card.append(top,link);
        if(channel){
          const references=document.createElement('div');references.className='provider-research-references';
          const addReference=(urlText,label)=>{
            try{
              const u=new URL(urlText);
              if(u.protocol!=='https:')return;
              const a=document.createElement('a');
              a.href=u.href;a.textContent=label;a.rel='noopener noreferrer';a.target='_blank';
              references.append(a);
            }catch{}
          };
          addReference(channel.optout_candidate_url,'Opt-out route');
          addReference(channel.evidence_url,'Evidence source');
          if(references.childNodes.length)card.append(references);
          if(channel.customer_verification){
            const action=document.createElement('small');
            action.textContent='Requirements: '+channel.customer_verification;
            card.append(action);
          }
          if(channel.research_notes){
            const details=document.createElement('details');
            const summary=document.createElement('summary');summary.textContent='Research notes';
            const body=document.createElement('p');body.textContent=channel.research_notes;
            details.append(summary,body);card.append(details);
          }
        }
        const editor=document.createElement('details');
        editor.className='provider-channel-editor';
        const editSummary=document.createElement('summary');editSummary.textContent='Record removal route';
        const editorForm=document.createElement('form');editorForm.className='provider-channel-form';
        const addField=(labelText,field)=>{
          const label=document.createElement('label');label.textContent=labelText;
          label.append(field);editorForm.append(label);return field;
        };
        const selectField=(choices,value)=>{
          const sel=document.createElement('select');
          for(const [v,label] of choices){
            const opt=document.createElement('option');
            opt.value=v;opt.textContent=label;
            if(v===value)opt.selected=true;
            sel.append(opt);
          }
          return sel;
        };
        const state=addField('Research stage',selectField([
          ['unresearched','Not researched'],['official_route_documented','Provider route documented'],
          ['government_reference','Government reference'],['secondary_lead','Independent lead'],
          ['manual_verification_needed','Manual verification needed'],['not_applicable','Not applicable']
        ],researchStage(item)));
        const method=addField('Submission method',selectField([
          ['unknown','Unknown'],['web_form','Web form'],['privacy_portal','Privacy portal'],
          ['email','Email'],['phone','Phone'],['mixed','Multiple methods']
        ],channel?.method||'unknown'));
        const basis=addField('Evidence type',selectField([
          ['none','None'],['provider_page','Provider website'],['government_page','Government'],
          ['independent_guide','Independent source'],['provider_correspondence','Provider correspondence']
        ],channel?.evidence_basis||'none'));
        const agent=addField('Authorized agent',selectField([
          ['unknown','Unknown'],['explicit','Explicitly supported'],
          ['needs_customer_confirmation','Customer must confirm'],['not_supported','Not supported']
        ],channel?.agent_support||'unknown'));
        const textField=(value,placeholder,max=1500)=>{
          const inp=document.createElement('input');inp.type='url';
          inp.placeholder=placeholder;inp.maxLength=max;inp.value=value||'';return inp;
        };
        const route=addField('Official opt-out route',textField(channel?.optout_candidate_url,'https://example.com/optout'));
        const proof=addField('Evidence URL',textField(channel?.evidence_url,'https://example.com/privacy'));
        const customerSteps=document.createElement('textarea');customerSteps.rows=2;
        customerSteps.maxLength=700;customerSteps.value=channel?.customer_verification||'';
        addField('Customer verification requirements',customerSteps);
        const researchNotes=document.createElement('textarea');researchNotes.rows=3;
        researchNotes.maxLength=2000;researchNotes.value=channel?.research_notes||'';
        addField('Research notes',researchNotes);
        const editActions=document.createElement('div');
        editActions.className='provider-channel-actions';
        const saveRoute=document.createElement('button');saveRoute.type='submit';
        saveRoute.textContent='Save route evidence';saveRoute.className='listing-secondary';
        const routeFeedback=document.createElement('small');routeFeedback.setAttribute('role','status');
        editActions.append(saveRoute,routeFeedback);
        editorForm.append(editActions);
        editorForm.addEventListener('submit',async event=>{
          event.preventDefault();
          saveRoute.disabled=true;routeFeedback.textContent='Saving…';
          const payload={
            action:'save_provider_channel',provider_row:item.source_row,
            channel_state:state.value,method:method.value,evidence_basis:basis.value,
            agent_support:agent.value,optout_candidate_url:route.value.trim(),
            evidence_url:proof.value.trim(),customer_verification:customerSteps.value.trim(),
            research_notes:researchNotes.value.trim()
          };
          const {data:result,error:saveError}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:payload
          });
          if(saveError||!result?.channel){
            routeFeedback.textContent=result?.error||'Route could not be saved. Check source evidence.';
            saveRoute.disabled=false;return;
          }
          item.channel=result.channel;
          saveRoute.disabled=false;routeFeedback.textContent='Evidence saved.';
          renderRows();
        });
        editor.append(editSummary,editorForm);
        card.append(editor,selector,note,button,message);
        root.append(card);
      }
      more.hidden=matches.length<=pageSize;
    };
    for(const control of [search,category,wave,channelFilter,filterStatus]){
      control.addEventListener(control===search?'input':'change',()=>{
        pageSize=30;renderRows();
      });
    }
    more.addEventListener('click',()=>{pageSize+=30;renderRows();});
    renderRows();
  };

  const loadSubmissionAudit=async()=>{
    const root=document.getElementById('audit-results');
    const feedback=document.getElementById('audit-feedback');
    const search=document.getElementById('audit-search');
    const filter=document.getElementById('audit-filter');
    if(!root||!feedback||!search||!filter)return;
    const {data,error}=await withTimeout(supabase.functions.invoke('case-admin',{
      method:'POST',body:{action:'list_submission_audit'}
    }),20000).catch(()=>({data:null,error:true}));
    if(error||!Array.isArray(data?.items)){
      feedback.textContent='Submission audit unavailable. No provider approval should be inferred.';return;
    }
    const items=data.items;
    const emailLabels={
      accepted_by_provider:'Provider accepts email',
      rejected_by_provider:'Email not accepted',
      candidate_unverified:'Possible email route, unverified',
      unverified:'Email route not confirmed'
    };
    const agentLabels={
      explicitly_supported:'Agent explicitly supported',
      conditional_policy:'Agent allowed conditionally',
      customer_must_complete:'Customer must complete',
      not_supported:'Agent not supported',
      unverified:'Agent status unverified'
    };
    const updateCounts=()=>{
      const statuses=items.map(i=>i.audit?.email_submission_status||'unverified');
      appText('audit-total',String(items.length));
      appText('audit-email-approved',String(statuses.filter(s=>s==='accepted_by_provider').length));
      appText('audit-email-rejected',String(statuses.filter(s=>s==='rejected_by_provider').length));
      appText('audit-email-leads',String(statuses.filter(s=>s==='candidate_unverified').length));
      appText('audit-agent-policy',String(items.filter(i=>['explicitly_supported','conditional_policy'].includes(i.audit?.authorized_agent_status)).length));
    };
    const optionControl=(choices,value)=>{
      const control=document.createElement('select');
      for(const [key,title] of choices){
        const option=document.createElement('option');option.value=key;option.textContent=title;
        if(key===value)option.selected=true;
        control.append(option);
      }
      return control;
    };
    const controlField=(form,name,control)=>{
      const label=document.createElement('label');
      label.textContent=name;
      label.append(control);form.append(label);
      return control;
    };
    const render=()=>{
      const term=search.value.trim().toLowerCase();
      const matches=items.filter(item=>
        (!term||(item.name+' '+item.site_slug).toLowerCase().includes(term))&&
        (!filter.value||(item.audit?.email_submission_status||'unverified')===filter.value));
      feedback.textContent=matches.length+' providers shown. Research status is separate from permission to deliver customer requests.';
      root.replaceChildren();
      for(const item of matches){
        const audit=item.audit||{};
        const details=document.createElement('details');
        details.className='provider-channel-editor';
        const summary=document.createElement('summary');
        const describe=()=>item.name+' · '+(emailLabels[item.audit?.email_submission_status]||emailLabels.unverified)+
          ' · '+(agentLabels[item.audit?.authorized_agent_status]||agentLabels.unverified);
        summary.textContent=describe();
        const form=document.createElement('form');
        form.className='provider-channel-form';
        const status=controlField(form,'Email submission status',
          optionControl(Object.entries(emailLabels),audit.email_submission_status||'unverified'));
        const agent=controlField(form,'Authorized agent status',
          optionControl(Object.entries(agentLabels),audit.authorized_agent_status||'unverified'));
        const actions=[
          ['unknown','Unknown'],['email_confirmation','Customer email confirmation'],
          ['phone_verification','Customer phone verification'],
          ['captcha_or_form','CAPTCHA or manual form'],
          ['customer_form','Customer-facing form']
        ];
        const customer=controlField(form,'Customer participation',optionControl(actions,audit.customer_action||'unknown'));
        const candidate=document.createElement('input');
        candidate.type='email';candidate.autocomplete='off';candidate.maxLength=254;
        candidate.placeholder='Only enter a provider-published address';
        candidate.value=audit.candidate_email||'';
        controlField(form,'Provider email (candidate until verified)',candidate);
        const evidence=document.createElement('input');evidence.type='url';evidence.maxLength=1500;
        evidence.placeholder='https://provider.example/privacy';
        evidence.value=audit.evidence_url||'';
        controlField(form,'Evidence URL',evidence);
        const sources=[
          ['none','No evidence yet'],['provider_policy','Provider policy or removal page'],
          ['provider_correspondence','Provider reply'],['independent_guide','Third-party research'],
          ['government_reference','Government source']
        ];
        const basis=controlField(form,'Evidence class',
          optionControl(sources,audit.evidence_type||'none'));
        const notes=document.createElement('textarea');notes.rows=3;notes.maxLength=2000;
        notes.value=audit.review_notes||'';
        controlField(form,'Audit notes and authorization limits',notes);
        const channel=document.createElement('p');channel.className='app-hint';
        channel.textContent='Registered channel: '+item.accepted_channel+
          '. Automated delivery: '+(item.automated_delivery_approved?'enabled':'disabled')+
          '. This audit cannot change the delivery setting.';
        form.prepend(channel);
        const sourceLink=audit.evidence_url;
        if(sourceLink){
          try{
            const url=new URL(sourceLink);
            if(url.protocol==='https:'){
              const link=document.createElement('a');link.href=url.href;
              link.target='_blank';link.rel='noopener noreferrer';
              link.textContent='Open research evidence';
              form.prepend(link);
            }
          }catch{}
        }
        const button=document.createElement('button');button.type='submit';
        button.className='listing-secondary';button.textContent='Save audit';
        const result=document.createElement('small');result.setAttribute('role','status');
        form.append(button,result);
        const inquiry=document.createElement('button');
        inquiry.type='button';inquiry.className='listing-secondary';
        inquiry.textContent='Copy provider policy inquiry';
        inquiry.addEventListener('click',async()=>{
          const text='Subject: Confirmation of authorized-agent privacy removal process - '+item.name+
            '\n\nHello,\n\nPrivacyducks assists individuals with privacy and public-listing removal requests. We are researching your current process and are NOT submitting a consumer request with this inquiry.\n\n'+
            '1. Do you accept public listing suppression or opt-out requests from an authorized agent with the person\'s signed permission?\n'+
            '2. Do you accept requests by email? If yes, which verified address and required subject should an agent use?\n'+
            '3. If not by email, what is the official opt-out form or privacy portal?\n'+
            '4. What documents, profile URLs, email/phone confirmations or other first-party actions are required?\n'+
            '5. Does the request suppress the public listing, or only opt out of sale/sharing?\n\n'+
            'Please share a link to the current policy or documented submission instructions. No personal information is included in this message.\n\nThank you,\nPrivacyducks';
          try{
            await navigator.clipboard.writeText(text);
            result.textContent='Policy inquiry copied. Confirm the provider contact before sending; no request was submitted.';
          }catch{result.textContent='Clipboard unavailable in this browser.';}
        });
        form.append(inquiry);
        form.addEventListener('submit',async event=>{
          event.preventDefault();
          button.disabled=true;result.textContent='Saving…';
          const payload={
            action:'save_submission_audit',site_slug:item.site_slug,
            email_submission_status:status.value,authorized_agent_status:agent.value,
            customer_action:customer.value,candidate_email:candidate.value.trim(),
            evidence_url:evidence.value.trim(),evidence_type:basis.value,
            review_notes:notes.value.trim()
          };
          const {data:updated,error:saveError}=await supabase.functions.invoke('case-admin',{
            method:'POST',body:payload
          });
          if(saveError||!updated?.audit){
            result.textContent=updated?.error||'Unable to save research audit.';
            button.disabled=false;return;
          }
          item.audit=updated.audit;
          summary.textContent=describe();
          updateCounts();
          result.textContent='Audit saved. Customer coverage and automatic submission remain unchanged.';
          button.disabled=false;
        });
        details.append(summary,form);
        details.addEventListener('toggle',()=>{
          if(!details.open)return;
          for(const other of root.querySelectorAll('details')){
            if(other!==details)other.open=false;
          }
        });
        root.append(details);
      }
    };
    search.addEventListener('input',render);
    filter.addEventListener('change',render);
    updateCounts();render();
  };
  await Promise.all([load(),loadProviderResearch(),loadSubmissionAudit()]);
}

try {
  const { data: { user }, error } = await withTimeout(auth.getUser());
  if (page !== 'home' && page !== 'why' && page !== 'faq' && page !== 'profile' && !appPageNames.has(page)) {
    // Supabase dispatches callback auth events on the next task.
    if (page === 'signin' && callback.searchParams.has('code')) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (!recoveryUserId && ((callback.searchParams.has('code') && !user) || confirmationFailed)) {
      window.history.replaceState(null, '', signIn.href);
      status.textContent = 'We couldn’t verify this link. Open it in the same browser, or request a new link.';
    } else if (user && !recoveryUserId) {
      go(home);
    }
  } else if ((page === 'home' || page === 'why' || page === 'faq') && !user) {
    // The homepage is public. Visitors may browse and use the account card without a session.
  } else if (!user && (!error || error.name === 'AuthSessionMissingError' || error.status === 401 || error.status === 403)) {
    go(signIn);
  } else if (!user) {
    const authFeedback = status || document.querySelector('#app-status');
    if (authFeedback) authFeedback.textContent = 'We couldn’t verify your session. Refresh to try again.';
  } else {
    if (page === 'home' || page === 'why' || page === 'faq') {
      const card = document.getElementById('home-auth-card');
      const signedIn = document.getElementById('home-signedin-card');
      if (card) card.hidden = true;
      if (signedIn) signedIn.hidden = false;
      document.querySelectorAll('[data-auth-only]').forEach(node => { node.hidden = false; });
      document.querySelectorAll('[data-guest-only]').forEach(node => { node.hidden = true; });
    }
    // Attach logout immediately, even if the page's account data takes time to load.
    const button = document.querySelector('#signout');
    const authFeedback = document.querySelector('#status') || document.querySelector('#app-status');
    if (button) {
      button.hidden = false;
      button.addEventListener('click', async () => {
        if (button.disabled) return;
        button.disabled = true;
        button.textContent = 'Signing out…';
        if (authFeedback) authFeedback.textContent = '';
        try {
          const { error: signOutError } = await withTimeout(auth.signOut({ scope: 'local' }));
          if (signOutError) throw signOutError;
          go(home);
        } catch {
          if (authFeedback) authFeedback.textContent = 'We couldn’t sign you out. Try again.';
          button.disabled = false;
          button.textContent = 'Log Out';
        }
      });
    }
    if (page === 'profile') await initializeProfile(user);
    if (page === 'managed') await initializeManagedCases(user);
    else if (page === 'admin') await initializeAdminOperations(user);
    else if (appPageNames.has(page)) await initializeCustomerApp(user);
    if(page !== 'admin'){
      const nav=document.getElementById('admin-nav');
      if(nav) {
        supabase.from('case_administrators').select('user_id').eq('user_id',user.id).maybeSingle()
          .then(({data})=>{if(data)nav.hidden=false;}).catch(()=>{});
      }
    }
    window.addEventListener('pageshow', event => {
      if (event.persisted) window.location.reload();
    });
  }
} catch {
  const authFeedback = status || document.querySelector('#app-status');
  if (authFeedback) authFeedback.textContent = 'Authentication is temporarily unavailable. Refresh to try again.';
}
