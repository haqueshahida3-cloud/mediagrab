// Theme engine tests (Node, no deps): run with `node test_theme.mjs`.
// Verifies the shared appearance system used by the nav menu + settings drawer:
// every theme / accent / background option exists, persists, restores and previews live.
import assert from 'node:assert/strict';

/* ---------------- minimal DOM stubs (enough for core.js at import + theme calls) ---------------- */
const storeMap = new Map();
globalThis.localStorage = {
  getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
  setItem: (k, v) => storeMap.set(k, String(v)),
  removeItem: (k) => storeMap.delete(k),
};
const styleProps = new Map();
const docEl = {
  lang: 'en',
  dataset: {},
  style: { setProperty: (k, v) => styleProps.set(k, v) },
  setAttribute() {},
};
const metaEl = { setAttribute(k, v) { this[k] = v; } };
const menuEl = {
  innerHTML: '',
  classList: { add() {}, remove() {}, contains: () => true },
  querySelector: () => null,
};
globalThis.document = {
  documentElement: docEl,
  querySelector: (s) => (s === '#themeMenu' ? menuEl : s.includes('theme-color') ? metaEl : null),
  querySelectorAll: () => [],
  createElement: (tag) =>
    tag === 'template'
      ? { innerHTML: '', content: { firstElementChild: { id: '', replaceWith() {} } } }
      : { style: {}, classList: { add() {}, remove() {}, contains: () => false }, setAttribute() {}, addEventListener() {} },
  addEventListener() {},
  activeElement: null,
};
globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.location = { href: 'http://localhost/', pathname: '/' };
globalThis.history = { replaceState() {} };
globalThis.indexedDB = { open() { throw new Error('no IndexedDB in test'); } };

const core = await import('./core.js');
const {
  THEMES, ACCENTS, BACKGROUNDS, themePref, effectiveTheme, setTheme, cycleTheme,
  accentKey, setAccent, bgPref, setBg, setMotion, motionReduced,
  themeCardsHTML, accentPickerHTML, bgCardsHTML, liveStripHTML,
  previewTheme, endThemePreview, renderThemeMenu, store,
} = core;

let n = 0;
const ok = (cond, msg) => { n++; assert.ok(cond, msg); console.log(`  ok ${n} - ${msg}`); };

console.log('theme engine: option lists preserved');
ok(JSON.stringify(THEMES) === JSON.stringify(['system', 'light', 'dark', 'amoled', 'gray']), '5 themes: system/light/dark/amoled/gray');
ok(Object.keys(ACCENTS).length === 7, '7 accent presets');
ok(JSON.stringify(BACKGROUNDS) === JSON.stringify(['aurora', 'mesh', 'grid', 'solid', 'image']), '5 backgrounds incl. image');

console.log('theme engine: setTheme persists + applies live');
for (const th of THEMES) {
  setTheme(th);
  ok(themePref() === th, `themePref() === ${th}`);
  ok(store.raw('theme') === th, `localStorage mg.theme === ${th}`);
  ok(docEl.dataset.theme === effectiveTheme(th), `data-theme applied for ${th}`);
  ok(docEl.dataset.themePref === th, `data-theme-pref applied for ${th}`);
}
setTheme('bogus');
ok(themePref() === 'system', 'invalid theme falls back to system');

console.log('theme engine: hover preview does not persist');
setTheme('dark');
previewTheme('light');
ok(docEl.dataset.theme === 'light', 'preview applies light to the page');
ok(themePref() === 'dark', 'preview does not overwrite saved theme');
ok(docEl.dataset.themePref === 'dark', 'preview leaves data-theme-pref untouched');
endThemePreview();
ok(docEl.dataset.theme === 'dark', 'endThemePreview reverts to saved theme');
previewTheme('dark');
ok(docEl.dataset.theme === 'dark', 'previewing the saved theme is a no-op');
setTheme('light');
ok(themePref() === 'light', 'click (persist) saves the previewed theme');

console.log('theme engine: accents (presets + custom hex)');
for (const [k, colors] of Object.entries(ACCENTS)) {
  setAccent(k);
  ok(accentKey() === k, `accentKey() === ${k}`);
  ok(styleProps.get('--a1') === colors[0] && styleProps.get('--a2') === colors[1] && styleProps.get('--a3') === colors[2], `CSS vars set for ${k}`);
  ok(JSON.parse(store.raw('accent')).length === 3, `accent persisted for ${k}`);
}
setAccent('#123abc');
ok(accentKey() === 'custom', 'custom hex sets accentKey=custom');
ok(store.raw('accentCustom') === '#123abc', 'custom hex persisted');
ok(styleProps.get('--a1') === '#123abc', 'custom hex applied live');
setAccent('not-a-color');
ok(accentKey() === 'custom', 'invalid accent ignored (state unchanged)');

console.log('theme engine: backgrounds + motion');
for (const b of BACKGROUNDS) {
  await setBg(b);
  ok(bgPref() === b, `bgPref() === ${b}`);
  ok(docEl.dataset.bg === b, `data-bg applied for ${b}`);
}
await setBg('bogus');
ok(bgPref() === 'aurora', 'invalid bg falls back to aurora');
setMotion(true);
ok(motionReduced() === true && store.raw('motion') === 'reduce', 'reduce motion persists');
setMotion(false);
ok(motionReduced() === false && store.raw('motion') === 'full', 'full motion persists');

console.log('theme engine: shared panel markup (nav menu + settings drawer)');
setTheme('dark'); setAccent('ocean'); await setBg('mesh');
const tc = themeCardsHTML();
for (const th of THEMES) ok(tc.includes(`data-theme-set="${th}"`), `theme card for ${th}`);
ok(tc.includes('tp-thumb-dark') && tc.includes('tp-check'), 'theme cards have previews + check indicators');
ok((tc.match(/class="tp-card on"/g) || []).length === 1, 'exactly one theme card selected');
const ap = accentPickerHTML();
for (const k of Object.keys(ACCENTS)) ok(ap.includes(`data-accent="${k}"`), `swatch for ${k}`);
ok(ap.includes('data-accent-custom') && ap.includes('data-accent-hex'), 'custom colour input + HEX field present');
ok(ap.includes('tp-custom-dot') && ap.includes('tp-custom-hint'), 'custom picker UI present');
const bc = bgCardsHTML();
for (const b of BACKGROUNDS) ok(bc.includes(`data-bg-set="${b}"`), `bg card for ${b}`);
ok(bc.includes('tp-bg-aurora') && bc.includes('tp-bg-mesh') && bc.includes('tp-bg-grid'), 'aurora/mesh/grid previews present');
ok(bc.includes('data-bg-preview="image"'), 'image bg preview present');
const live = liveStripHTML();
ok(live.includes('tp-live') && live.includes('Dark') && live.includes('Ocean') && live.includes('Mesh'), 'live strip shows current combo');
const tcSt = themeCardsHTML('data-st-theme');
ok(tcSt.includes('data-st-theme="dark"'), 'settings variant uses data-st-theme');
renderThemeMenu();
ok(menuEl.innerHTML.includes('tp-head') && menuEl.innerHTML.includes('tp-live'), 'nav menu renders glass panel');
ok(menuEl.innerHTML.includes('id="bgFile"'), 'nav menu keeps image upload input');
ok(menuEl.innerHTML.includes('data-theme-set') && menuEl.innerHTML.includes('data-accent') && menuEl.innerHTML.includes('data-bg-set'), 'nav menu keeps all data hooks');
cycleTheme();
ok(THEMES.includes(themePref()), 'cycleTheme still works');

console.log(`\nAll ${n} theme engine checks passed.`);
