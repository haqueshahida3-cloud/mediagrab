// MediaGrab extension background — context menus + opening the selected link.
// Works as a Chrome MV3 service worker and as a Firefox MV3 background script.
// The two browsers expose the same APIs under different namespaces and calling
// conventions, so every call goes through the small promise wrapper below.
try {
  // Chrome: the service worker has to pull in the generated address file itself.
  if (typeof importScripts === 'function' && typeof MG_DEFAULT_BASE === 'undefined') importScripts('config.js');
} catch { /* Firefox already loaded config.js through manifest background.scripts */ }

(() => {
  const isFirefox = !!globalThis.browser;
  const ext = globalThis.browser || globalThis.chrome;
  const FALLBACK = (typeof MG_DEFAULT_BASE !== 'undefined' && MG_DEFAULT_BASE) || 'https://mediagrab.example';

  const call = (obj, method, ...args) => {
    if (!obj || typeof obj[method] !== 'function') return Promise.resolve(undefined);
    if (isFirefox) {
      try { return Promise.resolve(obj[method](...args)); } catch (e) { return Promise.reject(e); }
    }
    return new Promise((resolve) => {
      try {
        obj[method](...args, (res) => {
          void (ext.runtime && ext.runtime.lastError);
          resolve(res);
        });
      } catch { resolve(undefined); }
    });
  };

  const cleanBase = (value) => {
    const base = String(value || '').trim().replace(/\/+$/, '');
    return /^https?:\/\/[^\s/]+/i.test(base) ? base : '';
  };

  const currentBase = () => call(ext.storage.local, 'get', { base: '' })
    .then((r) => cleanBase(r && r.base) || cleanBase(FALLBACK) || '');

  const openLink = (url) => {
    if (!url || !/^https?:/i.test(url)) return;
    currentBase().then((base) => {
      if (!base) return;
      const target = `${base}/app?${new URLSearchParams({ url, source: 'extension' }).toString()}`;
      call(ext.tabs, 'create', { url: target });
    }).catch(() => {});
  };

  const createMenus = () => call(ext.contextMenus, 'removeAll').then(() => {
    call(ext.contextMenus, 'create', {
      id: 'mg-link', title: 'Download this link with MediaGrab', contexts: ['link'],
    });
    call(ext.contextMenus, 'create', {
      id: 'mg-page', title: 'Open this page in MediaGrab', contexts: ['page', 'video', 'audio'],
    });
  }).catch(() => {});

  createMenus();  // idempotent: also covers a service worker that was restarted without onInstalled
  if (ext.runtime && ext.runtime.onInstalled) ext.runtime.onInstalled.addListener(createMenus);
  if (ext.runtime && ext.runtime.onStartup) ext.runtime.onStartup.addListener(createMenus);

  if (ext.contextMenus && ext.contextMenus.onClicked) {
    ext.contextMenus.onClicked.addListener((info, tab) => {
      if (info.menuItemId === 'mg-link') openLink(info.linkUrl);
      else if (info.menuItemId === 'mg-page') openLink((tab && tab.url) || info.pageUrl);
    });
  }
})();
