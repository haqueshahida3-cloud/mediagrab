// ============================================================================
// liquid.js — v4.0.0 progress engine
// ----------------------------------------------------------------------------
// What this replaces: the queue bar used to be a plain rectangle whose width
// jumped in ~1 s steps to whatever integer the server last reported. Two things
// were wrong with that, and neither is a CSS problem:
//
//   1. *Jumping.* The value only changes when a poll lands, so the bar teleports
//      and then sits still. Here every unit animates from its current value to
//      the reported one on a critically-damped spring (rAF), so motion is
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

const STIFFNESS = 0.16;   // 0..1 per frame; higher = snappier
const DAMPING = 0.72;

function tick() {
  raf = 0;
  let active = 0;
  const now = performance.now();
  for (const [, s] of springEntries) {
    const el = s.el;
    if (!el || !el.isConnected) { springEntries.delete(s.key); continue; }
    const target = s.target;
    // critically-damped spring: velocity accumulates towards the target, damping bleeds it off.
    // (Multiplying the position by DAMPING — the obvious one-liner — actually moves *away* from a target
    // above the current value, which made the bar dip before it climbed.)
    s.vel = (s.vel || 0) * DAMPING + (target - s.v) * STIFFNESS;
    s.v += s.vel;
    if (s.v > target) { s.v = target; s.vel = 0; }
    if (Math.abs(target - s.v) < 0.05) { s.v = target; s.vel = 0; }
    paint(el, s);
    if (s.v !== target) active++;
  }
  if (active) raf = requestAnimationFrame(tick);
}
const springEntries = new Map();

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
  if (REDUCED()) { paint(el, { v: target, bar: bar || el.querySelector('.bar'), num, fmt, ring }); return; }
  let s = springEntries.get(key);
  if (!s) {
    s = { key, el, v: target, vel: 0, target, bar, num, fmt, ring };
    springEntries.set(key, s);
  }
  // Monotonic: the displayed value never travels backwards. A slightly lower number from the next
  // poll is measurement noise (a stalled fragment, a CDN switch) — not lost progress. A real restart
  // calls resetSpring() first, which is the only sanctioned way to go back to zero.
  s.target = Math.max(target, s.v);
  s.bar = bar || el.querySelector('.bar') || s.bar;
  s.num = num || s.num;
  s.fmt = fmt || s.fmt;
  if (!raf) raf = requestAnimationFrame(tick);
}

/** Force the displayed value (used when a job restarts or is cancelled). */
export function resetSpring(el, pct = 0) {
  if (!el) return;
  const s = springEntries.get(el);
  if (s) { s.v = s.target = pct; paint(el, s); }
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
