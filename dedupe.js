// Duplicate detection across local catalog data (history, recent downloads, pending, uncertain).
// Pure helpers only — never touches the network or creates downloads. Operates on plain objects.

function canonUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return String(raw || '').trim().toLowerCase(); }
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) if (/^utm_|^(fbclid|gclid|igsh|mc_cid|mc_eid)$/.test(k)) u.searchParams.delete(k);
  return u.href.replace(/^https?:\/\//, '').replace(/^www\./, '');
}

// A stable identity for one intended download: same source, same kind, same quality/format.
// Playlist items and gallery selections include their selector so two different items do not collide.
export function canonicalMediaKey(item) {
  const url = String(item?.url || item?.req?.url || item?.body?.url || item?.link || item?.file_url || '');
  const kind = item?.kind || item?.type || item?.mt || 'video';
  const quality = item?.quality || item?.label || '';
  const idx = item?.playlist_index ?? item?.index ?? '';
  const items = Array.isArray(item?.items) ? [...item.items].sort((a, b) => a - b).join(',') : '';
  const creator = String(item?.creator || item?.uploader || '').toLowerCase();
  return [canonUrl(url), kind, quality, idx, items, creator].join('|');
}

// Group item indices that share a canonical key. Returns [{ key, indexes: [...] }] for groups > 1.
export function findDuplicateGroups(items) {
  const map = new Map();
  items.forEach((item, i) => {
    const key = canonicalMediaKey(item);
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(i);
  });
  const groups = [];
  for (const [key, indexes] of map) if (indexes.length > 1) groups.push({ key, indexes });
  return groups;
}

// Pick the index to keep from a duplicate group. Earliest timestamp wins; falls back to first.
export function chooseKeepIndex(items, indexes) {
  let keep = indexes[0];
  for (const i of indexes) {
    const a = items[i]?.ts ?? items[i]?.added ?? items[i]?.created ?? 0;
    const b = items[keep]?.ts ?? items[keep]?.added ?? items[keep]?.created ?? 0;
    if (a && a < b) keep = i;
  }
  return keep;
}

// Given duplicate groups, return the set of indexes to drop (everything except the chosen keep index).
export function duplicatesToRemove(items, groups, keepFn = chooseKeepIndex) {
  const drop = new Set();
  for (const g of groups) {
    const keep = keepFn(items, g.indexes);
    for (const i of g.indexes) if (i !== keep) drop.add(i);
  }
  return drop;
}

// Count how many distinct canonical keys appear more than once (for a "needs review" badge).
export function duplicateCount(items) {
  return findDuplicateGroups(items).reduce((n, g) => n + g.indexes.length, 0);
}
