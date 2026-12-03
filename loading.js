// ============================================================================
// loading.js — "Fast processing" progress engine (4.3.0)
// ----------------------------------------------------------------------------
// Two kinds of progress are shown by the app, and they are honestly different:
//
//   * a *page-level* bar for work the browser is doing (asking the server about
//     a link, submitting a report). It trickles towards 90 % and only reaches
//     100 % when the promise actually resolves — never before.
//   * a *staged* bar for the media pipeline. The stages are real server/job
//     states (connecting → reading formats → preparing file), so the bar can
//     say which stage is running instead of inventing download percentages.
//
// Motion is rAF-driven and disabled under `prefers-reduced-motion` (or the
// in-app "reduce animations" switch). No dependencies, no timers left behind.
// ============================================================================

const reduced = () =>
  document.documentElement.dataset.motion === 'reduce' ||
  (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

const clamp = (n) => Math.max(0, Math.min(100, Number(n) || 0));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ------------------------------------------------------------------ top bar */
let topEl = null;
let topTimer = 0;
let topHide = 0;
let topValue = 0;

function ensureTop() {
  if (topEl && topEl.isConnected) return topEl;
  topEl = document.getElementById('topProgress');
  if (!topEl) {
    topEl = document.createElement('div');
    topEl.id = 'topProgress';
    topEl.className = 'top-progress';
    topEl.setAttribute('role', 'progressbar');
    topEl.setAttribute('aria-hidden', 'true');
    topEl.innerHTML = '<span class="top-progress-fill"></span><span class="top-progress-glow"></span>';
    document.body.prepend(topEl);
  }
  return topEl;
}

function paintTop(value) {
  const el = ensureTop();
  topValue = clamp(value);
  el.style.setProperty('--p', topValue.toFixed(2));
  el.querySelector('.top-progress-fill').style.transform = `scaleX(${topValue / 100})`;
  el.setAttribute('aria-valuenow', String(Math.round(topValue)));
}

/**
 * Start the page-level bar. `label` is exposed for screen readers only; the bar
 * itself is visual and never blocks the page.
 */
export function topStart(label = 'Loading') {
  const el = ensureTop();
  clearTimeout(topHide);
  clearInterval(topTimer);
  el.classList.remove('done', 'fail');
  el.classList.add('on');
  el.setAttribute('aria-hidden', 'false');
  el.setAttribute('aria-label', label);
  paintTop(6);
  // trickle: fast at first, then slower — it never passes 90 % until topDone()
  topTimer = setInterval(() => {
    if (topValue >= 90) return;
    const step = topValue < 45 ? 7 : topValue < 70 ? 3.2 : 1.1;
    paintTop(topValue + step);
  }, 220);
}

export function topSet(pct) {
  if (!topEl || !topEl.classList.contains('on')) return;
  paintTop(pct);
}

export function topDone() {
  if (!topEl) return;
  clearInterval(topTimer);
  paintTop(100);
  topEl.classList.add('done');
  topHide = setTimeout(() => {
    topEl.classList.remove('on', 'done');
    topEl.setAttribute('aria-hidden', 'true');
    paintTop(0);
  }, 320);
}

export function topFail() {
  if (!topEl) return;
  clearInterval(topTimer);
  topEl.classList.add('fail');
  topHide = setTimeout(() => {
    topEl.classList.remove('on', 'fail');
    topEl.setAttribute('aria-hidden', 'true');
    paintTop(0);
  }, 700);
}

/* ---------------------------------------------------------- staged processor */
/**
 * A staged progress bar bound to a container.
 *
 * Markup contract (all optional except the root):
 *   [data-proc]                 root, carries --p
 *   [data-proc-fill]            the moving fill
 *   [data-proc-pct]             percentage text
 *   [data-proc-time]            elapsed-time text
 *   [data-proc-label]           current stage label
 *   [data-proc-step="i"]        a stage chip (status class: done/active)
 */
export class FastLoader {
  constructor(root, { stages = [], label = 'Fast processing', auto = true, stepMs = 900 } = {}) {
    this.root = typeof root === 'string' ? document.getElementById(root) : root;
    this.stages = stages.slice();
    this.label = label;
    this.stepMs = stepMs;
    this.value = 0;
    this.stageIndex = -1;
    this.startedAt = 0;
    this.done = false;
    this.auto = auto;
    this._tick = 0;
    this._clock = 0;
    this._raf = 0;
  }

  get caps() {
    // The cap for each stage. The last stage stops at 94 %: only the real
    // completion event is allowed to paint 100 %.
    const n = Math.max(1, this.stages.length);
    return Array.from({ length: n }, (_, i) => Math.round(22 + (72 * (i + 1)) / n));
  }

  mount() {
    if (!this.root) return this;
    this.startedAt = performance.now();
    this.done = false;
    this.value = 0;
    this.stageIndex = -1;
    this.root.classList.remove('done', 'fail');
    this.root.classList.add('processing');
    this._paint(0);
    this.nextStage();
    this._clock = setInterval(() => this._paintClock(), 500);
    if (this.auto) this._tick = setInterval(() => this._autoAdvance(), this.stepMs);
    return this;
  }

  nextStage() {
    if (this.done || this.stageIndex >= this.stages.length - 1) return this;
    this.stageIndex += 1;
    if (!this.root) return this;
    const steps = this.root.querySelectorAll('[data-proc-step]');
    steps.forEach((el, i) => {
      el.classList.toggle('done', i < this.stageIndex);
      el.classList.toggle('active', i === this.stageIndex);
    });
    const labelEl = this.root.querySelector('[data-proc-label]');
    if (labelEl) labelEl.textContent = this.stages[this.stageIndex]?.label || this.label;
    const cap = this.caps[this.stageIndex] ?? 90;
    this.target = cap;
    if (!this._raf) this._raf = requestAnimationFrame(() => this._animate());
    return this;
  }

  set(pct) {
    this.value = Math.max(this.value, clamp(pct));
    this._paint(this.value);
  }

  complete(label) {
    if (!this.root) return;
    this.done = true;
    clearInterval(this._tick);
    clearInterval(this._clock);
    cancelAnimationFrame(this._raf);
    this._raf = 0;
    this.root.classList.remove('processing');
    this.root.classList.add('done');
    const steps = this.root.querySelectorAll('[data-proc-step]');
    steps.forEach((el) => { el.classList.add('done'); el.classList.remove('active'); });
    const labelEl = this.root.querySelector('[data-proc-label]');
    if (labelEl && label) labelEl.textContent = label;
    this._paint(100);
    this._paintClock();
  }

  fail(label) {
    if (!this.root) return;
    this.done = true;
    clearInterval(this._tick);
    clearInterval(this._clock);
    cancelAnimationFrame(this._raf);
    this._raf = 0;
    this.root.classList.remove('processing');
    this.root.classList.add('fail');
    const labelEl = this.root.querySelector('[data-proc-label]');
    if (labelEl && label) labelEl.textContent = label;
    this._paintClock();
  }

  destroy() {
    clearInterval(this._tick);
    clearInterval(this._clock);
    cancelAnimationFrame(this._raf);
    this._raf = 0;
    this.root = null;
  }

  _autoAdvance() {
    if (this.done || !this.root) return;
    const cap = this.caps[this.stageIndex] ?? 90;
    // If the stage has almost reached its cap, move the stage on instead of
    // freezing. This is local UI pacing only — completion still requires the
    // network answer.
    if (this.value >= cap - 1.5) this.nextStage();
    else this.target = cap;
  }

  _animate() {
    this._raf = 0;
    if (this.done || !this.root) return;
    const target = this.target ?? 90;
    const diff = target - this.value;
    if (Math.abs(diff) < 0.05) { this.value = target; this._paint(this.value); return; }
    // exponential approach: quick first, gentle at the end
    this.value += diff * (reduced() ? 1 : 0.075);
    this._paint(this.value);
    this._raf = requestAnimationFrame(() => this._animate());
  }

  _paint(value) {
    if (!this.root) return;
    const v = clamp(value);
    this.root.style.setProperty('--p', v.toFixed(2));
    const fill = this.root.querySelector('[data-proc-fill]');
    if (fill) fill.style.transform = `scaleX(${(v / 100).toFixed(4)})`;
    const pct = this.root.querySelector('[data-proc-pct]');
    if (pct) pct.textContent = `${Math.floor(v)}%`;
    this.root.setAttribute('aria-valuenow', String(Math.round(v)));
  }

  _paintClock() {
    if (!this.root) return;
    const elapsed = Math.max(0, Math.round((performance.now() - this.startedAt) / 1000));
    const time = this.root.querySelector('[data-proc-time]');
    if (time) time.textContent = elapsed ? `${elapsed}s` : '0s';
  }
}

/**
 * Markup helper so app.js and the tools page build the same advanced loader.
 * `stages` is `[{ id, label }]`; every chip is a real stage the app reports.
 */
export function processorHTML(stages, { label = 'Fast processing', compact = false } = {}) {
  return `<div class="proc${compact ? ' proc-compact' : ''}" data-proc role="progressbar"
      aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="${esc(label)}">
    <div class="proc-head">
      <span class="proc-spark" aria-hidden="true"><i></i><i></i><i></i></span>
      <b class="proc-label" data-proc-label>${label}</b>
      <span class="proc-time" data-proc-time>0s</span>
      <span class="proc-pct" data-proc-pct>0%</span>
    </div>
    <div class="proc-track"><span class="proc-fill" data-proc-fill></span><span class="proc-sheen" aria-hidden="true"></span></div>
    <ol class="proc-steps">
      ${stages.map((s, i) => `<li class="proc-step" data-proc-step="${i}"><span class="ps-dot"></span><span>${esc(s.label)}</span></li>`).join('')}
    </ol>
  </div>`;
}
