// Collection controls; no network, external images or automatic download creation.
export const collectionPresets = { high:'video:best', small:'video:360', audio:'audio:mp3-128' };
const text = (bn,en,bangla) => bn ? bangla : en;
export function parseRange(value, indexes) {
  if (!value.trim() || value.length > 1000) throw new Error('Invalid range');
  const ranges=value.split(',').map(part=>{
    const match=part.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
    if(!match) throw new Error('Invalid range');
    const a=Number(match[1]),b=Number(match[2]||match[1]);
    if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<1||b<a) throw new Error('Invalid range');
    return [a,b];
  });
  return new Set(indexes.filter(i=>ranges.some(([a,b])=>i>=a&&i<=b)));
}
export function movePending(items, id, direction) {
  const index=items.findIndex(i=>i.cid===id),target=index+direction;
  if(index<0||target<0||target>=items.length||![1,-1].includes(direction)) return false;
  [items[index],items[target]]=[items[target],items[index]];return true;
}
export function installPlaylistControls(d, refresh, bn=false, doc=document) {
  const list=doc.querySelector('.pl-list');if(!list)return;
  const box=doc.createElement('section');box.className='collection-controls';
  box.innerHTML=`<label>${text(bn,'Search playlist','প্লেলিস্ট খুঁজুন')}<input type="search" data-pl-search></label><label>${text(bn,'Select indexes (1–10, 15)','নম্বর বাছুন (1–10, 15)')}<input data-pl-range inputmode="text" placeholder="1–10, 15"></label><button type="button" class="chip-btn" data-pl-apply>${text(bn,'Apply range','রেঞ্জ প্রয়োগ')}</button><p role="status" data-pl-status></p><small>${text(bn,'Search only hides rows; hidden selections stay selected. Range replaces selection using loaded, available items only. Source availability is checked again on download.','Search শুধু আইটেম আড়াল করে; নির্বাচন অক্ষত থাকে। রেঞ্জ দিলে লোড হওয়া উপলব্ধ আইটেম থেকে নতুন নির্বাচন হবে। ডাউনলোডে সোর্স আবার যাচাই হবে।')}</small>`;
  list.before(box);
  box.querySelector('[data-pl-search]').oninput=e=>{
    let n=0;list.querySelectorAll('.pl-item').forEach(row=>{row.hidden=!row.textContent.toLowerCase().includes(e.target.value.trim().toLowerCase());if(!row.hidden)n++;});
    box.querySelector('[data-pl-status]').textContent=`${n} ${text(bn,'visible items','টি দৃশ্যমান আইটেম')}`;
  };
  box.querySelector('[data-pl-apply]').onclick=()=>{
    const input=box.querySelector('[data-pl-range]');
    try {const selected=parseRange(input.value,d.entries.filter(e=>!e.nested&&!e.unavailable).map(e=>e.index));
      list.querySelectorAll('.pl-check').forEach(c=>{c.checked=!c.disabled&&selected.has(Number(c.dataset.idx));});refresh();input.removeAttribute('aria-invalid');
      box.querySelector('[data-pl-status]').textContent=`${selected.size} ${text(bn,'selected','টি নির্বাচিত')}`;
    } catch {input.setAttribute('aria-invalid','true');box.querySelector('[data-pl-status]').textContent=text(bn,'Enter a valid range, for example 1–10, 15.','সঠিক রেঞ্জ দিন, যেমন 1–10, 15।');}
  };
}
export function installGalleryFilter(d,bn=false,doc=document) {
  const grid=doc.querySelector('#gGrid');if(!grid)return;
  const box=doc.createElement('section');box.className='collection-controls';
  box.innerHTML=`<label>${text(bn,'Show media','মিডিয়া দেখুন')}<select data-gallery-filter><option value="">${text(bn,'All','সব')}</option><option value="image">${text(bn,'Photos','ছবি')}</option><option value="video">${text(bn,'Videos','ভিডিও')}</option><option value="audio">${text(bn,'Audio','অডিও')}</option></select></label><p role="status" data-gallery-status></p><small>${text(bn,'Filtering does not change selection. Selected download includes all selected items, even hidden ones. All ZIP remains separate.','ফিল্টার নির্বাচন বদলায় না। Selected download-এ আড়ালে থাকা নির্বাচিত আইটেমও থাকবে। All ZIP আলাদা।')}</small>`;
  grid.before(box);
  const apply=()=>{const type=box.querySelector('select').value;let n=0;
    grid.querySelectorAll('.g-item').forEach(row=>{const item=d.items.find(i=>i.index===Number(row.dataset.gi));row.hidden=!!type&&item?.type!==type;if(!row.hidden)n++;});
    grid.querySelectorAll('.g-audio').forEach(row=>{row.hidden=!!type&&type!=='audio';if(!row.hidden)n++;});
    box.querySelector('[data-gallery-status]').textContent=`${n} ${text(bn,'visible items','টি দৃশ্যমান আইটেম')}`;
  };box.querySelector('select').onchange=apply;apply();
}
export function installPresetControls(select,store,bn=false,doc=document) {
  if(!select)return;const saved=store.get('collectionPreset',null);
  if([...select.options].some(o=>o.value===saved))select.value=saved;
  const box=doc.createElement('div');box.className='collection-controls';
  box.innerHTML=`<div class="collection-presets">${Object.entries(collectionPresets).map(([key,value])=>`<button type="button" class="chip-btn" data-collection-preset="${value}">${({high:text(bn,'High quality','উচ্চ মান'),small:text(bn,'Smaller video','ছোট ভিডিও'),audio:text(bn,'Audio','অডিও')})[key]}</button>`).join('')}</div><p role="status" data-preset-status></p>`;
  select.after(box);
  const refresh=()=>{store.set('collectionPreset',select.value);box.querySelector('[data-preset-status]').textContent=`${select.selectedOptions[0]?.textContent||select.value} · ${text(bn,'Source-dependent. 360p targets lower resolution, not a guaranteed size. Audio may be converted; unavailable formats report an error, not an automatic replacement. Applies to next selected/batch submissions only.','সোর্সনির্ভর। 360p কম resolution চায়, নির্দিষ্ট সাইজের নিশ্চয়তা নয়। অডিও রূপান্তর হতে পারে; ফরম্যাট না পেলে error দেখাবে। পরের selected/batch submission-এ প্রযোজ্য।')}`;};
  box.querySelectorAll('button').forEach(b=>b.onclick=()=>{select.value=b.dataset.collectionPreset;select.dispatchEvent(new doc.defaultView.Event('change'));});
  select.addEventListener('change',refresh);refresh();
}
export function safeDiagnostics({version,online,connection,worker,controlled}) {
  return {app:'MediaGrab',version:String(version).match(/^\d+\.\d+\.\d+$/)?.[0]||'unknown',online:online!==false,connection:['slow-2g','2g','3g','4g'].includes(connection)?connection:'unknown',serviceWorker:['unsupported','unregistered','installing','waiting','active','unknown'].includes(worker)?worker:'unknown',controlled:!!controlled};
}
