// ============================================================================
// tutorials.js — "How to Download" video tutorials
// ----------------------------------------------------------------------------
// Progressive enhancement for the server-rendered tutorial cards:
//   · opens an accessible glass <dialog> player for a card
//   · supports YouTube links, Google Drive share links and direct MP4/WebM files
//   · attaches the player only on demand (nothing is fetched on page load)
//   · starts playback only from the explicit Watch Tutorial click — a YouTube embed gets
//     autoplay=1 from that click; cards without a source are not triggers at all
//   · shows a loading indicator, and a real error panel (with retry / open link)
//     when a video cannot load, plus an Open on YouTube escape hatch
//   · stops playback when the dialog closes, then releases the source
//   · falls back to a simple focus-trapped overlay on browsers without <dialog>
// Content lives in content/tutorials.json; this file contains no tutorial data.
// ============================================================================
import { brandIcon, hydrateIcons } from './icons.js';

const section = document.getElementById('tutorials');
const modal = document.getElementById('tutorialsModal');
if (section && modal) init();

function init() {
  const shell = modal.querySelector('.mg-tut-shell');
  const video = modal.querySelector('#tutVideo');
  const frame = modal.querySelector('#tutFrame');
  const loading = modal.querySelector('#tutLoading');
  const errorBox = modal.querySelector('#tutError');
  const errorTitle = modal.querySelector('#tutErrorTitle');
  const errorText = modal.querySelector('#tutErrorText');
  const retryBtn = modal.querySelector('[data-tut-retry]');
  const openLink = modal.querySelector('#tutOpen');
  const titleEl = modal.querySelector('#tutModalTitle');
  const platformEl = modal.querySelector('#tutModalPlatform');
  const brandEl = modal.querySelector('#tutModalBrand');
  const descEl = modal.querySelector('#tutModalDesc');
  const metaEl = modal.querySelector('#tutModalMeta');
  const ytLink = modal.querySelector('#tutYouTubeLink');
  const ytNote = modal.querySelector('#tutYouTubeNote');
  const closeBtn = modal.querySelector('[data-tut-close]');
  const defaultMeta = metaEl ? metaEl.textContent : '';
  const supportsDialog = typeof modal.showModal === 'function';
  let fallbackMode = !supportsDialog; // also flips on if showModal() ever throws
  const isOpen = () => (fallbackMode ? modal.classList.contains('is-fallback') : modal.open);
  const L = modal.dataset;
  const labels = {
    errorTitle: L.labelErrorTitle || 'This video couldn’t load',
    errorText: L.labelErrorText || 'Check your connection or the video link, then try again.',
    unsupportedTitle: L.labelUnsupportedTitle || 'This video can’t play here',
    unsupportedText: L.labelUnsupportedText || 'This video format is not supported in the player.',
  };
  const SLOW_MS = 20000; // a spinner should never spin forever
  let lastFocus = null;
  let attachedSrc = '';
  let current = null;
  let timer = 0;

  // Inline SVG icons for markup that ships inside the include.
  hydrateIcons(section);
  hydrateIcons(modal);

  const isEmbed = kind => ['youtube', 'drive', 'social'].includes(kind);
  const youtubeLabel = ytLink?.querySelector('span')?.textContent;
  const safeLink = (href) => (/^(https?:\/\/|\/)/i.test(href || '') ? href : '');
  const clearTimer = () => { if (timer) { clearTimeout(timer); timer = 0; } };
  const showLoading = () => { if (loading) loading.hidden = false; };
  const hideLoading = () => { if (loading) loading.hidden = true; };

  const detachVideo = () => {
    if (!video) return;
    try { video.pause(); } catch { /* not playing */ }
    video.removeAttribute('src');
    video.removeAttribute('poster');
    video.preload = 'none';
    try { video.load(); } catch { /* no source to release */ }
    video.hidden = true;
    attachedSrc = '';
  };

  const detachFrame = () => {
    if (!frame) return;
    frame.hidden = true;
    if (frame.getAttribute('src')) frame.src = 'about:blank';
  };

  const fail = (unsupported = false) => {
    if (!isOpen() || !current) return;
    clearTimer();
    hideLoading();
    if (video) { try { video.pause(); } catch { /* not playing */ } video.hidden = true; }
    if (frame) frame.hidden = true;
    // "Press play to start" would be a lie while the error panel is up.
    if (metaEl) metaEl.hidden = true;
    if (!errorBox) return;

    if (errorTitle) errorTitle.textContent = unsupported ? labels.unsupportedTitle : labels.errorTitle;
    if (errorText) errorText.textContent = unsupported ? labels.unsupportedText : labels.errorText;
    errorBox.hidden = false;

    const href = safeLink(current.link || current.src);
    const canRetry = !unsupported && Boolean(current.src || current.embed);
    if (retryBtn) retryBtn.hidden = !canRetry;
    if (openLink) {
      openLink.hidden = !href;
      if (href) openLink.href = href;
      else openLink.removeAttribute('href');
    }
    retryBtn?.focus?.({ preventScroll: true });
  };

  const armTimer = () => {
    clearTimer();
    timer = window.setTimeout(() => fail(false), SLOW_MS);
  };

  const loadFile = (src) => {
    if (!video || !src) { fail(false); return; }
    if (attachedSrc !== src) {
      attachedSrc = src;
      video.src = src;
    }
    video.preload = 'metadata';
    video.hidden = false;
    showLoading();
    armTimer();            // armed before load(): a cached file may fire loadedmetadata immediately
    try { video.load(); } catch { fail(false); return; }
    // Watch and Retry both come from a user gesture. Native controls remain available if playback is blocked.
    video.play().catch(() => {});
    if (video.readyState >= 1) { clearTimer(); hideLoading(); }
  };

  const loadEmbed = (embed) => {
    if (!frame || !embed) { fail(false); return; }
    frame.hidden = false;
    showLoading();
    armTimer();
    if (frame.getAttribute('src') !== embed) frame.src = embed;
    else { clearTimer(); hideLoading(); }
  };

  const openFrom = (trigger) => {
    const card = trigger.closest('.mg-tut-card');
    if (!card || isOpen()) return;

    const d = card.dataset;
    const name = d.tutName || '';
    const title = d.tutTitle || name;
    const platform = d.tutPlatform || 'generic';
    const kind = d.tutKind || (d.tutEmbed ? 'youtube' : d.tutVideo ? 'file' : '');
    // A card with no source is static markup, never a trigger. Guard anyway so an old cached page
    // can never open an empty player.
    if (!kind) return;
    const src = d.tutSrc || (kind === 'file' ? d.tutVideo : '');
    const embed = d.tutEmbed || '';

    current = { kind, src, embed, link: d.tutLink || d.tutVideo || '' };
    lastFocus = trigger;

    // A useful escape hatch when YouTube refuses to play in an embed (age gate, owner settings,
    // regional block). The error panel repeats it if the player times out entirely.
    const youtubeLink = kind === 'youtube' && /^https:\/\/www\.youtube\.com\/watch\?v=/.test(current.link);
    if (ytLink) {
      const showLink = youtubeLink || kind === 'social';
      ytLink.hidden = !showLink;
      const label = ytLink.querySelector('span');
      if (label) label.textContent = kind === 'social' ? name : youtubeLabel;
      if (showLink) ytLink.href = current.link;
      else ytLink.removeAttribute('href');
    }
    if (ytNote) ytNote.hidden = !youtubeLink;

    // reset the stage before showing anything
    clearTimer();
    hideLoading();
    if (errorBox) errorBox.hidden = true;
    if (video) video.hidden = true;
    if (frame) frame.hidden = true;
    if (kind !== 'file') detachVideo();
    if (!isEmbed(kind)) detachFrame();

    shell.dataset.platform = platform;
    if (brandEl) brandEl.innerHTML = brandIcon(platform);
    if (titleEl) titleEl.textContent = title;
    if (platformEl) platformEl.textContent = name;
    if (descEl) descEl.textContent = d.tutDesc || '';
    const hasPlayer = kind === 'file' || isEmbed(kind);
    if (metaEl) {
      metaEl.hidden = !hasPlayer;
      metaEl.textContent = d.tutDuration ? `${d.tutDuration} · ${defaultMeta}` : defaultMeta;
    }
    const ariaTitle = name ? `${name}: ${title}` : title;
    video?.setAttribute('aria-label', ariaTitle);
    frame?.setAttribute('title', ariaTitle);
    if (video && d.tutPoster) video.setAttribute('poster', d.tutPoster);
    else video?.removeAttribute('poster');

    document.body.classList.add('tut-lock');
    if (supportsDialog) {
      try {
        modal.showModal();
      } catch {
        fallbackMode = true;
        modal.classList.add('is-fallback');
        modal.setAttribute('open', '');
        modal.addEventListener('keydown', trapTab);
      }
    } else {
      modal.classList.add('is-fallback');
      modal.setAttribute('open', '');
      modal.addEventListener('keydown', trapTab);
    }

    if (kind === 'file') loadFile(src);
    else if (isEmbed(kind)) loadEmbed(embed);
    else fail(true);

    closeBtn?.focus({ preventScroll: true });
  };

  const release = () => {
    clearTimer();
    current = null;
    detachVideo();
    detachFrame();
    hideLoading();
    if (errorBox) errorBox.hidden = true;
    if (ytLink) { ytLink.hidden = true; ytLink.removeAttribute('href'); }
    if (ytNote) ytNote.hidden = true;
    document.body.classList.remove('tut-lock');
    if (fallbackMode) {
      modal.classList.remove('is-fallback');
      modal.removeAttribute('open');
      modal.removeEventListener('keydown', trapTab);
    }
    lastFocus?.focus?.({ preventScroll: true });
    lastFocus = null;
  };

  const close = () => {
    if (!fallbackMode && modal.open) {
      try { modal.close(); } catch { release(); }
    } else if (fallbackMode) {
      release();
    }
  };

  const retry = () => {
    if (!current || !isOpen()) return;
    if (errorBox) errorBox.hidden = true;
    if (openLink) openLink.hidden = true;
    openLink?.removeAttribute('href');
    if (metaEl) metaEl.hidden = false;
    if (current.kind === 'file') {
      if (video) video.hidden = false;
      loadFile(current.src);
    } else if (isEmbed(current.kind)) {
      if (frame) {
        frame.hidden = false;
        frame.src = 'about:blank';
        requestAnimationFrame(() => { if (current && isOpen()) loadEmbed(current.embed); });
      }
    } else {
      fail(true);
    }
  };

  // Fallback-only focus trap (native <dialog> already traps focus).
  const trapTab = (e) => {
    if (e.key !== 'Tab') return;
    const items = [...modal.querySelectorAll('button, [href], iframe, video, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.hidden && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  video?.addEventListener('loadedmetadata', () => {
    if (current?.kind === 'file' && isOpen()) { clearTimer(); hideLoading(); }
  });
  video?.addEventListener('loadeddata', () => {
    if (current?.kind === 'file' && isOpen()) { clearTimer(); hideLoading(); }
  });
  video?.addEventListener('error', () => {
    if (current?.kind === 'file' && isOpen()) fail(false);
  });
  frame?.addEventListener('load', () => {
    if (isOpen() && current && (isEmbed(current.kind))) {
      clearTimer();
      hideLoading();
    }
  });

  // A blocked embed/file (CSP, extension) should explain itself instead of staying black.
  document.addEventListener('securitypolicyviolation', (e) => {
    if (!isOpen()) return;
    const directive = e.violatedDirective || e.effectiveDirective || '';
    if (directive.startsWith('frame-src') || directive.startsWith('media-src')) fail(false);
  });

  section.addEventListener('click', (e) => {
    const trigger = e.target.closest?.('[data-tut-open]');
    if (trigger) {
      e.preventDefault();
      openFrom(trigger);
    }
  });

  closeBtn?.addEventListener('click', close);
  retryBtn?.addEventListener('click', retry);
  // <dialog> handles Esc itself; the fallback overlay needs this.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal.classList.contains('is-fallback')) { e.preventDefault(); close(); }
  });
  // Clicking the dimmed area (the dialog itself, outside the glass shell) closes it.
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  modal.addEventListener('close', release);
  modal.addEventListener('cancel', (e) => {
    // Let the native close path run, then restore in the 'close' handler.
    if (fallbackMode) { e.preventDefault(); close(); }
  });

  // Safety net: if the visitor navigates back/forward with the player open.
  window.addEventListener('pagehide', () => {
    clearTimer();
    try { video?.pause(); } catch { /* not playing */ }
  });
}
