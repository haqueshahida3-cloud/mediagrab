// User-triggered, local-only workspace tools. No network or storage access in this module.
export const WORKSPACE_SCHEMA = 'mediagrab-workspace-v1';
const arr = (value, cap) => Array.isArray(value) ? value.filter((x) => x && typeof x === 'object' && !Array.isArray(x)).slice(0, cap) : [];
const text = (value, max = 4000) => typeof value === 'string' ? value.slice(0, max) : '';
const webUrl = (value) => {
  const raw = text(value, 4000);
  try { const u = new URL(raw); return ['http:', 'https:'].includes(u.protocol) ? u.href : ''; } catch { return ''; }
};

export function createWorkspaceExport({ history = [], recent = [], collections = [], rules = [], exportedAt = Date.now() } = {}) {
  return {
    schema: WORKSPACE_SCHEMA,
    exportedAt: Number.isFinite(+exportedAt) ? +exportedAt : Date.now(),
    notice: 'Contains source links and local metadata. Keep this file private.',
    data: {
      history: arr(history, 10000).map((x) => ({ url: webUrl(x.url), title: text(x.title), platform: text(x.platform, 64), type: text(x.type || x.mt, 64), ts: Number(x.ts) || 0 })).filter((x) => x.url),
      recent: arr(recent, 10000).map((x) => ({ id: text(x.id, 160), req: x.req && typeof x.req === 'object' && webUrl(x.req.url) ? { url: webUrl(x.req.url), kind: text(x.req.kind, 64) } : undefined, filename: text(x.filename, 512), title: text(x.title), platform: text(x.platform, 64), ts: Number(x.ts) || 0 })),
      collections: arr(collections, 1000).map((x) => ({ id: text(x.id, 160), name: text(x.name, 160), rules: x.rules && typeof x.rules === 'object' ? x.rules : {}, urls: (Array.isArray(x.urls) ? x.urls.slice(0, 10000) : []).map((u) => webUrl(u)).filter(Boolean) })),
      rules: arr(rules, 1000).map((x) => ({ id: text(x.id, 160), name: text(x.name, 160), match: x.match && typeof x.match === 'object' ? x.match : {}, profile: x.profile && typeof x.profile === 'object' ? x.profile : {}, collectionId: text(x.collectionId, 160), enabled: x.enabled !== false })),
    },
  };
}

export function parseWorkspaceImport(input) {
  let value;
  try { value = typeof input === 'string' ? JSON.parse(input) : input; } catch { return { ok: false, error: 'invalid-json' }; }
  if (!value || value.schema !== WORKSPACE_SCHEMA || !value.data || typeof value.data !== 'object') return { ok: false, error: 'unsupported-schema' };
  const data = createWorkspaceExport(value.data).data;
  return { ok: true, data, counts: { history: data.history.length, recent: data.recent.length, collections: data.collections.length, rules: data.rules.length } };
}

export function mergeWorkspaceData(current, incoming) {
  const mergeBy = (a, b, key) => {
    const seen = new Set();
    return [...arr(a, 20000), ...arr(b, 20000)].filter((x) => { const k = key(x); if (!k || seen.has(k)) return false; seen.add(k); return true; });
  };
  return {
    history: mergeBy(current?.history, incoming?.history, (x) => x.url && `${x.url}\n${x.ts || 0}`),
    recent: mergeBy(current?.recent, incoming?.recent, (x) => x.id || (x.req?.url && `${x.req.url}\n${x.ts || 0}`)),
    collections: mergeBy(current?.collections, incoming?.collections, (x) => x.id || x.name),
    rules: mergeBy(current?.rules, incoming?.rules, (x) => x.id || x.name),
  };
}

export function splitPastedLinks(value, limit = 500) {
  const links = String(value || '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  const valid = [], invalid = [], duplicates = [];
  const seen = new Set();
  for (const link of links.slice(0, Math.max(1, Math.min(5000, limit)))) {
    let u;
    try { u = new URL(link); } catch { invalid.push(link); continue; }
    if (!['http:', 'https:'].includes(u.protocol) || !u.hostname.includes('.')) { invalid.push(link); continue; }
    const canonical = u.href;
    if (seen.has(canonical)) duplicates.push(link); else { seen.add(canonical); valid.push(canonical); }
  }
  return { valid, invalid, duplicates, truncated: links.length > limit };
}

export function filterAdvisorOptions(options = {}, { minDuration = 0, maxDuration = Infinity, minHeight = 0 } = {}) {
  const rows = Array.isArray(options) ? options : [];
  return rows.filter((x) => {
    const duration = Number(x.duration ?? x.seconds ?? 0);
    const height = Number(x.height ?? x.resolution ?? 0);
    return (!duration || (duration >= minDuration && duration <= maxDuration)) && (!height || height >= minHeight);
  });
}
