import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { WALLPAPERS, WALLPAPER_CATEGORIES, NEW_THEMES, SCENES, EXTRA_ACCENTS, APPEARANCE_STRINGS, wallpaperPage, wallpaperById } from './appearance-data.js';

test('1000 distinct bundled original 4K vector assets with safe fixed paths', () => {
  assert.equal(WALLPAPERS.length, 1000);
  const hashes = new Set();
  for (const wallpaper of WALLPAPERS) {
    assert.match(wallpaper.url, /^\/static\/wallpapers\/(?:prism|scene)-\d{3}\.svg$/);
    const svg = fs.readFileSync('.' + wallpaper.url, 'utf8');
    assert.match(svg, /width="3840" height="2160"/);
    assert.doesNotMatch(svg, /<script|<image|https?:\/\/(?!www.w3.org)/);
    hashes.add(crypto.createHash('sha256').update(svg).digest('hex'));
  }
  assert.equal(hashes.size, 1000);
});
test('categories and pages are bounded; every asset is reachable', () => {
  const all = [];
  for (let i = 0; i < 50; i++) all.push(...wallpaperPage('all', i).items);
  assert.deepEqual(all, WALLPAPERS);
  assert.equal(wallpaperPage('all', -5).page, 0);
  assert.equal(wallpaperPage('all', 1000).page, 49);
  for (const category of WALLPAPER_CATEGORIES) {
    assert.equal(wallpaperPage(category).total, 50);
    assert.equal(wallpaperPage(category).pages, 3);
  }
  assert.equal(wallpaperById('https://untrusted.example/image.svg'), null);
});
test('six themes, twelve backgrounds and thirteen new accents have localized labels and CSS', () => {
  const css = fs.readFileSync('appearance.css', 'utf8');
  assert.equal(NEW_THEMES.length, 6);
  assert.equal(Object.keys(SCENES).length, 12);
  assert.equal(Object.keys(EXTRA_ACCENTS).length, 13);
  for (const theme of NEW_THEMES) {
    assert.ok(css.includes(`[data-theme="${theme}"]`));
    for (const language of ['en', 'bn']) assert.ok(APPEARANCE_STRINGS[language]['theme.' + theme]);
  }
  for (const scene of Object.keys(SCENES)) assert.ok(css.includes(`[data-bg="${scene}"]`));
});
test('wallpapers are not bulk-prefetched into offline cache', () => {
  const sw = fs.readFileSync('sw.js', 'utf8');
  assert.ok(sw.includes("url.pathname.startsWith('/static/wallpapers/')"));
  assert.ok(!sw.includes('prism-500.svg'));
});

test('existing selections stay stable and subject collections are additive', () => {
  assert.equal(wallpaperById('prism-500').category, 'Eclipse');
  assert.equal(wallpaperById('scene-001').category, 'Animals');
  assert.equal(wallpaperById('scene-500').category, 'Gardens');
  assert.equal(WALLPAPER_CATEGORIES.length, 20);
});
