/* MediaGrab 3.0 — ambient & motion layer (vanilla, no dependencies).
   · lightweight particle field on a single canvas (paused when hidden / reduced-motion)
   · pointer parallax for the floating hero orbs (desktop only, rAF-throttled)
   · IntersectionObserver scroll reveals (works for dynamically rendered cards too)
   · sticky-nav scrolled state
   Replaces the old "UX preferences" add-on. No backend routes, no fake data. */
(() => {
  if (window.__mg3Motion) return;
  window.__mg3Motion = true;
  const root = document.documentElement;
  const mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const mqFine = window.matchMedia('(hover: hover) and (pointer: fine)');
  const reduced = () => mqReduce.matches || root.dataset.motion === 'reduce';

  /* ------------------------------------------------ particle field */
  const canvas = document.getElementById('bgParticles');
  let raf = 0, particles = [], W = 0, H = 0, dpr = 1, running = false;
  const COLORS = ['255,45,120', '168,85,247', '244,63,94', '255,255,255'];
  function sizeCanvas() {
    if (!canvas) return;
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }
  function seed() {
    const n = Math.min(46, Math.max(22, Math.round((W * H) / 34000)));
    particles = Array.from({ length: n }, () => ({
      x: Math.random() * W, y: Math.random() * H,
      r: 0.7 + Math.random() * 1.7,
      vy: 0.06 + Math.random() * 0.22,
      sway: 0.2 + Math.random() * 0.5,
      ph: Math.random() * Math.PI * 2,
      a: 0.12 + Math.random() * 0.3,
      c: COLORS[(Math.random() * COLORS.length) | 0],
    }));
  }
  function tick(t) {
    raf = 0;
    if (!running || !canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    for (const p of particles) {
      p.y -= p.vy;
      p.x += Math.sin(t / 2600 + p.ph) * p.sway * 0.18;
      if (p.y < -6) { p.y = H + 6; p.x = Math.random() * W; }
      const tw = 0.65 + 0.35 * Math.sin(t / 1400 + p.ph);
      ctx.beginPath();
      ctx.fillStyle = `rgba(${p.c},${(p.a * tw).toFixed(3)})`;
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    raf = requestAnimationFrame(tick);
  }
  function startParticles() {
    if (!canvas || running || reduced() || document.hidden) return;
    const bg = root.dataset.bg;
    if (bg === 'solid' || bg === 'image') return;
    sizeCanvas(); seed(); running = true;
    raf = requestAnimationFrame(tick);
  }
  function stopParticles() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (canvas) canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  }
  if (canvas) {
    let rt;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (running) { sizeCanvas(); seed(); } }, 200); }, { passive: true });
    document.addEventListener('visibilitychange', () => (document.hidden ? stopParticles() : startParticles()));
    startParticles();
  }

  /* ------------------------------------------------ hero orb parallax */
  const hero = document.querySelector('.hero');
  const orbs = [...document.querySelectorAll('.hero-orbs .orb')];
  if (hero && orbs.length) {
    let px = 0, py = 0, frame = 0;
    const apply = () => {
      frame = 0;
      for (const o of orbs) {
        const d = +o.dataset.depth || 20;
        o.style.translate = `${(px * d).toFixed(1)}px ${(py * d).toFixed(1)}px`;
      }
    };
    hero.addEventListener('pointermove', (e) => {
      if (reduced() || !mqFine.matches || e.pointerType !== 'mouse') return;
      const r = hero.getBoundingClientRect();
      px = ((e.clientX - r.left) / r.width - 0.5) * 2;
      py = ((e.clientY - r.top) / r.height - 0.5) * 2;
      if (!frame) frame = requestAnimationFrame(apply);
    }, { passive: true });
    hero.addEventListener('pointerleave', () => { px = 0; py = 0; if (!frame) frame = requestAnimationFrame(apply); });
  }

  /* ------------------------------------------------ scroll reveals */
  // '.reveal' first: templates (landing.html) may pre-mark wrappers so they animate even before this script runs
  const SEL = '.reveal, .section-head, .feature, .pcard, .step, .tool-card, .faq details, .info-card, .cta-band, .mgda-card, .mgda-panel, .platform-detail';
  const seen = new WeakSet();
  let io = null;
  function ensureIO() {
    if (io) return io;
    if (typeof IntersectionObserver !== 'function') return null;
    io = new IntersectionObserver((entries) => {
      for (const en of entries) if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    return io;
  }
  function register(el, i) {
    if (seen.has(el)) return;
    seen.add(el);
    if (reduced()) { el.classList.add('reveal', 'in'); return; }
    el.style.setProperty('--rd', `${Math.min(i, 5) * 70}ms`);
    el.classList.add('reveal');
    const observer = ensureIO();
    if (!observer) { el.classList.add('in'); return; }
    observer.observe(el);
  }
  function scan(scope) {
    const list = scope.querySelectorAll ? [...scope.querySelectorAll(SEL)] : [];
    if (scope.matches?.(SEL)) list.unshift(scope);
    const groups = new Map();
    for (const el of list) {
      const p = el.parentElement;
      const i = groups.get(p) || 0;
      groups.set(p, i + 1);
      register(el, i);
    }
  }
  scan(document);
  // catch cards rendered later by app.js / the dashboard
  const mo = new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) scan(n);
  });
  mo.observe(document.body, { childList: true, subtree: true });

  /* ------------------------------------------------ live systems status (real /api/health, no vanity counts) */
  const status = document.getElementById('topStatus');
  if (status) {
    const label = status.querySelector('.status-text');
    const bn = document.documentElement.lang === 'bn';
    const paint = (online) => {
      status.dataset.state = online ? 'online' : 'offline';
      if (label) label.textContent = online ? (bn ? 'সিস্টেম অনলাইন' : 'Systems online') : (bn ? 'সিস্টেম অফলাইন' : 'Systems offline');
      status.title = online ? '/api/health OK' : '/api/health unreachable';
    };
    fetch('/api/health', { cache: 'no-store' }).then(r => paint(r.ok)).catch(() => paint(false));
  }

  /* ------------------------------------------------ app chrome scrolled state */
  const nav = document.querySelector('.topbar') || document.querySelector('.nav');
  if (nav) {
    let nf = 0;
    const onScroll = () => {
      if (nf) return;
      nf = requestAnimationFrame(() => { nf = 0; nav.classList.toggle('scrolled', window.scrollY > 10); });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  /* ------------------------------------------------ react to the in-app motion toggle */
  new MutationObserver(() => {
    if (reduced()) { stopParticles(); document.querySelectorAll('.reveal:not(.in)').forEach((el) => el.classList.add('in')); }
    else startParticles();
  }).observe(root, { attributes: true, attributeFilter: ['data-motion', 'data-bg'] });
  mqReduce.addEventListener?.('change', () => (reduced() ? stopParticles() : startParticles()));
})();
