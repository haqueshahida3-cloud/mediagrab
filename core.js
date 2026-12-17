import { retryDelay, transient } from './reliability.js';
// MediaGrab shared core: helpers, i18n, formatting, API, toasts, modal, theme engine, page chrome.
import { NEW_THEMES, EXTRA_ACCENTS, SCENES, WALLPAPERS, WALLPAPER_CATEGORIES, wallpaperById, wallpaperPage, APPEARANCE_STRINGS } from './appearance-data.js';
import { STRINGS } from './i18n.js';
import { EXTRA } from './i18n-v2.js';
import { ALL_LANGS, SMALL, NEW_EN, NEW_BN, LANG_LIST, CORE_LANGS, assertLangParity } from './i18n-langs.js';
import { icon, brandIcon, hydrateIcons, PLATFORM_META } from './icons.js';

// Merge order matters: base strings → v2 extras → v4 language pack → the small per-language key packs.
// Later packs win, and a missing key falls through to English inside t(), so no language can show a raw key.
for (const l of Object.keys(STRINGS)) {
  STRINGS[l] = { ...STRINGS[l], ...(EXTRA[l] || {}), ...(ALL_LANGS[l] || {}), ...(SMALL[l] || {}) };
}
for (const [l, pack] of Object.entries(ALL_LANGS)) if (!STRINGS[l]) STRINGS[l] = { ...STRINGS.en, ...pack, ...(SMALL[l] || {}) };
Object.assign(STRINGS.en, NEW_EN);
Object.assign(STRINGS.bn || (STRINGS.bn = {}), NEW_BN);
for (const [language, strings] of Object.entries(APPEARANCE_STRINGS)) Object.assign(STRINGS[language], strings);
for (const code of CORE_LANGS) if (!STRINGS[code]) STRINGS[code] = {};
export { STRINGS, icon, brandIcon, hydrateIcons, PLATFORM_META, LANG_LIST, CORE_LANGS };

/* ------------------------------------------------------------------ helpers */
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Escaping HTML is not URL validation: reject executable schemes and browser-normalized backslashes.
export function safeMediaUrl(value) {
  if (typeof value !== 'string' || !value || /[\\\x00-\x20\x7f]/.test(value)) return '';
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  try {
    const u = new URL(value);
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? u.href : '';
  } catch { return ''; }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const truncate = (s, n) => (String(s || '').length > n ? String(s).slice(0, n - 1) + '…' : String(s || ''));

function privacyAllows(key) {
  try {
    const p = JSON.parse(localStorage.getItem('mg.privacy') || '{}');
    if (['history', 'recent', 'clipLast', 'feedback.email'].includes(key)) return p.history === true;
    if (['jobs', 'pending', 'queuePaused', 'uncertainSubmissions'].includes(key)) return p.recovery !== false;
  } catch { return false; }
  return true;
}

export const store = {
  get(k, d) { if (!privacyAllows(k)) return d; try { const v = localStorage.getItem('mg.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { if (!privacyAllows(k)) return; try { localStorage.setItem('mg.' + k, JSON.stringify(v)); } catch { /* quota */ } },
  raw(k, v) { try { if (v === undefined) return localStorage.getItem('mg.' + k); if (v === null) return localStorage.removeItem('mg.' + k); localStorage.setItem('mg.' + k, v); } catch { return null; } },
};

const meta = (name) => document.querySelector(`meta[name="mg:${name}"]`)?.getAttribute('content') || '';
export const CONTACT_EMAIL = meta('contact') || 'requirepart@gmail.com';

export const ui = {
  lang: STRINGS[document.documentElement.lang] ? document.documentElement.lang : 'en',
  langChosen: false,
  spa: false,
  installPrompt: null,
  langListeners: [],
  themeListeners: [],
};

/* ------------------------------------------------------------------ i18n & formatting */
export function t(key, vars) {
  const dict = STRINGS[ui.lang] || STRINGS.en;
  let s = dict[key] ?? STRINGS.en[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
  return s;
}
// Every language in the picker maps to a real Intl locale. `en` is deliberately *not* pinned to en-US:
// a Gujarati-speaking visitor who picked English gets 1,024, not 1 024 with a stray comma rule.
export const INTL_LOCALE = {
  en: undefined, bn: 'bn-BD', hi: 'hi-IN', ar: 'ar-EG', es: 'es-ES', fr: 'fr-FR', id: 'id-ID', 'pt-BR': 'pt-BR',
  'zh-Hans': 'zh-CN', ru: 'ru-RU', ur: 'ur-PK', tr: 'tr-TR', de: 'de-DE', ja: 'ja-JP', ko: 'ko-KR',
};
export const RTL_LANGS = new Set(['ar', 'ur', 'fa', 'he']);
export const locale = () => INTL_LOCALE[ui.lang] || (ui.lang === 'bn' ? 'bn-BD' : 'en-US');
export const isRTL = () => RTL_LANGS.has(ui.lang);
export const bnDigits = (s) => String(s).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
export const localDigits = (s) => (ui.lang === 'bn' ? bnDigits(s) : String(s));
export const fmtNum = (n) => new Intl.NumberFormat(locale()).format(n);
export const fmtCompact = (n) => new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(n);
export function fmtBytes(b) {
  if (!b || b <= 0) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return new Intl.NumberFormat(locale(), { maximumFractionDigits: i >= 2 && b < 100 ? 1 : 0 }).format(b) + ' ' + u[i];
}
export function fmtSpeed(bps) {
  if (!bps || bps <= 0) return '';
  const mb = bps / (1024 * 1024);
  return mb >= 1 ? `${new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 }).format(mb)} MB/s` : `${fmtBytes(bps)}/s`;
}
export function fmtDur(s) {
  s = Math.max(0, Math.round(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const str = h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
  return localDigits(str);
}
export function fmtDate(iso) {
  try { return new Date(iso + (iso.length === 10 ? 'T00:00:00' : '')).toLocaleDateString(locale(), { year: 'numeric', month: 'short', day: 'numeric' }); } catch { return iso; }
}
export function timeAgo(ts) {
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  const diff = (ts - Date.now()) / 1000;
  const units = [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [u, sec] of units) if (Math.abs(diff) >= sec) return rtf.format(Math.round(diff / sec), u);
  return rtf.format(Math.round(diff), 'second');
}
export function applyI18n(root = document) {
  $$('[data-i18n]', root).forEach((el) => { const v = t(el.dataset.i18n); if (v !== el.dataset.i18n) el.textContent = v; });
  $$('[data-i18n-html]', root).forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
  $$('[data-i18n-placeholder]', root).forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
  $$('[data-i18n-label]', root).forEach((el) => { el.label = t(el.dataset.i18nLabel); });
}
export const langName = (code, english = false) => {
  const row = LANG_LIST.find((l) => l.code === code);
  return row ? (english ? row.english : row.native) : code;
};
export function setLang(lang) {
  lang = STRINGS[lang] ? lang : 'en';
  ui.langChosen = true;
  store.raw('lang', lang);
  document.cookie = `mg_lang=${lang};path=/;max-age=31536000;samesite=lax`;
  const u = new URL(location.href);
  if (lang === 'en') u.searchParams.delete('lang'); else u.searchParams.set('lang', lang);
  if (!ui.spa) {  // server-rendered pages: reload so <html lang/dir> and the server-rendered copy follow
    location.href = u.toString();
    return;
  }
  ui.lang = lang;
  document.documentElement.lang = lang;
  document.documentElement.dir = RTL_LANGS.has(lang) ? 'rtl' : 'ltr';
  const lb = $('#langLabel');
  if (lb) lb.textContent = langName(lang);
  history.replaceState(history.state, '', u.toString());
  applyI18n();
  renderThemeMenu();
  renderLangMenu();
  ui.langListeners.forEach((cb) => cb(lang));
  // CustomEvent is constructed from the page's own window: a bare CustomEvent from another realm is
  // rejected by dispatchEvent (and would be on iOS Safari < 15 too).
  document.dispatchEvent(new (document.defaultView || window).CustomEvent('mg:lang', { detail: lang }));
}
export const onLang = (cb) => ui.langListeners.push(cb);

/* ------------------------------------------------------------------ URL helpers */
export const PLATFORM_HOSTS = {
  youtube: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
  facebook: ['facebook.com', 'fb.watch', 'fb.com', 'fb.me'],
  instagram: ['instagram.com', 'instagr.am'],
  twitter: ['twitter.com', 'x.com', 't.co'],
  tiktok: ['tiktok.com'],
  vimeo: ['vimeo.com'], reddit: ['reddit.com', 'redd.it'], dailymotion: ['dailymotion.com', 'dai.ly'],
  soundcloud: ['soundcloud.com'], pinterest: ['pinterest.com', 'pin.it'], threads: ['threads.net', 'threads.com'],
  twitch: ['twitch.tv'], linkedin: ['linkedin.com'], snapchat: ['snapchat.com'], bilibili: ['bilibili.com', 'bilibili.tv', 'b23.tv'],
};
export function extractUrl(text) {
  const s = String(text || '').trim();
  const m = s.match(/https?:\/\/[^\s<>"'`]+/i);
  if (m) return m[0].replace(/[.,;:!?)\]}>]+$/, '');
  if (/^(www\.)?[\w-]+(\.[\w-]+)+\/\S*$/i.test(s)) return 'https://' + s;
  return null;
}
export function detectPlatform(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    for (const [p, hosts] of Object.entries(PLATFORM_HOSTS)) if (hosts.some((x) => h === x || h.endsWith('.' + x))) return p;
    return 'other';
  } catch { return null; }
}
export const pname = (p) => (PLATFORM_META[p] || PLATFORM_META.other).name;

/* ------------------------------------------------------------------ API */
export async function api(path, { method = 'GET', body, raw = false, headers = {}, signal, _retried = false, _attempt = 0 } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method, signal,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    const err = new Error(navigator.onLine === false ? t('err.offline') : t('tip.network'));
    err.code = 'network';
    throw err;
  }
  // Never retry a POST: a lost response may already have created a download.
  if (method === 'GET' && transient(res.status) && _attempt < 2 && retryDelay(_attempt, res.headers.get('Retry-After')) <= 60000) {
    const delay = retryDelay(_attempt, res.headers.get('Retry-After'));
    if (!signal?.aborted) {
      await new Promise((resolve, reject) => {
        const abort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
        const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, delay);
        signal?.addEventListener('abort', abort, { once: true });
      });
      return api(path, { method, body, raw, headers, signal, _retried, _attempt: _attempt + 1 });
    }
  }
  if (raw && res.ok) return res;
  let data = null;
  try { data = await res.json(); } catch { /* not json */ }
  if (!res.ok && res.status === 403 && data?.code === 'bot_check_required' && !_retried) {
    // invisible bot protection: run the check once, then repeat the request
    await (await import('./botguard.js')).ensureHuman();
    return api(path, { method, body, raw, headers, signal, _retried: true });
  }
  if (!res.ok) {
    const local = data?.code ? t(`e2.${data.code}`) : '';  // translated message for codes that have an "e2." entry
    const err = new Error((local && local !== `e2.${data.code}` ? local : data && data.error) || t('err.server', { s: res.status }));
    err.code = (data && data.code) || `http_${res.status}`;
    err.status = res.status;
    err.retryAfter = retryDelay(0, res.headers.get('Retry-After'));
    throw err;
  }
  return data;
}

/** Upload a File with progress (XHR gives upload progress events, fetch doesn't). */
export async function uploadFile(file, onProgress) {
  try {
    return await uploadOnce(file, onProgress);
  } catch (e) {
    if (e.code !== 'bot_check_required') throw e;
    await (await import('./botguard.js')).ensureHuman();  // invisible bot protection, then try again
    return uploadOnce(file, onProgress);
  }
}

function uploadOnce(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/tools/upload');
    xhr.setRequestHeader('X-Filename', encodeURIComponent(file.name));
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300 && data) resolve(data);
      else { const err = new Error((data && data.error) || t('err.server', { s: xhr.status })); err.code = data?.code; reject(err); }
    };
    xhr.onerror = () => reject(Object.assign(new Error(t('tip.network')), { code: 'network' }));
    xhr.send(file);
  });
}

/** Submit a job and wait until it reaches a final state (used by Media Tools). */
export async function runJob(body, { endpoint = '/api/download', onUpdate, signal } = {}) {
  let job = await api(endpoint, { method: 'POST', body });
  onUpdate?.(job);
  while (['queued', 'preparing', 'downloading', 'processing'].includes(job.status)) {
    if (signal?.aborted) { api(`/api/jobs/${job.id}/cancel`, { method: 'POST' }).catch(() => {}); throw new DOMException('aborted', 'AbortError'); }
    await sleep(document.hidden ? 2500 : 900);
    job = await api(`/api/jobs/${job.id}`);
    onUpdate?.(job);
  }
  if (job.status !== 'finished') { const e = new Error(job.error || t('stage.error')); e.code = job.error_code; throw e; }
  return job;
}

export function saveUrl(url, filename = '') {
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
}
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  saveUrl(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}

/* ------------------------------------------------------------------ toasts */
export function toast(msg, type = 'info', { action, onAction, timeout = 4200 } = {}) {
  const wrap = $('#toasts');
  if (!wrap) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', type === 'err' ? 'alert' : 'status');
  const ic = type === 'ok' ? 'check-circle' : type === 'err' ? 'alert' : 'info';
  el.innerHTML = `<span class="ti">${icon(ic)}</span><span>${esc(msg)}</span>${action ? `<button class="ta">${esc(action)}</button>` : ''}`;
  const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 300); };
  if (action) el.querySelector('.ta').addEventListener('click', () => { onAction?.(); close(); });
  wrap.appendChild(el);
  while (wrap.children.length > 4) wrap.firstElementChild.remove();
  setTimeout(close, timeout);
}

/* ------------------------------------------------------------------ modal */
let modalKeyHandler = null;
export function openModal(title, html, { wide = false, onKey } = {}) {
  const m = $('#modal');
  m.setAttribute('aria-labelledby', 'modalTitle');
  m.innerHTML = `<div class="modal-box ${wide ? 'wide' : ''}"><div class="modal-head"><b id="modalTitle">${esc(title)}</b><button class="icon-btn" id="modalClose" aria-label="Close">${icon('x')}</button></div><div class="modal-media modal-body">${html}</div></div>`;
  m.classList.remove('hidden');
  $('#modalClose').onclick = closeModal;
  modalKeyHandler = onKey || null;
  setTimeout(() => $('#modalClose')?.focus(), 30);
}
export function closeModal() {
  const m = $('#modal');
  if (!m) return;
  if (document.fullscreenElement === m) document.exitFullscreen?.().catch(() => {});
  m.querySelectorAll('video,audio').forEach((v) => v.pause());
  wallpaperSelectionToken++;
  m.onkeydown = null;
  m.innerHTML = '';
  m.classList.add('hidden');
  modalKeyHandler = null;
}
export const modalOpen = () => !$('#modal')?.classList.contains('hidden');

/* ------------------------------------------------------------------ theme engine */
export const THEMES = ['system', 'light', 'dark', 'amoled', 'gray', ...NEW_THEMES];
export const ACCENTS = {
  sunset: ['#a855f7', '#ff2d78', '#f43f5e'], ocean: ['#3b82f6', '#06b6d4', '#22d3ee'], emerald: ['#10b981', '#22c55e', '#84cc16'],
  rose: ['#f43f5e', '#ec4899', '#fb7185'], amber: ['#f59e0b', '#f97316', '#ef4444'], indigo: ['#6366f1', '#8b5cf6', '#a855f7'],
  mono: ['#64748b', '#94a3b8', '#cbd5e1'], ...EXTRA_ACCENTS,
};
export const BACKGROUNDS = ['aurora', 'mesh', 'grid', 'solid', ...Object.keys(SCENES), 'wallpaper', 'image'];
const THEME_COLORS = { light: '#f4f7ff', dark: '#050816', amoled: '#000000', gray: '#111626', midnight: '#071126', nord: '#242d3b', forest: '#071b17', plum: '#21102c', coffee: '#211711', abyss: '#031b26' };
const media = window.matchMedia('(prefers-color-scheme: light)');

export const themePref = () => store.raw('theme') || 'system';
export const effectiveTheme = (pref = themePref()) => (pref === 'system' ? (media.matches ? 'light' : 'dark') : pref);

export function setTheme(pref, opts = {}) {
  if (!THEMES.includes(pref)) pref = 'system';
  const persist = opts.persist !== false;
  if (persist) { store.raw('theme', pref); previewKey = null; }
  const eff = effectiveTheme(pref);
  const d = document.documentElement;
  d.dataset.theme = eff;
  if (persist) d.dataset.themePref = pref;
  $('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[eff] || '#0b0a14');
  if (persist) {
    renderThemeMenu();
    ui.themeListeners.forEach((cb) => cb(pref));
  }
}

// Hover / focus preview: applies a theme to the live page without saving it.
// Clicking the card saves it (setTheme with persist). Leaving reverts to the saved theme.
let previewKey = null;
export function previewTheme(k) {
  if (!THEMES.includes(k)) return;
  if (k === themePref()) { previewKey = null; return; }
  previewKey = k;
  setTheme(k, { persist: false });
}
export function endThemePreview() {
  if (!previewKey) return;
  previewKey = null;
  setTheme(themePref(), { persist: false });
}
/** Attach hover/focus theme preview to a panel root. `key` is the dataset key (e.g. 'themeSet' / 'stTheme'). */
export function bindThemePreview(root, key) {
  if (!root) return;
  const fine = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  root.addEventListener('pointerover', (e) => {
    if (!fine()) return;
    const card = e.target.closest?.(`[data-${key.replace(/([A-Z])/g, '-$1').toLowerCase()}]`);
    if (card && !card.contains(e.relatedTarget)) previewTheme(card.dataset[key]);
  });
  root.addEventListener('pointerout', (e) => {
    const card = e.target.closest?.(`[data-${key.replace(/([A-Z])/g, '-$1').toLowerCase()}]`);
    if (card && !card.contains(e.relatedTarget)) endThemePreview();
  });
  root.addEventListener('focusin', (e) => {
    const card = e.target.closest?.(`[data-${key.replace(/([A-Z])/g, '-$1').toLowerCase()}]`);
    if (card) previewTheme(card.dataset[key]);
  });
  root.addEventListener('focusout', (e) => {
    const card = e.target.closest?.(`[data-${key.replace(/([A-Z])/g, '-$1').toLowerCase()}]`);
    if (card && !card.contains(e.relatedTarget)) endThemePreview();
  });
}
export function cycleTheme() {
  const i = THEMES.indexOf(themePref());
  setTheme(THEMES[(i + 1) % THEMES.length]);
  toast(`${t('theme.mode')}: ${t('theme.' + themePref())}`, 'info', { timeout: 1600 });
}
media.addEventListener?.('change', () => { if (themePref() === 'system') setTheme('system'); });

function hexToHsl(hex) {
  const m = hex.replace('#', '').match(/.{2}/g).map((x) => parseInt(x, 16) / 255);
  const [r, g, b] = m; const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0; const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min; s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6;
  }
  return [h * 360, s * 100, l * 100];
}
const hsl = (h, s, l) => `hsl(${Math.round(((h % 360) + 360) % 360)} ${Math.round(s)}% ${Math.round(l)}%)`;
export const accentKey = () => store.raw('accentKey') || 'indigo';
export function setAccent(keyOrHex) {
  let colors;
  if (ACCENTS[keyOrHex]) { colors = ACCENTS[keyOrHex]; store.raw('accentKey', keyOrHex); }
  else if (/^#[0-9a-f]{6}$/i.test(keyOrHex)) {
    const [h, s, l] = hexToHsl(keyOrHex);
    colors = [keyOrHex, hsl(h + 32, Math.min(95, s + 5), Math.min(62, Math.max(48, l))), hsl(h + 64, Math.min(95, s + 8), Math.min(66, Math.max(50, l + 4)))];
    store.raw('accentKey', 'custom'); store.raw('accentCustom', keyOrHex);
  } else return;
  store.raw('accent', JSON.stringify(colors));
  const d = document.documentElement.style;
  d.setProperty('--a1', colors[0]); d.setProperty('--a2', colors[1]); d.setProperty('--a3', colors[2]);
}
export const bgPref = () => store.raw('bg') || 'aurora';
export async function setBg(key) {
  if (!BACKGROUNDS.includes(key)) key = 'aurora';
  store.raw('bg', key);
  document.documentElement.dataset.bg = key;
  if (key === 'image' || key === 'wallpaper') await loadBgImage();
}
export const motionReduced = () => document.documentElement.dataset.motion === 'reduce';
export function setMotion(reduce) {
  store.raw('motion', reduce ? 'reduce' : 'full');
  if (reduce) document.documentElement.dataset.motion = 'reduce'; else delete document.documentElement.dataset.motion;
}

// custom background image lives in IndexedDB (too big for localStorage)
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('mediagrab', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbOp(mode, fn) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const r = fn(tx.objectStore('kv'));
    tx.oncomplete = () => { db.close(); resolve(r?.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
  });
}
let bgUrl = null;
async function ensureBgUrl() {
  if (bgUrl) return bgUrl;
  try {
    const blob = await idbOp('readonly', (s) => s.get('bgImage'));
    if (blob) bgUrl = URL.createObjectURL(blob);
  } catch { /* IndexedDB unavailable */ }
  return bgUrl;
}
export async function loadBgImage() {
  const el = $('#bgImage');
  if (!el) return;
  const selected = wallpaperById(store.raw('wallpaper'));
  const url = bgPref() === 'wallpaper' ? selected?.url : await ensureBgUrl();
  el.style.backgroundImage = url ? `url("${url}")` : '';
}
/** Paint the uploaded image into the "My image" background card preview (if any). */
export async function paintBgPreviews(root = document) {
  const prev = root.querySelector?.('[data-bg-preview="image"]');
  if (!prev) return;
  const url = await ensureBgUrl();
  if (url) prev.style.backgroundImage = `url("${url}")`;
}
export async function setBgImage(file) {
  if (!file || !file.type.startsWith('image/')) return;
  // Preserve up to 4K while bounding decoded pixels and storage cost.
  if (file.size > 32 * 1024 * 1024) { toast(ui.lang === 'bn' ? 'সর্বোচ্চ 32 MB ছবি বেছে নিন।' : 'Choose an image up to 32 MB.', 'err'); return; }
  if (typeof createImageBitmap !== 'function') { toast('This browser cannot decode wallpaper uploads. Try the built-in library.', 'err'); return; }
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) { toast('This image could not be decoded.', 'err'); return; }
  let blob = file;
  try {
    const scale = Math.min(1, 3840 / bmp.width, 3840 / bmp.height);
    if (scale < 1 || file.size > 8e6) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      blob = await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', .92));
      if (!blob) throw new Error('Image encoding failed');
    }
    await idbOp('readwrite', (store) => store.put(blob, 'bgImage'));
  } catch {
    toast('Wallpaper could not be saved. Browser storage may be full or unavailable.', 'err'); return;
  } finally { bmp.close?.(); }
  if (bgUrl) { URL.revokeObjectURL(bgUrl); bgUrl = null; }
  await setBg('image');
  toast(t('bg.imageSet'), 'ok');
}

let wallpaperSelectionToken = 0;
export function openWallpaperPicker(category = 'all', page = 0, query = '', view = 'all') {
  wallpaperSelectionToken++;
  const bn = ui.lang === 'bn';
  const readList = key => { const value = store.get(key, []); return Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'string' && wallpaperById(id)))].slice(0, 100) : []; };
  const favourites = readList('wallpaperFavourites'), recent = readList('wallpaperRecent');
  let filtered = WALLPAPERS.filter(w => (category === 'all' || w.category === category) && `${w.title} ${w.category} ${w.id}`.toLowerCase().includes(query.toLowerCase().slice(0,100)));
  if (view === 'favourites') filtered = filtered.filter(w => favourites.includes(w.id));
  if (view === 'recent') filtered = recent.map(wallpaperById).filter(w => filtered.includes(w));
  const pages = Math.max(1, Math.ceil(filtered.length / 20));
  page = Math.max(0, Math.min(pages - 1, page));
  const data = {items:filtered.slice(page*20,page*20+20),pages,page,total:filtered.length};
  const active = store.raw('wallpaper');
  openModal(bn ? '4K wallpaper লাইব্রেরি' : '4K wallpaper library', `
    <div class="wallpaper-picker">
      <p>${bn ? '১০০০টি original vector wallpaper — বিমূর্ত ও বিষয়ভিত্তিক illustration। বেছে নিলেই প্রয়োগ হবে। Stock photo নয়; শুধু নির্বাচিত artwork ও বর্তমান পাতার preview load হবে।' : '1,000 original vector wallpapers: abstract art and subject illustrations, not stock photos. Select a card to apply instantly. Only this page of previews and the selected artwork load.'}</p>
      <label>${bn ? 'খুঁজুন' : 'Search'} <input id="wallpaperSearch" type="search" maxlength="100" value="${esc(query)}" placeholder="${bn ? 'নাম বা category' : 'Name or category'}"></label>
      <label>${bn ? 'তালিকা' : 'Collection'} <select class="select" id="wallpaperView"><option value="all">${bn ? 'সব' : 'All'}</option><option value="favourites" ${view === 'favourites' ? 'selected' : ''}>${bn ? 'পছন্দ' : 'Favourites'}</option><option value="recent" ${view === 'recent' ? 'selected' : ''}>${bn ? 'সাম্প্রতিক' : 'Recent'}</option></select></label>
      <label>${bn ? 'ক্যাটাগরি' : 'Category'} <select class="select" id="wallpaperCategory"><option value="all">${bn ? 'সব' : 'All'} (${WALLPAPERS.length})</option>${WALLPAPER_CATEGORIES.map((name) => `<option value="${name}" ${category === name ? 'selected' : ''}>${name} (50)</option>`).join('')}</select></label>
      <p role="status">${data.total} ${bn ? 'টি ফলাফল' : 'results'}</p>
      <div class="wallpaper-grid">${data.items.map((w) => `<button type="button" class="wallpaper-card${w.id === active && bgPref() === 'wallpaper' ? ' on' : ''}" data-wallpaper-id="${w.id}" aria-pressed="${w.id === active && bgPref() === 'wallpaper'}"><img src="${w.url}" alt="" loading="lazy" decoding="async" width="240" height="135"><b>${w.title}</b><small>4K · 3840 × 2160</small></button>`).join('')}</div>
      <button type="button" class="chip-btn" id="wallpaperFavourite" ${!wallpaperById(active) ? 'disabled' : ''}>${bn ? 'নির্বাচিত wallpaper পছন্দে যোগ/বাদ' : 'Toggle selected wallpaper favourite'}</button>
      <p id="wallpaperStatus" role="status">${wallpaperById(active) && bgPref() === 'wallpaper' ? esc(wallpaperById(active).title) : ''}</p>
      <div class="wallpaper-pager"><button type="button" class="chip-btn" id="wallpaperPrev" ${data.page === 0 ? 'disabled' : ''}>${bn ? 'আগের' : 'Previous'}</button><span>${data.page + 1} / ${data.pages} · ${data.total}</span><button type="button" class="chip-btn" id="wallpaperNext" ${data.page + 1 === data.pages ? 'disabled' : ''}>${bn ? 'পরের' : 'Next'}</button><button type="button" class="chip-btn" id="wallpaperDone">${bn ? 'শেষ' : 'Done'}</button></div>
    </div>`, { wide: true });
  $('#modal').onkeydown = (event) => {
    if (!$('#wallpaperCategory')) return;
    if (event.key === 'Escape') { event.preventDefault(); closeModal(); }
    if (event.key === 'Tab') {
      const focusable = $$('button:not(:disabled), select, input, [href]', $('#modal'));
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  };
  $('#wallpaperSearch').onchange = event => { openWallpaperPicker(category, 0, event.target.value, view); $('#wallpaperSearch')?.focus(); };
  $('#wallpaperView').onchange = event => openWallpaperPicker(category, 0, query, event.target.value);
  $('#wallpaperFavourite').onclick = () => { if (!wallpaperById(store.raw('wallpaper'))) return; const id=store.raw('wallpaper'); store.set('wallpaperFavourites', favourites.includes(id) ? favourites.filter(x=>x!==id) : [id,...favourites].slice(0,100)); openWallpaperPicker(category,page,query,view); };
  $('#wallpaperCategory').onchange = (event) => openWallpaperPicker(event.target.value, 0, query, view);
  $('#wallpaperPrev').onclick = () => openWallpaperPicker(category, data.page - 1, query, view);
  $('#wallpaperNext').onclick = () => openWallpaperPicker(category, data.page + 1, query, view);
  $('#wallpaperDone').onclick = () => { closeModal(); renderThemeMenu(); };
  $$('[data-wallpaper-id]').forEach((button) => button.onclick = async () => {
    const wallpaper = wallpaperById(button.dataset.wallpaperId);
    if (!wallpaper) return;
    // Decode before saving so a missing asset never replaces the current wallpaper.
    const token = ++wallpaperSelectionToken;
    button.disabled = true;
    try {
      const image = new Image(); image.src = wallpaper.url;
      await image.decode();
      if (token !== wallpaperSelectionToken || !$('#wallpaperStatus')) return;
      store.raw('wallpaper', wallpaper.id);
      store.set('wallpaperRecent', [wallpaper.id, ...readList('wallpaperRecent').filter(id => id !== wallpaper.id)].slice(0, 30));
      $('#wallpaperFavourite').disabled = false;
      await setBg('wallpaper');
      $$('[data-wallpaper-id]').forEach((card) => { const on = card === button; card.classList.toggle('on', on); card.setAttribute('aria-pressed', String(on)); });
      $('#wallpaperStatus').textContent = `${bn ? 'প্রয়োগ হয়েছে' : 'Applied'}: ${wallpaper.title}`;
      document.dispatchEvent(new CustomEvent('mg:appearance'));
    } catch { toast(bn ? 'Wallpaper load হয়নি। আবার চেষ্টা করুন।' : 'Wallpaper failed to load. Please try again.', 'err'); }
    finally { button.disabled = false; }
  });
}

const THEME_ICON = { system: 'monitor', light: 'sun', dark: 'moon', amoled: 'moon', gray: 'palette' };

/* ------------------------------------------------------------------ appearance panel markup (shared: nav menu + settings drawer) */
export function themeCardsHTML(attr = 'data-theme-set') {
  const pref = themePref();
  return `<div class="tp-grid" role="radiogroup" aria-label="${esc(t('theme.mode'))}">` +
    THEMES.map((k) => `
      <button type="button" class="tp-card${k === pref ? ' on' : ''}" ${attr}="${k}" role="radio" aria-checked="${k === pref}">
        <span class="tp-thumb tp-thumb-${k}" aria-hidden="true"><span class="tp-thumb-dot"></span><span class="tp-thumb-line w70"></span><span class="tp-thumb-line w45"></span></span>
        <span class="tp-name">${esc(t('theme.' + k))}</span>
        <span class="tp-check" aria-hidden="true">${icon('check')}</span>
      </button>`).join('') + `</div>`;
}

export function accentPickerHTML(attr = 'data-accent', customAttr = 'data-accent-custom') {
  const ak = accentKey();
  const custom = store.raw('accentCustom') || '#8b5cf6';
  const currentHex = ak === 'custom' ? custom : (ACCENTS[ak]?.[0] || custom);
  return `
    <div class="swatches">
      ${Object.entries(ACCENTS).map(([k, c]) => `
        <button type="button" class="swatch${k === ak ? ' on' : ''}" ${attr}="${k}" title="${esc(t('acc.' + k))}" aria-label="${esc(t('acc.' + k))}" aria-pressed="${k === ak}" style="background:linear-gradient(135deg,${c[0]},${c[1]},${c[2]})"><span class="sw-check" aria-hidden="true">${icon('check')}</span></button>`).join('')}
      <label class="swatch custom${ak === 'custom' ? ' on' : ''}" title="${esc(t('theme.custom'))}">
        <input type="color" ${customAttr} value="${esc(custom)}" aria-label="${esc(t('theme.custom'))}">
        <span class="sw-check" aria-hidden="true">${icon('check')}</span>
      </label>
    </div>
    <div class="tp-custom">
      <span class="tp-custom-dot" style="background:${esc(currentHex)}" aria-hidden="true"></span>
      <span class="tp-custom-name">${esc(t('theme.custom'))}</span>
      <input class="tp-hex" type="text" spellcheck="false" autocomplete="off" autocapitalize="none" maxlength="7" value="${esc(String(currentHex).toUpperCase())}" aria-label="${esc(t('theme.custom'))} (HEX)" data-accent-hex>
      <span class="tp-custom-hint">${esc(t('theme.customD'))}</span>
    </div>`;
}

export function bgCardsHTML(attr = 'data-bg-set') {
  const bg = bgPref();
  return `<div class="tp-grid tp-grid-bg" role="radiogroup" aria-label="${esc(t('theme.bg'))}">` +
    BACKGROUNDS.map((k) => `
      <button type="button" class="tp-card tp-bg-card${k === bg ? ' on' : ''}" ${attr}="${k}" role="radio" aria-checked="${k === bg}">
        <span class="tp-bg-preview tp-bg-${k}" data-bg-preview="${k}" aria-hidden="true">${k === 'image' ? icon('image') : ''}</span>
        <span class="tp-name">${esc(t('bg.' + k))}</span>
        <span class="tp-check" aria-hidden="true">${icon('check')}</span>
      </button>`).join('') + `</div><button class="chip-btn wallpaper-open" type="button" data-wallpaper-open>${ui.lang === 'bn' ? '১০০০টি 4K wallpaper বেছে নিন' : 'Browse 1,000 original 4K wallpapers'}</button><p class="tp-bg-hint">${ui.lang === 'bn' ? 'অরিজিনাল ভেক্টর আর্ট · 3840 × 2160 · নিজের ছবিও দিতে পারবেন' : 'Original vector art · 3840 × 2160 · or upload your own image'}</p>`;
}

export function liveStripHTML() {
  const pref = themePref(), ak = accentKey(), bg = bgPref();
  const accentName = ak === 'custom' ? t('theme.custom') : t('acc.' + ak);
  return `<div class="tp-live" aria-live="polite">
    <span class="tp-live-dot" aria-hidden="true"></span>
    <span class="tp-live-text">${esc(t('theme.' + pref))} · ${esc(accentName)} · ${esc(t('bg.' + bg))}</span>
    <span class="tp-live-badge">${esc(t('theme.live'))}</span>
  </div>`;
}

/** Shared custom-colour binding (colour input + HEX field) for any appearance panel root. */
export function bindAccentCustom(root, rerender) {
  if (!root) return;
  root.addEventListener('input', (e) => {
    if (e.target.matches?.('[data-accent-custom]')) {
      setAccent(e.target.value);
      const hex = root.querySelector('[data-accent-hex]');
      if (hex && document.activeElement !== hex) hex.value = String(e.target.value).toUpperCase();
      const dot = root.querySelector('.tp-custom-dot');
      if (dot) dot.style.background = e.target.value;
    }
  });
  root.addEventListener('change', (e) => {
    if (e.target.matches?.('[data-accent-custom]')) { rerender?.(); return; }
    if (e.target.matches?.('[data-accent-hex]')) {
      const v = String(e.target.value || '').trim();
      if (/^#?[0-9a-f]{6}$/i.test(v)) setAccent(v.startsWith('#') ? v : '#' + v);
      rerender?.();
    }
  });
}

export function renderThemeMenu() {
  const menu = $('#themeMenu');
  if (!menu) return;
  const pref = themePref();
  menu.innerHTML = `
    <div class="tp-head">${icon('palette')}<span>${esc(t('theme.title'))}</span></div>
    ${liveStripHTML()}
    <div class="label">${esc(t('theme.mode'))}</div>
    ${themeCardsHTML()}
    <div class="sep"></div>
    <div class="label">${esc(t('theme.accent'))}</div>
    ${accentPickerHTML()}
    <div class="sep"></div>
    <div class="label">${esc(t('theme.bg'))}</div>
    ${bgCardsHTML()}
    <input type="file" accept="image/*" id="bgFile" hidden>`;
  paintBgPreviews(menu);
  const icn = $('#themeIcon');
  if (icn) {
    const tpl = document.createElement('template');
    tpl.innerHTML = icon(THEME_ICON[pref] || 'palette');
    const svg = tpl.content.firstElementChild; svg.id = 'themeIcon'; icn.replaceWith(svg);
  }
}

export function bindThemeMenu() {
  const btn = $('#themeBtn'), menu = $('#themeMenu');
  if (!btn || !menu) return;
  const close = () => { endThemePreview(); menu.classList.add('hidden'); btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.classList.contains('hidden');
    if (open) { renderThemeMenu(); menu.classList.remove('hidden'); btn.setAttribute('aria-expanded', 'true'); } else close();
  });
  menu.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (e.target.closest('[data-wallpaper-open]')) { close(); openWallpaperPicker(); return; }
    const th = e.target.closest('[data-theme-set]');
    const ac = e.target.closest('[data-accent]');
    const bg = e.target.closest('[data-bg-set]');
    if (th) setTheme(th.dataset.themeSet);
    if (ac) { setAccent(ac.dataset.accent); renderThemeMenu(); }
    if (bg) {
      if (bg.dataset.bgSet === 'wallpaper') { close(); openWallpaperPicker(); return; }
      if (bg.dataset.bgSet === 'image') { $('#bgFile').click(); return; }
      await setBg(bg.dataset.bgSet); renderThemeMenu();
    }
  });
  bindAccentCustom(menu, renderThemeMenu);
  bindThemePreview(menu, 'themeSet');
  menu.addEventListener('change', async (e) => {
    if (e.target.id === 'bgFile' && e.target.files[0]) { await setBgImage(e.target.files[0]); renderThemeMenu(); }
  });
  document.addEventListener('click', (event) => {
    if (event.target.closest?.('[data-wallpaper-open]')) { close(); openWallpaperPicker(); return; }
    close();
  });
}

/* ------------------------------------------------------------------ language picker */
/**
 * The picker is a popover, not a toggle: fifteen languages cannot be cycled through one button.
 * Languages with a complete interface come first and are labelled as such; the rest are listed under
 * "interface in English" instead of being presented as finished translations.
 */
export function renderLangMenu() {
  const menu = $('#langMenu');
  if (!menu) return;
  const q = (menu.dataset.q || '').trim().toLowerCase();
  const rows = LANG_LIST.filter((l) => !q || l.native.toLowerCase().includes(q) || l.english.toLowerCase().includes(q) || l.code.toLowerCase().includes(q));
  const row = (l) => `<button type="button" class="lang-row${l.code === ui.lang ? ' on' : ''}" data-lang="${esc(l.code)}" role="option" aria-selected="${l.code === ui.lang}" lang="${esc(l.code)}">
      <span class="lr-native">${esc(l.native)}</span>${l.code === 'en' ? '' : `<span class="lr-en">${esc(l.english)}</span>`}
      ${l.code === ui.lang ? '<i class="lr-tick">✓</i>' : ''}</button>`;
  const core = rows.filter((l) => l.core), more = rows.filter((l) => !l.core);
  menu.innerHTML = `
    <div class="tp-head">${icon('globe')}<span>${esc(t('lang.title'))}</span></div>
    <input class="lang-search" id="langSearch" type="search" autocomplete="off" placeholder="${esc(t('lang.search'))}" value="${esc(menu.dataset.q || '')}" aria-label="${esc(t('lang.search'))}">
    <div class="lang-list" role="listbox" aria-label="${esc(t('lang.title'))}">
      ${core.length ? `<div class="label">${esc(t('lang.core'))}</div>${core.map(row).join('')}` : ''}
      ${more.length ? `<div class="label">${esc(t('lang.more'))}</div>${more.map(row).join('')}` : ''}
      ${rows.length ? '' : `<div class="label">${esc(t('lang.none'))}</div>`}
    </div>
    <p class="lang-note">${esc(t('lang.note'))}</p>`;
  const search = $('#langSearch', menu);
  search?.addEventListener('input', () => { menu.dataset.q = search.value; renderLangMenu(); });
  menu.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => {
    setLang(b.dataset.lang);
    menu.classList.add('hidden');
    $('#langBtn')?.setAttribute('aria-expanded', 'false');
  }));
  if (menu.dataset.open === '1') search?.focus();
}

export function bindLangMenu() {
  const btn = $('#langBtn'), menu = $('#langMenu');
  if (!btn || !menu) return;
  const close = () => { menu.classList.add('hidden'); btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.classList.contains('hidden');
    menu.dataset.open = open ? '1' : '0';
    menu.classList.toggle('hidden', !open);
    btn.setAttribute('aria-expanded', String(open));
    if (open) { menu.dataset.q = ''; renderLangMenu(); }
  });
  menu.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.classList.contains('hidden')) { close(); btn.focus(); }
  });
}

/* ------------------------------------------------------------------ shortcuts help */
export const SHORTCUTS = [
  [['/'], 'kb.focus'], [['Ctrl', 'V'], 'kb.paste'], [['D'], 'kb.downloads'], [['H'], 'kb.history'], [['S'], 'kb.settings'],
  [['T'], 'kb.theme'], [['L'], 'kb.lang'], [['M'], 'kb.tools'], [['←', '→'], 'kb.gallery'], [['A'], 'kb.selectAll'], [['?'], 'kb.help'], [['Esc'], 'kb.close'],
];
export function showShortcuts() {
  openModal(t('kb.title'), `<div class="kbd-list">${SHORTCUTS.map(([keys, k]) => `<div><span>${esc(t(k))}</span><span>${keys.map((x) => `<kbd>${esc(x)}</kbd>`).join(' ')}</span></div>`).join('')}</div>`);
}
const typing = (e) => !!e.target.closest?.('input, textarea, select, [contenteditable="true"]');

/* ------------------------------------------------------------------ PWA */
function setupPWA() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw?.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            toast(t('pwa.update'), 'info', { action: t('pwa.reload'), onAction: () => location.reload(), timeout: 12000 });
          }
        });
      });
    }).catch(() => {});
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    ui.installPrompt = e;
    $('#installBtn')?.classList.remove('hidden');
  });
  const install = async () => {
    if (ui.installPrompt) {
      ui.installPrompt.prompt();
      await ui.installPrompt.userChoice.catch(() => {});
      ui.installPrompt = null;
      $('#installBtn')?.classList.add('hidden');
    } else {
      toast(/iphone|ipad|ipod/i.test(navigator.userAgent) ? t('pwa.ios') : t('pwa.manual'), 'info', { timeout: 7000 });
    }
  };
  $('#installBtn')?.addEventListener('click', install);
  $('#installBtn2')?.addEventListener('click', install);
  $('#installBtn3')?.addEventListener('click', install);
  window.addEventListener('appinstalled', () => toast(t('pwa.done'), 'ok'));
}

/* ------------------------------------------------------------------ page chrome */
export function initChrome({ spa = false, onKey } = {}) {
  ui.spa = spa;
  // broken remote thumbnails just disappear (CSP forbids inline onerror handlers)
  document.addEventListener('error', (e) => { if (e.target?.tagName === 'IMG' && e.target.hasAttribute('data-fallback')) {
    const image = e.target;
    if (image.closest('#result .g-media, #result .rc-thumb, #result .ti')) {
      const fallback = document.createElement('span'); fallback.className = 'media-preview-fallback';
      fallback.textContent = ui.lang === 'bn' ? 'ছবির প্রিভিউ পাওয়া যায়নি। মূল পোস্ট বা ডাউনলোড চেষ্টা করুন।' : 'Image preview unavailable. Try the original post or download.';
      image.replaceWith(fallback);
    } else image.remove();
  } }, true);
  hydrateIcons();
  bindThemeMenu();
  renderThemeMenu();
  if (bgPref() === 'image' || bgPref() === 'wallpaper') loadBgImage();

  bindLangMenu();
  renderLangMenu();
  document.documentElement.dir = RTL_LANGS.has(ui.lang) ? 'rtl' : 'ltr';
  $('#sideLightBtn')?.addEventListener('click', () => setTheme('light'));
  $('#sideDarkBtn')?.addEventListener('click', () => setTheme('dark'));

  const mm = $('#mobileMenu'), mb = $('#menuBtn');
  const setMenu = (open) => { mm?.classList.toggle('open', open); mm?.setAttribute('aria-hidden', String(!open)); mb?.setAttribute('aria-expanded', String(open)); };
  mb?.addEventListener('click', () => setMenu(true));
  $$('[data-close-menu]').forEach((el) => el.addEventListener('click', () => setMenu(false)));

  // Smooth drawer switching on /app without full reload for History / Settings nav items
  $$('[data-open-drawer]').forEach((el) => el.addEventListener('click', (e) => {
    if (!ui.spa) return;
    e.preventDefault();
    setMenu(false);
    document.dispatchEvent(new (document.defaultView || window).CustomEvent('mg:open-drawer', { detail: el.dataset.openDrawer }));
  }));
  // Open language menu from any quick card trigger
  $$('[data-open-lang]').forEach((el) => el.addEventListener('click', (e) => {
    e.stopPropagation();
    $('#langBtn')?.click();
  }));
  // Populate real live status pill (never fake numbers)
  if (!spa && $('#topStatus') && typeof fetch === 'function') {
    fetch('/api/health', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject())).then(() => {
      const st = $('#topStatus');
      if (st) { st.dataset.state = 'online'; const tx = $('.status-text', st); if (tx) tx.textContent = t('nav.online'); }
    }).catch(() => {
      const st = $('#topStatus');
      if (st) { st.dataset.state = 'offline'; const tx = $('.status-text', st); if (tx) tx.textContent = t('nav.offline'); }
    });
  }
  // close "More" dropdowns when clicking elsewhere
  document.addEventListener('click', (e) => { $$('details.nav-more[open]').forEach((d) => { if (!d.contains(e.target)) d.removeAttribute('open'); }); });
  $('#modal')?.addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeModal(); setMenu(false); endThemePreview(); $('#themeMenu')?.classList.add('hidden'); }
    if (modalOpen() && modalKeyHandler && modalKeyHandler(e)) return;
    if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (onKey && onKey(e)) return;
    const k = e.key.toLowerCase();
    if (e.key === '?') { e.preventDefault(); showShortcuts(); }
    else if (k === 't') cycleTheme();
    else if (k === 'l') $('#langBtn')?.click();
    else if (k === 'm' && location.pathname !== '/tools') location.href = '/tools';
  });
  setupPWA();
}

/* ------------------------------------------------------------------ deep links */
/**
 * Honour `#hash` deep links: scroll the target into view and, for platform cards, flash it briefly.
 * Used by /platforms#instagram and /app#dashboard so menu entries land on the right content.
 */
export function initDeepLinks(root = document) {
  const jump = () => {
    const id = decodeURIComponent(location.hash.slice(1));
    if (!id) return;
    const el = root.getElementById(id) || root.querySelector(`[data-pf="${CSS.escape(id)}"], [name="${CSS.escape(id)}"]`);
    if (!el) return;
    const reduced = document.documentElement.dataset.motion === 'reduce'
      || matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    if (el.classList.contains('platform-detail') || el.hasAttribute('data-pf')) {
      el.classList.remove('mg-flash');
      void el.offsetWidth;           // restart the animation if the same link is used twice
      el.classList.add('mg-flash');
      setTimeout(() => el.classList.remove('mg-flash'), 1800);
    }
  };
  // let the page paint (and lazy sections mount) before measuring scroll positions
  requestAnimationFrame(() => setTimeout(jump, 60));
  window.addEventListener('hashchange', jump, { passive: true });
}
