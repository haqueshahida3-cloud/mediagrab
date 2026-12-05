import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './helpers.mjs';

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const PACKAGE_FILES = [
  'manifest.json', 'popup.html', 'popup.css', 'popup.js', 'background.js',
  'js/core.js', 'js/api-client.js', 'icons/icon-16.png', 'icons/icon-32.png',
  'icons/icon-48.png', 'icons/icon-128.png', 'LICENSE',
];

test('manifest is Firefox MV3 with an event page, not a Chromium service worker', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, packageJson.version);
  assert.deepEqual(manifest.background.scripts, ['js/core.js', 'js/api-client.js', 'background.js']);
  assert.equal(manifest.background.service_worker, undefined);
  assert.equal(manifest.background.persistent, undefined);
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(manifest.options_page, undefined);
  assert.equal(manifest.browser_specific_settings.gecko.strict_min_version, '140.0');
  assert.equal(manifest.browser_specific_settings.gecko_android.strict_min_version, '142.0');
  assert.match(manifest.browser_specific_settings.gecko.id, /@/);
  assert.deepEqual(manifest.browser_specific_settings.gecko.data_collection_permissions.required, ['browsingActivity', 'websiteContent']);
  assert.equal(manifest.action.default_popup, 'popup.html');
});

test('permissions and host access are narrowly justified', () => {
  assert.deepEqual(new Set(manifest.permissions), new Set(['activeTab', 'storage', 'alarms', 'downloads']));
  assert.deepEqual(manifest.host_permissions, ['https://mediagrab-ws9w.onrender.com/*']);
  assert.equal(manifest.optional_permissions, undefined);
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.ok(!manifest.permissions.includes('cookies'));
  assert.ok(!manifest.permissions.includes('tabs'));
  assert.ok(!manifest.permissions.includes('webRequest'));
});

test('every manifest and HTML asset exists and is packaged', () => {
  const named = [
    manifest.action.default_popup,
    ...Object.values(manifest.action.default_icon),
    ...Object.values(manifest.icons),
    ...manifest.background.scripts,
  ];
  for (const rel of named) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `missing ${rel}`);
    assert.ok(PACKAGE_FILES.includes(rel), `${rel} is not in the build allowlist`);
  }
  for (const rel of PACKAGE_FILES) assert.ok(fs.existsSync(path.join(ROOT, rel)), `missing ${rel}`);
});

test('popup uses local deferred scripts and no inline executable code', () => {
  const html = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  assert.doesNotMatch(html, /javascript:/i);
  const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(scripts, ['js/core.js', 'js/api-client.js', 'popup.js']);
  for (const rel of scripts) {
    assert.match(html, new RegExp(`<script[^>]+src="${rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]+defer`));
  }
  const css = fs.readFileSync(path.join(ROOT, 'popup.css'), 'utf8');
  assert.doesNotMatch(css, /@import|url\(\s*['"]?https?:/i);
});

test('runtime code has no eval, remote scripts, or arbitrary fetch host', () => {
  for (const rel of ['js/core.js', 'js/api-client.js', 'background.js', 'popup.js']) {
    const source = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.doesNotMatch(source, /\beval\s*\(|new\s+Function\s*\(/);
    assert.doesNotMatch(source, /createElement\(['"]script['"]\)/);
    const urls = [...source.matchAll(/https?:\/\/[^\s'"`)]+/g)].map((match) => match[0]);
    for (const url of urls) assert.equal(url, 'https://mediagrab-ws9w.onrender.com', `unexpected remote URL in ${rel}: ${url}`);
  }
});

test('icons are real PNGs at the declared sizes', () => {
  for (const [size, rel] of Object.entries(manifest.icons)) {
    const data = fs.readFileSync(path.join(ROOT, rel));
    assert.equal(data.subarray(1, 4).toString(), 'PNG');
    assert.equal(data.readUInt32BE(16), Number(size));
    assert.equal(data.readUInt32BE(20), Number(size));
  }
});

test('build produces a deterministic ZIP that passes the stdlib verifier', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mediagrab-firefox-test-'));
  try {
    const first = path.join(temp, 'first.zip');
    const second = path.join(temp, 'second.zip');
    for (const output of [first, second]) {
      const result = spawnSync('python3', [path.join(ROOT, 'build.py'), '--output', output], { encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr || result.stdout);
    }
    assert.deepEqual(fs.readFileSync(first), fs.readFileSync(second), 'ZIP bytes must be reproducible');
    const verified = spawnSync('python3', [path.join(ROOT, 'build.py'), '--verify', first], { encoding: 'utf8' });
    assert.equal(verified.status, 0, verified.stderr || verified.stdout);
    assert.match(verified.stdout, /12 files/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('documentation covers the real API, build, bot-check handoff and review limits', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  for (const probe of ['/api/info', '/api/download', '/api/jobs/{id}', '/api/jobs/{id}/file', 'npm run build', 'Mozilla', 'human check', 'not approved']) {
    assert.ok(readme.includes(probe), `README missing ${probe}`);
  }
});
