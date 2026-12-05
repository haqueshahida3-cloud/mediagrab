// ============================================================================
// tutorials.js — "How to Download" video tutorials
// ----------------------------------------------------------------------------
// Progressive enhancement for the server-rendered tutorial cards:
//   · opens an accessible glass <dialog> player for a card
//   · attaches the MP4 source only on demand (nothing is fetched on page load)
//   · never autoplays — playback starts only when the visitor presses play in
//     the browser's own controls
//   · stops and rewinds the video when the dialog closes, then releases it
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
  const empty = modal.querySelector('#tutEmpty');
  const emptyBg = modal.querySelector('#tutEmptyBg');
  const titleEl = modal.querySelector('#tutModalTitle');
  const platformEl = modal.querySelector('#tutModalPlatform');
  const brandEl = modal.querySelector('#tutModalBrand');
  const descEl = modal.querySelector('#tutModalDesc');
  const metaEl = modal.querySelector('#tutModalMeta');
  const closeBtn = modal.querySelector('[data-tut-close]');
  const defaultMeta = metaEl ? metaEl.textContent : '';
  const supportsDialog = typeof modal.showModal === 'function';
  let lastFocus = null;
  let attachedSrc = '';

  // Inline SVG icons for markup that ships inside the include.
  hydrateIcons(section);
  hydrateIcons(modal);

  const openFrom = (trigger) => {
    const card = trigger.closest('.mg-tut-card');
    if (!card) return;
    if (modal.open) return;

    const d = card.dataset;
    const name = d.tutName || '';
    const title = d.tutTitle || name;
    const platform = d.tutPlatform || 'generic';
    const src = d.tutVideo || '';

    lastFocus = trigger;
    shell.dataset.platform = platform;
    if (brandEl) brandEl.innerHTML = brandIcon(platform);
    if (titleEl) titleEl.textContent = title;
    if (platformEl) platformEl.textContent = name;
    if (descEl) descEl.textContent = d.tutDesc || '';
    if (metaEl) {
      // The "press play" hint only makes sense when there is a player.
      metaEl.hidden = !src;
      metaEl.textContent = d.tutDuration ? `${d.tutDuration} · ${defaultMeta}` : defaultMeta;
    }
    video.setAttribute('aria-label', name ? `${name}: ${title}` : title);

    if (src) {
      if (attachedSrc !== src) {
        attachedSrc = src;
        video.src = src;
      }
      if (d.tutPoster) video.setAttribute('poster', d.tutPoster);
      else video.removeAttribute('poster');
      video.hidden = false;
      if (empty) empty.hidden = true;
      if (emptyBg) emptyBg.hidden = true;
      video.load(); // preload="none": metadata only, the file streams when played
    } else {
      // No tutorial uploaded yet → honest "coming soon" panel, never a fake video.
      attachedSrc = '';
      video.pause();
      video.removeAttribute('src');
      video.removeAttribute('poster');
      try { video.load(); } catch { /* no source */ }
      video.hidden = true;
      if (empty) empty.hidden = false;
      if (emptyBg) {
        if (d.tutPoster) { emptyBg.src = d.tutPoster; emptyBg.hidden = false; }
        else { emptyBg.removeAttribute('src'); emptyBg.hidden = true; }
      }
    }

    document.body.classList.add('tut-lock');
    if (supportsDialog) {
      modal.showModal();
    } else {
      modal.classList.add('is-fallback');
      modal.setAttribute('open', '');
      modal.addEventListener('keydown', trapTab);
    }
    closeBtn?.focus({ preventScroll: true });
  };

  const close = () => {
    if (supportsDialog) {
      if (modal.open) modal.close();
    } else {
      release();
    }
  };

  const release = () => {
    video.pause();
    video.removeAttribute('src');
    video.removeAttribute('poster');
    try { video.load(); } catch { /* nothing attached */ }
    attachedSrc = '';
    document.body.classList.remove('tut-lock');
    if (!supportsDialog) {
      modal.classList.remove('is-fallback');
      modal.removeAttribute('open');
      modal.removeEventListener('keydown', trapTab);
    }
    lastFocus?.focus?.({ preventScroll: true });
    lastFocus = null;
  };

  // Fallback-only focus trap (native <dialog> already traps focus).
  const trapTab = (e) => {
    if (e.key !== 'Tab') return;
    const items = [...modal.querySelectorAll('button, [href], video, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.hidden && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  section.addEventListener('click', (e) => {
    const trigger = e.target.closest?.('[data-tut-open]');
    if (trigger) {
      e.preventDefault();
      openFrom(trigger);
    }
  });

  closeBtn?.addEventListener('click', close);
  // <dialog> handles Esc itself; the fallback overlay needs this.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal.classList.contains('is-fallback')) { e.preventDefault(); close(); }
  });
  // Clicking the dimmed area (the dialog itself, outside the glass shell) closes it.
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  modal.addEventListener('close', release);
  modal.addEventListener('cancel', (e) => {
    // Let the native close path run, then restore in the 'close' handler.
    if (!supportsDialog) { e.preventDefault(); close(); }
  });

  // Safety net: if the visitor navigates back/forward with the player open.
  window.addEventListener('pagehide', () => { video.pause(); });
}
