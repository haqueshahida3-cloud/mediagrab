// Comment Intelligence Center — controller for /comments.
//
// Every card on this page renders values that came from /api/comments/analytics. Nothing here invents a
// number: if the API says a metric is missing, the card says so. Three labels are used throughout and they
// are not decoration — they tell the user where a number came from:
//   platform  → returned by the platform API (likes, reply counts, timestamps…)
//   estimated → computed by our analysis from real comment text (sentiment, emoji share)
//   unavailable → the platform did not provide it; shown explicitly instead of a zero
import { $, $$, esc, icon, hydrateIcons, toast, ui, localDigits, fmtCompact, fmtBytes, motionReduced } from './core.js';
import { CI, assertParity } from './comments-i18n.js';

const STR = CI[ui.lang === 'bn' ? 'bn' : 'en'];
const t = (key, vars) => {
  let s = STR[key] || key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
};
const num = (n) => localDigits(String(n ?? 0));
const pfName = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', twitter: 'X' };

const state = {
  url: '',
  data: null,
  metric: 'likes',
  range: '',
  page: 1,          // preview pagination (client-side over retrieved records)
  busy: false,
  controller: null, // cancels a superseded request
  cache: new Map(), // url+metric+range → response (prevents duplicate API calls on tab switching)
};

/* ------------------------------------------------------------------ helpers */
const label = (kind) => {
  const map = {
    platform: ['ci.badgePlatform', 'ci-lb-platform', 'check'],
    retrieved_public: ['ci.badgePublic', 'ci-lb-public', 'globe'],
    estimated: ['ci.badgeAI', 'ci-lb-est', 'spark'],
    unavailable: ['ci.badgeUnavailable', 'ci-lb-none', 'x'],
  }[kind] || ['ci.badgePlatform', 'ci-lb-platform', 'check'];
  return `<span class="ci-lb ${map[1]}" title="${esc(t(map[0]))}">${icon(map[2])}${esc(t(map[0]))}</span>`;
};

const fmtDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(ui.lang === 'bn' ? 'bn-BD' : 'en-US',
    { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const fmtDay = (key) => {
  const d = new Date(`${key}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? key : d.toLocaleDateString(ui.lang === 'bn' ? 'bn-BD' : 'en-US',
    { month: 'short', day: 'numeric', timeZone: 'UTC' });
};
const pct = (n) => `${num(Number(n || 0).toFixed(1))}%`;

function skeleton() {
  const cards = Array.from({ length: 4 }, () => `
    <div class="card ci-card ci-sk">
      <div class="sk" style="height:18px;width:38%;border-radius:8px"></div>
      <div class="sk" style="height:90px;margin-top:14px;border-radius:12px"></div>
      <div class="sk" style="height:12px;width:70%;margin-top:12px;border-radius:6px"></div>
    </div>`).join('');
  $('#ciOut').innerHTML = `
    <div class="ci-loading card"><span class="spinner"></span><span id="ciStep">${esc(t('ci.loadingStep1'))}</span></div>
    <div class="ci-grid">${cards}</div>`;
  let step = 0;
  const msgs = ['ci.loadingStep1', 'ci.loadingStep2', 'ci.loadingStep3'];
  return setInterval(() => {
    const el = $('#ciStep');
    if (!el) return;
    step = Math.min(step + 1, msgs.length - 1);
    el.textContent = t(msgs[step]);
  }, 1400);
}

/* ------------------------------------------------------------------ status / errors */
function setStatus(html, kind = '') {
  const el = $('#ciStatus');
  el.className = `ci-status ${kind}`;
  el.innerHTML = html;
}

/** A platform that cannot be read is a first-class state, not an error toast. */
function renderUnavailable(res, { title } = {}) {
  // The headline names the actual situation: an expired link is not a missing credential, and neither is a
  // link we cannot read at all. Saying "needs credentials" for a dead link sends people to fix the wrong thing.
  const support = res.support || {};
  // The server classifies the failure (comments.py: ERRORS) and sends `status` + `fix`; the page only has to
  // pick the wording. `fix` is what a person can actually do: retry, configure a credential, fix the URL, or
  // nothing. That distinction is why an expired link no longer asks for a token.
  const kind = support.status || res.status || '';
  const fix = res.fix || support.fix || { needs_credentials: 'credentials', invalid_credentials: 'credentials',
    insufficient_permission: 'credentials', rate_limited: 'retry', network: 'retry', api_error: 'retry',
    not_found: 'url', short_failed: 'url', invalid_url: 'url', id_missing: 'url', profile_link: 'url',
  }[kind] || 'none';
  const needs = fix === 'credentials';
  const required = (support.required || []).map((r) => `<code>${esc(r)}</code>`).join(' ');
  const blocked = fix === 'none' && !needs;
  const closing = needs ? t('ci.noRecordsNeeded') : (blocked ? t('ci.noRecordsBlocked') : t('ci.noRecordsNothing'));
  const titles = {
    not_found: 'ci.deadTitle', network: 'ci.networkTitle', invalid_url: 'ci.badUrlTitle',
    short_failed: 'ci.shortFailedTitle', profile_link: 'ci.profileTitle', login_required: 'ci.loginTitle',
    private_post: 'ci.privateTitle', id_missing: 'ci.idMissingTitle', rate_limited: 'ci.rateTitle',
    api_error: 'ci.apiTitle', invalid_credentials: 'ci.badTokenTitle',
    insufficient_permission: 'ci.scopeTitle', no_comments: 'ci.noCommentsTitle',
    comments_inaccessible: 'ci.noCommentsApiTitle', needs_credentials: 'ci.needsCredTitle',
  };
  const head = title || (titles[kind] ? t(titles[kind]) : t('ci.unsupportedTitle'));
  // If a credential cannot reach this post, listing seven locked capabilities would promise them anyway.
  const reach = res.third_party && res.third_party.works_for_third_party === false;
  const blockedByPost = needs && reach;
  $('#ciOut').innerHTML = `
    <div class="card ci-block ${needs ? 'ci-block-cred' : ''}">
      <div class="ci-block-ico">${icon(needs ? 'lock' : 'alert')}</div>
      <div class="ci-block-body">
        <h2>${esc(head)}</h2>
        ${res.preview && (res.preview.src || res.preview.title) ? `<div class="ci-prev">
          ${res.preview.src ? `<img class="ci-prev-img" src="${esc(res.preview.src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}
          <div class="ci-prev-body">
            ${res.preview.title ? `<p class="ci-prev-title">${esc(res.preview.title)}</p>` : ''}
            <p class="ci-fine">${esc(t('ci.previewOf', { site: res.preview.site || '' }))}</p>
          </div>
        </div>` : ''}
        ${res.content_label ? `<p class="ci-fine">${esc(t('ci.contentType'))}: <b>${esc(res.content_label)}</b></p>` : ''}
        ${res.resolved_url ? `<p class="ci-fine">${esc(t('ci.resolved'))} <a href="${esc(res.resolved_url)}" target="_blank" rel="noopener noreferrer nofollow">${esc(res.resolved_url)}</a></p>` : ''}
        <p>${esc(res.reason || support.reason || '')}</p>
        ${res.third_party ? `<div class="ci-third ${res.third_party.works_for_third_party ? 'ok' : 'no'}">
          <p><b>${esc(res.third_party.works_for_third_party ? t('ci.tpWorks') : t('ci.tpNoWorks'))}</b></p>
          <p class="ci-fine">${esc(t(res.third_party.works_for_third_party ? 'ci.tpRange' : 'ci.tpOnlyOwn', {
            works: res.third_party.works_for, fails: res.third_party.fails_for }))}</p>
          <p class="ci-fine">${esc(res.third_party.why)}</p>
        </div>` : ''}
        ${(res.resolved_url || res.preview && res.preview.title) ? `<div class="ci-actions">
          <button class="chip-btn" type="button" data-copy-post="${esc(res.resolved_url || '')}">${icon('copy')}${esc(t('ci.copyPostLink'))}</button>
          <a class="chip-btn" href="${esc(res.resolved_url || '#')}" target="_blank" rel="noopener noreferrer nofollow">${icon('external')}${esc(t('ci.openPost'))}</a>
        </div>` : ''}
        ${required ? `<p class="ci-req"><b>${esc(t('ci.required'))}:</b> ${required}</p>` : ''}
        ${needs ? `<details class="ci-how"><summary>${esc(t('ci.howToConnect'))}</summary>
          <ol class="ci-how-list">
            <li>${esc(t('ci.how1'))}</li>
            <li>${esc(t('ci.how2'))}</li>
            <li>${esc(t('ci.how3'))}</li>
          </ol>
          <p class="ci-fine">${esc(t('ci.howNote'))}</p></details>
          <p class="ci-fine">${esc(reach ? t('ci.afterCredsOwn') : t('ci.afterCreds'))}</p>` : ''}
        ${support.features && needs && !blockedByPost ? `<div class="ci-feat">${Object.entries(support.features).map(([f, ok]) =>
          `<span class="ci-feat-item ${ok ? 'ok' : 'pending'}" title="${esc(ok ? t('ci.availableNow') : t('ci.afterCredShort'))}">${icon(ok ? 'check' : 'lock')}${esc(t('ci.f.' + f))}</span>`).join('')}</div>` : ''}
        <p class="ci-fine">${esc(closing)}</p>
      </div>
    </div>`;
  // The preview/action block is markup, so its handlers are attached once, after insertion.
  hydrateIcons($('#ciOut'));
  $('#ciOut').querySelectorAll('[data-copy-post]').forEach((b) => {
    b.addEventListener('click', async () => {
      const value = b.dataset.copyPost || location.href;
      try {
        await navigator.clipboard.writeText(value);
        b.classList.add('done');
        setTimeout(() => b.classList.remove('done'), 1200);
      } catch {
        /* clipboard blocked: the link stays selectable in the panel either way */
      }
    });
  });
}

function renderError(e) {
  const msg = e?.status === 429 ? t('ci.rateLimited') : (e?.message || String(e));
  $('#ciOut').innerHTML = `
    <div class="card ci-block">
      <div class="ci-block-ico">${icon('alert')}</div>
      <div class="ci-block-body">
        <h2>${esc(t('ci.errorTitle'))}</h2><p>${esc(msg)}</p>
        <button class="btn btn-primary" id="ciRetry">${icon('refresh')}<span>${esc(t('ci.retry'))}</span></button>
      </div>
    </div>`;
  $('#ciRetry')?.addEventListener('click', () => run(state.url, { refresh: true }));
}

/* ------------------------------------------------------------------ fetch */
function cacheKey(url, refresh) { return refresh ? null : `${url}|${state.metric}|${state.range}`; }

async function run(url, { refresh = false } = {}) {
  if (state.busy) return;
  state.url = url;
  const key = cacheKey(url, refresh);
  if (key && state.cache.has(key)) {
    state.data = state.cache.get(key);
    render();
    return;
  }
  state.busy = true;
  state.controller?.abort();           // never let an older request land on top of a newer one
  state.controller = new AbortController();
  const btn = $('#ciGo');
  btn.classList.add('loading');
  btn.disabled = true;
  const timer = skeleton();
  try {
    const params = new URLSearchParams({ url });
    if (state.range) params.set('days', state.range);
    if (state.metric) params.set('metric', state.metric);
    if (refresh) params.set('refresh', 'true');
    const res = await fetch(`/api/comments/analytics?${params}`, {
      headers: { accept: 'application/json' }, signal: state.controller.signal,
    });
    const data = await res.json();
    if (!res.ok && res.status !== 200) {
      const err = new Error(data?.error || res.statusText);
      err.status = res.status;
      throw err;
    }
    if (key) state.cache.set(key, data);
    state.data = data;
    state.page = 1;
    render();
  } catch (e) {
    if (e.name === 'AbortError') return;
    renderError(e);
  } finally {
    clearInterval(timer);
    state.busy = false;
    btn.classList.remove('loading');
    btn.disabled = false;
    $('#ciRefresh')?.classList.remove('hidden');
  }
}

/* ------------------------------------------------------------------ render */
function render() {
  const d = state.data;
  if (!d) return;
  if (!d.ok) {
    setStatus('');
    renderUnavailable(d);
    return;
  }
  const rep = d.report;
  const p = pfName[d.platform] || d.platform;
  $('#ciOut').dataset.contentType = d.content_type || 'unknown';
  setStatus(`<span class="ci-pf pf-${esc(d.platform)}">${icon(d.platform)}${esc(p)}</span>
    ${d.content_label ? `<span class="ci-chip" title="${esc(d.content_type || '')}">${esc(d.content_label)}</span>` : ''}
    <b>${num(d.retrieved)}</b> ${esc(t('ci.retrieved'))}
    ${d.platform_total ? `<span class="muted">· ${esc(t('ci.ofTotal', { n: num(d.platform_total) }))}</span>` : ''}
    ${d.report?.coverage != null ? `<span class="ci-chip">${esc(t('ci.coverage'))} ${pct(rep.coverage)}</span>` : ''}
    ${d.truncated ? `<span class="ci-chip warn">${esc(t('ci.truncated'))}</span>` : ''}`, 'ok');

  const empty = d.retrieved === 0;
  $('#ciOut').innerHTML = `
    <div class="ci-note card">${icon('info')}<div>
      <p>${esc(empty ? t('ci.nothingRetrieved') : t('ci.notice'))}</p>
      ${d.reply_records_note ? `<p>${esc(d.reply_records_note)}</p>` : ''}
      <p class="muted">${esc(t('ci.analysisOnly', { n: num(d.retrieved) }))} · ${esc(fmtDate(d.fetched_at))}</p>
    </div></div>
    ${empty ? `<div class="card ci-block"><div class="ci-block-ico">${icon('message')}</div>
      <div class="ci-block-body"><h2>${esc(t('ci.emptyComments'))}</h2></div></div>` : `
    <div class="ci-tabs" role="tablist">
      ${[['preview', 'ci.tabPreview', 'list'], ['top', 'ci.tabTop', 'award'], ['sentiment', 'ci.tabSentiment', 'heart'],
         ['activity', 'ci.tabActivity', 'activity'], ['emoji', 'ci.tabEmoji', 'smile'],
         ['timeline', 'ci.tabTimeline', 'clock'], ['replies', 'ci.tabReplies', 'message']].map(([id, key, ic], i) => `
        <button type="button" role="tab" class="ci-tab${i === 0 ? ' active' : ''}" data-tab="${id}"
                aria-selected="${i === 0}">${icon(ic)}<span>${esc(t(key))}</span></button>`).join('')}
    </div>
    <div class="ci-panels">
      <div class="ci-panel" data-panel="preview">${panelPreview(d)}</div>
      <div class="ci-panel hidden" data-panel="top">${panelTop(rep)}</div>
      <div class="ci-panel hidden" data-panel="sentiment">${panelSentiment(rep.sentiment)}</div>
      <div class="ci-panel hidden" data-panel="activity">${panelActivity(rep.activity)}</div>
      <div class="ci-panel hidden" data-panel="emoji">${panelEmoji(rep.emoji)}</div>
      <div class="ci-panel hidden" data-panel="timeline">${panelTimeline(rep.timeline)}</div>
      <div class="ci-panel hidden" data-panel="replies">${panelReplies(rep.replies)}</div>
    </div>`}`;
  hydrateIcons($('#ciOut'));
  bindTabs();
  bindPreview();
  bindTop();
  bindRange();
  drawCharts();
}

function bindTabs() {
  $$('.ci-tab').forEach((b) => b.addEventListener('click', () => {
    $$('.ci-tab').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-selected', String(x === b)); });
    $$('.ci-panel').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== b.dataset.tab));
    drawCharts();
  }));
}

/* ------------------------------------------------------------------ 1. preview */
function commentCard(c, { showParent = false } = {}) {
  const handle = c.author_handle && c.author_handle !== c.author ? ` <span class="ci-handle">@${esc(c.author_handle)}</span>` : '';
  const likes = c.likes != null ? `<span title="${esc(t('ci.likes'))}">${icon('heart')}${num(c.likes)}</span>` : '';
  const replies = c.replies != null ? `<span title="${esc(t('ci.replies'))}">${icon('message')}${num(c.replies)}</span>` : '';
  return `<article class="ci-comment" data-cid="${esc(c.id)}">
    <div class="ci-cm-head">
      ${c.avatar ? `<img class="ci-avatar" src="${esc(c.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
                 : `<span class="ci-avatar ci-avatar-f">${esc((c.author || '?').trim()[0] || '?')}</span>`}
      <div class="ci-cm-who">
        <b>${esc(c.author || '—')}</b>${handle}
        ${c.verified === true ? `<span class="ci-verified" title="${esc(t('ci.verified'))}">${icon('check')}</span>` : ''}
        ${showParent && c.parent_id ? `<span class="ci-reply-to">↳</span>` : ''}
      </div>
      <time class="ci-cm-time">${esc(fmtDate(c.created_at))}</time>
    </div>
    <p class="ci-cm-text">${esc(c.text || '')}</p>
    <div class="ci-cm-foot">${likes}${replies}
      ${c.permalink ? `<a class="ci-cm-link" href="${esc(c.permalink)}" target="_blank" rel="noopener noreferrer nofollow">${esc(t('ci.openComment', { p: pfName[c.platform] || 'source' }))}${icon('arrow-right')}</a>` : ''}
    </div>
  </article>`;
}

const PREVIEW_PAGE = 10;
function panelPreview(d) {
  const shown = d.comments.slice(0, state.page * PREVIEW_PAGE);
  return `
    <div class="ci-panel-head"><h2>${esc(t('ci.tabPreview'))}</h2>${label(d.support?.status === 'ok' && d.comments[0]?.source === 'retrieved_public' ? 'retrieved_public' : 'platform')}</div>
    <div class="ci-comments">${shown.map((c) => commentCard(c, { showParent: true })).join('')}</div>
    <div class="ci-more">
      ${shown.length < d.comments.length
        ? `<button class="btn btn-ghost" id="ciMore">${icon('download')}<span>${esc(t('ci.loadMore'))} (${num(d.comments.length - shown.length)})</span></button>`
        : `<span class="muted">${esc(t('ci.allLoaded'))}</span>`}
    </div>`;
}

function bindPreview() {
  $('#ciMore')?.addEventListener('click', () => {
    const btn = $('#ciMore');
    btn.disabled = true;
    btn.querySelector('span').textContent = t('ci.loadingMore');
    state.page += 1;
    const panel = $('[data-panel="preview"]');
    const html = panelPreview(state.data);
    panel.innerHTML = html;
    hydrateIcons(panel);
    bindPreview();
    const added = panel.querySelectorAll('.ci-comment');
    [...added].slice(-PREVIEW_PAGE).forEach((el) => el.classList.add('enter'));
  });
}

/* ------------------------------------------------------------------ 2. top comments */
function panelTop(rep) {
  const top = rep.top[state.metric] || rep.top.likes;
  const available = top.ranking_available;
  return `
    <div class="ci-panel-head">
      <h2>${esc(t('ci.tabTop'))}</h2>
      ${label(available ? 'platform' : 'unavailable')}
    </div>
    <div class="ci-sortrow">
      ${[['likes', 'ci.sortLikes'], ['replies', 'ci.sortReplies'], ['engagement', 'ci.sortEngagement']].map(([m, k]) => `
        <button type="button" class="chip-btn${m === state.metric ? ' primary' : ''}" data-metric="${m}">${esc(t(k))}</button>`).join('')}
    </div>
    <p class="ci-explain"><b>${esc(t('ci.metric'))}:</b> ${esc(top.label)} — ${esc(top.explanation)}
      <span class="muted">(${num(top.with_metric)}/${num(top.considered)} ${esc(t('ci.retrieved'))})</span></p>
    ${available ? `<div class="ci-comments">${top.items.map((c) => `
      <article class="ci-comment ci-tcm">
        <span class="ci-rank">#${num((top.items.indexOf(c) + 1))}</span>
        <div class="ci-tcm-body">
          <div class="ci-cm-head">
            ${c.avatar ? `<img class="ci-avatar" src="${esc(c.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
                       : `<span class="ci-avatar ci-avatar-f">${esc((c.author || '?')[0] || '?')}</span>`}
            <div class="ci-cm-who"><b>${esc(c.author || '—')}</b>
              ${c.verified === true ? `<span class="ci-verified">${icon('check')}</span>` : ''}</div>
            <time class="ci-cm-time">${esc(fmtDate(c.created_at))}</time>
          </div>
          <p class="ci-cm-text">${esc(c.text || '')}</p>
          <div class="ci-cm-foot">
            ${c.likes != null ? `<span>${icon('heart')}${num(c.likes)}</span>` : ''}
            ${c.replies != null ? `<span>${icon('message')}${num(c.replies)}</span>` : ''}
            <span class="ci-score">${esc(top.metric)}: <b>${num(c.value)}</b></span>
          </div>
        </div>
      </article>`).join('')}</div>`
    : `<div class="ci-none">${icon('alert')}${esc(top.reason || t('ci.noMetric', { m: state.metric }))}</div>`}`;
}

function bindTop() {
  $$('[data-metric]').forEach((b) => b.addEventListener('click', () => {
    if (state.metric === b.dataset.metric) return;
    state.metric = b.dataset.metric;
    // re-render from the data already in hand — no second API call, all three metrics are in the payload
    const panel = $('[data-panel="top"]');
    panel.innerHTML = panelTop(state.data.report);
    hydrateIcons(panel);
    bindTop();
  }));
}

/* ------------------------------------------------------------------ 3. sentiment */
function barChart(rows, { colorBy = 'label' } = {}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return `<div class="ci-bars">${rows.map((r) => `
    <div class="ci-bar-row">
      <span class="ci-bar-k">${esc(r.key)}</span>
      <div class="ci-bar-track"><div class="ci-bar-fill ${esc(r.cls || '')}" style="--w:${(r.value / max) * 100}%"></div></div>
      <span class="ci-bar-v">${esc(r.display)}</span>
    </div>`).join('')}</div>`;
}

function panelSentiment(s) {
  if (!s.analyzed) {
    return `<div class="ci-panel-head"><h2>${esc(t('ci.tabSentiment'))}</h2>${label('unavailable')}</div>
      <div class="ci-none">${icon('alert')}${esc(t('ci.noText'))}</div>`;
  }
  const order = [['positive', 'ci.positive', 'pos'], ['negative', 'ci.negative', 'neg'],
                 ['neutral', 'ci.neutral', 'neu'], ['mixed', 'ci.mixed', 'mix']];
  const rows = order.map(([k, labelKey, cls]) => ({ key: t(labelKey), value: s.distribution[k], display: pct(s.percentages[k]), cls }));
  return `
    <div class="ci-panel-head"><h2>${esc(t('ci.tabSentiment'))}</h2>${label('estimated')}</div>
    <div class="ci-kpis">
      <div class="ci-kpi"><b>${num(s.analyzed)}</b><span>${esc(t('ci.analysed'))}</span></div>
      <div class="ci-kpi"><b>${num(s.total)}</b><span>${esc(t('ci.retrieved'))}</span></div>
      <div class="ci-kpi"><b>${s.mean_score == null ? '—' : num(s.mean_score.toFixed(2))}</b><span>mean score</span></div>
      <div class="ci-kpi"><b>${esc(s.dominant ? t('ci.' + s.dominant) : '—')}</b><span>dominant</span></div>
    </div>
    ${barChart(rows)}
    <p class="ci-fine">${esc(s.note)}</p>
    ${['positive', 'negative', 'mixed', 'neutral'].filter((k) => (s.examples[k] || []).length).map((k) => `
      <div class="ci-examples">
        <h3><span class="ci-dot ${k}"></span>${esc(t('ci.' + k))} · ${esc(t('ci.examples'))}</h3>
        ${s.examples[k].map((c) => `<blockquote class="ci-quote">
          <p>${esc(c.text)}</p>
          <footer>${esc(c.author || '—')} · ${esc(num(c.score))} · ${c.likes != null ? `${num(c.likes)} ${esc(t('ci.likes'))}` : ''}</footer>
        </blockquote>`).join('')}
      </div>`).join('')}`;
}

/* ------------------------------------------------------------------ 4. activity */
function panelActivity(a) {
  if (!a.available) {
    return `<div class="ci-panel-head"><h2>${esc(t('ci.tabActivity'))}</h2>${label('unavailable')}</div>
      <div class="ci-none">${icon('alert')}${esc(a.reason || t('ci.noTimestamps'))}</div>`;
  }
  const daily = a.daily.slice(-30);
  return `
    <div class="ci-panel-head"><h2>${esc(t('ci.tabActivity'))}</h2>${label('platform')}</div>
    <div class="ci-kpis">
      <div class="ci-kpi"><b>${num(a.retrieved)}</b><span>${esc(t('ci.retrieved'))}</span></div>
      <div class="ci-kpi"><b>${num(a.span_days)}</b><span>days spanned</span></div>
      <div class="ci-kpi"><b>${num(a.last_7_days)}</b><span>last 7 days</span></div>
      <div class="ci-kpi"><b>${a.change_percent == null ? '—' : (a.change_percent > 0 ? '+' : '') + num(a.change_percent) + '%'}</b>
        <span>vs previous 7</span></div>
    </div>
    <div class="ci-chart" data-chart="activity" role="img" aria-label="${esc('Daily comment activity')}">
      ${sparkline(daily.map((d) => ({ label: fmtDay(d.date), value: d.count })))}
    </div>
    <p class="ci-fine">${esc(a.note)}</p>
    <div class="ci-split">
      <div><h3>${esc(t('ci.daily'))}</h3>
        ${a.daily.slice(-7).reverse().map((d) => `<div class="ci-row"><span>${esc(fmtDay(d.date))}</span><b>${num(d.count)}</b></div>`).join('')}</div>
      <div><h3>${esc(t('ci.weekly'))}</h3>
        ${(a.weekly.slice(-6).reverse()).map((w) => `<div class="ci-row"><span>${esc(w.week)}</span><b>${num(w.count)}</b></div>`).join('')}</div>
    </div>`;
}

/* ------------------------------------------------------------------ 5. emoji */
const BIG = (e) => `<span class="ci-emoji-big">${esc(e)}</span>`;
function panelEmoji(em) {
  if (!em.total_occurrences) {
    return `<div class="ci-panel-head"><h2>${esc(t('ci.tabEmoji'))}</h2>${label('estimated')}</div>
      <div class="ci-none">${icon('smile')}${esc(t('ci.emojiNone'))}</div>`;
  }
  const max = em.top[0]?.count || 1;
  return `
    <div class="ci-panel-head"><h2>${esc(t('ci.tabEmoji'))}</h2>${label('estimated')}</div>
    <div class="ci-kpis">
      <div class="ci-kpi"><b>${num(em.total_occurrences)}</b><span>occurrences</span></div>
      <div class="ci-kpi"><b>${num(em.unique)}</b><span>unique emoji</span></div>
      <div class="ci-kpi"><b>${pct(em.share_of_comments)}</b><span>${esc(t('ci.emojiShare', { n: '' }).replace('{n}%', ''))}</span></div>
      <div class="ci-kpi"><b>${num(em.avg_per_emoji_comment)}</b><span>per emoji comment</span></div>
    </div>
    <div class="ci-emoji-grid">${em.top.map((e) => `
      <div class="ci-emoji" title="${esc(`${e.count} × (${e.share}%)`)}">
        ${BIG(e.emoji)}
        <div class="ci-emoji-meta"><b>${num(e.count)}</b><span>${pct(e.share)}</span></div>
        <div class="ci-emoji-bar"><span style="--w:${(e.count / max) * 100}%"></span></div>
        ${e.polarity ? `<span class="ci-emoji-pol ${e.polarity}">${esc(t('ci.' + e.polarity))}</span>` : ''}
      </div>`).join('')}</div>
    <h3>${esc(t('ci.polarity'))}</h3>
    ${barChart([
      { key: t('ci.positive'), value: em.polarity.positive, display: num(em.polarity.positive), cls: 'pos' },
      { key: t('ci.negative'), value: em.polarity.negative, display: num(em.polarity.negative), cls: 'neg' },
      { key: t('ci.neutral'), value: em.polarity.neutral, display: num(em.polarity.neutral), cls: 'neu' },
    ])}
    <p class="ci-fine">${esc(em.polarity.note)}</p>`;
}

/* ------------------------------------------------------------------ 6. timeline */
function sparkline(points) {
  if (!points.length) return '';
  const w = 640, h = 120, pad = 6;
  const max = Math.max(1, ...points.map((p) => p.value));
  const step = points.length > 1 ? (w - pad * 2) / (points.length - 1) : 0;
  const y = (v) => h - pad - (v / max) * (h - pad * 2);
  const coords = points.map((p, i) => [pad + i * step, y(p.value)]);
  const line = coords.map(([x, yy], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${yy.toFixed(1)}`).join(' ');
  const area = `${line} L${(pad + (points.length - 1) * step).toFixed(1)},${h - pad} L${pad},${h - pad} Z`;
  const bars = points.map((p, i) => {
    const bw = Math.max(2, Math.min(14, step * 0.6));
    return `<rect class="tp-bar" x="${(pad + i * step - bw / 2).toFixed(1)}" y="${y(p.value).toFixed(1)}"
      width="${bw.toFixed(1)}" height="${(h - pad - y(p.value)).toFixed(1)}" rx="2"
      data-label="${esc(p.label)}" data-value="${p.value}"><title>${esc(p.label)}: ${esc(num(p.value))}</title></rect>`;
  }).join('');
  return `<svg class="ci-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="ciFill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="var(--a2)" stop-opacity=".45"/><stop offset="100%" stop-color="var(--a2)" stop-opacity="0"/>
    </linearGradient></defs>
    <path d="${area}" fill="url(#ciFill)"/><path d="${line}" class="tp-line" fill="none"/>
    ${bars}</svg>`;
}

function panelTimeline(tl) {
  if (!tl.available) {
    return `<div class="ci-panel-head"><h2>${esc(t('ci.tabTimeline'))}</h2>${label('unavailable')}</div>
      <div class="ci-block"><div class="ci-block-ico">${icon('clock')}</div>
        <div class="ci-block-body"><h3>${esc(t('ci.timelineUnavailable'))}</h3><p>${esc(tl.reason || t('ci.noTimestamps'))}</p></div></div>`;
  }
  const day = tl.buckets.day;
  const hour = Array.from({ length: 24 }, (_, i) => {
    const key = `${String(i).padStart(2, '0')}:00`;
    return { label: key, value: (tl.buckets.hour.find((b) => b.key === key) || {}).count || 0 };
  });
  return `
    <div class="ci-panel-head"><h2>${esc(t('ci.tabTimeline'))}</h2>${label('platform')}</div>
    <div class="ci-filters">
      <span>${esc(t('ci.range'))}</span>
      ${[['', 'ci.rangeAll'], ['7', '7d'], ['30', '30d'], ['90', '90d']].map(([v, k]) =>
        `<button class="chip-btn${v === state.range ? ' primary' : ''}" data-range="${v}">${esc(k)}</button>`).join('')}
    </div>
    <div class="ci-kpis">
      <div class="ci-kpi"><b>${esc(fmtDay(tl.peak.day.key))}</b><span>${esc(t('ci.peakDay'))} · ${num(tl.peak.day.count)}</span></div>
      <div class="ci-kpi"><b>${esc(tl.peak.hour.key)}</b><span>${esc(t('ci.peakHour'))} · ${num(tl.peak.hour.count)}</span></div>
      <div class="ci-kpi"><b>${num(tl.with_timestamps)}</b><span>with timestamps</span></div>
    </div>
    <h3>${esc(t('ci.daily'))}</h3>
    <div class="ci-chart" data-chart="day">${sparkline(day.map((d) => ({ label: fmtDay(d.key), value: d.count })))}</div>
    <h3>${esc(t('ci.hourly'))}</h3>
    <div class="ci-chart" data-chart="hour">${sparkline(hour)}</div>
    <h3>${esc(t('ci.weekday'))}</h3>
    ${barChart(tl.weekday.map((d) => ({ key: d.day, value: d.count, display: num(d.count) })))}
    <p class="ci-fine">${esc(tl.note)}</p>`;
}

function bindRange() {
  $$('[data-range]').forEach((b) => b.addEventListener('click', () => {
    if (state.range === b.dataset.range) return;
    state.range = b.dataset.range;
    // the range filter changes the analysis window → a real refetch, but the cache stops repeat calls
    run(state.url);
  }));
}

/* ------------------------------------------------------------------ 7. replies */
function panelReplies(r) {
  if (!r.retrieved_replies && !r.platform_reported_replies) {
    return `<div class="ci-panel-head"><h2>${esc(t('ci.tabReplies'))}</h2>${label('unavailable')}</div>
      <div class="ci-none">${icon('message')}${esc(t('ci.noThreads'))}</div>`;
  }
  return `
    <div class="ci-panel-head"><h2>${esc(t('ci.tabReplies'))}</h2>${label(r.retrieved_replies ? 'platform' : 'unavailable')}</div>
    <div class="ci-kpis">
      <div class="ci-kpi"><b>${num(r.retrieved_replies)}</b><span>${esc(t('ci.repliesRetrieved'))}</span></div>
      <div class="ci-kpi"><b>${num(r.platform_reported_replies)}</b><span>${esc(t('ci.repliesReported'))}</span></div>
      <div class="ci-kpi"><b>${r.ratio_available ? num(r.replies_per_comment) : '—'}</b><span>${esc(t('ci.repliesPerComment'))}</span></div>
      <div class="ci-kpi"><b>${num(r.comments_reporting_replies)}</b><span>comments with replies</span></div>
    </div>
    ${!r.ratio_available ? `<p class="ci-fine">${esc(t('ci.ratioUnavailable'))}</p>` : ''}
    ${r.most_replied.length ? `<h3>${esc(t('ci.mostReplied'))}</h3>
      <div class="ci-comments">${r.most_replied.map((c) => `
        <article class="ci-comment"><p class="ci-cm-text">${esc(c.text || '—')}</p>
        <div class="ci-cm-foot"><b>${esc(c.author || '—')}</b>
          <span>${icon('message')}${num(c.replies)}</span>${c.likes != null ? `<span>${icon('heart')}${num(c.likes)}</span>` : ''}</div>
        </article>`).join('')}</div>` : ''}
    ${r.thread.length ? `<h3>${esc(t('ci.thread'))}</h3>
      <div class="ci-threads">${r.thread.map((th) => `
        <details class="ci-thread"><summary>${esc(th.parent.author || '—')} · ${num(th.retrieved_count)} ${esc(t('ci.replies'))}</summary>
          <p class="ci-quote-parent">${esc(th.parent.text || '')}</p>
          ${th.retrieved_replies.map((rep) => `<div class="ci-thread-reply">
            <b>${esc(rep.author || '—')}</b> <time>${esc(fmtDate(rep.created_at))}</time>
            <p>${esc(rep.text || '')}</p></div>`).join('')}
        </details>`).join('')}</div>` : `<div class="ci-none">${icon('info')}${esc(t('ci.noThreads'))}</div>`}
    ${r.reply_sentiment ? `<h3>${esc(t('ci.replySentiment'))}</h3>
      ${barChart([['positive', 'pos'], ['negative', 'neg'], ['neutral', 'neu'], ['mixed', 'mix']].map(([k, cls]) => ({
        key: t('ci.' + k), value: r.reply_sentiment.distribution[k],
        display: pct(r.reply_sentiment.percentages[k]), cls,
      })))} ${label('estimated')}` : ''}
    <p class="ci-fine">${esc(r.note)}</p>`;
}

/* ------------------------------------------------------------------ charts: hover readout */
function drawCharts() {
  const tip = $('#ciTip');
  $$('.ci-chart .tp-bar').forEach((bar) => {
    bar.addEventListener('pointerenter', (ev) => {
      tip.textContent = `${bar.dataset.label}: ${bar.dataset.value}`;
      tip.classList.remove('hidden');
      const r = ev.currentTarget.getBoundingClientRect();
      tip.style.left = `${r.left + window.scrollX}px`;
      tip.style.top = `${r.top + window.scrollY - 30}px`;
    });
    bar.addEventListener('pointerleave', () => tip.classList.add('hidden'));
  });
}

/* ------------------------------------------------------------------ wiring */
function normalize(raw) {
  const m = String(raw || '').trim().match(/(https?:\/\/[^\s]+)/i);
  return m ? m[1] : '';
}

function bind() {
  // The Comment Intelligence page was removed in 3.8.1, but this module is still imported by the
  // downloader's "View comments" panel and by the test harnesses. When the page markup is absent there
  // is nothing to wire — bail out instead of throwing on a null form (that used to break every harness
  // run that loaded the module).
  const form = $('#ciForm');
  if (!form) return;
  assertParity();
  const input = $('#ciUrl');
  const go = async (refresh = false) => {
    const url = normalize(input.value);
    if (!url) { toast(t('ci.enterUrl'), 'err'); input.focus(); return; }
    try { new URL(url); } catch { toast(t('ci.enterUrl'), 'err'); return; }
    input.value = url;
    $('#ciClear')?.classList.remove('hidden');
    state.cache.clear();
    await run(url, { refresh });
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); go(); });
  $('#ciRefresh').addEventListener('click', () => go(true));
  input.addEventListener('input', () => $('#ciClear')?.classList.toggle('hidden', !input.value.trim()));
  $('#ciClear').addEventListener('click', () => {
    input.value = ''; $('#ciClear').classList.add('hidden'); input.focus();
    state.data = null;
    $('#ciOut').innerHTML = `<div class="ci-empty card"><div class="ci-empty-ico">${icon('message')}</div>
      <b>${esc(t('ci.enterUrl'))}</b></div>`;
    hydrateIcons($('#ciOut'));
    setStatus('');
  });
  // ?url=… so a link can be shared/bookmarked; respects the app's existing deep-link habit
  const fromQuery = new URLSearchParams(location.search).get('url');
  if (fromQuery) { input.value = fromQuery; go(); }
  hydrateIcons();
}

bind();
