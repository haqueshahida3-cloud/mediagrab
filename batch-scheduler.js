// Bulk scheduler & batch engine — local orchestration of the client pending queue.
// It never creates server jobs by itself; it only decides WHEN the existing pump may submit,
// how many may run at once, how many times a failed item may retry, and whether to wait for an off-peak window.
// All timestamps are local; this is a preference, not a guaranteed delivery time.

export function defaultScheduler() {
  return {
    enabled: false,
    maxConcurrent: 3,      // cap on active in-flight submissions (overrides the parallel setting when enabled)
    maxRetries: 3,         // retry budget per pending item (network/uncertain excluded — those use Recovery Center)
    offPeakOnly: false,    // if true, only submit inside the quiet window below
    windowStart: 22,       // hour 0-23 the quiet window opens
    windowEnd: 6,          // hour 0-23 the quiet window closes (may wrap past midnight)
  };
}

export function loadScheduler(store) {
  try {
    const saved = store.get('scheduler', null);
    if (!saved || typeof saved !== 'object') return defaultScheduler();
    return { ...defaultScheduler(), ...saved };
  } catch { return defaultScheduler(); }
}

export function saveScheduler(store, s) { store.set('scheduler', s); }

// Inclusive-of-start, exclusive-of-end hour window that may wrap midnight (e.g. 22 -> 6).
export function inOffPeakWindow(s, hour) {
  const start = ((s.windowStart % 24) + 24) % 24;
  const end = ((s.windowEnd % 24) + 24) % 24;
  if (start === end) return true; // no window configured
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end;
}

// Milliseconds from `now` until the off-peak window opens (0 if already inside or disabled).
export function msUntilWindowStart(s, now = Date.now()) {
  if (!s.offPeakOnly) return 0;
  const hour = new Date(now).getHours();
  if (inOffPeakWindow(s, hour)) return 0;
  const start = ((s.windowStart % 24) + 24) % 24;
  const current = hour;
  let delta = (start - current + 24) % 24;
  if (delta === 0) delta = 24;
  const minutes = delta * 60 - new Date(now).getMinutes();
  return Math.max(0, minutes * 60000);
}

// Whether the pump may submit right now. When disabled, behaves like the app's default (only the
// concurrency cap supplied by `parallelCap` applies).
export function canSubmitNow(s, activeCount, now = Date.now()) {
  if (!s.enabled) return true;
  if (activeCount >= s.maxConcurrent) return false;
  if (s.offPeakOnly && !inOffPeakWindow(s, new Date(now).getHours())) return false;
  return true;
}

// Whether a failed (non-429/non-uncertain) pending item may be retried, given prior attempts.
// When the scheduler is disabled we preserve the app's default: a failed pending item is dropped
// (no automatic retry). Retry budgets only apply once the scheduler is enabled.
export function canRetry(s, attempts = 0) {
  if (!s.enabled) return false;
  return attempts < s.maxRetries;
}

// Concurrency cap the pump should honour: scheduler's when enabled, otherwise the app's parallel setting.
export function concurrencyCap(s, parallelCap) {
  return s.enabled ? Math.min(5, Math.max(1, s.maxConcurrent)) : parallelCap;
}
