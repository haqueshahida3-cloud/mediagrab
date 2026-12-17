import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

if (typeof globalThis.requestAnimationFrame !== 'function') globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);

const load = (rel) => import('data:text/javascript;base64,' + Buffer.from(readFileSync(new URL('../../' + rel, import.meta.url), 'utf8')).toString('base64'));

const dedupe = await load('dedupe.js');
const sched = await load('batch-scheduler.js');
const vlist = await load('virtual-list.js');
const sc = await load('smart-collections.js');

/* dedupe */
const items = [
  { url: 'https://youtube.com/watch?v=AAA', kind: 'video', quality: '720', ts: 100 },
  { url: 'https://youtube.com/watch?v=AAA', kind: 'video', quality: '720', ts: 200 },
  { url: 'https://youtube.com/watch?v=AAA', kind: 'video', quality: '1080', ts: 150 },
  { url: 'https://youtube.com/watch?v=BBB', kind: 'video', quality: '720', ts: 300 },
];
assert.equal(dedupe.canonicalMediaKey(items[0]), dedupe.canonicalMediaKey(items[1]));
assert.notEqual(dedupe.canonicalMediaKey(items[0]), dedupe.canonicalMediaKey(items[2]));
const groups = dedupe.findDuplicateGroups(items);
assert.equal(groups.length, 1);
assert.equal(groups[0].indexes.length, 2);
const keep = dedupe.chooseKeepIndex(items, groups[0].indexes);
assert.equal(keep, 0); // earliest ts
const drop = dedupe.duplicatesToRemove(items, groups);
assert.deepEqual([...drop], [1]);
assert.equal(dedupe.duplicateCount(items), 2);

/* scheduler */
const s = sched.defaultScheduler();
assert.equal(s.enabled, false);
assert.equal(sched.canSubmitNow(s, 0), true);
assert.equal(sched.canSubmitNow(s, 9), true); // disabled ignores cap
const on = { ...s, enabled: true, maxConcurrent: 2, offPeakOnly: true, windowStart: 22, windowEnd: 6 };
assert.equal(sched.inOffPeakWindow(on, 23), true);
assert.equal(sched.inOffPeakWindow(on, 3), true);
assert.equal(sched.inOffPeakWindow(on, 12), false);
assert.equal(sched.canSubmitNow(on, 1, new Date(2020, 0, 1, 23).getTime()), true);
assert.equal(sched.canSubmitNow(on, 1, new Date(2020, 0, 1, 12).getTime()), false);
assert.equal(sched.canSubmitNow(on, 2, new Date(2020, 0, 1, 23).getTime()), false); // over concurrency
assert.equal(sched.canRetry(s, 0), false); // disabled: no auto-retry (preserves default drop)
assert.equal(sched.canRetry(on, 2), true);
assert.equal(sched.canRetry(on, 3), false);
assert.equal(sched.concurrencyCap(s, 3), 3);
assert.equal(sched.concurrencyCap(on, 3), 2);
const until = sched.msUntilWindowStart(on, new Date(2020, 0, 1, 12).getTime());
assert.ok(until > 0 && until <= 11 * 3600 * 1000 + 60 * 60000);
const noWindow = sched.msUntilWindowStart(on, new Date(2020, 0, 1, 23).getTime());
assert.equal(noWindow, 0);

/* virtual list (pure window + DOM mount) */
assert.deepEqual(vlist.computeWindow(1000, 0, 300, 56, 6), { start: 0, end: 13 });
assert.deepEqual(vlist.computeWindow(1000, 560, 300, 56, 6), { start: 4, end: 23 }); // first=10, visible=6, +overscan(6)+1 -> 23
assert.deepEqual(vlist.computeWindow(5, 0, 300, 56, 6), { start: 0, end: 5 });
const dom = new JSDOM('<div id="host"></div>');
globalThis.window = dom.window;
globalThis.document = dom.window.document;
const root = dom.window.document.querySelector('#host');
Object.defineProperty(root, 'clientHeight', { value: 300, configurable: true });
const data = Array.from({ length: 500 }, (_, i) => ({ i }));
let rendered = 0;
const api = vlist.mountVirtualList(root, { items: data, rowHeight: 56, overscan: 6, renderRow: (item) => { rendered++; const d = dom.window.document.createElement('div'); d.textContent = 'r' + item.i; return d; } });
await new Promise((r) => setTimeout(r, 25));
assert.equal(api.count, 500);
const mountedInitial = root.querySelectorAll('div[style*="absolute"]').length;
assert.ok(mountedInitial > 0 && mountedInitial < 60, 'mounted a windowed subset, not all 500');
root.scrollTop = 560; root.dispatchEvent(new dom.window.Event('scroll'));
await new Promise((r) => setTimeout(r, 25));
const firstVisible = [...root.children[0].children].map((c) => c.textContent).filter((t) => t && t.startsWith('r'))[0];
assert.ok(firstVisible && Number(firstVisible.slice(1)) >= 4, 'scrolled window shows later rows: ' + firstVisible);
api.setItems(data.slice(0, 3));
await new Promise((r) => setTimeout(r, 25));
assert.ok(root.querySelectorAll('div[style*="absolute"]').length <= 3, 'setItems shrinks mounted rows');
api.destroy();
dom.window.close();

/* smart collections + automation */
const catalog = sc.buildCatalog({
  history: [{ url: 'https://youtube.com/watch?v=1', title: 'NASA Mars', platform: 'youtube', type: 'video', mt: 'video', ts: 500 }],
  recent: [{ req: { url: 'https://instagram.com/p/x', kind: 'photo' }, filename: 'beach.jpg', platform: 'instagram', kind: 'photo', ts: 600 }],
  pending: [{ body: { url: 'https://youtube.com/watch?v=2', kind: 'video', quality: '720' } }],
  info: { url: 'https://youtube.com/playlist?list=z', title: 'Mix', platform: 'youtube', type: 'playlist', items: [{ index: 1, type: 'video', title: 'A' }, { index: 2, type: 'audio', title: 'B' }] },
});
assert.equal(catalog.length, 1 + 1 + 1 + 1 + 2);
const ytVideos = catalog.filter((c) => c.platform === 'youtube' && c.kind === 'video');
assert.equal(ytVideos.length, 3); // history + pending + playlist video item

const col = sc.createCollection('NASA', { creator: 'nasa' });
const matched = sc.evaluateCollection(col, catalog);
assert.equal(matched.length, 1);
assert.equal(matched[0].title, 'NASA Mars');

const search = sc.searchCatalog(catalog, { kind: 'photo' });
assert.equal(search.length, 1);
assert.equal(search[0].platform, 'instagram');

const fakeStore = { _m: new Map(), get(n, f) { return this._m.has(n) ? this._m.get(n) : f; }, set(n, v) { this._m.set(n, v); } };
sc.saveCollections(fakeStore, [col]);
assert.equal(sc.loadCollections(fakeStore).length, 1);
assert.equal(sc.loadCollections(fakeStore)[0].name, 'NASA');

const rule = sc.createRule('NASA videos', { platform: 'youtube', kind: 'video' }, { format: 'video:1080', prefer_h264: true, aspect_ratio: '16:9' }, col.id);
sc.saveRules(fakeStore, [rule]);
const auto = sc.applyAutomation([rule], { platform: 'youtube', kind: 'video', title: 'NASA Mars', url: 'https://youtube.com/watch?v=1' });
assert.equal(auto.collectionId, col.id);
assert.equal(auto.profile.format, 'video:1080');
const applied = sc.applyAutomationToBody({ url: 'u', kind: 'video', title: 't', options: {} }, auto);
assert.equal(applied.quality, '1080');
assert.equal(applied.options.prefer_h264, true);
assert.equal(applied.options.aspect_ratio, '16:9');
assert.equal(sc.tagCollection([col], col.id, 'https://youtube.com/watch?v=1'), true);
assert.equal(sc.applyAutomation([rule], { platform: 'instagram', kind: 'photo' }), null);

console.log('v6.4.0 modules — dedupe, scheduler, virtual list, smart collections/automation passed');
