import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const lib=await import('data:text/javascript;base64,'+Buffer.from(readFileSync(new URL('../../collection-controls.js',import.meta.url),'utf8')).toString('base64'));
const {parseRange,movePending,installPresetControls,safeDiagnostics}=lib;
const ws=await import('data:text/javascript;base64,'+Buffer.from(readFileSync(new URL('../../advanced-workspace.js',import.meta.url),'utf8')).toString('base64'));
const {installPlaylistControls,installGalleryFilter}=ws;
assert.deepEqual([...parseRange('1–3, 5',[1,2,3,4,5])],[1,2,3,5]);
assert.deepEqual([...parseRange('1-999999999',[1,3,5])],[1,3,5]);
for(const bad of ['','3-1','0','1,x','1,,2','<script>'])assert.throws(()=>parseRange(bad,[1,2]));
const items=[{cid:'a'},{cid:'b'},{cid:'c'}];assert.ok(movePending(items,'b',-1));assert.deepEqual(items.map(i=>i.cid),['b','a','c']);assert.ok(!movePending(items,'b',-1));assert.ok(!movePending(items,'missing',1));
const report=safeDiagnostics({version:'11.0.0',online:true,connection:'4g',worker:'waiting',controlled:true,url:'secret',token:'secret'});assert.ok(!JSON.stringify(report).includes('secret'));assert.equal(report.version,'11.0.0');assert.equal(safeDiagnostics({version:'secret',worker:'secret',connection:'secret'}).version,'unknown');
for(const bn of [false,true]){
 const dom=new JSDOM('<div class="pl-list">'+[1,2,3].map(i=>`<div class="pl-item">Item ${i}<input class="pl-check" type="checkbox" data-idx="${i}" ${i===2?'disabled':''}></div>`).join('')+'</div><div id="gGrid"><div class="g-item" data-gi="1"></div><div class="g-item" data-gi="2"></div><div class="g-audio"></div></div><select id="preset"><option value="video:720">720p</option><option value="video:best">Best</option><option value="video:360">360p</option><option value="audio:mp3-128">MP3 128</option></select>');
 const doc=dom.window.document;let refreshes=0,saved='audio:mp3-128';
 installPlaylistControls({entries:[{index:1},{index:2,unavailable:true},{index:3}]},()=>refreshes++,bn,doc);
 doc.querySelector('[data-pl-range]').value='1-3';doc.querySelector('[data-pl-apply]').click();assert.equal(doc.querySelectorAll('.pl-check:checked').length,2);assert.equal(refreshes,1);
 doc.querySelector('[data-pl-search]').value='Item 1';doc.querySelector('[data-pl-search]').dispatchEvent(new dom.window.Event('input'));assert.equal(doc.querySelectorAll('.pl-item:not([hidden])').length,1);assert.equal(doc.querySelectorAll('.pl-check:checked').length,2);
 doc.querySelector('[data-pl-range]').value='bad';doc.querySelector('[data-pl-apply]').click();assert.equal(doc.querySelector('[data-pl-range]').getAttribute('aria-invalid'),'true');assert.equal(doc.querySelectorAll('.pl-check:checked').length,2);
 installGalleryFilter({items:[{index:1,type:'image'},{index:2,type:'video'}]},bn,doc);const filter=doc.querySelector('[data-gallery-filter]');filter.value='video';filter.dispatchEvent(new dom.window.Event('change'));assert.ok(doc.querySelector('[data-gi="1"]').hidden);assert.ok(!doc.querySelector('[data-gi="2"]').hidden);assert.ok(doc.querySelector('.g-audio').hidden);
 installPresetControls(doc.querySelector('#preset'),{get:()=>saved,set:(k,v)=>saved=v},bn,doc);assert.equal(doc.querySelector('#preset').value,'audio:mp3-128');doc.querySelector('[data-collection-preset="video:360"]').click();assert.equal(saved,'video:360');assert.ok(doc.querySelector('[data-preset-status]').textContent.includes('360'));
 dom.window.close();
}
console.log('Collection range, unavailable exclusion, search/selection, filter, presets, reorder and diagnostic allowlist passed');
