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
  let zoom = 1;
  let audioContext, audioSource, panner;
  const makeSelect = (name, text, values) => {
    const label = document.createElement('label'); label.append(document.createTextNode(text));
    const select = document.createElement('select'); select.dataset.action = name;
    for (const [value, text] of values) { const option = document.createElement('option'); option.value = value; option.textContent = text; select.append(option); }
    label.append(select); toolbar.append(label); return select;
  };
  const fit = makeSelect('fit', tr('Video size', 'ভিডিওর আকার'), [['contain', tr('Fit', 'ফিট')], ['cover', tr('Fill', 'ভরাট')], ['none', tr('Original size', 'মূল আকার')]]);
  const speed = makeSelect('speed', tr('Playback speed', 'চালানোর গতি'), Array.from({length:12}, (_, i) => { const n = (i+1)/4; return [String(n), n + '×']; })); speed.value = '1';
  const balanceLabel = document.createElement('label'); balanceLabel.textContent = tr('Audio balance · L / R', 'অডিও ব্যালান্স · বাম / ডান');
  const balance = document.createElement('input'); balance.type = 'range'; balance.min = '-1'; balance.max = '1'; balance.step = '.05'; balance.value = '0'; balance.dataset.action = 'balance';
  balance.setAttribute('aria-label', tr('Audio balance, left to right', 'অডিও ব্যালান্স, বাম থেকে ডান'));
  const balanceValue = document.createElement('output'); balanceValue.textContent = tr('Center', 'মাঝখানে');
  balanceLabel.append(balance, balanceValue); toolbar.append(balanceLabel);
  const center = button('balance-reset', 'Center audio', 'অডিও মাঝখানে');
  const balanceNote = document.createElement('small'); balanceNote.className = 'ip-capability'; toolbar.append(balanceNote);
  function releaseAudio() {
    audioSource?.disconnect(); panner?.disconnect(); audioContext?.close().catch(() => {});
    audioContext = audioSource = panner = undefined;
  }
  function balanceSupported() {
    if (!video || !(window.AudioContext || window.webkitAudioContext)) return false;
    try { return new URL(video.currentSrc || video.src).origin === location.origin || video.crossOrigin === 'anonymous'; } catch { return false; }
  }
  fit.addEventListener('change', () => { if (video) video.style.objectFit = fit.value; }, options);
  speed.addEventListener('change', () => {
    if (!video) return;
    try { video.playbackRate = Number(speed.value); } catch { speed.value = String(video.playbackRate); status.textContent = tr('This browser does not support that playback speed.', 'এই গতি ব্রাউজারে সমর্থিত নয়।'); }
  }, options);
  async function setBalance() {
    if (!balanceSupported()) return;
    try {
      if (!audioContext) {
        const Context = window.AudioContext || window.webkitAudioContext; audioContext = new Context();
        // Create the panner before routing: unsupported browsers keep native audio untouched.
        panner = audioContext.createStereoPanner(); audioSource = audioContext.createMediaElementSource(video);
        audioSource.connect(panner); panner.connect(audioContext.destination);
      }
      await audioContext.resume();
      if (gone) return;
      panner.pan.value = Number(balance.value);
      balanceValue.textContent = Number(balance.value) === 0 ? tr('Center', 'মাঝখানে') : (Number(balance.value) < 0 ? 'L ' : 'R ') + Math.round(Math.abs(Number(balance.value)) * 100) + '%';
    } catch {
      if (audioSource && audioContext) { audioSource.disconnect(); audioSource.connect(audioContext.destination); }
      balance.disabled = true; center.disabled = true;
      balanceNote.textContent = tr('Audio balance is unavailable in this browser.', 'এই ব্রাউজারে অডিও ব্যালান্স পাওয়া যাচ্ছে না।');
    }
  }
  balance.addEventListener('input', setBalance, options);
  center.addEventListener('click', () => { balance.value = '0'; setBalance(); }, options);

  const inPip = () => video && (document.pictureInPictureElement === video || video.webkitPresentationMode === 'picture-in-picture');
  function updateControls() {
    const native = !!video && !inPip();
    fit.disabled = !native; speed.disabled = !video;
    balance.disabled = center.disabled = !balanceSupported();
    balanceNote.textContent = balanceSupported() ? tr('Balance affects this preview only.', 'ব্যালান্স শুধু এই প্রিভিউতে প্রযোজ্য।') : tr('Balance needs native video, Web Audio and a same-origin or CORS-enabled source. Embedded players use their own speed/size controls.', 'ব্যালান্সের জন্য native video, Web Audio ও same-origin বা CORS অনুমতিযুক্ত উৎস দরকার। Embed-এর নিজস্ব গতি/আকার controls ব্যবহার করুন।');
    pip.disabled = !video || !(document.pictureInPictureEnabled && video.requestPictureInPicture || video.webkitSupportsPresentationMode?.('picture-in-picture'));
    pip.title = pip.disabled ? tr('PiP requires a supported native video. For embeds, use the platform player controls.', 'PiP-এর জন্য সমর্থিত native video দরকার। Embed-এর নিজস্ব controls ব্যবহার করুন।') : '';
    pip.textContent = inPip() ? tr('Exit PiP', 'PiP বন্ধ করুন') : tr('Picture-in-Picture', 'পিকচার-ইন-পিকচার');
    zoomOut.disabled = !native || zoom <= 1;
    zoomIn.disabled = !native || zoom >= 3;
    zoomReset.disabled = !native || zoom === 1;
    zoomReset.textContent = tr('Reset zoom', 'জুম রিসেট') + ' · ' + Math.round(zoom * 100) + '%';
    if (video) video.style.transform = `scale(${inPip() ? 1 : zoom})`;
    fullscreen.disabled = !(thumb.requestFullscreen && document.fullscreenEnabled !== false || video?.webkitEnterFullscreen);
    fullscreen.textContent = document.fullscreenElement === thumb ? tr('Exit fullscreen', 'ফুলস্ক্রিন বন্ধ করুন') : tr('Fullscreen', 'ফুলস্ক্রিন');
  }
  for (const [el, value] of [[zoomIn, .25], [zoomOut, -.25], [zoomReset, 0]]) {
    el.addEventListener('click', () => { zoom = value ? Math.max(1, Math.min(3, zoom + value)) : 1; updateControls(); }, options);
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
    try {
      if (document.pictureInPictureElement === video) await document.exitPictureInPicture();
      else if (video?.requestPictureInPicture && document.pictureInPictureEnabled) await video.requestPictureInPicture();
      else if (video?.webkitSetPresentationMode) video.webkitSetPresentationMode(inPip() ? 'inline' : 'picture-in-picture');
    } catch { status.textContent = tr('PiP is unavailable. Start the video first, or use a supported browser.', 'PiP পাওয়া যাচ্ছে না। আগে ভিডিও চালান অথবা সমর্থিত ব্রাউজার ব্যবহার করুন।'); }
    if (!gone) updateControls();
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
      video.style.objectFit = fit.value; video.playbackRate = Number(speed.value);
      video.playsInline = true; video.preload = 'metadata'; video.setAttribute('aria-label', media.title || 'Video preview');
      if (media.thumbnail) video.poster = media.thumbnail;
      const useFallback = () => {
        clearTimeout(previewTimer);
        video?.pause(); video?.removeAttribute('src'); video?.load();
        releaseAudio(); balance.value = '0';
        source = ''; video = null; started = false; zoom = 1; updateControls();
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
        updateControls();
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
  function destroy() { gone = true; releaseAudio(); if (document.pictureInPictureElement && document.pictureInPictureElement === video) document.exitPictureInPicture?.().catch(() => {}); if (video?.webkitPresentationMode === 'picture-in-picture') { try { video.webkitSetPresentationMode('inline'); } catch {} } clearTimeout(previewTimer); removalObserver?.disconnect(); controller.abort(); observer?.disconnect(); video?.pause(); video?.removeAttribute('src'); video?.load(); frame?.remove(); }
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
