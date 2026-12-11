// Feedback / bug report form (v4). Opens from the topbar, the sidebar, the footer or /feedback.
// Posts to /api/feedback → the report is stored server-side; the mailto address is always offered
// as a second route, and used automatically when the server cannot store the report.
import { $, esc, icon, hydrateIcons, t, toast, openModal, closeModal, ui, store, CONTACT_EMAIL, isRTL } from './core.js';

const KINDS = ['bug', 'idea', 'quality', 'slow', 'ui', 'other'];
const SEVERITIES = ['low', 'normal', 'high', 'blocker'];
const draft = { kind: 'bug', severity: 'normal', message: '', email: '', reply: true };

const mailHref = (subject, body) =>
  `mailto:${encodeURIComponent(CONTACT_EMAIL)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

/** Collect the little bit of context that makes a bug report actionable (never private data). */
function context() {
  const meta = { page: location.pathname, lang: ui.lang, version: (document.body.dataset.version || '') };
  const last = (window.__mgLastResult && window.__mgLastResult()) || null;
  if (last) {
    if (last.url) meta.url = String(last.url).slice(0, 500);
    if (last.platform) meta.platform = last.platform;
    if (last.screen) meta.screen = last.screen;
  }
  const job = (window.__mgLastJob && window.__mgLastJob()) || null;
  if (job) {
    if (job.status) meta.job_status = job.status;
    if (job.quality || job.label) meta.quality = job.label || job.quality;
    if (job.error_code) meta.error_code = job.error_code;
  }
  const q = new URLSearchParams(location.search).get('tool');
  if (q) meta.page += '?tool=' + q;
  return meta;
}

export function openFeedback(preset = {}) {
  Object.assign(draft, preset);
  if (!KINDS.includes(draft.kind)) draft.kind = 'bug';
  if (!SEVERITIES.includes(draft.severity)) draft.severity = 'normal';
  const saved = store.get('feedback.email', '');
  if (saved && !draft.email) draft.email = saved;

  openModal(t('fb.title'), `
    <form class="fb-form" id="fbForm" novalidate>
      <p class="fb-lead">Feedback &amp; Broken-Link Reporter — describe the failed link, expected result, and steps to reproduce. Review attached context below; never send private URLs or passwords.</p>
      <div class="fb-kinds" role="radiogroup" aria-label="${esc(t('fb.kind'))}">
        ${KINDS.map((k) => `<button type="button" class="fb-kind${k === draft.kind ? ' on' : ''}" role="radio" aria-checked="${k === draft.kind}" data-fb-kind="${k}">${icon(kindIcon(k))}<span>${esc(t('fb.k.' + k))}</span></button>`).join('')}
      </div>
      <label class="fb-field">
        <span>${esc(t('fb.message'))}</span>
        <textarea id="fbMessage" rows="6" maxlength="4000" placeholder="${esc(t('fb.messagePh'))}" required>${esc(draft.message)}</textarea>
        <small class="fb-count"><b id="fbCount">0</b> / 4000</small>
      </label>
      <div class="fb-row">
        <label class="fb-field">
          <span>${esc(t('fb.email'))} <em>${esc(t('fb.optional'))}</em></span>
          <input id="fbEmail" type="email" inputmode="email" maxlength="254" autocomplete="email" placeholder="you@example.com" value="${esc(draft.email)}">
        </label>
        <label class="fb-field">
          <span>${esc(t('fb.severity'))}</span>
          <select id="fbSeverity" class="select">${SEVERITIES.map((s) => `<option value="${s}"${s === draft.severity ? ' selected' : ''}>${esc(t('fb.s.' + s))}</option>`).join('')}</select>
        </label>
      </div>
      <label class="switch fb-reply"><input type="checkbox" id="fbReply" ${draft.reply ? 'checked' : ''}><span class="track"></span>${esc(t('fb.reply'))}</label>
      <details class="fb-ctx"><summary>${icon('info')}${esc(t('fb.context'))}</summary>
        <pre id="fbCtxPre"></pre>
      </details>
      <p class="fb-note">${icon('shield')}<span>${esc(t('fb.privacy'))}</span></p>
      <div class="fb-actions">
        <a class="chip-btn" id="fbMail" href="${esc(mailHref('MediaGrab feedback', draft.message))}">${icon('mail')}${esc(t('fb.mail'))}</a>
        <button class="btn btn-ghost" type="button" id="fbCancel">${esc(t('fb.cancel'))}</button>
        <button class="btn btn-primary" type="submit" id="fbSend">${icon('send')}<span>${esc(t('fb.send'))}</span></button>
      </div>
    </form>`, { wide: true });

  const form = $('#fbForm');
  const msg = $('#fbMessage');
  const count = $('#fbCount');
  const ctxPre = $('#fbCtxPre');
  const ctx = context();
  ctxPre.textContent = JSON.stringify(ctx, null, 2);
  hydrateIcons(form);
  const syncCount = () => { count.textContent = String(msg.value.length); };
  syncCount();

  form.querySelectorAll('[data-fb-kind]').forEach((b) => b.addEventListener('click', () => {
    draft.kind = b.dataset.fbKind;
    form.querySelectorAll('[data-fb-kind]').forEach((x) => {
      const on = x === b;
      x.classList.toggle('on', on);
      x.setAttribute('aria-checked', String(on));
    });
  }));

  const syncMail = () => {
    const body = `${msg.value}\n\n---\n${t('fb.context')}\n${JSON.stringify(ctx, null, 2)}`;
    $('#fbMail').setAttribute('href', mailHref(`MediaGrab ${t('fb.k.' + draft.kind)} — ${new Date().toISOString().slice(0, 10)}`, body));
  };
  msg.addEventListener('input', () => { draft.message = msg.value; syncCount(); syncMail(); });
  draft.message = msg.value;
  syncMail();

  $('#fbCancel').addEventListener('click', closeModal);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const message = msg.value.trim();
    draft.message = message;
    draft.email = $('#fbEmail').value.trim();
    draft.severity = $('#fbSeverity').value;
    draft.reply = $('#fbReply').checked;
    if (message.length < 10) { form.querySelector('.fb-field').classList.add('invalid'); msg.focus(); return; }
    const btn = $('#fbSend');
    btn.disabled = true;
    btn.classList.add('loading');
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: draft.kind, severity: draft.severity, message, email: draft.email, reply: draft.reply, meta: ctx }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || t('fb.failed'));
      store.set('feedback.email', draft.email || '');
      closeModal();
      toast(t('fb.saved', { id: data.id || '' }), 'ok', { timeout: 9000 });
    } catch (err) {
      // never claim success when the server did not store it — offer the email route instead
      btn.disabled = false;
      btn.classList.remove('loading');
      toast(String(err.message || t('fb.failed')), 'err', { timeout: 10000 });
      const mail = $('#fbMail');
      if (mail) mail.classList.add('pulse');
    }
  });
  requestAnimationFrame(() => msg.focus());
}

function kindIcon(kind) {
  return { bug: 'alert', idea: 'star', quality: 'hd', slow: 'clock', ui: 'palette', other: 'message' }[kind] || 'message';
}

/** Bind every entry point: buttons, menu link and the `?report=1` deep link. */
export function initFeedback() {
  document.addEventListener('click', (e) => {
    const trigger = e.target.closest('[data-feedback]');
    if (!trigger) return;
    e.preventDefault();
    const preset = {};
    const kind = trigger.dataset.feedback;
    if (KINDS.includes(kind)) preset.kind = kind;
    openFeedback(preset);
  });
  if (new URLSearchParams(location.search).get('report')) {
    requestAnimationFrame(() => openFeedback());
  }
}

// Self-initialise: feedback.js is loaded on every page from base.html, and there is no single page
// module guaranteed to run after it (the app page loads its own graph, legal pages load only page.js).
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initFeedback, { once: true });
else initFeedback();
