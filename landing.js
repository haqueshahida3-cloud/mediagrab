/* MediaGrab 3.0 — landing page logic (lightweight ES module).
   Hydrates icons, runs the platform rotator, detects the pasted platform, and hands the
   link to the real downloader at /app?url=…  plus an EN/BN toggle. No fake data. */
import { hydrateIcons, icon, brandIcon } from '/static/js/icons.js';
import { ui, renderThemeMenu, bindThemeMenu, loadBgImage, bgPref, endThemePreview } from '/static/js/core.js';

hydrateIcons();
document.getElementById('lYear').textContent = new Date().getFullYear();

/* ---------------- i18n ---------------- */
const STR = {
  en: {
    'hero.label': 'Video or photo link', 'hero.guide': 'View the download guide',
    'nav.downloader': 'Downloader', 'nav.tools': 'Media Tools', 'nav.platforms': 'Platforms', 'nav.howto': 'How to use', 'nav.faq': 'FAQ', 'nav.open': 'Open app',
    'hero.pill': '100% free · No signup · No watermark', 'hero.title': 'Download videos & photos from',
    'hero.sub': 'Paste a link, then choose your video quality, original photos, or MP3 audio.',
    'hero.placeholder': 'Paste a video or photo link here…', 'hero.cta': 'Download',
    'trust.k8': 'Genuine 8K', 'trust.mp3': 'MP3 · 320 kbps', 'trust.photos': 'Photos & carousels', 'trust.sites': '1000+ sites', 'trust.wm': 'No watermark',
    'plat.eyebrow': 'Supported platforms', 'plat.title': 'Your favourite platforms, all supported', 'plat.sub': 'Videos, Shorts, Reels, photo posts, carousels, albums and playlists — plus 1000+ more websites.',
    'feat.eyebrow': 'Why MediaGrab', 'feat.title': 'A premium media utility, not just a downloader',
    'feat.1t': 'Genuine quality', 'feat.1d': 'Every real resolution from 144p to 8K, 60fps and HDR — with file-size estimates. No fake upscaling.',
    'feat.2t': 'MP3 & more', 'feat.2d': 'Convert to MP3 (up to 320 kbps), M4A, OPUS, FLAC or WAV with cover art and tags embedded.',
    'feat.3t': 'Private & clean', 'feat.3d': 'No account, no tracking, no watermark. Files are auto-deleted from the server after 30 minutes.',
    'how.eyebrow': 'How it works', 'how.title': "Three steps. That's it.",
    'how.1t': 'Copy the link', 'how.1d': 'Open the video or post and tap Share → Copy link.',
    'how.2t': 'Paste it here', 'how.2d': 'Paste into MediaGrab — every available quality is fetched instantly.',
    'how.3t': 'Choose & download', 'how.3d': 'Pick a genuine quality, MP3, or the original photos.',
    'cta.title': 'Ready to grab your media?', 'cta.sub': 'Open the full downloader with the download manager, batch mode, playlists and Media Tools.', 'cta.btn': 'Open the downloader',
    'foot.privacy': 'Privacy', 'foot.terms': 'Terms', 'foot.dmca': 'DMCA',
  },
  bn: {
    'hero.label': 'ভিডিও বা ছবির লিংক', 'hero.guide': 'ডাউনলোড নির্দেশিকা দেখুন',
    'nav.downloader': 'ডাউনলোডার', 'nav.tools': 'মিডিয়া টুলস', 'nav.platforms': 'প্ল্যাটফর্ম', 'nav.howto': 'ব্যবহারবিধি', 'nav.faq': 'প্রশ্নোত্তর', 'nav.open': 'অ্যাপ খুলুন',
    'hero.pill': '১০০% ফ্রি · সাইনআপ লাগবে না · ওয়াটারমার্ক নেই', 'hero.title': 'ভিডিও ও ছবি ডাউনলোড করুন',
    'hero.sub': 'YouTube, Facebook, Instagram, X বা TikTok-এর লিংক দিন — আসল HD, 4K বা 8K ভিডিও, অরিজিনাল কোয়ালিটির ছবি অথবা MP3 নিন।',
    'hero.placeholder': 'এখানে ভিডিও বা ছবির লিংক পেস্ট করুন…', 'hero.cta': 'ডাউনলোড',
    'trust.k8': 'আসল 8K', 'trust.mp3': 'MP3 · ৩২০ kbps', 'trust.photos': 'ছবি ও ক্যারোসেল', 'trust.sites': '১০০০+ সাইট', 'trust.wm': 'ওয়াটারমার্ক নেই',
    'plat.eyebrow': 'সমর্থিত প্ল্যাটফর্ম', 'plat.title': 'আপনার প্রিয় সব প্ল্যাটফর্ম সমর্থিত', 'plat.sub': 'ভিডিও, শর্টস, রিলস, ছবি, ক্যারোসেল, অ্যালবাম ও প্লেলিস্ট — সাথে আরও ১০০+ সাইট।',
    'feat.eyebrow': 'কেন MediaGrab', 'feat.title': 'শুধু ডাউনলোডার নয় — একটি প্রিমিয়াম মিডিয়া টুল',
    'feat.1t': 'আসল কোয়ালিটি', 'feat.1d': '144p থেকে 8K পর্যন্ত সব আসল রেজোলিউশন, 60fps ও HDR — ফাইল সাইজ অনুমানসহ। নকল আপস্কেল নেই।',
    'feat.2t': 'MP3 ও আরও', 'feat.2d': 'MP3 (৩২০ kbps পর্যন্ত), M4A, OPUS, FLAC বা WAV-তে রূপান্তর — কভার আর্ট ও ট্যাগসহ।',
    'feat.3t': 'প্রাইভেট ও পরিষ্কার', 'feat.3d': 'অ্যাকাউন্ট নেই, ট্র্যাকিং নেই, ওয়াটারমার্ক নেই। ফাইল ৩০ মিনিট পর সার্ভার থেকে মুছে যায়।',
    'how.eyebrow': 'কীভাবে কাজ করে', 'how.title': 'তিনটি ধাপ। ব্যস।',
    'how.1t': 'লিংক কপি করুন', 'how.1d': 'ভিডিও বা পোস্ট খুলে Share → Copy link চাপুন।',
    'how.2t': 'এখানে পেস্ট করুন', 'how.2d': 'MediaGrab-এ পেস্ট করুন — সব কোয়ালিটি সাথে সাথে চলে আসবে।',
    'how.3t': 'বেছে নিন ও ডাউনলোড', 'how.3d': 'আসল কোয়ালিটি, MP3 বা অরিজিনাল ছবি বেছে নিন।',
    'cta.title': 'মিডিয়া গ্র্যাব করতে প্রস্তুত?', 'cta.sub': 'ডাউনলোড ম্যানেজার, ব্যাচ মোড, প্লেলিস্ট ও মিডিয়া টুলসসহ পূর্ণ ডাউনলোডার খুলুন।', 'cta.btn': 'ডাউনলোডার খুলুন',
    'foot.privacy': 'প্রাইভেসি', 'foot.terms': 'শর্তাবলি', 'foot.dmca': 'DMCA',
  },
};
// Same 15-language list as the app: the landing page reads the choice from the cookie/localStorage and
// falls back to English for anything it has no copy for (STR only carries en/bn).
const KNOWN = ['en', 'bn', 'hi', 'ar', 'es', 'fr', 'id', 'pt-BR', 'ur', 'tr', 'ru', 'de', 'zh-Hans', 'ja', 'ko'];
const getLang = () => {
  try { const s = localStorage.getItem('mg.lang'); if (KNOWN.includes(s)) return s; } catch {}
  const m = document.cookie.match(/mg_lang=([A-Za-z-]+)/);
  return m && KNOWN.includes(m[1]) ? m[1] : 'en';
};
let lang = getLang();
function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = ['ar', 'ur'].includes(lang) ? 'rtl' : 'ltr';
  const dict = STR[lang] || STR.en;   // partial languages show English copy, never an empty page
  document.querySelectorAll('[data-i18n]').forEach((el) => { const v = dict[el.dataset.i18n]; if (v != null) el.textContent = v; });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => { const v = dict[el.dataset.i18nPh]; if (v != null) el.placeholder = v; });
  const NAMES = { en: 'English', bn: 'বাংলা', hi: 'हिन्दी', ar: 'العربية', es: 'Español', fr: 'Français', id: 'Bahasa Indonesia',
    'pt-BR': 'Português', ur: 'اردو', tr: 'Türkçe', ru: 'Русский', de: 'Deutsch', 'zh-Hans': '简体中文', ja: '日本語', ko: '한국어' };
  const lbl = document.getElementById('lLangLabel'); if (lbl) lbl.textContent = NAMES[lang] || lang;
}
function setLang(l) {
  lang = l;
  try { localStorage.setItem('mg.lang', l); } catch {}
  document.cookie = `mg_lang=${l};path=/;max-age=31536000;samesite=lax`;
  applyLang();
  ui.lang = l;  // keep the shared theme panel in the same language
  renderThemeMenu();
}
// The landing page keeps a compact cycle (en → bn → back) instead of duplicating the 15-row picker;
// the full picker is one click away in the app.
document.getElementById('lLangBtn')?.addEventListener('click', () => setLang(lang === 'en' ? 'bn' : 'en'));

/* ---------------- mobile menu ---------------- */
const lMenuBtn = document.getElementById('lMenuBtn');
const lMenu = document.getElementById('lMenu');
const setMenu = (open) => {
  if (!lMenu || !lMenuBtn) return;
  lMenu.classList.toggle('open', open);
  lMenu.setAttribute('aria-hidden', String(!open));
  lMenuBtn.setAttribute('aria-expanded', String(open));
};
lMenuBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  setMenu(!lMenu?.classList.contains('open'));
});
lMenu?.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
document.addEventListener('click', (e) => {
  if (!lMenu?.classList.contains('open')) return;
  if (!e.target.closest('#lMenu, #lMenuBtn')) setMenu(false);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
window.addEventListener('resize', () => { if (window.innerWidth > 900) setMenu(false); }, { passive: true });
applyLang();
ui.lang = lang;
renderThemeMenu();
bindThemeMenu();
if ((bgPref() === 'image' || bgPref() === 'wallpaper')) loadBgImage();
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { endThemePreview(); document.getElementById('themeMenu')?.classList.add('hidden'); }
});

/* ---------------- platform rotator ---------------- */
const NAMES = ['YouTube', 'Facebook', 'Instagram', 'X (Twitter)', 'TikTok'];
const PFS = ['youtube', 'facebook', 'instagram', 'twitter', 'tiktok'];
let ri = 0;
const reduced = () => document.documentElement.dataset.motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches;
setInterval(() => {
  const el = document.getElementById('lRotator');
  if (!el || document.hidden || reduced()) return;
  el.classList.add('out');
  setTimeout(() => {
    ri = (ri + 1) % NAMES.length;
    el.textContent = NAMES[ri];
    el.dataset.pf = PFS[ri];
    el.classList.remove('out'); el.classList.add('in');
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('in')));
  }, 350);
}, 2400);

/* ---------------- platform detection + hand-off to /app ---------------- */
const HOSTS = {
  youtube: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'], facebook: ['facebook.com', 'fb.watch', 'fb.com', 'fb.me'],
  instagram: ['instagram.com', 'instagr.am'], twitter: ['twitter.com', 'x.com', 't.co'], tiktok: ['tiktok.com'],
};
function extractUrl(text) {
  const s = String(text || '').trim();
  const m = s.match(/https?:\/\/[^\s<>"'`]+/i);
  if (m) return m[0].replace(/[.,;:!?)\]}>]+$/, '');
  if (/^(www\.)?[\w-]+(\.[\w-]+)+\/\S*$/i.test(s)) return 'https://' + s;
  return null;
}
function detect(url) {
  try { const h = new URL(url).hostname.toLowerCase(); for (const [p, hosts] of Object.entries(HOSTS)) if (hosts.some((x) => h === x || h.endsWith('.' + x))) return p; return 'other'; } catch { return null; }
}
const input = document.getElementById('lInput');
const badge = document.getElementById('lPlatform');
input?.addEventListener('input', () => {
  const url = extractUrl(input.value);
  const p = url ? detect(url) : null;
  badge.className = 'sb-platform' + (p ? ` detected pf-${p}` : '');
  badge.innerHTML = p ? brandIcon(p) : icon('link');
});
document.getElementById('lForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const url = extractUrl(input.value);
  if (!url) { input.focus(); return; }
  location.href = '/app?url=' + encodeURIComponent(url);
});
