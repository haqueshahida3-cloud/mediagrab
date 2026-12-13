// Inline playback is best-effort. Never report an iframe load as proof that a video is playing.
export function previewEmbed(media, autoplay = true) {
  let page;
  try { page = new URL(media.webpage_url); } catch { return ''; }
  if (page.protocol !== 'https:' || page.username || page.password) return '';
  const host = page.hostname.toLowerCase(), id = String(media.id || '');
  const is = domain => host === domain || host.endsWith('.' + domain);
  if (media.platform === 'youtube' && (is('youtube.com') || is('youtu.be')) && /^[\w-]{11}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}?autoplay=${autoplay ? 1 : 0}&mute=1&playsinline=1&rel=0`;
  if (media.platform === 'tiktok' && is('tiktok.com') && /^\d+$/.test(id)) return `https://www.tiktok.com/player/v1/${id}?autoplay=${autoplay ? 1 : 0}&muted=1`;
  if (media.platform === 'facebook' && is('facebook.com')) return 'https://www.facebook.com/plugins/video.php?autoplay=false&show_text=false&href=' + encodeURIComponent(page.href);
  const post = page.pathname.match(/^\/(p|reel|tv)\/([\w-]+)(?:\/|$)/);
  if (media.platform === 'instagram' && is('instagram.com') && post) return `https://www.instagram.com/${post[1]}/${post[2]}/embed/`;
  const tweet = page.pathname.match(/\/status\/(\d+)(?:\/|$)/);
  if (media.platform === 'twitter' && (is('x.com') || is('twitter.com')) && tweet) return 'https://platform.twitter.com/embed/Tweet.html?id=' + tweet[1];
  return '';
}
let cleanup = () => {};
export function attachInlinePreview(thumb, media, { reduced = () => false } = {}) {
  cleanup();
  if (!thumb || !media.video?.length) return;
  const bn = document.documentElement.lang === 'bn';
  const tr = (en, bangla) => bn ? bangla : en;
  const controller = new AbortController();
  const options = { signal: controller.signal };
  let observer, removalObserver, previewTimer, video, frame, visible = false, started = false, gone = false;
  let userPaused = false, lifecyclePausing = false;
  let auto = !reduced() && !navigator.connection?.saveData;
  const automaticEmbed = ['youtube', 'tiktok'].includes(media.platform);
  let source = '';
  try { const u = new URL(media.preview_url, location.origin); if (media.preview_url && u.protocol === 'https:' && !u.username && !u.password) source = u.href; } catch {}
  const embed = previewEmbed(media, auto);
  if (!source && !embed) {
    try {
      const url = new URL(media.webpage_url);
      if (url.protocol !== 'https:') return;
      const link = document.createElement('a'); link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.className = 'ip-open-fallback'; link.textContent = tr('Open original · preview unavailable', 'মূল পোস্ট খুলুন · প্রিভিউ পাওয়া যাচ্ছে না');
      thumb.removeAttribute('role'); thumb.removeAttribute('tabindex'); thumb.removeAttribute('aria-label'); thumb.append(link);
    } catch {}
    return;
  }
  thumb.classList.add('inline-preview');
  thumb.removeAttribute('role'); thumb.removeAttribute('tabindex'); thumb.removeAttribute('aria-label');
  const stage = document.createElement('div'); stage.className = 'ip-stage';
  if (media.thumbnail) { const poster = document.createElement('img'); poster.src = media.thumbnail; poster.alt = ''; stage.append(poster); }
  const toolbar = document.createElement('div'); toolbar.className = 'ip-toolbar';
  const play = document.createElement('button'); play.type = 'button'; play.textContent = tr('Play preview', 'প্রিভিউ চালান');
  const label = document.createElement('label');
  const toggle = document.createElement('input'); toggle.type = 'checkbox'; toggle.checked = auto;
  label.append(toggle, document.createTextNode(tr('Muted autoplay', 'নিঃশব্দ অটোপ্লে')));
  let original;
  try { const u = new URL(media.webpage_url); if (u.protocol === 'https:') { original = document.createElement('a'); original.href = u.href; original.target = '_blank'; original.rel = 'noopener noreferrer'; original.textContent = tr('Open original ↗', 'মূল পোস্ট খুলুন ↗'); } } catch {}
  const status = document.createElement('p'); status.className = 'ip-status'; status.setAttribute('role', 'status');
  const idle = () => tr('Preview starts muted when visible. Your browser may require Play.', 'প্রিভিউ দৃশ্যমান হলে নিঃশব্দে চলবে। ব্রাউজারে Play চাপতে হতে পারে।');
  status.textContent = source || automaticEmbed ? idle() : tr('This platform controls embedded playback; tap Play. Autoplay may not be available.', 'এই প্ল্যাটফর্ম embedded playback নিয়ন্ত্রণ করে; Play চাপুন। অটোপ্লে নাও চলতে পারে।');
  toolbar.append(play, label); if (original) toolbar.append(original);
  thumb.replaceChildren(stage, toolbar, status);
  function pause() {
    if (video && !video.paused) { lifecyclePausing = true; video.pause(); }
    if (frame) { frame.remove(); frame = null; started = false; status.textContent = tr('Preview paused. Press Play to reload the platform player.', 'প্রিভিউ থেমেছে। প্ল্যাটফর্মের player আবার খুলতে Play চাপুন।'); }
  }
  function embedPlayer(manual) {
    if (!embed || gone) return;
    const url = previewEmbed(media, manual || auto);
    frame = document.createElement('iframe'); frame.src = url; frame.title = media.title || tr('Video preview', 'ভিডিও প্রিভিউ');
    frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture'; frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    stage.replaceChildren(frame); started = true;
    status.textContent = tr('Platform player requested. Playback, login and availability are controlled by the platform. Open original if it does not load.', 'প্ল্যাটফর্ম player অনুরোধ করা হয়েছে। চালানো, লগইন ও প্রাপ্যতা প্ল্যাটফর্ম নিয়ন্ত্রণ করে। না চললে মূল পোস্ট খুলুন।');
  }
  async function start(manual = false) {
    if (gone || (!manual && (!auto || userPaused || !visible || document.hidden))) return;
    if (manual) userPaused = false;
    if (!source) { if (!started && (manual || automaticEmbed)) embedPlayer(manual); return; }
    if (!video) {
      video = document.createElement('video'); video.controls = true; video.muted = true; video.defaultMuted = true;
      video.playsInline = true; video.preload = 'metadata'; video.setAttribute('aria-label', media.title || 'Video preview');
      if (media.thumbnail) video.poster = media.thumbnail;
      const useFallback = () => {
        clearTimeout(previewTimer);
        video?.pause(); video?.removeAttribute('src'); video?.load();
        source = ''; video = null; started = false;
        if (embed) {
          if (!document.hidden && visible && (auto || manual)) embedPlayer(manual);
          else status.textContent = tr('Preview unavailable. Press Play to try the platform player.', 'প্রিভিউ পাওয়া যাচ্ছে না। প্ল্যাটফর্ম player চালাতে Play চাপুন।');
        } else status.textContent = tr('Preview unavailable. Use Open original; downloading is separate.', 'প্রিভিউ পাওয়া যাচ্ছে না। মূল পোস্ট খুলুন; ডাউনলোড আলাদা।');
      };
      video.addEventListener('error', useFallback, { once: true, ...options });
      video.addEventListener('loadeddata', () => clearTimeout(previewTimer), { once: true, ...options });
      previewTimer = setTimeout(() => { if (!gone && video && video.readyState < 2) useFallback(); }, 15000);
      video.addEventListener('pause', () => { if (!lifecyclePausing) userPaused = true; lifecyclePausing = false; }, options);
      video.addEventListener('play', () => { userPaused = false; }, options);
      video.src = source; stage.replaceChildren(video); started = true;
    }
    if (!manual && !video.muted) return;
    try {
      const current = video;
      await current.play();
      if (gone || video !== current) return;
      if (!visible || document.hidden) { video.pause(); return; }
      status.textContent = tr('Inline preview · use player controls for sound, fullscreen or picture-in-picture.', 'ইনলাইন প্রিভিউ · শব্দ, ফুলস্ক্রিন বা picture-in-picture-এর জন্য player controls ব্যবহার করুন।');
    } catch { if (!gone && source) status.textContent = tr('Autoplay was blocked. Press Play or use the player controls.', 'অটোপ্লে আটকানো হয়েছে। Play বা player controls ব্যবহার করুন।'); }
  }
  play.addEventListener('click', () => start(true), options);
  toggle.addEventListener('change', () => { auto = toggle.checked; if (auto) { userPaused = false; if (video) video.muted = true; start(); } else pause(); }, options);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else if (visible && source) start(); }, options);
  window.addEventListener('pagehide', pause, options);
  if (typeof IntersectionObserver === 'function') {
    observer = new IntersectionObserver(entries => { visible = entries[0].isIntersecting && entries[0].intersectionRatio >= .35; if (!visible) pause(); else start(); }, { threshold: [0, .35] }); observer.observe(thumb);
  } else { visible = true; /* No viewport observer: require an explicit Play rather than loading offscreen. */ }
  removalObserver = new MutationObserver(() => { if (!thumb.isConnected) destroy(); });
  removalObserver.observe(document.body, { childList: true, subtree: true });
  function destroy() { gone = true; clearTimeout(previewTimer); removalObserver?.disconnect(); controller.abort(); observer?.disconnect(); video?.pause(); video?.removeAttribute('src'); video?.load(); frame?.remove(); }
  cleanup = destroy;
}
