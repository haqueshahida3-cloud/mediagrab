/* MediaGrab browser extension — popup logic.
 *
 * What it does, and nothing more: reads the link of the page you are on, checks that it is a link MediaGrab
 * handles, and opens `<your server>/app?url=<that link>` in a new tab. The link travels in your own address bar
 * to your own server — the extension talks to no other host, has no analytics, and stores one thing: the
 * server address you typed.
 */
'use strict';

const api = globalThis.browser ?? globalThis.chrome;

const $ = (id) => document.getElementById(id);
const els = {
  status: $('status'), pageUrl: $('pageUrl'), send: $('sendBtn'), open: $('openBtn'),
  settings: $('settings'), server: $('server'), saved: $('saved'),
  settingsBtn: $('settingsBtn'), saveBtn: $('saveBtn'), cancelBtn: $('cancelBtn'),
};

/* Platforms the downloader actually handles. A page outside this list is still offered — MediaGrab supports
 * 1000+ sites through yt-dlp — but the copy says so instead of promising a specific platform. */
const KNOWN = [
  { id: 'youtube', label: 'YouTube', test: /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i },
  { id: 'facebook', label: 'Facebook', test: /(^|\.)(facebook\.com|fb\.watch|fb\.me)$/i },
  { id: 'instagram', label: 'Instagram', test: /(^|\.)(instagram\.com|instagr\.am)$/i },
  { id: 'tiktok', label: 'TikTok', test: /(^|\.)(tiktok\.com)$/i },
  { id: 'twitter', label: 'X', test: /(^|\.)(twitter\.com|x\.com|t\.co)$/i },
];

function platformOf(url) {
  try {
    const host = new URL(url).hostname;
    return KNOWN.find((p) => p.test.test(host)) || null;
  } catch { return null; }
}

/* A server address is valid when it is https, or http on this machine only. */
function cleanServer(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { return ''; }
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return '';
  return (u.origin + u.pathname).replace(/\/+$/, '');
}

async function readServer() {
  const bag = await api.storage.sync.get({ server: '' }).catch(() => api.storage.local.get({ server: '' }));
  return cleanServer(bag.server);
}

async function writeServer(value) {
  const store = api.storage.sync ?? api.storage.local;
  await store.set({ server: value });
}

function showSettings(open) {
  els.settings.classList.toggle('hidden', !open);
  if (open) { els.server.value = els.server.value || currentServer; els.server.focus(); els.server.select(); }
}

let currentServer = '';
let pageUrl = '';

function targetUrl() {
  return `${currentServer}/app?url=${encodeURIComponent(pageUrl)}`;
}

function openApp() {
  if (!currentServer || !pageUrl) return;
  api.tabs.create({ url: targetUrl() });
  window.close();
}

async function init() {
  currentServer = await readServer();

  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  pageUrl = tab?.url && /^https?:/i.test(tab.url) ? tab.url : '';
  els.pageUrl.textContent = pageUrl || 'This tab has no page link to send.';

  const platform = pageUrl ? platformOf(pageUrl) : null;

  if (!pageUrl) {
    els.status.textContent = 'Open a video, photo or post page, then use this button.';
  } else if (!currentServer) {
    els.status.textContent = 'First, tell the extension where your MediaGrab runs.';
    els.send.textContent = 'Set the server address';
    els.send.disabled = false;
    els.send.onclick = () => showSettings(true);
    showSettings(true);
    return;
  } else if (platform) {
    els.status.textContent = `${platform.label} page — ready to send.`;
  } else {
    els.status.textContent = 'Not one of the five main platforms — MediaGrab still supports 1000+ sites.';
  }

  els.send.disabled = !(pageUrl && currentServer);
  els.send.onclick = openApp;
  els.open.onclick = () => { if (currentServer) { api.tabs.create({ url: currentServer + '/app' }); window.close(); } };
}

els.settingsBtn.addEventListener('click', () => showSettings(els.settings.classList.contains('hidden')));
els.cancelBtn.addEventListener('click', () => { showSettings(false); els.saved.hidden = true; });
els.settings.addEventListener('submit', async (e) => {
  e.preventDefault();
  const value = cleanServer(els.server.value);
  if (!value) {
    els.server.setAttribute('aria-invalid', 'true');
    els.server.focus();
    return;
  }
  els.server.removeAttribute('aria-invalid');
  await writeServer(value);
  currentServer = value;
  els.saved.hidden = false;
  showSettings(false);
  els.status.textContent = 'Server saved. Open a page and send it.';
  els.send.textContent = 'Open in MediaGrab';
  els.send.disabled = !pageUrl;
  els.send.onclick = openApp;
});

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close(); });

init();
