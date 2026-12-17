// Windowed ("virtualized") list rendering for very large collections (1,000+ rows).
// Only rows intersecting the viewport (plus overscan) are in the DOM. Selection/filter state lives
// in the caller's data, not in the DOM, so off-screen rows stay selected. No network access.

// Pure: which item indexes should be mounted for a given scroll position.
export function computeWindow(total, scrollTop, viewport, rowHeight, overscan = 6) {
  if (total <= 0 || rowHeight <= 0) return { start: 0, end: 0 };
  const top = Math.max(0, scrollTop);
  const vh = viewport > 0 ? viewport : 0;
  const first = Math.floor(top / rowHeight);
  const visibleCount = vh ? Math.ceil(vh / rowHeight) : 0;
  const start = Math.max(0, first - overscan);
  const end = Math.min(total, first + visibleCount + overscan + 1);
  return { start, end };
}

// Mount a virtual list into `root` (a scroll container). Returns an API to push data and tear down.
// renderRow(item, index) must return a DOM element (reused across scrolls by position).
export function mountVirtualList(root, opts) {
  const { rowHeight = 64, overscan = 6, renderRow, getKey = (i) => i, onRange } = opts;
  let items = Array.isArray(opts.items) ? opts.items.slice() : [];
  const inner = document.createElement('div');
  inner.style.position = 'relative';
  inner.style.width = '100%';
  root.appendChild(inner);
  let mounted = new Map(); // index -> element

  function render() {
    const total = items.length;
    inner.style.height = `${total * rowHeight}px`;
    const { start, end } = computeWindow(total, root.scrollTop || 0, root.clientHeight || 0, rowHeight, overscan);
    const wanted = new Set();
    for (let i = start; i < end; i++) wanted.add(i);
    for (const [i, el] of mounted) {
      if (!wanted.has(i)) { el.remove(); mounted.delete(i); }
    }
    for (let i = start; i < end; i++) {
      let el = mounted.get(i);
      if (!el) {
        el = renderRow(items[i], i);
        if (!el) continue;
        el.style.position = 'absolute';
        el.style.left = '0';
        el.style.right = '0';
        el.style.top = `${i * rowHeight}px`;
        el.dataset.vindex = String(i);
        el.setAttribute('aria-setsize', String(total));
        el.setAttribute('aria-posinset', String(i + 1));
        el.dataset.key = String(getKey(items[i], i));
        inner.appendChild(el);
        mounted.set(i, el);
      } else {
        el.style.top = `${i * rowHeight}px`;
      }
    }
    if (onRange) onRange({ start, end, total });
  }

  let raf = 0;
  const onScroll = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; render(); }); };
  root.addEventListener('scroll', onScroll, { passive: true });
  const ro = ('ResizeObserver' in window) ? new ResizeObserver(() => render()) : null;
  if (ro) ro.observe(root);

  requestAnimationFrame(render);

  return {
    get count() { return items.length; },
    setItems(next) { items = Array.isArray(next) ? next.slice() : []; render(); },
    scrollToIndex(i) { root.scrollTop = Math.max(0, (i - 1) * rowHeight); render(); },
    refresh() { render(); },
    destroy() { root.removeEventListener('scroll', onScroll); if (ro) ro.disconnect(); inner.remove(); mounted.clear(); if (raf) cancelAnimationFrame(raf); },
  };
}
