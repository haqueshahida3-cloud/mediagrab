import { movePending, installPresetControls, safeDiagnostics } from './collection-controls.js';
import { appliedProfileOptions, collectionQuery, downloadPlan, galleryManifest, installGalleryFilter, installPlaylistControls, installProfiles, isUncertainSubmissionError } from './advanced-workspace.js';
import { readJobBatches } from './queue-recovery.js';
import { buildCatalog, evaluateCollection, searchCatalog, loadCollections, saveCollections, createCollection, tagCollection, loadRules, saveRules, createRule, applyAutomation, applyAutomationToBody, catalogKey, normalizeEntry } from './smart-collections.js';
import { defaultScheduler, loadScheduler, saveScheduler, canRetry, concurrencyCap, inOffPeakWindow } from './batch-scheduler.js';
import { mountVirtualList, computeWindow } from './virtual-list.js';
import { findDuplicateGroups, chooseKeepIndex, duplicatesToRemove, canonicalMediaKey } from './dedupe.js';
import { createWorkspaceExport, parseWorkspaceImport, mergeWorkspaceData, splitPastedLinks, filterAdvisorOptions } from './workspace-tools.js';
import { parseLocalSearch } from './local-intelligence.js';
import { linkHint, canonicalLink, preferredFormat, matchesHistory, exportHistory } from './polish.js';
import { downloadProgress, renderDownloadProgress } from './download-progress.js';
import { recoveryHint } from './reliability.js';
// MediaGrab downloader app (home page) — vanilla JS modules, no build step.
import {
  $, $$, esc, safeMediaUrl, sleep, truncate, store, ui, t, STRINGS, locale, localDigits, fmtNum, fmtCompact, fmtBytes, fmtSpeed, fmtDur,
  fmtDate, timeAgo, applyI18n, setLang, onLang, extractUrl, detectPlatform, pname, api, toast, openModal, closeModal,
  modalOpen, icon, brandIcon, hydrateIcons, initChrome, showShortcuts, THEMES, ACCENTS, BACKGROUNDS, themePref, setTheme,
  langName, openWallpaperPicker,
  accentKey, setAccent, bgPref, setBg, setBgImage, motionReduced, setMotion, saveUrl, saveBlob, PLATFORM_META,
  themeCardsHTML, accentPickerHTML, bgCardsHTML, liveStripHTML, bindAccentCustom, bindThemePreview, paintBgPreviews, endThemePreview,
} from './core.js';
import { attachInlinePreview, attachPhotoFullscreen } from './inline-preview.js';
import { creatorCard } from './creator-card.js';
import { qualityLabel } from './quality-label.js';
import { springTo, resetSpring, progressReadout } from './liquid.js';

const ACTIVE = new Set(['queued', 'preparing', 'downloading', 'processing']);
const DEFAULT_SETTINGS = {
  autoSave: true, autoFetch: true, notify: false, preferH264: true, clipboard: false, parallel: 3, keepHistory: true, favorites: [],
};

const state = {
  mode: 'single',
  info: null,
  infoUrl: '',
  fetchToken: 0,
  jobs: new Map(),
  jobMeta: store.get('jobs', {}),
  pending: store.get('pending', []),
  uncertain: store.get('uncertainSubmissions', []),
  queuePaused: store.get('queuePaused', false) === true,
  pendingMap: {},
  rowJobs: {},
  plMap: {},
  gsel: new Set(),
  history: store.get('history', []),
  recent: store.get('recent', []),
  collections: loadCollections(store),
  rules: loadRules(store),
  scheduler: loadScheduler(store),
  settings: Object.assign({}, DEFAULT_SETTINGS, store.get('settings', {})),
  config: null,
  health: null,
  pollTimer: null,
  clipLast: store.raw('clipLast') || '',
};
state.uncertain = Array.isArray(state.uncertain)
  ? state.uncertain.filter((item) => item && typeof item.id === 'string' && item.body?.url).slice(0, 20)
  : [];
const maxParallel = () => Math.min(5, Math.max(1, +state.settings.parallel || 3));
const saveSettings = () => store.set('settings', state.settings);

/* ------------------------------------------------------------------ hero rotator */
const ROTATE = ['YouTube', 'Facebook', 'Instagram', 'X (Twitter)', 'TikTok'];
const ROTATE_PF = ['youtube', 'facebook', 'instagram', 'twitter', 'tiktok'];
let rotIdx = 0;
function renderHeroTitle() {
  const h = $('.hero-title');
  const word = `<span class="rotator"><span class="rotator-word" id="rotator" data-pf="${ROTATE_PF[rotIdx]}">${esc(ROTATE[rotIdx])}</span></span>`;
  h.innerHTML = t('hero.title').replace('{p}', word);
}
function startRotator() {
  setInterval(() => {
    const el = $('#rotator');
    if (!el || document.hidden || motionReduced()) return;
    el.classList.add('out');
    setTimeout(() => {
      rotIdx = (rotIdx + 1) % ROTATE.length;
      el.textContent = ROTATE[rotIdx];
      el.dataset.pf = ROTATE_PF[rotIdx];
      el.classList.remove('out');
      el.classList.add('in');
      requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('in')));
    }, 350);
  }, 2400);
}

/* ------------------------------------------------------------------ static sections */
const FEATURES = [
  ['brand:youtube', 'premium.yt', 'premium.ytD', '/platforms'],
  ['brand:facebook', 'premium.fb', 'premium.fbD', '/platforms'],
  ['brand:instagram', 'premium.ig', 'premium.igD', '/platforms'],
  ['brand:tiktok', 'premium.tt', 'premium.ttD', '/platforms'],
  ['music', 'premium.mp3', 'premium.mp3D', '/tools'],
  ['tool', 'premium.more', 'premium.moreD', '/tools'],
];
const SUPPORT_CHIPS = ['youtube', 'facebook', 'instagram', 'twitter', 'tiktok'];
const PLATFORM_CARDS = ['youtube', 'facebook', 'instagram', 'twitter', 'tiktok'];
const orderedPlatforms = () => {
  const fav = state.settings.favorites || [];
  const chosen = SUPPORT_CHIPS.filter((p) => !fav.includes(p));
  return [...fav.filter((p) => SUPPORT_CHIPS.includes(p)), ...chosen];
};

function renderChips() {
  const fav = state.settings.favorites || [];
  $('#platformChips').innerHTML = orderedPlatforms().map((p) => `
    <button type="button" class="pchip ${fav.includes(p) ? 'is-fav' : ''}" data-chip="${p}"><span class="pdot pf-${p}">${brandIcon(p)}</span>${esc(pname(p))}<span class="fav" data-fav="${p}" role="button" aria-label="★ ${esc(pname(p))}" title="${esc(t('fav.hint'))}">★</span></button>`).join('');
}

function renderStatic() {
  renderChips();
  $('#featuresGrid').innerHTML = FEATURES.map(([ic, title, desc, href]) => {
    const body = ic.startsWith('brand:') ? brandIcon(ic.slice(6)) : icon(ic);
    const cls = ic.startsWith('brand:') ? ` pf-${ic.slice(6)}` : '';
    return `<a class="feature premium-feature${cls}" href="${href}"><div class="fi">${body}</div><div><h3>${esc(t(title))}</h3><p>${esc(t(desc))}</p></div><span class="feature-arrow" aria-hidden="true">${icon('arrow-right')}</span></a>`;
  }).join('');
  $('#platformGrid').innerHTML = PLATFORM_CARDS.map((p) => `
    <div class="pcard" data-pf="${p}"><div class="picon pf-${p}">${brandIcon(p)}</div><h3>${esc(pname(p))}</h3>
      <p>${esc(t('pc.' + p + '.d'))}</p>
      <div class="ptags">${t('pc.' + p + '.tags').split(',').map((x) => `<span>${esc(x.trim())}</span>`).join('')}</div></div>`).join('');
  const faqs = [];
  for (let i = 1; STRINGS.en['faq.q' + i] && faqs.length < 6; i++) faqs.push(i);
  $('#faqList').innerHTML = faqs.map((i) => `<details><summary>${esc(t('faq.q' + i))}</summary><div class="ans">${t('faq.a' + i)}</div></details>`).join('');
  if (state.health) $('#footerVersion').textContent = `v${state.health.version} · yt-dlp ${state.health.yt_dlp}`;
}

function toggleFavorite(p) {
  const fav = new Set(state.settings.favorites || []);
  fav.has(p) ? fav.delete(p) : fav.add(p);
  state.settings.favorites = [...fav];
  saveSettings();
  renderChips();
  if (!$('#settingsPanel').classList.contains('hidden')) renderSettings();
}

/* ------------------------------------------------------------------ input handling */
const input = () => $('#urlInput');

// Platform recognition is cheap but runs on every keystroke; coalesce it to one paint per frame so fast
// typing/paste never queues up redundant DOM work (the badge only needs to be right, not instant).
let badgeFrame = 0;
function updatePlatformBadge() {
  if (badgeFrame) return;
  badgeFrame = requestAnimationFrame(() => { badgeFrame = 0; paintPlatformBadge(); });
}
function paintPlatformBadge() {
  const val = input().value.trim();
  const url = extractUrl(val);
  const p = url ? detectPlatform(url) : null;
  const hint = linkHint(url);
  let hintBox = $('#smartLinkHint');
  if (!hintBox) { hintBox = document.createElement('p'); hintBox.id = 'smartLinkHint'; hintBox.className = 'polish-note'; hintBox.setAttribute('role','status'); $('#urlForm').after(hintBox); input().setAttribute('aria-describedby', 'dockHint smartLinkHint'); }
  const bn = ui.lang === 'bn';
  hintBox.textContent = hint ? `${pname(hint.platform)} · ${hint.kind === 'playlist' ? (bn ? 'প্লেলিস্ট শনাক্ত হয়েছে' : 'Playlist detected') : hint.kind === 'photo' ? (bn ? 'সম্ভাব্য ছবি' : 'Likely photo') : hint.kind === 'video' ? (bn ? 'সম্ভাব্য ভিডিও' : 'Likely video') : (bn ? 'মিডিয়ার ধরন যাচাই করা হবে' : 'Media type checked after resolving')}` : '';
  hintBox.hidden = !hint;
  const badge = $('#sbPlatform');
  const next = 'sb-platform' + (p ? ` detected pf-${p}` : '');
  if (badge.className !== next) { badge.className = next; badge.innerHTML = p ? brandIcon(p) : icon('link'); }
  $('#clearBtn').classList.toggle('hidden', !val);
}

function setMode(mode, focus = true) {
  state.mode = mode;
  $$('.mode-tab').forEach((b) => {
    const selected = b.dataset.mode === mode;
    b.classList.toggle('active', selected);
    b.setAttribute('aria-selected', String(selected));
    b.tabIndex = selected ? 0 : -1;
  });
  $('#urlForm').classList.toggle('hidden', mode !== 'single');
  $('#batchForm').classList.toggle('hidden', mode !== 'batch');
  if (focus) (mode === 'single' ? input() : $('#batchInput')).focus();
}

function parsedBatchUrls() {
  return $('#batchInput').value.split(/\s+/).map(extractUrl).filter(Boolean);
}
function batchUrls() {
  const seen = new Set();
  return parsedBatchUrls().filter((url) => {
    const key = canonicalLink(url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function renderBatchCount() {
  $('#batchCount').textContent = t('batch.count', { n: fmtNum(batchUrls().length) });
}

async function pasteFromClipboard() {
  try {
    const text = await navigator.clipboard.readText();
    const url = extractUrl(text);
    if (!url) { toast(t('err.noLinkClipboard'), 'err'); return; }
    hideClipSuggest();
    if (state.mode === 'batch') { $('#batchInput').value += ($('#batchInput').value ? '\n' : '') + text.trim(); renderBatchCount(); return; }
    input().value = url;
    updatePlatformBadge();
    if (state.settings.autoFetch) fetchInfo(url);
  } catch {
    toast(t('err.clipboard'), 'info');
    input().focus();
  }
}

/* -------- clipboard detection (only with permission) */
async function clipboardPermission() {
  try { return (await navigator.permissions.query({ name: 'clipboard-read' })).state; } catch { return 'unknown'; }
}
async function checkClipboard() {
  if (!state.settings.clipboard || document.hidden || !navigator.clipboard?.readText) return;
  if ((await clipboardPermission()) !== 'granted') return;
  try {
    const url = extractUrl(await navigator.clipboard.readText());
    if (!url || url === state.clipLast || url === state.infoUrl || url === extractUrl(input().value)) return;
    showClipSuggest(url);
  } catch { /* page not focused */ }
}
function showClipSuggest(url) {
  const box = $('#clipSuggest');
  const p = detectPlatform(url);
  box.className = 'clip-suggest';
  box.innerHTML = `<span class="pdot pf-${p}">${brandIcon(p)}</span><b>${esc(t('clip.found'))}</b><span class="cs-url">${esc(url)}</span>
    <button type="button" class="btn btn-primary btn-xs" id="clipUse">${esc(t('clip.use'))}</button>
    <button type="button" class="icon-btn" id="clipNo" aria-label="${esc(t('clip.dismiss'))}">${icon('x')}</button>`;
  const remember = () => { state.clipLast = url; store.raw('clipLast', url); };
  $('#clipUse').onclick = () => { remember(); hideClipSuggest(); fetchInfo(url); };
  $('#clipNo').onclick = () => { remember(); hideClipSuggest(); };
}
function hideClipSuggest() { const b = $('#clipSuggest'); b.className = 'hidden'; b.innerHTML = ''; }

/* ------------------------------------------------------------------ fetch info */
// One request layer for metadata. Three things it does that the old code did not:
//   1. cancels the previous /api/info request the moment a new one starts (AbortController),
//   2. coalesces identical in-flight requests (single-flight) so a double paste cannot hit the server twice,
//   3. remembers the last N answers so re-submitting a URL renders instantly with zero requests.
const INFO_CACHE_TTL = 5 * 60 * 1000;
const INFO_CACHE_MAX = 12;
const infoCache = new Map();   // key -> { data, at }
const infoInflight = new Map(); // key -> Promise
let infoAbort = null;          // AbortController of the request currently driving the UI

const infoKey = (url, playlist) => `${playlist ? 'pl' : 'vid'}:${canonicalLink(url)}`;

function infoFromCache(key) {
  const hit = infoCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > INFO_CACHE_TTL) { infoCache.delete(key); return null; }
  // refresh recency: Map iteration order is insertion order, so re-insert to move it to the end
  infoCache.delete(key); infoCache.set(key, hit);
  return hit.data;
}
function infoToCache(key, data) {
  infoCache.delete(key);
  infoCache.set(key, { data, at: Date.now() });
  while (infoCache.size > INFO_CACHE_MAX) infoCache.delete(infoCache.keys().next().value);
}
/** Drop a cached answer (used by an explicit retry so the user is never stuck with a stale failure). */
function forgetInfo(url, playlist = false) { infoCache.delete(infoKey(url, playlist)); }
window.__mgForgetInfo = forgetInfo;

function setLoading(on) {
  const b = $('#fetchBtn');
  b.classList.toggle('loading', on);
  b.disabled = on;
}

async function fetchInfo(raw, { playlist = false, force = false } = {}) {
  const url = extractUrl(raw);
  if (!url) { toast(t('err.invalidUrl'), 'err'); input().focus(); return false; }
  playlist = playlist || !!linkHint(url)?.playlist;
  const key = infoKey(url, playlist);
  if (!force && infoInflight.has(key) && !infoInflight.get(key).controller?.signal.aborted) return false;
  setMode('single', false);
  hideClipSuggest();
  input().value = url;
  paintPlatformBadge();
  const token = ++state.fetchToken;

  // a new submit always wins: whatever was in flight for the previous URL is now useless
  if (infoAbort && !infoInflight.has(key)) {
    infoAbort.abort();
    infoAbort = null;
  }

  state.infoUrl = url;
  state.rowJobs = {};
  state.plMap = {};

  const cached = force ? null : infoFromCache(key);
  if (cached) {
    state.info = cached;
    renderInfo(cached);
    setLoading(false);
    clearInterval(skeletonTimer);
    requestAnimationFrame(() => scrollToResult(true));
    return true;
  }

  setLoading(true);
  renderSkeleton(detectPlatform(url), playlist);
  scrollToResult();

  // single-flight: reuse an identical request that is already on the wire instead of sending another
  let request = infoInflight.get(key);
  if (request && request.controller?.signal.aborted) request = null;
  if (!request) {
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(new DOMException('Source timed out. Please try again.', 'TimeoutError')), 90000);
    infoAbort = ctrl;
    request = api('/api/info', { method: 'POST', body: { url, playlist }, signal: ctrl.signal })
      .then((data) => { if (!ctrl.signal.aborted) infoToCache(key, data); return data; })
      .finally(() => { clearTimeout(timeout); if (infoInflight.get(key) === request) infoInflight.delete(key); if (infoAbort === ctrl) infoAbort = null; });
    request.controller = ctrl;
    infoInflight.set(key, request);
  }

  try {
    const data = await request;
    if (token !== state.fetchToken) return false;  // a newer submit already took over
    state.info = data;
    renderInfo(data);
    addHistory(data, url);
    requestAnimationFrame(() => scrollToResult(true));
    return true;
  } catch (e) {
    if (token !== state.fetchToken || e.name === 'AbortError') return false;
    state.info = null;
    renderError(e, url, playlist);
    return false;
  } finally {
    if (token === state.fetchToken) { setLoading(false); clearInterval(skeletonTimer); clearTimeout(slowInfoTimer); }
  }
}

function renderInfo(d, keep = false) {
  attachInlinePreview(null, d);
  if (d.type === 'playlist') renderPlaylist(d, keep);
  else if (d.type === 'gallery') renderGallery(d, keep);
  else renderVideo(d, keep);
}

function scrollToResult(onlyIfHidden = false) {
  const el = $('#result');
  const navH = ($('.nav')?.offsetHeight || 64) + 14;
  const top = el.getBoundingClientRect().top;
  if (onlyIfHidden && top >= navH - 4 && top < window.innerHeight * 0.6) return;
  window.scrollTo({ top: Math.max(0, top + window.scrollY - navH), behavior: motionReduced() ? 'auto' : 'smooth' });
}

let skeletonTimer = null;
let slowInfoTimer = null;
function renderSkeleton(platform, playlist) {
  clearInterval(skeletonTimer);
  clearTimeout(slowInfoTimer);
  const msgs = [t('load.connect', { p: pname(platform || 'other') }), t('load.reading'), playlist ? t('load.playlist') : t('load.formats'), t('load.almost')];
  $('#result').innerHTML = `
    <div class="card skeleton-card" aria-busy="true" role="status" aria-live="polite">
      <div class="rc-top">
        <div class="sk" style="aspect-ratio:16/9;border-radius:16px"></div>
        <div style="display:flex;flex-direction:column;gap:12px">
          <div class="sk" style="height:22px;width:120px;border-radius:99px"></div>
          <div class="sk" style="height:26px;width:85%"></div><div class="sk" style="height:26px;width:60%"></div>
          <div class="sk" style="height:18px;width:40%"></div>
          <div style="display:flex;gap:8px"><div class="sk" style="height:28px;width:90px;border-radius:99px"></div><div class="sk" style="height:28px;width:70px;border-radius:99px"></div><div class="sk" style="height:28px;width:110px;border-radius:99px"></div></div>
        </div>
      </div>
      <div class="sk-status"><span class="spinner"></span><span id="skMsg">${esc(msgs[0])}</span></div>
      <div style="display:grid;gap:8px;margin-top:18px">${'<div class="sk" style="height:58px"></div>'.repeat(3)}</div>
    </div>`;
  slowInfoTimer = setTimeout(() => {
    const status = $('#skMsg');
    if (status) { clearInterval(skeletonTimer); status.textContent = ui.lang === 'bn' ? 'সোর্স সাড়া দিতে সময় নিচ্ছে। অপেক্ষা করুন বা আবার চেষ্টা করুন।' : 'The source is taking longer than usual. Wait or try again.'; }
  }, 15000);
  let i = 0;
  skeletonTimer = setInterval(() => {
    const el = $('#skMsg');
    if (!el) return clearInterval(skeletonTimer);
    i = Math.min(i + 1, msgs.length - 1);
    el.textContent = msgs[i];
  }, 1800);
}

function renderError(e, url, playlist) {
  const tips = t('tip.' + (e.code || 'failed'));
  $('#result').innerHTML = `
    <div class="card error-card" role="alert">
      <div class="ei">${icon('alert')}</div>
      <h3>${esc(t('err.title'))}</h3>
      <p>${esc(e.message)}</p>
      ${tips && !tips.startsWith('tip.') ? `<p class="tips">${esc(tips)}</p>` : '<div style="height:12px"></div>'}
      <div class="actions">
        <button class="btn btn-primary" id="retryInfo">${icon('refresh')}<span>${esc(t('err.retry'))}</span></button>
        <button class="btn btn-ghost" id="clearInfo">${icon('x')}<span>${esc(t('err.another'))}</span></button>
      </div>
    </div>`;
  $('#retryInfo').onclick = () => { forgetInfo(url, playlist); fetchInfo(url, { playlist, force: true }); };
  $('#clearInfo').onclick = () => { $('#result').innerHTML = ''; input().value = ''; updatePlatformBadge(); input().focus(); };
}

/* ------------------------------------------------------------------ shared result bits */
const stat = (ic, text) => `<span class="stat">${icon(ic)}${esc(text)}</span>`;
const initial = (s) => (String(s || '?').trim()[0] || '?').toUpperCase();
const MT_ICON = { video: 'film', audio: 'music', photo: 'image', carousel: 'images', album: 'images', mixed: 'layers', playlist: 'list' };
const mtBadge = (mt) => `<span class="mt-badge">${icon(MT_ICON[mt] || 'film')}${esc(t('mt.' + mt))}</span>`;

/* ------------------------------------------------------------------ single video / audio view */
function attachResultPlayer(thumb, d) {
  attachInlinePreview(thumb, d, { reduced: motionReduced });
}

function renderVideo(d, keepTab = false) {
  const prevTab = keepTab ? ($('.rc-tab.active')?.dataset.tab || 'video') : (d.video.length ? 'video' : 'audio');
  const prevAdv = keepTab ? readAdvancedRaw() : null;
  const first = d.video[0];
  const portrait = first && first.width && first.height && first.height > first.width;
  const stats = [
    !d.account && d.view_count != null && stat('eye', t('meta.views', { n: fmtCompact(d.view_count) })),
    !d.account && d.like_count != null && stat('heart', fmtCompact(d.like_count)),
    !d.account && d.comment_count != null && stat('message', fmtCompact(d.comment_count)),
    d.upload_date && stat('calendar', fmtDate(d.upload_date)),
  ].filter(Boolean).join('');
  const tabs = [
    d.video.length ? ['video', 'film', t('tab.video'), d.video.length] : null,
    ['audio', 'music', t('tab.audio'), d.audio.length],
    ['thumbs', 'image', t('tab.thumbs'), d.thumbnails.length],
    d.subtitles.length ? ['subs', 'captions', t('tab.subs'), d.subtitles.length] : null,
    ['advanced', 'sliders', t('tab.advanced'), null],
  ].filter(Boolean);
  const maxMin = state.config?.max_duration_minutes;
  const best = first ? `${first.label}${first.original ? ` · ${first.original}` : ''}` : '';
  const advisorRows = filterAdvisorOptions(d.video, { maxDuration: Number(maxMin) > 0 ? Number(maxMin) * 60 : Infinity });
  const recommended = advisorRows.slice().sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0) || Number(b.filesize || b.filesize_approx || 0) - Number(a.filesize || a.filesize_approx || 0))[0] || first;

  $('#result').innerHTML = `
  <article class="card result-card">
    <div class="rc-top">
      <div class="rc-thumb ${portrait ? 'portrait' : ''}" id="rcThumb" role="button" tabindex="0" aria-label="${esc(t('rc.preview'))}">
        ${d.thumbnail ? `<img src="${esc(safeMediaUrl(d.thumbnail))}" alt="" decoding="async" data-fallback>` : ''}
        <div class="play"><span>${icon('play')}</span></div>
        ${d.duration ? `<span class="rc-duration">${fmtDur(d.duration)}</span>` : ''}
        <span class="rc-pf pf-${esc(d.platform)}">${brandIcon(d.platform)}${esc(pname(d.platform))}</span>
      </div>
      <div class="rc-meta">
        <div class="rc-kickers">${mtBadge(d.media_type || 'video')}${d.max_badge && d.video.length ? `<span class="q-badge q-${esc(d.max_badge)}">${esc(d.max_badge)}</span>` : ''}</div>
        <h2 class="rc-title">${esc(d.title)}</h2>
        ${d.account ? accountHtml(d.account, d) : d.uploader ? `<div class="rc-uploader"><span class="avatar">${esc(initial(d.uploader))}</span><span>${esc(d.uploader)}</span>${d.verified ? `<span class="verified" title="Verified">${icon('verified')}</span>` : ''}</div>` : ''}
        ${stats ? `<div class="rc-stats">${stats}</div>` : ''}
        ${d.description ? `<p class="rc-desc" id="rcDesc" title="${esc(t('rc.more'))}">${esc(d.description)}</p>` : ''}
        ${d.is_live ? `<div class="notice">${icon('alert')}<div>${esc(t('rc.live'))}</div></div>` : ''}
        ${d.too_long ? `<div class="notice">${icon('alert')}<div>${esc(t('rc.tooLong', { m: localDigits(maxMin) }))}</div></div>` : ''}
        ${d.playlist_url ? `<div class="notice info">${icon('list')}<div>${esc(t('rc.inPlaylist'))} <button class="chip-btn" id="loadPlaylistBtn" style="margin:6px 0 0">${icon('list')}${esc(t('rc.loadPlaylist'))}</button></div></div>` : ''}
        <div class="rc-links">
          <a class="chip-btn" href="${esc(safeMediaUrl(d.webpage_url))}" target="_blank" rel="noopener noreferrer">${icon('external')}${esc(t('rc.open'))}</a>
          <button class="chip-btn" type="button" data-copy="${esc(d.webpage_url)}">${icon('copy')}${esc(t('rc.copy'))}</button>
          ${captionBtn(d)}
          ${navigator.share ? `<button class="chip-btn" type="button" id="shareBtn">${icon('share')}${esc(t('rc.share'))}</button>` : ''}
        </div>
      </div>
    </div>
    <div class="rc-tabs" role="tablist">
      ${tabs.map(([id, ic, label, n]) => `<button class="rc-tab" type="button" role="tab" id="resultTab-${id}" aria-controls="resultPanel-${id}" data-tab="${id}">${icon(ic)}${esc(label)}${n != null ? `<span class="count">${localDigits(n)}</span>` : ''}${id === 'advanced' ? '<span class="dot-on hidden" id="advDot"></span>' : ''}</button>`).join('')}
    </div>
    <div class="adv-active hidden" id="advActive"></div>
    ${d.video.length ? `<div class="rc-panel" id="resultPanel-video" role="tabpanel" aria-labelledby="resultTab-video" data-panel="video">
      ${d.formats_hidden ? `<div class="max-note warn">${icon('alert')}<div>${esc(t('rc.hidden'))}</div></div>` : ''}
      ${best ? `<div class="max-note">${icon('info')}<div>${esc(t('rc.maxAvail', { q: localDigits(best) }))}${d.platform === 'youtube' && d.max_res && d.max_res < 2160 && !d.formats_hidden ? ' · ' + esc(t('rc.no4k', { q: localDigits(first.label) })) : ''}</div></div>` : ''}
      ${recommended ? `<div class="max-note advisor-note">${icon('info')}<div><b>${ui.lang === 'bn' ? 'Format Advisor' : 'Format Advisor'}:</b> ${esc(recommended.label || recommended.format_note || recommended.format_id || 'Best available')} · ${esc(ui.lang === 'bn' ? 'উৎসে পাওয়া metadata অনুযায়ী; size অনুমান নয়।' : 'Based on source metadata; no file-size estimate is invented.')}</div></div>` : ''}
      ${videoPanel(d)}</div>` : ''}
    <div class="rc-panel hidden" id="resultPanel-audio" role="tabpanel" aria-labelledby="resultTab-audio" data-panel="audio">${d.media_type === 'audio' ? `<div class="max-note">${icon('music')}<div>${esc(t('rc.audioOnly'))}</div></div>` : ''}${audioPanel(d)}</div>
    <div class="rc-panel hidden" id="resultPanel-thumbs" role="tabpanel" aria-labelledby="resultTab-thumbs" data-panel="thumbs">${thumbsPanel(d)}</div>
    ${d.subtitles.length ? `<div class="rc-panel hidden" id="resultPanel-subs" role="tabpanel" aria-labelledby="resultTab-subs" data-panel="subs">${subsPanel(d)}</div>` : ''}
    <div class="rc-panel hidden" id="resultPanel-advanced" role="tabpanel" aria-labelledby="resultTab-advanced" data-panel="advanced">${advancedPanel(d)}</div>
  </article>`;

  hydrateIcons($('#result'));
  switchTab(tabs.some((x) => x[0] === prevTab) ? prevTab : tabs[0][0]);
  if (prevAdv) writeAdvancedRaw(prevAdv);
  bindResult(d);
  updateAdvancedIndicator();
  updateRowButtons();
}

function dlButton(kind, quality, label, extra = '') {
  return `<button class="btn-dl" type="button" data-dl data-kind="${kind}" data-quality="${esc(quality)}" data-label="${esc(label)}" ${extra}>${icon('download')}<span>${esc(t('btn.download'))}</span></button>`;
}

/**
 * Quality chips are built only from source-provided formats. All formats clears the highlight;
 * Other highlights nonstandard resolution heights. The complete format table stays available.
 */
const RUNG_BADGE = { 4320: '8K', 2160: '4K', 1080: 'FHD', 720: 'HD', 480: 'SD', 360: 'SD', 240: 'SD' };
const RUNG_ORDER = [4320, 2160, 1440, 1080, 720, 480, 360, 240, 144];
function rungOf(v) {
  const r = Number(v.res) || 0;
  const hit = RUNG_ORDER.find((x) => Math.abs(r - x) <= Math.max(24, x * 0.04));
  return hit || r;
}
function qualitySheet(d) {
  if (!d.video.length) return '';
  const have = new Map();
  for (const v of d.video) {
    const rung = rungOf(v);
    if (!have.has(rung) || (Number(v.res) || 0) > (Number(have.get(rung).res) || 0)) have.set(rung, v);
  }
  const rungs = [...RUNG_ORDER].filter((r) => have.has(r)).sort((a, b) => b - a);
  const extra = [...have.keys()].filter((r) => !RUNG_ORDER.includes(r)).sort((a, b) => b - a);
  const chip = (rung) => {
    const v = have.get(rung);
    const name = localDigits(qualityLabel(rung));
    const badge = v.badge || RUNG_BADGE[rung] || (rung >= 2160 ? '4K' : rung >= 720 ? 'HD' : 'SD');
    return `<button type="button" class="qchip" data-qrung="${rung}" data-qid="${esc(v.id === 'best' ? 'best' : v.id)}" aria-pressed="false"><b class="q-${esc(badge)}">${esc(name)}</b>${v.size ? `<span>${fmtBytes(v.size)}</span>` : ''}</button>`;
  };
  return `<div class="qsheet" data-qsheet>
    <div class="qsheet-head"><b>${esc(t('qs.title'))}</b><small>${esc(t('qs.onlyReal'))}</small></div>
    <div class="qsheet-chips" role="group" aria-label="${esc(t('qs.title'))}">
      <button type="button" class="qchip on" data-qrung="all" aria-pressed="true"><b>${esc(t('qs.all'))}</b><span>${localDigits(d.video.length)}</span></button>
      ${rungs.map(chip).join('')}
      ${extra.length ? `<button type="button" class="qchip" data-qrung="other" aria-pressed="false"><b class="q-SD">${esc(t('qs.other'))}</b><span>${localDigits(extra.length)}</span></button>` : ''}
    </div>
  </div>`;
}

function videoPanel(d) {
  if (!d.video.length) return `<div class="empty-note">${esc(t('rc.noVideo'))}</div>`;
  return `${qualitySheet(d)}<div class="fmt-list">${d.video.map((v) => {
    const extra = [v.ext.toUpperCase(), (v.codecs && v.codecs.length > 1 ? v.codecs.join('/') : v.codec), v.fps && v.fps > 30 ? `${v.fps}fps` : ''].filter(Boolean).join(' · ');
    return `<div class="fmt-row format-ticket${v === d.video[0] ? ' is-recommended' : ''}" data-qrow="${rungOf(v)}">
      <span class="q-badge q-${v.badge}">${esc(v.badge)}</span>
      <div class="fmt-main"><b>${esc(v.label)}${v.hdr ? ' <span class="tag hdr">HDR</span>' : ''}${v === d.video[0] ? ` <span class="tag">${esc(t('rc.best'))}</span>` : ''}</b><small>${v.original ? `<span class="orig">${esc(t('rc.orig', { r: localDigits(v.original) }))}</span> · ` : ''}${esc(extra)}</small></div>
      <span class="fmt-size"><small>${esc(ui.lang === 'bn' ? 'আনুমানিক সাইজ' : 'Estimated size')}</small><strong>${v.size ? '~' + fmtBytes(v.size) : esc(ui.lang === 'bn' ? 'সাইজ অজানা' : 'Size unknown')}</strong></span>
      ${dlButton('video', v.id === 'best' ? 'best' : v.id, v.label)}
    </div>`;
  }).join('')}</div>`;
}

function audioPanel(d) {
  if (!d.audio.length) return `<div class="empty-note">${esc(t('rc.noAudio'))}</div>`;
  return `<div class="fmt-list">${d.audio.map((a) => {
    const title = a.tier === 'kbps' ? `${localDigits(a.kbps)} kbps` : t('aq.' + a.tier);
    const upsampled = a.tier === 'kbps' && a.src_kbps && a.kbps > a.src_kbps + 16;
    const detail = [a.label, a.label === 'M4A' ? 'AAC' : '', a.label === 'WAV' ? 'PCM' : '',
      a.tier === 'original' && a.src_kbps ? `~${localDigits(a.src_kbps)} kbps` : '',
      upsampled ? t('aq.source', { k: localDigits(a.src_kbps) }) : '',
      a.tier === 'kbps' && a.kbps <= 128 ? t('aq.small') : ''].filter(Boolean).join(' · ');
    return `<div class="fmt-row">
      <span class="q-badge ${a.label === 'MP3' ? 'q-AUD' : 'q-AUD2'}">${esc(a.label)}</span>
      <div class="fmt-main"><b>${esc(title)}${a.popular ? ` <span class="tag">${esc(t('rc.popular'))}</span>` : ''}</b><small>${esc(detail)}</small></div>
      <span class="fmt-size">${a.size ? '~' + fmtBytes(a.size) : '—'}</span>
      ${dlButton('audio', a.id, a.label)}
    </div>`;
  }).join('')}</div>`;
}

function thumbsPanel(d) {
  if (!d.thumbnails.length) return `<div class="empty-note">${esc(t('rc.noThumbs'))}</div>`;
  return `<div class="thumb-grid">${d.thumbnails.map((th) => `
    <div class="thumb-card"><div class="ti"><img loading="lazy" decoding="async" src="${esc(safeMediaUrl(th.url))}" alt="" data-fallback></div>
      <div class="tf"><span>${esc(localDigits(th.label === 'Original' ? t('rc.original') : th.label))}</span>
      <a class="chip-btn" href="${esc(safeMediaUrl(th.download))}" download>${icon('download')}${esc(t('btn.save'))}</a></div></div>`).join('')}</div>`;
}

function subsPanel(d) {
  return `<div class="sub-list">${d.subtitles.map((s) => `
    <div class="sub-row">
      <div class="sl"><b>${esc(s.name)}</b><small>${esc(s.lang)} · ${esc(s.auto ? (s.translated ? t('subs.translated') : t('subs.auto')) : t('subs.manual'))}</small></div>
      <button class="chip-btn" type="button" data-sub="${esc(s.lang)}" data-auto="${s.auto ? 1 : 0}" data-fmt="srt">SRT</button>
      <button class="chip-btn" type="button" data-sub="${esc(s.lang)}" data-auto="${s.auto ? 1 : 0}" data-fmt="vtt">VTT</button>
    </div>`).join('')}</div>`;
}

function advancedPanel(d) {
  const subOpts = d.subtitles.map((s) => `<option value="${esc(s.lang)}">${esc(s.name)}${s.auto ? ' (auto)' : ''}</option>`).join('');
  const chapters = (d.chapters || []).filter((c) => c.start != null);
  return `
  <div class="adv-grid">
    <div class="adv-block">
      <h4>Platform canvas</h4>
      <label class="field">Aspect-ratio preset<select class="select" id="aspectRatio">
        <option value="original">Original — no conversion</option><option value="16:9">YouTube / X · 16:9</option>
        <option value="9:16">TikTok / Shorts / Reels · 9:16</option><option value="1:1">Instagram / X · 1:1</option><option value="4:5">Instagram feed · 4:5</option>
      </select></label><p>Video only. Fits the entire picture with padding, never crops. Re-encoding takes extra time.</p>
      ${d.platform === 'tiktok' ? '<label class="switch"><input type="checkbox" id="tiktokWatermark"><span class="track"></span>Original watermarked TikTok source</label><p>Only when the creator provides a downloadable source. If unavailable, the download fails rather than substituting another version.</p>' : ''}
    </div>
    <div class="adv-block">
      <h4>${icon('scissors')}${esc(t('adv.trim'))}</h4>
      <div class="row2">
        <label class="field">${esc(t('adv.start'))}<input class="input" id="trimStart" inputmode="numeric" placeholder="0:00"></label>
        <label class="field">${esc(t('adv.end'))}<input class="input" id="trimEnd" inputmode="numeric" placeholder="${d.duration ? asciiDigits(fmtDur(d.duration)) : '1:30'}"></label>
      </div>
      ${chapters.length ? `<select class="select" id="chapterSel" aria-label="${esc(t('adv.chapter'))}"><option value="">${esc(t('adv.chapter'))}</option>${chapters.map((c, i) => `<option value="${i}">${esc(fmtDur(c.start))} — ${esc(c.title)}</option>`).join('')}</select>` : ''}
      <label class="switch"><input type="checkbox" id="preciseCut"><span class="track"></span>${esc(t('adv.precise'))}</label>
      <p>${esc(t('adv.trimHint'))} Select one chapter above to download only that clip with precise cuts; then choose a video or audio quality.</p>
    </div>
    <div class="adv-block">
      <h4>${icon('wand')}${esc(t('adv.quality'))}</h4>
      <label class="switch"><input type="checkbox" id="preferH264" ${state.settings.preferH264 ? 'checked' : ''}><span class="track"></span>${esc(t('adv.h264'))}</label>
      <label class="switch"><input type="checkbox" id="embedMeta"><span class="track"></span>${esc(t('adv.meta'))}</label>
      <p>${esc(t('adv.h264Hint'))}</p>
    </div>
    ${d.sponsorblock ? `<div class="adv-block">
      <h4>${icon('skip')}SponsorBlock</h4>
      <label class="switch"><input type="checkbox" id="sponsorBlock"><span class="track"></span>${esc(t('adv.sponsor'))}</label>
      <p>${esc(t('adv.sponsorHint'))}</p>
    </div>` : ''}
    ${d.subtitles.length ? `<div class="adv-block">
      <h4>${icon('captions')}${esc(t('adv.subs'))}</h4>
      <label class="switch"><input type="checkbox" id="embedSubs"><span class="track"></span>${esc(t('adv.embedSubs'))}</label>
      <select class="select" id="subLang" aria-label="${esc(t('adv.subs'))}">${subOpts}</select>
    </div>` : ''}
    <div class="adv-block">
      <h4>${icon('type')}${esc(t('adv.filename'))}</h4>
      <input class="input" id="customName" maxlength="140" placeholder="${esc(truncate(d.title, 60))}" aria-label="${esc(t('adv.filename'))}">
      <p>${esc(t('adv.filenameHint'))}</p>
    </div>
  </div>
  <div class="adv-foot"><span>${icon('info')} ${esc(t('adv.note'))}</span><button class="chip-btn" type="button" id="advReset">${icon('refresh')}${esc(t('adv.reset'))}</button></div>`;
}

const TIME_RE = /^\d+(:\d{1,2}){0,2}(\.\d+)?$/;
const asciiDigits = (s) => String(s || '').replace(/[০-৯]/g, (c) => '০১২৩৪৫৬৭৮৯'.indexOf(c)).trim();
const ADV_IDS = ['aspectRatio', 'tiktokWatermark', 'trimStart', 'trimEnd', 'preciseCut', 'preferH264', 'embedMeta', 'sponsorBlock', 'embedSubs', 'subLang', 'customName'];
function readAdvancedRaw() {
  const out = {};
  for (const id of ADV_IDS) { const el = document.getElementById(id); if (el) out[id] = el.type === 'checkbox' ? el.checked : el.value; }
  return out;
}
function writeAdvancedRaw(v) {
  for (const [id, val] of Object.entries(v || {})) { const el = document.getElementById(id); if (!el) continue; if (el.type === 'checkbox') el.checked = !!val; else el.value = val; }
}
function readAdvanced(kind) {
  const r = readAdvancedRaw();
  const o = {};
  if (kind === 'video') {
    o.aspect_ratio = r.aspectRatio || 'original';
    o.tiktok_watermark = !!r.tiktokWatermark;
  }
  const ts = asciiDigits(r.trimStart), te = asciiDigits(r.trimEnd);
  if (ts) o.trim_start = ts;
  if (te) o.trim_end = te;
  if (r.preciseCut && (ts || te)) o.precise_cut = true;
  if (r.sponsorBlock && kind === 'video') o.sponsorblock = true;
  if (r.embedSubs && r.subLang && kind === 'video') { o.embed_subs = true; o.sub_lang = r.subLang; }
  o.prefer_h264 = r.preferH264 ?? state.settings.preferH264;
  if (kind === 'video' && r.embedMeta) o.embed_metadata = true;
  if ((r.customName || '').trim()) o.filename = r.customName.trim();
  return o;
}
function validateAdvanced() {
  let ok = true;
  for (const id of ['trimStart', 'trimEnd']) {
    const el = document.getElementById(id);
    if (!el) continue;
    const v = asciiDigits(el.value);
    const bad = v && !TIME_RE.test(v);
    el.classList.toggle('invalid', !!bad);
    if (bad) ok = false;
  }
  if (!ok) { toast(t('err.time'), 'err'); switchTab('advanced'); }
  return ok;
}
function updateAdvancedIndicator() {
  updateRowButtons();
  const r = readAdvancedRaw();
  const parts = [];
  if ((r.trimStart || '').trim() || (r.trimEnd || '').trim()) parts.push(`${t('adv.trim')}: ${r.trimStart || '0:00'} → ${r.trimEnd || t('adv.endShort')}`);
  if (r.aspectRatio && r.aspectRatio !== 'original') parts.push(r.aspectRatio);
  if (r.tiktokWatermark) parts.push('TikTok watermarked source');
  if (r.sponsorBlock) parts.push('SponsorBlock');
  if (r.embedSubs) parts.push(t('adv.subs'));
  if (r.embedMeta) parts.push(t('adv.metaShort'));
  if (r.preferH264 === false) parts.push(t('adv.noH264'));
  if ((r.customName || '').trim()) parts.push(t('adv.filename'));
  const on = parts.length > 0;
  $('#advDot')?.classList.toggle('hidden', !on);
  const box = $('#advActive');
  if (!box) return;
  box.classList.toggle('hidden', !on);
  box.innerHTML = on ? `<div class="notice info" style="margin-bottom:12px">${icon('sliders')}<div><b>${esc(t('adv.active'))}</b> ${esc(parts.join(' · '))}</div></div>` : '';
}

function switchTab(id) {
  $$('.rc-tab').forEach((b) => { b.classList.toggle('active', b.dataset.tab === id); b.setAttribute('aria-selected', String(b.dataset.tab === id)); b.tabIndex = b.dataset.tab === id ? 0 : -1; });
  $$('.rc-panel').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== id));
}

function installQualityPreference(d) {
  const bn = ui.lang === 'bn';
  const box = document.createElement('div'); box.className = 'polish-quality';
  box.innerHTML = `<label for="qualityPreference">${bn ? 'পছন্দের কোয়ালিটি' : 'Preferred quality'}</label><select id="qualityPreference"><option value="best">${bn ? 'সেরা উপলব্ধ' : 'Best available'}</option><option value="small">${bn ? 'ছোট ফাইল' : 'Smallest estimated file'}</option><option value="audio">${bn ? 'শুধু অডিও' : 'Audio only'}</option></select><p role="status" id="qualityPreferenceStatus"></p>`;
  $('#result .rc-tabs')?.before(box);
  if (!box.isConnected) $('#result').prepend(box);
  const select = box.querySelector('select');
  select.value = ['best','small','audio'].includes(store.get('qualityPreference','best')) ? store.get('qualityPreference','best') : 'best';
  const apply = () => {
    const choice = preferredFormat(d, select.value);
    $$('.is-preferred', $('#result')).forEach(el => el.classList.remove('is-preferred'));
    const message = $('#qualityPreferenceStatus');
    message.textContent = choice ? (bn ? 'পছন্দের ফরম্যাট চিহ্নিত—ডাউনলোড করতে বোতাম চাপুন।' : 'Preferred format highlighted. Choose Download to start.') : (bn ? 'এই পছন্দের ফরম্যাট বা সাইজ পাওয়া যায়নি। অন্য ফরম্যাট বেছে নিন।' : 'Preferred format or size estimate unavailable. Choose another format.');
    if (!choice) return;
    switchTab(choice.kind);
    $$('[data-dl]', $('#result')).find(b => b.dataset.kind === choice.kind && b.dataset.quality === String(choice.format.id))?.closest('.fmt-row')?.classList.add('is-preferred');
  };
  select.addEventListener('change', () => { store.set('qualityPreference',select.value); apply(); });
  apply();
}

function bindResult(d) {
  const root = $('#result');
  installQualityPreference(d);
  $$('.rc-tab', root).forEach((b, index, tabs) => {
    b.addEventListener('click', () => switchTab(b.dataset.tab));
    b.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const n = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (index + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      switchTab(tabs[n].dataset.tab); tabs[n].focus();
    });
  });
  $('#rcDesc')?.addEventListener('click', (e) => e.currentTarget.classList.toggle('open'));
  const sheet = $('[data-qsheet]', root);
  if (sheet) {
    sheet.querySelectorAll('[data-qrung]').forEach((chip) => chip.addEventListener('click', () => {
      const val = chip.dataset.qrung;
      const other = val === 'other';
      const clear = val === 'all' || chip.classList.contains('on');
      sheet.querySelectorAll('[data-qrung]').forEach((c) => { c.classList.remove('on'); c.setAttribute('aria-pressed', 'false'); });
      $$('[data-qrow]', root).forEach((row) => {
        row.classList.remove('is-dim', 'is-hit');
        const match = other ? !RUNG_ORDER.includes(Number(row.dataset.qrow)) : Number(row.dataset.qrow) === Number(val);
        row.classList.toggle('is-dim', !clear && !match);
        row.classList.toggle('is-hit', !clear && match);
      });
      const selected = clear ? sheet.querySelector('[data-qrung=all]') : chip;
      selected?.classList.add('on'); selected?.setAttribute('aria-pressed', 'true');
      const first = $('.fmt-row.is-hit', root);
      if (first && !clear) first.scrollIntoView({ block: 'nearest', behavior: motionReduced() ? 'auto' : 'smooth' });
    }));
  }
  $('#loadPlaylistBtn')?.addEventListener('click', () => fetchInfo(d.playlist_url, { playlist: true }));
  $('#shareBtn')?.addEventListener('click', () => navigator.share({ title: d.title, url: d.webpage_url }).catch(() => {}));
  attachResultPlayer($('#rcThumb'), d);
  $$('[data-dl]', root).forEach((b) => b.addEventListener('click', () => {
    $$('[data-qrow]', root).forEach((row) => row.classList.remove('is-dim', 'is-hit'));
    sheet?.querySelectorAll('[data-qrung]').forEach((c) => { const all = c.dataset.qrung === 'all'; c.classList.toggle('on', all); c.setAttribute('aria-pressed', String(all)); });
  }, { capture: true }));

  $$('[data-dl]', root).forEach((btn) => btn.addEventListener('click', () => onRowDownload(btn)));
  $$('[data-sub]', root).forEach((btn) => btn.addEventListener('click', () => downloadSubtitle(btn, d)));
  const adv = $('[data-panel="advanced"]', root);
  adv.addEventListener('input', updateAdvancedIndicator);
  adv.addEventListener('change', updateAdvancedIndicator);
  $('#chapterSel')?.addEventListener('change', (e) => {
    if (e.target.value === '') return;
    const c = (d.chapters || []).filter((c) => c.start != null)[+e.target.value];
    if (!c) return;
    $('#trimStart').value = asciiDigits(fmtDur(c.start));
    $('#trimEnd').value = c.end != null ? asciiDigits(fmtDur(c.end)) : '';
    $('#preciseCut').checked = true;
    updateAdvancedIndicator();
  });
  $('#advReset')?.addEventListener('click', () => {
    writeAdvancedRaw({ aspectRatio: 'original', tiktokWatermark: false, trimStart: '', trimEnd: '', preciseCut: false, preferH264: state.settings.preferH264, embedMeta: false, sponsorBlock: false, embedSubs: false, customName: '' });
    $('#chapterSel') && ($('#chapterSel').value = '');
    $$('.input.invalid', root).forEach((x) => x.classList.remove('invalid'));
    updateAdvancedIndicator();
  });
}

function rowJobKey(btn) {
  const kind = btn.dataset.kind;
  const base = `${kind}:${btn.dataset.quality}`;
  return kind === 'gallery' ? base : `${base}:${JSON.stringify(readAdvanced(kind))}`;
}

async function onRowDownload(btn) {
  const token = state.fetchToken;
  const key = rowJobKey(btn);
  const jid = state.rowJobs[key];
  const job = jid && state.jobs.get(jid);
  if (job && job.status === 'finished') return saveFile(job);
  if (job && (ACTIVE.has(job.status) || job.status === 'paused')) return openDrawer('queue');
  if (job && (job.status === 'error' || job.status === 'cancelled')) return retryJob(job.id);
  const d = state.info;
  const kind = btn.dataset.kind;
  let body;
  if (kind === 'gallery') {
    const items = btn.dataset.items ? btn.dataset.items.split(',').map(Number) : [];
    const it = items.length === 1 ? d.items.find((x) => x.index === items[0]) : null;
    body = { url: state.infoUrl, kind: 'gallery', items, title: d.title, thumbnail: it?.preview || d.thumbnail };
  } else {
    if (!validateAdvanced()) return;
    // Some sources (Facebook in particular) use the whole post caption as the title. The server normalises
    // it, but sending a sane length keeps the request small and the queue card readable.
    body = { url: state.infoUrl, kind, quality: btn.dataset.quality, label: btn.dataset.label, title: truncate((d?.title || '').replace(/\s+/g, ' ').trim(), 200), thumbnail: d?.thumbnail, options: readAdvanced(kind) };
  }
  btn.disabled = true;
  try {
    const created = await submitJob(body);
    if (created && token === state.fetchToken) state.rowJobs[key] = created.id;
  } catch { /* toast shown */ } finally {
    btn.disabled = false;
    updateRowButtons();
  }
}

function updateRowButtons() {
  collectionQuery('[data-dl]').forEach((btn) => {
    const job = state.jobs.get(state.rowJobs[rowJobKey(btn)]);
    btn.classList.remove('is-busy', 'is-done', 'is-error', 'indeterminate');
    btn.style.removeProperty('--p');
    const baseLabel = btn.dataset.text || t('btn.download');
    const row=btn.closest('.fmt-row');
    if(row){
      let monitor=row.querySelector('.dl-monitor-host');
      if(job && !monitor){monitor=document.createElement('div');monitor.className='dl-monitor-host';row.append(monitor);}
      if(monitor) { monitor.hidden=!job; monitor.innerHTML=job?renderDownloadProgress(job,{escape:esc,digits:localDigits,stage:stageText,bytes:fmtBytes,speed:fmtSpeed,duration:fmtDur,bn:ui.lang==='bn'}):''; }
    }
    if (!job) { btn.innerHTML = `${icon(btn.dataset.icon || 'download')}<span>${esc(baseLabel)}</span>`; return; }
    if (job.status === 'finished') { btn.classList.add('is-done'); btn.innerHTML = `${icon('save')}<span>${esc(t('btn.saveFile'))}</span>`; return; }
    if (job.status === 'error' || job.status === 'cancelled') { btn.classList.add('is-error'); btn.innerHTML = `${icon('refresh')}<span>${esc(t('btn.retry'))}</span>`; return; }
    if (job.status === 'paused') { btn.innerHTML = `${icon('pause')}<span>${esc(t('stage.short.paused'))}</span>`; return; }
    btn.classList.add('is-busy');
    const progress = downloadProgress(job);
    const indet = !progress.determinate;
    btn.classList.toggle('indeterminate', indet);
    btn.style.setProperty('--p', `${progress.percent}%`);
    const label = progress.determinate ? localDigits(`${progress.percent}%`) : t('stage.short.' + job.status);
    btn.innerHTML = `<span class="spinner"></span><span>${esc(label)}</span>`;
  });
}

async function downloadSubtitle(btn, d) {
  const old = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner" style="width:14px;height:14px;border-width:2px;border-color:var(--border-strong);border-top-color:var(--text)"></span>';
  try {
    const res = await api('/api/subtitles', { method: 'POST', raw: true, body: { url: state.infoUrl, lang: btn.dataset.sub, auto: btn.dataset.auto === '1', fmt: btn.dataset.fmt } });
    const blob = await res.blob();
    const cd = res.headers.get('content-disposition') || '';
    const m = cd.match(/filename\*=UTF-8''([^;]+)/i);
    const name = m ? decodeURIComponent(m[1]) : `${truncate(d.title, 80)} [${btn.dataset.sub}].${btn.dataset.fmt}`;
    const url = URL.createObjectURL(blob);
    saveUrl(url, name);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast(t('toast.subSaved'), 'ok');
  } catch (e) {
    toast(e.message, 'err');
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
}

/* ------------------------------------------------------------------ photo / carousel / album / mixed view */
const captionOf = (d) => (d.description || '').trim() || (d.title && d.title !== 'Untitled' ? d.title.trim() : '');
const captionBtn = (d) => { const c = captionOf(d); return c ? `<button class="chip-btn" type="button" data-copy="${esc(c)}" title="${esc(t('rc.copyCaptionTip'))}">${icon('copy')}${esc(t('rc.copyCaption'))}</button>` : ''; };

/* ------------------------------------------------------------------ account (author) of the post */
const compactNum = (n) => (ui.lang === 'bn' ? fmtNum(n) : new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n));

function accountHtml(a, media = {}) {
  return creatorCard(a, media, { esc, t, icon, compactNum });
}
// a broken avatar image simply disappears and the initial letter underneath stays
document.addEventListener('error', (e) => { if (e.target?.classList?.contains('acc-img')) e.target.remove(); }, true);
(() => { // styles for the account card load on demand (no change to the page template needed)
  if (document.getElementById('accountCss')) return;
  const l = document.createElement('link');
  l.id = 'accountCss'; l.rel = 'stylesheet'; l.href = '/static/css/account-card.css?v=creator1';
  document.head.appendChild(l);
})();

function renderGallery(d, keep = false) {
  const visual = d.items.filter((i) => i.type !== 'audio');
  if (!keep) state.gsel = new Set(visual.map((i) => i.index));
  const sub = [
    d.uploader ? `<span>${icon('verified')} ${esc(d.uploader)}</span>` : '',
    d.upload_date ? `<span>${icon('calendar')} ${esc(fmtDate(d.upload_date))}</span>` : '',
    d.counts.image ? `<span>${icon('image')} ${esc(t('g.photos', { n: localDigits(d.counts.image) }))}</span>` : '',
    d.counts.video ? `<span>${icon('film')} ${esc(t('g.videos', { n: localDigits(d.counts.video) }))}</span>` : '',
    d.counts.audio ? `<span>${icon('music')} ${esc(t('g.sound'))}</span>` : '',
  ].filter(Boolean).join('');
  const note = d.note === 'partial' ? t('g.partial', { n: localDigits(d.counts.image), t: localDigits(d.total || '?') }) : d.note === 'preview_only' ? t('g.preview') : '';
  const mediaRows = d.items.map((it) => it.type === 'audio' ? `
    <div class="g-audio" data-gaudio="${it.index}"><div class="ga-ic">${icon('music')}</div>
      <div class="grow" style="min-width:0"><b>${esc(it.title || t('g.audioTitle'))}</b><div class="muted" style="font-size:.82rem">${esc(t('g.audioTitle'))}${it.duration ? ' · ' + fmtDur(it.duration) : ''} · ${esc((it.ext || 'mp3').toUpperCase())}</div></div>
      ${dlButton('gallery', 'i' + it.index, 'audio', `data-items="${it.index}"`)}</div>` : `
    <div class="g-item ${state.gsel.has(it.index) ? 'selected' : ''}" data-gi="${it.index}">
      <label class="g-check" aria-label="${esc(t('g.of', { i: localDigits(it.index), n: localDigits(visual.length) }))}"><input type="checkbox" data-gsel="${it.index}" ${state.gsel.has(it.index) ? 'checked' : ''}>${icon('check')}</label>
      ${visual.length > 1 ? `<span class="g-idx">${localDigits(it.index)}/${localDigits(visual.length)}</span>` : ''}
      <div class="g-media" data-view="${it.index}" role="button" tabindex="0" aria-label="${esc(t('g.view'))}">
        ${it.preview ? `<img loading="lazy" decoding="async" src="${esc(safeMediaUrl(it.preview))}" alt="${esc(it.alt || '')}" data-fallback>` : icon(it.type === 'video' ? 'film' : 'image')}
        ${it.type === 'video' ? `<span class="g-type">${icon('play')}${it.duration ? fmtDur(it.duration) : esc(t('mt.video'))}</span>` : ''}
      </div>
      <div class="g-foot"><span>${esc(it.label ? localDigits(it.label) : (it.ext || '').toUpperCase())}${it.label && it.ext ? ' · ' + esc(it.ext.toUpperCase()) : ''}</span>
        ${dlButton('gallery', 'i' + it.index, it.type, `data-items="${it.index}"`)}</div>
    </div>`).join('');
  $('#result').innerHTML = `
  <article class="card gallery-card">
    <div class="g-head">
      <div class="g-cover">${d.thumbnail ? `<img loading="lazy" src="${esc(safeMediaUrl(d.thumbnail))}" alt="" decoding="async" data-fallback>` : ''}</div>
      <div style="min-width:0">
        <div class="rc-kickers">${mtBadge(d.media_type)}<span class="pl-kicker pf-${esc(d.platform)}">${brandIcon(d.platform)}${esc(pname(d.platform))}</span></div>
        <h2>${esc(d.title)}</h2>
        <div class="g-sub">${sub}</div>
        ${d.account ? accountHtml(d.account, d) : ''}
        ${captionOf(d) ? `<div class="rc-links" style="margin-top:10px">${captionBtn(d)}</div>` : ''}
      </div>
    </div>
    ${note ? `<div class="max-note warn" style="margin-top:14px">${icon('info')}<div>${esc(note)}</div></div>` : ''}
    ${visual.length ? `<div class="g-toolbar">
      <label class="check"><input type="checkbox" id="gAll" checked><span>${esc(t('g.selectAll'))} ${ui.lang === 'bn' ? 'দৃশ্যমান মিডিয়া' : 'visual items'}</span></label>
      <span class="muted" id="gCount" role="status" aria-live="polite"></span><span class="grow"></span>
      <button class="btn btn-ghost btn-sm" type="button" id="gSel">${icon('download')}<span id="gSelLabel"></span></button>
      ${visual.length > 1 ? dlButton('gallery', 'all', 'ZIP', 'data-items="" data-icon="archive" data-text="' + esc(t('g.dlAll')) + '" id="gZip"') : ''}
    </div>` : ''}
    <div class="g-grid" id="gGrid" style="${visual.length > 1 ? '' : 'margin-top:16px'}">${mediaRows}</div>
  </article>`;
  installGalleryFilter(d, ui.lang === 'bn', document, updateGallerySel, selectGalleryVisiblePage);
  bindGallery(d);
  updateGallerySel();
  updateRowButtons();
}

function selectGalleryVisiblePage(indexes) {
  const list = (indexes || []).map(Number).filter((index) => state.info?.items?.some((item) => item.index === index && item.type !== 'audio'));
  const select = !list.length || !list.every((index) => state.gsel.has(index));
  list.forEach((index) => select ? state.gsel.add(index) : state.gsel.delete(index));
  updateGallerySel();
}

function updateGallerySel() {
  const d = state.info;
  if (!d || d.type !== 'gallery') return;
  const visual = d.items.filter((i) => i.type !== 'audio');
  const n = state.gsel.size;
  collectionQuery('.g-item').forEach((el) => el.classList.toggle('selected', state.gsel.has(+el.dataset.gi)));
  collectionQuery('[data-gsel]').forEach((checkbox) => { checkbox.checked = state.gsel.has(+checkbox.dataset.gsel); });
  const all = $('#gAll');
  if (all) { all.checked = visual.length > 0 && n === visual.length; all.indeterminate = n > 0 && n < visual.length; }
  const filter = $('[data-gallery-filter]')?.value || '';
  const matching = visual.filter((item) => !filter || item.type === filter);
  const hiddenSelected = visual.filter((item) => state.gsel.has(item.index) && filter && item.type !== filter).length;
  const count = $('#gCount');
  if (count) count.textContent = `${t('g.selected', { n: localDigits(n) })} · ${localDigits(matching.length)} ${ui.lang === 'bn' ? 'টি মিলছে' : 'match filter'}${hiddenSelected ? ` · ${localDigits(hiddenSelected)} ${ui.lang === 'bn' ? 'টি ফিল্টারে লুকানো' : 'selected hidden by filter'}` : ''}`;
  const selBtn = $('#gSel');
  if (selBtn) { $('#gSelLabel').textContent = t('g.dlSelected', { n: localDigits(n) }); selBtn.disabled = n === 0; }
}

function gallerySafeName(value, limit) {
  const cleaned = String(value || '').normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[ ._-]+|[ ._-]+$/g, '').slice(0, limit).replace(/[ ._-]+$/g, '');
  return cleaned || 'media';
}
function galleryBaseName(d) {
  const who = gallerySafeName(d.uploader || d.platform || 'media', 40);
  const what = gallerySafeName(d.title || d.id || 'post', 70);
  return gallerySafeName(what.toLocaleLowerCase().startsWith(who.toLocaleLowerCase()) ? what : `${who} - ${what}`, 110);
}
function galleryItemNamePreview(d, item, visualCount) {
  const base = galleryBaseName(d);
  const stem = visualCount === 1 ? base : `${base} (${String(item.index).padStart(2, '0')} of ${String(visualCount).padStart(2, '0')})`;
  const ext = typeof item.ext === 'string' && /^[a-z0-9]{1,12}$/i.test(item.ext) ? item.ext.toLowerCase() : null;
  return ext ? `${stem}.${ext}` : `${stem} · ${ui.lang === 'bn' ? 'এক্সটেনশন সোর্স নির্ধারণ করবে' : 'extension set by source response'}`;
}

function openGalleryPlanner(d, items, token, rowKey) {
  const bn = ui.lang === 'bn';
  const visualCount = d.items.filter((item) => item.type !== 'audio').length;
  const rows = items.map((item, index) => `
    <label class="gallery-plan-row"><input type="checkbox" data-gallery-plan-index="${item.index}" checked>
      ${item.preview ? `<img loading="lazy" src="${esc(safeMediaUrl(item.preview))}" alt="">` : `<span class="gallery-plan-thumb">${icon(item.type === 'video' ? 'film' : 'image')}</span>`}
      <span><b>${bn ? 'সোর্স ক্রম' : 'Source order'} ${localDigits(index + 1)} · ${bn ? 'আইটেম' : 'item'} ${localDigits(item.index)}</b><small>${esc(item.type)} · ${esc(galleryItemNamePreview(d, item, visualCount))}</small></span>
    </label>`).join('');
  const html = `
    <div class="gallery-plan">
      <p>${esc(bn ? 'নির্বাচিত ভিজ্যুয়াল মিডিয়া যাচাই করুন। তালিকা সোর্সের ক্রমে; একটির বেশি হলে সার্ভার ZIP তৈরি করতে পারে। সাইজ এখন জানা নেই।' : 'Review the selected visual media. Rows follow source order. More than one selected item is packaged as a ZIP by the server. Size is unknown.')}</p>
      <div class="gallery-plan-summary"><b data-gallery-plan-count></b><span data-gallery-plan-output></span></div>
      <div class="gallery-plan-list">${rows}</div>
      <label class="check gallery-manifest-option"><input type="checkbox" id="galleryManifest">${esc(bn ? 'সোর্স মেটাডেটাসহ আলাদা JSON manifest সেভ করুন' : 'Save a separate JSON manifest with source metadata')}</label>
      <small>${esc(bn ? 'নামগুলো পূর্বরূপ; সোর্সের প্রাপ্ত ফাইল এক্সটেনশন আলাদা হতে পারে। কোনো সাইজ অনুমান বা media URL manifest-এ যোগ হয় না।' : 'Names are previews; the received file extension may differ. No size estimate or media URL is added to the manifest.')}</small>
      <div class="gallery-plan-actions"><button type="button" class="chip-btn" id="cancelGalleryPlan">${esc(bn ? 'ফিরে যান' : 'Back')}</button><button type="button" class="btn btn-primary" id="confirmGalleryPlan">${esc(bn ? 'নির্বাচিত ডাউনলোড' : 'Download selected')}</button></div>
    </div>`;
  openModal(bn ? 'গ্যালারি এক্সপোর্ট পরিকল্পনা' : 'Gallery export planner', html, { wide: true });
  const modal = $('#modal');
  const getSelected = () => items.filter((item) => modal.querySelector(`[data-gallery-plan-index="${item.index}"]`)?.checked);
  const count = modal.querySelector('[data-gallery-plan-count]');
  const output = modal.querySelector('[data-gallery-plan-output]');
  const confirm = modal.querySelector('#confirmGalleryPlan');
  const refresh = () => {
    const selected = getSelected();
    count.textContent = bn ? `${localDigits(selected.length)} টি নির্বাচিত` : `${selected.length} selected`;
    const base = galleryBaseName(d);
    output.textContent = selected.length > 1
      ? `${bn ? 'ZIP নামের পূর্বরূপ' : 'ZIP name preview'}: ${base} (${selected.length} files).zip`
      : selected.length === 1
        ? `${bn ? 'ফাইলের নামের পূর্বরূপ' : 'File name preview'}: ${galleryItemNamePreview(d, selected[0], visualCount)}`
        : (bn ? 'কমপক্ষে একটি আইটেম বাছুন।' : 'Select at least one item.');
    confirm.disabled = selected.length === 0;
  };
  modal.querySelectorAll('[data-gallery-plan-index]').forEach((checkbox) => checkbox.addEventListener('change', refresh));
  modal.querySelector('#cancelGalleryPlan').addEventListener('click', closeModal);
  confirm.addEventListener('click', async () => {
    const selected = getSelected();
    if (!selected.length) return;
    if (token !== state.fetchToken) { closeModal(); toast(bn ? 'সোর্স নির্বাচন বদলে গেছে; নতুন করে পরিকল্পনা করুন।' : 'The source changed. Review the selection again.', 'info'); return; }
    const indexes = selected.map((item) => item.index);
    const body = { url: state.infoUrl, kind: 'gallery', items: indexes, title: d.title, thumbnail: d.thumbnail };
    if (modal.querySelector('#galleryManifest').checked) {
      const manifest = galleryManifest(d, indexes);
      saveBlob(new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }), 'mediagrab-gallery-manifest.json');
    }
    closeModal();
    try {
      const job = await submitJob(body);
      if (token === state.fetchToken) state.rowJobs[rowKey] = job.id;
      updateRowButtons();
    } catch { /* safe error and uncertain-submission state are handled by submitJob */ }
  });
  refresh();
}

function bindGallery(d) {
  const root = $('#result');
  root.addEventListener('change', (e) => {
    const cb = e.target.closest('[data-gsel]');
    if (cb) { cb.checked ? state.gsel.add(+cb.dataset.gsel) : state.gsel.delete(+cb.dataset.gsel); updateGallerySel(); }
    if (e.target.id === 'gAll') {
      const visual = d.items.filter((i) => i.type !== 'audio');
      state.gsel = e.target.checked ? new Set(visual.map((i) => i.index)) : new Set();
      collectionQuery('[data-gsel]').forEach((x) => { x.checked = e.target.checked; });
      updateGallerySel();
    }
  });
  const view = (el) => openLightbox(d, +el.dataset.view);
  root.addEventListener('click', (e) => {
    const button = e.target.closest('[data-dl]');
    if (button && root.contains(button)) { onRowDownload(button); return; }
    const media = e.target.closest('[data-view]');
    if (media && root.contains(media)) view(media);
  });
  root.addEventListener('keydown', (e) => {
    const media = e.target.closest('[data-view]');
    if (media && ['Enter', ' '].includes(e.key)) { e.preventDefault(); view(media); }
  });
  $('#gSel')?.addEventListener('click', () => {
    const selected = d.items.filter((item) => item.type !== 'audio' && state.gsel.has(item.index));
    if (!selected.length) return toast(t('g.noneSel'), 'err');
    const indexes = selected.map((item) => item.index);
    const key = `gallery:${indexes.length === 1 ? 'i' + indexes[0] : 'sel' + indexes.join('-')}`;
    const existing = state.jobs.get(state.rowJobs[key]);
    if (existing?.status === 'finished') return saveFile(existing);
    if (existing && (ACTIVE.has(existing.status) || existing.status === 'paused')) return openDrawer('queue');
    if (existing && (existing.status === 'error' || existing.status === 'cancelled')) return retryJob(existing.id);
    openGalleryPlanner(d, selected, state.fetchToken, key);
  });
}

function openLightbox(d, index) {
  const visual = d.items.filter((i) => i.type !== 'audio');
  let pos = Math.max(0, visual.findIndex((i) => i.index === index));
  const draw = () => {
    const it = visual[pos];
    const media = it.type === 'image'
      ? `<img src="${esc(safeMediaUrl(it.full || it.preview))}" alt="${esc(it.alt || '')}">`
      : `<div style="position:relative">${it.preview ? `<img src="${esc(safeMediaUrl(it.preview))}" alt="">` : ''}<div class="max-note" style="margin-top:10px">${icon('film')}<div>${esc(t('mt.video'))}${it.duration ? ' · ' + fmtDur(it.duration) : ''}${it.label ? ' · ' + esc(it.label) : ''}</div></div></div>`;
    openModal(`${t('g.of', { i: localDigits(pos + 1), n: localDigits(visual.length) })} · ${truncate(d.title, 50)}`, `
      <div class="lightbox">${media}
        <div class="lb-nav">
          <button class="chip-btn" type="button" id="lbPrev" ${pos === 0 ? 'disabled' : ''}>${icon('chevron-left')}${esc(t('g.prev'))}</button>
          <span class="muted">${esc(it.label ? localDigits(it.label) : '')}${it.ext ? ' · ' + esc(it.ext.toUpperCase()) : ''}</span>
          <button class="chip-btn" type="button" id="lbNext" ${pos === visual.length - 1 ? 'disabled' : ''}>${esc(t('g.next'))}${icon('chevron-right')}</button>
          <button class="chip-btn" type="button" id="lbFullscreen">${esc(ui.lang === 'bn' ? 'ফুলস্ক্রিন ছবি' : 'Fullscreen viewer')}</button>
          <span id="lbStatus" role="status"></span>
          <button class="chip-btn primary" type="button" id="lbDl">${icon('download')}${esc(t('g.dlOne'))}</button>
        </div></div>`, {
      wide: true,
      onKey: (e) => {
        if (e.key === 'ArrowLeft' && pos > 0) { pos--; draw(); return true; }
        if (e.key === 'ArrowRight' && pos < visual.length - 1) { pos++; draw(); return true; }
        return false;
      },
    });
    attachPhotoFullscreen($('#modal'), $('#lbFullscreen'), $('#lbStatus'));
    $('#lbPrev')?.addEventListener('click', () => { if (pos > 0) { pos--; draw(); } });
    $('#lbNext')?.addEventListener('click', () => { if (pos < visual.length - 1) { pos++; draw(); } });
    $('#lbDl')?.addEventListener('click', () => {
      const btn = collectionQuery('[data-dl]').find((candidate) => candidate.dataset.quality === `i${it.index}`);
      closeModal();
      if (btn) onRowDownload(btn);
    });
  };
  draw();
}

/* ------------------------------------------------------------------ playlist view */
const PRESETS = [
  ['video:best', 'preset.vbest'], ['video:2160', 'preset.v2160'], ['video:1080', 'preset.v1080'], ['video:720', 'preset.v720'], ['video:480', 'preset.v480'], ['video:360', 'preset.v360'],
  ['audio:mp3-320', 'preset.mp3320'], ['audio:mp3-128', 'preset.mp3128'], ['audio:m4a', 'preset.m4a'],
];
function presetSelect(id, selected = 'video:720') {
  return `<select class="select" id="${id}" aria-label="Format">${PRESETS.map(([v, k]) => `<option value="${v}" ${v === selected ? 'selected' : ''}>${esc(t(k))}</option>`).join('')}</select>`;
}

function renderPlaylist(d, keep = false) {
  const prevChecked = keep ? new Set(collectionQuery('.pl-check:checked').map((c) => +c.dataset.idx)) : null;
  const prevPreset = keep ? $('#plPreset')?.value : null;
  $('#result').innerHTML = `
  <article class="card pl-card">
    <div class="pl-head">
      <div class="ph">${d.thumbnail ? `<img loading="lazy" src="${esc(safeMediaUrl(d.thumbnail))}" alt="" data-fallback>` : ''}</div>
      <div style="min-width:0">
        <div class="rc-kickers">${mtBadge('playlist')}<span class="pl-kicker pf-${esc(d.platform)}">${brandIcon(d.platform)}${esc(t('pl.kicker', { p: pname(d.platform) }))}</span></div>
        <h2>${esc(d.title)}</h2>
        <p>${[d.uploader ? esc(d.uploader) : '', esc(t('pl.count', { n: fmtNum(d.count) })), d.shown < d.count ? esc(t('pl.showing', { n: fmtNum(d.shown) })) : ''].filter(Boolean).join(' · ')}</p>
      </div>
    </div>
    <div class="pl-toolbar">
      <label class="check"><input type="checkbox" id="plAll" checked><span>${esc(t('pl.selectAll'))} ${ui.lang === 'bn' ? 'উপলব্ধ আইটেম' : 'available items'}</span></label>
      <span class="muted" id="plSelectionCount" role="status" aria-live="polite"></span><span class="grow"></span>
      ${presetSelect('plPreset', prevPreset || 'video:720')}
      <button class="btn btn-primary" type="button" id="plGo"><i data-icon="download"></i><span id="plGoLabel"></span></button>
    </div>
    <div class="pl-list">${d.entries.map((e) => `
      <div class="pl-item">
        <input type="checkbox" class="pl-check" data-idx="${e.index}" ${e.nested || e.unavailable ? 'disabled' : 'checked'} aria-label="${esc(e.title)}">
        <span class="idx">${localDigits(e.index)}</span>
        <div class="pt">${e.thumbnail ? `<img loading="lazy" decoding="async" src="${esc(safeMediaUrl(e.thumbnail))}" alt="" data-fallback>` : ''}${e.duration ? `<span>${fmtDur(e.duration)}</span>` : ''}</div>
        <div class="pi"><b title="${esc(e.title)}">${esc(e.title)}</b><small>${esc(e.uploader || '')}${e.unavailable ? ' · ' + esc(ui.lang === 'bn' ? 'সোর্স অনুযায়ী অনুপলব্ধ' : 'Unavailable according to source') : e.nested ? ' · ' + esc(ui.lang === 'bn' ? 'নেস্টেড প্লেলিস্ট' : 'Nested playlist') : ''}</small></div>
        <div class="pa"><span class="pl-state hidden" data-plstate="${e.index}"></span>${e.url ? `<button class="chip-btn" type="button" data-plopen="${esc(e.url)}">${icon('eye')}${esc(t('pl.open'))}</button>` : ''}</div>
      </div>`).join('')}</div>
  </article>`;
  if (prevChecked) collectionQuery('.pl-check').forEach((c) => { c.checked = !c.disabled && prevChecked.has(+c.dataset.idx); });
  const allChecks = () => collectionQuery('.pl-check');
  const refresh = () => {
    const checks = allChecks();
    const n = checks.filter((c) => c.checked && !c.disabled).length;
    $('#plGoLabel').textContent = t('pl.download', { n: fmtNum(n) });
    $('#plGo').disabled = n === 0;
    const selectable = checks.filter((c) => !c.disabled);
    $('#plAll').checked = selectable.length > 0 && selectable.every((c) => c.checked);
    $('#plAll').indeterminate = selectable.some((c) => c.checked) && !$('#plAll').checked;
    $('#plSelectionCount').textContent = `${localDigits(n)} ${ui.lang === 'bn' ? 'নির্বাচিত' : 'selected'} · ${localDigits(selectable.length)} ${ui.lang === 'bn' ? 'উপলব্ধ' : 'available'}`;
  };
  installPlaylistControls(d, refresh, ui.lang === 'bn');
  installPresetControls($('#plPreset'), store, ui.lang === 'bn');
  installProfiles($('#plPreset'), store, ui.lang === 'bn');
  $('#plAll').addEventListener('change', (e) => { allChecks().forEach((c) => { c.checked = !c.disabled && e.target.checked; }); refresh(); });
  collectionQuery('.pl-check').forEach((c) => c.addEventListener('change', refresh));
  collectionQuery('[data-plopen]').forEach((button) => button.addEventListener('click', () => fetchInfo(button.dataset.plopen)));
  $('#plGo').addEventListener('click', () => {
    const [kind, quality] = $('#plPreset').value.split(':');
    const label = quality === 'best' ? 'best' : (kind === 'video' ? `${quality}p` : quality.toUpperCase());
    const options = appliedProfileOptions($('#plPreset'), kind, state.settings.preferH264);
    const chosen = allChecks().filter((c) => c.checked && !c.disabled).map((c) => d.entries.find((entry) => entry.index === +c.dataset.idx)).filter(Boolean);
    if (!chosen.length) return;
    const requests = chosen.map((entry) => entry.url
      ? { url: entry.url, kind, quality, label, title: entry.title, thumbnail: entry.thumbnail, options: { ...options } }
      : { url: d.url, playlist_index: entry.index, kind, quality, label, title: entry.title, thumbnail: entry.thumbnail, options: { ...options } });
    const sourceIndexes = new Map(requests.map((body, index) => [body, chosen[index].index]));
    const skipped = d.entries.filter((entry) => entry.nested || entry.unavailable).length;
    reviewDownloadPlan({
      title: bnText('প্লেলিস্ট ডাউনলোড পরিকল্পনা', 'Playlist download plan'),
      requests,
      existing: existingPlanRequests(),
      unavailableSkipped: skipped,
      note: bnText('ফিল্টারে লুকানো নির্বাচিত আইটেমও অন্তর্ভুক্ত। উৎসের অবস্থা পরিবর্তিত হতে পারে; আকারের নির্ভরযোগ্য তথ্য নেই।', 'Selections hidden by search are included. Source availability may change; no reliable size metadata is available.'),
      token: state.fetchToken,
      onConfirm: (items) => {
        items.forEach((body) => { const sourceIndex = sourceIndexes.get(body); if (sourceIndex != null) state.plMap[sourceIndex] = enqueue(body); });
        toast(t('toast.addedMany', { n: fmtNum(items.length) }), 'ok', { action: t('toast.view'), onAction: () => openDrawer('queue') });
        updatePlaylistStates();
      },
    });
  });
  refresh();
  updatePlaylistStates();
}

function updatePlaylistStates() {
  if (!state.info || state.info.type !== 'playlist') return;
  const cells = new Map(collectionQuery('[data-plstate]').map((cell) => [Number(cell.dataset.plstate), cell]));
  for (const [idx, ref] of Object.entries(state.plMap)) {
    const el = cells.get(Number(idx));
    if (!el) continue;
    const realId = state.pendingMap[ref] || ref;
    const job = state.jobs.get(realId);
    const pend = state.pending.find((item) => item.cid === ref);
    el.classList.remove('hidden', 'ok', 'err');
    if (pend) el.textContent = t('stage.short.waiting');
    else if (!job) el.classList.add('hidden');
    else if (job.status === 'finished') { el.classList.add('ok'); el.textContent = '✓ ' + t('stage.short.finished'); }
    else if (job.status === 'error' || job.status === 'cancelled') { el.classList.add('err'); el.textContent = '✕ ' + t('stage.short.error'); }
    else el.textContent = job.status === 'downloading' && job.progress ? localDigits(`${Math.floor(job.progress)}%`) : t('stage.short.' + job.status);
  }
}

/* ------------------------------------------------------------------ job submission & client queue */
// One in-flight POST /api/download per distinct request body. Without this the row button, the keyboard
// shortcut, a double click and a playlist re-run can all queue the same download twice; the server would
// then happily start two jobs for one file.
const pendingSubmits = new Map(); // dedupe key -> Promise<Job>
const submitKey = (b) => JSON.stringify([canonicalLink(b.url), b.playlist_index ?? null, b.kind || '', b.quality || '', b.label || '', b.items || null, b.options || null]);
const planRequestKey = (b) => JSON.stringify([canonicalLink(b.url), b.playlist_index ?? null, b.kind || '', b.quality || '']);
const bnText = (bangla, english) => ui.lang === 'bn' ? bangla : english;

function existingPlanRequests() {
  const storedJobs = Object.entries(state.jobMeta)
    .filter(([id]) => { const job = state.jobs.get(id); return !job || ACTIVE.has(job.status) || job.status === 'paused'; })
    .map(([, meta]) => meta?.req).filter(Boolean);
  return [
    ...state.pending.map((item) => item.body),
    ...storedJobs,
    ...state.uncertain.map((item) => item.body),
  ];
}

function rememberUncertainSubmission(body, error) {
  const key = planRequestKey(body);
  const existing = state.uncertain.find((item) => planRequestKey(item.body) === key);
  if (existing) {
    existing.lastSeen = Date.now();
    existing.errorCode = error?.code || 'network';
  } else {
    state.uncertain.unshift({
      id: `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      body: JSON.parse(JSON.stringify(body)),
      title: truncate(body.title || body.url, 160),
      created: Date.now(),
      errorCode: error?.code || 'network',
      sourceReviewedAt: null,
    });
    state.uncertain = state.uncertain.slice(0, 20);
  }
  persistJobs();
  renderQueue();
}

function reviewDownloadPlan({ title, requests, existing = [], unavailableSkipped = 0, note = '', token = state.fetchToken, onConfirm = () => {} }) {
  const plan = downloadPlan(requests, existing, planRequestKey);
  const bn = ui.lang === 'bn';
  const unknown = bn ? 'অজানা' : 'Unknown';
  const estimate = plan.estimatedBytes == null ? unknown : fmtBytes(plan.estimatedBytes);
  const html = `
    <section class="download-plan">
      <p>${esc(bn ? 'পরিকল্পনা যাচাই করুন। নিশ্চিত না করা পর্যন্ত কোনো download request পাঠানো হবে না।' : 'Review this plan. No download request is sent until you confirm.')}</p>
      <dl class="download-plan-facts">
        <div><dt>${esc(bn ? 'নির্বাচিত অনুরোধ' : 'Selected requests')}</dt><dd>${localDigits(requests.length)}</dd></div>
        <div><dt>${esc(bn ? 'নতুন অনুরোধ' : 'New requests')}</dt><dd data-plan-new>${localDigits(plan.items.length)}</dd></div>
        <div><dt>${esc(bn ? 'ডুপ্লিকেট বাদ' : 'Duplicate requests skipped')}</dt><dd>${localDigits(plan.duplicates)}</dd></div>
        <div><dt>${esc(bn ? 'জানা unavailable/nested বাদ' : 'Known unavailable/nested skipped')}</dt><dd>${localDigits(unavailableSkipped)}</dd></div>
        <div><dt>${esc(bn ? 'সম্ভাব্য মোট আকার' : 'Estimated total size')}</dt><dd>${esc(estimate)}</dd></div>
      </dl>
      <p class="muted">${esc(note || (bn ? 'সোর্সে নির্ভরযোগ্য আকারের তথ্য নেই; তাই অজানা দেখানো হয়েছে।' : 'No reliable source size metadata is available, so the estimate is unknown.'))}</p>
      <div class="download-plan-actions"><button type="button" class="chip-btn" id="cancelDownloadPlan">${esc(bn ? 'ফিরে যান' : 'Back')}</button><button type="button" class="btn btn-primary" id="confirmDownloadPlan" ${plan.items.length ? '' : 'disabled'}>${esc(plan.items.length ? (bn ? `${localDigits(plan.items.length)} টি কিউতে যোগ করুন` : `Add ${plan.items.length} to queue`) : (bn ? 'নতুন অনুরোধ নেই' : 'No new requests'))}</button></div>
    </section>`;
  openModal(title, html, { wide: true });
  $('#cancelDownloadPlan').addEventListener('click', closeModal);
  $('#confirmDownloadPlan').addEventListener('click', () => {
    if (!plan.items.length) return;
    if (token !== state.fetchToken) { closeModal(); toast(bn ? 'সোর্স নির্বাচন বদলে গেছে; নতুন করে পরিকল্পনা করুন।' : 'The source changed. Review the plan again.', 'info'); return; }
    closeModal();
    onConfirm(plan.items);
  });
  return plan;
}

async function submitJob(body, { silent = false } = {}) {
  // Automation rules (Feature 5): a matched rule applies a saved profile and optionally routes the
  // source into a collection. This only shapes the request; the server still resolves real availability.
  let auto = null;
  if (state.rules.length) {
    auto = applyAutomation(state.rules, normalizeEntry(body, 'auto'));
    if (auto) body = applyAutomationToBody(body, auto);
  }
  if (recoveryPending) {
    await restoreJobs();
    if (recoveryPending) {
      const error = new Error(ui.lang === 'bn' ? 'আগের কিউ যাচাই করা যাচ্ছে না। সংযোগ ফিরলে আবার চেষ্টা করুন।' : 'Previous queue could not be verified. Reconnect before submitting again.');
      if (!silent) toast(error.message, 'err');
      throw error;
    }
  }
  const key = submitKey(body);
  const uncertain = state.uncertain.find((item) => planRequestKey(item.body) === planRequestKey(body));
  if (uncertain) {
    const error = new Error(ui.lang === 'bn' ? 'আগের submission-এর উত্তর অনিশ্চিত। নতুন করে পাঠানো হয়নি; Recovery Center থেকে সোর্স যাচাই করুন।' : 'A previous submission has an unknown outcome. No new request was sent; re-resolve the source in Recovery Center.');
    error.code = 'uncertain_submission';
    if (!silent) toast(error.message, 'err');
    throw error;
  }
  const existing = [...state.jobs.values()].find(j => ACTIVE.has(j.status) && state.jobMeta[j.id]?.req && submitKey(state.jobMeta[j.id].req) === key);
  if (existing) { if (!silent) toast(ui.lang === 'bn' ? 'এই লিংক ও ফরম্যাট ইতিমধ্যে কিউতে আছে।' : 'This link and format are already in the queue.', 'info'); return existing; }
  const running = pendingSubmits.get(key);
  if (running) {
    // Re-use the request already on the wire: no second job, no second toast.
    try { return await running; } catch (e) {
      if (!silent) toast(e.uncertainSubmission ? (ui.lang === 'bn' ? 'Submission-এর ফল জানা যায়নি; স্বয়ংক্রিয়ভাবে আবার পাঠানো হয়নি। Recovery Center খুলুন।' : 'Submission outcome is unknown; it was not retried. Open Recovery Center.') : e.message, 'err');
      throw e;
    }
  }
  const p = (async () => {
    try {
      const job = await api('/api/download', { method: 'POST', body });
      registerJob(job, body);
      if (auto && auto.collectionId) {
        if (tagCollection(state.collections, auto.collectionId, body.url)) saveCollections(store, state.collections);
      }
      return job;
    } catch (error) {
      if (isUncertainSubmissionError(error)) {
        error.uncertainSubmission = true;
        rememberUncertainSubmission(body, error);
      }
      throw error;
    }
  })();
  pendingSubmits.set(key, p);
  try {
    const job = await p;
    if (!silent) toast(t('toast.queued', { t: truncate(job.title || body.title || job.url, 42) }), 'ok', { action: t('toast.view'), onAction: () => openDrawer('queue') });
    return job;
  } catch (e) {
    if (!silent) toast(e.uncertainSubmission ? (ui.lang === 'bn' ? 'Submission-এর ফল জানা যায়নি; স্বয়ংক্রিয়ভাবে আবার পাঠানো হয়নি। Recovery Center খুলুন।' : 'Submission outcome is unknown; it was not retried. Open Recovery Center.') : e.message, 'err');
    throw e;
  } finally {
    pendingSubmits.delete(key);
  }
}

function registerJob(job, body) {
  liquidCompact = false;
  state.jobs.set(job.id, job);
  state.jobMeta[job.id] = { req: body, created: Date.now(), saved: false };
  persistJobs();
  renderQueue();
  updateBadge();
  pulseQueue();
  ensurePolling();
}

function persistJobs() {
  const keep = {};
  for (const [id, m] of Object.entries(state.jobMeta)) if (state.jobs.has(id) || Date.now() - m.created < 3600e3) keep[id] = m;
  state.jobMeta = keep;
  store.set('jobs', keep);
  store.set('pending', state.pending);
  store.set('queuePaused', state.queuePaused);
  store.set('uncertainSubmissions', state.uncertain);
}

let cidSeq = 0;
function enqueue(body) {
  const key = submitKey(body);
  const duplicate = state.pending.find(item => submitKey(item.body) === key);
  const active = [...state.jobs.values()].find(j => ACTIVE.has(j.status) && state.jobMeta[j.id]?.req && submitKey(state.jobMeta[j.id].req) === key);
  if (duplicate || active) { toast(ui.lang === 'bn' ? 'এই লিংক ও ফরম্যাট ইতিমধ্যে কিউতে আছে।' : 'This link and format are already in the queue.', 'info'); return duplicate?.cid || active.id; }
  const cid = `p${Date.now().toString(36)}${(cidSeq++).toString(36)}`;
  state.pending.push({ cid, body, title: body.title || body.url, thumbnail: body.thumbnail, added: Date.now() });
  renderQueue();
  updateBadge();
  persistJobs();
  pumpPending();
  return cid;
}

let pumping = false;
let pumpBlockedUntil = 0;
async function pumpPending() {
  if (pumping || state.queuePaused || recoveryPending || navigator.onLine === false || Date.now() < pumpBlockedUntil) return;
  pumping = true;
  try {
    while (state.pending.length && !state.queuePaused && navigator.onLine !== false) {
      const active = [...state.jobs.values()].filter((j) => ACTIVE.has(j.status)).length;
      const cap = concurrencyCap(state.scheduler, maxParallel());
      if (active >= cap) break;
      // Scheduler (Feature 2): when enabled and off-peak-only, hold submissions outside the quiet window.
      if (state.scheduler.enabled && state.scheduler.offPeakOnly && !inOffPeakWindow(state.scheduler, new Date().getHours())) {
        if (state.pending.length) toast(ui.lang === 'bn' ? 'অফ-পিক আপতনে স্থগিত; নির্ধারিত উইন্ডোতে আবার চেষ্টা করবে।' : 'Held for the off-peak window; will resume in the scheduled quiet hours.', 'info');
        break;
      }
      const item = state.pending.shift();
      try {
        const job = await submitJob(item.body, { silent: true });
        state.pendingMap[item.cid] = job.id;
        persistJobs();
      } catch (e) {
        if (e.status === 429) { state.pending.unshift(item); pumpBlockedUntil = Date.now() + Math.max(10000, e.retryAfter || 0); ensurePolling(); break; }
        if (e.uncertainSubmission) { /* captured in Recovery Center; never auto-retried */ }
        else {
          item.attempts = (item.attempts || 0) + 1;
          if (canRetry(state.scheduler, item.attempts)) { state.pending.unshift(item); break; }
          if (item.attempts > 1) toast(`${truncate(item.title, 40)}: ${ui.lang === 'bn' ? 'সর্বোচ্চ retry পৌঁছেছে; কিউ থেকে সরানো হয়েছে।' : 'max retries reached; removed from queue.'}`, 'err');
        }
        toast(e.uncertainSubmission
          ? `${truncate(item.title, 40)}: ${ui.lang === 'bn' ? 'উত্তর অনিশ্চিত; আবার পাঠানো হয়নি। Recovery Center থেকে সোর্স যাচাই করুন।' : 'submission outcome unknown; not retried. Re-resolve the source in Recovery Center.'}`
          : `${truncate(item.title, 40)}: ${e.message}`, 'err');
      }
      renderQueue();
      updatePlaylistStates();
      await sleep(250);
    }
  } finally {
    pumping = false;
    updateBadge();
  }
}

// Poll cadence adapts to what the queue is doing: fast while bytes are moving, slower while jobs sit in
// queued/preparing/processing (where progress genuinely does not update), and slower again on a hidden tab.
// This is the single biggest reduction in background work: no more 900 ms full-list fetch during a
// 40-second FFmpeg pass.
const POLL_FAST = 900, POLL_STEADY = 2000, POLL_HIDDEN = 4000;

function pollDelay() {
  if (document.hidden) return POLL_HIDDEN;
  const live = [...state.jobs.values()].filter((j) => ACTIVE.has(j.status));
  if (live.some((j) => j.status === 'downloading' && (j.progress || j.downloaded))) return POLL_FAST;
  return POLL_STEADY;
}

let pollRunning = false;
let pollFailures = 0;
function ensurePolling() { if (!state.pollTimer && !pollRunning) state.pollTimer = setTimeout(poll, 400); }

async function poll() {
  if (pollRunning) return;
  state.pollTimer = null;
  pollRunning = true;
  try {
  if (navigator.onLine === false) {
    if ([...state.jobs.values()].some(j => ACTIVE.has(j.status)) || state.pending.length) state.pollTimer = setTimeout(poll, 15000);
    return;
  }
  const ids = [...state.jobs.values()].filter((j) => ACTIVE.has(j.status)).map((j) => j.id);
  const beforePoll = new Map(state.jobs);
  let failed = false;
  if (ids.length) {
    try {
      const res = await readJobBatches(ids, api);
      res.jobs.forEach(j => { if (state.jobs.get(j.id) === beforePoll.get(j.id)) onJobUpdate(j); });
      res.missing.forEach((id) => { const j = state.jobs.get(id); if (j && j === beforePoll.get(id)) onJobUpdate({ ...j, status: 'error', stage: 'error', error: t('err.expired'), error_code: 'expired', retryable: true }); });
    } catch { failed = true; /* network hiccup: retry next tick */ }
  }
  if (failed) {
    if (++pollFailures === 3) toast('Download status connection interrupted. Retrying automatically.', 'err');
  } else { pollFailures = 0; }
  pumpPending();
  const still = [...state.jobs.values()].some((j) => ACTIVE.has(j.status)) || (!state.queuePaused && state.pending.length);
  // a failed tick backs off instead of hammering a struggling server
  const base = pollDelay();
  const delay = failed ? Math.min(base * 4, 15000) : base;
  if (still) state.pollTimer = setTimeout(poll, delay);
  } finally { pollRunning = false; }
}

// Progress ticks arrive per poll and must not each trigger their own layout pass: collect the jobs that
// changed and flush them once per animation frame. Status changes still re-render immediately.
const dirtyJobs = new Set();
let paintFrame = 0;
function flushQueuePaint() {
  paintFrame = 0;
  const ids = [...dirtyJobs];
  dirtyJobs.clear();
  for (const id of ids) {
    const j = state.jobs.get(id);
    if (j) renderQueueItem(j);
  }
  renderActiveJobCard();
  updateRowButtons();
  updatePlaylistStates();
  updateBadge();
}
function scheduleQueuePaint(id) {
  dirtyJobs.add(id);
  if (paintFrame) return;
  paintFrame = requestAnimationFrame(flushQueuePaint);
}

function onJobUpdate(j) {
  const prev = state.jobs.get(j.id);
  state.jobs.set(j.id, j);
  if (ACTIVE.has(j.status)) dismissedInlineIds.delete(j.id);
  const statusChanged = !prev || prev.status !== j.status;
  if (statusChanged && j.status === 'finished') onJobFinished(j);
  else if (statusChanged && j.status === 'error') toast(`${truncate(j.title || j.url, 36)} — ${j.error}`, 'err', { timeout: 6500 });
  if (statusChanged) {
    // a stage change can add/remove rows, so paint it right away instead of waiting for the frame
    renderQueueItem(j);
    renderActiveJobCard();
    updateRowButtons();
    updatePlaylistStates();
    updateBadge();
    return;
  }
  scheduleQueuePaint(j.id);
}

function onJobFinished(j) {
  const meta = state.jobMeta[j.id] || (state.jobMeta[j.id] = { created: Date.now() });
  addRecent(j);
  if (state.settings.autoSave && !meta.saved) saveFile(j, true);
  else toast(t('toast.ready', { t: truncate(j.title, 40) }), 'ok', { action: t('btn.saveFile'), onAction: () => saveFile(j) });
  if (state.settings.notify && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    try { new Notification(t('toast.readyTitle'), { body: j.title, icon: '/static/icons/icon-192.png' }); } catch { /* ignore */ }
  }
}

function saveFile(j, auto = false) {
  if (!j?.file_url) return;
  saveUrl(j.file_url, j.filename || '');
  const meta = state.jobMeta[j.id] || (state.jobMeta[j.id] = { created: Date.now() });
  meta.saved = true;
  persistJobs();
  toast(auto ? t('toast.autoSaved', { t: truncate(j.title, 40) }) : t('toast.saving'), 'ok');
}

const jobActionsInFlight = new Set();
const retryCooldown = new Map();
async function jobAction(id, action) {
  if (jobActionsInFlight.has(id)) return null;
  if (action === 'retry' && Date.now() < (retryCooldown.get(id) || 0)) { toast(ui.lang === 'bn' ? 'আবার চেষ্টা করার আগে অপেক্ষা করুন।' : 'Please wait before retrying again.', 'info'); return null; }
  jobActionsInFlight.add(id);
  if (action === 'retry') retryCooldown.set(id, Date.now() + 5000);
  try {
    const j = await api(`/api/jobs/${id}/${action}`, { method: 'POST' });
    onJobUpdate(j);
    if (action === 'pause') toast(t('toast.paused'), 'info', { timeout: 1800 });
    if (action === 'resume' || action === 'retry') ensurePolling();
    if (action === 'resume') toast(t('toast.resumed'), 'ok', { timeout: 1800 });
    // a pause request is acknowledged right away but takes effect within a second
    if (action === 'pause') setTimeout(async () => { try { onJobUpdate(await api(`/api/jobs/${id}`)); } catch { /* gone */ } }, 1200);
    return j;
  } catch (e) {
    if (e.status === 404 && action === 'retry') return resubmit(id);
    if (e.status === 429) retryCooldown.set(id, Date.now() + (e.retryAfter || 30000));
    if (action === 'retry' && isUncertainSubmissionError(e)) {
      recoveryPending = true;
      renderQueue(); updateBadge();
      toast(ui.lang === 'bn' ? 'Retry-এর উত্তর অনিশ্চিত; আরেকটি POST পাঠানো হয়নি। GET দিয়ে job যাচাই করছি।' : 'Retry response is uncertain; no second POST was sent. Checking the job with GET.', 'info');
      restoreJobs().then(() => pumpPending());
      return null;
    }
    toast(e.message, 'err');
    return null;
  } finally { jobActionsInFlight.delete(id); }
}
const cancelJob = (id) => jobAction(id, 'cancel');
const pauseJob = (id) => jobAction(id, 'pause');
const resumeJob = (id) => jobAction(id, 'resume');
const retryJob = (id) => jobAction(id, 'retry');

function resubmit(id) {
  const meta = state.jobMeta[id];
  const j = state.jobs.get(id);
  const body = meta?.req || (j && { url: j.url, kind: j.kind, quality: j.quality, label: j.label, title: j.title, thumbnail: j.thumbnail });
  if (!body) return null;
  return submitJob(body).then((nj) => {
    state.jobs.delete(id); delete state.jobMeta[id]; persistJobs();
    for (const [k, v] of Object.entries(state.rowJobs)) if (v === id) state.rowJobs[k] = nj.id;
    for (const [k, v] of Object.entries(state.plMap)) if (v === id || state.pendingMap[v] === id) state.plMap[k] = nj.id;
    updateRowButtons();
    updatePlaylistStates();
    renderQueue();
    return nj;
  }).catch(() => { renderQueue(); return null; });
}

async function removeJob(id) {
  try { await api(`/api/jobs/${id}`, { method: 'DELETE' }); }
  catch (e) { if (e.status !== 404) { toast(e.message, 'err'); return; } }
  state.jobs.delete(id);
  delete state.jobMeta[id];
  persistJobs();
  renderQueue();
  updateBadge();
}

function updateBadge() {
  const active = [...state.jobs.values()].filter((j) => ACTIVE.has(j.status)).length + state.pending.length;
  const ready = [...state.jobs.values()].filter((j) => j.status === 'finished' && !state.jobMeta[j.id]?.saved).length;
  const concerns = state.uncertain.length + (recoveryPending ? 1 : 0);
  const n = active || ready || concerns;
  const b = $('#queueBadge');
  b.textContent = localDigits(n > 99 ? '99+' : n);
  b.classList.toggle('show', n > 0);
  const queue = $('#queueBtn');
  queue.classList.toggle('pulse', active > 0);
  queue.dataset.state = active ? 'active' : ready ? 'ready' : concerns ? 'review' : 'idle';
  const description = ui.lang === 'bn' ? `ডাউনলোডগুলো · ${localDigits(active)}টি চলমান · ${localDigits(ready)}টি সেভের জন্য প্রস্তুত · ${localDigits(concerns)}টি যাচাই দরকার` : `Downloads · ${active} active · ${ready} ready to save · ${concerns} need review`;
  queue.setAttribute('aria-label', description); queue.title = description;
  const dq = $('#dqCount');
  dq.textContent = localDigits(state.jobs.size + state.pending.length + state.uncertain.length);
  dq.classList.toggle('hidden', state.jobs.size + state.pending.length + state.uncertain.length === 0);
}
function pulseQueue() {
  if (motionReduced()) return;
  $('#queueBtn').animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 450, easing: 'ease-out' });
}

/* ------------------------------------------------------------------ drawer: download manager */
function openDrawer(tab = 'queue') {
  switchDrawerTab(tab);
  $('#drawer').classList.add('open');
  $('#drawer').setAttribute('aria-hidden', 'false');
  $('#queueBtn')?.setAttribute('aria-expanded', 'true');
  $('#backdrop').classList.add('show');
}
function closeDrawer() {
  endThemePreview();
  $('#drawer').classList.remove('open');
  $('#drawer').setAttribute('aria-hidden', 'true');
  $('#queueBtn')?.setAttribute('aria-expanded', 'false');
  $('#backdrop').classList.remove('show');
}
const drawerOpen = () => $('#drawer').classList.contains('open');
function switchDrawerTab(tab) {
  $$('.drawer-tab').forEach((b) => b.classList.toggle('active', b.dataset.dtab === tab));
  $$('[data-dpanel]').forEach((p) => p.classList.toggle('hidden', p.dataset.dpanel !== tab));
  if (tab === 'settings') { renderSettings(); refreshHealth(); }
  if (tab === 'history') renderHistory();
  if (tab === 'collections') renderCollections();
}

function stageText(j) {
  if (j.status === 'queued') return j.queue_position ? t('q.position', { n: localDigits(j.queue_position) }) : t('stage.queued');
  if (j.status === 'finished') return `${t('stage.finished')} · ${fmtBytes(j.filesize)}`;
  if (j.status === 'error') return t('stage.error');
  if (j.status === 'paused') return t('stage.paused');
  return t('stage.' + (j.stage || j.status));
}

function mediaChips(j) {
  const m = j.media || {};
  const chips = [];
  if (j.kind === 'gallery') {
    if (m.items > 1) chips.push(`<span class="hi">${esc(t('q.files', { n: localDigits(m.items) }))}</span>`);
    if (m.width) chips.push(`<span class="hi">${esc(localDigits(`${m.width}×${m.height}`))}</span>`, `<span>${esc(m.format || '')}</span>`);
  } else if (m.width) {
    chips.push(`<span class="hi">${esc(localDigits(`${m.res}p`))}</span>`, `<span>${esc(localDigits(`${m.width}×${m.height}`))}</span>`);
    if (m.vcodec) chips.push(`<span>${esc(m.vcodec)}</span>`);
    if (m.fps) chips.push(`<span>${esc(localDigits(Math.round(m.fps)))}fps</span>`);
    if (m.hdr) chips.push('<span>HDR</span>');
  }
  if (m.acodec && j.kind !== 'gallery') chips.push(`<span>${esc(m.acodec)}${m.audio_bitrate ? ' ' + localDigits(Math.round(m.audio_bitrate / 1000)) + 'k' : ''}</span>`);
  if (m.container && j.kind !== 'gallery') chips.push(`<span>${esc(m.container.toUpperCase().replace('MOV', 'MP4'))}</span>`);
  return chips.length ? `<div class="q-media" title="${esc(t('q.output'))}">${chips.join('')}</div>` : '';
}

// Which children of .q-body exist for a given status. The set is fixed per status, so a status change
// rebuilds the body once; every progress tick after that only touches the nodes that actually changed.
function bodySlots(j) {
  const slots = ['title', 'meta'];
  if (j.status === 'error') slots.push('err');
  else if (j.status !== 'cancelled') slots.push('bar');
  if (j.status !== 'cancelled' && j.status !== 'error') slots.push('sub');
  if (j.status === 'paused') slots.push('pausedNote');
  if (j.status === 'finished') slots.push('chips');
  if (j.warning) slots.push('warn');
  if (j.status === 'finished' && j.expires) slots.push('file');
  slots.push('actions');
  return slots;
}

function queueItemHtml(j) {
  const kindIcon = j.kind === 'audio' ? 'music' : j.kind === 'gallery' ? 'images' : 'film';
  const c = itemContent(j);
  return `
    <div class="q-thumb">${j.thumbnail ? `<img src="${esc(safeMediaUrl(j.thumbnail))}" alt="" loading="lazy" data-fallback>` : icon(kindIcon)}<span class="qk pf-${esc(j.platform)}">${brandIcon(j.platform)}</span></div>
    <div class="q-body">
      <div class="q-title" data-slot="title" title="${esc(j.title || j.url)}">${esc(j.title || j.url)}</div>
      <div class="q-meta" data-slot="meta">${c.meta}</div>
      ${j.status === 'error' ? `<div class="q-err" data-slot="err">${esc(j.error)} <small>${esc(recoveryHint(j.error_code || j.error, ui.lang === 'bn'))}</small></div>`
        : j.status === 'cancelled' ? ''
        : `<div class="progress liquid ${c.indet ? 'indeterminate' : ''} ${j.status === 'finished' ? 'done' : ''}" data-slot="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" ${c.indet ? '' : `aria-valuenow="${Math.round(c.pct)}"`}><div class="bar" style="--p:${c.pct};width:${c.pct}%"><span class="bar-meniscus"></span></div></div>`}
      ${j.status === 'cancelled' || j.status === 'error' ? '' : `<div class="q-sub" data-slot="sub"><span>${esc(c.left)}</span><span>${esc(c.right)}</span></div>`}
      ${j.status === 'paused' ? `<div class="q-sub" data-slot="pausedNote"><span>${esc(t('q.pausedNote'))}</span></div>` : ''}
      ${j.status === 'finished' ? `<div class="q-media-wrap" data-slot="chips">${mediaChips(j)}</div>` : ''}
      ${j.warning ? `<div class="q-warn" data-slot="warn">${icon('alert')} ${esc(j.warning)}</div>` : ''}
      ${j.status === 'finished' && j.expires ? `<div class="q-sub" data-slot="file"><span>${esc(j.filename)}</span><span>${esc(fileExpiry(j))}</span></div>` : ''}
      <div class="q-actions" data-slot="actions">${c.actions}</div>
    </div>`;
}

/** The pieces of a queue card that change while it is alive. Pure: same job in -> same strings out. */
function itemContent(j) {
  const running = j.status === 'downloading' || j.status === 'preparing' || j.status === 'processing';
  const reported = Number(j.progress ?? j.pct) || 0;
  const bytesPct = j.total > 0 && j.downloaded > 0 ? 100 * j.downloaded / j.total : 0;
  const pct = j.status === 'finished' ? 100 : Math.max(0, Math.min(99, reported || bytesPct));
  const indet = j.status !== 'finished' && pct === 0 && ACTIVE.has(j.status);
  const ro = progressReadout({ ...j, pct, progress: pct }, fmtBytes, fmtDur);
  const left = (j.status === 'downloading' || j.status === 'paused') && (j.downloaded || pct)
    ? `${localDigits(ro.shown)}%${ro.left ? ' · ' + ro.left : ''}` : '';
  const right = j.status === 'downloading'
    ? [fmtSpeed(ro.speed), ro.eta != null ? t('q.eta', { t: fmtDur(ro.eta) }) : ''].filter(Boolean).join(' · ') : '';
  let actions = '';
  if (j.pausable && (running || j.status === 'queued')) actions += `<button class="chip-btn" data-qa="pause">${icon('pause')}${esc(t('q.pause'))}</button>`;
  if (j.status === 'paused') actions += `<button class="chip-btn primary" data-qa="resume">${icon('play')}${esc(t('q.resume'))}</button>`;
  if (ACTIVE.has(j.status) || j.status === 'paused') actions += `<button class="chip-btn danger" data-qa="cancel">${icon('x')}${esc(t('q.cancel'))}</button>`;
  else if (j.status === 'finished') actions += `<button class="chip-btn primary" data-qa="save">${icon('save')}${esc(t('btn.saveFile'))}</button>${j.kind !== 'gallery' ? `<button class="chip-btn" data-qa="preview">${icon('play')}${esc(t('q.preview'))}</button>` : ''}<button class="chip-btn danger" data-qa="remove" aria-label="Remove">${icon('trash')}</button>`;
  else actions += `<button class="chip-btn" data-qa="retry">${icon('refresh')}${esc(t('btn.retry'))}</button><button class="chip-btn danger" data-qa="remove" aria-label="Remove">${icon('trash')}</button>`;
  if (ACTIVE.has(j.status) || j.status === 'paused') actions += `<button class="chip-btn danger" data-qa="remove">${icon('trash')}Remove</button>`;
  return {
    indet, pct, left, right, actions,
    meta: `<span class="q-tag">${esc(j.kind === 'audio' ? (ui.lang === 'bn' ? 'শুধু অডিও · রূপান্তর হতে পারে' : 'Audio only · may be converted') : (ui.lang === 'bn' ? 'সোর্স অনুযায়ী কোয়ালিটি' : 'Source-dependent quality'))}</span><span class="q-tag">${esc(j.label || j.quality)}</span><span class="q-stage ${j.status === 'finished' ? 'ok' : j.status === 'error' ? 'err' : ''}"><span class="st-dot"></span>${esc(stageText(j))}</span>`,
  };
}

function fileExpiry(j) {
  const expires = j.expires ? Math.max(0, Math.round((j.expires * 1000 - Date.now()) / 60000)) : null;
  return expires == null ? '' : t('q.expires', { m: localDigits(expires) });
}

/**
 * Patch one queue card in place. The card is rebuilt only when the *shape* changes (a different status
 * needs a different set of rows); otherwise this writes just the text/width that differ, which keeps the
 * CSS width transition alive and stops tearing down the thumbnail image on every poll tick.
 */
const renderedIds = new Set();  // only newly added items animate in (no flicker on re-render)

/**
 * Full list render, used when the set of jobs changes (add/remove/clear). Individual progress/status
 * updates go through renderQueueItem() instead, so this is not on the polling hot path.
 */
// Inline Live Download Progress Card right below the search box (real jobs only, never fake progress).
const dismissedInlineIds = new Set();
let liquidCompact = false;
let liquidOffset = {x:0,y:0};
function pickFeaturedJob() {
  const jobs = [...state.jobs.values()].filter((j) => !dismissedInlineIds.has(j.id)).sort((a, b) => (b.created || 0) - (a.created || 0));
  return jobs.find((j) => ACTIVE.has(j.status)) || jobs.find((j) => j.status === 'paused') || jobs[0] || null;
}

function renderActiveJobCard() {
  const slot = $('#activeJobSlot');
  if (!slot) return;
  const j = pickFeaturedJob();
  if (!j) { slot.classList.add('hidden'); slot.innerHTML = ''; return; }
  slot.classList.remove('hidden');
  slot.classList.add('liquidflow');
  slot.classList.toggle('lf-compact', liquidCompact);
  slot.style.setProperty('--lf-x', liquidOffset.x+'px');
  slot.style.setProperty('--lf-y', liquidOffset.y+'px');
  const count = [...state.jobs.values()].filter(x=>ACTIVE.has(x.status)||x.status==='paused').length;
  const c = itemContent(j);
  const ro = progressReadout({ ...j, pct: c.pct, progress: c.pct }, fmtBytes, fmtDur);
  const featuredProgress = downloadProgress(j);
  c.indet = !featuredProgress.determinate; c.pct = featuredProgress.percent;
  const pctLabel = c.indet ? '…' : `${localDigits(featuredProgress.percent)}%`;
  const kindIcon = j.kind === 'audio' ? 'music' : j.kind === 'gallery' ? 'images' : 'film';
  const subParts = [
    j.status !== 'finished' ? ro.left || null : null,
    j.status === 'downloading' && ro.speed ? fmtSpeed(ro.speed) : null,
    j.status === 'downloading' && ro.eta != null ? t('q.eta', { t: fmtDur(ro.eta) }) : null,
    j.status === 'finished' && j.filesize ? fmtBytes(j.filesize) : null,
    j.status === 'error' && j.error ? j.error : null,
  ].filter(Boolean);

  const existing = slot.querySelector(`[data-inline-jid="${j.id}"]`);
  if (existing && existing.dataset.status === j.status) {
    const bar = existing.querySelector('.progress');
    const fill = existing.querySelector('.progress .bar');
    const pctEl = existing.querySelector('.aj-pct');
    const subEl = existing.querySelector('.aj-sub');
    const stEl = existing.querySelector('.q-stage');
    if (bar) {
      bar.classList.toggle('indeterminate', c.indet);
      bar.classList.toggle('done', j.status === 'finished');
      bar.setAttribute('aria-valuenow', String(Math.round(c.pct)));
      if (c.indet) resetSpring(bar, 0);
      else springTo(bar, c.pct, { bar: fill });
    }
    const countEl = existing.querySelector('.lf-count');
    if(countEl) countEl.textContent = String(count);
    if(bar && c.indet) bar.removeAttribute('aria-valuenow');
    if (pctEl && pctEl.textContent !== pctLabel) pctEl.textContent = pctLabel;
    if (subEl) subEl.textContent = subParts.join(' · ') || stageText(j);
    if (stEl) stEl.innerHTML = `<span class="st-dot"></span>${esc(stageText(j))}`;
    return;
  }

  slot.innerHTML = `
    <div class="active-job-card st-${esc(j.status)}" data-inline-jid="${esc(j.id)}" data-status="${esc(j.status)}">
      <div class="lf-header"><span class="lf-grip" aria-hidden="true">⠿</span><span>LiquidFlow X</span><button type="button" class="chip-btn" data-aj="queue" aria-label="Download queue"><span class="lf-count">${count}</span> · Queue</button><button type="button" class="chip-btn" data-aj="compact" aria-label="Toggle compact download panel">− / +</button><button type="button" class="icon-btn" data-aj="hide" aria-label="Hide download panel">×</button></div>
      <div class="aj-thumb">
        ${j.thumbnail ? `<img src="${esc(safeMediaUrl(j.thumbnail))}" alt="" data-fallback>` : icon(kindIcon)}
        <span class="qk pf-${esc(j.platform)}">${brandIcon(j.platform)}</span>
      </div>
      <div class="aj-body">
        <div class="aj-top">
          <div class="aj-title-wrap">
            <span class="q-tag">${esc(j.label || j.quality)}</span>
            <b class="aj-title" title="${esc(j.title || j.url)}">${esc(j.title || j.url)}</b>
          </div>
          <span class="q-stage ${j.status === 'finished' ? 'ok' : j.status === 'error' ? 'err' : ''}"><span class="st-dot"></span>${esc(stageText(j))}</span>
        </div>
        <div class="aj-bar-row">
          <div class="progress liquid ${c.indet ? 'indeterminate' : ''} ${j.status === 'finished' ? 'done' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" ${c.indet ? '' : `aria-valuenow="${Math.round(c.pct)}"`} aria-label="${esc(stageText(j))}">
            <div class="bar" style="--p:${c.pct};width:${c.pct}%"><span class="bar-meniscus"></span></div>
          </div>
          <strong class="aj-pct">${esc(pctLabel)}</strong>
        </div>
        <div class="aj-foot">
          <span class="aj-sub">${esc(subParts.join(' · ') || stageText(j))}</span>
          <div class="aj-actions">
            ${c.actions}
            <button class="chip-btn" type="button" data-aj="queue">${icon('list')}<span>${esc(t('dl.openQueue'))}</span></button>
            ${!ACTIVE.has(j.status) ? `<button class="icon-btn aj-dismiss" type="button" data-aj="dismiss" aria-label="Dismiss">${icon('x')}</button>` : ''}
          </div>
        </div>
      </div>
    </div>`;
  const bar = slot.querySelector('.progress');
  const fill = slot.querySelector('.progress .bar');
  if (bar && fill && !c.indet) springTo(bar, c.pct, { bar: fill });
}

function recoveryRecords() {
  const records = [];
  for (const [id, meta] of Object.entries(state.jobMeta)) {
    const job = state.jobs.get(id);
    let status = 'verifying';
    if (job?.error_code === 'expired') status = 'expired';
    else if (job && (job.status === 'error' || job.status === 'cancelled')) status = 'failed';
    else if (job?.status === 'finished') status = 'finished';
    else if (job?.status === 'paused') status = 'paused';
    else if (job && ACTIVE.has(job.status)) status = 'running';
    else if (job) status = 'unknown';
    records.push({ kind: 'job', id, req: meta?.req || job, job, status, title: job?.title || meta?.req?.title || meta?.req?.url || 'Download', created: meta?.created || 0 });
  }
  for (const item of state.uncertain) records.push({ kind: 'uncertain', id: item.id, req: item.body, item, status: 'uncertain', title: item.title || item.body?.title || item.body?.url || 'Submission', created: item.created || 0 });
  for (const item of state.pending) records.push({ kind: 'pending', id: item.cid, req: item.body, item, status: 'pending', title: item.title || item.body?.url || 'Pending request', created: item.added || 0 });
  return records.sort((a, b) => b.created - a.created);
}

function recoveryStatusText(status, bn) {
  const words = {
    verifying: ['যাচাই বাকি', 'Not verified yet'], running: ['সার্ভারে চলছে', 'Running on server'], paused: ['সার্ভারে থামানো', 'Paused on server'],
    expired: ['মেয়াদ শেষ / job নেই', 'Expired / job not found'], failed: ['ব্যর্থ বা বাতিল', 'Failed or cancelled'], finished: ['সম্পন্ন', 'Finished'],
    uncertain: ['POST-এর উত্তর অনিশ্চিত', 'POST response uncertain'], pending: ['লোকাল pending queue', 'Local pending queue'], unknown: ['অজানা অবস্থা', 'Unknown status'],
  };
  const pair = words[status] || words.unknown;
  return bn ? pair[0] : pair[1];
}

function drawRecoveryCenter() {
  const host = $('#recoveryCenterBody');
  if (!host) return;
  const bn = ui.lang === 'bn';
  const records = recoveryRecords();
  const count = (status) => records.filter((record) => record.status === status).length;
  host.innerHTML = `
    <div class="recovery-center-tools">
      <p>${esc(bn ? 'সার্ভার অবস্থা শুধু bounded GET দিয়ে যাচাই হয়। অনিশ্চিত download POST কখনও স্বয়ংক্রিয়ভাবে পুনরায় পাঠানো হয় না।' : 'Server state is checked with bounded GET requests. An uncertain download POST is never replayed automatically.')}</p>
      ${recoveryPending ? `<p class="notice warn" role="status">${esc(bn ? (navigator.onLine === false ? 'অফলাইন: আগের job যাচাই করা যায়নি। সংযোগ ফিরলে status check করুন।' : 'আগের job যাচাই চলছে বা ব্যর্থ হয়েছে; এখনো submission বন্ধ।') : (navigator.onLine === false ? 'Offline: prior jobs could not be verified. Check status after reconnecting.' : 'Prior jobs are still being checked; submissions remain gated until verified.'))}</p>` : ''}
      <div class="recovery-center-actions"><button type="button" class="chip-btn" id="checkRecoveryStatus">${esc(bn ? 'সার্ভার স্ট্যাটাস যাচাই (GET)' : 'Check server status (GET)')}</button><button type="button" class="chip-btn" id="recoveryRetrySelected" disabled>${esc(bn ? `নির্বাচিত retry (${localDigits(count('expired') + count('failed'))} সম্ভাব্য)` : `Retry selected (${count('expired') + count('failed')} available)`)}</button></div>
      <p class="muted">${esc(bn ? `চলমান ${localDigits(count('running') + count('paused'))} · মেয়াদ শেষ ${localDigits(count('expired'))} · ব্যর্থ ${localDigits(count('failed'))} · অনিশ্চিত ${localDigits(count('uncertain'))} · pending ${localDigits(count('pending'))}` : `Running ${count('running') + count('paused')} · expired ${count('expired')} · failed ${count('failed')} · uncertain ${count('uncertain')} · pending ${count('pending')}`)}</p>
    </div>
    <div class="recovery-list">${records.length ? records.map((record) => {
      const canRetry = record.kind === 'job' && (record.status === 'expired' || record.status === 'failed');
      const hasSource = typeof record.req?.url === 'string' && !!record.req.url;
      const detail = record.status === 'uncertain'
        ? (record.item?.sourceReviewedAt ? (bn ? 'সোর্স পুনরায় খোলা হয়েছে, কিন্তু এতে আগের POST গৃহীত হয়েছিল কি না বোঝা যায় না।' : 'The source was re-opened, but that cannot confirm whether the earlier POST was accepted.') : (bn ? 'উত্তর হারিয়েছে বা নেটওয়ার্ক ত্রুটি হয়েছে। অটোমেটিক retry হয়নি; সোর্স খুলে নিজে যাচাই করুন।' : 'The response was lost or the network failed. No automatic retry was made; re-open the source and review it first.'))
        : record.status === 'expired'
          ? (bn ? 'সার্ভার এই job ID খুঁজে পায়নি। Retry নির্বাচন করলে নতুন submission হতে পারে।' : 'The server no longer has this job ID. A selected retry may create a new submission.')
          : record.status === 'failed'
            ? (bn ? 'সার্ভার job-কে ব্যর্থ/বাতিল বলেছে। Retry কেবল স্পষ্টভাবে নির্বাচন করলে হবে।' : 'The server reports failure/cancellation. Retry runs only after explicit selection.')
            : record.status === 'verifying'
              ? (bn ? 'আগের local record আছে; সার্ভার status এখনো নিশ্চিত নয়।' : 'A local record exists, but its server status is not verified yet.')
              : record.status === 'pending'
                ? (bn ? 'এটি এই ব্রাউজারের pending queue-তে; এখনও POST পাঠানো হয়নি।' : 'This request is in this browser’s pending queue; no POST has been sent yet.')
                : record.status === 'finished'
                  ? (bn ? 'সার্ভার job সম্পন্ন বলেছে; ডাউনলোড ফাইলের মেয়াদ শেষ হতে পারে।' : 'The server reports completion; the download file may expire.')
                  : record.status === 'paused'
                    ? (bn ? 'সার্ভার job থামানো আছে; কিউ থেকে resume করা যাবে।' : 'The server job is paused; resume it from Downloads.')
                    : record.status === 'running'
                      ? (pollFailures ? (bn ? 'এটি শেষ যাচাইকৃত চলমান অবস্থা; সাম্প্রতিক status poll ব্যর্থ হয়েছে।' : 'This is the last verified running state; a recent status poll failed.') : (bn ? 'সার্ভারের সাম্প্রতিক GET-এ job চলমান দেখা গেছে।' : 'A recent server GET reported this job as active.'))
                      : (bn ? 'এই record-এর বর্তমান সার্ভার অবস্থা নির্ধারণ করা যায়নি।' : 'The current server state for this record is unknown.');
      return `<article class="recovery-row" data-recovery-row>
        <div class="recovery-row-head"><b>${esc(truncate(record.title, 100))}</b><span class="recovery-state ${record.status}">${esc(recoveryStatusText(record.status, bn))}</span></div>
        <p>${esc(detail)}</p>
        <div class="recovery-row-actions">
          ${canRetry ? `<label class="recovery-select"><input type="checkbox" data-recovery-select="${esc(record.id)}">${esc(bn ? 'Retry-তে নির্বাচন' : 'Select for retry')}</label>` : ''}
          ${hasSource ? `<button type="button" class="chip-btn" data-recovery-resolve="${esc(record.id)}" data-recovery-kind="${record.kind}">${esc(bn ? 'মূল সোর্স আবার খুলুন' : 'Re-resolve original source')}</button>` : ''}
          ${record.kind === 'uncertain' ? `<button type="button" class="chip-btn danger" data-recovery-dismiss="${esc(record.id)}">${esc(bn ? 'সতর্কতা মুছুন…' : 'Dismiss warning…')}</button>` : ''}
        </div>
      </article>`;
    }).join('') : `<div class="drawer-empty"><b>${esc(bn ? 'পুনরুদ্ধারের কিছু নেই' : 'Nothing to recover')}</b><p>${esc(bn ? 'এখানে job ও অনিশ্চিত submission-এর অবস্থা দেখা যায়।' : 'Job and uncertain-submission states will appear here.')}</p></div>`}</div>`;

  $('#checkRecoveryStatus').onclick = async () => {
    if (navigator.onLine === false) { toast(bn ? 'অফলাইন; status যাচাই সম্ভব নয়।' : 'Offline; server status cannot be checked.', 'info'); return; }
    if (!Object.keys(state.jobMeta).length) { drawRecoveryCenter(); return; }
    recoveryPending = true;
    drawRecoveryCenter();
    await restoreJobs();
    drawRecoveryCenter();
  };
  const retrySelected = $('#recoveryRetrySelected');
  const retryChecks = [...host.querySelectorAll('[data-recovery-select]')];
  const refreshRetryButton = () => { retrySelected.disabled = !retryChecks.some((checkbox) => checkbox.checked); };
  retryChecks.forEach((checkbox) => checkbox.addEventListener('change', refreshRetryButton));
  retrySelected.onclick = async () => {
    const ids = retryChecks.filter((checkbox) => checkbox.checked).map((checkbox) => checkbox.dataset.recoverySelect);
    for (const id of ids) await retryJob(id);
    drawRecoveryCenter();
  };
  host.querySelectorAll('[data-recovery-resolve]').forEach((button) => button.addEventListener('click', async () => {
    const record = recoveryRecords().find((item) => item.id === button.dataset.recoveryResolve && item.kind === button.dataset.recoveryKind);
    if (!record?.req?.url) return;
    closeModal();
    const resolved = await fetchInfo(record.req.url, { playlist: record.req.playlist_index != null || !!linkHint(record.req.url)?.playlist, force: true });
    if (record.kind === 'uncertain' && resolved) {
      const item = state.uncertain.find((candidate) => candidate.id === record.id);
      if (item) { item.sourceReviewedAt = Date.now(); persistJobs(); }
      toast(bn ? 'সোর্স খোলা হয়েছে; আগের job গৃহীত হয়েছিল কি না এটি যাচাই করে না। POST আবার পাঠানো হয়নি।' : 'Source re-opened; this does not verify whether a job was accepted. No POST was resent.', 'info');
    }
  }));
  host.querySelectorAll('[data-recovery-dismiss]').forEach((button) => button.addEventListener('click', () => {
    const item = state.uncertain.find((candidate) => candidate.id === button.dataset.recoveryDismiss);
    if (!item) return;
    const warning = bn
      ? 'সার্ভারে আগের ডাউনলোড তৈরি হয়ে থাকতে পারে। সতর্কতা মুছলে একই লিংক আবার পাঠালে duplicate হতে পারে। তবুও মুছবেন?'
      : 'The earlier download may exist on the server. Dismissing this warning can allow a duplicate if you submit the same link again. Dismiss anyway?';
    if (!window.confirm(warning)) return;
    state.uncertain = state.uncertain.filter((candidate) => candidate.id !== item.id);
    persistJobs();
    drawRecoveryCenter();
    renderQueue();
  }));
}

function openRecoveryCenter() {
  const bn = ui.lang === 'bn';
  openModal(bn ? 'কিউ পুনরুদ্ধার কেন্দ্র' : 'Queue Recovery Center', '<section id="recoveryCenterBody"></section>', { wide: true });
  drawRecoveryCenter();
}

function openBatchComposer() {
  const bn = ui.lang === 'bn';
  openModal(bn ? 'Batch Composer' : 'Batch Composer', `<p class="muted">${bn ? 'একাধিক URL paste করুন। জমা দেওয়ার আগে duplicate ও invalid লিংক দেখুন।' : 'Paste multiple URLs. Review duplicate and invalid links before adding anything to the pending queue.'}</p><textarea id="batchLinks" class="input" rows="7" maxlength="100000" placeholder="https://…"></textarea><div id="batchPreview" class="notice" role="status">${bn ? 'প্রিভিউ তৈরি করতে লিংক paste করুন।' : 'Paste links to preview.'}</div><div class="download-plan-actions"><button type="button" class="chip-btn" id="batchCancel">${bn ? 'বাতিল' : 'Cancel'}</button><button type="button" class="btn btn-primary" id="batchAdd" disabled>${bn ? 'বৈধ লিংক কিউতে যোগ করুন' : 'Add valid links to queue'}</button></div>`, { wide: true });
  const textarea = $('#batchLinks'), preview = $('#batchPreview'), add = $('#batchAdd');
  let parsed = { valid: [], invalid: [], duplicates: [] };
  textarea.addEventListener('input', () => {
    parsed = splitPastedLinks(textarea.value, 500);
    const summary = bn ? `বৈধ ${localDigits(parsed.valid.length)} · duplicate ${localDigits(parsed.duplicates.length)} · invalid ${localDigits(parsed.invalid.length)}${parsed.truncated ? ' · সীমা ৫০০' : ''}` : `Valid ${parsed.valid.length} · duplicates ${parsed.duplicates.length} · invalid ${parsed.invalid.length}${parsed.truncated ? ' · capped at 500' : ''}`;
    preview.textContent = summary;
    add.disabled = parsed.valid.length === 0;
  });
  $('#batchCancel').onclick = closeModal;
  add.onclick = () => {
    const unique = new Set(state.pending.map((p) => p.body?.url));
    const fresh = parsed.valid.filter((url) => !unique.has(url));
    fresh.forEach((url) => enqueue({ url, kind: 'video', title: url }));
    toast(bn ? `${localDigits(fresh.length)} টি লিংক কিউতে যোগ হয়েছে` : `Added ${fresh.length} links to pending queue`, 'ok');
    closeModal();
  };
}

function renderQueue() {
  const panel = $('#queuePanel');
  const jobs = [...state.jobs.values()].sort((a, b) => b.created - a.created);
  renderActiveJobCard();
  const hasRecovery = state.uncertain.length > 0 || Object.keys(state.jobMeta).length > 0 || recoveryPending;
  if (!jobs.length && !state.pending.length && !hasRecovery) {
    panel.innerHTML = `<div class="drawer-empty"><div class="de-icon">${icon('download')}</div><b>${esc(t('q.emptyTitle'))}</b><p>${esc(t('q.empty'))}</p><div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center"><button class="chip-btn" type="button" id="openBatchComposer">${esc(ui.lang === 'bn' ? 'Batch Composer' : 'Batch Composer')}</button><button class="chip-btn" type="button" id="openRecoveryCenter">${esc(ui.lang === 'bn' ? 'পুনরুদ্ধার কেন্দ্র' : 'Recovery center')}</button></div></div>`;
    $('#openRecoveryCenter').onclick = openRecoveryCenter;
    $('#openBatchComposer').onclick = openBatchComposer;
    return;
  }
  const finished = jobs.filter((j) => j.status === 'finished');
  const unsaved = finished.filter((j) => !state.jobMeta[j.id]?.saved);
  const pausable = jobs.filter((j) => j.pausable && j.status !== 'queued');
  const paused = jobs.filter((j) => j.status === 'paused');
  const failed = jobs.filter((j) => j.status === 'error' || j.status === 'cancelled');
  const needsReview = state.uncertain.length + (recoveryPending ? 1 : 0) + failed.length;
  panel.innerHTML = `
    <div class="drawer-tools">
      <span>${esc(t('q.summary', { a: localDigits(jobs.filter((j) => ACTIVE.has(j.status)).length + state.pending.length), d: localDigits(finished.length) }))}</span>
      <span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
        <button class="chip-btn" type="button" id="openBatchComposer">${esc(ui.lang === 'bn' ? 'Batch Composer' : 'Batch Composer')}</button>
        <button class="chip-btn" type="button" id="togglePendingQueue" aria-pressed="${state.queuePaused}">${esc(ui.lang === 'bn' ? (state.queuePaused ? 'পেন্ডিং কিউ চালু' : 'পেন্ডিং কিউ থামান') : (state.queuePaused ? 'Resume pending queue' : 'Pause pending queue'))}</button>
        ${pausable.length > 1 ? `<button class="chip-btn" id="pauseAll">${icon('pause')}${esc(t('q.ctrlAll'))}</button>` : ''}
        ${paused.length > 1 ? `<button class="chip-btn" id="resumeAll">${icon('play')}${esc(t('q.resumeAll'))}</button>` : ''}
        ${failed.length > 1 ? `<button class="chip-btn" id="retryAll">${icon('refresh')}${esc(t('q.retryAll'))}</button>` : ''}
        ${unsaved.length > 1 ? `<button class="chip-btn" id="saveAll">${icon('save')}${esc(t('q.saveAll'))}</button>` : ''}
        <button class="chip-btn" type="button" id="openRecoveryCenter" aria-label="${esc(ui.lang === 'bn' ? `পুনরুদ্ধার কেন্দ্র, ${localDigits(needsReview)}টি পর্যালোচনা` : `Recovery center, ${needsReview} to review`)}">${esc(ui.lang === 'bn' ? 'পুনরুদ্ধার কেন্দ্র' : 'Recovery center')}${needsReview ? ` · ${localDigits(needsReview)}` : ''}</button>
        <button class="chip-btn" id="clearDone">${icon('trash')}${esc(t('q.clear'))}</button>
      </span>
    </div>
    ${state.uncertain.length ? `<p class="notice warn" role="status">${esc(ui.lang === 'bn' ? 'কমপক্ষে একটি submission-এর উত্তর অনিশ্চিত। এটি আবার পাঠানো হয়নি; পুনরুদ্ধার কেন্দ্রে সোর্স যাচাই করুন।' : 'At least one submission outcome is uncertain. It was not retried; re-resolve its source in Recovery Center.')}</p>` : recoveryPending ? `<p class="notice warn" role="status">${esc(ui.lang === 'bn' ? 'আগের কিউ সার্ভারের সঙ্গে যাচাই না হওয়া পর্যন্ত নতুন submission বন্ধ।' : 'New submissions stay gated until the previous queue is verified with the server.')}</p>` : ''}
    <p class="muted">${esc(ui.lang === 'bn' ? 'পেন্ডিং কিউ থামালে নতুন submission বন্ধ থাকে; চলমান server job বা ইতিমধ্যে পাঠানো request থামে না।' : 'Pending pause stops new submissions, not running server jobs or requests already sent.')}</p>
    <p class="muted" style="font-size:.76rem;margin:0 2px 10px">${esc(t('q.parallelInfo', { n: localDigits(maxParallel()) }))}</p>
    <div class="q-list">
      ${state.pending.map((p, index) => `<div class="q-item st-queued" data-pid="${p.cid}">
        <div class="q-thumb">${p.thumbnail ? `<img src="${esc(safeMediaUrl(p.thumbnail))}" alt="" data-fallback>` : icon('clock')}</div>
        <div class="q-body"><div class="q-title">${esc(p.title)}</div>
          <div class="q-meta"><span class="q-tag">${esc(p.body.label || p.body.quality)}</span><span class="q-stage"><span class="st-dot"></span>${esc(t('stage.waiting'))}</span></div>
          <div class="q-actions"><button type="button" class="chip-btn" data-pmove="${p.cid}" data-direction="-1" ${index === 0 ? 'disabled' : ''} aria-label="${esc(ui.lang === 'bn' ? 'উপরে সরান' : 'Move up')}">↑</button><button type="button" class="chip-btn" data-pmove="${p.cid}" data-direction="1" ${index === state.pending.length - 1 ? 'disabled' : ''} aria-label="${esc(ui.lang === 'bn' ? 'নিচে সরান' : 'Move down')}">↓</button><button class="chip-btn danger" data-pa="${p.cid}">${icon('x')}${esc(t('q.cancel'))}</button></div></div></div>`).join('')}
      ${jobs.map((j) => `<div class="q-item st-${j.status}${renderedIds.has(j.id) ? '' : ' enter'}" data-qid="${j.id}" data-shape="${bodySlots(j).join(',')}">${queueItemHtml(j)}</div>`).join('')}
    </div>`;
  jobs.forEach((j) => renderedIds.add(j.id));
  $('#openBatchComposer')?.addEventListener('click', openBatchComposer);
  $('#togglePendingQueue')?.addEventListener('click', () => { state.queuePaused = !state.queuePaused; persistJobs(); renderQueue(); if (!state.queuePaused) pumpPending(); });
  $('#openRecoveryCenter')?.addEventListener('click', openRecoveryCenter);
  $$('[data-pmove]',panel).forEach(b=>b.addEventListener('click',()=>{ if(movePending(state.pending,b.dataset.pmove,Number(b.dataset.direction))) { persistJobs(); renderQueue(); } }));
  $('#clearDone')?.addEventListener('click', () => {
    for (const j of [...state.jobs.values()]) if (!ACTIVE.has(j.status) && j.status !== 'paused') { state.jobs.delete(j.id); delete state.jobMeta[j.id]; }
    persistJobs(); renderQueue(); updateBadge();
  });
  $('#saveAll')?.addEventListener('click', async () => { for (const j of unsaved) { saveFile(j); await sleep(700); } renderQueue(); });
  $('#pauseAll')?.addEventListener('click', () => pausable.forEach((j) => pauseJob(j.id)));
  $('#resumeAll')?.addEventListener('click', () => paused.forEach((j) => resumeJob(j.id)));
  $('#retryAll')?.addEventListener('click', () => failed.forEach((j) => retryJob(j.id)));
}

const itemNodes = new WeakMap(); // card element -> { body, stage, bar, fill, subL, subR, actions }

function nodesFor(el) {
  let n = itemNodes.get(el);
  if (!n) {
    const sub = el.querySelector('[data-slot="sub"]');
    n = {
      stage: el.querySelector('.q-stage'),
      bar: el.querySelector('.progress'),
      fill: el.querySelector('.progress .bar'),
      subL: sub ? sub.children[0] : null,
      subR: sub ? sub.children[1] : null,
      actions: el.querySelector('[data-slot="actions"]'),
    };
    itemNodes.set(el, n);
  }
  return n;
}

function renderQueueItem(j) {
  const el = document.querySelector(`[data-qid="${j.id}"]`);
  if (!el) return renderQueue();
  const statusChanged = !el.classList.contains(`st-${j.status}`);
  if (statusChanged) el.className = `q-item st-${j.status}`;
  const shape = bodySlots(j).join(',');
  if (statusChanged || el.dataset.shape !== shape) {
    el.innerHTML = queueItemHtml(j);
    el.dataset.shape = shape;
    itemNodes.delete(el);
    if (statusChanged && !ACTIVE.has(j.status)) renderQueue();
    return;
  }
  const c = itemContent(j);
  const n = nodesFor(el);
  if (n.stage) {
    const txt = stageText(j);
    const last = n.stage.lastChild;
    if (last && last.nodeType === 3 && last.nodeValue !== txt) last.nodeValue = txt;
    const ok = j.status === 'finished', err = j.status === 'error';
    if (n.stage.classList.contains('ok') !== ok) n.stage.classList.toggle('ok', ok);
    if (n.stage.classList.contains('err') !== err) n.stage.classList.toggle('err', err);
  }
  if (n.bar) {
    if (n.bar.classList.contains('indeterminate') !== c.indet) n.bar.classList.toggle('indeterminate', c.indet);
    const done = j.status === 'finished';
    if (n.bar.classList.contains('done') !== done) n.bar.classList.toggle('done', done);
    if (n.bar.getAttribute('aria-valuenow') !== String(Math.round(c.pct))) {
      n.bar.setAttribute('aria-valuenow', String(Math.round(c.pct)));
    }
    // A restarted job must go back to zero; anything else is a forward-only spring.
    if (j.status === 'queued' || j.status === 'preparing') resetSpring(n.bar, 0);
    else springTo(n.bar, c.pct, { bar: n.fill });
  }
  if (n.subL && n.subL.textContent !== c.left) n.subL.textContent = c.left;
  if (n.subR && n.subR.textContent !== c.right) n.subR.textContent = c.right;
  if (n.actions && n.actions.innerHTML !== c.actions) n.actions.innerHTML = c.actions;
}

// Test hooks: the jsdom harness drives the real render path (no browser available in CI).
if (typeof window !== 'undefined') {
  window.__mgState = state;
  window.__mgRenderQueue = renderQueue;
  window.__mgOnJobUpdate = onJobUpdate;
  window.__mgSubmitJob = submitJob;
  window.__mgPollDelay = pollDelay;
  window.__mgLastResult = () => (state.info ? { url: state.infoUrl, platform: state.info.platform, screen: (state.info.media_type || 'video') } : null);
  window.__mgLastJob = () => { const jobs = [...state.jobs.values()]; const j = jobs.sort((a, b) => (b.created || 0) - (a.created || 0))[0]; return j || null; };
  window.__mgFlushPaint = () => { if (paintFrame) { cancelAnimationFrame(paintFrame); flushQueuePaint(); } };
}

function onQueueClick(e) {
  const btn = e.target.closest('[data-qa],[data-pa]');
  if (!btn) return;
  if (btn.dataset.pa) {
    state.pending = state.pending.filter((p) => p.cid !== btn.dataset.pa);
    persistJobs();
    renderQueue(); updateBadge(); updatePlaylistStates();
    return;
  }
  const id = btn.closest('[data-qid]')?.dataset.qid;
  const j = state.jobs.get(id);
  if (!j) return;
  const a = btn.dataset.qa;
  if (a === 'cancel') cancelJob(id);
  else if (a === 'pause') pauseJob(id);
  else if (a === 'resume') resumeJob(id);
  else if (a === 'remove') removeJob(id);
  else if (a === 'retry') retryJob(id);
  else if (a === 'save') { saveFile(j); renderQueue(); }
  else if (a === 'preview') {
    const src = `${j.file_url}?inline=1`;
    openModal(j.title, j.kind === 'audio' ? `<audio src="${esc(src)}" controls autoplay></audio>` : `<video src="${esc(src)}" controls autoplay playsinline></video>`, { wide: true });
  }
}

/* ------------------------------------------------------------------ history: recent files + opened links */
function addHistory(d, url) {
  if (!state.settings.keepHistory) return;
  const item = { url, title: d.title, platform: d.platform, thumb: d.thumbnail, type: d.type, mt: d.media_type, ts: Date.now() };
  state.history = [item, ...state.history.filter((h) => h.url !== url)].slice(0, 40);
  store.set('history', state.history);
}
function addRecent(j) {
  if (!state.settings.keepHistory) return;
  const req = state.jobMeta[j.id]?.req;
  const item = { id: j.id, title: j.title, platform: j.platform, kind: j.kind, label: j.label, filename: j.filename, size: j.filesize,
    thumb: j.thumbnail, ts: Date.now(), expires: j.expires ? j.expires * 1000 : null, req };
  state.recent = [item, ...state.recent.filter((r) => r.id !== j.id)].slice(0, 50);
  store.set('recent', state.recent);
}
function renderHistory() {
  const panel = $('#historyPanel');
  if (!state.history.length && !state.recent.length) {
    panel.innerHTML = `<div class="drawer-empty"><div class="de-icon">${icon('clock')}</div><b>${esc(t('h.emptyTitle'))}</b><p>${esc(t('h.empty'))}</p></div>`;
    return;
  }
  const now = Date.now();
  const bn = ui.lang === 'bn';
  panel.innerHTML = `
    <div class="polish-history-tools">
      <label>${bn ? 'হিস্ট্রি খুঁজুন' : 'Search history'}<input id="historySearch" type="search" placeholder="${bn ? 'নাম বা লিংক' : 'Title or link'}"></label>
      <label>${bn ? 'প্ল্যাটফর্ম' : 'Platform'}<select id="historyPlatform"><option value="">${bn ? 'সব' : 'All'}</option>${[...new Set([...state.history,...state.recent].map(h=>h.platform).filter(Boolean))].map(p=>`<option value="${esc(p)}">${esc(pname(p))}</option>`).join('')}</select></label>
      <label>${bn ? 'ধরন' : 'Type'}<select id="historyType"><option value="">${bn ? 'সব' : 'All'}</option>${['video','audio','photo','playlist'].map(k=>`<option value="${k}">${esc(bn ? ({video:'ভিডিও',audio:'অডিও',photo:'ছবি',playlist:'প্লেলিস্ট'})[k] : k)}</option>`).join('')}</select></label>
      <button type="button" class="chip-btn" id="exportHistory">${bn ? 'JSON এক্সপোর্ট' : 'Export JSON'}</button>
      <button type="button" class="chip-btn" id="deleteAllHistory">${bn ? 'সব হিস্ট্রি মুছুন' : 'Delete all history'}</button>
      <p id="historyMatches" role="status"></p>
    </div>
    <div class="drawer-tools"><span>${esc(t('h.recent'))}</span>${state.recent.length ? `<button class="chip-btn" id="clearRecent">${icon('trash')}${esc(t('h.clearRecent'))}</button>` : ''}</div>
    <div class="q-list recent-list">${state.recent.length ? state.recent.map((r, i) => {
      const live = r.expires && r.expires > now && state.jobs.get(r.id)?.status === 'finished';
      return `<div class="h-item" data-ri="${i}">
        <div class="ht pf-${esc(r.platform)}">${r.thumb ? `<img src="${esc(safeMediaUrl(r.thumb))}" alt="" loading="lazy" data-fallback>` : brandIcon(r.platform)}</div>
        <div style="min-width:0"><b>${esc(r.filename || r.title)}</b><small>${esc(r.label || '')} · ${esc(fmtBytes(r.size))} · ${esc(timeAgo(r.ts))}${live ? '' : ' · ' + esc(t('h.expired'))}</small></div>
        <button class="chip-btn ${live ? 'primary' : ''}" type="button" data-rsave="${i}">${icon(live ? 'save' : 'refresh')}${esc(live ? t('h.saveAgain') : t('h.again'))}</button>
      </div>`;
    }).join('') : `<p class="muted" style="font-size:.84rem;margin:4px 2px 12px">${esc(t('h.recentEmpty'))}</p>`}</div>
    <div class="drawer-tools" style="margin-top:14px"><span>${esc(t('h.links'))} · ${esc(localDigits(state.history.length))}</span>${state.history.length ? `<button class="chip-btn" id="clearHist">${icon('trash')}${esc(t('h.clear'))}</button>` : ''}</div>
    <div class="q-list">${state.history.map((h, i) => `
      <div class="h-item" data-hi="${i}" role="button" tabindex="0">
        <div class="ht pf-${esc(h.platform)}">${h.thumb ? `<img src="${esc(safeMediaUrl(h.thumb))}" alt="" loading="lazy" data-fallback>` : brandIcon(h.platform)}</div>
        <div style="min-width:0"><b>${esc(h.title)}</b><small>${esc(pname(h.platform))}${h.mt ? ' · ' + esc(t('mt.' + h.mt)) : ''} · ${esc(timeAgo(h.ts))}</small></div>
        <span class="chip-btn">${icon('arrow-right')}</span>
      </div>`).join('')}</div>`;
  const filter = () => {
    let count = 0;
    $$('[data-hi], [data-ri]',panel).forEach(el => {
      const item = el.hasAttribute('data-hi') ? state.history[+el.dataset.hi] : state.recent[+el.dataset.ri];
      el.hidden = !matchesHistory(item, $('#historySearch').value, $('#historyPlatform').value, $('#historyType').value);
      if (!el.hidden) count++;
    });
    $('#historyMatches').textContent = count ? `${localDigits(count)} ${bn ? 'টি ফলাফল' : 'results'}` : (bn ? 'কোনো ফলাফল নেই। ফিল্টার পরিবর্তন করুন।' : 'No matches. Change your filters.');
  };
  ['historySearch','historyPlatform','historyType'].forEach(id => $('#'+id).addEventListener('input',filter)); filter();
  $('#exportHistory').onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(exportHistory(state.history,state.recent),null,2)],{type:'application/json'}));
    const a = document.createElement('a'); a.href=url; a.download='mediagrab-history.json'; document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  $('#deleteAllHistory').onclick = () => { if (!confirm(bn ? 'এই ব্রাউজারের সব হিস্ট্রি মুছবেন?' : 'Delete all history on this browser? Downloaded files are not deleted.')) return; state.history=[]; state.recent=[]; store.set('history',[]); store.set('recent',[]); renderHistory(); };
  $('#clearHist')?.addEventListener('click', () => { state.history = []; store.set('history', []); renderHistory(); });
  $('#clearRecent')?.addEventListener('click', () => { state.recent = []; store.set('recent', []); renderHistory(); });
  $$('[data-hi]', panel).forEach((el) => {
    const go = () => { const h = state.history[+el.dataset.hi]; closeDrawer(); fetchInfo(h.url, { playlist: h.type === 'playlist', force: true }); };
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
  $$('[data-rsave]', panel).forEach((b) => b.addEventListener('click', () => {
    const r = state.recent[+b.dataset.rsave];
    const j = state.jobs.get(r.id);
    if (j && j.status === 'finished' && r.expires > Date.now()) return saveFile(j);
    if (r.req?.url) { closeDrawer(); fetchInfo(r.req.url, { playlist: r.req.playlist_index != null, force: true }); } else toast(ui.lang === 'bn' ? 'আসল লিংক আবার পেস্ট করুন।' : 'Paste the original link again.', 'info');
  }));
}

/* ------------------------------------------------------------------ collections, automation, search, dedupe */
let collectionsVList = null;

function queueCatalogItem(item, silent = false) {
  if (!item || !item.url) return;
  const body = { url: item.url, kind: item.kind || 'video', title: item.title || item.url };
  if (item.quality && item.kind !== 'gallery') body.quality = item.quality;
  enqueue(body);
  if (!silent) toast(ui.lang === 'bn' ? 'কিউতে যোগ করা হয়নি' : 'Added to queue', 'ok');
}

function catalogItemRow(item, index) {
  const row = document.createElement('div');
  row.className = 'col-item';
  row.dataset.url = item.url || '';
  row.innerHTML = `<div class="ht pf-${esc(item.platform || '')}">${brandIcon(item.platform)}</div>
    <div class="col-item-body"><b>${esc(truncate(item.title || item.url, 90))}</b><small>${esc(pname(item.platform) || item.platform || '')}${item.kind ? ' · ' + esc(item.kind) : ''}${item.ts ? ' · ' + esc(timeAgo(item.ts)) : ''}</small></div>
    <button type="button" class="chip-btn col-queue" data-url="${esc(item.url || '')}" aria-label="${ui.lang === 'bn' ? 'কিউতে যোগ করুন' : 'Add to queue'}">${icon('download')}</button>`;
  return row;
}

function openCollectionModal(collection) {
  const catalog = buildCatalog({ history: state.history, recent: state.recent, pending: state.pending, uncertain: state.uncertain, info: state.info });
  const items = evaluateCollection(collection, catalog);
  const bn = ui.lang === 'bn';
  openModal(esc(collection.name), `<p>${bn ? 'এই কালেকশনে মেলা ' : 'Matched '}${localDigits(items.length)}${bn ? ' টি আইটেম (ডাইনামিক)।' : ' items (live).'}</p>
    <div class="vlist" id="colVList" style="height:46vh;overflow:auto"></div>
    <div class="download-plan-actions"><button type="button" class="chip-btn" id="colClose">${bn ? 'বন্ধ' : 'Close'}</button><button type="button" class="btn btn-primary" id="colQueueAll">${bn ? `সব কিউতে যোগ (${localDigits(items.length)})` : `Queue all (${localDigits(items.length)})`}</button></div>`, { wide: true });
  const mount = mountVirtualList($('#colVList'), { items, rowHeight: 56, overscan: 8, renderRow: catalogItemRow });
  $('#colClose').onclick = closeModal;
  $('#colQueueAll').onclick = () => { items.forEach((it) => queueCatalogItem(it, true)); toast(bn ? `${localDigits(items.length)} টি কিউতে যোগ করা হয়েছে` : `Queued ${localDigits(items.length)} items`, 'ok'); closeModal(); };
}

function renderCollections() {
  const panel = $('#collectionsPanel');
  if (!panel) return;
  const bn = ui.lang === 'bn';
  const _ = (en, b) => (bn ? b : en);
  const catalog = buildCatalog({ history: state.history, recent: state.recent, pending: state.pending, uncertain: state.uncertain, info: state.info });
  let smartDraft = '';
  try { smartDraft = sessionStorage.getItem('mg.smartSearchDraft') || ''; if (smartDraft) sessionStorage.removeItem('mg.smartSearchDraft'); } catch {}
  const platforms = [...new Set(catalog.map((c) => c.platform).filter(Boolean))];
  const platformOpts = ['', ...platforms].map((p) => `<option value="${esc(p)}">${esc(p ? pname(p) : (bn ? 'সব' : 'All'))}</option>`).join('');
  const kindOpts = ['', 'video', 'audio', 'photo', 'playlist'].map((k) => `<option value="${k}">${esc(k ? (bn ? ({ video: 'ভিডিও', audio: 'অডিও', photo: 'ছবি', playlist: 'প্লেলিস্ট' }[k] || k) : k) : (bn ? 'সব' : 'All'))}</option>`).join('');
  const ratioOpts = ['', 'original', '16:9', '9:16', '1:1', '4:5'].map((r) => `<option value="${r}">${esc(r || (bn ? 'আসল' : 'Original'))}</option>`).join('');
  const fmtOpts = ['', 'video:best', 'video:4320', 'video:2160', 'video:1080', 'video:720', 'video:480', 'video:360', 'audio:mp3-320', 'audio:mp3-128', 'audio:m4a'].map((f) => `<option value="${f}">${esc(f || (bn ? 'ফরম্যাট নেই' : 'No format'))}</option>`).join('');
  const colOpts = ['', ...state.collections.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')];

  const collectionRows = state.collections.length ? state.collections.map((c) => {
    const n = evaluateCollection(c, catalog).length;
    return `<div class="col-card"><div class="col-card-head"><b>${esc(c.name)}</b><span class="recovery-state">${localDigits(n)} ${bn ? 'মেলা' : 'match'}</span></div>
      <div class="col-card-actions">
        <button type="button" class="chip-btn" data-col-view="${esc(c.id)}">${icon('eye')}${bn ? 'দেখুন' : 'View'}</button>
        <button type="button" class="chip-btn" data-col-queue="${esc(c.id)}">${icon('download')}${bn ? 'সব কিউতে' : 'Queue all'}</button>
        <button type="button" class="chip-btn" data-col-del="${esc(c.id)}">${icon('trash')}</button>
      </div></div>`;
  }).join('') : `<p class="muted">${bn ? 'এখনো কোনো কালেকশন নেই। নিচে খুঁজে একটি সেভ করুন।' : 'No collections yet. Search below and save the view as a collection.'}</p>`;

  const ruleRows = state.rules.length ? state.rules.map((r) => {
    const match = [r.match?.platform && pname(r.match.platform), r.match?.kind, r.match?.creatorContains && `"${r.match.creatorContains}"`, r.match?.titleContains && `"${r.match.titleContains}"`].filter(Boolean).join(' · ') || (bn ? 'সব লিংক' : 'any link');
    const act = [r.profile?.format, r.profile?.prefer_h264 ? 'H.264' : '', r.profile?.aspect_ratio && `canvas ${r.profile.aspect_ratio}`].filter(Boolean).join(' · ') || (bn ? 'প্রোফাইল নেই' : 'no profile');
    return `<div class="col-card"><div class="col-card-head"><b>${esc(r.name)}</b><label class="switch sm"><input type="checkbox" data-rule-toggle="${esc(r.id)}" ${r.enabled ? 'checked' : ''}><span class="track"></span></label></div>
      <small>${bn ? 'মেলে' : 'matches'}: ${esc(match)} → ${esc(act)}${r.collectionId ? ' → ' + esc((state.collections.find((c) => c.id === r.collectionId) || {}).name || '') : ''}</small>
      <div class="col-card-actions"><button type="button" class="chip-btn" data-rule-del="${esc(r.id)}">${icon('trash')}</button></div></div>`;
  }).join('') : `<p class="muted">${bn ? 'কোনো অটোমেশন রুল নেই।' : 'No automation rules.'}</p>`;

  panel.innerHTML = `
    <div class="collections-tabs">
      <button type="button" class="chip-btn col-sec active" data-sec="search">${bn ? 'সার্চ ও কালেকশন' : 'Search & collections'}</button>
      <button type="button" class="chip-btn col-sec" data-sec="rules">${bn ? 'অটোমেশন রুল' : 'Automation rules'}</button>
      <button type="button" class="chip-btn col-sec" data-sec="dupes">${bn ? 'ডুপ্লিকেট' : 'Duplicates'}</button>
    </div>

    <section class="col-sec-pane" data-pane="search">
      <div class="collection-controls">
        <label>${bn ? 'Smart Search' : 'Smart Search'}<input id="searchQuery" type="search" value="${esc(smartDraft)}" placeholder="${bn ? 'যেমন: show YouTube videos last week NASA' : 'Try: show YouTube videos last week NASA'}"></label>
        <label>${bn ? 'প্ল্যাটফর্ম' : 'Platform'}<select id="searchPlatform">${platformOpts}</select></label>
        <label>${bn ? 'ধরন' : 'Type'}<select id="searchKind">${kindOpts}</select></label>
        <label>${bn ? 'শুরু তারিখ' : 'From date'}<input id="searchFrom" type="date"></label>
        <label>${bn ? 'শেষ তারিখ' : 'To date'}<input id="searchTo" type="date"></label>
        <div class="collection-actions"><button type="button" class="chip-btn" id="saveAsCollection">${bn ? 'ভিউ কালেকশন হিসেবে সেভ' : 'Save view as collection'}</button></div>
        <p class="muted smart-search-note">${bn ? 'Platform, media type ও date শব্দগুলো এই ডিভাইসে locally বোঝে; কোনো AI API বা network search নয়।' : 'Understands platform, media-type and date words locally on this device; no AI API or network search.'}</p>
        <p role="status" id="searchStatus"></p>
      </div>
      <div class="vlist" id="searchResults" style="height:38vh;overflow:auto"></div>

      <h3 class="set-section">${bn ? 'কালেকশনসমূহ' : 'Collections'}</h3>
      <div class="col-list">${collectionRows}</div>
    </section>

    <section class="col-sec-pane hidden" data-pane="rules">
      <div class="collection-controls profile-editor">
        <label>${bn ? 'রুলের নাম' : 'Rule name'}<input id="ruleName" placeholder="${bn ? 'নাম' : 'Name'}"></label>
        <label>${bn ? 'প্ল্যাটফর্ম' : 'Platform'}<select id="rulePlatform">${platformOpts}</select></label>
        <label>${bn ? 'ধরন' : 'Type'}<select id="ruleKind">${kindOpts}</select></label>
        <label>${bn ? 'স্রষ্টায় থাকা' : 'Creator contains'}<input id="ruleCreator" placeholder="e.g. NASA"></label>
        <label>${bn ? 'শিরোনামে থাকা' : 'Title contains'}<input id="ruleTitle" placeholder="e.g. trailer"></label>
        <label>${bn ? 'প্রোফাইল ফরম্যাট' : 'Profile format'}<select id="ruleFormat">${fmtOpts}</select></label>
        <label class="profile-check">${bn ? 'H.264 পছন্দ' : 'Prefer H.264'}<input id="ruleH264" type="checkbox"></label>
        <label>${bn ? 'ক্যানভাস' : 'Canvas'}<select id="ruleRatio">${ratioOpts}</select></label>
        <label>${bn ? 'রাউট করুন' : 'Route to'}<select id="ruleCollection">${colOpts}</select></label>
        <div class="collection-actions"><button type="button" class="btn btn-primary" id="addRule">${bn ? 'রুল যোগ করুন' : 'Add rule'}</button></div>
      </div>
      <div class="col-list">${ruleRows}</div>
    </section>

    <section class="col-sec-pane hidden" data-pane="dupes">
      <div class="collection-controls recovery-center-tools">
        <p>${bn ? 'ডিভাইসে সেভ করা ইতিহাস, রিসেন্ট ও কিউ-এর মধ্যে একই লিংক+ফরম্যাট ডুপ্লিকেট খুঁজুন।' : 'Find the same link+format across your saved history, recent downloads and queue. Local only.'}</p>
        <div class="collection-actions"><button type="button" class="chip-btn" id="scanDupes">${bn ? 'ডুপ্লিকেট স্ক্যান' : 'Scan duplicates'}</button></div>
        <p role="status" id="dupeStatus"></p>
      </div>
      <div class="col-list" id="dupeList"></div>
    </section>`;

  // Section switching
  panel.querySelectorAll('[data-sec]').forEach((b) => b.addEventListener('click', () => {
    panel.querySelectorAll('[data-sec]').forEach((x) => x.classList.toggle('active', x === b));
    panel.querySelectorAll('[data-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== b.dataset.sec));
    if (b.dataset.sec === 'search') runSearch();
  }));

  // Smart Search uses an on-device intent parser (keywords/platform/type/date), not a paid AI API.
  let activeSmartFilters = parseLocalSearch(smartDraft);
  const runSearch = () => {
    if (collectionsVList) { collectionsVList.destroy(); collectionsVList = null; }
    activeSmartFilters = parseLocalSearch($('#searchQuery').value);
    const query = activeSmartFilters.query;
    const platform = $('#searchPlatform').value || activeSmartFilters.platform;
    const kind = $('#searchKind').value || activeSmartFilters.kind;
    const from = $('#searchFrom').value ? Date.parse($('#searchFrom').value) / 1000 : activeSmartFilters.from;
    const to = $('#searchTo').value ? Date.parse($('#searchTo').value) / 1000 + 86399 : activeSmartFilters.to;
    const results = searchCatalog(catalog, { query, platform, kind, from, to });
    const facets = [platform, kind, from ? (bn ? 'তারিখ থেকে' : 'date range') : ''].filter(Boolean).join(' · ');
    $('#searchStatus').textContent = `${localDigits(results.length)} ${bn ? 'টি ফলাফল' : 'results'}${facets ? ` · ${esc(facets)}` : ''}`;
    const host = $('#searchResults');
    collectionsVList = mountVirtualList(host, { items: results, rowHeight: 56, overscan: 8, renderRow: catalogItemRow });
  };
  ['searchQuery', 'searchPlatform', 'searchKind', 'searchFrom', 'searchTo'].forEach((id) => {
    const el = $('#' + id);
    el.addEventListener('input', runSearch); el.addEventListener('change', runSearch);
  });
  $('#saveAsCollection').addEventListener('click', () => {
    const name = (bn ? 'কালেকশন ' : 'Collection ') + (state.collections.length + 1);
    const c = createCollection(name, {
      query: activeSmartFilters.query, platform: $('#searchPlatform').value || activeSmartFilters.platform, kind: $('#searchKind').value || activeSmartFilters.kind,
      from: $('#searchFrom').value ? Date.parse($('#searchFrom').value) / 1000 : activeSmartFilters.from,
      to: $('#searchTo').value ? Date.parse($('#searchTo').value) / 1000 : (activeSmartFilters.to ? activeSmartFilters.to - 86399 : null),
    });
    state.collections = [...state.collections, c];
    saveCollections(store, state.collections);
    renderCollections();
    toast(bn ? 'কালেকশন সেভ হয়েছে' : 'Collection saved', 'ok');
  });
  runSearch();

  // Collections actions
  panel.querySelectorAll('[data-col-view]').forEach((b) => b.addEventListener('click', () => {
    const c = state.collections.find((x) => x.id === b.dataset.colView); if (c) openCollectionModal(c);
  }));
  panel.querySelectorAll('[data-col-queue]').forEach((b) => b.addEventListener('click', () => {
    const c = state.collections.find((x) => x.id === b.dataset.colQueue); if (!c) return;
    evaluateCollection(c, catalog).forEach((it) => queueCatalogItem(it, true));
    toast(bn ? 'কিউতে যোগ করা হয়েছে' : 'Queued', 'ok');
  }));
  panel.querySelectorAll('[data-col-del]').forEach((b) => b.addEventListener('click', () => {
    state.collections = state.collections.filter((x) => x.id !== b.dataset.colDel);
    saveCollections(store, state.collections); renderCollections();
  }));

  // Automation rules
  $('#addRule').addEventListener('click', () => {
    const name = $('#ruleName').value.trim() || (bn ? 'নতুন রুল' : 'New rule');
    const rule = createRule(name, {
      platform: $('#rulePlatform').value || undefined,
      kind: $('#ruleKind').value || undefined,
      creatorContains: $('#ruleCreator').value.trim() || undefined,
      titleContains: $('#ruleTitle').value.trim() || undefined,
    }, {
      format: $('#ruleFormat').value || undefined,
      prefer_h264: $('#ruleH264').checked || undefined,
      aspect_ratio: $('#ruleRatio').value || undefined,
    }, $('#ruleCollection').value || null);
    if (!rule.match.platform && !rule.match.kind && !rule.match.creatorContains && !rule.match.titleContains) { toast(bn ? 'কমপক্ষে একটি মেলার শর্ত দিন।' : 'Add at least one match condition.', 'err'); return; }
    state.rules = [...state.rules, rule];
    saveRules(store, state.rules); renderCollections();
  });
  panel.querySelectorAll('[data-rule-toggle]').forEach((el) => el.addEventListener('change', () => {
    const r = state.rules.find((x) => x.id === el.dataset.ruleToggle); if (r) { r.enabled = el.checked; saveRules(store, state.rules); }
  }));
  panel.querySelectorAll('[data-rule-del]').forEach((b) => b.addEventListener('click', () => {
    state.rules = state.rules.filter((x) => x.id !== b.dataset.ruleDel); saveRules(store, state.rules); renderCollections();
  }));

  // Duplicates
  $('#scanDupes').addEventListener('click', () => {
    const groups = findDuplicateGroups(catalog);
    const drop = duplicatesToRemove(catalog, groups);
    $('#dupeStatus').textContent = groups.length ? `${localDigits(groups.length)} ${bn ? 'টি ডুপ্লিকেট গ্রুপ · সরানো যাবে' : 'duplicate groups · removable'}: ${localDigits(drop.size)}` : (bn ? 'কোনো ডুপ্লিকেট নেই।' : 'No duplicates found.');
    const list = $('#dupeList');
    if (!groups.length) { list.innerHTML = ''; return; }
    list.innerHTML = groups.map((g, gi) => {
      const keep = chooseKeepIndex(catalog, g.indexes);
      const rows = g.indexes.map((i) => `<div class="recovery-row${i === keep ? ' keep' : ''}"><span>${esc(truncate(catalog[i].title || catalog[i].url, 80))}</span><small>${esc(pname(catalog[i].platform) || '')}${catalog[i].kind ? ' · ' + esc(catalog[i].kind) : ''}${i === keep ? ' · ' + (bn ? 'রাখা হবে' : 'keep') : ''}</small></div>`).join('');
      return `<div class="col-card"><b>${bn ? 'গ্রুপ' : 'Group'} ${gi + 1}</b>${rows}<div class="col-card-actions"><button type="button" class="chip-btn" data-dupe-keep="${gi}">${bn ? 'এইগুলো সরান' : 'Remove duplicates'}</button></div></div>`;
    }).join('');
    list.querySelectorAll('[data-dupe-keep]').forEach((b) => b.addEventListener('click', () => {
      const g = groups[+b.dataset.dupeKeep];
      const keep = chooseKeepIndex(catalog, g.indexes);
      // Remove duplicate history/recent entries by index (preserve keep). Pending/uncertain duplicates are dropped too.
      const removeKeys = new Set(g.indexes.filter((i) => i !== keep).map((i) => catalogKey(catalog[i])));
      state.history = state.history.filter((h) => !removeKeys.has(catalogKey(normalizeEntry(h, 'history'))));
      state.recent = state.recent.filter((r) => !removeKeys.has(catalogKey(normalizeEntry(r, 'recent'))));
      state.pending = state.pending.filter((p) => !removeKeys.has(catalogKey(normalizeEntry(p.body || p, 'pending'))));
      state.uncertain = state.uncertain.filter((u) => !removeKeys.has(catalogKey(normalizeEntry(u.body || u, 'uncertain'))));
      store.set('history', state.history); store.set('recent', state.recent); store.set('pending', state.pending); store.set('uncertainSubmissions', state.uncertain);
      renderHistory(); renderQueue(); renderCollections();
      toast(bn ? 'ডুপ্লিকেট সরানো হয়েছে' : 'Duplicates removed', 'ok');
    }));
  });
}

async function showReleaseDiagnostics() {
  let worker = 'unsupported';
  if ('serviceWorker' in navigator) {
    try { const reg = await navigator.serviceWorker.getRegistration(); worker = !reg ? 'unregistered' : reg.waiting ? 'waiting' : reg.installing ? 'installing' : reg.active ? 'active' : 'unknown'; } catch { worker = 'unknown'; }
  }
  const version = document.querySelector('meta[name="mg:version"]')?.content || state.health?.version || state.config?.version;
  const data = safeDiagnostics({version, online:navigator.onLine, connection:navigator.connection?.effectiveType, worker, controlled:navigator.serviceWorker?.controller});
  const bn = ui.lang === 'bn';
  openModal(bn ? 'রিলিজ ডায়াগনস্টিকস' : 'Release diagnostics', `<p>${esc(bn ? 'এখানে URL, job ID, token, history বা ব্যক্তিগত তথ্য নেই। Service worker state মানে deployment verification নয়।' : 'No media URLs, job IDs, tokens, history or personal data. Worker state does not verify deployment freshness.')}</p><pre class="diagnostics-report" id="diagnosticsReport"></pre><button type="button" class="chip-btn" id="copyDiagnostics">${esc(bn ? 'সারাংশ কপি' : 'Copy summary')}</button><p role="status" id="diagnosticsStatus"></p>`);
  $('#diagnosticsReport').textContent = JSON.stringify(data, null, 2);
  $('#copyDiagnostics').onclick = async () => { try { await navigator.clipboard.writeText(JSON.stringify(data,null,2)); $('#diagnosticsStatus').textContent = bn ? 'কপি হয়েছে' : 'Copied'; } catch { $('#diagnosticsStatus').textContent = bn ? 'কপি করা যায়নি। উপরের লেখা নির্বাচন করে কপি করুন।' : 'Clipboard unavailable. Select and copy the report above.'; } };
}

/* ------------------------------------------------------------------ settings */
function renderSettings() {
  const s = state.settings;
  const bn = ui.lang === 'bn';
  document.documentElement.classList.toggle('mg-high-contrast', !!s.highContrast);
  document.documentElement.classList.toggle('mg-large-text', !!s.largeText);
  const row = (key, title, desc) => `
    <div class="set-row"><div class="st"><b>${esc(title)}</b><small id="settingDesc-${key}">${esc(desc)}</small></div>
    <label class="switch"><input type="checkbox" aria-label="${esc(title)}" aria-describedby="settingDesc-${key}" data-set="${key}" ${s[key] ? 'checked' : ''}><span class="track"></span></label></div>`;
  const h = state.health;
  const bg = bgPref();
  $('#settingsPanel').innerHTML = `
    <div class="settings">
      <header class="settings-intro"><h2>${esc(t('settings.title'))}</h2><p>${esc(t('settings.intro'))}</p></header>
      <nav class="settings-jumps" aria-label="${esc(t('settings.sections'))}">
        ${[['Downloads','downloads'], ['Appearance','appearance'], ['Privacy','privacy'], ['Help','help']].map(([key, id]) => `<a href="#settings-${id}">${esc(t('s.sec' + key))}</a>`).join('')}
      </nav>
      <h3 class="set-section" id="settings-downloads">${esc(t('s.secDownloads'))}</h3>
      ${row('autoSave', t('s.autoSave'), t('s.autoSaveD'))}
      ${row('autoFetch', t('s.autoFetch'), t('s.autoFetchD'))}
      ${row('preferH264', t('s.h264'), t('s.h264D'))}
      ${row('clipboard', t('s.clipboard'), t('s.clipboardD'))}
      ${row('notify', t('s.notify'), t('s.notifyD'))}
      <div class="set-row"><div class="st"><b>${esc(t('s.parallel'))}</b><small>${esc(t('s.parallelD'))}</small></div>
        <select class="select" id="setParallel" style="width:auto" aria-label="${esc(t('s.parallel'))}">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === maxParallel() ? 'selected' : ''}>${localDigits(n)}</option>`).join('')}</select></div>

      <h3 class="set-section" id="settings-appearance">${esc(t('s.secAppearance'))}</h3>
      ${liveStripHTML()}
      <div class="set-sublabel">${esc(t('theme.mode'))}</div>
      ${themeCardsHTML('data-st-theme')}
      <div class="set-sublabel">${esc(t('theme.accent'))}</div>
      ${accentPickerHTML('data-st-accent')}
      <div class="set-sublabel">${esc(t('theme.bg'))}</div>
      ${bgCardsHTML('data-st-bg')}
      ${bg === 'image' ? `<small class="tp-bg-hint">${esc(t('bg.pick'))}</small>` : ''}
      <input type="file" accept="image/*" id="setBgFile" hidden>
      <div class="set-row"><div class="st"><b>${esc(t('theme.motion'))}</b><small>${esc(t('theme.motionD'))}</small></div>
        <label class="switch"><input type="checkbox" aria-label="${esc(t('theme.motion'))}" id="setMotion" ${motionReduced() ? 'checked' : ''}><span class="track"></span></label></div>
      ${row('highContrast', bn ? 'উচ্চ কনট্রাস্ট' : 'High contrast', bn ? 'টেক্সট ও নিয়ন্ত্রণের কনট্রাস্ট বাড়ান।' : 'Increase contrast for text and controls.')}
      ${row('largeText', bn ? 'বড় লেখা' : 'Larger text', bn ? 'ইন্টারফেসের লেখা বড় করে দেখান।' : 'Increase interface text size.')}
      <div class="set-row"><div class="st"><b>${esc(t('s.lang'))}</b><small>${esc(t('lang.core'))} · ${esc(t('lang.more'))}</small></div>
        <button class="chip-btn" id="setLang">${icon('globe')}${esc(langName(ui.lang))}</button></div>

      <div class="set-section">${esc(t('fav.title'))}</div>
      <p class="muted" style="font-size:.8rem;margin:0 2px 8px">${esc(t('fav.hint'))}</p>
      <div class="fav-list">${PLATFORM_CARDS.map((p) => `<button type="button" class="pchip ${(s.favorites || []).includes(p) ? 'is-fav' : ''}" aria-pressed="${(s.favorites || []).includes(p)}" data-st-fav="${p}"><span class="pdot pf-${p}">${brandIcon(p)}</span>${esc(pname(p))}<span class="fav">★</span></button>`).join('')}</div>

      <h3 class="set-section" id="settings-privacy">${esc(t('s.secPrivacy'))}</h3>
      ${row('keepHistory', t('s.historyKeep'), t('s.historyKeepD'))}
      <div class="set-row"><div class="st"><b>${bn ? 'History retention' : 'History retention'}</b><small>${bn ? 'নির্বাচিত সময়ের আগের history স্থানীয়ভাবে পরিষ্কার করুন।' : 'Prune older history records on this device; downloaded files are not affected.'}</small></div><select class="select" id="historyRetention" style="width:auto"><option value="0">${bn ? 'সীমাহীন' : 'Keep all'}</option><option value="30">30 days</option><option value="90">90 days</option><option value="365">1 year</option></select></div>
      <div class="workspace-tools"><b>${bn ? 'স্থানীয় workspace ফাইল' : 'Local workspace file'}</b><small>${bn ? 'Export ফাইলে source URL থাকতে পারে; ফাইলটি ব্যক্তিগত রাখুন।' : 'Exports may contain source URLs. Keep the file private; nothing is uploaded.'}</small><div class="col-card-actions"><button type="button" class="chip-btn" id="exportWorkspace">${bn ? 'Export workspace JSON' : 'Export workspace JSON'}</button><button type="button" class="chip-btn" id="importWorkspaceBtn">${bn ? 'Import workspace JSON' : 'Import workspace JSON'}</button><input type="file" id="importWorkspaceFile" accept="application/json,.json" hidden></div></div>
      <p class="settings-reset-note">${esc(t('settings.resetNote'))}</p>
      <button class="btn btn-ghost" id="resetAll" style="margin-top:6px">${icon('trash')}${esc(t('settings.clearRecords'))}</button>

      <button type="button" class="chip-btn" id="openDiagnostics">${esc(ui.lang === 'bn' ? 'রিলিজ ডায়াগনস্টিকস' : 'Release diagnostics')}</button>
      <h3 class="set-section" id="settings-help">${esc(t('s.secHelp'))}</h3>
      <div class="set-row"><div class="st"><b>${esc(t('s.shortcuts'))}</b><small>${esc(t('s.shortcutsD'))}</small></div>
        <button class="chip-btn" id="setKeys">${icon('keyboard')}${esc(t('s.open'))}</button></div>
      ${h ? `<div class="stats-mini">
        <div><b>${esc(localDigits(h.stats?.completed ?? 0))}</b><small>${esc(t('s.statDone'))}</small></div>
        <div><b>${esc(fmtBytes(h.stats?.bytes ?? 0))}</b><small>${esc(t('s.statData'))}</small></div>
        <div><b>${esc(localDigits((h.jobs.downloading || 0) + (h.jobs.processing || 0) + (h.jobs.queued || 0)))}</b><small>${esc(t('s.statActive'))}</small></div>
      </div>
      <p style="color:var(--muted);font-size:.78rem;margin:4px 2px">${esc(t('s.server', { v: h.version, y: h.yt_dlp, f: h.ffmpeg ? '✓' : '✗' }))}</p>` : ''}
    </div>`;
  const panel = $('#settingsPanel');
  $$('[data-set]', panel).forEach((el) => el.addEventListener('change', async () => {
    const k = el.dataset.set;
    if (k === 'notify' && el.checked && !('Notification' in window)) { el.checked = false; toast(t('err.notify'), 'err'); return; }
    if (k === 'notify' && el.checked && 'Notification' in window && Notification.permission !== 'granted') {
      const perm = await Notification.requestPermission().catch(() => 'denied');
      if (perm !== 'granted') { el.checked = false; toast(t('err.notify'), 'err'); return; }
    }
    if (k === 'clipboard' && el.checked) {
      try { await navigator.clipboard.readText(); } catch { el.checked = false; toast(t('err.clipDenied'), 'err'); return; }
    }
    state.settings[k] = el.checked;
    saveSettings();
    if (k === 'highContrast') document.documentElement.classList.toggle('mg-high-contrast', el.checked);
    if (k === 'largeText') document.documentElement.classList.toggle('mg-large-text', el.checked);
    if (k === 'preferH264' && $('#preferH264')) $('#preferH264').checked = el.checked;
  }));
  $('#setParallel').addEventListener('change', (e) => { state.settings.parallel = +e.target.value; saveSettings(); pumpPending(); });
  $('#historyRetention').addEventListener('change', (e) => {
    const days = Number(e.target.value) || 0;
    if (!days) return;
    const cutoff = Date.now() - days * 86400000;
    state.history = state.history.filter((x) => !x.ts || x.ts >= cutoff);
    state.recent = state.recent.filter((x) => !x.ts || x.ts >= cutoff);
    store.set('history', state.history); store.set('recent', state.recent); renderHistory();
    toast(bn ? 'পুরনো local history পরিষ্কার করা হয়েছে।' : 'Older local history pruned. Downloaded files were not changed.', 'ok');
  });
  $('#exportWorkspace').addEventListener('click', () => {
    const data = createWorkspaceExport({ history: state.history, recent: state.recent, collections: state.collections, rules: state.rules });
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'mediagrab-workspace.json'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $('#importWorkspaceBtn').addEventListener('click', () => $('#importWorkspaceFile').click());
  $('#importWorkspaceFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast(bn ? 'ফাইল ৫ MB-এর বেশি হতে পারবে না।' : 'Workspace import is limited to 5 MB.', 'err'); e.target.value = ''; return; }
    const result = parseWorkspaceImport(await file.text());
    if (!result.ok) { toast(bn ? 'এই workspace JSON গ্রহণযোগ্য নয়।' : 'This workspace JSON is invalid or unsupported.', 'err'); e.target.value = ''; return; }
    const counts = result.counts;
    const ok = window.confirm(bn ? `Merge করবেন? History ${counts.history}, recent ${counts.recent}, collection ${counts.collections}, rules ${counts.rules}.` : `Merge local workspace data? History ${counts.history}, recent ${counts.recent}, collections ${counts.collections}, rules ${counts.rules}. Existing data is kept.`);
    if (ok) {
      const merged = mergeWorkspaceData({ history: state.history, recent: state.recent, collections: state.collections, rules: state.rules }, result.data);
      state.history = merged.history; state.recent = merged.recent; state.collections = merged.collections; state.rules = merged.rules;
      store.set('history', state.history); store.set('recent', state.recent); saveCollections(store, state.collections); saveRules(store, state.rules);
      renderHistory(); renderCollections(); toast(bn ? 'Workspace localভাবে merge হয়েছে।' : 'Workspace merged locally.', 'ok');
    }
    e.target.value = '';
  });
  paintBgPreviews(panel);
  $('#setBgFile').addEventListener('change', async (e) => { if (e.target.files[0]) { await setBgImage(e.target.files[0]); renderSettings(); } });
  $('#setMotion').addEventListener('change', (e) => setMotion(e.target.checked));
  $('#setLang').onclick = () => { closeDrawer(); $('#langBtn')?.click(); };
  $('#setKeys').onclick = showShortcuts;
  $('#openDiagnostics').onclick = showReleaseDiagnostics;
  $('#resetAll').onclick = () => {
    if (!window.confirm(t('settings.resetConfirm'))) return;
    ['jobs', 'history', 'recent', 'settings', 'clipLast', 'qualityPreference', 'collectionPreset', 'downloadProfiles', 'queuePaused', 'uncertainSubmissions', 'collections', 'rules', 'scheduler'].forEach((k) => localStorage.removeItem('mg.' + k));
    state.history = []; state.recent = []; state.jobMeta = {}; state.jobs.clear(); state.pending = []; state.uncertain = []; state.queuePaused = false;
    state.collections = []; state.rules = []; state.scheduler = defaultScheduler();
    recoveryPending = false; recoveryFailures = 0; clearTimeout(recoveryTimer); recoveryTimer = null;
    state.settings = { ...DEFAULT_SETTINGS };
    if (state.info) renderInfo(state.info, true);
    renderQueue(); renderHistory(); renderSettings(); updateBadge(); renderChips();
    toast(t('toast.reset'), 'ok');
  };
}

async function onSettingsClick(e) {
  const th = e.target.closest('[data-st-theme]'), ac = e.target.closest('[data-st-accent]'), bgb = e.target.closest('[data-st-bg]'), fv = e.target.closest('[data-st-fav]');
  if (th) { setTheme(th.dataset.stTheme); renderSettings(); }
  else if (ac) { setAccent(ac.dataset.stAccent); renderSettings(); }
  else if (bgb) { if (bgb.dataset.stBg === 'wallpaper') { openWallpaperPicker(); return; } if (bgb.dataset.stBg === 'image') $('#setBgFile').click(); else { await setBg(bgb.dataset.stBg); renderSettings(); } }
  else if (fv) toggleFavorite(fv.dataset.stFav);
}

async function refreshHealth() {
  try {
    state.health = await api('/api/health');
    $('#footerVersion').textContent = `v${state.health.version} · yt-dlp ${state.health.yt_dlp}`;
    const st = $('#topStatus');
    if (st) { st.dataset.state = 'online'; const tx = $('.status-text', st); if (tx) tx.textContent = t('nav.online'); }
    if (!$('#settingsPanel').classList.contains('hidden')) renderSettings();
  } catch {
    const st = $('#topStatus');
    if (st) { st.dataset.state = 'offline'; const tx = $('.status-text', st); if (tx) tx.textContent = t('nav.offline'); }
  }
}

/* ------------------------------------------------------------------ restore jobs after reload */
let recoveryPending = Object.keys(state.jobMeta).length > 0;
let recoveryRunning = false, recoveryTimer = null, recoveryFailures = 0;
async function restoreJobs() {
  if (recoveryRunning) return;
  clearTimeout(recoveryTimer); recoveryTimer = null;
  recoveryRunning = true;
  const ids = Object.keys(state.jobMeta).filter((id) => /^[a-f0-9]{16}$/.test(id));
  recoveryPending = ids.length > 0;
  renderQueue(); updateBadge();
  if (!ids.length) {
    recoveryPending = false; recoveryRunning = false;
    renderQueue(); updateBadge(); drawRecoveryCenter();
    return;
  }
  try {
    if (navigator.onLine === false) throw new Error('offline');
    const res = await readJobBatches(ids, api);
    // Preserve locally newer action responses if an action finishes during restoration.
    res.jobs.forEach((j) => { if (!state.jobs.has(j.id)) state.jobs.set(j.id, j); });
    res.missing.forEach((id) => {
      const req = state.jobMeta[id]?.req;
      if (!state.jobs.has(id)) state.jobs.set(id, { ...(req || {}), id, status: 'error', stage: 'error', error: 'Server job expired. Retry to submit again.', error_code: 'expired', retryable: true });
    });
    recoveryPending = false; recoveryFailures = 0;
    persistJobs();
    renderQueue(); updateBadge(); ensurePolling(); drawRecoveryCenter();
  } catch {
    recoveryFailures++;
    recoveryPending = true;
    renderQueue(); updateBadge(); drawRecoveryCenter();
    recoveryTimer = setTimeout(() => restoreJobs().then(() => pumpPending()), Math.min(5000 * 2 ** Math.min(recoveryFailures - 1, 3), 30000));
  } finally { recoveryRunning = false; }
}

/* ------------------------------------------------------------------ events */
function onKey(e) {
  const k = e.key.toLowerCase();
  if (k === 'd') { drawerOpen() && $('.drawer-tab.active')?.dataset.dtab === 'queue' ? closeDrawer() : openDrawer('queue'); return true; }
  if (k === 'h') { openDrawer('history'); return true; }
  if (k === 's') { openDrawer('settings'); return true; }
  if (k === 'a' && state.info?.type === 'gallery' && $('#gAll')) { $('#gAll').click(); return true; }
  if (e.key === '/') { e.preventDefault(); setMode('single'); input().focus(); return true; }
  return false;
}

function bindEvents() {
  $('#urlForm').addEventListener('submit', (e) => { e.preventDefault(); fetchInfo(input().value); });
  input().addEventListener('input', updatePlatformBadge);
  input().addEventListener('paste', (e) => {
    const text = (e.clipboardData || window.clipboardData)?.getData('text');
    const url = extractUrl(text);
    if (url && state.settings.autoFetch) { e.preventDefault(); input().value = url; updatePlatformBadge(); fetchInfo(url); }
  });
  $('#clearBtn').addEventListener('click', () => { input().value = ''; updatePlatformBadge(); input().focus(); });
  $('#pasteBtn').addEventListener('click', pasteFromClipboard);
  $$('.mode-tab').forEach((b) => {
    b.addEventListener('click', () => setMode(b.dataset.mode));
    b.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const next = e.key === 'Home' ? 'single' : e.key === 'End' ? 'batch' : b.dataset.mode === 'single' ? 'batch' : 'single';
      setMode(next, false);
      document.querySelector(`.mode-tab[data-mode="${next}"]`)?.focus();
    });
  });
  installPresetControls($('#batchPreset'), store, ui.lang === 'bn');
  installProfiles($('#batchPreset'), store, ui.lang === 'bn');
  $('#batchInput').addEventListener('input', renderBatchCount);
  $('#batchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const inputSnapshot = $('#batchInput').value;
    const urls = parsedBatchUrls();
    if (!urls.length) { toast(t('err.noLinks'), 'err'); return; }
    const [kind, quality] = $('#batchPreset').value.split(':');
    const label = quality === 'best' ? 'best' : (kind === 'video' ? `${quality}p` : quality.toUpperCase());
    const options = appliedProfileOptions($('#batchPreset'), kind, state.settings.preferH264);
    const requests = urls.map((url) => ({ url, kind, quality, label, options: { ...options } }));
    reviewDownloadPlan({
      title: bnText('ব্যাচ ডাউনলোড পরিকল্পনা', 'Batch download plan'),
      requests,
      existing: existingPlanRequests(),
      unavailableSkipped: 0,
      note: bnText('ব্যাচ লিংকের availability আগেই যাচাই করা হয় না। প্রত্যেক সোর্স ডাউনলোডের সময় যাচাই হবে; আকার অজানা।', 'Batch-link availability is not prechecked. Each source is checked during its request; size is unknown.'),
      token: state.fetchToken,
      onConfirm: (items) => {
        items.forEach(enqueue);
        toast(t('toast.addedMany', { n: fmtNum(items.length) }), 'ok');
        if ($('#batchInput').value === inputSnapshot) $('#batchInput').value = '';
        renderBatchCount();
        openDrawer('queue');
      },
    });
  });
  $('#platformChips').addEventListener('click', (e) => {
    const fav = e.target.closest('[data-fav]');
    if (fav) { e.preventDefault(); e.stopPropagation(); toggleFavorite(fav.dataset.fav); return; }
    const chip = e.target.closest('[data-chip]');
    if (!chip) return;
    setMode('single');
    input().placeholder = t('input.placeholderP', { p: pname(chip.dataset.chip) });
    input().focus();
  });

  $('#queueBtn').addEventListener('click', () => openDrawer('queue'));
  $('#drawerClose').addEventListener('click', closeDrawer);
  $('#backdrop').addEventListener('click', closeDrawer);
  $$('.drawer-tab').forEach((b) => b.addEventListener('click', () => switchDrawerTab(b.dataset.dtab)));
  $('#queuePanel').addEventListener('click', onQueueClick);
  $('#activeJobSlot')?.addEventListener('click', (e) => {
    const aj = e.target.closest('[data-aj]');
    const card = e.target.closest('[data-inline-jid]');
    const id = card?.dataset.inlineJid;
    if (aj) {
      if (aj.dataset.aj === 'compact') { liquidCompact = !liquidCompact; renderActiveJobCard(); }
      else if (aj.dataset.aj === 'hide') { liquidCompact = true; liquidOffset = {x:0,y:0}; renderActiveJobCard(); }
      else if (aj.dataset.aj === 'queue') openDrawer('queue');
      else if (aj.dataset.aj === 'dismiss' && id) { dismissedInlineIds.add(id); renderActiveJobCard(); }
      return;
    }
    const btn = e.target.closest('[data-qa]');
    if (!btn || !id) return;
    const j = state.jobs.get(id);
    if (!j) return;
    const a = btn.dataset.qa;
    if (a === 'cancel') cancelJob(id);
    else if (a === 'pause') pauseJob(id);
    else if (a === 'resume') resumeJob(id);
    else if (a === 'remove') { dismissedInlineIds.add(id); removeJob(id); }
    else if (a === 'retry') retryJob(id);
    else if (a === 'save') { saveFile(j); renderQueue(); }
    else if (a === 'preview') {
      const src = `${j.file_url}?inline=1`;
      openModal(j.title, j.kind === 'audio' ? `<audio src="${esc(src)}" controls autoplay></audio>` : `<video src="${esc(src)}" controls autoplay playsinline></video>`, { wide: true });
    }
  });
  const lfSlot = $('#activeJobSlot');
  let lfDrag = null;
  lfSlot?.addEventListener('pointerdown', e => {
    const grip=e.target.closest('.lf-grip');
    if(!grip || e.button!==0 || innerWidth<600) return;
    e.preventDefault(); lfDrag={id:e.pointerId,x:e.clientX,y:e.clientY,ox:liquidOffset.x,oy:liquidOffset.y};
    lfSlot.setPointerCapture(e.pointerId);
  });
  lfSlot?.addEventListener('pointermove',e=>{
    if(!lfDrag || lfDrag.id!==e.pointerId)return;
    liquidOffset={x:Math.max(-Math.max(0,innerWidth-lfSlot.offsetWidth-32),Math.min(0,lfDrag.ox+e.clientX-lfDrag.x)),y:Math.max(-Math.max(0,innerHeight-lfSlot.offsetHeight-40),Math.min(0,lfDrag.oy+e.clientY-lfDrag.y))};
    lfSlot.style.setProperty('--lf-x',liquidOffset.x+'px');lfSlot.style.setProperty('--lf-y',liquidOffset.y+'px');
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture'])lfSlot?.addEventListener(event,()=>{lfDrag=null;});
  window.addEventListener('resize',()=>{liquidOffset={x:0,y:0};if(lfSlot){lfSlot.style.setProperty('--lf-x','0px');lfSlot.style.setProperty('--lf-y','0px');}});
  document.addEventListener('mg:open-drawer', (e) => {
    const tab = e.detail;
    if (tab === 'queue' || tab === 'history' || tab === 'settings' || tab === 'collections') openDrawer(tab);
  });
  $('#settingsPanel').addEventListener('click', onSettingsClick);
  bindAccentCustom($('#settingsPanel'), renderSettings);
  bindThemePreview($('#settingsPanel'), 'stTheme');

  document.addEventListener('click', async (e) => {
    const c = e.target.closest('[data-copy]');
    if (!c) return;
    try { await navigator.clipboard.writeText(c.dataset.copy); toast(t('toast.copied'), 'ok'); } catch { toast(c.dataset.copy, 'info'); }
  });

  // paste anywhere on the page
  document.addEventListener('paste', (e) => {
    const tg = e.target;
    if (tg.closest && tg.closest('input, textarea, [contenteditable="true"]')) return;
    const text = (e.clipboardData || window.clipboardData)?.getData('text');
    const url = extractUrl(text);
    if (!url) return;
    e.preventDefault();
    setMode('single', false);
    input().value = url;
    updatePlatformBadge();
    if (state.settings.autoFetch) fetchInfo(url);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDrawer();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setMode('single'); input().select(); }
  });

  // drag & drop links
  let dragDepth = 0;
  const overlay = $('#dropOverlay');
  window.addEventListener('dragenter', (e) => {
    if (![...(e.dataTransfer?.types || [])].some((x) => x === 'text/uri-list' || x === 'text/plain')) return;
    dragDepth++;
    overlay.classList.remove('hidden');
  });
  window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) overlay.classList.add('hidden'); });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    overlay.classList.add('hidden');
    const text = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    const url = extractUrl(text);
    if (url) fetchInfo(url); else toast(t('err.invalidUrl'), 'err');
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      if (state.pollTimer) { clearTimeout(state.pollTimer); state.pollTimer = null; poll(); }
      checkClipboard();
    }
  });
  window.addEventListener('online', async () => {
    if (recoveryPending) await restoreJobs();
    if (state.pollTimer) { clearTimeout(state.pollTimer); state.pollTimer = null; }
    ensurePolling(); pumpPending();
  });
  window.addEventListener('mg:privacy', (event) => {
    if (event.detail?.history === false) { state.history = []; state.recent = []; renderHistory(); }
    if (event.detail?.recovery === false) {
      state.pending = []; state.uncertain = []; state.queuePaused = false; recoveryPending = false;
      clearTimeout(recoveryTimer); recoveryTimer = null;
      renderQueue(); updateBadge();
    }
    if (event.detail?.preferences === false) {
      state.settings = { ...DEFAULT_SETTINGS }; renderChips();
      state.collections = []; state.rules = []; state.scheduler = defaultScheduler();
      saveCollections(store, state.collections); saveRules(store, state.rules); saveScheduler(store, state.scheduler);
      if (state.info) renderInfo(state.info, true);
      if (!$('#collectionsPanel').classList.contains('hidden')) renderCollections();
      if (!$('#settingsPanel').classList.contains('hidden')) renderSettings();
    }
  });
  window.addEventListener('focus', checkClipboard);
}

/* ------------------------------------------------------------------ init */
function rerenderForLang() {
  renderHeroTitle();
  renderStatic();
  renderBatchCount();
  if (state.info) renderInfo(state.info, true);
  renderQueue();
  if (!$('#historyPanel').classList.contains('hidden')) renderHistory();
  if (!$('#collectionsPanel').classList.contains('hidden')) renderCollections();
  if (!$('#settingsPanel').classList.contains('hidden')) renderSettings();
}

async function init() {
  initChrome({ spa: true, onKey });
  // honour the language stored on this device (the server may have rendered another one)
  const stored = store.raw('lang');
  if (stored && stored !== ui.lang && STRINGS[stored]) { ui.lang = stored; document.documentElement.lang = stored; }
  $('#langLabel').textContent = langName(ui.lang);
  applyI18n();
  onLang(rerenderForLang);
  renderHeroTitle();
  renderStatic();
  renderBatchCount();
  bindEvents();
  startRotator();
  updatePlatformBadge();
  updateBadge();
  renderQueue();

  const bm = `javascript:(function(){window.open('${location.origin}/app?url='+encodeURIComponent(location.href),'_blank');})();`;
  $('#bookmarklet').setAttribute('href', bm);
  $('#bookmarklet').addEventListener('click', (e) => e.preventDefault());

  api('/api/config').then((c) => { state.config = c; }).catch(() => {});
  refreshHealth();
  restoreJobs().then(() => pumpPending());
  checkClipboard();

  // share target / deep link: /?url=...  or  ?text=... (Android share sheet)
  const params = new URLSearchParams(location.search);
  const openTab = params.get('open');
  if (openTab === 'downloads' || openTab === 'history' || openTab === 'settings' || openTab === 'collections') {
    params.delete('open');
    history.replaceState({}, '', location.pathname + (params.toString() ? '?' + params : ''));
    openDrawer(openTab === 'downloads' ? 'queue' : openTab);
  }
  const shared = params.get('url') || params.get('text') || params.get('title');
  if (shared) {
    const url = extractUrl(shared);
    params.delete('url'); params.delete('text'); params.delete('title');
    history.replaceState({}, '', location.pathname + (params.toString() ? '?' + params : ''));
    if (url) fetchInfo(url);
  }
}

init();

// Library selection also refreshes the settings drawer's active state/live strip.
document.addEventListener('mg:appearance', () => {
  const panel = $('#settingsPanel');
  if (panel && !panel.classList.contains('hidden')) renderSettings();
});
