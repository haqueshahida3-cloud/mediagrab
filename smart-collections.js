// Smart Collections & Saved Views (Feature 1) + Automation Rules (Feature 5).
// Everything here is local: it filters/matches the on-device catalog (history, recent downloads,
// pending, uncertain and the current result). It never creates downloads or contacts a provider.

function canonUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return String(raw || '').trim().toLowerCase(); }
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) if (/^utm_|^(fbclid|gclid|igsh|mc_cid|mc_eid)$/.test(k)) u.searchParams.delete(k);
  return u.href.replace(/^https?:\/\//, '').replace(/^www\./, '');
}

export function catalogKey(item) {
  const url = item.url || item.req?.url || item.body?.url || item.link || item.file_url || '';
  const kind = item.kind || item.type || item.mt || 'video';
  return `${canonUrl(url)}|${kind}`;
}

function cid() { return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`; }

// Turn any source record into a uniform catalog entry used for matching and display.
export function normalizeEntry(raw, source) {
  const url = raw.url || raw.req?.url || raw.body?.url || raw.link || raw.file_url || '';
  const kind = raw.kind || raw.type || raw.mt || (raw.req?.kind) || 'video';
  const title = raw.title || raw.filename || raw.req?.title || (typeof raw === 'string' ? raw : '') || url;
  const platform = raw.platform || (url ? detectPlatformLocal(url) : '');
  const ts = raw.ts || raw.added || raw.created || raw.req?.ts || 0;
  const quality = raw.quality || raw.label || raw.req?.quality || '';
  return {
    id: raw.id || catalogKey({ url, kind }),
    url, title, platform, kind, quality,
    creator: raw.creator || raw.uploader || '',
    ts: typeof ts === 'number' ? ts : (ts ? new Date(ts).getTime() : 0),
    source,
    raw,
  };
}

function detectPlatformLocal(url) {
  try {
    const h = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    if (h.endsWith('youtube.com') || h.endsWith('youtu.be')) return 'youtube';
    if (h.endsWith('facebook.com') || h.endsWith('fb.watch')) return 'facebook';
    if (h.endsWith('instagram.com')) return 'instagram';
    if (h.endsWith('tiktok.com')) return 'tiktok';
    if (h.endsWith('pinterest.com') || h.endsWith('pin.it')) return 'pinterest';
    if (h.endsWith('x.com') || h.endsWith('twitter.com')) return 'twitter';
    return '';
  } catch { return ''; }
}

// Build the full on-device catalog from the app's local stores and the current result.
export function buildCatalog({ history = [], recent = [], pending = [], uncertain = [], info = null } = {}) {
  const out = [];
  for (const h of history) out.push(normalizeEntry(h, 'history'));
  for (const r of recent) out.push(normalizeEntry(r, 'recent'));
  for (const p of pending) out.push(normalizeEntry(p.body || p, 'pending'));
  for (const u of uncertain) out.push(normalizeEntry(u.body || u, 'uncertain'));
  if (info) {
    out.push(normalizeEntry({ ...info, kind: info.type || 'video' }, 'info'));
    for (const it of info.items || []) out.push(normalizeEntry({ ...it, url: info.url, platform: info.platform, creator: info.uploader, kind: it.type || info.type }, 'info'));
  }
  return out;
}

// Does a single catalog item satisfy a collection's filter rules?
export function matchRules(item, rules = {}) {
  const q = (rules.query || '').trim().toLowerCase();
  if (q) {
    const hay = `${item.title} ${item.url} ${item.creator}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  if (rules.platform && item.platform !== rules.platform) return false;
  if (rules.kind && item.kind !== rules.kind) return false;
  if (rules.creator && !item.creator.toLowerCase().includes(String(rules.creator).toLowerCase()) && !item.title.toLowerCase().includes(String(rules.creator).toLowerCase())) return false;
  if (rules.quality && !String(item.quality).toLowerCase().includes(String(rules.quality).toLowerCase())) return false;
  if (rules.from && item.ts && item.ts < rules.from * 1000) return false;
  if (rules.to && item.ts && item.ts > rules.to * 1000) return false;
  return true;
}

// Evaluate a saved collection: pinned links union rule matches (de-duplicated by catalog key).
export function evaluateCollection(collection, catalog) {
  const pinned = new Set((collection.pinned || []).map(canonUrl));
  const byKey = new Map();
  for (const item of catalog) {
    const key = catalogKey(item);
    const pinnedHit = pinned.has(canonUrl(item.url)) || pinned.has(key);
    if (pinnedHit || matchRules(item, collection.rules || {})) {
      if (!byKey.has(key)) byKey.set(key, item);
    }
  }
  return [...byKey.values()];
}

// Global advanced search across the whole catalog.
export function searchCatalog(catalog, { query = '', platform = '', kind = '', from = null, to = null } = {}) {
  return catalog.filter((item) => matchRules(item, { query, platform, kind, from, to }));
}

export function loadCollections(store) {
  try {
    const list = store.get('collections', []);
    if (!Array.isArray(list)) return [];
    return list.filter((c) => c && typeof c.id === 'string' && c.name);
  } catch { return []; }
}

export function saveCollections(store, list) { store.set('collections', list); }

export function createCollection(name, rules = {}, pinned = []) {
  return { id: cid(), name: String(name || 'Collection').slice(0, 80), rules, pinned: pinned.slice(0, 500), createdAt: Date.now() };
}

export function tagCollection(collections, id, canonicalUrl) {
  const c = collections.find((x) => x.id === id);
  if (!c) return false;
  const key = canonUrl(canonicalUrl);
  if (!(c.pinned || []).includes(key)) { c.pinned = [...(c.pinned || []), key].slice(-500); return true; }
  return false;
}

/* ------------------------------------------------------------------ automation rules */
export function loadRules(store) {
  try {
    const list = store.get('rules', []);
    return Array.isArray(list) ? list.filter((r) => r && typeof r.id === 'string') : [];
  } catch { return []; }
}

export function saveRules(store, list) { store.set('rules', list); }

export function createRule(name, match = {}, profile = {}, collectionId = null) {
  return { id: cid(), name: String(name || 'Rule').slice(0, 80), enabled: true, match, profile, collectionId };
}

// Does an item satisfy a rule's match clause? Empty clause fields mean "any".
export function matchAutomationRule(item, rule) {
  if (!rule.enabled) return false;
  const m = rule.match || {};
  if (m.platform && item.platform !== m.platform) return false;
  if (m.kind && item.kind !== m.kind) return false;
  if (m.creatorContains && !`${item.creator} ${item.title}`.toLowerCase().includes(String(m.creatorContains).toLowerCase())) return false;
  if (m.titleContains && !item.title.toLowerCase().includes(String(m.titleContains).toLowerCase())) return false;
  if (m.urlContains && !item.url.toLowerCase().includes(String(m.urlContains).toLowerCase())) return false;
  return true;
}

// First enabled rule that matches; returns { profile, collectionId } or null.
export function applyAutomation(rules, item) {
  for (const rule of rules) {
    if (matchAutomationRule(item, rule)) {
      return { profile: rule.profile || null, collectionId: rule.collectionId || null, ruleId: rule.id };
    }
  }
  return null;
}

// Merge a matched automation profile into a download request body. Profiles are source-dependent:
// the format is a hint; the server still resolves what the source actually offers.
export function applyAutomationToBody(body, automation) {
  if (!automation || !automation.profile) return body;
  const p = automation.profile;
  const options = { ...(body.options || {}) };
  if (p.format) {
    options.format = p.format;
    const res = String(p.format).split(':')[1];
    if (res && !body.playlist_index && body.kind !== 'gallery') body.quality = res;
  }
  if (typeof p.prefer_h264 === 'boolean') options.prefer_h264 = p.prefer_h264;
  if (p.aspect_ratio) options.aspect_ratio = p.aspect_ratio;
  return { ...body, options };
}
