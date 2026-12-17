// Pure helpers: URL hints never claim to know private/source media before resolution.
export function linkHint(raw) {
  let u; try { u = new URL(raw); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol)) return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const is = domain => host === domain || host.endsWith('.' + domain);
  const platform = is('youtube.com') || is('youtu.be') ? 'youtube' : is('facebook.com') || is('fb.watch') ? 'facebook' : is('instagram.com') ? 'instagram' : is('tiktok.com') ? 'tiktok' : is('pinterest.com') || is('pin.it') ? 'pinterest' : is('x.com') || is('twitter.com') ? 'twitter' : 'other';
  const playlist = platform === 'youtube' && !!u.searchParams.get('list');
  const kind = playlist ? 'playlist' : /\.(jpe?g|png|webp|gif)$/i.test(u.pathname) || (platform === 'tiktok' && /\/photo\//.test(u.pathname)) ? 'photo' : /\.(mp4|webm|mov)$/i.test(u.pathname) || /\/(reel|shorts|video)\//.test(u.pathname) ? 'video' : 'unknown';
  return { platform, kind, playlist };
}
export function canonicalLink(raw) {
  try { const u = new URL(raw); u.hash = ''; for (const k of [...u.searchParams.keys()]) if (/^utm_|^(fbclid|gclid)$/.test(k)) u.searchParams.delete(k); return u.href; } catch { return raw; }
}
export function preferredFormat(data, preference) {
  const video = data.video || [], audio = data.audio || [];
  if (preference === 'audio') return audio.length ? { kind: 'audio', format: audio[0] } : null;
  if (!video.length) return null;
  if (preference === 'small') {
    const known = video.filter(v => Number(v.size) > 0);
    if (!known.length) return null; // Do not pretend lowest resolution is smallest file.
    return { kind: 'video', format: known.reduce((a,b) => Number(a.size) <= Number(b.size) ? a : b) };
  }
  return { kind: 'video', format: video.find(v => v.id === 'best') || video[0] };
}
export function matchesHistory(item, query, platform, type) {
  const kind = item.kind || (item.type === 'playlist' ? 'playlist' : item.type === 'gallery' ? 'photo' : item.mt || 'video');
  return (!platform || item.platform === platform) && (!type || kind === type) && `${item.title || ''} ${item.filename || ''} ${item.url || ''}`.toLowerCase().includes(query.trim().toLowerCase());
}
// Deliberately excludes server IDs, temporary file URLs and request/options tokens.
export function exportHistory(history, recent) {
  return { version: 1, exportedAt: new Date().toISOString(), links: history.map(({url,title,platform,type,mt,ts}) => ({url,title,platform,type,mt,ts})), downloads: recent.map(({title,platform,kind,label,filename,ts}) => ({title,platform,kind,label,filename,ts})) };
}
