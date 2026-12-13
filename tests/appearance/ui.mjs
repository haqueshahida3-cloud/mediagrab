// DOM interaction tests, not a browser rendering/visual test.
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
const dom = new JSDOM(`<!doctype html><html lang="en"><head><meta name="theme-color"></head><body>
<button id="themeBtn"></button><i id="themeIcon"></i><div id="themeMenu" class="hidden"></div>
<div id="bgImage"></div><div id="modal" class="modal hidden"></div><div id="toasts"></div></body></html>`, { url: 'https://example.test/app' });
for (const key of ['window', 'document', 'localStorage', 'location', 'history', 'CustomEvent', 'Event', 'Element']) globalThis[key] = dom.window[key];
window.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.indexedDB = { open() { throw new Error('unavailable'); } };
globalThis.Image = class { async decode() {} };
const core = await import('../../core.js');
const click = (selector) => { const node = document.querySelector(selector); assert.ok(node, selector); node.click(); };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
core.bindThemeMenu();
click('#themeBtn');
assert.equal(document.querySelectorAll('[data-theme-set]').length, 11);
assert.equal(document.querySelectorAll('[data-accent]').length, 20);
assert.equal(document.querySelectorAll('[data-bg-set]').length, 18);
click('[data-theme-set="forest"]');
assert.equal(document.documentElement.dataset.theme, 'forest');
// Specifically verify menu stopPropagation does not swallow the browse button.
click('[data-wallpaper-open]');
assert.equal(document.querySelectorAll('[data-wallpaper-id]').length, 20);
assert.equal(document.querySelector('#modal').classList.contains('hidden'), false);
click('[data-wallpaper-id="prism-001"]');
await settle();
assert.equal(localStorage.getItem('mg.wallpaper'), 'prism-001');
assert.equal(document.documentElement.dataset.bg, 'wallpaper');
assert.ok(document.querySelector('#bgImage').style.backgroundImage.includes('/static/wallpapers/prism-001.svg'));
assert.equal(document.querySelector('[data-wallpaper-id="prism-001"]').getAttribute('aria-pressed'), 'true');
// Reload-equivalent restoration from the saved ID uses only the safe bundled URL.
document.querySelector('#bgImage').style.backgroundImage = '';
await core.loadBgImage();
assert.ok(document.querySelector('#bgImage').style.backgroundImage.includes('prism-001.svg'));
click('#wallpaperNext');
assert.ok(document.querySelector('[data-wallpaper-id="prism-021"]'));
const category = document.querySelector('#wallpaperCategory');
category.value = 'Eclipse'; category.dispatchEvent(new Event('change', { bubbles: true }));
assert.ok(document.querySelector('[data-wallpaper-id="prism-451"]'));
click('#wallpaperNext'); click('#wallpaperNext');
assert.equal(document.querySelectorAll('[data-wallpaper-id]').length, 10);
assert.equal(document.querySelector('#wallpaperNext').disabled, true);
// New subject categories remain paged and apply/persist like the original library.
category.value = 'Animals'; category.dispatchEvent(new Event('change', { bubbles: true }));
click('[data-wallpaper-id="scene-001"]'); await settle();
assert.equal(localStorage.getItem('mg.wallpaper'), 'scene-001');
assert.equal(document.querySelectorAll('[data-wallpaper-id]').length, 20);
await core.loadBgImage();
assert.ok(document.querySelector('#bgImage').style.backgroundImage.includes('scene-001.svg'));
category.value = 'Eclipse'; category.dispatchEvent(new Event('change', { bubbles: true }));
click('#wallpaperNext'); click('#wallpaperNext');
// A failed download/decode cannot overwrite the current wallpaper.
globalThis.Image = class { async decode() { throw new Error('network'); } };
click('[data-wallpaper-id="prism-500"]');
await settle();
assert.equal(localStorage.getItem('mg.wallpaper'), 'scene-001');
assert.equal(document.querySelector('[data-wallpaper-id="prism-500"]').disabled, false);
// Escape closes the library even on the lightweight landing (without initChrome).
document.querySelector('#modal').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
assert.equal(document.querySelector('#modal').classList.contains('hidden'), true);
// Oversize custom uploads fail without invoking the decoder or replacing state.
let decoded = false;
globalThis.createImageBitmap = async () => { decoded = true; return { width: 3840, height: 2160 }; };
await core.setBgImage({ type: 'image/jpeg', size: 33 * 1024 * 1024 });
assert.equal(decoded, false);
assert.equal(localStorage.getItem('mg.wallpaper'), 'scene-001');
// Inline footer Privacy controls must not inject a clipped floating duplicate.
const privacyButton = document.createElement('button');
privacyButton.type = 'button'; privacyButton.setAttribute('data-privacy-open', '');
document.body.append(privacyButton);
await import('../../privacy.js');
assert.equal(document.querySelectorAll('.privacy-launch').length, 0);
assert.equal(privacyButton.textContent, 'Privacy controls');
privacyButton.click();
assert.ok(document.querySelector('#privacyExport'));
assert.ok(document.querySelector('#privacyDelete'));
click('#privacySave');
assert.equal(document.querySelector('#modal').classList.contains('hidden'), true);
console.log('Appearance DOM interactions passed (menu, filters, pagination, selection, restore, failure, Escape, upload guard)');
dom.window.close();
// Toast timers are deliberate UI effects, not pending test work.
process.exit(0);
