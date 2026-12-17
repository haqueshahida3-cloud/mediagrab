import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../workspace-tools.js', import.meta.url), 'utf8');
const tools = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));

const exported = tools.createWorkspaceExport({
  history: [{ url: 'https://example.com/a', title: 'A', ts: 100, thumb: 'must-not-export' }],
  recent: [{ id: 'r1', req: { url: 'https://example.com/b', kind: 'video', secret: true }, filename: 'b.mp4', size: 123 }],
  collections: [{ id: 'c1', name: 'Saved', urls: ['https://example.com/a'] }],
  rules: [{ id: 'rule1', name: 'Rule', match: { platform: 'example' }, profile: { format: 'video:720' }, enabled: true }],
  exportedAt: 1234,
});
assert.equal(exported.schema, 'mediagrab-workspace-v1');
assert.equal(exported.exportedAt, 1234);
assert.equal(exported.data.history[0].thumb, undefined);
assert.equal(exported.data.recent[0].req.secret, undefined);
assert.equal(tools.parseWorkspaceImport('{nope').ok, false);
assert.equal(tools.parseWorkspaceImport({ schema: 'other', data: {} }).ok, false);
const parsed = tools.parseWorkspaceImport(exported);
assert.equal(parsed.ok, true);
assert.deepEqual(parsed.counts, { history: 1, recent: 1, collections: 1, rules: 1 });
const merged = tools.mergeWorkspaceData({ history: [{ url: 'https://old', ts: 1 }], recent: [], collections: [{ id: 'c1', name: 'Existing' }], rules: [] }, parsed.data);
assert.equal(merged.history.length, 2);
assert.equal(merged.collections.length, 1); // existing ID wins
assert.equal(merged.collections[0].name, 'Existing');

const links = tools.splitPastedLinks('https://example.com/a\nhttps://example.com/a\nnot-a-link\njavascript:alert(1)\nftp://example.com/file');
assert.equal(links.valid.length, 1);
assert.equal(links.duplicates.length, 1);
assert.equal(links.invalid.length, 3);
assert.equal(tools.splitPastedLinks(Array.from({ length: 8 }, (_, i) => `https://e${i}.example/a`).join('\n'), 3).truncated, true);
const options = [{ height: 1080, duration: 90 }, { height: 720, duration: 20 }, { height: 2160, duration: 3600 }];
assert.deepEqual(tools.filterAdvisorOptions(options, { maxDuration: 120 }).map((x) => x.height), [1080, 720]);

console.log('v6.6.0 workspace export/import, local merge, batch link validation, and format advisor helpers passed');
