// Local browser regression. npm install --prefix .dev/browser playwright @sparticuz/chromium
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(new URL('../../.dev/browser/package.json',import.meta.url));
const {chromium}=require('playwright');const binary=require('@sparticuz/chromium').default;
const browser=await chromium.launch({args:binary.args,executablePath:await binary.executablePath(),headless:true});
const base=process.env.TEST_BASE_URL||'http://128.0.0.1:8093';
let checks=0;
for(const width of [320,360,390,430,740]){
 const context=await browser.newContext({viewport:{width,height:width===740?360:800},isMobile:true});
 await context.addCookies([{name:'mg_lang',value:'bn',url:base}]);
 const page=await context.newPage();
 await page.goto(base+'/app');await page.waitForSelector('#urlInput');
 await page.evaluate(()=>document.fonts.ready);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`page overflow at ${width}`);
 await page.locator('#urlInput').focus();await page.keyboard.type('https://example.com/video');
 // A shorter visual viewport approximates keyboard space; not a real OS keyboard.
 await page.setViewportSize({width,height:width===740?360:480});
 assert.ok(await page.locator('#fetchBtn').isVisible());
 await page.evaluate(async()=>{const core=await import('/static/js/core.js');core.openWallpaperPicker();});
 await page.locator('#wallpaperSearch').fill('Animals 01');await page.locator('#wallpaperSearch').press('Tab');
 await page.waitForFunction(()=>document.querySelectorAll('[data-wallpaper-id]').length===1);
 await page.locator('[data-wallpaper-id]').click();
 await page.waitForFunction(()=>document.querySelector('#wallpaperStatus').textContent.includes('Animals'));
 await page.locator('#wallpaperFavourite').click();
 await page.locator('#wallpaperView').selectOption('favourites');
 assert.equal(await page.locator('[data-wallpaper-id]').count(),1);
 await page.locator('#wallpaperView').selectOption('recent');
 assert.equal(await page.locator('[data-wallpaper-id]').count(),1);
 await page.locator('#wallpaperDone').click();
 await page.reload();
 assert.ok(await page.evaluate(()=>localStorage.getItem('mg.wallpaperRecent').includes('scene-001')));
 await page.evaluate(()=>{document.documentElement.dataset.prismQuality='low';});
 assert.equal(await page.locator('.hero-dock').evaluate(el=>getComputedStyle(el).backdropFilter),'none');
 checks++;await context.close();
}
await browser.close();console.log(`${checks} Chromium viewport scenarios passed: overflow, short viewport, wallpaper search/favourite/recent persistence, low-cost fallback.`);
