/* MediaGrab 3.0 — micro-interactions (lean subset of the former "button effects" add-on).
   Keeps: ripple on primary buttons, press feedback, copy → check icon morph, arrow nudge.
   Removed for performance/restraint: magnetic pull, elastic squash, liquid blobs, infinite
   gradient/glow loops, bounce. Pure front-end, no network, respects reduced motion. */
import { icon } from './icons.js';

const root = document.documentElement;
const mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
const reduced = () => mqReduce.matches || root.dataset.motion === 'reduce';

/* ------------------------------------------------------------------ which buttons get which effects */
const MAP = [
  ['.btn-primary, .btn-dl, .sb-go', 'ripple press'],
  ['.btn-ghost, .icon-btn, .chip-btn, .mgda-btn', 'press'],
  ['[data-copy]', 'morph'],
];
const ARROW = '12 5 19 12 12 19';

function markArrows(el) {
  el.querySelectorAll('svg').forEach((svg) => { if (svg.innerHTML.includes(ARROW)) svg.classList.add('mgfx-arrow-ic'); });
}
function decorate(scope) {
  for (const [selector, effects] of MAP) {
    const list = [...scope.querySelectorAll(selector)];
    if (scope.matches?.(selector)) list.push(scope);
    for (const el of list) {
      if (el.classList.contains('fxb')) continue;
      el.classList.add('fxb', ...effects.split(' ').map((n) => `fx-${n}`));
      markArrows(el);
    }
  }
}

/* ------------------------------------------------------------------ ripple (pointer + keyboard activation) */
function ripple(el, x, y) {
  const r = el.getBoundingClientRect();
  const size = Math.max(r.width, r.height) * 2;
  const dot = document.createElement('span');
  dot.className = 'mgfx-ripple';
  dot.style.cssText = `width:${size}px;height:${size}px;left:${x - r.left - size / 2}px;top:${y - r.top - size / 2}px`;
  el.appendChild(dot);
  dot.addEventListener('animationend', () => dot.remove(), { once: true });
  setTimeout(() => dot.remove(), 900);
}
document.addEventListener('pointerdown', (e) => {
  if (reduced() || e.button > 0) return;
  const el = e.target.closest?.('.fx-ripple:not([disabled])');
  if (el) ripple(el, e.clientX, e.clientY);
}, { passive: true });
document.addEventListener('click', (e) => {
  if (reduced() || e.detail !== 0) return;  // keyboard activation → ripple from the centre
  const el = e.target.closest?.('.fx-ripple:not([disabled])');
  if (el) { const r = el.getBoundingClientRect(); ripple(el, r.left + r.width / 2, r.top + r.height / 2); }
}, { passive: true });

/* ------------------------------------------------------------------ icon morph (copy → check) */
function morph(btn) {
  const svg = btn.querySelector('svg.i:not(.mgfx-morph-in)');
  if (!svg || btn.dataset.fxBusy) return;
  const extra = (svg.getAttribute('class') || '').replace(/^i\b\s*/, '').replace(/mgfx-arrow-ic/, '').trim();
  const tpl = document.createElement('template');
  tpl.innerHTML = icon(btn.dataset.fxMorph || 'check', extra);
  const next = tpl.content.firstElementChild;
  next.classList.add('mgfx-morph-in');
  btn.dataset.fxBusy = '1';
  svg.replaceWith(next);
  setTimeout(() => {
    if (next.isConnected) next.replaceWith(svg);
    delete btn.dataset.fxBusy;
  }, 1300);
}
document.addEventListener('click', (e) => {
  const btn = e.target.closest?.('.fx-morph, [data-fx-morph]');
  if (btn) morph(btn);
});

/* ------------------------------------------------------------------ keep new buttons decorated (queue items, cards) */
const pending = new Set();
let timer = 0;
function flush() {
  timer = 0;
  for (const node of pending) if (node.isConnected) decorate(node);
  pending.clear();
}
new MutationObserver((muts) => {
  for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) pending.add(n);
  if (pending.size && !timer) timer = setTimeout(flush, 120);
}).observe(document.body, { childList: true, subtree: true });

decorate(document.body);
window.MediaGrabFX = { decorate };
