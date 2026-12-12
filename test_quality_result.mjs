import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const load = async path => import('data:text/javascript;base64,' + Buffer.from(readFileSync(new URL(path, import.meta.url), 'utf8')).toString('base64'));
const { qualityLabel } = await load('./quality-label.js');
const { EXTRA } = await load('./i18n-v2.js');
const source = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
test('honest source-resolution labels', () => {
  for (const [h, label] of [[1080,'1080p'], [1440,'1440p'], [2160,'4K'], [4320,'8K'], [270,'270p'], [720,'720p'], [0,''], [NaN,'']]) assert.equal(qualityLabel(h), label);
});
test('quality sheet renders localized labels, All state and nonstandard qualities', () => {
  const body = source.slice(source.indexOf('const RUNG_BADGE'), source.indexOf('function videoPanel'));
  for (const lang of ['en', 'bn']) {
    const render = new Function('qualityLabel', 'localDigits', 'esc', 'fmtBytes', 't', body + '; return qualitySheet;')(qualityLabel, String, String, String, key => EXTRA[lang][key] || key);
    const html = render({ video: [{res:1080,id:'a',size:20}, {res:270,id:'b'}] });
    assert.ok(html.includes('1080p'));
    assert.ok(!html.includes('1.08K'));
    assert.ok(!html.includes('qs.title'));
    assert.ok(!html.includes('qs.other'));
    assert.ok(html.includes('data-qrung="all" aria-pressed="true"'));
    assert.ok(html.includes('data-qrung="other"'));
  }
});
