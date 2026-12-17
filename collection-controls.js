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
