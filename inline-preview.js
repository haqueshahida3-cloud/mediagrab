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
  const button = (name, en, bnText) => {
    const el = document.createElement('button'); el.type = 'button'; el.dataset.action = name;
    el.textContent = tr(en, bnText); toolbar.append(el); return el;
  };
  const fullscreen = button('fullscreen', 'Fullscreen', 'ফুলস্ক্রিন');
  const pip = button('pip', 'Picture-in-Picture', 'পিকচার-ইন-পিকচার');
  const zoomOut = button('zoom-out', 'Zoom out −', 'ছোট করুন −');
  const zoomReset = button('zoom-reset', 'Reset zoom · 100%', 'জুম রিসেট · 100%');
  const zoomIn = button('zoom-in', 'Zoom in +', 'বড় করুন +');
  let zoom = 1, panX = 50, panY = 50, drag, pipBusy = false;
  const zoomLabel = document.createElement('label'); zoomLabel.textContent = tr('Zoom', 'জুম');
  const zoomSlider = document.createElement('input'); zoomSlider.type = 'range'; zoomSlider.min = '1'; zoomSlider.max = '3'; zoomSlider.step = '.05'; zoomSlider.value = '1'; zoomSlider.dataset.action = 'zoom-slider'; zoomSlider.setAttribute('aria-label', tr('Video zoom', 'ভিডিও জুম'));
  zoomLabel.append(zoomSlider); toolbar.append(zoomLabel);
  const zoomHelp = document.createElement('small'); zoomHelp.className = 'ip-zoom-help'; zoomHelp.textContent = tr('Zoom crops the video. Drag to pan; focus preview and use +/−, arrows, or 0 to reset. Reset to restore native controls.', 'জুমে ভিডিওর অংশ কাটা যায়। টেনে সরান; প্রিভিউতে ফোকাস করে +/−, তীর বা 0 দিয়ে রিসেট করুন। মূল controls পেতে জুম রিসেট করুন।'); toolbar.append(zoomHelp);
  stage.tabIndex = 0; stage.setAttribute('aria-label', tr('Video preview zoom and pan', 'ভিডিও প্রিভিউ জুম ও প্যান'));
  function setZoom(value) { zoom = Math.round(Math.max(1, Math.min(3, value)) * 100) / 100; if (zoom === 1) panX = panY = 50; updateControls(); }
  zoomSlider.addEventListener('input', () => setZoom(Number(zoomSlider.value)), options);
  stage.addEventListener('keydown', e => {
    if (e.target !== stage || !video || inPip() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (['+', '=', '-', '0'].includes(e.key)) { e.preventDefault(); setZoom(e.key === '0' ? 1 : zoom + (e.key === '-' ? -.25 : .25)); }
    else if (zoom > 1 && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) {
      e.preventDefault(); panX = Math.max(0, Math.min(100, panX + (e.key === 'ArrowLeft' ? -5 : e.key === 'ArrowRight' ? 5 : 0))); panY = Math.max(0, Math.min(100, panY + (e.key === 'ArrowUp' ? -5 : e.key === 'ArrowDown' ? 5 : 0))); updateControls();
    }
  }, options);
  stage.addEventListener('pointerdown', e => {
    if (!video || inPip() || zoom <= 1 || e.button !== 0) return;
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    e.preventDefault(); drag = {id:e.pointerId, x:e.clientX, y:e.clientY, panX, panY, width:rect.width, height:rect.height}; stage.setPointerCapture?.(e.pointerId); stage.focus();
  }, options);
  stage.addEventListener('pointermove', e => {
    if (!drag || drag.id !== e.pointerId) return;
    panX = Math.max(0, Math.min(100, drag.panX - (e.clientX-drag.x) / (drag.width * (zoom-1)) * 100));
    panY = Math.max(0, Math.min(100, drag.panY - (e.clientY-drag.y) / (drag.height * (zoom-1)) * 100)); updateControls();
  }, options);
  for (const event of ['pointerup','pointercancel','lostpointercapture']) stage.addEventListener(event, () => { drag = null; }, options);

  const makeSelect = (name, text, values) => {
    const label = document.createElement('label'); label.append(document.createTextNode(text));
    const select = document.createElement('select'); select.dataset.action = name;
    for (const [value, text] of values) { const option = document.createElement('option'); option.value = value; option.textContent = text; select.append(option); }
    label.append(select); toolbar.append(label); return select;
  };
  const fit = makeSelect('fit', tr('Video size', 'ভিডিওর আকার'), [['contain', tr('Fit', 'ফিট')], ['cover', tr('Fill', 'ভরাট')], ['none', tr('Original size', 'মূল আকার')]]);
  const speed = makeSelect('speed', tr('Playback speed', 'চালানোর গতি'), Array.from({length:12}, (_, i) => { const n = (i+1)/4; return [String(n), n + '×']; })); speed.value = '1';
  fit.addEventListener('change', () => { if (video) video.style.objectFit = fit.value; }, options);
  speed.addEventListener('change', () => {
    if (!video) return;
    try { video.playbackRate = Number(speed.value); } catch { speed.value = String(video.playbackRate); status.textContent = tr('This browser does not support that playback speed.', 'এই গতি ব্রাউজারে সমর্থিত নয়।'); }
  }, options);
  const back = button('seek-back', '−10s', '−১০ সেকেন্ড');
  const forward = button('seek-forward', '+10s', '+১০ সেকেন্ড');
  back.setAttribute('aria-label', tr('Back 10 seconds', '১০ সেকেন্ড পিছিয়ে যান'));
  forward.setAttribute('aria-label', tr('Forward 10 seconds', '১০ সেকেন্ড এগিয়ে যান'));
  const replay = button('replay', 'Auto replay: Off', 'অটো রিপ্লে: বন্ধ');
  let looping = false;
  replay.setAttribute('aria-pressed', 'false');
  const brightnessLabel = document.createElement('label');
  brightnessLabel.className = 'ip-brightness';
  brightnessLabel.textContent = tr('Preview brightness', 'প্রিভিউ উজ্জ্বলতা');
  const brightness = document.createElement('input');
  brightness.type = 'range'; brightness.min = '50'; brightness.max = '150'; brightness.step = '5'; brightness.value = '100';
  brightness.setAttribute('aria-label', tr('Preview brightness', 'প্রিভিউ উজ্জ্বলতা'));
  const brightnessValue = document.createElement('output'); brightnessValue.textContent = '100%';
  brightnessLabel.append(brightness, brightnessValue); toolbar.append(brightnessLabel);
  const resetBrightness = button('brightness-reset', 'Reset brightness', 'উজ্জ্বলতা রিসেট');
  const brightnessHelp = document.createElement('small'); brightnessHelp.className = 'ip-brightness-help';
  brightnessHelp.textContent = tr('Changes this page’s preview only, including embedded players. Does not change the downloaded file or display brightness. Not applied in Picture-in-Picture or platform fullscreen.', 'শুধু এই পেজের প্রিভিউ ও embedded player বদলায়। ডাউনলোড ফাইল বা স্ক্রিনের উজ্জ্বলতা বদলায় না। PiP বা প্ল্যাটফর্মের fullscreen-এ প্রযোজ্য নয়।');
  toolbar.append(brightnessHelp);
  function seek(delta) {
    if (!video || !Number.isFinite(video.duration) || !video.seekable.length) return;
    const target = Math.max(0, Math.min(video.duration, video.currentTime + delta));
    let nearest = null;
    for (let i=0; i<video.seekable.length; i++) {
      const candidate = Math.max(video.seekable.start(i), Math.min(video.seekable.end(i), target));
      if (nearest === null || Math.abs(candidate-target)<Math.abs(nearest-target)) nearest=candidate;
    }
    if (nearest !== null) try { video.currentTime = nearest; } catch {}
  }
  back.addEventListener('click', () => seek(-10), options);
  forward.addEventListener('click', () => seek(10), options);
  replay.addEventListener('click', () => { if (!video) return; looping = !looping; video.loop = looping; updateControls(); }, options);
  brightness.addEventListener('input', updateControls, options);
  resetBrightness.addEventListener('click', () => { brightness.value = '100'; updateControls(); }, options);
  const inPip = () => video && (document.pictureInPictureElement === video || video.webkitPresentationMode === 'picture-in-picture');
  function updateControls() {
    const native = !!video && !inPip();
    fit.disabled = !native; speed.disabled = !video;
    back.disabled = forward.disabled = !video || !Number.isFinite(video.duration) || !video.seekable.length;
    replay.disabled = !video || media.is_live === true;
    replay.setAttribute('aria-pressed', String(looping));
    replay.textContent = looping ? tr('Auto replay: On', 'অটো রিপ্লে: চালু') : tr('Auto replay: Off', 'অটো রিপ্লে: বন্ধ');
    const adjustable = !inPip() && !!stage.querySelector('video, iframe, img');
    const level = Math.max(50, Math.min(150, Number(brightness.value) || 100));
    brightness.value = String(level);
    brightness.disabled = !adjustable; resetBrightness.disabled = !adjustable || level === 100;
    brightnessValue.textContent = brightness.value + '%';
    brightness.setAttribute('aria-valuetext', brightnessValue.textContent);
    // Filter the composited preview surface, not the parent UI or iframe DOM.
    // This works for cross-origin embeds without reading or controlling their document.
    stage.style.filter = adjustable && level !== 100 ? 'brightness(' + level/100 + ')' : '';
    if (video) video.style.filter = '';
    const pipCapable = video && (document.pictureInPictureEnabled && video.requestPictureInPicture || video.webkitSupportsPresentationMode?.('picture-in-picture'));
    pip.disabled = pipBusy || !video || (!inPip() && (!pipCapable || video.readyState < 1 || video.disablePictureInPicture));
    pip.setAttribute('aria-pressed', String(!!inPip())); pip.setAttribute('aria-busy', String(pipBusy));
    pip.title = pipBusy ? tr('Waiting for browser…', 'ব্রাউজারের জন্য অপেক্ষা…') : video && video.readyState < 1 ? tr('Wait for the video to load before opening PiP.', 'PiP খোলার আগে ভিডিও লোড হওয়া পর্যন্ত অপেক্ষা করুন।') : pip.disabled ? tr('PiP requires a supported native video. For embeds, use the platform player controls.', 'PiP-এর জন্য সমর্থিত native video দরকার। Embed-এর নিজস্ব controls ব্যবহার করুন।') : '';
    pip.textContent = inPip() ? tr('Exit PiP', 'PiP বন্ধ করুন') : tr('Picture-in-Picture', 'পিকচার-ইন-পিকচার');
    zoomOut.disabled = !native || zoom <= 1;
    zoomIn.disabled = !native || zoom >= 3;
    zoomReset.disabled = !native || zoom === 1;
    zoomReset.textContent = tr('Reset zoom', 'জুম রিসেট') + ' · ' + Math.round(zoom * 100) + '%';
    zoomSlider.disabled = !native; zoomSlider.value = String(zoom); zoomSlider.setAttribute('aria-valuetext', Math.round(zoom * 100) + '%');
    stage.classList.toggle('ip-zoomed', native && zoom > 1);
    if (video) { video.style.transform = `scale(${inPip() ? 1 : zoom})`; video.style.transformOrigin = `${panX}% ${panY}%`; }
    fullscreen.disabled = !(thumb.requestFullscreen && document.fullscreenEnabled !== false || video?.webkitEnterFullscreen);
    fullscreen.textContent = document.fullscreenElement === thumb ? tr('Exit fullscreen', 'ফুলস্ক্রিন বন্ধ করুন') : tr('Fullscreen', 'ফুলস্ক্রিন');
  }
  for (const [el, value] of [[zoomIn, .25], [zoomOut, -.25], [zoomReset, 0]]) {
    el.addEventListener('click', () => { setZoom(value ? zoom + value : 1); }, options);
  }
  fullscreen.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement === thumb) await document.exitFullscreen();
      else if (thumb.requestFullscreen) await thumb.requestFullscreen();
      else video?.webkitEnterFullscreen();
    } catch { status.textContent = tr('Fullscreen is unavailable or was blocked by your browser.', 'ফুলস্ক্রিন পাওয়া যাচ্ছে না বা ব্রাউজার আটকেছে।'); }
    if (!gone) updateControls();
  }, options);
  pip.addEventListener('click', async () => {
    if (pipBusy || !video) return;
    const target = video;
    pipBusy = true; updateControls();
    try {
      if (document.pictureInPictureElement === target) await document.exitPictureInPicture();
      else if (target.webkitPresentationMode === 'picture-in-picture') target.webkitSetPresentationMode('inline');
      else {
        if (target.readyState < 1) throw new Error('not-ready');
        if (document.fullscreenElement === thumb) await document.exitFullscreen();
        if (gone || video !== target) return;
        if (target.requestPictureInPicture && document.pictureInPictureEnabled) await target.requestPictureInPicture();
        else if (target.webkitSupportsPresentationMode?.('picture-in-picture')) target.webkitSetPresentationMode('picture-in-picture');
        else throw new Error('unsupported');
        // A result may have been replaced while the browser permission request was pending.
        if (gone || video !== target) {
          if (document.pictureInPictureElement === target) await document.exitPictureInPicture();
          else if (target.webkitPresentationMode === 'picture-in-picture') target.webkitSetPresentationMode('inline');
          return;
        }
      }
    } catch { if (!gone) status.textContent = tr('PiP could not open. Wait for video loading, then try again; your browser or platform may block PiP.', 'PiP খোলা যায়নি। ভিডিও লোড হলে আবার চেষ্টা করুন; ব্রাউজার বা প্ল্যাটফর্ম PiP আটকাতে পারে।'); }
    finally { pipBusy = false; if (!gone) updateControls(); }
  }, options);
  document.addEventListener('fullscreenchange', updateControls, options);
  updateControls();

  function pause() {
    if (inPip()) return;
    if (video && !video.paused) { lifecyclePausing = true; video.pause(); }
    if (frame) { frame.remove(); frame = null; started = false; status.textContent = tr('Preview paused. Press Play to reload the platform player.', 'প্রিভিউ থেমেছে। প্ল্যাটফর্মের player আবার খুলতে Play চাপুন।'); }
  }
  function embedPlayer(manual) {
    if (!embed || gone) return;
    const url = previewEmbed(media, manual || auto);
    frame = document.createElement('iframe'); frame.src = url; frame.title = media.title || tr('Video preview', 'ভিডিও প্রিভিউ');
    frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture'; frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    stage.replaceChildren(frame); started = true; updateControls();
    status.textContent = tr('Platform player requested. Playback, login and availability are controlled by the platform. Open original if it does not load.', 'প্ল্যাটফর্ম player অনুরোধ করা হয়েছে। চালানো, লগইন ও প্রাপ্যতা প্ল্যাটফর্ম নিয়ন্ত্রণ করে। না চললে মূল পোস্ট খুলুন।');
  }
  async function start(manual = false) {
    if (gone || (!manual && (!auto || userPaused || !visible || document.hidden))) return;
    if (manual) userPaused = false;
    if (!source) { if (!started && (manual || automaticEmbed)) embedPlayer(manual); return; }
    if (!video) {
      video = document.createElement('video'); video.controls = true; video.muted = true; video.defaultMuted = true;
      video.style.objectFit = fit.value; video.playbackRate = Number(speed.value); video.loop = looping;
      for (const event of ['progress','durationchange','canplay']) video.addEventListener(event, updateControls, options);
      video.playsInline = true; video.preload = 'metadata'; video.setAttribute('aria-label', media.title || 'Video preview');
      if (media.thumbnail) video.poster = media.thumbnail;
      const useFallback = () => {
        clearTimeout(previewTimer);
        video?.pause(); video?.removeAttribute('src'); video?.load();
        source = ''; video = null; started = false; zoom = 1; looping = false; brightness.value = '100'; updateControls();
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
      video.addEventListener('ratechange', () => { speed.value = String(video.playbackRate); }, options);
      for (const event of ['enterpictureinpicture', 'leavepictureinpicture', 'webkitpresentationmodechanged', 'loadedmetadata']) video.addEventListener(event, () => {
        if (gone) return;
        updateControls();
        if (inPip()) status.textContent = tr('Picture-in-Picture is active. Zoom is preserved for when you return.', 'Picture-in-Picture চালু আছে। ফিরে এলে আগের জুম থাকবে।');
        if (!inPip() && (!visible || document.hidden)) pause();
      }, options);
      video.src = source; stage.replaceChildren(video); started = true; updateControls();
    }
    if (!manual && !video.muted) return;
    try {
      const current = video;
      await current.play();
      if (gone || video !== current) return;
      if ((!visible || document.hidden) && !inPip()) { video.pause(); return; }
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
  function destroy() { gone = true; if (document.pictureInPictureElement && document.pictureInPictureElement === video) document.exitPictureInPicture?.().catch(() => {}); if (video?.webkitPresentationMode === 'picture-in-picture') { try { video.webkitSetPresentationMode('inline'); } catch {} } clearTimeout(previewTimer); removalObserver?.disconnect(); controller.abort(); observer?.disconnect(); video?.pause(); video?.removeAttribute('src'); video?.load(); frame?.remove(); }
  cleanup = destroy;
}

// The modal shell stays mounted across previous/next navigation.
export function attachPhotoFullscreen(modal, button, status) {
  const bn = document.documentElement.lang === 'bn';
  const update = () => { button.textContent = document.fullscreenElement === modal ? (bn ? 'ফুলস্ক্রিন বন্ধ করুন' : 'Exit fullscreen') : (bn ? 'ফুলস্ক্রিন ছবি' : 'Fullscreen viewer'); };
  button.disabled = !modal.requestFullscreen || document.fullscreenEnabled === false;
  const controller = new AbortController();
  button.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement === modal) await document.exitFullscreen();
      else await modal.requestFullscreen();
      update();
    } catch { status.textContent = bn ? 'ব্রাউজার ফুলস্ক্রিন চালু করতে পারেনি।' : 'Fullscreen is unavailable or blocked by your browser.'; }
  }, {signal:controller.signal});
  document.addEventListener('fullscreenchange', update, {signal:controller.signal});
  const observer = new MutationObserver(() => { if (!button.isConnected) { controller.abort(); observer.disconnect(); } });
  observer.observe(modal, {childList:true, subtree:true});
  update();
}
