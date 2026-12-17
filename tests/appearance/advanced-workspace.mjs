import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const source = readFileSync(new URL('../../advanced-workspace.js', import.meta.url), 'utf8');
const workspace = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const {
  appliedProfileOptions, cleanProfile, collectionQuery, downloadPlan, galleryManifest,
  installGalleryFilter, installPlaylistControls, installProfiles, isUncertainSubmissionError, paginateCollection,
} = workspace;

const key = (item) => JSON.stringify([item.url, item.playlist_index ?? null, item.kind, item.quality]);
const plan = downloadPlan([
  { url: 'a', kind: 'video', quality: '720', estimatedBytes: 100 },
  { url: 'a', kind: 'video', quality: '720', estimatedBytes: 100 },
  { url: 'b', kind: 'video', quality: '720', estimatedBytes: 200 },
], [{ url: 'a', kind: 'video', quality: '720' }], key);
assert.equal(plan.items.length, 1);
assert.equal(plan.duplicates, 2);
assert.equal(plan.estimatedBytes, 200);
assert.equal(downloadPlan([{ url: 'c' }, { url: 'd', estimatedBytes: 200 }], [], key).estimatedBytes, null);
assert.equal(downloadPlan([{ url: 'c', estimatedBytes: Number.MAX_SAFE_INTEGER }, { url: 'd', estimatedBytes: 10 }], [], key).estimatedBytes, null);
assert.equal(isUncertainSubmissionError(new TypeError('network failed')), true);
assert.equal(isUncertainSubmissionError({ status: 503 }), true);
assert.equal(isUncertainSubmissionError({ status: 408 }), true);
assert.equal(isUncertainSubmissionError({ status: 400 }), false);
assert.equal(isUncertainSubmissionError({ status: 429 }), false);

assert.deepEqual(cleanProfile({ name: '  Phone  ', format: 'video:720', options: { prefer_h264: false, aspect_ratio: '9:16' } }), {
  name: 'Phone', format: 'video:720', options: { prefer_h264: false, aspect_ratio: '9:16' },
});
assert.equal(cleanProfile({ name: 'bad', format: 'video:7;20' }), null);
assert.equal(cleanProfile({ name: 'bad audio canvas', format: 'audio:m4a', options: { aspect_ratio: '16:9' } }), null);

const profileDom = new JSDOM('<div><select id="fmt"><option value="video:720">Video 720p</option><option value="video:2160">Video 2160p</option><option value="audio:m4a">Audio M4A</option></select></div>');
const profileSelect = profileDom.window.document.querySelector('#fmt');
const stored = new Map();
const store = { get: (name, fallback) => stored.has(name) ? stored.get(name) : fallback, set: (name, value) => stored.set(name, value) };
const profileBox = installProfiles(profileSelect, store, false, profileDom.window.document);
profileBox.querySelector('[data-profile-name]').value = 'Phone vertical';
profileBox.querySelector('[data-profile-ratio]').value = '9:16';
profileBox.querySelector('[data-profile-h264]').checked = false;
profileBox.querySelector('[data-profile-save]').click();
assert.equal(stored.get('downloadProfiles').length, 1);
assert.match(profileBox.querySelector('[data-profile-status]').textContent, /Canvas 9:16/);
profileBox.querySelector('[data-profile-apply]').click();
assert.equal(profileSelect.value, 'video:720');
assert.deepEqual(appliedProfileOptions(profileSelect, 'video', true), { prefer_h264: false, aspect_ratio: '9:16' });
assert.match(profileBox.querySelector('[data-profile-status]').textContent, /future submissions only/);
profileSelect.value = 'audio:m4a';
profileSelect.dispatchEvent(new profileDom.window.Event('change', { bubbles: true }));
assert.equal(profileSelect.dataset.profileOptions, undefined);
assert.deepEqual(appliedProfileOptions(profileSelect, 'audio', false), { prefer_h264: false });
profileBox.querySelector('[data-profile-ratio]').value = '16:9';
profileBox.querySelector('[data-profile-name]').value = 'Invalid audio';
profileBox.querySelector('[data-profile-save]').click();
assert.match(profileBox.querySelector('[data-profile-status]').textContent, /canvas ratio is video-only/);
assert.equal(stored.get('downloadProfiles').length, 1);
const incompatibleDom = new JSDOM('<div><select><option value="video:720">Video 720p</option></select></div>');
const incompatibleSelect = incompatibleDom.window.document.querySelector('select');
installProfiles(incompatibleSelect, { get: () => [{ name: '8K', format: 'video:4320', options: { aspect_ratio: 'original' } }] }, false, incompatibleDom.window.document);
assert.equal(incompatibleDom.window.document.querySelector('[data-profile-apply]').disabled, true);
assert.match(incompatibleDom.window.document.querySelector('[data-profile-status]').textContent, /Incompatible/);
profileDom.window.close(); incompatibleDom.window.close();

const manifest = galleryManifest({
  title: 'A source title', platform: 'instagram', media_type: 'carousel', uploader: 'creator',
  url: 'https://private.example/post', items: [
    { index: 7, type: 'video', ext: 'MP4', title: 'Clip', width: 720, height: 1280, url: 'https://private.example/media' },
    { index: 2, type: 'image', ext: 'jpg', alt: 'First photo', width: 900, height: 900, preview: '/api/thumb?token=secret' },
    { index: 9, type: 'audio', ext: 'm4a' },
  ],
}, [2, 7]);
assert.deepEqual(manifest.items.map((item) => [item.sourceIndex, item.order]), [[7, 1], [2, 2]]);
assert.equal('url' in manifest, false);
assert.equal('preview' in manifest.items[0], false);
assert.equal(JSON.stringify(manifest).includes('private.example'), false);

const rows = Array.from({ length: 125 }, (_, index) => `<div class="row" data-index="${index}"><input class="selectable" type="checkbox" ${index === 0 ? 'checked' : ''}></div>`).join('');
const pagerDom = new JSDOM(`<div id="host"><div id="list">${rows}</div></div>`);
const pagerDoc = pagerDom.window.document;
const list = pagerDoc.querySelector('#list');
paginateCollection(list, '.row', false, 40);
assert.equal(list.children.length, 40);
assert.equal(collectionQuery('.row', pagerDoc).length, 125);
assert.equal(collectionQuery('.selectable:checked', pagerDoc).length, 1);
assert.equal(list._collectionPage.pages, 4);
list.parentElement.querySelector('[data-page-next]').click();
assert.equal(list.children.length, 40);
assert.equal(list._collectionPage.page, 1);
assert.equal(collectionQuery('.row', pagerDoc).length, 125);
const first = collectionQuery('.row', pagerDoc).find((row) => row.dataset.index === '0');
assert.equal(first.querySelector('input').checked, true);
list._collectionFilter((row) => Number(row.dataset.index) >= 100);
assert.equal(list.children.length, 25);
assert.equal(list._collectionPage.pages, 1);
assert.equal(list._collectionPage.matching, 25);

for (const bn of [false, true]) {
  const entries = Array.from({ length: 85 }, (_, index) => ({ index: index + 1, title: `Playlist item ${index + 1}`, unavailable: index === 4, nested: index === 8 }));
  const playlistDom = new JSDOM(`<div class="pl-list">${entries.map((entry) => `<div class="pl-item"><input type="checkbox" class="pl-check" data-idx="${entry.index}" ${entry.unavailable || entry.nested ? 'disabled' : ''}><span>Playlist item ${entry.index}</span></div>`).join('')}</div>`);
  const doc = playlistDom.window.document;
  let refreshCount = 0;
  const listNode = doc.querySelector('.pl-list');
  installPlaylistControls({ entries }, () => refreshCount++, bn, doc);
  assert.equal(listNode.children.length, 40);
  assert.equal(collectionQuery('.pl-item', doc).length, 85);
  doc.querySelector('[data-pl-search]').value = 'item 80';
  doc.querySelector('[data-pl-search]').dispatchEvent(new playlistDom.window.Event('input'));
  assert.equal(listNode.children.length, 1);
  assert.equal(listNode._collectionPage.matching, 1);
  doc.querySelector('[data-pl-search]').value = '';
  doc.querySelector('[data-pl-search]').dispatchEvent(new playlistDom.window.Event('input'));
  doc.querySelector('[data-pl-visible]').click();
  assert.equal(refreshCount, 1);
  const selectedVisible = [...listNode.children].filter((row) => row.querySelector('.pl-check')?.checked).length;
  assert.equal(selectedVisible, 38);
  doc.querySelector('[data-pl-range]').value = '1-10, 80';
  doc.querySelector('[data-pl-apply]').click();
  assert.equal(collectionQuery('.pl-check:checked', doc).length, 9); // known unavailable and nested indexes are excluded
  assert.equal(refreshCount, 2);
  const before = collectionQuery('.pl-check:checked', doc).map((checkbox) => checkbox.dataset.idx);
  doc.querySelector('[data-pl-range]').value = '10-2';
  doc.querySelector('[data-pl-apply]').click();
  assert.deepEqual(collectionQuery('.pl-check:checked', doc).map((checkbox) => checkbox.dataset.idx), before);
  playlistDom.window.close();
}

const galleryDom = new JSDOM('<div id="gGrid"><div class="g-item" data-gi="1"></div><div class="g-item" data-gi="2"></div><div class="g-audio" data-gaudio="3"></div></div>');
const galleryDoc = galleryDom.window.document;
const visibleChanges = [];
let selectionRefreshes = 0;
installGalleryFilter({ items: [{ index: 1, type: 'image' }, { index: 2, type: 'video' }, { index: 3, type: 'audio' }] }, false, galleryDoc, () => selectionRefreshes++, (indexes) => visibleChanges.push(indexes));
const galleryFilter = galleryDoc.querySelector('[data-gallery-filter]');
galleryFilter.value = 'video';
galleryFilter.dispatchEvent(new galleryDom.window.Event('change'));
assert.equal([...galleryDoc.querySelector('#gGrid').children].filter((row) => !row.hidden).length, 1);
assert.equal(galleryDoc.querySelector('#gGrid').children[1].dataset.gi, '2');
galleryDoc.querySelector('[data-gallery-visible]').click();
assert.deepEqual(visibleChanges, [[2]]);
assert.ok(selectionRefreshes >= 2);
galleryDom.window.close(); pagerDom.window.close();

console.log('Advanced workspace plan, uncertainty, profile, source-only manifest, paged playlist/gallery selection and bounded DOM helpers passed');
