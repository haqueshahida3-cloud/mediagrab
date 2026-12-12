/* MediaGrab 3.0 — Download Dashboard (isolated enhancement layer, no framework/build step).
   All numbers come from real data: the existing /api/jobs endpoint + this device's download
   records (localStorage). Nothing is simulated. Polling pauses while the tab is hidden. */
(() => {
  const isHome = document.body.dataset.page === 'home';
  if (document.getElementById('mgDashAddon')) return;
  const $ = (s, r = document) => r.querySelector(s);
  const store = (k, d) => { try { return JSON.parse(localStorage.getItem('mg.' + k)) ?? d; } catch { return d; } };
  const setStore = (k, v) => { try { localStorage.setItem('mg.' + k, JSON.stringify(v)); } catch {} };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduced = () => document.documentElement.dataset.motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fmtBytes = n => { n = Number(n) || 0; if (n < 1) return '0 B'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; } return `${n.toFixed(i ? 1 : 0)} ${u[i]}`; };
  const fmtSpeed = n => n ? `${fmtBytes(n)}/s` : '—';

  /* ------------------------------------------------ i18n (EN / BN) */
  const L = {
    en: {
      eyebrow: 'DOWNLOAD DASHBOARD', title: 'Download Dashboard', sub: 'Track your downloads in real-time.',
      refresh: 'Refresh', customize: 'Customize', live: 'Live',
      active: 'Active downloads', activeD: 'Downloaded now', queue: 'In queue', queueD: 'Waiting to start',
      completed: 'Completed', completedD: 'Recently finished', failed: 'Failed', failedD: 'Needs attention',
      files: 'Total downloaded files', filesD: 'saved download records', bytes: 'Data downloaded', bytesD: 'Estimated from available records',
      speed: 'Download speed', speedD: 'Live transfer rate', speedIdle: 'Start a download to see transfer speed.', activity: 'Recent activity', activityD: 'Latest download events',
      openHistory: 'Open history', noActivity: 'No activity yet', noActivityD: 'Paste a media link to start your first download.',
      noActive: 'No active downloads', noActiveD: 'Queued items will appear here.', downloads: 'Downloads',
      settings: 'Dashboard settings', settingsD: 'Customize cards, colors and optional sound feedback.',
      accent: 'Accent color', sound: 'Sound effects', mobileNav: 'Show mobile navigation',
      cmdPlaceholder: 'Search commands… (Esc to close)', noCmds: 'No commands found',
      cmdFocus: 'Focus link box', cmdFocusD: 'Jump to download input', cmdOpen: 'Open downloads', cmdOpenD: 'Show download queue',
      cmdTools: 'Open tools', cmdToolsD: 'Browse Media Tools', cmdOpenApp: 'Open Downloader', cmdOpenAppD: 'Paste and fetch media', cmdPlatforms: 'Browse platforms', cmdPlatformsD: 'See every supported site', cmdSettings: 'Dashboard settings', cmdSettingsD: 'Customize dashboard',
      cmdRefresh: 'Refresh dashboard', cmdRefreshD: 'Update live statistics', cmdMini: 'Toggle mini downloads', cmdMiniD: 'Show/hide floating panel',
      navDash: 'Dashboard', navGrab: 'Grab', navTools: 'Tools', navDownloads: 'Downloads',
      justNow: 'just now', mAgo: 'm ago', hAgo: 'h ago', dAgo: 'd ago', linkOpened: 'Link opened', downloaded: 'Downloaded', failedT: 'Failed', media: 'Media', activityW: 'Activity',
    },
    bn: {
      speedIdle: 'ডাউনলোড শুরু হলে এখানে গতি দেখা যাবে।',
      eyebrow: 'ডাউনলোড ড্যাশবোর্ড', title: 'ডাউনলোড ড্যাশবোর্ড', sub: 'আপনার ডাউনলোড লাইভ ট্র্যাক করুন।',
      refresh: 'রিফ্রেশ', customize: 'কাস্টমাইজ', live: 'লাইভ',
      active: 'সক্রিয় ডাউনলোড', activeD: 'এখন চলছে', queue: 'সারিতে আছে', queueD: 'শুরুর অপেক্ষায়',
      completed: 'সম্পন্ন', completedD: 'সম্প্রতি শেষ হয়েছে', failed: 'ব্যর্থ', failedD: 'মনোযোগ প্রয়োজন',
      files: 'মোট ডাউনলোড ফাইল', filesD: 'টি ডাউনলোড রেকর্ড', bytes: 'ডাউনলোড করা ডেটা', bytesD: 'উপলব্ধ রেকর্ড থেকে অনুমান',
      speed: 'ডাউনলোড গতি', speedD: 'লাইভ ট্রান্সফার রেট', activity: 'সাম্প্রতিক অ্যাক্টিভিটি', activityD: 'সর্বশেষ ডাউনলোড ইভেন্ট',
      openHistory: 'হিস্ট্রি খুলুন', noActivity: 'এখনো কোনো অ্যাক্টিভিটি নেই', noActivityD: 'প্রথম ডাউনলোড শুরু করতে একটি মিডিয়া লিংক পেস্ট করুন।',
      noActive: 'কোনো সক্রিয় ডাউনলোড নেই', noActiveD: 'সারিতে থাকা আইটেম এখানে দেখাবে।', downloads: 'ডাউনলোড',
      settings: 'ড্যাশবোর্ড সেটিংস', settingsD: 'কার্ড, রং ও ঐচ্ছিক সাউন্ড কাস্টমাইজ করুন।',
      accent: 'অ্যাকসেন্ট রং', sound: 'সাউন্ড ইফেক্ট', mobileNav: 'মোবাইল নেভিগেশন দেখান',
      cmdPlaceholder: 'কমান্ড খুঁজুন… (Esc দিয়ে বন্ধ)', noCmds: 'কোনো কমান্ড পাওয়া যায়নি',
      cmdFocus: 'লিংক বক্সে যান', cmdFocusD: 'ডাউনলোড ইনপুটে যান', cmdOpen: 'ডাউনলোড খুলুন', cmdOpenD: 'ডাউনলোড সারি দেখুন',
      cmdTools: 'টুলস খুলুন', cmdToolsD: 'মিডিয়া টুলস দেখুন', cmdOpenApp: 'ডাউনলোডার খুলুন', cmdOpenAppD: 'মিডিয়া লিংক পেস্ট করে ফেচ করুন', cmdPlatforms: 'প্ল্যাটফর্ম দেখুন', cmdPlatformsD: 'সমর্থিত সব সাইট এক জায়গায়', cmdSettings: 'ড্যাশবোর্ড সেটিংস', cmdSettingsD: 'ড্যাশবোর্ড কাস্টমাইজ',
      cmdRefresh: 'ড্যাশবোর্ড রিফ্রেশ', cmdRefreshD: 'লাইভ পরিসংখ্যান হালনাগাদ', cmdMini: 'মিনি ডাউনলোড টগল', cmdMiniD: 'ভাসমান প্যানেল দেখান/লুকান',
      navDash: 'ড্যাশবোর্ড', navGrab: 'গ্র্যাব', navTools: 'টুলস', navDownloads: 'ডাউনলোড',
      justNow: 'এইমাত্র', mAgo: ' মি আগে', hAgo: ' ঘ আগে', dAgo: ' দি আগে', linkOpened: 'লিংক খোলা হয়েছে', downloaded: 'ডাউনলোড', failedT: 'ব্যর্থ', media: 'মিডিয়া', activityW: 'অ্যাক্টিভিটি',
    },
  };
  const lang = () => (document.documentElement.lang === 'bn' ? 'bn' : 'en');
  const t = k => L[lang()][k] || L.en[k] || k;
  const bnDigits = s => String(s).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
  const loc = s => (lang() === 'bn' ? bnDigits(s) : String(s));
  const timeAgo = ts => { const s = Math.max(0, (Date.now() - (Number(ts) || Date.now())) / 1000); if (s < 60) return t('justNow'); if (s < 3600) return loc(Math.floor(s / 60)) + t('mAgo'); if (s < 86400) return loc(Math.floor(s / 3600)) + t('hAgo'); return loc(Math.floor(s / 86400)) + t('dAgo'); };
  const platformColor = p => ({ youtube: '#ff4545', instagram: '#d9469f', facebook: '#3684ff', tiktok: '#26d4cf', twitter: '#76a9ff', x: '#76a9ff', reddit: '#ff7046', soundcloud: '#ff8a24' }[(String(p || '').toLowerCase().replace(/[^a-z]/g, ''))] || '#a855f7');

  /* ------------------------------------------------ tiny inline icons */
  const IC = {
    activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    check: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
    alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
    database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
    sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    tool: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
    inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  };
  const ic = (n, cls = '') => `<svg class="mgda-svg ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n] || IC.activity}</svg>`;

  /* ------------------------------------------------ shared command palette (all pages; powers Ctrl+K / top search) */
  const homeActions = {};
  const palette = document.createElement('div'); palette.id = 'mgdaPalette'; palette.className = 'mgda-palette hidden'; palette.setAttribute('role', 'dialog'); palette.setAttribute('aria-modal', 'true'); palette.setAttribute('aria-label', document.documentElement.lang === 'bn' ? 'পেজ ও কমান্ড খুঁজুন' : 'Search pages and commands');
  palette.innerHTML = `<div class="mgda-palette-box"><input id="mgdaCmdInput" autocomplete="off" aria-label="Command search"><div id="mgdaCmdList"></div></div>`;
  document.body.append(palette);
  const commands = [
    ['cmdOpenApp', 'cmdOpenAppD', () => { if (document.querySelector('#urlInput')) document.querySelector('#urlInput').focus(); else location.href = '/app'; }],
    ['cmdOpen', 'cmdOpenD', () => { const btn = document.querySelector('#queueBtn'); btn ? btn.click() : (location.href = '/app'); }],
    ['cmdTools', 'cmdToolsD', () => { location.href = '/tools'; }],
    ['cmdPlatforms', 'cmdPlatformsD', () => { location.href = '/platforms'; }],
    ['cmdFocus', 'cmdFocusD', () => { if (document.querySelector('#urlInput')) document.querySelector('#urlInput').focus(); else location.href = '/app'; }],
    ...(isHome ? [
      ['cmdSettings', 'cmdSettingsD', () => homeActions.openSettings?.()],
      ['cmdRefresh', 'cmdRefreshD', () => homeActions.refresh?.()],
      ['cmdMini', 'cmdMiniD', () => homeActions.toggleMini?.()],
    ] : []),
  ];
  let paletteReturnFocus = null;
  function closePalette(restore = true) {
    palette.classList.add('hidden');
    document.getElementById('globalSearchBtn')?.setAttribute('aria-expanded', 'false');
    if (restore && paletteReturnFocus?.isConnected) paletteReturnFocus.focus();
  }
  function openPalette() { paletteReturnFocus = document.activeElement; palette.classList.remove('hidden'); document.getElementById('globalSearchBtn')?.setAttribute('aria-expanded', 'true'); const input = document.getElementById('mgdaCmdInput'); input.value = ''; input.placeholder = t('cmdPlaceholder'); drawCommands(''); input.focus(); }
  function drawCommands(q) {
    const list = document.getElementById('mgdaCmdList');
    const items = commands.filter(c => (t(c[0]) + ' ' + t(c[1])).toLowerCase().includes(q.toLowerCase()));
    list.innerHTML = items.map((c, i) => `<button class="mgda-command" data-command="${i}" type="button"><b>${esc(t(c[0]))}</b><small>${esc(t(c[1]))}</small></button>`).join('') || `<p class="mgda-empty">${esc(t('noCmds'))}</p>`;
    list.querySelectorAll('[data-command]').forEach(b => b.onclick = () => { const c = items[+b.dataset.command]; closePalette(); c[2](); });
  }
  document.getElementById('mgdaCmdInput').addEventListener('input', e => drawCommands(e.target.value));
  palette.addEventListener('click', e => { if (e.target === palette) closePalette(); });
  document.getElementById('globalSearchBtn')?.addEventListener('click', openPalette);
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
    if (e.key === 'Escape' && !palette.classList.contains('hidden')) { e.preventDefault(); closePalette(); }
    if (palette.classList.contains('hidden')) return;
    if (e.key === 'Tab') {
      const items = [...palette.querySelectorAll('input, button')];
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); document.querySelector('#mgdaCmdList button')?.focus(); }
    if (e.key === 'Enter' && document.activeElement === document.getElementById('mgdaCmdInput')) document.querySelector('#mgdaCmdList button')?.click();
  });
  if (!isHome) return;

  /* ------------------------------------------------ markup */
  const root = document.createElement('section'); root.id = 'mgDashAddon'; root.className = 'mgda container';
  root.setAttribute('aria-labelledby', 'mgdaTitle');
  const card = (key, icon, tone) => `<article class="mgda-card" data-card="${key}" data-tone="${tone}"><span class="mgda-ic">${ic(icon)}</span><small data-l="${key}"></small><strong id="mgda${key[0].toUpperCase() + key.slice(1)}">0</strong><span class="mgda-card-sub" data-l="${key}D"></span></article>`;
  root.innerHTML = `
  <div class="mgda-head">
    <div><h2 id="mgdaTitle" data-l="title"></h2><p data-l="sub"></p></div>
    <div class="mgda-actions">
      <span class="mgda-live"><span></span><span data-l="live"></span></span>
      <button class="mgda-btn" id="mgdaRefresh" type="button" aria-label="Refresh">${ic('refresh')}<span data-l="refresh"></span></button>
      <button class="mgda-btn" id="mgdaCustomize" type="button">${ic('sliders')}<span data-l="customize"></span></button>
    </div>
  </div>
  <div class="mgda-grid" id="mgdaCards">
    ${card('active', 'activity', 'info')}${card('queue', 'clock', 'warn')}${card('completed', 'check', 'ok')}
    ${card('failed', 'alert', 'err')}
    <article class="mgda-card mgda-card-bytes" data-card="bytes" data-tone="a2"><span class="mgda-ic">${ic('database')}</span><small data-l="bytes"></small><strong id="mgdaBytes">0</strong><span class="mgda-card-sub mgda-files-line"><b id="mgdaFilesMini">0</b> <span data-l="filesD"></span></span></article>
  </div>
  <div class="mgda-panels">
    <article class="mgda-panel" data-panel="speed">
      <div class="mgda-panel-head"><div><b data-l="speed"></b><small data-l="speedD"></small></div><strong id="mgdaSpeed">—</strong></div>
      <div class="mgda-chart"><canvas id="mgdaGraph" height="110" aria-label="Download speed graph" role="img"></canvas><span class="mgda-chart-empty" id="mgdaGraphEmpty" data-l="speedIdle"></span></div>
    </article>
    <article class="mgda-panel" data-panel="activity">
      <div class="mgda-panel-head"><div><b data-l="activity"></b><small data-l="activityD"></small></div><button class="mgda-link" id="mgdaHistory" type="button" data-l="openHistory"></button></div>
      <div id="mgdaActivity" class="mgda-activity"></div>
    </article>
  </div>`;
  const result = $('#result'); const hero = $('.hero');
  if (result) result.after(root); else if (hero) hero.after(root); else $('#main')?.prepend(root);

  const recentPanel = document.createElement('div'); recentPanel.id = 'mgdaMini'; recentPanel.className = 'mgda-mini';
  recentPanel.innerHTML = `<button id="mgdaMiniToggle" class="mgda-mini-toggle" type="button">${ic('download')}<span data-l="downloads"></span><b id="mgdaMiniCount">0</b></button><div id="mgdaMiniBody" class="mgda-mini-body"></div>`;
  document.body.append(recentPanel);

  const modal = document.createElement('div'); modal.id = 'mgdaSettings'; modal.className = 'mgda-settings hidden';
  modal.innerHTML = `<div class="mgda-settings-box"><div class="mgda-panel-head"><b data-l="settings"></b><button id="mgdaSettingsClose" class="mgda-btn" type="button" aria-label="Close">✕</button></div><p data-l="settingsD"></p><div id="mgdaSettingsOptions"></div><label class="mgda-setting-row"><span data-l="accent"></span><input type="color" id="mgdaAccent" value="#a855f7"></label><label class="mgda-setting-row"><span data-l="sound"></span><input type="checkbox" id="mgdaSound"></label><label class="mgda-setting-row"><span data-l="mobileNav"></span><input type="checkbox" id="mgdaMobileNav" checked></label></div>`;
  document.body.append(modal);

  /* ------------------------------------------------ settings */
  const settings = Object.assign({ hiddenCards: [], accent: '#a855f7', sounds: false, mobileNav: true }, store('mgda-settings', {}));
  const cardKeys = ['active', 'queue', 'completed', 'failed', 'bytes'];
  const options = $('#mgdaSettingsOptions');
  function renderOptions() { options.innerHTML = cardKeys.map(k => `<label class="mgda-setting-row"><span data-l="${k}"></span><input type="checkbox" data-card-toggle="${k}" ${settings.hiddenCards.includes(k) ? '' : 'checked'}></label>`).join(''); applyL(options); }
  function applySettings() {
    root.querySelectorAll('[data-card]').forEach(el => el.classList.toggle('mgda-hidden-card', settings.hiddenCards.includes(el.dataset.card)));
    document.documentElement.style.setProperty('--mgda-accent', settings.accent);
    if (settings.mobileNav) buildMobileNav(); else $('#mgdaBottomNav')?.remove();
  }
  $('#mgdaAccent').value = settings.accent || '#a855f7';
  $('#mgdaSound').checked = !!settings.sounds; $('#mgdaMobileNav').checked = settings.mobileNav !== false;
  options.addEventListener('change', e => { const k = e.target.dataset.cardToggle; if (!k) return; settings.hiddenCards = settings.hiddenCards.filter(x => x !== k); if (!e.target.checked) settings.hiddenCards.push(k); setStore('mgda-settings', settings); applySettings(); });
  $('#mgdaAccent').addEventListener('input', e => { settings.accent = e.target.value; setStore('mgda-settings', settings); applySettings(); });
  $('#mgdaSound').addEventListener('change', e => { settings.sounds = e.target.checked; setStore('mgda-settings', settings); });
  $('#mgdaMobileNav').addEventListener('change', e => { settings.mobileNav = e.target.checked; setStore('mgda-settings', settings); applySettings(); });
  homeActions.openSettings = () => modal.classList.remove('hidden');
  $('#mgdaCustomize').onclick = homeActions.openSettings;
  $('#mgdaSettingsClose').onclick = () => modal.classList.add('hidden');
  modal.addEventListener('click', e => { if (e.target === modal) modal.classList.add('hidden'); });

  function buildMobileNav() {
    if ($('#mgdaBottomNav')) return;
    const nav = document.createElement('nav'); nav.id = 'mgdaBottomNav';
    nav.innerHTML = `<a href="#mgDashAddon">${ic('grid')}<span data-l="navDash"></span></a><a href="#urlForm">${ic('download')}<span data-l="navGrab"></span></a><a href="/tools">${ic('tool')}<span data-l="navTools"></span></a><button id="mgdaNavDownloads" type="button">${ic('inbox')}<span data-l="navDownloads"></span></button>`;
    document.body.append(nav); applyL(nav);
    $('#mgdaNavDownloads').onclick = () => $('#queueBtn')?.click();
  }

  /* ------------------------------------------------ animated counters */
  const counters = new Map();
  function setNum(el, target, fmt) {
    const prev = counters.get(el) ?? 0;
    counters.set(el, target);
    const render = v => { el.textContent = fmt ? fmt(v) : loc(Math.round(v)); };
    if (reduced() || prev === target || Math.abs(target - prev) < 1) { render(target); return; }
    const start = performance.now(), dur = 550;
    const step = now => {
      const p = Math.min(1, (now - start) / dur), e = 1 - Math.pow(1 - p, 3);
      render(prev + (target - prev) * e);
      if (p < 1 && counters.get(el) === target) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ------------------------------------------------ data refresh (real data only) */
  const activeStatuses = new Set(['queued', 'preparing', 'downloading', 'processing']);
  let speedSamples = [], lastJobs = [];
  async function refresh() {
    const metas = store('jobs', {}); const ids = Object.keys(metas); let jobs = [];
    if (ids.length) { try { const res = await fetch('/api/jobs?ids=' + encodeURIComponent(ids.join(',')), { cache: 'no-store' }); if (res.ok) { const data = await res.json(); jobs = data.jobs || []; } } catch {} }
    const active = jobs.filter(j => activeStatuses.has(j.status));
    const queued = jobs.filter(j => j.status === 'queued' || j.status === 'paused');
    const done = jobs.filter(j => j.status === 'finished');
    const failed = jobs.filter(j => j.status === 'error' || j.status === 'cancelled');
    const recent = store('recent', []); const hist = store('history', []);
    const totalFiles = recent.length || done.length;
    const totalBytes = recent.reduce((s, r) => s + (Number(r.size) || 0), 0) || done.reduce((s, j) => s + (Number(j.filesize) || 0), 0);
    const speed = active.reduce((s, j) => s + (Number(j.speed) || 0), 0);
    speedSamples.push(speed); if (speedSamples.length > 32) speedSamples.shift();
    setNum($('#mgdaActive'), active.length); setNum($('#mgdaQueue'), queued.length);
    setNum($('#mgdaCompleted'), done.length); setNum($('#mgdaFailed'), failed.length);
    const filesMini = $('#mgdaFilesMini'); if (filesMini) filesMini.textContent = loc(totalFiles);
    setNum($('#mgdaBytes'), totalBytes, v => loc(fmtBytes(v)));
    $('#mgdaSpeed').textContent = speed ? loc(fmtSpeed(speed)) : '—';
    renderGraph(); renderActivity(recent, hist, jobs); renderMini(active, queued); lastJobs = jobs;
  }

  /* ------------------------------------------------ gradient speed chart */
  function renderGraph() {
    const c = $('#mgdaGraph'); if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth || 320, h = c.clientHeight || 172;
    c.width = w * dpr; c.height = h * dpr;
    const ctx = c.getContext('2d'); if (!ctx) return; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--mgda-accent').trim() || '#a855f7';
    // faint grid
    ctx.strokeStyle = 'rgba(148,120,160,.12)'; ctx.lineWidth = 1;
    for (let g = 1; g <= 3; g++) { const y = (h / 4) * g; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    const idle = !speedSamples.some(v => v > 0);
    $('#mgdaGraphEmpty').hidden = !idle;
    if (idle) return;
    const max = Math.max(...speedSamples, 1) * 1.15;
    const pts = speedSamples.map((v, i) => [i * (w / Math.max(1, speedSamples.length - 1)), h - 8 - (Math.min(1, v / max) * (h - 18))]);
    if (pts.length < 2) pts.unshift([0, h - 8]);
    // area
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, accent + '55'); grad.addColorStop(1, accent + '00');
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2); }
    ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fillStyle = grad; ctx.fill();
    // line
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2); }
    ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.stroke();
    // live dot
    const [lx, ly] = pts[pts.length - 1];
    ctx.beginPath(); ctx.fillStyle = accent; ctx.arc(lx - 1, ly, 3, 0, Math.PI * 2); ctx.fill();
  }

  /* ------------------------------------------------ activity timeline */
  function renderActivity(recent, history, jobs) {
    const activeJobs = jobs.filter(j => activeStatuses.has(j.status));
    const rows = [
      ...activeJobs.map(j => ({ title: j.title || j.platform, platform: j.platform, ts: (j.created || 0) * 1000, detail: `${j.status} · ${loc(Math.round(j.progress || 0))}%`, ok: true, progress: j.progress, thumb: j.thumbnail })),
      ...recent.map(r => ({ title: r.filename || r.title, platform: r.platform, ts: r.ts, detail: r.size ? fmtBytes(r.size) : (r.label || t('downloaded')), ok: true, thumb: r.thumb })),
      ...jobs.filter(j => j.status === 'error' || j.status === 'cancelled').map(j => ({ title: j.title || j.url, platform: j.platform, ts: (j.created || 0) * 1000, detail: j.error || t('failedT'), ok: false })),
      ...history.slice(0, 8).map(h => ({ title: h.title, platform: h.platform, ts: h.ts, detail: t('linkOpened'), ok: true, thumb: h.thumb })),
    ].sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 8);
    $('#mgdaActivity').innerHTML = rows.length
      ? `<div class="mgda-timeline">${rows.map(r => `<div class="mgda-activity-row${r.ok ? '' : ' is-err'}${r.progress != null ? ' is-live' : ''}">${r.thumb ? `<span class="mgda-thumb"><span class="mgda-dot" style="--platform:${platformColor(r.platform)}"></span><img src="${esc(r.thumb)}" alt="" loading="lazy" data-fallback></span>` : `<span class="mgda-dot" style="--platform:${platformColor(r.platform)}"></span>`}<div class="mgda-activity-body"><b>${esc(r.title || t('media'))}</b><small>${esc(r.platform || t('media'))} · ${esc(r.detail || t('activityW'))}</small>${r.progress != null ? `<span class="mgda-row-progress"><i style="width:${Math.max(0, Math.min(100, r.progress || 0))}%"></i></span>` : ''}</div><time>${esc(timeAgo(r.ts))}</time></div>`).join('')}</div>`
      : `<div class="mgda-empty-illustration">${ic('activity')}<b>${esc(t('noActivity'))}</b><small>${esc(t('noActivityD'))}</small></div>`;
  }
  function renderMini(a, q) {
    const count = a.length + q.length;
    $('#mgdaMiniCount').textContent = loc(count);
    const body = $('#mgdaMiniBody');
    body.innerHTML = count
      ? [...a, ...q].slice(0, 4).map(j => `<div class="mgda-mini-row"><b>${esc(j.title || j.platform || t('downloads'))}</b><small>${esc(j.status)} · ${loc(Math.round(j.progress || 0))}%</small><div class="mgda-progress"><i style="width:${Math.max(0, Math.min(100, j.progress || 0))}%"></i></div></div>`).join('')
      : `<div class="mgda-empty-illustration">${ic('download')}<b>${esc(t('noActive'))}</b><small>${esc(t('noActiveD'))}</small></div>`;
    recentPanel.classList.toggle('has-active', count > 0);
  }
  homeActions.toggleMini = () => recentPanel.classList.toggle('open');
  $('#mgdaMiniToggle').onclick = homeActions.toggleMini;
  homeActions.refresh = refresh;
  $('#mgdaRefresh').onclick = refresh;
  $('#mgdaHistory').onclick = () => { $('#queueBtn')?.click(); setTimeout(() => document.querySelector('[data-dtab=history]')?.click(), 120); };

  /* ------------------------------------------------ drag & drop onto the search box */
  const input = $('#urlInput'); const dropZone = $('.search-wrap');
  if (dropZone) {
    dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('mgda-drag'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('mgda-drag'));
    dropZone.addEventListener('drop', e => { e.preventDefault(); dropZone.classList.remove('mgda-drag'); const text = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain'); if (text && input) { input.value = text.trim(); input.dispatchEvent(new Event('input', { bubbles: true })); input.focus(); } });
  }

  /* ------------------------------------------------ optional sound feedback */
  document.addEventListener('click', () => {
    if (!settings.sounds) return;
    try { const ac = new (window.AudioContext || window.webkitAudioContext)(); const o = ac.createOscillator(), g = ac.createGain(); o.connect(g); g.connect(ac.destination); o.frequency.value = 650; g.gain.value = .015; o.start(); o.stop(ac.currentTime + .035); o.onended = () => ac.close(); } catch {}
  });

  /* ------------------------------------------------ language labels */
  function applyL(scope = document) { scope.querySelectorAll('[data-l]').forEach(el => { el.textContent = t(el.dataset.l); }); }
  applyL(); renderOptions();
  new MutationObserver(() => { applyL(); renderOptions(); refresh(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

  /* ------------------------------------------------ lifecycle */
  applySettings(); refresh();
  let timer = setInterval(() => { if (!document.hidden) refresh(); }, 2000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  window.addEventListener('storage', e => { if (e.key?.startsWith('mg.')) refresh(); });
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(renderGraph, 200); }, { passive: true });
})();
