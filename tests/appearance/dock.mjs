import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
for(const lang of ['en','bn']){
 const paths=['/app','/app#dashboard','/tools?tool=image','/tools?tool=frame','/tools?tool=audio'];
 const dom=new JSDOM(`<!doctype html><html lang="${lang}"><body><aside id="sideNav"><nav class="side-links">${paths.map((p,i)=>`<a href="${p}"><svg></svg><span data-i18n="label${i}">Long translated source ${i}</span><small>Hint should not appear</small></a>`).join('')}</nav></aside></body></html>`,{url:'https://app.test/app',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window;w.matchMedia=()=>({matches:false,addEventListener(){}});w.IntersectionObserver=class{observe(){}};
 w.localStorage.setItem('mg.prism.nav',JSON.stringify({dock:'island'}));
 w.eval(readFileSync(new URL('../../transitions.js',import.meta.url),'utf8'));
 const dock=w.document.querySelector('.prism-dock');assert.ok(!dock.hidden);
 assert.equal(dock.children.length,6);assert.equal(dock.querySelectorAll('a').length,5);
 assert.equal(dock.querySelectorAll('.prism-dock-caption').length,6);
 assert.ok(!dock.textContent.includes('Hint'));assert.ok(!dock.querySelector('[data-i18n]'));
 assert.equal(dock.querySelector('a').getAttribute('aria-current'),'page');
 w.history.replaceState({},'','/app#dashboard');w.dispatchEvent(new w.HashChangeEvent('hashchange'));
 assert.equal(dock.querySelector('[aria-current]').getAttribute('href'),'/app#dashboard');
 w.history.replaceState({},'','/tools?tool=audio');w.dispatchEvent(new w.PopStateEvent('popstate'));
 assert.equal(dock.querySelector('[aria-current]').getAttribute('href'),'/tools?tool=audio');
 assert.equal(dock.querySelector('span.prism-dock-caption').textContent,lang==='bn'?'ডাউনলোড':'Download');
 let clicked=false;w.document.querySelector('.prism-launch').onclick=()=>{clicked=true;};dock.querySelector('button').click();assert.ok(clicked);
 await new Promise(r=>setTimeout(r,0));dom.window.close();
}
console.log('Dock targets, compact EN/BN captions, route states and More action passed');
