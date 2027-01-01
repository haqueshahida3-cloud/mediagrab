/* MediaGrab service worker — offline app shell, stale-while-revalidate assets. API calls always hit the network. */
const V = '__VERSION__';
const CACHE = `mg-${V}-v523-stability1-previewglass1-qualityglass2-connectors1-progress1-transfer1-sidebarfrost1-chips2-v610-frost611-adaptive1-menuicons2-v611polish1-flowqa1-v622collections1-v630workspace1-v640workspace1-v650studio1-v660finalmajor1-v700unified1-v800redesign1-v900professional1-v911privacy1-five-platforms1-glassstudio1`;
const SHELL = [`/static/css/glass-studio.css?v=${V}-studio1`,'/static/js/download-progress.js','/static/js/reliability.js','/static/js/advanced-workspace.js','/static/js/collection-controls.js','/static/js/queue-recovery.js','/static/js/smart-collections.js','/static/js/batch-scheduler.js','/static/js/virtual-list.js','/static/js/dedupe.js','/static/js/workspace-tools.js','/static/js/advanced-menu.js',`/static/js/screenshot-hint.js?v=${V}-privacy1`,'/static/js/captions.js',`/static/css/v660-release.css?v=${V}-finalmajor1`,`/static/css/v800-redesign.css?v=${V}-global1`,`/static/css/v900-professional.css?v=${V}-professional1`,'/static/fonts/poppins/poppins-latin-400-normal.woff2','/static/fonts/poppins/poppins-latin-500-normal.woff2','/static/fonts/poppins/poppins-latin-600-normal.woff2','/static/fonts/poppins/poppins-latin-700-normal.woff2','/static/fonts/poppins/poppins-latin-800-normal.woff2',`/static/css/homepage-polish.css?v=${V}-home4`, `/static/css/readability.css?v=${V}-help1`, `/static/css/appearance.css?v=${V}-library1`, "/static/js/appearance-data.js", `/static/js/transitions.js?v=${V}-motion2`, `/static/css/v5.css?v=${V}`, `/static/css/glass-511.css?v=${V}-motion2`, `/static/js/privacy.js?v=${V}`, '/app', '/tools', '/offline', `/static/css/style.css?v=${V}`, `/static/js/boot.js?v=${V}`, `/static/js/app.js?v=${V}`,
  `/static/js/page.js?v=${V}`, `/static/js/tools.js?v=${V}`, '/static/js/core.js', '/static/js/i18n.js', '/static/js/i18n-v2.js',
  '/static/js/icons.js', '/static/js/zip.js', '/static/js/exif.js',
  '/static/js/i18n-langs.js', '/static/js/liquid.js', `/static/js/feedback.js?v=${V}`,
  `/static/css/dashboard-addon.css?v=${V}`, `/static/css/mediagrab-ux-upgrade.css?v=${V}`, `/static/css/button-effects.css?v=${V}`,
  `/static/js/dashboard-addon.js?v=${V}`, `/static/js/mediagrab-ux-upgrade.js?v=${V}`, `/static/js/button-effects.js?v=${V}`,
  '/static/css/account-card.css', '/static/fonts/inter-latin-400-800.woff2', '/static/fonts/outfit-latin-wght-normal.woff2', '/static/fonts/hind-bengali-400.woff2', '/static/fonts/hind-bengali-600.woff2',
  '/static/icons/favicon.svg', '/static/icons/icon-192.png', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' }))))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('mg-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) return;

  if (url.pathname.startsWith('/static/wallpapers/')) {
    // Do not fill offline storage with 500 full-size artworks just by browsing.
    return;
  }

  if (req.mode === 'navigate') {  // pages: network first, then the cached copy, then the offline page
    e.respondWith(fetch(req).then((res) => {
      if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(url.pathname === '/app' ? '/app' : req, copy));
      }
      return res;
    }).catch(async () => (await caches.match(req, { ignoreSearch: true })) || (await caches.match(url.pathname === '/app' ? '/app' : '/offline')) || caches.match('/offline')));
    return;
  }
  if (url.pathname.startsWith('/static/') || url.pathname === '/manifest.webmanifest') {  // stale-while-revalidate
    e.respondWith(caches.open(CACHE).then(async (c) => {
      const hit = await c.match(req);
      const fresh = fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || fresh;
    }));
  }
});
