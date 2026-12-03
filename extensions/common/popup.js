// MediaGrab extension popup — shared by Chrome (MV3) and Firefox (MV3).
// Uses only activeTab + storage: the popup never reads browsing history, never
// injects a content script and never talks to a third-party server.
(() => {
  const ext = globalThis.browser || globalThis.chrome;
  const FALLBACK = window.MG_DEFAULT_BASE || 'https://mediagrab.example';
  const $ = (id) => document.getElementById(id);

  const PLATFORMS = [
    ['youtube', /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i],
    ['facebook', /(^|\.)(facebook\.com|fb\.watch|fb\.me)$/i],
    ['instagram', /(^|\.)(instagram\.com|instagr\.am)$/i],
    ['x', /(^|\.)(twitter\.com|x\.com|t\.co)$/i],
    ['tiktok', /(^|\.)(tiktok\.com)$/i],
    ['vimeo', /(^|\.)(vimeo\.com)$/i],
    ['reddit', /(^|\.)(reddit\.com|redd\.it)$/i],
  ];

  // Firefox exposes promise-based `browser.*`; Chrome uses callbacks. Never pass a callback to a
  // Firefox API — it is not an optional argument there, so the wrapper branches on the namespace.
  const isFirefox = !!globalThis.browser;
  const call = (obj, method, ...args) => {
    if (isFirefox) {
      try { return Promise.resolve(obj[method](...args)); } catch (e) { return Promise.reject(e); }
    }
    return new Promise((resolve, reject) => {
      try {
        obj[method](...args, (res) => {
          const err = ext.runtime && ext.runtime.lastError;
          if (err) reject(new Error(err.message)); else resolve(res);
        });
      } catch (e) { reject(e); }
    });
  };

  const platformOf = (url) => {
    try {
      const host = new URL(url).hostname;
      const hit = PLATFORMS.find(([, re]) => re.test(host));
      return hit ? hit[0] : 'other';
    } catch { return null; }
  };

  const cleanBase = (value) => {
    let base = String(value || '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\/[^\s/]+/i.test(base)) return '';
    return base;
  };

  async function getBase() {
    try {
      const r = await call(ext.storage.local, 'get', { base: '' });
      return cleanBase(r && r.base) || cleanBase(FALLBACK) || '';
    } catch { return cleanBase(FALLBACK) || ''; }
  }

  function setStatus(text, level = '') {
    $('statusText').textContent = text;
    $('status').className = `status${level ? ' ' + level : ''}`;
  }

  const state = { url: '', base: '', quality: 'best', canGo: false };

  function refreshGo() {
    $('go').disabled = !(state.canGo && state.url && state.base);
  }

  function platformLabel(p) {
    return { youtube: 'YouTube', facebook: 'Facebook', instagram: 'Instagram', x: 'X / Twitter',
             tiktok: 'TikTok', vimeo: 'Vimeo', reddit: 'Reddit', other: 'Web page' }[p] || 'Web page';
  }

  function openInMediaGrab() {
    if (!state.canGo || !state.url || !state.base) return;
    const params = new URLSearchParams({ url: state.url, source: 'extension' });
    if (state.quality) params.set('quality', state.quality);
    const target = `${state.base}/app?${params.toString()}`;
    if (ext.tabs && ext.tabs.create) call(ext.tabs, 'create', { url: target }).catch(() => window.open(target, '_blank'));
    else window.open(target, '_blank');
    window.close();
  }

  async function init() {
    try {
      const manifest = ext.runtime.getManifest();
      $('ver').textContent = 'v' + manifest.version;
    } catch { /* ignore */ }

    state.base = await getBase();
    $('siteLink').href = state.base || '#';
    $('base').value = state.base;
    if (!state.base) setStatus('Add your MediaGrab address in Settings.', 'warn');

    let tab = null;
    try {
      const tabs = await call(ext.tabs, 'query', { active: true, currentWindow: true });
      tab = Array.isArray(tabs) ? tabs[0] : null;
    } catch { /* no tabs permission */ }

    const url = tab && tab.url;
    if (!url || !/^https?:/i.test(url)) {
      $('url').value = url || '';
      $('platform').textContent = 'Unavailable';
      setStatus('This page cannot be sent to MediaGrab. Open a video, photo or post page first.', 'err');
      state.canGo = false;
      refreshGo();
      return;
    }

    state.url = url;
    $('url').value = url;
    const p = platformOf(url);
    $('platform').textContent = platformLabel(p);
    state.canGo = true;
    setStatus('Ready — pick a quality, then download.', '');
    refreshGo();
  }

  $('go').addEventListener('click', openInMediaGrab);
  $('quality').addEventListener('change', (e) => { state.quality = e.target.value; });

  $('copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(state.url || $('url').value);
      setStatus('Link copied.', '');
    } catch {
      $('url').select();
      document.execCommand && document.execCommand('copy');
      setStatus('Link selected — press Ctrl/Cmd + C.', 'warn');
    }
  });

  $('settingsBtn').addEventListener('click', () => {
    $('settings').classList.toggle('hidden');
    if (!$('settings').classList.contains('hidden')) $('base').focus();
  });

  $('saveBase').addEventListener('click', async () => {
    const base = cleanBase($('base').value);
    if (!base) { setStatus('Enter a full address starting with https://', 'err'); $('base').focus(); return; }
    await call(ext.storage.local, 'set', { base });
    state.base = base;
    $('siteLink').href = base;
    setStatus('Saved. You can download now.', '');
    refreshGo();
  });

  $('resetBase').addEventListener('click', async () => {
    await call(ext.storage.local, 'set', { base: '' });
    state.base = cleanBase(FALLBACK) || '';
    $('base').value = state.base;
    $('siteLink').href = state.base || '#';
    setStatus('Reset to the address this extension was downloaded from.', '');
    refreshGo();
  });

  $('base').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('saveBase').click(); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('go').disabled && e.target.tagName !== 'INPUT') openInMediaGrab(); });

  init();
})();
