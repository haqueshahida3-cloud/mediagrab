import {prepareChromiumLibraries} from './prepare-chromium.mjs';
// Optional real-browser regression against an isolated local app. Requires .dev/browser deps.
// This is viewport simulation, not a physical keyboard/touch test. No provider downloads.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(new URL('../../.dev/browser/package.json',import.meta.url));
const {chromium}=require('playwright');const binary=require('@sparticuz/chromium').default;
prepareChromiumLibraries();
const browser=await chromium.launch({args:binary.args,executablePath:await binary.executablePath(),headless:true});
const base=process.env.TEST_BASE_URL||'http://127.0.0.1:8093';
try {
 for(const lang of ['en','bn']) for(const width of [320,390,740]) {
  const context=await browser.newContext({viewport:{width,height:width===740?360:800},reducedMotion:'reduce'});
  await context.addCookies([{name:'mg_lang',value:lang,url:base}]);
  await context.addInitScript(()=>{
   localStorage.setItem('mg.privacy',JSON.stringify({history:true,recovery:true}));
   localStorage.setItem('mg.history',JSON.stringify(Array.from({length:40},(_,i)=>({url:'https://youtube.com/watch?v=test'+i,title:'Example '+i,platform:i%2?'youtube':'instagram',type:'video',mt:'video',ts:Date.now()}))));
  });
  const page=await context.newPage();let lookups=0;
  await page.route('**/api/info',route=>{lookups++;return route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({message:'Private source requires permission',code:'private'})});});
  await page.goto(base+'/app?open=history');await page.waitForSelector('#historySearch');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`overflow ${lang} ${width}`);
  await page.locator('#historySearch').fill('does-not-exist');
  assert.equal(await page.locator('#historyPanel [data-hi]:visible').count(),0);
  await page.locator('#historySearch').fill('Example');await page.locator('#historyPlatform').selectOption('youtube');
  assert.equal(await page.locator('#historyPanel [data-hi]:visible').count(),20);
  // Reduced height approximates space remaining with an OS keyboard, not actual keyboard behavior.
  await page.setViewportSize({width,height:360});
  assert.ok(await page.locator('#historySearch').isVisible());
  await page.goto(base+'/app');await page.locator('#urlInput').fill('https://youtube.com/watch?v=abcdefghijk');
  await page.locator('#urlInput').press('Enter');await page.waitForSelector('#retryInfo');
  assert.equal(lookups,1);await page.locator('#retryInfo').click();await page.waitForSelector('#retryInfo');
  assert.equal(lookups,2);await page.locator('#clearInfo').click();assert.equal(await page.locator('#urlInput').inputValue(),'');
  await context.close();
 }
 console.log('EN/BN viewport overflow/history filters and private-source retry/clear browser checks passed');
} finally { await browser.close(); }
