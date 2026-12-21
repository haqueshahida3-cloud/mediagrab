import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../../local-intelligence.js', import.meta.url), 'utf8');
const intelligence = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

const parsed = intelligence.parseLocalSearch('show YouTube videos last week NASA', 1_700_000_000_000);
assert.equal(parsed.platform, 'youtube');
assert.equal(parsed.kind, 'video');
assert.equal(parsed.query, 'NASA');
assert.equal(parsed.from, Math.floor((1_700_000_000_000 - 7 * 86400000) / 1000));
assert.equal(parsed.to, null);
assert.equal(parsed.interpreted, true);
assert.match(parsed.note, /no external AI model/i);
assert.equal(intelligence.parseLocalSearch('before:2024-02-01 songs').kind, 'audio');
assert.equal(intelligence.parseLocalSearch('before:2024-02-01 songs').to, Date.parse('2024-02-01T00:00:00Z') / 1000 + 86399);
assert.equal(intelligence.parseLocalSearch('plain title').query, 'plain title');

const youtube = intelligence.analyzeMediaLink('https://www.youtube.com/shorts/example');
assert.equal(youtube.valid, true);
assert.equal(youtube.platform, 'youtube');
assert.equal(youtube.typeHint, 'video-or-post');
assert.equal(youtube.aiOrigin, 'unknown');
assert.match(youtube.message, /No network request was made/);
assert.equal(intelligence.analyzeMediaLink('http://127.0.0.1/admin').risk, 'private-or-local-host');
assert.equal(intelligence.analyzeMediaLink('https://192.0.2.1/').risk, 'ip-literal-review');
assert.equal(intelligence.analyzeMediaLink('javascript:alert(1)').risk, 'unsupported-scheme');
assert.equal(intelligence.analyzeMediaLink('not a url').valid, false);
assert.equal(intelligence.analyzeMediaLink('https://user:pass@example.com').risk, 'credentials-or-host');

console.log('V10 local Smart Search and URL-only link analysis passed');
