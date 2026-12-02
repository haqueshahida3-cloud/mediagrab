// MediaGrab — Comment Viewer for the download result panel.
//
// Placement: the result card already prints "7.1K comments". That number is a platform counter, not proof
// that the comment records are readable, so this module adds a "View comments" button next to it and opens a
// viewer that only ever renders records that came back from /api/comments.
//
// Rules this file keeps:
//   * nothing is fabricated — a field the platform did not return is simply not rendered;
//   * the platform total and the retrieved count are shown separately, and "20 of 7,100" appears only when
//     both numbers are genuinely known;
//   * unavailable platforms get an explanation, never an empty list pretending to be real;
//   * YouTube never reaches this module (the button is not rendered for it).
import { $, esc, icon as iconv, toast, ui, localDigits, fmtCompact, t, hydrateIcons } from './core.js';
import { CI } from './comments-i18n.js';

const STR = CI[ui.lang === 'bn' ? 'bn' : 'en'];
const V = (key, vars) => {
  let s = STR[`cv.${key}`] || STR[key] || key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
};
const group = (n) => Number(n ?? 0).toLocaleString(ui.lang === 'bn' ? 'bn-BD' : 'en-US');
const num = (n) => localDigits(group(n));
const SUPPORTED = new Set(['facebook', 'instagram', 'tiktok', 'twitter']);
const pfLabel = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', twitter: 'X' };

const PAGE = 25;                 // records fetched per platform page
const MAX_PAGES = 8;             // hard stop so "Load more" can never loop forever

const state = {
  open: false,
  url: '',
  platform: '',
  comments: [],                  // normalised records, as returned by the API
  seen: new Set(),
  page: 0,
  cursor: null,                  // the platform cursor that continues the current collection
  nextCursor: null,
  platformTotal: null,
  support: null,
  reason: '',
  status: 'idle',                // idle | loading | ready | unavailable | error
  sort: 'newest',                // newest | likes
  query: '',
  loadingMore: false,
  replies: new Map(),            // commentId -> {state, items, reason, hasMore}
  profiles: new Map(),           // commentId -> resolved profile url (async lookup)
  controller: null,
  profileMode: false,            // the URL was a profile, not a post
  repliesOk: false,              // the server can read *this* post's per-comment replies (not just counts)
};

/* ---------------------------------------------------------------- helpers */
const fmtWhen = (iso) => {
  if (!iso) return '';
  const d = new Date(/^\d+$/.test(String(iso)) ? Number(iso) * 1000 : iso);
  if (Number.isNaN(d.getTime())) return '';
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff >= 0 && diff < 86400) {
    const rtf = new Intl.RelativeTimeFormat(ui.lang === 'bn' ? 'bn' : 'en', { numeric: 'auto' });
    return diff < 3600 ? rtf.format(-Math.max(1, Math.round(diff / 60)), 'minute')
      : rtf.format(-Math.max(1, Math.round(diff / 3600)), 'hour');
  }
  return d.toLocaleDateString(ui.lang === 'bn' ? 'bn-BD' : 'en-US',
    { year: 'numeric', month: 'short', day: 'numeric' });
};

const initials = (name) => (String(name || '?').trim()[0] || '?').toUpperCase();

const byNewest = (a, b) => {
  const ta = a.created_at ? new Date(a.created_at).getTime() || 0 : -1;
  const tb = b.created_at ? new Date(b.created_at).getTime() || 0 : -1;
  return tb - ta;
};
const byLikes = (a, b) => {
  if (a.likes == null && b.likes == null) return byNewest(a, b);
  if (a.likes == null) return 1;          // unknown never outranks a known value
  if (b.likes == null) return -1;
  return b.likes - a.likes || byNewest(a, b);
};

function visible() {
  const q = state.query.trim().toLowerCase();
  let rows = q
    ? state.comments.filter((c) => (c.text || '').toLowerCase().includes(q)
      || (c.author || '').toLowerCase().includes(q)
      || (c.author_handle || '').toLowerCase().includes(q))
    : state.comments.slice();
  return rows.sort(state.sort === 'likes' ? byLikes : byNewest);
}

/* ---------------------------------------------------------------- the button in the result panel */
/** Rendered next to the comment stat by app.js. Returns '' for platforms/records we cannot support. */
export function commentsButton(platform, url, commentCount, hint) {
  if (!SUPPORTED.has(platform) || !url) return '';
  const label = commentCount != null ? V('view') : V('viewMaybe');
  const h = hint ? ` data-hint="${esc(encodeURIComponent(JSON.stringify(hint)))}"` : '';
  return `<button class="stat stat-btn" type="button" data-comments-view="${esc(url)}" data-platform="${esc(platform)}"${h}
      title="${esc(V('openTitle'))}">${iconv('message')}${esc(label)}</button>`;
}

/** app.js keeps the stat row as a string; this turns the count into the count + button pair. */
export function commentStat(platform, url, commentCount, hint) {
  if (!SUPPORTED.has(platform) || !url) return '';
  const count = commentCount != null
    ? `<span class="stat">${iconv('message')}${esc(fmtCompact(commentCount))}</span>` : '';
  return count + commentsButton(platform, url, commentCount, hint);
}

/** A ready-to-render trigger for any surface outside the result panel (e.g. a queue card).
 *
 * It is the same button the result panel uses, so one delegated listener opens the viewer and there is exactly
 * one code path — nothing about the comment feature is duplicated for the download list.
 */
export function viewerButton(url, platform, hint, { cls = 'chip-btn', label = null, glyph = 'message' } = {}) {
  if (!SUPPORTED.has(platform) || !url) return '';
  const h = hint ? ` data-hint="${esc(encodeURIComponent(JSON.stringify(hint)))}"` : '';
  return `<button class="${esc(cls)}" type="button" data-comments-view="${esc(url)}" data-platform="${esc(platform)}"${h}
      title="${esc(V('openTitle'))}">${iconv(glyph)}${esc(label || V('view'))}</button>`;
}

/** The tiny hint the server may use to refine the content type (carousel / photo / video).
 *
 * It carries only shape information the downloader already derived — never a count and never a comment.
 * `carousel` is knowable from the photo collection; everything else the server re-derives itself.
 */
export function contentHint(d) {
  if (!d) return null;
  // A gallery payload already tells us it is multi-item (carousel / album on IG and FB).
  const items = d.type === 'gallery' ? (d.count || (Array.isArray(d.items) ? d.items.length : 0)) : 0;
  const hint = {
    media_type: d.media_type || null,
    entries: items > 1 ? items : null,
    has_video: Array.isArray(d.video) && d.video.length > 0,
    ext: d.ext || null,
  };
  return hint.media_type || hint.entries || hint.has_video ? hint : null;
}

// Clicks are handled by one delegated listener at the bottom of this module: the result panel is re-rendered
// constantly, so per-button listeners would leak and could double-fire with the delegation.

/* ---------------------------------------------------------------- overlay */
function overlay() {
  let el = $('#cvOverlay');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'cvOverlay';
  el.className = 'cv-overlay hidden';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'cvTitle');
  el.innerHTML = `
    <div class="cv-sheet" role="document">
      <header class="cv-head">
        <div class="cv-head-main">
          <h2 id="cvTitle">${esc(V('title'))}</h2>
          <p class="cv-sub" id="cvSub"></p>
        </div>
        <button class="icon-btn" id="cvClose" type="button" aria-label="${esc(V('close'))}">${iconv('x')}</button>
      </header>
      <div class="cv-toolbar" id="cvToolbar">
        <div class="cv-search">
          ${iconv('search')}
          <input type="search" id="cvSearch" placeholder="${esc(V('search'))}" aria-label="${esc(V('search'))}"
                 autocomplete="off" enterkeyhint="search">
        </div>
        <div class="cv-sorts" role="group" aria-label="${esc(V('sort'))}">
          <button type="button" class="chip-btn" data-sort="newest">${esc(V('newest'))}</button>
          <button type="button" class="chip-btn" data-sort="likes">${esc(V('liked'))}</button>
        </div>
      </div>
      <div class="cv-body" id="cvBody"></div>
      <footer class="cv-foot" id="cvFoot"></footer>
    </div>`;
  document.body.appendChild(el);
  hydrateIcons(el);
  $('#cvClose', el).addEventListener('click', close);
  el.addEventListener('click', (e) => { if (e.target === el) close(); });
  $('#cvSearch', el).addEventListener('input', (e) => {
    state.query = e.target.value;
    renderList();
  });
  el.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
    if (state.sort === b.dataset.sort) return;
    state.sort = b.dataset.sort;
    renderList();
  }));
  document.addEventListener('keydown', (e) => {
    if (!state.open) return;
    if (e.key === 'Escape') { close(); return; }
    // keep focus inside the dialog
    if (e.key === 'Tab') {
      const f = [...el.querySelectorAll('button, [href], input, [tabindex]:not([tabindex="-1"])')]
        .filter((n) => !n.disabled && n.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  return el;
}

export function open(url, platform, hint) {
  const el = overlay();
  el.classList.remove('hidden');
  document.body.classList.add('cv-lock');
  state.open = true;
  state.url = url;
  state.platform = platform || '';
  state.comments = []; state.seen = new Set(); state.page = 0; state.nextCursor = null; state.cursor = null;
  state.platformTotal = null; state.support = null; state.reason = ''; state.profileMode = false;
  state.sort = 'newest'; state.query = '';
  state.hint = hint || null;
  state.contentLabel = '';
  state.resolvedUrl = null;
  state.fix = null; state.kind = null; state.notice = null; state.repliesOk = false;
  state.replies = new Map(); state.profiles = new Map();
  const search = $('#cvSearch', el);
  if (search) search.value = '';
  syncSortButtons();
  load();
  setTimeout(() => $('#cvClose', el)?.focus(), 30);
}

export function close() {
  const el = $('#cvOverlay');
  if (!el) return;
  state.controller?.abort();
  el.classList.add('hidden');
  document.body.classList.remove('cv-lock');
  state.open = false;
  state.comments = []; state.seen = new Set(); state.replies = new Map(); state.profiles = new Map();
}

function syncSortButtons() {
  const el = $('#cvOverlay');
  el?.querySelectorAll('[data-sort]').forEach((b) => b.classList.toggle('primary', b.dataset.sort === state.sort));
}

/* ---------------------------------------------------------------- data */
async function load({ refresh = false } = {}) {
  const el = overlay();
  state.status = 'loading';
  $('#cvToolbar', el).classList.add('hidden');
  renderSkeleton();
  state.controller?.abort();
  state.controller = new AbortController();
  try {
    const params = new URLSearchParams({ url: state.url, limit: String(PAGE) });
    const h = state.hint;
    if (h) {
      if (h.media_type) params.set('media_type', h.media_type);
      if (h.entries) params.set('entries', String(h.entries));
      if (h.has_video) params.set('has_video', 'true');
    }
    if (refresh) params.set('refresh', 'true');
    const res = await fetch(`/api/comments/analytics?${params}`, {
      headers: { accept: 'application/json' }, signal: state.controller.signal,
    });
    if (res.status === 429) throw Object.assign(new Error(V('rateLimited')), { status: 429 });
    if (!res.ok) throw new Error(V('loadFailed'));
    const data = await res.json();
    state.support = data.support || null;

    if (data.status === 'excluded') {
      state.status = 'unavailable'; state.reason = data.reason || V('excluded'); renderBody(); return;
    }
    if (data.status === 'ok' && Array.isArray(data.posts)) {   // profile link → list its posts
      state.profileMode = true;
      state.status = 'ready';
      state.reason = data.reason || '';
      state.comments = data.posts || [];
      renderBody();
      return;
    }
    state.contentLabel = data.content_label || '';
    state.resolvedUrl = data.resolved_url || null;   // a share link's real target, shown in the header
    state.notice = data.notice || null;              // the platform's own caveat (e.g. X's 7-day window)
    state.repliesOk = !!data.replies_available;      // counts ≠ readable reply records
    if (!data.ok) {
      state.status = 'unavailable';
      // The server sends a category + fix hint (comments.py: ERRORS). A link that is dead or points at a
      // profile must not be shown with the credential wording — the reader would fix the wrong thing.
      state.fix = data.fix || (data.support && data.support.fix) || null;
      state.kind = data.status || (data.support && data.support.status) || 'unsupported';
      state.reason = data.reason || V('unavailable');
      state.platformTotal = data.platform_total ?? null;
      renderBody();
      return;
    }
    ingest(data.comments || [], { reset: true });
    state.platformTotal = data.platform_total ?? null;
    // The analytics endpoint collects several provider pages and returns the cursor that continues from the
    // last one it read. Without storing it, "Load more" had nothing to send and repeated (or failed) page one.
    state.cursor = data.next_cursor || null;
    state.nextCursor = data.has_more ? 'more' : null;
    state.status = 'ready';
    renderBody();
  } catch (e) {
    if (e.name === 'AbortError') return;
    state.status = 'error';
    state.reason = e.message || V('loadFailed');
    renderBody();
  }
}

function ingest(records, { reset = false } = {}) {
  if (reset) { state.comments = []; state.seen = new Set(); }
  for (const c of records) {
    const key = String(c.id ?? `${c.author}-${c.created_at}-${(c.text || '').slice(0, 24)}`);
    if (state.seen.has(key)) continue;
    state.seen.add(key);
    state.comments.push({ ...c, _key: key });
  }
}

async function loadMore() {
  if (state.loadingMore || !state.nextCursor) return;
  // Each page is fetched through the same endpoint with the platform cursor, so the viewer's "Load more"
  // is real pagination, not a re-render of the same records.
  if (state.page + 1 >= MAX_PAGES) { state.nextCursor = null; renderFooter(); return; }
  state.loadingMore = true;
  const foot = $('#cvFoot');
  if (foot) foot.innerHTML = `<span class="cv-more loading">${esc(V('loadingMore'))}</span>`;
  try {
    const res = await fetch('/api/comments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ url: state.url, cursor: state.cursor, limit: PAGE, hint: state.hint || undefined }),
      signal: state.controller?.signal,
    });
    const data = await res.json();
    if (!data.ok) {
      state.nextCursor = null;
      renderFooter();
      toast(data.reason || V('unavailable'), 'err');
      return;
    }
    state.cursor = data.next_cursor || null;
    ingest(data.comments || []);
    state.page += 1;
    if (data.replies_available != null) state.repliesOk = !!data.replies_available;
    state.nextCursor = data.has_more ? 'more' : null;
    if (data.platform_total != null) state.platformTotal = data.platform_total;
    renderList();
  } catch (e) {
    if (e.name !== 'AbortError') toast(e.message || V('loadFailed'), 'err');
    state.nextCursor = null;
    renderFooter();
  } finally {
    state.loadingMore = false;
  }
}

/* ---------------------------------------------------------------- rendering */
function renderSkeleton() {
  const el = overlay();
  $('#cvSub', el).textContent = '';
  const rows = Array.from({ length: 5 }, () => `
    <div class="cv-comment cv-sk">
      <div class="sk cv-sk-avatar"></div>
      <div class="cv-sk-lines">
        <div class="sk" style="height:12px;width:34%"></div>
        <div class="sk" style="height:12px;width:88%;margin-top:8px"></div>
        <div class="sk" style="height:12px;width:62%;margin-top:6px"></div>
      </div>
    </div>`).join('');
  $('#cvBody', el).innerHTML = `<div class="cv-loading">${rows}</div>`;
  $('#cvFoot', el).innerHTML = '';
}

function summaryLine() {
  const retrieved = state.comments.length;
  const total = state.platformTotal;
  if (state.profileMode) return V('profilePosts', { n: num(retrieved) });
  if (retrieved === 0) return '';
  // "Showing 20 of 7,100" only when both numbers are genuinely known
  if (total != null && total > retrieved) {
    return state.nextCursor ? V('showingOfMore', { n: num(retrieved), total: num(total) })
      : V('showingOf', { n: num(retrieved), total: num(total) });
  }
  if (total != null && total === retrieved) return V('showingAll', { n: num(retrieved) });
  return V('showing', { n: num(retrieved) });
}

function headerTitle() {
  const base = state.contentLabel ? `${V('title')} · ${state.contentLabel}` : V('title');
  // A share link is labelled by what it actually opened, never by the opaque code that was pasted.
  return state.resolvedUrl ? `${base} · ${V('resolved')}` : base;
}

function renderBody() {
  const el = overlay();
  const body = $('#cvBody', el);
  const foot = $('#cvFoot', el);
  $('#cvTitle', el).textContent = headerTitle();
  $('#cvSub', el).textContent = summaryLine();

  if (state.status === 'unavailable') {
    $('#cvToolbar', el).classList.add('hidden');
    body.innerHTML = `
      <div class="cv-state">
        <div class="cv-state-ico">${iconv(state.fix === 'credentials' ? 'lock' : state.fix === 'retry' ? 'refresh' : 'message')}</div>
        <h3>${esc(V(state.fix === 'credentials' ? 'unavailableTitle' : 'notRetrievedTitle'))}</h3>
        <p>${esc(state.reason || V('unavailable'))}</p>
        ${state.support?.required?.length ? `<p class="cv-req"><b>${esc(V('required'))}</b> ${state.support.required.map((r) => `<code>${esc(r)}</code>`).join(' ')}</p>` : ''}
        <p class="cv-fine">${esc(state.fix === 'retry' ? V('retryHint') : V('neverFake'))}</p>
      </div>`;
    foot.innerHTML = '';
    hydrateIcons(body);
    return;
  }
  if (state.status === 'error') {
    body.innerHTML = `
      <div class="cv-state">
        <div class="cv-state-ico">${iconv('alert')}</div>
        <h3>${esc(V('errorTitle'))}</h3><p>${esc(state.reason)}</p>
        <button class="btn btn-primary" id="cvRetry" type="button">${iconv('refresh')}<span>${esc(V('retry'))}</span></button>
      </div>`;
    foot.innerHTML = '';
    $('#cvRetry', body).addEventListener('click', () => load({ refresh: true }));
    return;
  }
  if (state.profileMode) {
    $('#cvToolbar', el).classList.add('hidden');
    body.innerHTML = `<div class="cv-profile">
      <p class="cv-fine">${esc(V('profileNote'))}</p>
      ${state.comments.length ? state.comments.map((p) => `
        <article class="cv-comment">
          <div class="cv-c-body">
            <p class="cv-text">${esc(p.text || V('noCaption'))}</p>
            <div class="cv-meta">${p.created_at ? `<time>${esc(fmtWhen(p.created_at))}</time>` : ''}
              ${p.comments != null ? `<span>${iconv('message')}${esc(fmtCompact(p.comments))}</span>` : ''}
              ${p.permalink ? `<a href="${esc(p.permalink)}" target="_blank" rel="noopener noreferrer nofollow">${esc(V('openPost'))}${iconv('external')}</a>` : ''}</div>
            ${p.permalink ? `<div class="cv-actions"><button class="chip-btn" data-cv-post="${esc(p.permalink)}" type="button">${iconv('message')}${esc(V('viewThese'))}</button></div>` : ''}
          </div>
        </article>`).join('') : `<div class="cv-state"><h3>${esc(V('noPosts'))}</h3><p>${esc(state.reason || '')}</p></div>`}
    </div>`;
    hydrateIcons(body);
    body.querySelectorAll('[data-cv-post]').forEach((b) => b.addEventListener('click', () => open(b.dataset.cvPost, state.platform)));
    foot.innerHTML = '';
    return;
  }

  if (state.comments.length === 0) {
    // Retrieval succeeded but returned nothing. Two very different situations look identical here, so the
    // panel says which one it is instead of rendering an empty list: the post genuinely has no comments
    // (platform total 0), or the platform returned none to us (a total it reports but will not serve).
    const total = state.platformTotal;
    const empty = total === 0 ? 'noCommentsHere' : 'noneReturned';
    $('#cvToolbar', el).classList.add('hidden');
    body.innerHTML = `
      <div class="cv-state">
        <div class="cv-state-ico">${iconv('message')}</div>
        <h3>${esc(V(empty))}</h3>
        ${total != null && total > 0 ? `<p>${esc(V('noneReturnedWhy', { n: num(total) }))}</p>` : ''}
        ${state.notice ? `<p class="cv-fine">${esc(state.notice)}</p>` : ''}
        <p class="cv-fine">${esc(V('noneReturnedFine'))}</p>
      </div>`;
    foot.innerHTML = '';
    hydrateIcons(body);
    return;
  }
  $('#cvToolbar', el).classList.remove('hidden');
  syncSortButtons();
  renderList();
}

function commentCard(c) {
  const hasProfile = c.profile_url || state.profiles.get(c._key);
  const handle = c.author_handle && c.author_handle !== c.author ? `<span class="cv-handle">@${esc(c.author_handle)}</span>` : '';
  const name = hasProfile
    ? `<a class="cv-name" href="${esc(c.profile_url || state.profiles.get(c._key))}" target="_blank" rel="noopener noreferrer nofollow">${esc(c.author || V('unknown'))}</a>`
    : `<span class="cv-name">${esc(c.author || V('unknown'))}</span>`;
  const replies = state.replies.get(c._key);
  return `
  <article class="cv-comment" data-key="${esc(c._key)}">
    ${c.avatar
      ? `<img class="cv-avatar" src="${esc(c.avatar)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
      : `<span class="cv-avatar cv-avatar-f">${esc(initials(c.author))}</span>`}
    <div class="cv-c-body">
      <div class="cv-c-head">
        ${name}${handle}
        ${c.verified === true ? `<span class="cv-verified" title="${esc(V('verified'))}">${iconv('verified')}</span>` : ''}
        ${c.created_at ? `<time class="cv-time" datetime="${esc(c.created_at)}">${esc(fmtWhen(c.created_at))}</time>` : ''}
      </div>
      ${c.text ? `<p class="cv-text">${esc(c.text)}</p>` : `<p class="cv-text cv-text-empty">${esc(V('noText'))}</p>`}
      <div class="cv-meta">
        ${c.likes != null ? `<span title="${esc(V('likes'))}">${iconv('heart')}${esc(num(c.likes))}</span>` : ''}
        ${c.replies != null ? `<span title="${esc(V('replies'))}">${iconv('message')}${esc(num(c.replies))}</span>` : ''}
        ${c.permalink ? `<a href="${esc(c.permalink)}" target="_blank" rel="noopener noreferrer nofollow">${esc(V('openComment'))}${iconv('external')}</a>` : ''}
      </div>
      <div class="cv-actions">
        <button class="chip-btn" type="button" data-cv-copy="${esc(c._key)}">${iconv('copy')}${esc(V('copy'))}</button>
        ${state.repliesOk && c.id ? `<button class="chip-btn" type="button" data-cv-replies="${esc(c._key)}"
            aria-expanded="${!!(replies && replies.open)}">${iconv('message')}${esc(replies && replies.open ? V('hideReplies') : V('showReplies'))}${c.replies != null ? ` · ${esc(num(c.replies))}` : ''}</button>` : ''}
      </div>
      ${replies && replies.open ? repliesBlock(c, replies) : ''}
    </div>
  </article>`;
}

function repliesBlock(c, r) {
  if (r.state === 'loading') return `<div class="cv-replies"><div class="cv-r-state">${esc(V('loadingReplies'))}</div></div>`;
  if (r.state === 'error' || r.state === 'unsupported') {
    return `<div class="cv-replies"><div class="cv-r-state">${esc(r.reason || V('repliesUnavailable'))}</div></div>`;
  }
  if (!r.items.length) return `<div class="cv-replies"><div class="cv-r-state">${esc(V('noReplies'))}</div></div>`;
  return `<div class="cv-replies">
    ${r.items.map((rep) => `
      <div class="cv-reply">
        ${rep.avatar ? `<img class="cv-avatar sm" src="${esc(rep.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
          : `<span class="cv-avatar sm cv-avatar-f">${esc(initials(rep.author))}</span>`}
        <div>
          <div class="cv-r-head">
            ${rep.profile_url ? `<a class="cv-name" href="${esc(rep.profile_url)}" target="_blank" rel="noopener noreferrer nofollow">${esc(rep.author || V('unknown'))}</a>`
              : `<span class="cv-name">${esc(rep.author || V('unknown'))}</span>`}
            ${rep.created_at ? `<time class="cv-time">${esc(fmtWhen(rep.created_at))}</time>` : ''}
          </div>
          <p class="cv-text">${esc(rep.text || '')}</p>
          <div class="cv-meta">${rep.likes != null ? `<span>${iconv('heart')}${esc(num(rep.likes))}</span>` : ''}</div>
        </div>
      </div>`).join('')}
    ${r.hasMore ? `<div class="cv-r-state">${esc(V('repliesPartial'))}</div>` : ''}
  </div>`;
}

function renderList() {
  const el = overlay();
  const body = $('#cvBody', el);
  const rows = visible();
  $('#cvSub', el).textContent = summaryLine();
  if (!state.comments.length) {
    body.innerHTML = `<div class="cv-state"><div class="cv-state-ico">${iconv('message')}</div>
      <h3>${esc(V('emptyTitle'))}</h3><p>${esc(V('emptyBody'))}</p></div>`;
    renderFooter();
    return;
  }
  if (!rows.length) {
    body.innerHTML = `<div class="cv-state"><h3>${esc(V('noMatch'))}</h3>
      <p>${esc(V('noMatchBody', { q: state.query, n: num(state.comments.length) }))}</p>
      <button class="btn btn-ghost" id="cvClearSearch" type="button">${esc(V('clearSearch'))}</button></div>`;
    $('#cvClearSearch', body).addEventListener('click', () => {
      state.query = ''; $('#cvSearch').value = ''; renderList();
    });
    renderFooter();
    return;
  }
  body.innerHTML = `<div class="cv-list">${rows.map(commentCard).join('')}</div>`;
  hydrateIcons(body);
  bindCards(body);
  renderFooter();
}

function bindCards(root) {
  root.querySelectorAll('[data-cv-copy]').forEach((b) => b.addEventListener('click', async () => {
    const c = state.comments.find((x) => x._key === b.dataset.cvCopy);
    if (!c) return;
    try {
      await navigator.clipboard.writeText(c.text || '');
      b.classList.add('done');
      toast(V('copied'), 'ok', { timeout: 1600 });
      setTimeout(() => b.classList.remove('done'), 1600);
    } catch {
      toast(V('copyFailed'), 'err');
    }
  }));
  root.querySelectorAll('[data-cv-replies]').forEach((b) => b.addEventListener('click', () => toggleReplies(b.dataset.cvReplies)));
}

async function toggleReplies(key) {
  const c = state.comments.find((x) => x._key === key);
  if (!c) return;
  const cur = state.replies.get(key);
  if (cur && cur.open) { cur.open = false; renderList(); return; }
  if (cur && cur.items.length) { cur.open = true; renderList(); return; }
  state.replies.set(key, { open: true, state: 'loading', items: [] });
  renderList();
  try {
    const res = await fetch('/api/comments/replies', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ url: state.url, comment_id: c.id, limit: 25 }),
    });
    const data = await res.json();
    if (!data.ok) {
      state.replies.set(key, { open: true, state: 'unsupported', items: [], reason: data.reason || V('repliesUnavailable') });
    } else {
      state.replies.set(key, { open: true, state: 'ready', items: data.replies || [], hasMore: !!data.has_more });
    }
  } catch (e) {
    state.replies.set(key, { open: true, state: 'error', items: [], reason: e.message || V('repliesUnavailable') });
  }
  renderList();
}

function renderFooter() {
  const foot = $('#cvFoot');
  if (!foot) return;
  if (state.profileMode) { foot.innerHTML = ''; return; }
  if (!state.comments.length) { foot.innerHTML = ''; return; }
  const rows = visible().length;
  foot.innerHTML = `
    <span class="cv-count">${esc(V('shown', { shown: num(rows), total: num(state.comments.length) }))}</span>
    ${state.nextCursor ? `<button class="btn btn-ghost" id="cvMore" type="button"${state.loadingMore ? ' disabled' : ''}>
        ${iconv('download')}<span>${esc(state.loadingMore ? V('loadingMore') : V('loadMore'))}</span></button>`
      : `<span class="cv-end">${esc(V('endOfRetrieved'))}</span>`}`;
  hydrateIcons(foot);
  $('#cvMore', foot)?.addEventListener('click', loadMore);
}

/* ---------------------------------------------------------------- public wiring */
/** Called by app.js after it paints the result card. `platformTotal` is what the panel already shows. */
export function attach(platform, url, platformTotal) {
  const el = $('#cvOverlay');
  if (el && state.open && state.url === url) state.platformTotal = platformTotal ?? state.platformTotal;
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('[data-comments-view]');
    if (!btn) return;
    e.preventDefault();
    // A second click while the sheet is already loading this URL is a no-op, not another request.
    if (state.open && state.url === btn.dataset.commentsView && state.status === 'loading') return;
    let hint = null;
    try { hint = btn.dataset.hint ? JSON.parse(decodeURIComponent(btn.dataset.hint)) : null; } catch { hint = null; }
    open(btn.dataset.commentsView, btn.dataset.platform, hint);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.open) close();
  });
}

export const _internal = { state, visible, byLikes, byNewest, fmtWhen, open, close };
