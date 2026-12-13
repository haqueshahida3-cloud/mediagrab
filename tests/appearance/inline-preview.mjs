import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const code=readFileSync(new URL('../../inline-preview.js',import.meta.url),'utf8');
const dom=new JSDOM('<!doctype html><body><div id="thumb"></div></body>',{url:'https://app.test',runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window;let observe;
w.IntersectionObserver=class {constructor(fn){observe=fn;}observe(){}disconnect(){}};
let plays=0,pauses=0,block=false;
w.HTMLMediaElement.prototype.play=function(){plays++;return block?Promise.reject(new Error('blocked')):Promise.resolve();};
w.HTMLMediaElement.prototype.pause=function(){pauses++;};
w.HTMLMediaElement.prototype.load=function(){};
w.eval(code.replaceAll('export function','function')+'\nwindow.attachPhotoFullscreen=attachPhotoFullscreen;window.previewEmbed=previewEmbed;window.attachInlinePreview=attachInlinePreview;');
const media={platform:'youtube',id:'abcdefghijk',webpage_url:'https://www.youtube.com/watch?v=abcdefghijk',video:[{}],title:'Example'};
for(const [platform,id,url] of [['youtube','abcdefghijk','https://www.youtube.com/watch?v=abcdefghijk'],['tiktok','123','https://www.tiktok.com/@test/video/123'],['facebook','123','https://www.facebook.com/watch/?v=123'],['instagram','xyz','https://www.instagram.com/reel/xyz/'],['twitter','123','https://x.com/test/status/123']]) assert.ok(w.previewEmbed({...media,platform,id,webpage_url:url}));
assert.equal(w.previewEmbed({...media,webpage_url:'https://evil.test/status/123'}),'');
assert.equal(w.previewEmbed({...media,webpage_url:'javascript:alert(1)'}),'');
const thumb=w.document.getElementById('thumb');
w.attachInlinePreview(thumb,media);
assert.equal(thumb.querySelector('iframe'),null); // no player before viewport entry
observe([{isIntersecting:true,intersectionRatio:1}]);
assert.match(thumb.querySelector('iframe').src,/autoplay=1&mute=1/);
observe([{isIntersecting:false,intersectionRatio:0}]);assert.equal(thumb.querySelector('iframe'),null);
w.attachInlinePreview(thumb,{...media,preview_url:'https://video.test/clip.mp4'},{reduced:()=>true});
observe([{isIntersecting:true,intersectionRatio:1}]);assert.equal(thumb.querySelector('video'),null);
block=true;thumb.querySelector('button').click();await new Promise(r=>setTimeout(r,0));
assert.equal(thumb.querySelector('video').muted,true);
assert.match(thumb.querySelector('.ip-status').textContent,/Autoplay was blocked/);
assert.equal(thumb.querySelector('video').controls,true);
w.attachInlinePreview(null,{});assert.ok(pauses>0);assert.ok(plays>0);
// Fullscreen/PiP APIs are mocked: this checks controls, not browser permission support.
let fullscreenElement=null,pipElement=null;
Object.defineProperty(w.document,'fullscreenElement',{get:()=>fullscreenElement,configurable:true});
Object.defineProperty(w.document,'pictureInPictureElement',{get:()=>pipElement,configurable:true});
Object.defineProperty(w.document,'pictureInPictureEnabled',{value:true,configurable:true});
thumb.requestFullscreen=async()=>{fullscreenElement=thumb;w.document.dispatchEvent(new w.Event('fullscreenchange'));};
w.document.exitFullscreen=async()=>{fullscreenElement=null;w.document.dispatchEvent(new w.Event('fullscreenchange'));};
w.HTMLMediaElement.prototype.requestPictureInPicture=async function(){pipElement=this;this.dispatchEvent(new w.Event('enterpictureinpicture'));};
w.document.exitPictureInPicture=async()=>{const old=pipElement;pipElement=null;old.dispatchEvent(new w.Event('leavepictureinpicture'));};
block=false;
w.attachInlinePreview(thumb,{...media,preview_url:'https://video.test/clip.mp4'});
const action=name=>thumb.querySelector(`[data-action="${name}"]`);
assert.equal(action('pip').disabled,true);
observe([{isIntersecting:true,intersectionRatio:1}]);await new Promise(r=>setTimeout(r,0));
const player=thumb.querySelector('video');
assert.equal(action('pip').disabled,false);
for(let i=0;i<20;i++)action('zoom-in').click();
assert.equal(player.style.transform,'scale(3)');assert.equal(action('zoom-in').disabled,true);
action('zoom-out').click();assert.equal(player.style.transform,'scale(2.75)');
action('zoom-reset').click();assert.equal(player.style.transform,'scale(1)');assert.equal(action('zoom-out').disabled,true);
action('fullscreen').click();await new Promise(r=>setTimeout(r,0));assert.equal(fullscreenElement,thumb);
action('fullscreen').click();await new Promise(r=>setTimeout(r,0));assert.equal(fullscreenElement,null);
action('pip').click();await new Promise(r=>setTimeout(r,0));assert.equal(pipElement,player);
const before=pauses;observe([{isIntersecting:false,intersectionRatio:0}]);assert.equal(pauses,before);
assert.equal(action('zoom-in').disabled,true);
w.attachInlinePreview(null,{});await new Promise(r=>setTimeout(r,0));assert.equal(pipElement,null);
w.attachInlinePreview(thumb,media);observe([{isIntersecting:true,intersectionRatio:1}]);
assert.equal(action('pip').disabled,true);assert.equal(action('zoom-in').disabled,true);
thumb.requestFullscreen=async()=>{throw new Error('denied');};
action('fullscreen').click();await new Promise(r=>setTimeout(r,0));assert.match(thumb.querySelector('.ip-status').textContent,/Fullscreen is unavailable/);
w.attachInlinePreview(null,{});
console.log('Fullscreen, bounded zoom, native-only PiP, PiP viewport lifecycle, cleanup and rejection tests passed');

let panValue=0, closed=0;
w.AudioContext=class {
  destination={};
  createStereoPanner(){return {pan:{set value(v){panValue=v;}},connect(){},disconnect(){}};}
  createMediaElementSource(){return {connect(){},disconnect(){}};}
  resume(){return Promise.resolve();}close(){closed++;return Promise.resolve();}
};
w.attachInlinePreview(thumb,{...media,preview_url:'https://app.test/clip.mp4'});
observe([{isIntersecting:true,intersectionRatio:1}]);await new Promise(r=>setTimeout(r,0));
const nativeVideo=thumb.querySelector('video');
assert.equal(action('speed').options.length,12);
for(const rate of ['0.25','1','3']) {action('speed').value=rate;action('speed').dispatchEvent(new w.Event('change'));assert.equal(nativeVideo.playbackRate,Number(rate));}
for(const mode of ['contain','cover','none']) {action('fit').value=mode;action('fit').dispatchEvent(new w.Event('change'));assert.equal(nativeVideo.style.objectFit,mode);}
assert.equal(action('balance').disabled,false);
action('balance').value='-1';action('balance').dispatchEvent(new w.Event('input'));await new Promise(r=>setTimeout(r,0));assert.equal(panValue,-1);
action('balance-reset').click();await new Promise(r=>setTimeout(r,0));assert.equal(panValue,0);
w.attachInlinePreview(null,{});assert.ok(closed>0);
w.attachInlinePreview(thumb,{...media,preview_url:'https://video.test/clip.mp4'});observe([{isIntersecting:true,intersectionRatio:1}]);
assert.equal(action('balance').disabled,true); // Don't route non-CORS CDN audio to Web Audio and silence it.
w.attachInlinePreview(null,{});
const modal=w.document.createElement('div');modal.innerHTML='<button></button><p></p>';w.document.body.append(modal);
const photoButton=modal.querySelector('button');
modal.requestFullscreen=async()=>{fullscreenElement=modal;w.document.dispatchEvent(new w.Event('fullscreenchange'));};
w.attachPhotoFullscreen(modal,photoButton,modal.querySelector('p'));
photoButton.click();await new Promise(r=>setTimeout(r,0));assert.equal(fullscreenElement,modal);assert.match(photoButton.textContent,/Exit/);
await w.document.exitFullscreen();assert.match(photoButton.textContent,/Fullscreen viewer/);
modal.requestFullscreen=async()=>{throw new Error('denied');};photoButton.click();await new Promise(r=>setTimeout(r,0));assert.match(modal.querySelector('p').textContent,/unavailable/);
modal.remove();
console.log('Playback speed, fit/fill/original, audio balance/reset/cleanup/CORS guard and photo fullscreen tests passed');
dom.window.close();
console.log('Inline preview tests: five-platform URLs, host validation, viewport loading/unloading, reduced-motion, muted controls and autoplay rejection passed');
