// Screen-based presentation only: never changes stored Motion Studio dock choices.
const root=document.documentElement;
let density='comfortable';try{density=localStorage.getItem('mg.density')==='compact'?'compact':'comfortable';}catch{}
const previewFrame=new URLSearchParams(location.search).has('layoutPreview');
function apply(){root.dataset.density=density;root.dataset.adaptive='true';}
apply();
function openPreview(){
  const dialog=document.createElement('dialog');dialog.className='layout-preview';
  const head=document.createElement('div');head.className='layout-preview-head';
  const label=document.createElement('label');label.textContent='Viewport / স্ক্রিন ';
  const select=document.createElement('select');select.setAttribute('aria-label','Preview viewport');
  for(const [name,width] of [['Mobile · 390px','390'],['Tablet · 820px','820'],['Desktop · 1280px','1280']]){const option=document.createElement('option');option.textContent=name;option.value=width;select.append(option);}
  label.append(select);
  const close=document.createElement('button');close.type='button';close.textContent='Close / বন্ধ';
  const note=document.createElement('p');note.textContent='Layout simulation only — not a real phone, keyboard or device-performance test.';
  const scroll=document.createElement('div');scroll.className='layout-preview-scroll';
  const frame=document.createElement('iframe');frame.title='MediaGrab responsive layout preview';frame.src='/app?layoutPreview=1';
  const resize=()=>{frame.style.width=select.value+'px';};resize();select.onchange=resize;
  scroll.append(frame);head.append(label,close);dialog.append(head,note,scroll);document.body.append(dialog);
  const previous=document.activeElement;close.onclick=()=>dialog.close();dialog.addEventListener('close',()=>{frame.src='about:blank';dialog.remove();previous?.focus();},{once:true});
  dialog.showModal();close.focus();
}
function syncDock(){
  const dock=document.querySelector('.prism-dock');if(!dock)return;
  dock.hidden=window.matchMedia('(max-width:760px)').matches?false:(!root.dataset.prismDock||root.dataset.prismDock==='off');
}
window.addEventListener('resize',syncDock);
function install(){
  syncDock();
  for(const panel of document.querySelectorAll('.prism-studio:not([data-adaptive-controls])')){
    panel.dataset.adaptiveControls='true';
    const row=document.createElement('label');row.textContent=root.lang==='bn'?'লেআউট ঘনত্ব':'Layout density';
    const select=document.createElement('select');select.setAttribute('aria-label','Layout density');
    for(const value of ['comfortable','compact']){const option=document.createElement('option');option.value=value;option.textContent=value;select.append(option);}
    select.value=density;select.onchange=()=>{density=select.value;try{localStorage.setItem('mg.density',density);}catch{}apply();document.querySelectorAll('[data-density-select]').forEach(el=>el.value=density);};select.dataset.densitySelect='';row.append(select);panel.append(row);
    if(!previewFrame){const button=document.createElement('button');button.type='button';button.className='layout-preview-launch';button.textContent=root.lang==='bn'?'ডিভাইস লেআউট প্রিভিউ':'Device layout preview';button.onclick=openPreview;panel.append(button);}
  }
}
install();const observer=new MutationObserver(install);observer.observe(document.body,{childList:true,subtree:true});
window.addEventListener('pagehide',()=>observer.disconnect());
window.addEventListener('pageshow',()=>{install();observer.observe(document.body,{childList:true,subtree:true});});
