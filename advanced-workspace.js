// Advanced Download Workspace helpers. This module is local-only: it never creates network requests.
export const COLLECTION_PAGE_SIZE = 40;

const FORMATS = new Set([
  'video:best', 'video:4320', 'video:2160', 'video:1080', 'video:720', 'video:480', 'video:360',
  'audio:mp3-320', 'audio:mp3-128', 'audio:m4a',
]);
const ASPECT_RATIOS = new Set(['original', '16:9', '9:16', '1:1', '4:5']);

// Dedupe by a caller-supplied stable request key. Sizes are estimates only when every planned request
// carries an explicit positive source estimate; partial sums are deliberately not presented as totals.
export function downloadPlan(requests = [], existing = [], key = (value) => value) {
  const getKey = typeof key === 'function' ? key : (value) => value;
  const seen = new Set(existing.map((value) => typeof value === 'string' ? value : getKey(value)));
  const items = [], duplicateItems = [];
  for (const request of requests) {
    const requestKey = getKey(request);
    if (seen.has(requestKey)) duplicateItems.push(request);
    else { seen.add(requestKey); items.push(request); }
  }
  const sizes = items.map((request) => request?.estimatedBytes);
  const hasCompleteEstimate = items.length > 0 && sizes.every((size) => Number.isSafeInteger(size) && size > 0);
  const total = hasCompleteEstimate ? sizes.reduce((sum, size) => sum + size, 0) : null;
  return { items, duplicates: duplicateItems.length, duplicateItems, estimatedBytes: Number.isSafeInteger(total) ? total : null };
}

// Network/timeout/5xx results do not prove that a POST was rejected. Never automatically replay them.
export function isUncertainSubmissionError(error) {
  if (error?.status == null || error.status === '') return true;
  const status = Number(error.status);
  return !Number.isInteger(status) || status === 408 || status === 425 || status >= 500;
}

export function cleanProfile(profile) {
  if (!profile || typeof profile.name !== 'string' || !profile.name.trim()) return null;
  if (!FORMATS.has(profile.format)) return null;
  const options = profile.options && typeof profile.options === 'object' ? profile.options : profile;
  const aspectRatio = options.aspect_ratio || options.aspectRatio || 'original';
  if (!ASPECT_RATIOS.has(aspectRatio)) return null;
  if (profile.format.startsWith('audio:') && aspectRatio !== 'original') return null;
  return {
    name: profile.name.trim().slice(0, 50),
    format: profile.format,
    options: { prefer_h264: options.prefer_h264 !== false, aspect_ratio: aspectRatio },
  };
}

export function appliedProfileOptions(select, kind, fallbackPreferH264 = true) {
  let profile = null;
  try { profile = JSON.parse(select?.dataset.profileOptions || 'null'); } catch { /* ignore malformed local DOM state */ }
  const options = { prefer_h264: typeof profile?.prefer_h264 === 'boolean' ? profile.prefer_h264 : fallbackPreferH264 };
  if (kind === 'video' && ASPECT_RATIOS.has(profile?.aspect_ratio) && profile.aspect_ratio !== 'original') options.aspect_ratio = profile.aspect_ratio;
  return options;
}

export function installProfiles(select, store, bn = false, doc = document) {
  if (!select || !select.parentElement || select.dataset.profileControls === 'true') return null;
  select.dataset.profileControls = 'true';
  const text = (en, bangla) => bn ? bangla : en;
  const box = doc.createElement('section');
  box.className = 'collection-controls profile-controls';
  box.setAttribute('aria-label', text('Saved download profiles', 'সেভ করা ডাউনলোড প্রোফাইল'));
  box.innerHTML = `
    <div class="profile-editor">
      <label>${text('Profile name', 'প্রোফাইলের নাম')}<input type="text" data-profile-name maxlength="50" autocomplete="off"></label>
      <label>${text('Video canvas', 'ভিডিও ক্যানভাস')}<select data-profile-ratio><option value="original">${text('Original', 'মূল')}</option><option value="16:9">16:9</option><option value="9:16">9:16</option><option value="1:1">1:1</option><option value="4:5">4:5</option></select></label>
      <label class="profile-check"><input type="checkbox" data-profile-h264 checked> ${text('Prefer H.264 for video', 'ভিডিওতে H.264 পছন্দ')}</label>
      <button class="chip-btn" type="button" data-profile-save>${text('Save current choices', 'বর্তমান পছন্দ সেভ')}</button>
    </div>
    <div class="profile-apply-row">
      <label>${text('Saved profiles', 'সেভ করা প্রোফাইল')}<select data-profile-list aria-label="${text('Saved download profiles', 'সেভ করা ডাউনলোড প্রোফাইল')}"></select></label>
      <button class="chip-btn" type="button" data-profile-apply>${text('Apply', 'প্রয়োগ')}</button>
      <button class="chip-btn" type="button" data-profile-delete>${text('Delete', 'মুছুন')}</button>
    </div>
    <p role="status" aria-live="polite" data-profile-status></p>
    <small>${text('Review the profile summary above before applying. It changes future submissions only; queued and running jobs keep their original options.', 'প্রয়োগের আগে প্রোফাইলের সারাংশ দেখুন। এটি শুধু পরবর্তী submission-এ প্রযোজ্য; কিউ বা চলমান কাজ বদলাবে না।')}</small>`;
  select.parentElement.after(box);

  const status = box.querySelector('[data-profile-status]');
  const menu = box.querySelector('[data-profile-list]');
  const applyButton = box.querySelector('[data-profile-apply]');
  const deleteButton = box.querySelector('[data-profile-delete]');
  let profiles = store?.get?.('downloadProfiles', []);
  profiles = (Array.isArray(profiles) ? profiles : []).map(cleanProfile).filter(Boolean).slice(0, 20);
  let selectedProfile = null;

  const summary = (profile) => {
    const formatLabel = [...select.options].find((option) => option.value === profile.format)?.textContent?.trim() || profile.format;
    const parts = [profile.name, formatLabel, profile.options.prefer_h264 ? 'H.264 preference on' : 'H.264 preference off'];
    if (profile.options.aspect_ratio !== 'original') parts.push(`Canvas ${profile.options.aspect_ratio}`);
    if (profile.format.startsWith('audio:')) parts.push(text('H.264 and canvas options do not apply to audio.', 'অডিওতে H.264 ও ক্যানভাস প্রযোজ্য নয়।'));
    return parts.join(' · ');
  };
  const render = () => {
    const previous = menu.value;
    menu.replaceChildren(...profiles.map((profile, index) => {
      const option = doc.createElement('option');
      option.value = String(index);
      option.textContent = `${profile.name} · ${profile.format}`;
      return option;
    }));
    if (profiles.length) menu.value = previous && Number(previous) < profiles.length ? previous : '0';
    selectedProfile = profiles[Number(menu.value)] || null;
    const supported = selectedProfile && [...select.options].some((option) => option.value === selectedProfile.format);
    applyButton.disabled = !selectedProfile || !supported;
    deleteButton.disabled = !selectedProfile;
    status.textContent = selectedProfile
      ? `${summary(selectedProfile)}${supported ? '' : text(' · Incompatible: this format is not available here; choose another profile.', ' · অসামঞ্জস্য: এই ফরম্যাট এখানে নেই; অন্য প্রোফাইল বাছুন।')}`
      : text('No saved profiles yet.', 'এখনও কোনো সেভ করা প্রোফাইল নেই।');
  };

  box.querySelector('[data-profile-save]').addEventListener('click', () => {
    const raw = {
      name: box.querySelector('[data-profile-name]').value,
      format: select.value,
      options: {
        prefer_h264: box.querySelector('[data-profile-h264]').checked,
        aspect_ratio: box.querySelector('[data-profile-ratio]').value,
      },
    };
    const profile = cleanProfile(raw);
    if (!profile) {
      const incompatible = raw.format.startsWith('audio:') && raw.options.aspect_ratio !== 'original';
      status.textContent = incompatible
        ? text('Incompatible option: canvas ratio is video-only. Choose Original for an audio profile.', 'অসামঞ্জস্য: ক্যানভাস অনুপাত শুধু ভিডিওর জন্য। অডিও প্রোফাইলে Original বাছুন।')
        : text('Enter a name and choose a supported format and option.', 'নাম, সমর্থিত ফরম্যাট ও অপশন দিন।');
      return;
    }
    profiles = profiles.filter((item) => item.name.toLocaleLowerCase() !== profile.name.toLocaleLowerCase());
    profiles.push(profile);
    profiles = profiles.slice(-20);
    store?.set?.('downloadProfiles', profiles);
    box.querySelector('[data-profile-name]').value = '';
    render();
    menu.value = String(profiles.length - 1);
    render();
  });
  menu.addEventListener('change', render);
  select.addEventListener('change', () => {
    if (select.dataset.profileApplying === 'true') return;
    delete select.dataset.profileOptions;
    delete select.dataset.profileName;
    if (selectedProfile) status.textContent = `${summary(selectedProfile)} · ${text('Format changed; saved profile is not active.', 'ফরম্যাট বদলেছে; সেভ করা প্রোফাইল আর সক্রিয় নয়।')}`;
  });
  applyButton.addEventListener('click', () => {
    const profile = profiles[Number(menu.value)];
    if (!profile) return;
    if (![...select.options].some((option) => option.value === profile.format)) {
      status.textContent = text('Incompatible: this collection does not offer that profile format.', 'অসামঞ্জস্য: এই কালেকশনে প্রোফাইলের ফরম্যাট নেই।');
      return;
    }
    select.value = profile.format;
    select.dataset.profileOptions = JSON.stringify(profile.options);
    select.dataset.profileName = profile.name;
    select.dataset.profileApplying = 'true';
    select.dispatchEvent(new doc.defaultView.Event('change', { bubbles: true }));
    delete select.dataset.profileApplying;
    status.textContent = `${summary(profile)} · ${text('Applied to future submissions only.', 'শুধু পরবর্তী submission-এ প্রয়োগ হয়েছে।')}`;
  });
  deleteButton.addEventListener('click', () => {
    const index = Number(menu.value);
    if (!profiles[index]) return;
    profiles.splice(index, 1);
    store?.set?.('downloadProfiles', profiles);
    delete select.dataset.profileOptions;
    delete select.dataset.profileName;
    render();
  });
  render();
  return box;
}

export function galleryManifest(data, indexes) {
  const selected = new Set((indexes || []).map(Number).filter(Number.isSafeInteger));
  const sourceText = (value, limit = 500) => typeof value === 'string' && value.trim() ? value.trim().slice(0, limit) : null;
  const sourceNumber = (value) => Number.isFinite(value) && value >= 0 ? value : null;
  return {
    manifestVersion: 1,
    title: sourceText(data?.title, 500),
    platform: sourceText(data?.platform, 80),
    mediaType: sourceText(data?.media_type, 80),
    uploader: sourceText(data?.uploader, 200),
    items: (Array.isArray(data?.items) ? data.items : []).filter((item) => selected.has(Number(item.index))).map((item, index) => ({
      sourceIndex: Number(item.index),
      order: index + 1,
      type: ['image', 'video', 'audio'].includes(item.type) ? item.type : null,
      extension: typeof item.ext === 'string' && /^[a-z0-9]{1,12}$/i.test(item.ext) ? item.ext.toLowerCase() : null,
      title: sourceText(item.title),
      alt: sourceText(item.alt),
      width: sourceNumber(item.width),
      height: sourceNumber(item.height),
      duration: sourceNumber(item.duration),
    })),
  };
}

// Collection row nodes are detached (not destroyed) between pages so selection, filtering, and listeners
// survive navigation. Only one bounded page remains connected to the live result tree.
export function collectionQuery(selector, root = document) {
  if (!root?.querySelectorAll) return [];
  const found = [...root.querySelectorAll(selector)];
  for (const list of root.querySelectorAll('[data-collection-paged]')) {
    for (const row of list._collectionRows || []) {
      if (row.matches(selector)) found.push(row);
      found.push(...row.querySelectorAll(selector));
    }
  }
  return [...new Set(found)];
}

export function paginateCollection(list, selector, bn = false, size = COLLECTION_PAGE_SIZE) {
  if (!list || list._collectionRows) return list?._collectionPager || null;
  const pageSize = Number.isSafeInteger(size) ? Math.min(100, Math.max(10, size)) : COLLECTION_PAGE_SIZE;
  const rows = [...list.children].filter((row) => row.matches(selector));
  if (rows.length <= pageSize) return null;
  list.dataset.collectionPaged = 'true';
  list.dataset.collectionTotal = String(rows.length);
  list._collectionRows = rows;
  let page = 0;
  let filter = () => true;
  const nav = list.ownerDocument.createElement('nav');
  nav.className = 'collection-pages';
  nav.setAttribute('aria-label', bn ? 'পৃষ্ঠার নেভিগেশন' : 'Collection pages');
  nav.innerHTML = `<button type="button" class="chip-btn" data-page-prev>${bn ? 'আগের পৃষ্ঠা' : 'Previous page'}</button><span role="status" aria-live="polite" data-page-status></span><button type="button" class="chip-btn" data-page-next>${bn ? 'পরের পৃষ্ঠা' : 'Next page'}</button>`;
  list.after(nav);
  const prev = nav.querySelector('[data-page-prev]');
  const next = nav.querySelector('[data-page-next]');
  const status = nav.querySelector('[data-page-status]');
  const draw = () => {
    const visible = rows.filter((row) => filter(row));
    const pages = Math.max(1, Math.ceil(visible.length / pageSize));
    page = Math.min(Math.max(page, 0), pages - 1);
    list.replaceChildren(...visible.slice(page * pageSize, (page + 1) * pageSize));
    list.setAttribute('aria-busy', 'false');
    status.textContent = bn
      ? `পৃষ্ঠা ${page + 1} / ${pages} · ${visible.length} টি ফলাফল`
      : `Page ${page + 1} of ${pages} · ${visible.length} matching items`;
    prev.disabled = page === 0;
    next.disabled = page === pages - 1;
    list._collectionPage = { page, pages, pageSize, matching: visible.length };
  };
  list._collectionFilter = (predicate) => { filter = typeof predicate === 'function' ? predicate : () => true; page = 0; draw(); };
  list._collectionPager = { draw, rows, nav };
  prev.addEventListener('click', () => { page -= 1; draw(); });
  next.addEventListener('click', () => { page += 1; draw(); });
  draw();
  return list._collectionPager;
}

function parseCollectionRange(value, indexes) {
  const input = String(value || '');
  if (!input.trim() || input.length > 1000) throw new Error('Invalid range');
  const ranges = input.split(',').map((part) => {
    const match = part.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
    if (!match) throw new Error('Invalid range');
    const start = Number(match[1]), end = Number(match[2] || match[1]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start) throw new Error('Invalid range');
    return [start, end];
  });
  return new Set(indexes.filter((index) => ranges.some(([start, end]) => index >= start && index <= end)));
}

export function installPlaylistControls(data, refresh, bn = false, doc = document) {
  const list = doc.querySelector('.pl-list');
  if (!list) return null;
  paginateCollection(list, '.pl-item', bn);
  const word = (en, bangla) => bn ? bangla : en;
  const box = doc.createElement('section');
  box.className = 'collection-controls';
  box.setAttribute('aria-label', word('Playlist selection controls', 'প্লেলিস্ট নির্বাচন নিয়ন্ত্রণ'));
  box.innerHTML = `
    <label>${word('Search playlist', 'প্লেলিস্ট খুঁজুন')}<input type="search" data-pl-search></label>
    <label>${word('Select indexes (1–10, 15)', 'নম্বর বাছুন (1–10, 15)')}<input data-pl-range inputmode="text" placeholder="1–10, 15"></label>
    <div class="collection-actions"><button type="button" class="chip-btn" data-pl-apply>${word('Apply range', 'রেঞ্জ প্রয়োগ')}</button><button type="button" class="chip-btn" data-pl-visible>${word('Select visible page', 'দৃশ্যমান পৃষ্ঠা বাছুন')}</button></div>
    <p role="status" aria-live="polite" data-pl-status></p>
    <small>${word('Search only hides rows; hidden selections stay selected. “Select all” covers all loaded available entries; “Select visible page” affects only the current page. Range replaces selection using loaded, selectable source indexes. Known unavailable/nested entries are skipped; source availability can change.', 'খোঁজ শুধু সারি আড়াল করে; লুকানো নির্বাচন থাকে। “সব” লোড হওয়া উপলব্ধ আইটেম বাছে; “দৃশ্যমান পৃষ্ঠা” শুধু বর্তমান পৃষ্ঠা বাছে। রেঞ্জ লোড হওয়া উপলব্ধ নম্বর থেকে নির্বাচন করে। জানা unavailable/nested বাদ; সোর্সের অবস্থা বদলাতে পারে।')}</small>`;
  list.before(box);
  const rows = () => collectionQuery('.pl-item', doc);
  const checks = () => collectionQuery('.pl-check', doc);
  const search = box.querySelector('[data-pl-search]');
  const status = box.querySelector('[data-pl-status]');
  const applyFilter = () => {
    const query = search.value.trim().toLocaleLowerCase();
    let visible = 0;
    for (const row of rows()) {
      row.hidden = !!query && !row.textContent.toLocaleLowerCase().includes(query);
      if (!row.hidden) visible += 1;
    }
    list._collectionFilter?.((row) => !row.hidden);
    status.textContent = `${visible} ${word('matching items. Selection is retained.', 'টি মিলেছে। নির্বাচন অক্ষত আছে।')}`;
  };
  search.addEventListener('input', applyFilter);
  box.querySelector('[data-pl-apply]').addEventListener('click', () => {
    const input = box.querySelector('[data-pl-range]');
    try {
      const available = data.entries.filter((entry) => !entry.nested && !entry.unavailable).map((entry) => entry.index);
      const selected = parseCollectionRange(input.value, available);
      checks().forEach((checkbox) => { checkbox.checked = !checkbox.disabled && selected.has(Number(checkbox.dataset.idx)); });
      refresh();
      input.removeAttribute('aria-invalid');
      status.textContent = `${selected.size} ${word('available entries selected across all pages.', 'টি উপলব্ধ আইটেম সব পৃষ্ঠা থেকে নির্বাচিত।')}`;
    } catch {
      input.setAttribute('aria-invalid', 'true');
      status.textContent = word('Enter a valid range, for example 1–10, 15. The current selection is unchanged.', 'সঠিক রেঞ্জ দিন, যেমন 1–10, 15। বর্তমান নির্বাচন অপরিবর্তিত।');
    }
  });
  box.querySelector('[data-pl-visible]').addEventListener('click', () => {
    const visibleRows = [...list.children].filter((row) => row.matches('.pl-item') && !row.hidden);
    const visibleChecks = visibleRows.map((row) => row.querySelector('.pl-check')).filter((checkbox) => checkbox && !checkbox.disabled);
    const select = !visibleChecks.length || !visibleChecks.every((checkbox) => checkbox.checked);
    visibleChecks.forEach((checkbox) => { checkbox.checked = select; });
    refresh();
    status.textContent = `${visibleChecks.filter((checkbox) => checkbox.checked).length} ${word('selectable items selected on this page.', 'টি বাছাইযোগ্য আইটেম এই পৃষ্ঠায় নির্বাচিত।')}`;
  });
  return box;
}

export function installGalleryFilter(data, bn = false, doc = document, onSelectionChanged = () => {}, onVisibleSelection = () => {}) {
  const grid = doc.querySelector('#gGrid');
  if (!grid) return null;
  paginateCollection(grid, '.g-item, .g-audio', bn);
  const word = (en, bangla) => bn ? bangla : en;
  const box = doc.createElement('section');
  box.className = 'collection-controls';
  box.setAttribute('aria-label', word('Gallery filters and selection', 'গ্যালারি ফিল্টার ও নির্বাচন'));
  box.innerHTML = `
    <label>${word('Show media', 'মিডিয়া দেখুন')}<select data-gallery-filter aria-label="${word('Filter gallery items', 'গ্যালারি আইটেম ফিল্টার')}"><option value="">${word('All types', 'সব ধরন')}</option><option value="image">${word('Photos', 'ছবি')}</option><option value="video">${word('Videos', 'ভিডিও')}</option><option value="audio">${word('Audio', 'অডিও')}</option></select></label>
    <button type="button" class="chip-btn" data-gallery-visible>${word('Select visible page', 'দৃশ্যমান পৃষ্ঠা বাছুন')}</button>
    <p role="status" aria-live="polite" data-gallery-status></p>
    <small>${word('Filtering keeps selection. “Select all” covers every visual item; “Select visible page” affects only the current filtered page. Selected-download review preserves source order; All ZIP remains separate.', 'ফিল্টার নির্বাচন রাখে। “সব” সব দৃশ্যমান মিডিয়া বাছে; “দৃশ্যমান পৃষ্ঠা” শুধু ফিল্টার করা বর্তমান পৃষ্ঠা বাছে। নির্বাচিত ডাউনলোড সোর্সের ক্রম রাখে; All ZIP আলাদা।')}</small>`;
  grid.before(box);
  const allRows = () => [...collectionQuery('.g-item, .g-audio', doc)];
  const status = box.querySelector('[data-gallery-status]');
  const filter = box.querySelector('[data-gallery-filter]');
  const apply = () => {
    const type = filter.value;
    let visible = 0;
    for (const row of allRows()) {
      const rowType = row.matches('.g-audio') ? 'audio' : data.items.find((item) => item.index === Number(row.dataset.gi))?.type;
      row.hidden = !!type && rowType !== type;
      if (!row.hidden) visible += 1;
    }
    grid._collectionFilter?.((row) => !row.hidden);
    status.textContent = `${visible} ${word('matching items. Selection is retained.', 'টি মিলেছে। নির্বাচন অক্ষত আছে।')}`;
    onSelectionChanged();
  };
  filter.addEventListener('change', apply);
  box.querySelector('[data-gallery-visible]').addEventListener('click', () => {
    const visibleRows = [...grid.children].filter((row) => row.matches('.g-item') && !row.hidden);
    const indexes = visibleRows.map((row) => Number(row.dataset.gi));
    onVisibleSelection(indexes);
    onSelectionChanged();
  });
  apply();
  return box;
}
