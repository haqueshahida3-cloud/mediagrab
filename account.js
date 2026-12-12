// UI-only preview: never submit credentials, fetch auth endpoints, or persist form values.
import { initChrome } from './core.js';
initChrome();
const bn = document.documentElement.lang === 'bn';
const tr = (en, bangla) => bn ? bangla : en;
const tabs = [...document.querySelectorAll('[data-account-tab]')];
const status = document.getElementById('accountStatus');
function show(view, focus = false) {
  if (!['signin', 'signup', 'reset'].includes(view)) view = 'signin';
  document.querySelectorAll('[data-account-panel]').forEach(panel => { panel.hidden = panel.dataset.accountPanel !== view; });
  tabs.forEach(tab => { const active = tab.dataset.accountTab === view; tab.setAttribute('aria-selected', String(active)); tab.tabIndex = active || (view === 'reset' && tab.dataset.accountTab === 'signin') ? 0 : -1; });
  status.textContent = '';
  // Discard secret values when changing views; browser password managers remain available.
  document.querySelectorAll('input[type="password"], [data-password-visible]').forEach(input => { input.value = ''; input.type = 'password'; delete input.dataset.passwordVisible; });
  document.querySelectorAll('[data-password-toggle]').forEach(button => { button.textContent = tr('Show', 'দেখুন'); button.setAttribute('aria-pressed', 'false'); });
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
password.addEventListener('input', validateMatch); confirm.addEventListener('input', validateMatch);
document.querySelectorAll('[data-account-form]').forEach(form => {
  form.addEventListener('submit', event => {
    event.preventDefault(); validateMatch();
    if (!form.reportValidity()) return;
    status.textContent = tr('Preview complete. Authentication is not configured; no account, session or reset email was created. No form data was sent or stored.', 'প্রিভিউ সম্পূর্ণ। অথেন্টিকেশন যুক্ত নয়; অ্যাকাউন্ট, সেশন বা রিসেট ইমেইল তৈরি হয়নি। ফর্মের তথ্য পাঠানো বা সংরক্ষণ করা হয়নি।');
    form.querySelectorAll('input[type="password"], [data-password-visible]').forEach(input => { input.value = ''; });
  });
  form.querySelector('[type="submit"]').disabled = false;
});
show('signin');
