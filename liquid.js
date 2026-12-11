// ============================================================================
// liquid.js — v4.0.0 progress engine
// ----------------------------------------------------------------------------
// What this replaces: the queue bar used to be a plain rectangle whose width
// jumped in ~1 s steps to whatever integer the server last reported. Two things
// were wrong with that, and neither is a CSS problem:
//
//   1. *Jumping.* The value only changes when a poll lands, so the bar teleports
//      and then sits still. Here every unit animates from its current value to
//      the reported one using elapsed animation-frame time, so motion is
//      continuous at display refresh rate no matter how slow the network is.
//   2. *Undershoot.* Raw byte counts jitter (a stalled fragment, a CDN switch),
//      which made the bar stutter or go backwards. The displayed value is a
//      monotonic floor: it never moves back until the job actually restarts.
//
// The liquid look is CSS (a sheen, a meniscus highlight and a slow wobble); the
// motion here is the part that has to be computed. Everything is disabled when
// the visitor asks for reduced motion — the bar then simply sets the width.
//
// Precision: the readout is deliberately *not* "nanosecond". A progress value
// arrives at most once per poll (~0.9 s while bytes move). Printing nine decimal
// places would be inventing digits the server never measured. What is shown is
// the honest maximum: whole percent, one decimal for the last stretch, bytes,
// an averaged MB/s and a real ETA.
// ============================================================================

const REDUCED = () =>
  document.documentElement.dataset.motion === 'reduce' ||
  (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

/** value → spring state, keyed by element so a re-render doesn't reset the motion. */
const springs = new WeakMap();
let raf = 0;

// Only moving bars need a frame. Inactive state is held weakly by element.
const moving = new Set();
function tick(now) {
  raf = 0;
  for (const s of moving) {
    if (!s.el.isConnected) { moving.delete(s); continue; }
    const elapsed = Math.max(0, now - s.last);
    s.last = now;
    s.v += (s.target - s.v) * (1 - Math.exp(-elapsed / 150));
    if (s.target - s.v < 0.05 || REDUCED()) s.v = s.target;
    paint(s.el, s);
    if (s.v === s.target) moving.delete(s);
  }
  if (moving.size) raf = requestAnimationFrame(tick);
}

function paint(el, s) {
  const v = Math.max(0, Math.min(100, s.v));
  el.style.setProperty('--p', v.toFixed(2));
  if (s.bar) s.bar.style.width = `${v.toFixed(2)}%`;
  if (s.ring) s.ring.setAttribute('stroke-dashoffset', String(100 - v));
  if (s.num && s.fmt) s.num.textContent = s.fmt(v);
}

/** Animate `el` (a `.progress` element, or any node carrying `--p`) towards `pct`. */
export function springTo(el, pct, { fmt, num, bar, ring } = {}) {
  if (!el) return;
  const key = el;
  const target = Math.max(0, Math.min(100, Number(pct) || 0));
  const fill = bar || el.querySelector('.bar');
  let s = springs.get(el);
  if (!s) {
    const width = fill?.style.width;
    const initial = width?.endsWith('%') ? parseFloat(width) : target;
    s = { el, v: Number.isFinite(initial) ? Math.min(initial, target) : target, target };
    springs.set(el, s);
  }
  s.target = Math.max(target, s.target);
  Object.assign(s, { bar: fill, fmt, num, ring });
  if (REDUCED() || s.v === s.target) {
    s.v = s.target;
    moving.delete(s);
    paint(el, s);
    return;
  }
  if (!moving.has(s)) s.last = performance.now();
  moving.add(s);
  if (!raf) raf = requestAnimationFrame(tick);
}

export function resetSpring(el, pct = 0) {
  if (!el) return;
  const s = springs.get(el);
  if (s) {
    moving.delete(s);
    s.v = s.target = pct;
    paint(el, s);
  }
}

/**
 * Human progress numbers for one job tick.
 * `pct`      — 0..100, one decimal only while the value is still moving in the last 10 %
 * `speed`    — averaged bytes/s (falls back to the instantaneous one)
 * `left`     — "12.4 MB of 48.0 MB" using the real byte counts when the server has them
 * `eta`      — seconds, only when a total is known; otherwise omitted rather than guessed
 */
export function progressReadout(job, fmtBytes, fmtDur) {
  const pct = Number(job.pct ?? job.progress ?? 0) || 0;
  const done = pct >= 99.95;
  const shown = done ? 100 : (pct >= 90 ? Math.floor(pct * 10) / 10 : Math.floor(pct));
  const speed = job.speed_avg || job.speed || 0;
  const left = job.downloaded
    ? `${fmtBytes(job.downloaded)}${job.total ? ' / ' + fmtBytes(job.total) : ''}`
    : '';
  let eta = null;
  if (!done && job.total && job.downloaded && speed > 0) {
    eta = Math.max(1, Math.round((job.total - job.downloaded) / speed));
  } else if (!done && job.eta != null) {
    eta = job.eta;
  }
  return { pct, shown, done, speed, left, eta, indeterminate: !job.total && pct === 0 };
}
