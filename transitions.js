// Progressive motion: never hides content or intercepts navigation/actions.
const root = document.documentElement;
const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
const running = new Set();
const revealed = new WeakSet();
const selector = '.qcard, .info-card, .tool-card, .tutorial-card, .rc, .result-card, .modal-box';
const panels = '.rc-panel, .tool-panel, [data-dpanel], .modal, .drawer';
const reduced = () => preference.matches || root.dataset.motion === 'reduce';

function enter(element, delay = 0) {
  if (reduced() || typeof element.animate !== 'function' || element.closest('.hidden')) return;
  const animation = element.animate([
    { opacity: 0, transform: 'translateY(14px) scale(.99)' },
    { opacity: 1, transform: 'translateY(0) scale(1)' },
  ], { duration: 380, delay, easing: 'cubic-bezier(.22,1,.36,1)' });
  running.add(animation);
  const done = () => running.delete(animation);
  animation.onfinish = done;
  animation.oncancel = done;
}

const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
  let index = 0;
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    observer.unobserve(entry.target);
    if (revealed.has(entry.target)) continue;
    revealed.add(entry.target);
    enter(entry.target, Math.min(index++ * 45, 180));
  }
}, { threshold: .08 }) : null;

function discover(node) {
  if (!(node instanceof Element)) return;
  if (node.matches(selector)) observer ? observer.observe(node) : enter(node);
  node.querySelectorAll(selector).forEach((el) => observer ? observer.observe(el) : enter(el));
}
discover(document.body);

// Observe only relevant class changes; no per-frame DOM writes or progress animations.
new MutationObserver((records) => {
  for (const record of records) {
    if (record.type === 'childList') { record.addedNodes.forEach(discover); continue; }
    const el = record.target;
    if (!el.matches(panels)) continue;
    const before = new Set((record.oldValue || '').split(/\s+/));
    const becameVisible = before.has('hidden') && !el.classList.contains('hidden');
    const drawerOpened = el.matches('.drawer') && !before.has('open') && el.classList.contains('open');
    // Drawer already has its own slide transition. Don't replace its transform.
    if (becameVisible && !el.matches('.drawer, .modal')) enter(el);
    if (becameVisible && el.matches('.modal')) {
      const box = el.querySelector('.modal-box');
      if (box) enter(box);
    }
    if (drawerOpened) el.querySelectorAll('.q-item').forEach((card, i) => enter(card, Math.min(i * 35, 140)));
  }
}).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });

function syncMotion() {
  root.classList.toggle('prism-motion-reduced', reduced());
  if (reduced()) { for (const animation of running) animation.cancel(); running.clear(); }
}
preference.addEventListener?.('change', syncMotion);
new MutationObserver(syncMotion).observe(root, { attributes: true, attributeFilter: ['data-motion'] });
syncMotion();
