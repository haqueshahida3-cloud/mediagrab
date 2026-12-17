import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
for(const preview of [false,true]){
 const dom=new JSDOM('<html lang="en"><body><details class="prism-studio"></details><details class="prism-studio"></details></body></html>',{url:'https://app.test/app'+(preview?'?layoutPreview=1':''),runScripts:'outside-only'});
 const w=dom.window;w.matchMedia=()=>({matches:true});w.localStorage.setItem('mg.prism.nav','{"dock":"off"}');
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
 w.eval(readFileSync(new URL('../../adaptive-layout.js',import.meta.url),'utf8'));
 assert.equal(w.document.documentElement.dataset.adaptive,'true');
 const select=w.document.querySelector('[data-density-select]');select.value='compact';select.dispatchEvent(new w.Event('change'));
 assert.equal(w.localStorage.getItem('mg.density'),'compact');
 assert.ok([...w.document.querySelectorAll('[data-density-select]')].every(el=>el.value==='compact'));
 assert.equal(w.localStorage.getItem('mg.prism.nav'),'{"dock":"off"}');
 const button=w.document.querySelector('.layout-preview-launch');
 if(preview)assert.equal(button,null);else{button.click();assert.equal(w.document.querySelector('iframe').style.width,'390px');w.document.querySelector('.layout-preview select').value='1280';w.document.querySelector('.layout-preview select').dispatchEvent(new w.Event('change'));assert.equal(w.document.querySelector('iframe').style.width,'1280px');w.document.querySelector('.layout-preview button').click();assert.equal(w.document.querySelector('dialog'),null);}
 await new Promise(r=>setTimeout(r,0));w.dispatchEvent(new w.Event('pagehide'));dom.window.close();
}
console.log('Adaptive density sync/storage, dock preservation, device preview and recursion guard passed');
