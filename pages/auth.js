import { createClient } from '@supabase/supabase-js';
import { checkoutRecordId, candidateProfileLink, profileLink } from './whitepages-links.js';
import { getProviderProcedure, canRecordManualSubmission, providerTaskGuidance } from './provider-procedures.js';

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
  for(const link of document.querySelectorAll('[data-choose-plan]')){
    link.addEventListener('click',async event=>{
      const choice=link.dataset.choosePlan;
      if(!['basic_monthly','plus_monthly'].includes(choice))return;
      event.preventDefault();
      sessionStorage.setItem('privacyducks:selected_plan',choice);
      try{
        const {data}=await auth.getUser();
        if(data?.user){window.location.assign('./managed.html?choose='+choice);return;}
      }catch{}
      document.getElementById('home-auth-card')?.scrollIntoView({behavior:'smooth',block:'center'});
    });
  }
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
        ? auth.signUp({ ...credentials, options: { emailRedirectTo: dashboard.href } })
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
        options: { redirectTo: dashboard.href }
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
  const onboardingReturn=new URLSearchParams(window.location.search).get('onboarding')==='1';
  const returnToOnboarding=()=>window.location.assign('./managed.html#enrollment-next');
  const profileContinue=document.getElementById('profile-continue');
  if(onboardingReturn&&profileContinue){
    profileContinue.textContent='Continue Setup';
    profileContinue.href='./managed.html#enrollment-next';
  }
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
      supabase.functions.invoke('case-alerts',{method:'POST'}).catch(()=>{});
      if(onboardingReturn&&payload.consent_to_search){
        returnToOnboarding();
        return;
      }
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

// Public-facing customer identifier: preserve the permanent six-digit database value.
function formatCustomerNumber(value) {
 const digits=String(value??'');
 return /^[0-9]{6}$/.test(digits)?'PD-C-'+digits:null;
}

async function initializeCustomerDashboard(user) {
 const state=document.getElementById('app-status');
 if(state)state.textContent='Loading your dashboard…';
 const [profileRes,casesRes,updatesRes,tasksRes,membershipRes,authorizationRes,selectionRes,monthlyCasesRes,monthlyAuthRes]=await Promise.all([
  withTimeout(supabase.from('customer_profiles').select('first_name,last_name,consent_to_search,customer_number').eq('user_id',user.id).maybeSingle()).catch(error=>({error})),
  withTimeout(supabase.from('removal_cases').select('id,case_number,authorization_id,service_type,status,payment_status,created_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(100)).catch(error=>({error})),
  withTimeout(supabase.from('customer_case_updates').select('case_id,site_slug,status,message,created_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(25)).catch(error=>({error})),
  withTimeout(supabase.from('case_site_tasks').select('case_id,status').eq('user_id',user.id)).catch(error=>({error})),
  withTimeout(supabase.from('customer_memberships').select('id,plan_code,status,current_period_end,created_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(20)).catch(error=>({error})),
  withTimeout(supabase.from('customer_authorizations').select('id,signed_at,revoked_at').eq('user_id',user.id).order('signed_at',{ascending:false}).limit(50)).catch(error=>({error})),
  withTimeout(supabase.from('customer_plan_selections').select('plan_code').eq('user_id',user.id).maybeSingle()).catch(error=>({error})),
  withTimeout(supabase.from('subscription_cases').select('case_number,status,created_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(20)).catch(error=>({error})),
  withTimeout(supabase.from('subscription_authorizations').select('id,membership_id,signed_at,revoked_at').eq('user_id',user.id)).catch(error=>({error}))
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
 const authorizations=authorizationRes.error?[]:authorizationRes.data||[];
 const activeCase=paid.find(c=>!['completed','canceled','cancelled','closed'].includes(String(c.status).toLowerCase()))||null;
 const currentCase=activeCase||paid[0]||null;
 const monthlyCases=monthlyCasesRes.error?[]:monthlyCasesRes.data||[];
 const monthlyCase=monthlyCases.find(c=>!['canceled','completed'].includes(c.status))||monthlyCases[0]||null;
 const monthlyAuthorizations=monthlyAuthRes.error?[]:monthlyAuthRes.data||[];
 const activeLegacyAuthorization=Boolean(currentCase&&authorizations.some(a=>a.id===currentCase.authorization_id&&a.signed_at&&!a.revoked_at));
 const memberships=membershipRes.error?[]:membershipRes.data||[];
 const activeMembership=memberships.find(m=>['active','trialing'].includes(m.status))||null;
 const latestMembership=memberships[0]||null;
 const activeAuthorization=activeLegacyAuthorization||
    Boolean(monthlyAuthorizations.some(a=>a.membership_id===activeMembership?.id&&a.signed_at&&!a.revoked_at));
 const plan=activeMembership||latestMembership;
 const savedSelection=selectionRes.error?null:selectionRes.data?.plan_code||null;
 const planName=plan?.plan_code==='plus_monthly'?'Plus':plan?.plan_code==='basic_monthly'?'Basic':savedSelection==='plus_monthly'?'Plus':savedSelection==='basic_monthly'?'Basic':null;
 const subscriptionStatus=membershipRes.error?'Unavailable':activeMembership?'Active':latestMembership?
  String(latestMembership.status).replaceAll('_',' '):'Not active';
 const needsAction=tasks.filter(t=>paid.some(c=>c.id===t.case_id)&&t.status==='customer_action').length;
 const customerNumber=formatCustomerNumber(profile?.customer_number);
 appText('profile-greeting',profile?.first_name?'Welcome, '+profile.first_name:'');
 appText('dashboard-summary-customer',customerNumber||'Assigned after profile setup');
 appText('dashboard-summary-plan',membershipRes.error&&!savedSelection?'Unavailable':planName?(planName+(activeMembership?'':' · selected')):'Not selected');
 appText('dashboard-summary-subscription',subscriptionStatus);
 appText('dashboard-summary-case',monthlyCase?.case_number||currentCase?.case_number||'None');
 appText('dashboard-summary-action',needsAction?needsAction+' item'+(needsAction===1?'':'s')+' requiring attention':'No action required');
 const checklist=[
  ['profile',complete],
  ['subscription',Boolean(activeMembership)],
  ['authorization',activeAuthorization],
  ['case',Boolean(monthlyCase||activeCase)]
 ];
 // Every status comes from persisted account records, not the plan preview.
 const stages=checklist.filter(([,done])=>done).length;
 appText('dashboard-progress-count',stages+' of 4 complete');
 for(const [name,done] of checklist){
  const item=document.getElementById('dashboard-step-'+name);
  if(item)item.classList.toggle('is-complete',done);
  appText('dashboard-step-'+name+'-status',done?'Complete':name==='subscription'?'Not active':'Not started');
 }
 const heading=document.getElementById('dashboard-next-step-heading');
 const detail=document.getElementById('dashboard-next-step-detail');
 const link=document.getElementById('dashboard-next-step-link');
 const nextAction=needsAction&&activeCase?
  {heading:'Your Attention Is Needed',message:'Review your case.',text:'Review My Case',url:'./managed.html'}:
  activeCase||monthlyCase?
   {heading:'Your Removal Case',message:'View actual case progress.',text:'View My Case',url:'./managed.html'}:
  activeMembership&&!activeAuthorization?
   {heading:'Sign Authorization',message:'Your subscription is verified.',text:'Sign Authorization',url:'./managed.html#subscription-authorization-panel'}:
  activeMembership&&activeAuthorization?
   {heading:'Authorization Complete',message:'Case activation pending.',text:'View Status',url:'./managed.html'}:
  !savedSelection?
   {heading:'Choose Your Plan',message:'Basic or Plus',text:'Select Plan',url:'./managed.html'}:
  !complete?
   {heading:'Complete Your Information',message:'Plan saved.',text:'Continue Setup',url:'./profile.html?onboarding=1'}:
  {heading:'Payment Pending',message:'Enrollment is not open yet.',text:'View Plan',url:'./managed.html#enrollment-next'};
 if(heading)heading.textContent=nextAction.heading;
 if(detail)detail.textContent=nextAction.message;
 if(link){link.setAttribute('href',nextAction.url);link.replaceChildren(document.createTextNode(nextAction.text+' '));
  const arrow=document.createElement('span');arrow.setAttribute('aria-hidden','true');arrow.textContent='→';link.append(arrow);}
 const casePanel=document.getElementById('dashboard-case-panel');
 if(casePanel)casePanel.hidden=!(paid.length||monthlyCases.length);
 if(!paid.length&&monthlyCases.length){
  displayItems('dashboard-cases-list',monthlyCases,'',c=>
   buildRow('Case '+c.case_number,String(c.status).replaceAll('_',' '),'Subscription'));
 }
 if(paid.length){
  displayItems('dashboard-cases-list',paid,'',c=>{
   const label=c.case_number?'Case '+c.case_number:'Case awaiting verified payment';
   const relevant=tasks.filter(t=>t.case_id===c.id);
   const actionCount=relevant.filter(t=>t.status==='customer_action').length;
   const description=String(c.status).replaceAll('_',' ')+
     ' · '+relevant.length+' provider task'+(relevant.length===1?'':'s')+
     (actionCount?' · '+actionCount+' need your action':'');
   return buildRow(label,description,'Paid');
  });
  const updates=(updatesRes.data||[]).filter(u=>paid.some(c=>c.id===u.case_id));
  const updatesPanel=document.getElementById('dashboard-updates-panel');
  if(updatesPanel)updatesPanel.hidden=!updates.length;
  if(updates.length){
   displayItems('dashboard-case-updates',updates,'',u=>
    buildRow(u.message,(u.site_slug||'Case')+' · '+formatDate(u.created_at),
     String(u.status||'Update').replaceAll('_',' ')));
  }
 }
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

const managedConsentStatement = 'I authorize Privacyducks to locate records and submit opt-out requests on my behalf to the providers included in my selected package. I understand that some providers require my personal verification, that removal is not guaranteed, and that I may revoke future authorization.';


function billingRow(root,title,detail,status='') {
  const item=document.createElement('div');item.className='billing-record';
  const top=document.createElement('div');top.className='billing-record-title';
  const head=document.createElement('strong');head.textContent=title;
  top.append(head);
  if(status){
    const pill=document.createElement('span');pill.className='billing-status';
    pill.textContent=status.replaceAll('_',' ');top.append(pill);
  }
  const desc=document.createElement('p');desc.textContent=detail;
  item.append(top,desc);root.append(item);
}
const billingDate=value=>{
  if(!value)return 'Date unavailable';
  const date=new Date(value);
  return Number.isNaN(date.getTime())?'Date unavailable':date.toLocaleDateString(undefined,
    {year:'numeric',month:'short',day:'numeric'});
};
async function initializeSubscriptionBillingDetails(){
 const section=document.getElementById('subscription-account-details');
 if(!section)return;
 const renewal=document.getElementById('subscription-renewal-summary');
 const invoices=document.getElementById('subscription-invoices');
 const refunds=document.getElementById('subscription-refunds');
 const notices=document.getElementById('subscription-notices');
 try{
  const {data,error}=await withTimeout(supabase.functions.invoke('subscription-billing-account',{method:'GET'}));
  if(error||!data)throw new Error('Billing history unavailable');
  const sub=data.subscription;
  if(!sub)renewal.textContent='No paid monthly subscription is currently recorded.';
  else if(sub.status==='canceled')renewal.textContent='Subscription canceled'+
     (sub.canceled_at?' on '+billingDate(sub.canceled_at):'')+'.';
  else if(sub.cancel_at_period_end)renewal.textContent=
     'Future renewals are stopped. Current period ends '+billingDate(sub.current_period_end)+'.';
  else if(sub.status==='active')renewal.textContent=
     'Current plan: '+(sub.plan_code==='plus_monthly'?'Plus':'Basic')+
     '. Next expected renewal: '+billingDate(sub.current_period_end)+
     '. The date may change if Stripe updates your billing schedule.';
  else renewal.textContent='Subscription status: '+String(sub.status||'unavailable').replaceAll('_',' ')+'.';
  invoices.replaceChildren();
  if(data.invoices?.length){
   for(const inv of data.invoices){
    let amount='Amount unavailable';
    if(typeof inv.amount_paid==='number'&&/^[a-z]{3}$/i.test(inv.currency||'')){
     try{amount=new Intl.NumberFormat(undefined,{style:'currency',currency:inv.currency.toUpperCase()})
       .format(inv.amount_paid/100);}catch{}
    }
    billingRow(invoices,amount+' · '+String(inv.status||'unknown'),
      (inv.paid_at?'Paid '+billingDate(inv.paid_at):'Invoice dated '+billingDate(inv.created_at)),
      String(inv.status||'unknown'));
   }
  }else billingRow(invoices,'No verified invoices',
    data.stripe_history_available?'No subscription invoices have been recorded.':
      'Stripe invoice history is not available yet. No charges are being estimated.');
  refunds.replaceChildren();
  if(data.refunds?.length){
   for(const r of data.refunds){
    const label=r.status==='succeeded'?'Confirmed by processor':
      r.status==='submitted'?'Processing':r.status==='review_required'?'Support review required':
      r.status==='pending'?'Request recorded':String(r.status).replaceAll('_',' ');
    billingRow(refunds,label,'Requested '+billingDate(r.requested_at)+
      ' · '+String(r.eligibility||'eligibility under review').replaceAll('_',' '),r.status);
   }
  }else billingRow(refunds,'No refund requests','No verified refund requests are recorded for your account.');
  notices.replaceChildren();
  if(data.notifications?.length){
   const labels={subscription_active:'Subscription activated',
     subscription_cancel_scheduled:'Cancellation scheduled',
     subscription_canceled:'Subscription canceled',
     payment_failed:'Payment requires attention',
     refund_processing:'Refund processing',refund_succeeded:'Refund confirmed',
     refund_review_required:'Refund needs support review'};
   for(const n of data.notifications)
    billingRow(notices,labels[n.event_type]||'Billing update',
      billingDate(n.created_at)+' · '+(n.sent_at?'Email sent':'Recorded in account'));
  }else billingRow(notices,'No billing notifications','No real subscription billing events have been recorded.');
 }catch{
  renewal.textContent='Billing details are temporarily unavailable.';
  for(const root of [invoices,refunds,notices])root.textContent='Could not verify billing records. Refresh or contact support.';
 }
}


async function initializeSubscriptionFulfillmentPanel(membership) {
  const panel=document.getElementById('subscription-case-panel');
  const summary=document.getElementById('subscription-provider-summary');
  const list=document.getElementById('subscription-provider-tasks');
  const plusPanel=document.getElementById('subscription-plus-custom-panel');
  const form=document.getElementById('subscription-custom-form');
  const availability=document.getElementById('subscription-custom-availability');
  const customList=document.getElementById('subscription-custom-list');
  const feedback=document.getElementById('subscription-custom-feedback');
  if(!panel||!summary||!list||!form||!customList)return;
  let currentCase=null;
  async function refresh(){
    summary.textContent='Loading verified provider progress…';
    list.replaceChildren();
    try{
      const {data,error}=await withTimeout(supabase.functions.invoke('subscription-fulfillment',{method:'GET'}));
      if(error||!data?.cases)throw Error('Unable to load fulfillment records');
      currentCase=data.cases.find(c=>c.membership_id===membership?.id)||null;
      if(!currentCase){
        summary.textContent='No authorized monthly case has been created yet.';
        if(plusPanel)plusPanel.hidden=true;
        return;
      }
      appText('subscription-case-status','Case '+currentCase.case_number+' · '+currentCase.status.replaceAll('_',' '));
      const tasks=data.tasks.filter(t=>t.case_id===currentCase.id);
      const removed=tasks.filter(t=>t.status==='verified_removed').length;
      const submitted=tasks.filter(t=>['submitted','awaiting_reply'].includes(t.status)).length;
      summary.textContent=currentCase.status==='awaiting_review'
        ? 'Awaiting staff review. Provider tasks appear only after a supported website is approved.'
        : tasks.length+' approved provider tasks · '+submitted+' submitted or awaiting reply · '+removed+' independently verified removed.';
      if(!tasks.length){
        const note=document.createElement('p');
        note.textContent='No provider submissions or removals have been recorded for this monthly case.';
        list.append(note);
      }
      for(const task of tasks){
        const line=document.createElement('div');line.className='managed-case-site';
        const site=document.createElement('span');site.textContent=task.site_slug.replaceAll('-',' ');
        const state=document.createElement('span');state.className='app-pill';
        state.textContent=task.status.replaceAll('_',' ');
        line.append(site,state);list.append(line);
      }
      if(plusPanel){
        plusPanel.hidden=membership?.plan_code!=='plus_monthly';
        const ready=data.custom_reviews_enabled&&membership?.status==='active'&&currentCase.status==='active';
        form.hidden=!ready;
        if(availability)availability.textContent=ready
          ? 'Submit up to five public listing URLs per billing period for review. Submission does not guarantee removal.'
          : 'Custom URL reviews are not open for this case yet. No request is submitted until the service is enabled.';
      }
      customList.replaceChildren();
      const custom=data.custom_requests.filter(r=>r.case_id===currentCase.id);
      for(const item of custom){
        const line=document.createElement('div');line.className='managed-case-site';
        const description=document.createElement('span');
        description.textContent=item.site_name+' · '+item.listing_url;
        const state=document.createElement('span');state.className='app-pill';
        state.textContent=item.status.replaceAll('_',' ');
        line.append(description,state);customList.append(line);
      }
      if(!custom.length)customList.textContent='No custom website review requests recorded.';
    }catch{
      summary.textContent='Could not verify monthly fulfillment progress. Refresh to try again.';
      if(plusPanel)plusPanel.hidden=true;
    }
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(!currentCase||!form.reportValidity())return;
    const button=document.getElementById('subscription-custom-submit');
    const payload={action:'submit_custom',case_id:currentCase.id,
      site_name:document.getElementById('subscription-custom-site').value.trim(),
      listing_url:document.getElementById('subscription-custom-url').value.trim(),
      customer_note:document.getElementById('subscription-custom-note').value.trim()};
    button.disabled=true;
    feedback.textContent='Submitting your URL for review…';
    try{
      const {data,error}=await supabase.functions.invoke('subscription-fulfillment',{method:'POST',body:payload});
      if(error||!data?.accepted){
        let reason=data?.error||'Could not submit the review request.';
        try{const e=await error?.context?.json();if(e?.error)reason=e.error;}catch{}
        throw Error(reason);
      }
      form.reset();
      feedback.textContent='Review request recorded. This is not a completed removal.';
      await refresh();
    }catch(e){feedback.textContent=e.message||'Could not save your request.';}
    finally{button.disabled=false;}
  });
  await refresh();
}


function initializeCustomerVerificationCenter() {
 const root=document.getElementById('customer-verification-items');
 const feedback=document.getElementById('customer-verification-feedback');
 const refresh=document.getElementById('customer-verification-refresh');
 if(!root||!feedback||!refresh||refresh.dataset.initialized)return;
 refresh.dataset.initialized='true';
 let busy=false;
 const actionLabels={
  customer_email:'Email confirmation',sms:'SMS verification',
  captcha:'Human challenge / CAPTCHA',identity:'Identity check',
  phone_call:'Phone verification',other:'Provider verification'
 };
 const stateLabels={
  awaiting_customer:'Your response is needed',
  postponed:'Waiting until you are available',
  ready_for_operator:'You are available; operator action pending',
  expired:'Verification window expired',closed:'Review closed'
 };
 const call=async body=>{
  const {data,error}=await withTimeout(supabase.functions.invoke('verification-center',{
   method:'POST',body}),20000).catch(()=>({data:null,error:true}));
  if(error||data?.error)throw new Error(data?.error||'Verification service unavailable.');
  return data;
 };
 const emailConsent=document.getElementById('customer-verification-email-consent');
 const emailSave=document.getElementById('customer-verification-email-save');
 const emailStatus=document.getElementById('customer-verification-email-status');
 async function loadEmailPreferences(){
  if(!emailConsent||!emailSave||!emailStatus)return;
  emailSave.disabled=true;emailConsent.disabled=true;
  emailStatus.textContent='Checking your email preferences…';
  try{
   const data=await call({action:'customer_email_preferences'});
   emailConsent.checked=data.email_reminders_opted_in===true;
   if(!data.verified_account_email){
    emailStatus.textContent='Confirm your PrivacyDucks account email before choosing email reminders.';
    return;
   }
   emailStatus.textContent=emailConsent.checked?
    'Email reminders enabled. Administrators can send eligible reminders after review. You may opt out anytime.':
    'Email reminders are off. No verification email will be sent without your permission.';
   emailConsent.disabled=false;emailSave.disabled=false;
  }catch{
   emailStatus.textContent='Email preference could not be loaded. Refresh to retry.';
  }
 }
 if(emailSave){
  emailSave.addEventListener('click',async()=>{
   if(emailSave.disabled||!emailConsent)return;
   const enable=emailConsent.checked;
   emailSave.disabled=true;emailConsent.disabled=true;
   emailStatus.textContent='Saving your preference…';
   try{
    const result=await call({action:'customer_email_update',enable,
      confirmed_email_notifications:enable});
    emailStatus.textContent=result.email_reminders_opted_in?
      'You opted in to verification emails. Delivery occurs after administrator review. No email was sent now.':
      'Verification emails are turned off. No email was sent.';
   }catch(error){
    emailStatus.textContent=error?.message||'Could not save preference. Try again.';
   }finally{await loadEmailPreferences();}
  });
 }
 const load=async()=>{
  if(busy)return;
  busy=true;refresh.disabled=true;
  feedback.textContent='Checking your actual authorized verification requests…';
  try{
   const data=await call({action:'customer_list'});
   const rows=Array.isArray(data.actions)?data.actions:[];
   root.replaceChildren();
   if(!rows.length){
    const notice=document.createElement('p');notice.className='app-hint';
    notice.textContent='No verification requests require your attention right now.';
    root.append(notice);
   }
   for(const item of rows){
    const card=document.createElement('div');card.className='admin-task-entry';
    const title=document.createElement('strong');
    title.textContent=item.provider+' · '+(item.case_number||'Your case');
    const meta=document.createElement('p');meta.className='app-hint';
    meta.textContent=(actionLabels[item.verification_method]||'Verification')+
     ' · '+(stateLabels[item.state]||'Review required');
    const note=document.createElement('p');note.className='app-hint';
    note.textContent='A readiness response only tells our administrator when you are available. It does not send an SMS, start a challenge, submit an opt-out, or confirm removal.';
    card.append(title,meta,note);
    if(item.provider_deadline_at){
     const deadline=document.createElement('p');deadline.className='app-hint';
     const status=item.provider_status==='expired'?'Estimated provider window has expired.':
      item.provider_status==='urgent'?'Urgent: less than an hour remains.':
      item.provider_status==='expiring_soon'?'Provider deadline approaching.':
      'Provider verification has a recorded estimated deadline.';
     deadline.textContent=status+' '+new Date(item.provider_deadline_at).toLocaleString()+
      '. This does not prove the provider will accept a code or link.';
     card.append(deadline);
    }
    if(item.dashboard_followup_at){
     const followup=document.createElement('p');followup.className='app-hint';
     followup.textContent=(item.dashboard_followup_due?'Dashboard check-in due: ':'Next dashboard check-in: ')+
      new Date(item.dashboard_followup_at).toLocaleString()+
      '. This is shown here and to the administrator. No email or text reminder is sent.';
     card.append(followup);
    }
    if(item.provider_status==='expired'){
     const note=document.createElement('p');note.className='app-hint';
     note.textContent='Do not reuse an expired challenge. Request a new provider attempt through support when permitted.';
     card.append(note);
    }else if(['awaiting_customer','postponed'].includes(item.state)){
     const ready=document.createElement('button');ready.type='button';
     ready.className='listing-secondary';ready.textContent="I'm Ready";
     const later=document.createElement('button');later.type='button';
     later.className='listing-secondary';later.textContent='Save for Later';
     const buttons=document.createElement('div');buttons.className='billing-actions';
     buttons.style.cssText='display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.6rem';
     buttons.append(ready);
     if(item.state==='awaiting_customer'&&!['urgent','expiring_soon'].includes(item.provider_status))buttons.append(later);
     const send=async action=>{
      if(busy)return;
      busy=true;ready.disabled=true;later.disabled=true;
      feedback.textContent='Recording your preference…';
      try{
       await call({action,action_id:item.id,expected_version:item.version});
       feedback.textContent=action==='customer_ready'
        ?'Availability recorded. A human administrator must coordinate the next step. No code was requested.'
        :'Saved for a dashboard-only check-in. Automatic reminders are not active; no email or SMS was sent.';
      }catch(error){
       feedback.textContent=error?.message||'Could not save your preference.';
      }finally{busy=false;await load();}
     };
     ready.addEventListener('click',()=>send('customer_ready'));
     later.addEventListener('click',()=>send('customer_later'));
     card.append(buttons);
    }else if(item.state==='ready_for_operator'){
     const waiting=document.createElement('p');waiting.className='app-hint';
     waiting.textContent='Your availability is recorded. Wait for official provider instructions. This does not confirm that any challenge was initiated.';
     card.append(waiting);
    }
    root.append(card);
   }
   if(!rows.length)feedback.textContent='Nothing you need to verify right now.';
   else feedback.textContent=rows.filter(x=>['awaiting_customer','postponed'].includes(x.state)).length+
    ' verification request(s) awaiting your availability. No SMS or email was sent.';
  }catch{
   root.replaceChildren();
   feedback.textContent='We could not retrieve verification requests. Refresh to retry.';
  }finally{busy=false;refresh.disabled=false;}
 };
 refresh.addEventListener('click',load);
 void Promise.all([load(),loadEmailPreferences()]);
}

async function initializeManagedCases(user) {
  initializeCustomerVerificationCenter();
  const [profiles,casesResponse,authorizationsResponse,sitesResponse]=await Promise.all([
    withTimeout(supabase.from('customer_profiles').select('first_name,last_name,consent_to_search,customer_number').eq('user_id',user.id).maybeSingle()),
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
  appText('managed-customer-number',formatCustomerNumber(profile?.customer_number)?'Customer number: '+formatCustomerNumber(profile.customer_number):'Customer number issued when you complete your profile.');
  let membership=null;
  // Memberships are service-written by verified billing webhooks. Do not infer
  // subscription entitlement from payment-return URL parameters.
  try{
    const {data:memberships,error:membershipError}=await withTimeout(supabase.from('customer_memberships')
      .select('id,plan_code,status,stripe_customer_id,stripe_subscription_id,current_period_end,cancel_at_period_end,created_at')
      .eq('user_id',user.id).order('created_at',{ascending:false}).limit(1));
    if(membershipError)throw membershipError;
    membership=memberships?.[0]||null;
    const label=membership?.plan_code==='plus_monthly'?'Plus':'Basic';
    const statusText=!membership
      ?'Subscription: No active monthly subscription'
      :'Subscription: '+label+' · '+String(membership.status).replaceAll('_',' ')+
       (membership.cancel_at_period_end?' · Set to end at current period expiration':'')+
       (membership.current_period_end?' · Current period ends '+formatDate(membership.current_period_end):'');
    appText('managed-membership-status',statusText);
  }catch{
    appText('managed-membership-status','Subscription status is temporarily unavailable.');
  }
  // Read verified subscription authorizations and cases, never draft preview data.
  const [subscriptionAuthResponse,subscriptionCasesResponse]=await Promise.all([
    withTimeout(supabase.from('subscription_authorizations')
      .select('id,membership_id,signed_at,revoked_at')
      .eq('user_id',user.id).order('signed_at',{ascending:false})).catch(error=>({error})),
    withTimeout(supabase.from('subscription_cases')
      .select('case_number,membership_id,status,created_at')
      .eq('user_id',user.id).order('created_at',{ascending:false})).catch(error=>({error}))
  ]);
  let subscriptionAuthorizations=subscriptionAuthResponse.error?[]:subscriptionAuthResponse.data||[];
  const subscriptionCases=subscriptionCasesResponse.error?[]:subscriptionCasesResponse.data||[];
  const realSubscriptionCase=subscriptionCases[0]||null;
  const subscriptionCasePanel=document.getElementById('subscription-case-panel');
  if(subscriptionCasePanel)subscriptionCasePanel.hidden=!realSubscriptionCase;
  if(realSubscriptionCase)appText('subscription-case-status',
    'Case '+realSubscriptionCase.case_number+' · '+realSubscriptionCase.status.replaceAll('_',' '));
  initializeSubscriptionBillingDetails();
  if(realSubscriptionCase)initializeSubscriptionFulfillmentPanel(membership);
  const billingPanel=document.getElementById('subscription-billing');
  const manageButton=document.getElementById('subscription-manage');
  const cancelButton=document.getElementById('subscription-cancel');
  const cancelResult=document.getElementById('subscription-cancel-result');
  if(billingPanel)billingPanel.hidden=!membership?.stripe_subscription_id;
  if(membership?.stripe_subscription_id&&['active','trialing','past_due','unpaid','incomplete','canceled'].includes(membership.status)){
    const alreadyCanceled=membership.status==='canceled';
    if(cancelButton)cancelButton.textContent=alreadyCanceled?'Check Refund Eligibility':'Cancel Subscription';
    try{
      const {data,error}=await withTimeout(supabase.functions.invoke('subscription-cancel',{method:'GET'}));
      if(cancelButton)cancelButton.hidden=!!error||data?.ready!==true;
    }catch{
      if(cancelButton)cancelButton.hidden=true;
    }
    cancelButton?.addEventListener('click',async()=>{
      if(!window.confirm(alreadyCanceled?
        'Check whether the payment for your canceled subscription qualifies for a refund?':
        'Cancel your monthly subscription? Eligible payments are refunded under our Refund Policy. Otherwise, service normally continues until your paid period ends.'))return;
      cancelButton.disabled=true;
      if(cancelResult){cancelResult.hidden=false;cancelResult.textContent='Processing cancellation…';}
      try{
        const {data,error}=await supabase.functions.invoke('subscription-cancel',{method:'POST',body:{}});
        if(error||!data?.canceled)throw new Error('Cancellation unavailable');
        if(cancelResult)cancelResult.textContent=data.message||'Cancellation submitted.';
        cancelButton.hidden=true;
      }catch{
        if(cancelResult)cancelResult.textContent='Cancellation could not be confirmed. Please contact support@privacyducks.com.';
        cancelButton.disabled=false;
      }
    });
  }
  if(membership?.stripe_subscription_id){
    appText('subscription-billing-status',
      (membership.plan_code==='plus_monthly'?'Plus':'Basic')+' · '+String(membership.status).replaceAll('_',' '));
    if(manageButton)manageButton.hidden=!membership.stripe_customer_id;
  }
  manageButton?.addEventListener('click',async()=>{
    manageButton.disabled=true;
    try{
      const {data,error}=await supabase.functions.invoke('subscription-portal',{method:'POST',body:{}});
      if(error||!data?.portal_url)throw new Error('Billing management is not available.');
      const url=new URL(data.portal_url);
      if(url.protocol!=='https:'||!['billing.stripe.com','stripe.com'].includes(url.hostname))
        throw new Error('Invalid billing destination.');
      window.location.assign(url.href);
    }catch{
      appText('subscription-billing-status','Billing management is not open yet.');
      manageButton.disabled=false;
    }
  });
  const authorizationPanel=document.getElementById('subscription-authorization-panel');
  const authorizationForm=document.getElementById('subscription-auth-form');
  const authStatus=document.getElementById('subscription-auth-status');
  const matchingAuthorization=subscriptionAuthorizations.find(
    a=>a.membership_id===membership?.id);
  if(authorizationPanel)authorizationPanel.hidden=!(membership&&membership.status==='active');
  if(matchingAuthorization){
    if(authorizationForm)authorizationForm.hidden=true;
    if(authStatus)authStatus.textContent=matchingAuthorization.revoked_at
      ?'Authorization revoked.'
      :'Authorized on '+formatDate(matchingAuthorization.signed_at)+'.';
  }
  if(authorizationForm){
    authorizationForm.addEventListener('submit',async event=>{
      event.preventDefault();
      if(!authorizationForm.reportValidity())return;
      const signedName=document.getElementById('subscription-signed-name').value.trim();
      const consentAccepted=document.getElementById('subscription-sign-consent').checked;
      const submit=document.getElementById('subscription-sign-button');
      submit.disabled=true;
      if(authStatus)authStatus.textContent='Saving authorization…';
      try{
        const {data,error}=await supabase.functions.invoke('subscription-authorization',{
          method:'POST',body:{action:'sign',signed_name:signedName,
            consent_version:'subscription-removal-v1',consent_accepted:consentAccepted}
        });
        if(error||!data?.authorized)throw new Error('Authorization unavailable');
        window.location.reload();
      }catch{
        if(authStatus)authStatus.textContent='Could not save authorization.';
        submit.disabled=false;
      }
    });
  }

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
      note.textContent='Package: '+(item.service_type==='basic_10'?'Basic Cleanup':'Managed Service')+' · $'+(item.price_cents/100).toFixed(2)+' · Status: '+item.status+' · '+(item.payment_status==='paid'?(tasks.length+customForCase.length)+' provider tasks · ':'')+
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
    if(!cases.length)list.replaceChildren();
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
        const {data,error}=await withTimeout(supabase.functions.invoke('custom-removal-link',{body:{
          case_id:customCase.value,
          listing_url:u.href,
          site_name:document.getElementById('custom-site-name').value.trim(),
          customer_note:document.getElementById('custom-link-note').value.trim()||null
        }}));
        if(error||data?.accepted!==true)throw Error('Could not submit this link. Check your active paid authorization and try again.');
        if(customFeedback)customFeedback.textContent='Link received for review. No removal request has been sent yet.';
        window.location.reload();
      }catch(error){
        if(customFeedback)customFeedback.textContent=error.message||'Could not submit this listing.';
        button.disabled=false;
      }
    });
  }
  appText('managed-case-count',String(cases.length));
  const casesPanel=document.getElementById('managed-cases-panel');
  if(casesPanel)casesPanel.hidden=cases.length===0;
  const form=document.getElementById('managed-case-form');
  const intake=document.getElementById('managed-intake');
  if(intake)intake.hidden=true;
  if(form)form.hidden=true; // Legacy one-time order intake must not create new monthly cases.

  const basicSelectionButton=document.getElementById('select-basic-plan');
  const plusSelectionButton=document.getElementById('select-plus-plan');
  const selectionFeedback=document.getElementById('plan-selection-feedback');
  const selectionButtons=[basicSelectionButton,plusSelectionButton];
  const planName=code=>code==='plus_monthly'?'Plus':'Basic';
  const onboardingPanel=document.getElementById('enrollment-next');
  const onboardingPlan=document.getElementById('enrollment-selected-plan');
  const onboardingStatus=document.getElementById('enrollment-next-status');
  const onboardingAction=document.getElementById('enrollment-next-action');
  const profileComplete=Boolean(profile?.first_name&&profile?.last_name&&profile?.consent_to_search);
  let subscriptionCheckoutReady=false;
  try{
    const {data,error}=await withTimeout(supabase.functions.invoke('subscription-checkout',{method:'GET'}));
    subscriptionCheckoutReady=!error&&data?.ready===true&&data?.mode==='subscription';
  }catch{}
  function updateOnboarding(code) {
    if(!onboardingPanel)return;
    onboardingPanel.hidden=!code;
    if(!code)return;
    if(onboardingPlan)onboardingPlan.textContent=code==='plus_monthly'?'Plus · $19.99/month':'Basic · $12.99/month';

    const isSubscribed=membership&&membership.status==='active';
    const hasAuthorizedCase=Boolean(matchingAuthorization&&!matchingAuthorization.revoked_at);
    for(const [id,done] of [
      ['enrollment-stage-plan',true],
      ['enrollment-stage-profile',profileComplete],
      ['enrollment-stage-payment',Boolean(isSubscribed)],
      ['enrollment-stage-authorization',hasAuthorizedCase]
    ]) {
      const item=document.getElementById(id);
      if(item)item.classList.toggle('is-complete',done);
    }
    if(onboardingAction)onboardingAction.hidden=true;
    if(!profileComplete){
      if(onboardingStatus)onboardingStatus.textContent='Complete your information';
      if(onboardingAction){
        onboardingAction.hidden=false;
        onboardingAction.textContent='Complete My Information';
        onboardingAction.href='./profile.html?onboarding=1';
      }
    }else if(!isSubscribed){
      if(onboardingStatus)onboardingStatus.textContent=window.location.search.includes('subscription=return')
        ?'Payment verification pending. Refresh to check again.'
        :subscriptionCheckoutReady?'Ready for secure payment':'Payment unavailable. Enrollment is not open yet.';
      if(subscriptionCheckoutReady&&onboardingAction){
        onboardingAction.hidden=false;
        onboardingAction.textContent='Continue to Payment';
        onboardingAction.href='#enrollment-next';
      }
    }else if(!hasAuthorizedCase){
      if(onboardingStatus)onboardingStatus.textContent='Sign your authorization';
      if(onboardingAction){
        onboardingAction.hidden=false;
        onboardingAction.textContent='Sign Authorization';
        onboardingAction.href='#subscription-authorization-panel';
      }
    }else if(realSubscriptionCase){
      if(onboardingStatus)onboardingStatus.textContent='Your case is available.';
      if(onboardingAction){
        onboardingAction.hidden=false;
        onboardingAction.textContent='View Case';
        onboardingAction.href='#subscription-case-panel';
      }
    }else{
      if(onboardingStatus)onboardingStatus.textContent='Authorization saved. Case activation pending.';
    }
  }

  const showSelectedPlan=code=>{
    for(const [button,planCode] of [
      [basicSelectionButton,'basic_monthly'],
      [plusSelectionButton,'plus_monthly']
    ]){
      if(!button)continue;
      const selected=code===planCode;
      button.setAttribute('aria-pressed',String(selected));
      button.closest('.plan-compare-card')?.classList.toggle('is-selected',selected);
    }
    updateOnboarding(code);
    if(selectionFeedback){
      selectionFeedback.hidden=!code;
      selectionFeedback.textContent=code
        ?planName(code)+' selected.'
        :'';
    }
  };
  try{
    const {data,error}=await withTimeout(supabase.from('customer_plan_selections')
      .select('plan_code').eq('user_id',user.id).maybeSingle());
    if(error)throw error;
    showSelectedPlan(data?.plan_code||null);
    if(data?.plan_code&&window.location.hash==='#enrollment-next'){
      onboardingPanel?.scrollIntoView({block:'start'});
    }
  }catch{
    if(selectionFeedback){
      selectionFeedback.hidden=false;
      selectionFeedback.textContent='Unable to load your plan selection.';
    }
  }
  async function savePlanSelection(code){
    selectionButtons.forEach(button=>{if(button)button.disabled=true;});
    try{
      const {data,error}=await withTimeout(supabase.from('customer_plan_selections')
        .upsert({user_id:user.id,plan_code:code,selected_at:new Date().toISOString()},{onConflict:'user_id'})
        .select('plan_code').single());
      if(error)throw error;
      showSelectedPlan(data.plan_code);
      if(!profileComplete){
        window.location.assign('./profile.html?onboarding=1');
        return;
      }
      if(onboardingPanel&&!onboardingPanel.hidden){
        onboardingPanel.scrollIntoView({behavior:'smooth',block:'nearest'});
      }
      if(membership&&['active','trialing'].includes(membership.status)&&selectionFeedback){
        selectionFeedback.textContent+=' Your existing subscription is unchanged.';
      }
    }catch{
      if(selectionFeedback){
        selectionFeedback.hidden=false;
        selectionFeedback.textContent='Could not save your choice. Please try again.';
      }
    }finally{
      selectionButtons.forEach(button=>{if(button)button.disabled=false;});
    }
  }
  onboardingAction?.addEventListener('click',async event=>{
    if(onboardingAction.textContent!=='Continue to Payment')return;
    event.preventDefault();
    if(!subscriptionCheckoutReady)return;
    onboardingAction.setAttribute('aria-disabled','true');
    if(onboardingStatus)onboardingStatus.textContent='Opening secure checkout…';
    try{
      const {data,error}=await supabase.functions.invoke('subscription-checkout',{method:'POST',body:{}});
      if(error||!data?.checkout_url)throw new Error('Checkout unavailable');
      const stripeUrl=new URL(data.checkout_url);
      if(stripeUrl.protocol!=='https:'||stripeUrl.hostname!=='checkout.stripe.com')
        throw new Error('Unexpected checkout URL');
      window.location.assign(stripeUrl.href);
    }catch{
      if(onboardingStatus)onboardingStatus.textContent='Checkout unavailable. Please try again.';
      onboardingAction.removeAttribute('aria-disabled');
    }
  });
  basicSelectionButton?.addEventListener('click',()=>savePlanSelection('basic_monthly'));
  plusSelectionButton?.addEventListener('click',()=>savePlanSelection('plus_monthly'));
  const pendingPlan=new URLSearchParams(window.location.search).get('choose')||
    sessionStorage.getItem('privacyducks:selected_plan');
  if(['basic_monthly','plus_monthly'].includes(pendingPlan)){
    sessionStorage.removeItem('privacyducks:selected_plan');
    await savePlanSelection(pendingPlan);
  }

}

async function initializeAdminGmail() {
  const btn=document.getElementById('admin-connect-gmail');
  const watch=document.getElementById('admin-watch-gmail');
  const status=document.getElementById('admin-gmail-status');
  if(!btn||!status||btn.dataset.initialized)return;
  btn.dataset.initialized='true';
  const outcome=new URL(window.location.href).searchParams.get('gmail');
  if(outcome){
    const messages={
      connected:'Gmail authorization saved securely. Mailbox monitoring is not active yet.',
      denied:'Gmail authorization was canceled.',
      wrongaccount:'Please authorize support@privacyducks.com, not another Google account.',
      expired:'Connection link expired. Start again.',
      error:'Gmail authorization was not saved. Try again or review connector settings.'
    };
    status.textContent=messages[outcome]||'Gmail authorization was not completed.';
    const current=new URL(window.location.href);
    current.searchParams.delete('gmail');
    window.history.replaceState(null,'',current.toString());
  }
  const call=async action=>{
    const {data,error}=await supabase.functions.invoke('gmail-oauth-start',{
      method:'POST',body:{action}
    });
    if(error||data?.error)throw new Error(data?.error||'Gmail connector is unavailable.');
    return data;
  };
  try{
    const result=await call('status');
    if(result.connected){
      const watching=result.watch_expires_at&&
        new Date(result.watch_expires_at).getTime()>Date.now();
      const parts=['Gmail connected: '+result.email,
        watching?'Monitoring active until '+new Date(result.watch_expires_at).toLocaleString():
        'Gmail monitoring is not active'];
      if(result.last_sync_at)parts.push('Last mailbox sync: '+new Date(result.last_sync_at).toLocaleString());
      parts.push('Notifications pending: '+(result.pending_notifications||0));
      parts.push('Provider replies matched: '+(result.case_replies_linked||0));
      if(result.last_error_code)parts.push('Attention: '+result.last_error_code.replace(/_/g,' '));
      status.textContent=parts.join(' · ');
      btn.textContent='Reconnect Gmail';
      if(watch){
        watch.hidden=false;
        watch.textContent=result.watch_expires_at&&new Date(result.watch_expires_at)>new Date()?
          'Renew Gmail Monitoring':'Start Gmail Monitoring';
      }
    }else if(!outcome)status.textContent='Gmail is not connected.';
  }catch{if(!outcome)status.textContent='Gmail connection status unavailable.';}
  if(watch)watch.addEventListener('click',async()=>{
    watch.disabled=true;
    status.textContent='Requesting Gmail mailbox notifications…';
    try{
      const result=await call('activate_watch');
      if(!result.watch_started)throw new Error('Google did not confirm monitoring.');
      watch.textContent='Renew Gmail Monitoring';
      status.textContent='Gmail watch active until '+
        new Date(result.watch_expires_at).toLocaleString()+
        '. Notifications are queued for verification; case updates are not yet automated.';
    }catch(error){
      status.textContent=error.message||'Could not activate Gmail monitoring.';
    }finally{watch.disabled=false;}
  });
  btn.addEventListener('click',async()=>{
    btn.disabled=true;status.textContent='Opening secure Google authorization…';
    try{
      const result=await call('start');
      const link=new URL(result.authorization_url);
      if(link.protocol!=='https:'||link.hostname!=='accounts.google.com')
        throw new Error('Unexpected Google authorization address.');
      window.location.assign(link.href);
    }catch(error){
      status.textContent=error.message||'Could not start Gmail authorization.';
      btn.disabled=false;
    }
  });
}

function initializeAdminGmailVerification() {
 const root=document.getElementById('admin-mail-verification');
 const feedback=document.getElementById('admin-mail-verification-feedback');
 const check=document.getElementById('admin-mail-check');
 const refresh=document.getElementById('admin-mail-refresh');
 const candidates=document.getElementById('admin-mail-verification-candidates');
 const linked=document.getElementById('admin-mail-verification-linked');
 if(!root||!feedback||!check||!refresh||!candidates||!linked||
    root.dataset.initialized)return;
 root.dataset.initialized='true';
 const stateNames={
  linked_pending_human:'Linked, needs manual verification',
  waiting_for_customer:'Waiting for customer',
  operator_reviewed:'Reviewed by operator (no submission claim)',
  expired:'Verification email expired',
  blocked:'Blocked'
 };
 const stateOptions=[
  ['linked_pending_human','Needs human review'],
  ['waiting_for_customer','Waiting for customer'],
  ['operator_reviewed','Manual review recorded'],
  ['expired','Verification link expired'],
  ['blocked','Blocked']
 ];
 let busy=false,availableJobs=[];
 const call=async body=>{
  const {data,error}=await withTimeout(supabase.functions.invoke(
   'gmail-verification-review',{method:'POST',body}),20000)
   .catch(()=>({data:null,error:true}));
  if(error||data?.error){
   let message=data?.error||'Verification mailbox unavailable.';
   try{
    const detail=await error?.context?.json();
    if(typeof detail?.error==='string')message=detail.error;
   }catch{}
   throw new Error(message);
  }
  return data;
 };
 function hint(parent,message){
  const element=document.createElement('p');
  element.className='app-hint';element.textContent=message;
  parent.append(element);
 }
 function action(label,callback){
  const button=document.createElement('button');
  button.type='button';button.className='listing-secondary';
  button.textContent=label;button.addEventListener('click',callback);
  return button;
 }
 async function load(){
  if(busy)return;
  busy=true;refresh.disabled=true;check.disabled=true;
  feedback.textContent='Checking linked provider verification reviews…';
  try{
   const [status,results]=await Promise.all([
    call({action:'status'}),call({action:'list'})
   ]);
   linked.replaceChildren();
   availableJobs=Array.isArray(results.jobs)?results.jobs:[];
   const rows=Array.isArray(results.reviews)?results.reviews:[];
   feedback.textContent=status.connected&&status.readonly?
    'Read-only mailbox connected: '+status.mailbox+
    '. Provider links are never opened by PrivacyDucks.':
    'The authorized support mailbox needs a read-only connection.';
   if(!rows.length){
    hint(linked,'No provider verification messages are linked to customer cases.');
   }
   let expiring=0,expired=0;
   for(const item of rows){
    if(item.deadline_state==='expiring_soon')expiring++;
    if(item.deadline_state==='expired')expired++;
    const card=document.createElement('div');
    card.className='admin-task-entry';
    const title=document.createElement('strong');
    title.textContent=(item.case_number||'Subscription case')+
     ' · Spy Dialer';
    const detail=document.createElement('small');
    detail.textContent=(stateNames[item.state]||'Review required')+
     ' · received '+new Date(item.received_at).toLocaleDateString();
    card.append(title,detail);
    if(item.expires_at){
     const deadline=document.createElement('p');
     deadline.className='app-hint';
     const label=item.deadline_state==='expired'?'Estimated link expired':
      item.deadline_state==='expiring_soon'?'Urgent: verification window closing':
      item.deadline_state==='manually_reviewed'?'Operator review recorded':
      item.deadline_state==='blocked'?'Blocked from processing':
      'Estimated verification deadline';
     deadline.textContent=label+' · '+new Date(item.expires_at).toLocaleString()+
      '. Deadline calculated from Gmail receipt time, not confirmed provider issuance.';
     card.append(deadline);
    }
    const input=document.createElement('select');
    input.setAttribute('aria-label','Verification review status');
    for(const [value,name] of stateOptions){
     const option=document.createElement('option');
     option.value=value;option.textContent=name;input.append(option);
    }
    input.value=item.state;
    const save=action('Save Review',async()=>{
     if(busy)return;
     busy=true;save.disabled=true;
     feedback.textContent='Saving internal email review state…';
     try{
      await call({action:'review',review_id:item.id,
       state:input.value,expected_version:item.version});
      feedback.textContent='Review recorded. No link opened or provider request submitted.';
     }catch(error){feedback.textContent=error?.message||'Review was not saved.';}
     finally{busy=false;await load();}
    });
    const fields=document.createElement('div');
    fields.className='billing-actions';
    fields.style.cssText='display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.5rem';
    fields.append(input,save);card.append(fields);linked.append(card);
   }
   if(expiring||expired)feedback.textContent+=' · '+expiring+
    ' expiring soon; '+expired+' past estimated deadline.';
  }catch{
   linked.replaceChildren();
   hint(linked,'Verification review status is unavailable.');
   feedback.textContent='Could not check the read-only mailbox. No provider action occurred.';
  }finally{busy=false;refresh.disabled=false;check.disabled=false;}
 }
 function renderCandidates(rows){
  candidates.replaceChildren();
  if(!rows.length){
   hint(candidates,'No eligible authenticated Spy Dialer email headers were found in the last 30 days.');
   return;
  }
  const heading=document.createElement('h3');
  heading.textContent='Possible provider messages';candidates.append(heading);
  hint(candidates,'These are only metadata candidates. Check the original email in the support Gmail account before linking it to the exact authorized customer case.');
  for(const item of rows){
   const isExpired=item.deadline_state==='expired'||item.deadline_state==='unknown';
   const card=document.createElement('div');
   card.className='admin-task-entry';
   const title=document.createElement('strong');
   title.textContent='Spy Dialer · '+item.sender_domain;
   const received=document.createElement('small');
   received.textContent='Received '+new Date(item.received_at).toLocaleString();
   card.append(title,received);
   const deadline=document.createElement('p');
   deadline.className='app-hint';
   deadline.textContent=isExpired?
    'Estimated verification window expired. Request a fresh email from the provider before linking.':
    (item.deadline_state==='expiring_soon'?'Urgent: less than three hours remain. ':
     'Estimated link deadline: ')+new Date(item.expires_at).toLocaleString()+
     '. Calculated from Gmail receipt time.';
   card.append(deadline);
   if(isExpired){candidates.append(card);continue;}
   if(item.suggestion?.requires_manual_confirmation){
    const clue=document.createElement('p');
    clue.className='app-hint';
    clue.textContent='Possible case '+item.suggestion.case_number+
     ' based on an untrusted email subject reference. This is not verified identity or authorization.';
    card.append(clue);
   }
   const select=document.createElement('select');
   select.setAttribute('aria-label','Select authorized customer case');
   const blank=document.createElement('option');
   blank.value='';blank.textContent='Select a verified customer case';
   select.append(blank);
   for(const job of availableJobs){
    const option=document.createElement('option');
    option.value=job.id;
    option.textContent=(job.case_number||'Subscription case')+
     ' · '+job.status.replaceAll('_',' ');
    select.append(option);
   }
   if(item.suggestion&&availableJobs.some(job=>
      job.id===item.suggestion.job_id&&
      job.case_number===item.suggestion.case_number)){
    select.value=item.suggestion.job_id;
   }
   const confirmation=document.createElement('label');
   confirmation.style.cssText='display:flex;align-items:start;gap:.4rem;margin:.6rem 0';
   const checkbox=document.createElement('input');
   checkbox.type='checkbox';
   const wording=document.createElement('span');
   wording.textContent='I inspected this email in Gmail and confirmed it belongs to this exact customer and authorized case.';
   confirmation.append(checkbox,wording);
   const link=action('Link for Manual Review',async()=>{
    if(busy||!select.value||!checkbox.checked)return;
    busy=true;link.disabled=true;
    feedback.textContent='Checking case authorization and email origin…';
    try{
     await call({action:'link',gmail_message_id:item.gmail_message_id,
      job_id:select.value,confirmed_customer_match:checkbox.checked});
     feedback.textContent='Email reference linked for human review. No email link was opened.';
     candidates.replaceChildren();
    }catch(error){feedback.textContent=error?.message||'Unable to link email.';}
    finally{busy=false;await load();}
   });
   link.disabled=true;
   const validate=()=>{link.disabled=busy||!select.value||!checkbox.checked;};
   checkbox.addEventListener('change',validate);
   select.addEventListener('change',validate);
   const group=document.createElement('div');
   group.className='billing-actions';
   group.style.cssText='display:flex;flex-wrap:wrap;gap:.5rem;align-items:center';
   group.append(select,link);
   card.append(group,confirmation);candidates.append(card);
  }
 }
 check.addEventListener('click',async()=>{
  if(busy)return;
  busy=true;check.disabled=true;refresh.disabled=true;
  feedback.textContent='Reading Gmail headers only. No emails or links will be opened.';
  try{
   const data=await call({action:'candidates'});
   renderCandidates(Array.isArray(data.candidates)?data.candidates:[]);
   feedback.textContent='Header review complete. Case matching requires a separate operator confirmation.';
  }catch(error){feedback.textContent=error?.message||'Could not check provider email headers.';}
  finally{busy=false;check.disabled=false;refresh.disabled=false;}
 });
 refresh.addEventListener('click',load);
 void load();
}

function initializeAdminCaseTools() {
 const form=document.getElementById('admin-case-search-form');
 const input=document.getElementById('admin-case-search');
 const feedback=document.getElementById('admin-case-feedback');
 const file=document.getElementById('admin-case-file');
 const notices=document.getElementById('admin-notification-list');
 if(!form||!input||!feedback||!file||!notices||form.dataset.initialized)return;
 form.dataset.initialized='true';
 const call=async body=>{
   const {data,error}=await supabase.functions.invoke('case-admin',{method:'POST',body});
   if(error||data?.error){
     let message=data?.error||'Could not complete request.';
     try{const payload=await error?.context?.json();if(payload?.error)message=payload.error;}catch{}
     throw new Error(message);
   }
   return data;
 };
 const addValue=(root,label,value)=>{
   const row=document.createElement('div');row.className='managed-case-site';
   const key=document.createElement('strong');key.textContent=label;
   const val=document.createElement('span');val.textContent=value==null||value===''?'Not provided':String(value);
   row.append(key,val);root.append(row);
 };
 const heading=(parent,name)=>{
   const el=document.createElement('h3');el.textContent=name;parent.append(el);return el;
 };
 const showCase=(result)=>{
   file.hidden=false;file.replaceChildren();
   const item=result.case,profile=result.profile||{},authorization=result.authorization||{};
   const names=new Map((result.sites||[]).map(x=>[x.slug,x.name]));
   heading(file,'Case '+item.case_number);
   const block=document.createElement('div');block.className='managed-case-sites';
   addValue(block,'Payment',item.payment_status==='paid'?'Confirmed':'Not confirmed');
   addValue(block,'Package',item.service_type==='basic_10'?'Basic Cleanup':item.service_type==='managed_22'?'Legacy Managed Service':item.service_type);
   addValue(block,'Amount','$'+(item.price_cents/100).toFixed(2));
   addValue(block,'Payment date',item.paid_at?new Date(item.paid_at).toLocaleString():'Not recorded');
   addValue(block,'Case status',item.status);
   file.append(block);
   heading(file,'Customer Information');
   const person=document.createElement('div');person.className='managed-case-sites';
   for(const [label,key] of [['First name','first_name'],['Middle name','middle_name'],['Last name','last_name'],
     ['Other name','alternate_name'],['Contact email',null],['Phone','phone'],['Street address','street_address'],
     ['City','city'],['State','state'],['ZIP','postal_code']]){
     addValue(person,label,key===null?result.account_email:profile[key]);
   }
   addValue(person,'Authorization',authorization.revoked_at?'Revoked '+formatDate(authorization.revoked_at):
      authorization.signed_at?'Signed '+formatDate(authorization.signed_at):'Missing');
   file.append(person);
   heading(file,'Provider Tasks');
   const tasks=document.createElement('div');tasks.className='managed-case-sites';
   for(const task of result.tasks||[]){
      addValue(tasks,names.get(task.site_slug)||task.site_slug,task.status.replaceAll('_',' '));
   }
   if(!result.tasks?.length)tasks.textContent='No provider tasks.';
   file.append(tasks);
   heading(file,'Provider Emails');
   const messages=document.createElement('div');messages.className='managed-case-sites';
   for(const msg of result.messages||[]){
     const card=document.createElement('details');card.className='managed-case-card';
     const title=document.createElement('summary');
     title.textContent=(names.get(msg.site_slug)||msg.site_slug)+' · '+msg.direction+' · '+
      formatDate(msg.received_at)+' · '+msg.review_status.replaceAll('_',' ');
     const from=document.createElement('p');from.textContent='From: '+msg.sender_email+' | To: '+msg.recipient_email;
     const subject=document.createElement('strong');subject.textContent=msg.subject;
     const body=document.createElement('pre');body.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:240px;overflow-y:auto';
     body.textContent=msg.body_internal;
     const label=document.createElement('p');label.textContent='Suggested interpretation: '+msg.suggested_outcome.replaceAll('_',' ');
     card.append(title,from,subject,body,label);
     if(msg.review_evidence){const proof=document.createElement('p');proof.textContent='Review evidence: '+msg.review_evidence;card.append(proof);}
     if(msg.direction==='inbound'&&msg.review_status==='awaiting_review'){
       const select=document.createElement('select');
       for(const [value,name] of [['acknowledged','Reviewed, no status change'],['needs_customer','Customer action required'],
           ['request_rejected','Provider declined'],['verified_removed','Verified removed']]){
         const opt=document.createElement('option');opt.value=value;opt.textContent=name;select.append(opt);
       }
       const note=document.createElement('textarea');note.rows=2;note.maxLength=2000;
       note.placeholder='Verification evidence if marking removed';
       const btn=makeAction('Save Review','listing-confirm',async()=>{
         if(select.value==='verified_removed'&&note.value.trim().length<30){
           feedback.textContent='Verified removal requires at least 30 characters of supporting evidence.';return;
         }
         btn.disabled=true;
         try{
           await call({action:'review_provider_reply',message_id:msg.id,decision:select.value,
             verification_evidence:note.value});
           feedback.textContent='Provider response reviewed.';
           await loadCase(item.case_number);
         }catch(err){feedback.textContent=err.message;btn.disabled=false;}
       });
       card.append(select,note,btn);
     }
     messages.append(card);
   }
   if(!result.messages?.length)messages.textContent='No provider emails received or logged.';
   file.append(messages);
   heading(file,'Customer Progress');
   const updates=document.createElement('div');updates.className='managed-case-sites';
   for(const u of result.updates||[])addValue(updates,formatDate(u.created_at)+' · '+(names.get(u.site_slug)||'Case'),u.message);
   if(!result.updates?.length)updates.textContent='No updates yet.';
   file.append(updates);
 };
 async function loadCase(query) {
   file.hidden=true;feedback.textContent='Finding case…';
   try{
     const result=await call({action:'lookup_case',case_query:query});
     input.value=result.case.case_number;
     showCase(result);feedback.textContent='';
   }catch(error){feedback.textContent=error.message||'Case not found.';}
 }
 form.addEventListener('submit',event=>{event.preventDefault();loadCase(input.value);});
 const refresh=async()=>{
   try{
     const result=await call({action:'list_notifications'});
     const rows=result.notifications||[];
     appText('admin-notification-count',String(rows.filter(n=>!n.read_at).length));
     notices.replaceChildren();
     for(const n of rows){
       const line=document.createElement('div');line.className='app-item';
       const info=document.createElement('div');
       const title=document.createElement('strong');title.textContent=n.title;
       const when=document.createElement('small');when.textContent=new Date(n.created_at).toLocaleString()+(n.read_at?' · Read':' · Unread');
       info.append(title,when);
       const actions=document.createElement('div');actions.className='app-item-right';
       if(n.case_number){
         actions.append(makeAction('Open Case','listing-secondary',()=>loadCase(n.case_number)));
       }
       if(!n.read_at){
         const mark=makeAction('Mark Read','listing-secondary',async()=>{
           mark.disabled=true;
           try{await call({action:'mark_notification_read',notification_id:n.id});await refresh();}
           catch{mark.disabled=false;}
         });actions.append(mark);
       }
       line.append(info,actions);notices.append(line);
     }
     if(!rows.length)notices.textContent='No notifications.';
   }catch{notices.textContent='Could not load notifications.';}
 };
 document.getElementById('admin-refresh-notifications')?.addEventListener('click',refresh);
 refresh();
}


function initializeAdminBilling(){
 const section=document.getElementById('admin-billing-panel');
 if(!section||section.dataset.initialized)return;
 section.dataset.initialized='true';
 const feedback=document.getElementById('admin-billing-feedback');
 const summary=document.getElementById('admin-billing-summary');
 const refundList=document.getElementById('admin-refund-list');
 const subList=document.getElementById('admin-subscription-list');
 const filter=document.getElementById('admin-refund-filter');
 const refreshButton=document.getElementById('admin-billing-refresh');
 const dispatchButton=document.getElementById('admin-billing-send');
 let saved=null;
 const create=(tag,cls,text)=>{
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(text!==undefined)el.textContent=String(text);
  return el;
 };
 const show=()=>{
  if(!saved)return;
  refundList.replaceChildren();subList.replaceChildren();summary.replaceChildren();
  const requests=saved.refunds||[],subs=saved.subscriptions||[];
  const needing=requests.filter(r=>r.status==='review_required').length;
  const metrics=[
   ['Refund requests',requests.length],['Needs review',needing],
   ['Recent subscriptions',subs.length],
   ['Emails awaiting delivery',saved.notification_summary?.queued||0]];
  for(const [label,value] of metrics){
   const item=create('div','billing-metric');
   item.append(create('span','billing-metric-label',label),create('strong','',value));
   summary.append(item);
  }
  summary.hidden=false;
  const selected=filter.value;
  const visible=requests.filter(r=>selected==='all'||r.status===selected);
  if(!visible.length)billingRow(refundList,'No matching refund requests',
     'No real refund records match this filter.');
  for(const r of visible){
   const item=create('article','billing-record admin-billing-record');
   const money=Number.isInteger(r.amount_cents)&&r.currency?
    (r.amount_cents/100).toLocaleString(undefined,{style:'currency',
      currency:r.currency.toUpperCase()}):'Amount not verified';
   const heading=create('div','billing-record-title');
   heading.append(create('strong','',r.customer_name+' · '+money),
     create('span','billing-status',r.status.replaceAll('_',' ')));
   item.append(heading);
   item.append(create('p','','Invoice '+r.invoice_id+' · '+
     (r.plan_code==='plus_monthly'?'Plus':r.plan_code==='basic_monthly'?'Basic':'Plan unknown')+
     ' · Requested '+billingDate(r.requested_at)));
   if(r.customer_number)item.append(create('p','billing-record-meta','Customer '+r.customer_number));
   const details=create('p','billing-record-meta',
     'Eligibility: '+r.eligibility.replaceAll('_',' ')+
     ' · Processor refund '+(r.refund_id?'recorded':'not confirmed'));
   item.append(details);
   if(['review_required','pending','submitted'].includes(r.status)){
    const label=create('label','billing-note-label','Internal review note (does not issue a refund)');
    const note=create('textarea','billing-review-note');
    note.rows=2;note.maxLength=1000;note.value=r.review_note||'';
    const save=create('button','listing-secondary','Save Review Note');
    save.type='button';
    const state=create('span','billing-note-status','');
    save.addEventListener('click',async()=>{
     if(note.value.trim().length<5){
      state.textContent='Enter at least five characters.';return;
     }
     save.disabled=true;state.textContent='Saving…';
     try{
      const {data,error}=await supabase.functions.invoke('subscription-billing-admin',
        {method:'POST',body:{action:'save_review_note',invoice_id:r.invoice_id,note:note.value.trim()}});
      if(error||!data?.saved)throw new Error('Save failed');
      r.review_note=note.value.trim();state.textContent=data.message;
     }catch{state.textContent='Review note was not saved.';}
     save.disabled=false;
    });
    item.append(label,note,save,state);
   }else if(r.review_note)item.append(create('p','billing-record-meta','Last internal note: '+r.review_note));
   refundList.append(item);
  }
  if(!subs.length)billingRow(subList,'No subscription records','No verified monthly subscriptions are recorded.');
  for(const sub of subs){
   const row=create('article','billing-record');
   const heading=create('div','billing-record-title');
   heading.append(create('strong','',sub.customer_name),
     create('span','billing-status',String(sub.status).replaceAll('_',' ')));
   row.append(heading,create('p','',
     (sub.plan_code==='plus_monthly'?'Plus':sub.plan_code==='basic_monthly'?'Basic':'Plan unknown')+
     ' · '+(sub.cancel_at_period_end?'Canceling at period end':'Renewal status from processor')+
     ' · Period end '+billingDate(sub.current_period_end)));
   subList.append(row);
  }
 };
 const load=async()=>{
  refreshButton.disabled=true;feedback.textContent='Loading verified billing records…';
  try{
   const {data,error}=await withTimeout(supabase.functions.invoke('subscription-billing-admin',{method:'GET'}),20000);
   if(error||!data?.refunds||!data?.subscriptions)throw new Error('Billing records unavailable');
   saved=data;show();
   feedback.textContent='Showing actual billing records only. Amounts are displayed only when verified against Stripe.';
  }catch{feedback.textContent='Could not load billing records. Verify the administrator service connection.';}
  refreshButton.disabled=false;
 };
 filter.addEventListener('change',show);
 refreshButton.addEventListener('click',load);
 dispatchButton.addEventListener('click',async()=>{
  dispatchButton.disabled=true;feedback.textContent='Checking queued transactional email notices…';
  try{
   const {data,error}=await supabase.functions.invoke('subscription-billing-notifications',
     {method:'POST',body:{}});
   if(error||!data)throw new Error('Delivery unavailable');
   feedback.textContent=data.configured?
     'Email delivery attempted: '+data.sent+' confirmed sent, '+data.failed+' failures, '+
       data.skipped+' recipients not available.':
     'Billing notifications are queued, but an email sender is not yet configured.';
   if(data.configured)await load();
  }catch{feedback.textContent='Could not verify email delivery. No messages are being marked sent.';}
  dispatchButton.disabled=false;
 });
 load();
}


async function initializeAdminMonthlyFulfillment(){
  const root=document.getElementById('admin-monthly-case-list');
  const status=document.getElementById('admin-monthly-status');
  const refreshButton=document.getElementById('admin-monthly-refresh');
  if(!root||!status||!refreshButton)return;
  const statesForTask=['research_needed','manual_action','ready_to_send','submitted','awaiting_reply','customer_action','verified_removed','unable_to_verify','not_found','closed'];
  const statesForCustom=['review_needed','research_needed','manual_action','submitted','awaiting_reply','needs_customer','verified_removed','unable_to_verify','rejected'];
  const field=(label,max=1500)=>{
    const wrapper=document.createElement('label');wrapper.textContent=label;
    const input=document.createElement('input');input.maxLength=max;
    wrapper.append(input);return {wrapper,input};
  };
  async function send(body,output){
    output.textContent='Saving verified operations record…';
    const {data,error}=await supabase.functions.invoke('subscription-fulfillment',{method:'POST',body});
    if(error||!data){
      let reason=data?.error||'Operation unavailable.';
      try{const e=await error?.context?.json();if(e?.error)reason=e.error;}catch{}
      throw Error(reason);
    }
    if(data.error)throw Error(data.error);
    return data;
  }
  const editForm=(caseId,record,kind)=>{
    const form=document.createElement('form');form.className='managed-case-form';
    const statusLabel=document.createElement('label');statusLabel.textContent='Review status';
    const select=document.createElement('select');
    const values=kind==='task'?statesForTask:statesForCustom;
    for(const value of values){
      const opt=document.createElement('option');opt.value=value;opt.textContent=value.replaceAll('_',' ');
      select.append(opt);
    }
    select.value=record.status;statusLabel.append(select);
    const provider=field('Provider submission reference',1500);
    provider.input.value=record.provider_reference||'';
    const verification=field('Independent removal verification',1500);
    verification.input.value=record.verification_reference||'';
    const note=field('Internal review note (not shown to customers)',1500);
    note.input.value=record.internal_note||'';
    const save=document.createElement('button');save.type='submit';save.className='listing-secondary';
    save.textContent='Save actual outcome';
    const result=document.createElement('small');result.setAttribute('role','status');
    form.append(statusLabel,provider.wrapper,verification.wrapper,note.wrapper,save,result);
    form.addEventListener('submit',async event=>{
      event.preventDefault();save.disabled=true;
      try{
        await send({action:kind==='task'?'update_task':'review_custom',
          case_id:caseId,record_id:record.id,status:select.value,
          provider_reference:provider.input.value,verification_reference:verification.input.value,
          internal_note:note.input.value},result);
        result.textContent='Outcome saved.';
        await load();
      }catch(e){result.textContent=e.message||'Could not save.';}
      finally{save.disabled=false;}
    });
    return form;
  };
  async function load(){
    status.textContent='Checking monthly subscription work…';root.replaceChildren();
    try{
      const {data,error}=await withTimeout(supabase.functions.invoke('subscription-fulfillment',{
        method:'POST',body:{action:'admin_list'}
      }));
      if(error||!data?.cases)throw Error('Monthly work queue unavailable');
      const cases=data.cases||[];
      status.textContent=cases.length+' genuine monthly cases. '+
        (data.fulfillment_enabled?'Monthly fulfillment controls available.':
         'Monthly fulfillment activation remains disabled.');
      if(!cases.length){root.textContent='No monthly subscription cases exist yet.';return;}
      for(const item of cases){
        const card=document.createElement('details');card.className='managed-case-card';
        const title=document.createElement('summary');
        title.textContent='Case '+item.case_number+' · '+item.status.replaceAll('_',' ');
        card.append(title);
        const taskList=(data.tasks||[]).filter(t=>t.case_id===item.id);
        const customList=(data.custom_requests||[]).filter(t=>t.case_id===item.id);
        const count=document.createElement('p');
        count.textContent=taskList.length+' provider tasks · '+customList.length+' custom URL reviews';
        card.append(count);
        if(data.fulfillment_enabled&&item.status==='awaiting_review'){
          const activate=document.createElement('button');activate.type='button';
          activate.className='listing-secondary';activate.textContent='Activate approved providers';
          const message=document.createElement('small');message.setAttribute('role','status');
          activate.addEventListener('click',async()=>{
            if(!window.confirm('Create tasks only for approved provider websites for this paid, authorized case?'))return;
            activate.disabled=true;
            try{await send({action:'activate_case',case_id:item.id},message);await load();}
            catch(e){message.textContent=e.message||'Activation unavailable.';activate.disabled=false;}
          });
          card.append(activate,message);
        }
        for(const task of taskList){
          const details=document.createElement('details');details.className='managed-case-card';
          const heading=document.createElement('summary');
          heading.textContent=task.site_slug.replaceAll('-',' ')+' · '+task.status.replaceAll('_',' ');
          details.append(heading);
          if(data.fulfillment_enabled&&item.status==='active')
            details.append(editForm(item.id,task,'task'));
          card.append(details);
        }
        for(const request of customList){
          const details=document.createElement('details');details.className='managed-case-card';
          const heading=document.createElement('summary');
          heading.textContent='Custom: '+request.site_name+' · '+request.status.replaceAll('_',' ');
          details.append(heading);
          const link=document.createElement('a');
          try{const u=new URL(request.listing_url);if(u.protocol==='https:'){
            link.href=u.href;link.target='_blank';link.rel='noopener noreferrer';
            link.textContent='View submitted listing';details.append(link);
          }}catch{}
          if(request.customer_note){
            const note=document.createElement('p');note.textContent=request.customer_note;details.append(note);
          }
          if(data.fulfillment_enabled&&item.status==='active')
            details.append(editForm(item.id,request,'custom'));
          card.append(details);
        }
        root.append(card);
      }
    }catch{status.textContent='Could not load monthly fulfillment records. Refresh to retry.';}
  }
  refreshButton.addEventListener('click',load);
  await load();
}

async function initializeAdminBrowserQueue() {
  const status=document.getElementById('admin-browser-feedback');
  const list=document.getElementById('admin-browser-jobs');
  const select=document.getElementById('admin-browser-candidate');
  const enqueue=document.getElementById('admin-browser-enqueue');
  const refresh=document.getElementById('admin-browser-refresh');
  if(!status||!list||!select||!enqueue||!refresh||refresh.dataset.initialized)return;
  refresh.dataset.initialized='true';
  const labels={
    review_pending:'Waiting for provider review',
    approved_to_prepare:'Approved for supervised preparation',
    needs_operator:'Operator attention required',
    prepared_not_submitted:'Prepared, not submitted',
    blocked:'Blocked',cancelled:'Cancelled'
  };
  const request=async(body)=>{
    const {data,error}=await withTimeout(supabase.functions.invoke(
      'browser-removal-queue',{method:'POST',body}),20000).catch(()=>({data:null,error:true}));
    if(error||data?.error){
      let message=data?.error||'Could not update the browser queue.';
      try{
        const details=await error?.context?.json();
        if(typeof details?.error==='string')message=details.error;
      }catch{}
      throw new Error(message);
    }
    return data;
  };
  let working=false;
  async function load() {
    if(working)return;
    working=true;
    refresh.disabled=true;enqueue.disabled=true;
    status.textContent='Checking authorized browser preparation work…';
    try {
      const {jobs=[],candidates=[]}=await request({action:'list'});
      select.replaceChildren();
      const first=document.createElement('option');
      first.value='';first.textContent=candidates.length?
        'Choose a confirmed listing':'No eligible paid, authorized listings';
      select.append(first);
      for(const candidate of candidates){
        const option=document.createElement('option');
        option.value=candidate.task_id+'|'+candidate.finding_id;
        option.textContent=(candidate.case_number||'Pending case number')+
          ' · '+candidate.site_name;
        select.append(option);
      }
      list.replaceChildren();
      if(!jobs.length) {
        const empty=document.createElement('p');
        empty.className='app-hint';
        empty.textContent='No browser preparation jobs have been queued.';
        list.append(empty);
      }
      for(const job of jobs){
        const card=document.createElement('div');
        card.className='admin-task-entry';
        const heading=document.createElement('strong');
        heading.textContent=(job.case_number||'Subscription case')+
          ' · '+job.site_slug;
        const meta=document.createElement('small');
        meta.textContent=(labels[job.status]||'Requires review')+
          ' · '+new Date(job.created_at).toLocaleDateString();
        card.append(heading,meta);
        const actions=document.createElement('div');
        actions.className='billing-actions';
        actions.style.cssText='display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.5rem';
        const addAction=(label,decision)=>{
          const button=document.createElement('button');
          button.type='button';
          button.className='listing-secondary';
          button.textContent=label;
          button.addEventListener('click',async()=>{
            if(working)return;
            working=true;button.disabled=true;
            status.textContent='Saving administrator review…';
            try{
              await request({action:'review',job_id:job.id,decision});
              status.textContent='Review saved. No provider request was sent.';
            }catch(e){status.textContent=e.message||'Review could not be saved.';}
            finally{working=false;await load();}
          });
          actions.append(button);
        };
        if(['review_pending','needs_operator'].includes(job.status))
          addAction('Approve preparation','approve_prepare');
        if(['review_pending','approved_to_prepare'].includes(job.status))
          addAction('Needs operator','needs_operator');
        if(!['cancelled','prepared_not_submitted','blocked'].includes(job.status)){
          addAction('Block','block');
          addAction('Cancel','cancel');
        }
        if(actions.childElementCount)card.append(actions);
        list.append(card);
      }
      status.textContent=jobs.length+' review job'+(jobs.length===1?'':'s')+
        ' · '+candidates.length+' eligible listing'+(candidates.length===1?'':'s')+
        '. Outbound browser submissions remain disabled.';
    }catch{
      status.textContent='The protected browser queue is unavailable. No provider submission was attempted.';
    }finally{
      working=false;refresh.disabled=false;
      enqueue.disabled=!select.value;
    }
  }
  select.addEventListener('change',()=>{enqueue.disabled=working||!select.value;});
  enqueue.addEventListener('click',async()=>{
    if(working||!select.value)return;
    const [task_id,finding_id]=select.value.split('|');
    working=true;enqueue.disabled=true;
    status.textContent='Checking payment, authorization and exact listing…';
    try{
      await request({action:'enqueue',task_id,finding_id});
      status.textContent='Review task created. No form was submitted.';
    }catch(e){status.textContent=e.message||'Could not queue the task.';}
    finally{working=false;await load();}
  });
  refresh.addEventListener('click',load);
  await load();
}

function initializeAdminVerificationCenter(){
 const rulesList=document.getElementById('admin-verification-rules-list');
 const rulesFeedback=document.getElementById('admin-verification-rules-feedback');
 const rulesRefresh=document.getElementById('admin-verification-rules-refresh');
 const jobSelect=document.getElementById('admin-verification-job');
 const methodSelect=document.getElementById('admin-verification-method');
 const confirmed=document.getElementById('admin-verification-confirm');
 const assign=document.getElementById('admin-verification-assign-button');
 const assignRefresh=document.getElementById('admin-verification-assign-refresh');
 const assignFeedback=document.getElementById('admin-verification-assign-feedback');
 const activeList=document.getElementById('admin-verification-active-list');
 if(!rulesList||!rulesFeedback||!rulesRefresh||!jobSelect||!methodSelect||
    !confirmed||!assign||!assignRefresh||!assignFeedback||!activeList||
    rulesRefresh.dataset.initialized)return;
 rulesRefresh.dataset.initialized='true';
 const methodNames={
  agent_email:'Agent email',customer_email:'Customer email',sms:'SMS',
  captcha:'CAPTCHA / human check',identity:'Customer identity',
  phone_call:'Phone call',other:'Other verified method'
 };
 const policyLabels={
  agent_policy:[
   ['unknown','Unknown'],['permitted','Permitted by provider'],
   ['conditional','Conditional'],['not_permitted','Not permitted']
  ],
  retry_policy:[
   ['unknown','Unknown'],['permitted','New attempt permitted'],
   ['human_review','Human review required'],['prohibited','Do not retry']
  ],
  session_handoff:[
   ['unknown','Unknown'],['permitted','Provider permits handoff'],
   ['prohibited','Provider does not permit handoff']
  ]
 };
 const statuses=[
  ['needs_review','Research required'],['reviewed','Official source reviewed'],
  ['blocked','Do not use']
 ];
 const customerMethods=['customer_email','sms','captcha','identity','phone_call','other'];
 let rules=[],jobs=[],loading=false;
 const call=async body=>{
  const {data,error}=await withTimeout(supabase.functions.invoke('verification-center',{
   method:'POST',body}),20000).catch(()=>({data:null,error:true}));
  if(error||data?.error)throw new Error(data?.error||'Verification service unavailable.');
  return data;
 };
 function makeSelect(choices,current,caption){
  const select=document.createElement('select');
  select.setAttribute('aria-label',caption);
  for(const [value,label] of choices){
   const option=document.createElement('option');option.value=value;
   option.textContent=label;select.append(option);
  }
  select.value=current;
  return select;
 }
 function labelled(name,control){
  const label=document.createElement('label');
  label.textContent=name+' ';label.append(control);return label;
 }
 function providerLink(url,label){
  try{
   const u=new URL(url);
   if(u.protocol!=='https:')return null;
   const link=document.createElement('a');link.href=u.href;
   link.target='_blank';link.rel='noopener noreferrer';link.textContent=label;
   return link;
  }catch{return null;}
 }
 function renderRules(){
  rulesList.replaceChildren();
  const count=document.createElement('p');count.className='app-hint';
  count.textContent=rules.filter(x=>x.rule_status==='reviewed').length+
   ' reviewed · '+rules.filter(x=>x.rule_status==='needs_review').length+
   ' requiring research · '+rules.length+' tracked.';
  rulesList.append(count);
  for(const rule of rules){
   const details=document.createElement('details');details.className='admin-task-entry';
   const summary=document.createElement('summary');
   summary.textContent=rule.provider+' · '+
    (rule.rule_status==='reviewed'?'Reviewed':rule.rule_status==='blocked'?'Blocked':'Needs research');
   details.append(summary);
   const info=document.createElement('p');info.className='app-hint';
   info.textContent='Do not assume agent permission, challenge deadlines or resend rules without checking an official provider source.';
   details.append(info);
   const official=providerLink(rule.official_url,'Open current provider instructions');
   if(official)details.append(official);
   const form=document.createElement('div');form.className='billing-actions';
   form.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:.7rem;margin:.7rem 0';
   const state=makeSelect(statuses,rule.rule_status,'Review status');
   form.append(labelled('Review status',state));
   const selections={};
   for(const key of ['agent_policy','retry_policy','session_handoff']){
    selections[key]=makeSelect(policyLabels[key],rule[key],key.replaceAll('_',' '));
    form.append(labelled(key.replaceAll('_',' '),selections[key]));
   }
   const deadline=document.createElement('input');deadline.type='number';
   deadline.min='1';deadline.max='43200';deadline.step='1';deadline.placeholder='Unknown';
   deadline.value=rule.deadline_minutes??'';
   form.append(labelled('Verified link lifetime (minutes)',deadline));
   const proof=document.createElement('input');proof.type='url';
   proof.placeholder='https://provider.example/official-documentation';
   proof.value=rule.reference_url||'';proof.style.width='100%';
   form.append(labelled('Official evidence URL (same provider domain)',proof));
   details.append(form);
   const methodsLabel=document.createElement('p');methodsLabel.className='app-hint';
   methodsLabel.textContent='Verification methods actually documented (select all confirmed):';
   details.append(methodsLabel);
   const checks=new Map(),checksBox=document.createElement('div');
   checksBox.style.cssText='display:flex;flex-wrap:wrap;gap:.6rem';
   for(const [value,label] of Object.entries(methodNames)){
    const checkbox=document.createElement('input');checkbox.type='checkbox';
    checkbox.checked=(rule.methods||[]).includes(value);
    const container=document.createElement('label');
    container.style.cssText='display:flex;gap:.3rem;align-items:center';
    const span=document.createElement('span');span.textContent=label;
    container.append(checkbox,span);checksBox.append(container);checks.set(value,checkbox);
   }
   details.append(checksBox);
   const confirmLabel=document.createElement('label');
   confirmLabel.style.cssText='display:flex;align-items:start;gap:.5rem;margin:.8rem 0';
   const confirmation=document.createElement('input');confirmation.type='checkbox';
   const copy=document.createElement('span');
   copy.textContent='I checked this official provider source and these rules myself. This does not authorize unattended provider submissions.';
   confirmLabel.append(confirmation,copy);details.append(confirmLabel);
   const save=document.createElement('button');save.type='button';
   save.className='listing-secondary';save.textContent='Save Provider Rules';
   const message=document.createElement('p');message.className='app-hint';
   save.addEventListener('click',async()=>{
    if(loading)return;
    if(state.value==='reviewed'&&!confirmation.checked){
     message.textContent='Inspect the official provider instructions and confirm review first.';return;
    }
    const minutes=deadline.value.trim()?Number(deadline.value):null;
    loading=true;save.disabled=true;
    message.textContent='Validating provider research…';
    try{
     await call({
      action:'admin_rule_save',site_slug:rule.site_slug,
      expected_version:rule.version,rule_status:state.value,
      methods:[...checks].filter(([,control])=>control.checked).map(([key])=>key),
      agent_policy:selections.agent_policy.value,
      retry_policy:selections.retry_policy.value,
      session_handoff:selections.session_handoff.value,
      deadline_minutes:minutes,reference_url:proof.value.trim()||null,
      reviewed_official_source:confirmation.checked
     });
     message.textContent='Rule saved for internal human review. No provider request was sent.';
    }catch(error){message.textContent=error?.message||'Rule could not be saved.';}
    finally{loading=false;save.disabled=false;await loadRules();}
   });
   details.append(save,message);
   rulesList.append(details);
  }
 }
 async function loadRules(){
  rulesRefresh.disabled=true;rulesFeedback.textContent='Reading private provider rules…';
  try{
   const data=await call({action:'admin_rules'});
   rules=Array.isArray(data.rules)?data.rules:[];
   renderRules();
   rulesFeedback.textContent='Rules are guidance only. Provider automation is disabled.';
  }catch{
   rulesList.replaceChildren();
   rulesFeedback.textContent='Provider rules unavailable. Refresh and try again.';
  }finally{rulesRefresh.disabled=false;updateMethods();}
 }
 function updateMethods(){
  const previousMethod=methodSelect.value;
  methodSelect.replaceChildren();
  const item=jobs.find(x=>x.job_id===jobSelect.value);
  const rule=rules.find(x=>x.site_slug===item?.site_slug&&x.rule_status==='reviewed');
  const available=rule?(rule.methods||[]).filter(x=>customerMethods.includes(x)):[];
  const blank=document.createElement('option');blank.value='';
  blank.textContent=available.length?'Select verification method':'No reviewed customer method';
  methodSelect.append(blank);
  for(const name of available){
   const option=document.createElement('option');
   option.value=name;option.textContent=methodNames[name]||name;
   methodSelect.append(option);
  }
  methodSelect.value=available.includes(previousMethod)?previousMethod:'';
  assign.disabled=!jobSelect.value||!methodSelect.value||!confirmed.checked||loading;
 }
 function renderActions(rows){
  activeList.replaceChildren();
  if(!rows.length){
   const empty=document.createElement('p');empty.className='app-hint';
   empty.textContent='No customer verification requests assigned.';activeList.append(empty);
  }
  const providerName=new Map(rules.map(r=>[r.site_slug,r.provider]));
  for(const item of rows){
   const card=document.createElement('div');card.className='admin-task-entry';
   const heading=document.createElement('strong');
   heading.textContent=(providerName.get(item.site_slug)||item.site_slug)+
    ' · '+(methodNames[item.verification_method]||'Verification');
   const meta=document.createElement('p');meta.className='app-hint';
   meta.textContent='Status: '+item.state.replaceAll('_',' ')+
    ' · This does not confirm provider submission.';
   card.append(heading,meta);
   if(item.dashboard_followup_at){
    const due=document.createElement('p');due.className='app-hint';
    due.textContent=(item.dashboard_followup_due?'Dashboard follow-up DUE: ':'Dashboard check-in planned for ')+
      new Date(item.dashboard_followup_at).toLocaleString()+
      '. No notification has been delivered.';
    card.append(due);
   }
   if(item.provider_deadline_at){
    const deadline=document.createElement('p');deadline.className='app-hint';
    deadline.textContent=(item.provider_status==='expired'?'Estimated provider challenge EXPIRED':
     item.provider_status==='urgent'?'URGENT provider challenge deadline':
     item.provider_status==='expiring_soon'?'Provider deadline approaching':
     'Provider challenge estimated deadline')+' · '+
     new Date(item.provider_deadline_at).toLocaleString();
    card.append(deadline);
   }
   const reviewed=rules.find(r=>r.site_slug===item.site_slug&&
    r.rule_status==='reviewed'&&Number.isInteger(r.deadline_minutes));
   if(reviewed&&!item.provider_deadline_at&&
      !['expired','closed'].includes(item.state)){
    const timing=document.createElement('div');timing.className='billing-actions';
    timing.style.cssText='display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin:.5rem 0';
    const stamp=document.createElement('input');stamp.type='datetime-local';
    stamp.setAttribute('aria-label','Actual provider challenge issue date and time');
    const att=document.createElement('input');att.type='checkbox';
    const confirmation=document.createElement('label');
    confirmation.style.cssText='display:flex;gap:.35rem;align-items:start';
    const label=document.createElement('span');
    label.textContent='I personally checked that a genuine provider challenge was issued at this time.';
    confirmation.append(att,label);
    const record=document.createElement('button');record.type='button';
    record.className='listing-secondary';record.textContent='Record Actual Challenge Time';
    const send=async()=>{
     if(loading||!att.checked||!stamp.value)return;
     const issued=new Date(stamp.value);
     if(Number.isNaN(issued.getTime()))return;
     loading=true;record.disabled=true;
     try{
      await call({action:'admin_record_challenge',action_id:item.id,
       expected_version:item.version,issued_at:issued.toISOString(),
       confirmed_actual_provider_challenge:att.checked});
      assignFeedback.textContent='Actual challenge timing recorded for internal deadline tracking. No provider contacted.';
     }catch(error){
      assignFeedback.textContent=error?.message||'Cannot record challenge time.';
     }finally{loading=false;await loadJobs();}
    };
    record.addEventListener('click',send);
    timing.append(stamp,confirmation,record);card.append(timing);
    const hint=document.createElement('p');hint.className='app-hint';
    hint.textContent='Reviewed provider rule: '+reviewed.deadline_minutes+
      ' minutes. Record timing ONLY after real issuance. No emails or codes are stored.';
    card.append(hint);
   }
   if(!['closed','expired'].includes(item.state)){
    const controls=document.createElement('div');controls.className='billing-actions';
    controls.style.cssText='display:flex;flex-wrap:wrap;gap:.5rem';
    for(const [value,title] of [['closed','Close internal review'],['expired','Mark request expired']]){
     const button=document.createElement('button');button.type='button';
     button.className='listing-secondary';button.textContent=title;
     button.addEventListener('click',async()=>{
      if(loading||!window.confirm('Change only this internal verification readiness status? No provider action will occur.'))return;
      loading=true;button.disabled=true;
      try{
       await call({action:'admin_close',action_id:item.id,
        expected_version:item.version,state:value});
       assignFeedback.textContent='Internal review updated. No removal was submitted.';
      }catch(error){assignFeedback.textContent=error?.message||'Unable to save review.';}
      finally{loading=false;await loadJobs();}
     });
     controls.append(button);
    }
    card.append(controls);
   }
   activeList.append(card);
  }
 }
 async function loadJobs(){
  assignRefresh.disabled=true;assignFeedback.textContent='Checking actual paid authorized cases…';
  try{
   const data=await call({action:'admin_actions'});
   jobs=Array.isArray(data.eligible_jobs)?data.eligible_jobs:[];
   const actions=Array.isArray(data.actions)?data.actions:[];
   jobSelect.replaceChildren();
   const option=document.createElement('option');option.value='';
   option.textContent=jobs.length?'Select eligible case':'No eligible paid cases';
   jobSelect.append(option);
   for(const j of jobs){
    const entry=document.createElement('option');entry.value=j.job_id;
    entry.textContent=(j.case_number||'Case')+' · '+j.provider;
    jobSelect.append(entry);
   }
   renderActions(actions);
   assignFeedback.textContent=jobs.length?
    'Choose the exact case and approved provider rule before assignment.':
    'No verified, authorized paid browser jobs are available for assignment.';
  }catch{
   jobs=[];jobSelect.replaceChildren();activeList.replaceChildren();
   assignFeedback.textContent='Could not load assignments. No provider action occurred.';
  }finally{assignRefresh.disabled=false;confirmed.checked=false;updateMethods();}
 }
 const emailSend=document.getElementById('admin-verification-mail-send');
 const emailStatus=document.getElementById('admin-verification-mail-status');
 if(emailSend&&emailStatus)emailSend.addEventListener('click',async()=>{
  if(loading||emailSend.disabled)return;
  if(!window.confirm('Send generic verification reminders only to explicitly opted-in customers with real, eligible requests? No codes or provider submissions will be sent.'))return;
  loading=true;emailSend.disabled=true;
  emailStatus.textContent='Checking consent, payment, provider challenges, and duplicate deliveries…';
  try{
   const result=await call({action:'admin_send_due_verification_emails',
    confirm_send_due:true});
   if(!result.configured){
    emailStatus.textContent='Outbound mail sender is not configured. No emails sent.';
   }else{
    emailStatus.textContent=(result.sent||0)+' confirmed sent · '+
     (result.skipped||0)+' skipped · '+(result.needs_review||0)+
     ' need manual delivery review. No provider verification occurred.';
   }
  }catch(error){
   emailStatus.textContent=error?.message||'Could not check eligible reminders. No result confirmed.';
  }finally{loading=false;emailSend.disabled=false;}
 });
 assign.addEventListener('click',async()=>{
  if(loading||assign.disabled)return;
  loading=true;assign.disabled=true;
  assignFeedback.textContent='Checking consent, customer job and reviewed provider rules…';
  try{
   await call({action:'admin_assign',job_id:jobSelect.value,
    verification_method:methodSelect.value,confirmed_customer_case:confirmed.checked});
   assignFeedback.textContent='Customer verification assigned for human readiness only. No message or code was sent.';
  }catch(error){assignFeedback.textContent=error?.message||'Assignment failed.';}
  finally{loading=false;await loadJobs();}
 });
 jobSelect.addEventListener('change',()=>{confirmed.checked=false;methodSelect.value='';updateMethods();});
 methodSelect.addEventListener('change',updateMethods);
 confirmed.addEventListener('change',updateMethods);
 rulesRefresh.addEventListener('click',loadRules);
 assignRefresh.addEventListener('click',loadJobs);
 void Promise.all([loadRules(),loadJobs()]);
}

async function initializeAdminOperatorReviews() {
 const root=document.getElementById('admin-operator-items');
 const feedback=document.getElementById('admin-operator-feedback');
 const refresh=document.getElementById('admin-operator-refresh');
 const summary=document.getElementById('admin-operator-summary');
 const events=document.getElementById('admin-operator-events');
 if(!root||!feedback||!refresh||!summary||!events||
   refresh.dataset.initialized)return;
 refresh.dataset.initialized='true';
 const steps=[
  ['human_challenge','Human challenge / CAPTCHA'],
  ['agent_email_link','Authorized agent email link'],
  ['customer_identity','Customer identity verification'],
  ['final_submission_review','Final submission review'],
  ['manual_followup','Manual provider follow-up'],
  ['on_hold','On hold']
 ];
 const states=[
  ['needs_operator','Needs operator'],
  ['waiting_customer','Waiting for customer'],
  ['waiting_provider','Waiting for provider'],
  ['reviewed_manual_step','Manual step reviewed'],
  ['blocked','Blocked']
 ];
 const queueLabels={
  review_pending:'Queue review pending',
  approved_to_prepare:'Preparation approved',
  needs_operator:'Operator attention needed',
  prepared_not_submitted:'Prepared, not submitted',
  blocked:'Blocked',cancelled:'Cancelled'
 };
 let working=false;
 const call=async body=>{
  const {data,error}=await withTimeout(supabase.functions.invoke(
    'operator-verification',{method:'POST',body}),20000)
    .catch(()=>({data:null,error:true}));
  if(error||data?.error){
   let message=data?.error||'Operator verification is unavailable.';
   try{
    const detail=await error?.context?.json();
    if(typeof detail?.error==='string')message=detail.error;
   }catch{}
   throw new Error(message);
  }
  return data;
 };
 function selectControl(choices,value){
  const element=document.createElement('select');
  for(const [id,name] of choices){
   const option=document.createElement('option');
   option.value=id;option.textContent=name;
   element.append(option);
  }
  element.value=value;
  return element;
 }
 async function load(){
  if(working)return;
  working=true;refresh.disabled=true;
  feedback.textContent='Checking actual operator review tasks…';
  try{
   const data=await call({action:'list'});
   const rows=Array.isArray(data.items)?data.items:[];
   const history=Array.isArray(data.recent_events)?data.recent_events:[];
   const active=rows.filter(item=>item.editable);
   root.replaceChildren();
   summary.hidden=false;
   summary.textContent=active.length+' requiring operator attention · '+
     rows.length+' total browser queue jobs.';
   if(!rows.length){
    const message=document.createElement('p');
    message.className='app-hint';
    message.textContent='No customer browser jobs are awaiting human review.';
    root.append(message);
   }
   for(const item of rows){
    const card=document.createElement('div');
    card.className='admin-task-entry';
    const title=document.createElement('strong');
    title.textContent=(item.case_number||'Subscription case')+' · '+item.provider;
    const meta=document.createElement('small');
    meta.textContent=(queueLabels[item.queue_status]||'Queue review')+
      ' · '+(item.updated_at?
       'Last reviewed '+new Date(item.updated_at).toLocaleDateString():
       'Not yet assigned');
    card.append(title,meta);
    const fields=document.createElement('div');
    fields.style.cssText='display:flex;flex-wrap:wrap;gap:.65rem;align-items:end;margin-top:.65rem';
    const stageLabel=document.createElement('label');
    stageLabel.textContent='Required action ';
    const stage=selectControl(steps,item.stage);
    stage.setAttribute('aria-label','Human verification step for '+(item.case_number||'case'));
    stageLabel.append(stage);
    const stateLabel=document.createElement('label');
    stateLabel.textContent='Review status ';
    const state=selectControl(states,item.state);
    state.setAttribute('aria-label','Verification status for '+(item.case_number||'case'));
    stateLabel.append(state);
    fields.append(stageLabel,stateLabel);
    const save=document.createElement('button');
    save.type='button';save.className='listing-secondary';
    save.textContent='Save Review';
    save.disabled=!item.editable;
    save.addEventListener('click',async()=>{
     if(working)return;
     working=true;save.disabled=true;
     feedback.textContent='Checking case and saving internal review status…';
     try{
      await call({action:'save',job_id:item.job_id,
       stage:stage.value,state:state.value,expected_version:item.version});
      feedback.textContent='Internal review saved. No submission or removal was recorded.';
     }catch(error){
      feedback.textContent=error?.message||'Review was not saved.';
     }finally{working=false;await load();}
    });
    fields.append(save);card.append(fields);root.append(card);
   }
   events.replaceChildren();
   if(history.length){
    const title=document.createElement('h3');
    title.textContent='Recent review changes';events.append(title);
    const reference=new Map(rows.map(item=>[item.job_id,
      (item.case_number||'Subscription case')+' · '+item.provider]));
    for(const event of history.slice(0,8)){
     const note=document.createElement('p');
     note.className='app-hint';
     const stageName=steps.find(x=>x[0]===event.stage)?.[1]||'Review';
     const stateName=states.find(x=>x[0]===event.state)?.[1]||'Updated';
     note.textContent=(reference.get(event.job_id)||'Case')+' · '+
       stageName+' · '+stateName+' · '+
       new Date(event.recorded_at).toLocaleString();
     events.append(note);
    }
   }
   feedback.textContent='Manual review tracking only. No provider form or email was submitted.';
  }catch{
   root.replaceChildren();
   summary.hidden=true;
   events.replaceChildren();
   feedback.textContent='Operator review unavailable. Refresh to retry; no provider action occurred.';
  }finally{
   working=false;refresh.disabled=false;
  }
 }
 refresh.addEventListener('click',load);
 await load();
}

async function initializeAdminOperations(user) {
  const access=document.getElementById('admin-access-state');
  const {data:role,error:roleError}=await withTimeout(supabase.from('case_administrators').select('user_id').eq('user_id',user.id).maybeSingle());
  const nav=document.getElementById('admin-nav');
  if(role&&!roleError&&nav)nav.hidden=false;
  if(roleError||!role){if(access)access.textContent='Administrator access required.';return;}
  initializeAdminBilling();
  initializeAdminMonthlyFulfillment();
  void initializeAdminBrowserQueue();
  void initializeAdminOperatorReviews();
  initializeAdminCaseTools();
  initializeAdminGmail();
  initializeAdminGmailVerification();
  initializeAdminVerificationCenter();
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
      return buildRow((c.case_number?'Case '+c.case_number+' · ':'')+
        (person?[person.first_name,person.last_name].filter(Boolean).join(' '):'Customer'),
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
      const guidance=providerTaskGuidance(task.site_slug,channel,letter?.delivery_status,paid,revoked);
      const nextAction=document.createElement('div');nextAction.className='provider-research-entry';
      const nextHeading=document.createElement('strong');nextHeading.textContent='Next action: '+guidance.headline;
      const nextDescription=document.createElement('p');nextDescription.textContent=guidance.detail;
      const nextCustomer=document.createElement('p');
      if(guidance.customerStep)nextCustomer.textContent='Verification requirements: '+guidance.customerStep;
      nextAction.append(nextHeading,nextDescription);
      if(guidance.customerStep)nextAction.append(nextCustomer);
      if(guidance.instructionsUrl){
        try{
          const url=new URL(guidance.instructionsUrl);
          if(url.protocol==='https:'&&!url.username&&!url.password){
            const guideLink=document.createElement('a');
            guideLink.href=url.href;guideLink.target='_blank';guideLink.rel='noopener noreferrer';
            guideLink.textContent=guidance.approved?'Open reviewed provider route':'View provider instructions (not approved for submission)';
            nextAction.append(guideLink);
          }
        }catch{}
      }
      const prep=document.createElement('details');prep.className='provider-channel-editor';
      const prepLabel=document.createElement('summary');
      prepLabel.textContent='Prepare submission and verification';
      prep.append(prepLabel);
      const checklist=document.createElement('div');checklist.className='provider-research-entry';
      const listing=document.createElement('p');
      listing.textContent=task.listing_url
        ?'Exact listing: '+task.listing_url
        :'No exact listing URL recorded. Verify the listing before preparing a submission.';
      checklist.append(listing);
      if(task.listing_url){
        try{
          const u=new URL(task.listing_url);
          if(u.protocol==='https:'&&!u.username&&!u.password){
            const link=document.createElement('a');link.href=u.href;
            link.target='_blank';link.rel='noopener noreferrer';link.textContent='View exact customer listing';
            checklist.append(link);
          }
        }catch{}
      }
      const processNotice=document.createElement('p');
      processNotice.textContent='Preparation does not submit a request. Confirm the listing, current customer authorization, provider permission, and any required customer verification before using the official route.';
      checklist.append(processNotice);
      if(letter){
        const preview=document.createElement('details');
        const summary=document.createElement('summary');summary.textContent='Review prepared request';
        const subject=document.createElement('p');subject.textContent='Subject: '+letter.subject;
        const body=document.createElement('pre');body.textContent=letter.body;
        body.style.whiteSpace='pre-wrap';body.style.overflowWrap='anywhere';
        preview.append(summary,subject,body);checklist.append(preview);
      }
      const verifyLabel=document.createElement('label');verifyLabel.textContent='Before recording a real submission:';
      const verified=document.createElement('input');verified.type='checkbox';
      verified.id='verify-task-'+task.id;
      const verifiedText=document.createElement('span');
      verifiedText.textContent='I verified the matching listing, valid authorization, accepted provider route, and actual provider submission receipt.';
      verifyLabel.prepend(verified);verifyLabel.append(verifiedText);
      checklist.append(verifyLabel);prep.append(checklist);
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
        if(!verified.checked){meta.textContent='Check the submission verification box before recording a receipt.';prep.open=true;verified.focus();return;}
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
      item.append(title,meta,nextAction,prep,row);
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
  if (page !== 'home' && page !== 'why' && page !== 'faq' && page !== 'refund-policy' && !['privacy-policy','terms-of-service','removal-authorization'].includes(page) && page !== 'profile' && !appPageNames.has(page)) {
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
  } else if ((page === 'home' || page === 'why' || page === 'faq' || page === 'refund-policy' || ['privacy-policy','terms-of-service','removal-authorization'].includes(page)) && !user) {
    // The homepage is public. Visitors may browse and use the account card without a session.
  } else if (!user && (!error || error.name === 'AuthSessionMissingError' || error.status === 401 || error.status === 403)) {
    go(signIn);
  } else if (!user) {
    const authFeedback = status || document.querySelector('#app-status');
    if (authFeedback) authFeedback.textContent = 'We couldn’t verify your session. Refresh to try again.';
  } else {
    if (page === 'home' || page === 'why' || page === 'faq' || page === 'refund-policy' || ['privacy-policy','terms-of-service','removal-authorization'].includes(page)) {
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
