// Creator metadata from the selected source; never infer profile-wide engagement from a post.
export function creatorCard(account, media, { esc, t, icon, compactNum }) {
  if (!account || !(account.name || account.handle)) return '';
  const safe = value => {
    if (typeof value !== 'string' || !value || /[\\\x00-\x20\x7f]/.test(value)) return '';
    if (String(value).startsWith('/') && !String(value).startsWith('//')) return String(value);
    try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; } catch { return ''; }
  };
  const metric = (value, label) => typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? `<div><dt>${esc(t(label))}</dt><dd title="${esc(value)}">${esc(compactNum(value))}</dd></div>` : '';
  const profile = safe(account.url), avatar = safe(account.avatar);
  const name = account.name || account.handle;
  const profileMetrics = metric(account.followers, account.kind === 'subscribers' ? 'creator.subscribers' : 'creator.followers') + metric(account.following, 'creator.following');
  const postMetrics = metric(media.like_count, 'creator.likes') + metric(media.comment_count, 'creator.comments') + metric(media.view_count, 'creator.views');
  const caption = (media.description || '').trim();
  return `<section class="acc-card creator-card" aria-label="${esc(t('creator.title'))}">
    <div class="creator-head"><span class="acc-avatar" aria-hidden="true"><b>${esc(String(name).trim()[0] || '?')}</b>${avatar ? `<img class="acc-img" src="${esc(avatar)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}</span>
      <div class="acc-info"><small class="creator-kicker">${esc(t('creator.title'))}</small><div class="acc-name"><span>${esc(name)}</span>${account.verified === true ? `<span class="verified" role="img" aria-label="${esc(t('acc.verified'))}" title="${esc(t('acc.verified'))}">${icon('verified')}</span>` : ''}</div>${account.handle ? `<div class="acc-sub">@${esc(account.handle)}</div>` : ''}</div>
      ${profile ? `<a class="chip-btn creator-profile" href="${esc(profile)}" target="_blank" rel="noopener noreferrer">${icon('external')}${esc(t('acc.open'))}</a>` : ''}
    </div>
    ${profileMetrics ? `<dl class="creator-metrics">${profileMetrics}</dl>` : ''}
    ${postMetrics ? `<div class="creator-post"><b>${esc(t('creator.thisPost'))}</b><dl class="creator-metrics">${postMetrics}</dl></div>` : ''}
    ${caption ? `<details class="creator-caption"><summary>${esc(t('creator.caption'))}</summary><p>${esc(caption)}</p></details>` : ''}
    <div class="acc-actions">${account.handle ? `<button class="chip-btn" type="button" data-copy="@${esc(account.handle)}">${icon('copy')}${esc(t('acc.copyHandle'))}</button>` : ''}${profile ? `<button class="chip-btn" type="button" data-copy="${esc(profile)}">${icon('link')}${esc(t('acc.copyLink'))}</button>` : ''}</div>
    <small class="creator-note">${esc(t('creator.sourceNote'))}</small>
  </section>`;
}
