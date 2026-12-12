// Real account client: credentials go only to same-origin auth endpoints; tokens stay in HttpOnly cookies.
import { initChrome } from './core.js';
const initialResetToken = new URLSearchParams(location.hash.slice(1)).get('reset') || '';
if (initialResetToken) history.replaceState(null, '', location.pathname + location.search);
initChrome();
const bn = document.documentElement.lang === 'bn';
const tr = (en, bangla) => bn ? bangla : en;
const tabs = [...document.querySelectorAll('[data-account-tab]')];
const status = document.getElementById('accountStatus');
function show(view, focus = false) {
  if (!['signin', 'signup', 'reset', 'newpassword'].includes(view)) view = 'signin';
  document.querySelectorAll('[data-account-panel]').forEach(panel => { panel.hidden = panel.dataset.accountPanel !== view; });
  tabs.forEach(tab => { const active = tab.dataset.accountTab === view; tab.setAttribute('aria-selected', String(active)); tab.tabIndex = active || (view === 'reset' && tab.dataset.accountTab === 'signin') ? 0 : -1; });
  status.textContent = '';
  // Discard secret values when changing views; browser password managers remain available.
  document.querySelectorAll('input[type="password"], [data-password-visible]').forEach(input => { input.value = ''; input.type = 'password'; delete input.dataset.passwordVisible; });
  document.querySelectorAll('[data-password-toggle]').forEach(button => { button.textContent = tr('Show', 'দেখুন'); button.setAttribute('aria-pressed', 'false'); });
  document.querySelectorAll('.account-caps').forEach(node => { node.hidden = true; });
  updatePasswordFeedback();
  if (focus) document.querySelector(`[data-account-panel="${view}"] input`)?.focus();
}
tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => show(tab.dataset.accountTab));
  tab.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const n = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : 1 - index;
    show(tabs[n].dataset.accountTab); tabs[n].focus();
  });
});
document.querySelectorAll('[data-account-view]').forEach(button => button.addEventListener('click', () => show(button.dataset.accountView, true)));
document.querySelectorAll('[data-password-toggle]').forEach(button => {
  const input = document.getElementById(button.dataset.passwordToggle);
  button.setAttribute('aria-controls', input.id);
  button.setAttribute('aria-label', tr('Show or hide password', 'পাসওয়ার্ড দেখুন বা লুকান'));
  button.addEventListener('click', () => {
    const visible = input.type === 'password'; input.type = visible ? 'text' : 'password';
    if (visible) input.dataset.passwordVisible = 'true'; else delete input.dataset.passwordVisible;
    button.textContent = visible ? tr('Hide', 'লুকান') : tr('Show', 'দেখুন'); button.setAttribute('aria-pressed', String(visible));
  });
});
const password = document.getElementById('signupPassword'), confirm = document.getElementById('signupConfirm');
const validateMatch = () => confirm.setCustomValidity(confirm.value && password.value !== confirm.value ? tr('Passwords do not match.', 'পাসওয়ার্ড মেলেনি।') : '');
function updatePasswordFeedback() {
  validateMatch();
  const meter = document.getElementById('passwordLengthMeter');
  meter.value = Math.min(password.value.length, 12);
  document.getElementById('passwordLength').textContent = password.value.length >= 12
    ? tr('Length requirement met. Use a unique passphrase.', 'দৈর্ঘ্যের শর্ত পূরণ হয়েছে। আলাদা পাসফ্রেজ ব্যবহার করুন।')
    : tr(`${12 - password.value.length} more characters needed`, `আরও ${12 - password.value.length}টি অক্ষর লাগবে`);
  const matches = !confirm.value || password.value === confirm.value;
  document.getElementById('passwordMatch').textContent = !confirm.value ? '' : matches ? tr('Passwords match', 'পাসওয়ার্ড মিলেছে') : tr('Passwords do not match', 'পাসওয়ার্ড মেলেনি');
  confirm.setAttribute('aria-invalid', String(!matches));
}
password.addEventListener('input', updatePasswordFeedback); confirm.addEventListener('input', updatePasswordFeedback);
for (const [id, note] of [['signinPassword', 'signinCaps'], ['signupPassword', 'signupCaps']]) {
  const input = document.getElementById(id), warning = document.getElementById(note);
  const caps = event => { warning.hidden = !event.getModifierState?.('CapsLock'); warning.textContent = tr('Caps Lock is on', 'Caps Lock চালু আছে'); };
  input.addEventListener('keydown', caps); input.addEventListener('keyup', caps);
  input.addEventListener('blur', () => { warning.hidden = true; });
}
let csrfToken = '', resetToken = '', busy = false;
resetToken = initialResetToken;
async function auth(path, body) {
  const response = await fetch('/api/auth/' + path, {
    method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: body === undefined ? {} : { 'content-type': 'application/json', 'x-csrf-token': csrfToken },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || data.detail || tr('Request failed. Please try again.', 'অনুরোধ ব্যর্থ হয়েছে। আবার চেষ্টা করুন।'));
  return data;
}
function signedIn(user) {
  document.getElementById('accountSignedIn').hidden = !user;
  document.querySelector('.account-tabs').hidden = !!user;
  if (user) {
    document.querySelectorAll('[data-account-panel]').forEach(panel => { panel.hidden = true; });
    document.getElementById('accountIdentity').textContent = '@' + user.username + ' · ' + user.email;
  }
}
function clearSecrets(form) {
  form.querySelectorAll('input[type="password"], [data-password-visible]').forEach(input => { input.value = ''; input.type = 'password'; delete input.dataset.passwordVisible; });
  form.querySelectorAll('[data-password-toggle]').forEach(button => { button.textContent = tr('Show', 'দেখুন'); button.setAttribute('aria-pressed', 'false'); });
  updatePasswordFeedback();
}
document.querySelectorAll('[data-account-form]').forEach(form => {
  form.addEventListener('submit', async event => {
    event.preventDefault(); validateMatch();
    if (!form.reportValidity() || busy || !csrfToken) return;
    const view = form.dataset.accountForm;
    if (view === 'newpassword' && document.getElementById('resetPassword').value !== document.getElementById('resetConfirm').value) {
      status.textContent = tr('Passwords do not match.', 'পাসওয়ার্ড মেলেনি।'); return;
    }
    busy = true; const button = form.querySelector('[type="submit"]'); button.disabled = true;
    status.textContent = tr('Please wait…', 'অপেক্ষা করুন…');
    try {
      if (view === 'signin') {
        const data = await auth('login', { identity: document.getElementById('signinIdentity').value, password: document.getElementById('signinPassword').value, remember: !!form.querySelector('[type="checkbox"]').checked });
        signedIn(data.user); status.textContent = tr('Signed in successfully.', 'সাইন ইন হয়েছে।');
      } else if (view === 'signup') {
        const data = await auth('register', { username: document.getElementById('signupUsername').value, email: document.getElementById('signupEmail').value, password: password.value, phone: document.getElementById('signupPhone').value || null, terms: !!form.querySelector('[type="checkbox"]').checked });
        signedIn(data.user); status.textContent = tr('Account created. You are signed in. Email ownership has not been verified.', 'অ্যাকাউন্ট তৈরি হয়েছে। আপনি সাইন ইন করেছেন। ইমেইলের মালিকানা যাচাই করা হয়নি।');
      } else if (view === 'reset') {
        const data = await auth('forgot', { email: document.getElementById('resetEmail').value }); status.textContent = data.message;
      } else if (view === 'delete') {
        if (!window.confirm(tr('Permanently delete your MediaGrab account?', 'আপনার MediaGrab অ্যাকাউন্ট স্থায়ীভাবে মুছবেন?'))) { status.textContent = tr('Deletion cancelled.', 'মুছে ফেলা বাতিল হয়েছে।'); return; }
        await auth('delete', { password: document.getElementById('deletePassword').value });
        signedIn(null); show('signin'); status.textContent = tr('Account deleted.', 'অ্যাকাউন্ট মুছে গেছে।');
      } else if (view === 'newpassword') {
        await auth('reset', { token: resetToken, password: document.getElementById('resetPassword').value });
        resetToken = ''; show('signin'); status.textContent = tr('Password changed. All previous sessions were signed out. Sign in with your new password.', 'পাসওয়ার্ড বদলেছে। আগের সব সেশন বন্ধ হয়েছে। নতুন পাসওয়ার্ড দিয়ে সাইন ইন করুন।');
      }
      clearSecrets(form);
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; button.disabled = false; }
  });
});
document.getElementById('accountLogout').addEventListener('click', async event => {
  event.currentTarget.disabled = true;
  try { await auth('logout', {}); signedIn(null); show('signin'); status.textContent = tr('Signed out.', 'সাইন আউট হয়েছে।'); }
  catch (error) { status.textContent = error.message; }
  finally { document.getElementById('accountLogout').disabled = false; }
});
show('signin');
auth('me').then(data => {
  csrfToken = data.csrf_token;
  if (resetToken) { signedIn(null); show('newpassword', true); } else signedIn(data.user);
  document.querySelectorAll('[data-account-form] [type="submit"]').forEach(button => { button.disabled = false; });
  if (!data.persistent_storage_configured) status.textContent = tr('Server administrator: configure AUTH_DB_PATH on persistent storage to retain accounts across redeploys.', 'সার্ভার অ্যাডমিন: redeploy-এর পর অ্যাকাউন্ট রাখতে persistent storage-এ AUTH_DB_PATH সেট করুন।');
}).catch(error => { status.textContent = tr('Account service unavailable: ', 'অ্যাকাউন্ট সার্ভিস পাওয়া যাচ্ছে না: ') + error.message; });
