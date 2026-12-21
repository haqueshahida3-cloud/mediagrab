// Local heuristic helpers for Smart Search and URL analysis. No network or model/API calls.
const PLATFORM_HOSTS = [
  ['youtube', ['youtube.com', 'youtu.be']],
  ['facebook', ['facebook.com', 'fb.watch']],
  ['instagram', ['instagram.com']],
  ['tiktok', ['tiktok.com']],
  ['pinterest', ['pinterest.com', 'pin.it']],
  ['twitter', ['x.com', 'twitter.com']],
  ['reddit', ['reddit.com', 'redd.it']],
];
const KINDS = [
  ['playlist', /\b(playlists?|mixes)\b/i],
  ['audio', /\b(audio|music|songs?|mp3|sound)\b/i],
  ['photo', /\b(photos?|images?|pictures?|albums?|carousels?)\b/i],
  ['video', /\b(videos?|clips?|shorts?|reels?)\b/i],
  ['captions', /\b(captions?|subtitles?|srt|vtt)\b/i],
];
const PLATFORM_TERMS = [
  ['youtube', /\b(youtube|youtu\.be)\b/i], ['facebook', /\b(facebook|fb\.watch)\b/i],
  ['instagram', /\b(instagram|ig)\b/i], ['tiktok', /\btiktok\b/i],
  ['pinterest', /\b(pinterest|pin\.it)\b/i], ['twitter', /\b(x\.com|twitter)\b/i], ['reddit', /\b(reddit|redd\.it)\b/i],
];

export function parseLocalSearch(query, now = Date.now()) {
  let remaining = String(query || '').trim();
  const normalized = remaining.toLowerCase();
  const filters = { query: '', platform: '', kind: '', from: null, to: null };
  for (const [platform, re] of PLATFORM_TERMS) if (re.test(remaining)) { filters.platform = platform; remaining = remaining.replace(re, ' '); break; }
  for (const [kind, re] of KINDS) if (re.test(remaining)) { filters.kind = kind === 'captions' ? 'subtitle' : kind; remaining = remaining.replace(re, ' '); break; }

  const dateMatch = normalized.match(/\b(after|since|before|until):?\s*(\d{4}-\d{2}-\d{2})\b/i);
  if (dateMatch) {
    const ms = Date.parse(`${dateMatch[2]}T00:00:00Z`);
    if (Number.isFinite(ms)) {
      if (/^(after|since)$/i.test(dateMatch[1])) filters.from = Math.floor(ms / 1000);
      else filters.to = Math.floor(ms / 1000) + 86399;
    }
    remaining = remaining.replace(dateMatch[0], ' ');
  } else if (/\btoday\b/i.test(remaining)) {
    const start = new Date(now); start.setHours(0, 0, 0, 0); filters.from = Math.floor(start.getTime() / 1000);
    remaining = remaining.replace(/\btoday\b/i, ' ');
  } else if (/\byesterday\b/i.test(remaining)) {
    const end = new Date(now); end.setHours(0, 0, 0, 0); filters.to = Math.floor(end.getTime() / 1000) - 1;
    const start = new Date(end.getTime() - 86400000); filters.from = Math.floor(start.getTime() / 1000);
    remaining = remaining.replace(/\byesterday\b/i, ' ');
  } else if (/\blast\s+week\b/i.test(remaining)) {
    filters.from = Math.floor((now - 7 * 86400000) / 1000);
    remaining = remaining.replace(/\blast\s+week\b/i, ' ');
  } else if (/\blast\s+month\b/i.test(remaining)) {
    filters.from = Math.floor((now - 30 * 86400000) / 1000);
    remaining = remaining.replace(/\blast\s+month\b/i, ' ');
  }
  remaining = remaining.replace(/\b(show|find|search|look\s+for|please|my|the|downloaded|downloads|from|on|in|for)\b/gi, ' ').replace(/[,:;]+/g, ' ').replace(/\s+/g, ' ').trim();
  filters.query = remaining;
  const active = Number(!!filters.platform) + Number(!!filters.kind) + Number(filters.from !== null || filters.to !== null) + Number(!!filters.query);
  return { ...filters, interpreted: active > 0, confidence: active >= 2 ? 'medium' : active === 1 ? 'low' : 'none', note: 'Local keyword and date rules; no external AI model was called.' };
}

function platformFor(host) {
  for (const [name, hosts] of PLATFORM_HOSTS) if (hosts.some((domain) => host === domain || host.endsWith(`.${domain}`))) return name;
  return '';
}
function ipv4Literal(host) {
  const parts = host.split('.');
  return parts.length === 4 && parts.every((n) => /^\d{1,3}$/.test(n) && Number(n) <= 255);
}
function privateV4(host) {
  if (!ipv4Literal(host)) return false;
  const [a, b] = host.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

export function analyzeMediaLink(input) {
  const raw = String(input || '').trim();
  let url;
  try { url = new URL(raw); } catch { return { valid: false, normalized: '', platform: '', typeHint: 'unknown', risk: 'invalid', aiOrigin: 'unknown', message: 'Paste a complete http(s) URL. No lookup was performed.' }; }
  if (!['http:', 'https:'].includes(url.protocol)) return { valid: false, normalized: '', platform: '', typeHint: 'unknown', risk: 'unsupported-scheme', aiOrigin: 'unknown', message: 'Only http(s) links can be analyzed.' };
  const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  if (!host || url.username || url.password) return { valid: false, normalized: '', platform: '', typeHint: 'unknown', risk: 'credentials-or-host', aiOrigin: 'unknown', message: 'URL is missing a host or contains embedded credentials.' };
  if (url.port && !['80', '443'].includes(url.port)) return { valid: false, normalized: '', platform: '', typeHint: 'unknown', risk: 'nonstandard-port', aiOrigin: 'unknown', message: 'Non-standard ports are flagged for review; this tool does not open the address.' };
  const localHost = host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal');
  const ipAddress = ipv4Literal(host) || host.includes(':');
  const risk = localHost || privateV4(host) ? 'private-or-local-host' : ipAddress ? 'ip-literal-review' : host.startsWith('xn--') || host.includes('.xn--') ? 'internationalized-host-review' : 'no-local-warning';
  const platform = platformFor(host);
  const path = url.pathname.toLowerCase();
  const typeHint = /playlist|list=/.test(path + url.search.toLowerCase()) ? 'playlist'
    : /\/reel|\/shorts|\/watch|\/video|\/status\/|\/pin\//.test(path) ? 'video-or-post'
      : /\/p\/|\/photo|\/album|\/gallery/.test(path) ? 'photo-or-post' : 'unknown';
  return {
    valid: true,
    normalized: url.href,
    host,
    platform: platform || 'unknown',
    typeHint,
    risk,
    aiOrigin: 'unknown',
    message: 'URL-only analysis cannot verify media availability, ownership, safety of the remote content, or whether the media was AI-generated. No network request was made.',
  };
}
