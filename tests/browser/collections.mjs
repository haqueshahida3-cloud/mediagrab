import {prepareChromiumLibraries} from './prepare-chromium.mjs';
// Requires isolated app and prepared Chromium libraries. Provider APIs are mocked.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(new URL('../../.dev/browser/package.json',import.meta.url));
const {chromium}=require('playwright'),binary=require('@sparticuz/chromium').default;
prepareChromiumLibraries();
const browser=await chromium.launch({args:binary.args,executablePath:await binary.executablePath(),headless:true});
const base=process.env.TEST_BASE_URL||'http://128.0.0.1:8094';
try {
 for(const lang of ['en','bn'])for(const width of [320,820,1280]){
  const context=await browser.newContext({viewport:{width,height:800},reducedMotion:'reduce'});
  await context.addCookies([{name:'mg_lang',value:lang,url:base}]);
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));let posts=[];
  let fixture={type:'playlist',platform:'youtube',title:'Collection QA',url:'https://youtube.com/playlist?list=qa',count:4,shown:4,entries:[1,2,3,4].map(i=>({index:i,title:'Item '+i,url:'https://youtube.com/watch?v=qa'+i,unavailable:i===2,nested:false}))};
  await page.route('**/api/info',r=>r.fulfill({json:fixture}));
  await page.route('**/api/download',r=>{posts.push(r.request().postDataJSON());return r.fulfill({status:400,json:{message:'Mock only: no real job created',code:'failed'}});});
  await page.goto(base+'/app');await page.locator('#urlInput').fill(fixture.url);await page.locator('#urlInput').press('Enter');await page.waitForSelector('[data-pl-range]');
  await page.locator('[data-pl-range]').fill('1-4');await page.locator('[data-pl-apply]').click();assert.equal(await page.locator('.pl-check:checked').count(),3);assert.ok(await page.locator('.pl-check[data-idx="2"]').isDisabled());
  await page.locator('[data-pl-search]').fill('Item 3');assert.equal(await page.locator('.pl-item:visible').count(),1);assert.equal(await page.locator('.pl-check:checked').count(),3);
  await page.evaluate(()=>{window.__mgState.queuePaused=true;});
  await page.locator('#plPreset').selectOption('audio:mp3-128');await page.locator('#plGo').click();
  await page.evaluate(()=>window.__mgRenderQueue());assert.equal(await page.evaluate(()=>window.__mgState.pending.length),3);assert.equal(posts.length,0);
  const before=await page.evaluate(()=>window.__mgState.pending.map(p=>p.cid));
  await page.locator('#queueBtn').click();
  await page.locator('[data-pmove][data-direction="1"]').first().click();
  const after=await page.evaluate(()=>window.__mgState.pending.map(p=>p.cid));assert.equal(after[0],before[1]);assert.equal(after[1],before[0]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,`playlist overflow ${lang}/${width}`);
  fixture={type:'gallery',media_type:'mixed',platform:'instagram',title:'Gallery QA',counts:{image:1,video:1,audio:1},items:[{index:1,type:'image',ext:'jpg'},{index:2,type:'video',ext:'mp4'},{index:3,type:'audio',ext:'m4a'}]};
  // Close drawer through Escape, then resolve new media.
  await page.keyboard.press('Escape');await page.locator('#urlInput').fill('https://instagram.com/p/qa/');await page.locator('#urlInput').press('Enter');await page.waitForSelector('[data-gallery-filter]');
  await page.locator('[data-gallery-filter]').selectOption('image');assert.equal(await page.locator('.g-item:visible').count(),1);assert.equal(await page.locator('[data-gsel]:checked').count(),2);
  await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/download')),page.locator('#gSel').click()]);
  assert.deepEqual(posts.at(-1).items,[1,2]);assert.equal(posts.at(-1).kind,'gallery');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,`gallery overflow ${lang}/${width}`);
  // Diagnostics copy is deliberately user initiated; inspect only allowlisted report.
  await page.goto(base+'/app?open=settings');await page.locator('#openDiagnostics').click();await page.waitForSelector('#diagnosticsReport');
  const report=JSON.parse(await page.locator('#diagnosticsReport').textContent());assert.equal(report.version,'10.0.0');assert.deepEqual(Object.keys(report).sort(),['app','version','online','connection','serviceWorker','controlled'].sort());
  assert.deepEqual(errors,[],`JS errors ${lang}/${width}`);await context.close();
 }
 console.log('EN/BN mobile/tablet/desktop collection selection, paused queue reorder, explicit gallery payload and safe diagnostics passed');
} finally {await browser.close();}
