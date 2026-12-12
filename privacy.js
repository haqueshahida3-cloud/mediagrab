// Local privacy controls. No advertising or analytics consent is implied.
import { store, openModal, closeModal, CONTACT_EMAIL, esc } from './core.js';
// Prefer the full-width footer action; don't cover or truncate content with a floating pill.
const button = document.querySelector('[data-privacy-open]') || document.createElement('button');
if (!button.parentElement) {
  button.className = 'chip-btn privacy-launch';
  button.type = 'button';
  document.body.append(button);
}
button.textContent = document.documentElement.lang === 'bn' ? 'প্রাইভেসি নিয়ন্ত্রণ' : 'Privacy controls';
button.addEventListener('click', () => {
  const pref = store.get('privacy', { history: false, recovery: true });
  openModal('Privacy & data choices', `
    <p>GDPR & CCPA choices: control data stored in this browser. No advertising or sale/sharing of personal data is enabled by these controls. Global Privacy Control: <b>${navigator.globalPrivacyControl ? 'detected — respected' : 'not signalled'}</b>.</p>
    <p>Queue recovery stores media URLs and options on this device. Download requests still require temporary server processing. These controls do not delete reports already submitted to the server.</p>
    <label class="switch"><input id="privacyHistory" type="checkbox" ${pref.history ? 'checked' : ''}><span class="track"></span>Remember history and recent links (optional)</label>
    <label class="switch"><input id="privacyRecovery" type="checkbox" ${pref.recovery ? 'checked' : ''}><span class="track"></span>Recover queue after refresh</label>
    <div class="fb-actions"><button type="button" class="btn btn-primary" id="privacySave">Save choices</button><button type="button" class="chip-btn" id="privacyExport">Export browser data</button><button type="button" class="chip-btn danger" id="privacyDelete">Erase browser data</button></div>
    <p><a href="/privacy">Privacy policy & retention</a> · <a href="mailto:${esc(CONTACT_EMAIL)}?subject=Privacy%20rights%20request">Request access, correction or deletion of server data / opt out of sale or sharing</a>. Include your report reference if available; do not email identity documents unless a secure verification method is agreed.</p>
    <p>Export and erasure cover this browser only. Erasure reloads the app and does not cancel server downloads or remove already-downloaded files.</p>`);
  document.getElementById('privacySave').onclick = () => {
    const history = document.getElementById('privacyHistory').checked;
    const recovery = document.getElementById('privacyRecovery').checked;
    store.set('privacy', { history, recovery, updated: new Date().toISOString() });
    if (!history) ['history', 'recent', 'clipLast', 'feedback.email'].forEach((k) => store.raw(k, null));
    if (!recovery) ['jobs', 'pending'].forEach((k) => store.raw(k, null));
    closeModal();
  };
  document.getElementById('privacyExport').onclick = () => {
    const data = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key.startsWith('mg.')) { try { data[key] = JSON.parse(localStorage.getItem(key)); } catch { data[key] = localStorage.getItem(key); } }
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'mediagrab-browser-data.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  document.getElementById('privacyDelete').onclick = async () => {
    if (!confirm('Erase MediaGrab preferences, queue recovery, history and offline caches from this browser?')) return;
    Object.keys(localStorage).filter((k) => k.startsWith('mg.')).forEach((k) => localStorage.removeItem(k));
    if ('caches' in window) await Promise.all((await caches.keys()).filter((k) => k.startsWith('mg-')).map((k) => caches.delete(k)));
    if ('serviceWorker' in navigator) await Promise.all((await navigator.serviceWorker.getRegistrations()).filter((r) => new URL(r.scope).origin === location.origin).map((r) => r.unregister()));
    location.reload();
  };
});
