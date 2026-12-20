import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<div id="adminApp"></div>', { runScripts: 'outside-only' });
const { window } = dom;
const esc = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
Object.assign(window, { esc, initChrome: () => {}, api: () => new Promise(() => {}) });
const source = readFileSync(new URL('../../admin.js', import.meta.url), 'utf8').replace(/^import .*;$/m, '');
window.eval(source);
const titan = {
  concurrency: { adaptive: true, running: 1, effective: 1, maximum: 3, pending: 4, queue_limit: 128, memory_percent: 89 },
  recovery: { enabled: true, restored: 7, journal_errors: 0 },
  platform_downloads: { 'YouTube <script>': { success: 3, failed: 1, success_percent: 75 } },
  recent_error_codes: { 'busy<img>': 2 },
  timing_seconds: { download: 0.5 },
};
const root = window.document.getElementById('adminApp');
root.innerHTML = window.renderTitan(titan);
assert.equal(root.querySelector('h2').textContent, 'Titan X');
assert.match(root.textContent, /Adaptive/);
assert.match(root.textContent, /1 running · 1 of 3 slots/);
assert.match(root.textContent, /4 waiting/);
assert.match(root.textContent, /89%/);
assert.match(root.textContent, /7 restored/);
assert.match(root.textContent, /YouTube <script>/);
assert.match(root.textContent, /busy<img>/);
assert.match(root.textContent, /0.5 s/);
assert.equal(root.querySelector('script, img'), null);
assert.equal(window.renderTitan(undefined), '');
window.close();
console.log('Titan admin monitoring and escaping checks passed');
