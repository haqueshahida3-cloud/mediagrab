// Progressive motion: never hides content or intercepts navigation/actions.
const root = document.documentElement;
const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
const running = new Set();
const revealed = new WeakSet();
const selector = '.qcard, .info-card, .tool-card, .tutorial-card, .rc, .result-card, .modal-box';
const panels = '.rc-panel, .tool-panel, [data-dpanel], .modal, .drawer';
const reduced = () => preference.matches || root.dataset.motion === 'reduce';

function enter(element, delay = 0) {
  if (reduced() || typeof element.animate !== 'function' || element.closest('.hidden')) return;
  const animation = element.animate([
    { opacity: 0, transform: 'translateY(14px) scale(.99)' },
    { opacity: 1, transform: 'translateY(0) scale(1)' },
  ], { duration: 380, delay, easing: 'cubic-bezier(.22,1,.36,1)' });
  running.add(animation);
  const done = () => running.delete(animation);
  animation.onfinish = done;
  animation.oncancel = done;
}

const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
  let index = 0;
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    observer.unobserve(entry.target);
    if (revealed.has(entry.target)) continue;
    revealed.add(entry.target);
    enter(entry.target, Math.min(index++ * 45, 180));
  }
}, { threshold: .08 }) : null;

function discover(node) {
  if (!(node instanceof Element)) return;
  if (node.matches(selector)) observer ? observer.observe(node) : enter(node);
  node.querySelectorAll(selector).forEach((el) => observer ? observer.observe(el) : enter(el));
}
discover(document.body);

// Observe only relevant class changes; no per-frame DOM writes or progress animations.
new MutationObserver((records) => {
  for (const record of records) {
    if (record.type === 'childList') { record.addedNodes.forEach(discover); continue; }
    const el = record.target;
    if (!el.matches(panels)) continue;
    const before = new Set((record.oldValue || '').split(/\s+/));
    const becameVisible = before.has('hidden') && !el.classList.contains('hidden');
    const drawerOpened = el.matches('.drawer') && !before.has('open') && el.classList.contains('open');
    // Drawer already has its own slide transition. Don't replace its transform.
    if (becameVisible && !el.matches('.drawer, .modal')) enter(el);
    if (becameVisible && el.matches('.modal')) {
      const box = el.querySelector('.modal-box');
      if (box) enter(box);
    }
    if (drawerOpened) el.querySelectorAll('.q-item').forEach((card, i) => enter(card, Math.min(i * 35, 140)));
  }
}).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });

function syncMotion() {
  root.classList.toggle('prism-motion-reduced', reduced());
  if (reduced()) { for (const animation of running) animation.cancel(); running.clear(); }
}
preference.addEventListener?.('change', syncMotion);
new MutationObserver(syncMotion).observe(root, { attributes: true, attributeFilter: ['data-motion'] });
syncMotion();

/* Prism sidebar controls: progressive enhancement, no navigation interception. */
const nav = document.querySelector('#sideNav');
const mobile = document.querySelector('#mobileMenu .mm-sheet');
const defaults = { speed: 'normal', style: 'spring', glass: 75, glow: true, magnet: true, compact: false, width: 256, side: 'start', pins: [], closed: [] };
let prefs = {...defaults};
try { const saved = JSON.parse(localStorage.getItem('mg.prism.nav') || '{}'); if (saved && typeof saved === 'object') prefs = {...defaults, ...saved}; } catch {}
if (!Array.isArray(prefs.pins)) prefs.pins = [];
if (!Array.isArray(prefs.closed)) prefs.closed = [];
function applyNav() {
  root.dataset.navSpeed = ['slow','normal','fast','off'].includes(prefs.speed) ? prefs.speed : 'normal';
  root.dataset.navStyle = ['spring','smooth','elastic','cinematic'].includes(prefs.style) ? prefs.style : 'spring';
  root.dataset.navCompact = String(!!prefs.compact);
  root.dataset.navSide = prefs.side === 'end' ? 'end' : 'start';
  root.dataset.navGlow = String(!!prefs.glow);
  root.style.setProperty('--prism-glass', String(Math.max(0, Math.min(100, Number(prefs.glass)||0))/100));
  root.style.setProperty('--prism-width', Math.max(220, Math.min(360, Number(prefs.width)||256))+'px');
  try { localStorage.setItem('mg.prism.nav', JSON.stringify(prefs)); } catch {}
}
applyNav();
function control(tag, label) {
  const el = document.createElement(tag); el.setAttribute('aria-label', label); return el;
}
function syncStudio() {
  document.querySelectorAll('[data-studio-key]').forEach(el => {
    const key = el.dataset.studioKey;
    if (el.type === 'checkbox') el.checked = !!prefs[key]; else el.value = prefs[key];
    const out = el.closest('label')?.querySelector('output');
    if (out) { out.value = el.value + (key === 'width' ? ' px' : '%'); el.setAttribute('aria-valuetext', out.value); }
  });
  document.querySelectorAll('[data-studio-preset]').forEach(el => {
    const preset = studioPresets[el.dataset.studioPreset];
    el.setAttribute('aria-pressed', String(Object.entries(preset).every(([k,v]) => prefs[k] === v)));
  });
}
const studioPresets = {
  balanced: {speed:'normal',style:'smooth',glass:75,glow:true,magnet:false},
  calm: {speed:'off',style:'smooth',glass:90,glow:false,magnet:false},
  vivid: {speed:'slow',style:'spring',glass:65,glow:true,magnet:true},
};
function buildStudio(host, desktop) {
  if (!host) return;
  const links = [...host.querySelectorAll(desktop ? '.side-links > a, .side-group > a' : ':scope > a:not(.mm-mail)')];
  const panel = document.createElement('details'); panel.className = 'prism-studio';
  const bn = root.lang.startsWith('bn');
  const tr = (en, bangla) => bn ? bangla : en;
  const title = document.createElement('summary'); title.textContent = tr('Sidebar Motion Studio', 'সাইডবার মোশন স্টুডিও'); panel.append(title);
  const intro = document.createElement('p'); intro.className = 'studio-intro'; intro.textContent = tr('Fine-tune your navigation. Saved on this browser.', 'নেভিগেশন আপনার মতো সাজান। এই ব্রাউজারে সেভ থাকবে।'); panel.append(intro);
  const presets = document.createElement('div'); presets.className = 'studio-presets'; presets.setAttribute('role','group'); presets.setAttribute('aria-label',tr('Motion presets','মোশন প্রিসেট'));
  for (const [key, name] of [['balanced',tr('Balanced','ভারসাম্য')],['calm',tr('Calm','শান্ত')],['vivid',tr('Vivid','প্রাণবন্ত')]]) {
    const button = control('button', name); button.type = 'button'; button.textContent = name; button.dataset.studioPreset = key;
    button.addEventListener('click', () => { Object.assign(prefs, studioPresets[key]); applyNav(); syncStudio(); }); presets.append(button);
  }
  panel.append(presets);
  const note = document.createElement('p'); note.className = 'studio-motion-note'; note.textContent = tr('Reduced motion is active; animation preferences will not override it.', 'Reduced motion চালু আছে; এই সেটিংস সেটিকে বদলাবে না।');
  const updateNote = () => { note.hidden = !reduced(); }; updateNote(); preference.addEventListener('change', updateNote);
  new MutationObserver(updateNote).observe(root,{attributes:true,attributeFilter:['data-motion']}); panel.append(note);
  const group = (name) => { const box = document.createElement('fieldset'), legend = document.createElement('legend'); legend.textContent = name; box.append(legend); panel.append(box); return box; };
  let section = group(tr('Motion & effects','মোশন ও ইফেক্ট'));
  const search = control('input','Search menu'); search.type='search'; search.placeholder='Search menu'; search.className='prism-search';
  search.addEventListener('input', () => { const q=search.value.trim().toLowerCase(); links.forEach(a=>a.classList.toggle('prism-filtered', !a.textContent.toLowerCase().includes(q))); });
  host.prepend(search); host.append(panel);
  const field = (label, key, values) => {
    const row=document.createElement('label'); const caption=document.createElement('span'); caption.textContent=label; row.append(caption);
    const el=control(values?'select':'input',label);
    if(values) { for(const v of values){const o=document.createElement('option');o.value=v;o.textContent=v;el.append(o);} el.value=prefs[key]; }
    else if(typeof defaults[key]==='boolean'){el.type='checkbox';el.checked=!!prefs[key];}
    else {el.type='range';el.min=key==='width'?220:0;el.max=key==='width'?360:100;el.value=prefs[key];}
    el.dataset.studioKey=key;
    el.addEventListener('input',()=>{prefs[key]=el.type==='checkbox'?el.checked:el.type==='range'?Number(el.value):el.value;applyNav();syncStudio();});
    row.append(el);
    if (el.type === 'range') { const out = document.createElement('output'); out.setAttribute('aria-hidden','true'); row.append(out); row.className='studio-range-row'; }
    section.append(row);
  };
  field('Speed','speed',['slow','normal','fast','off']); field('Motion','style',['spring','smooth','elastic','cinematic']);
  field('Glass','glass');field('Glow','glow');field('Magnetic hover','magnet');
  if(desktop) section=group(tr('Sidebar layout','সাইডবার লেআউট'));
  if(desktop){field('Compact sidebar','compact');field('Position','side',['start','end']);}
  field(tr('Width','প্রস্থ'),'width');
  const reset=control('button','Reset sidebar settings');reset.type='button';reset.className='studio-reset';reset.textContent=tr('Reset all sidebar settings','সব সাইডবার সেটিংস রিসেট');reset.addEventListener('click',()=>{prefs={...defaults};applyNav();location.reload();});panel.append(reset);
  queueMicrotask(() => { panel.append(reset); syncStudio(); });
  if(desktop) {
    for(const group of host.querySelectorAll('.side-group')){
      const label=group.querySelector('.side-group-label');if(!label)continue;
      const button=control('button',label.textContent);button.type='button';button.className='prism-group-toggle';button.textContent=label.textContent;
      const sync=()=>{const closed=prefs.closed.includes(group.dataset.group);group.classList.toggle('prism-closed',closed);button.setAttribute('aria-expanded',String(!closed));};
      button.addEventListener('click',()=>{const id=group.dataset.group;prefs.closed=prefs.closed.includes(id)?prefs.closed.filter(x=>x!==id):[...prefs.closed,id];sync();applyNav();});label.replaceWith(button);sync();
    }
  }
  for(const a of links){
    a.addEventListener('pointermove',e=>{
      if(reduced()||prefs.speed==='off'||!prefs.magnet||e.pointerType!=='mouse')return;
      const r=a.getBoundingClientRect();a.style.setProperty('--nav-x',Math.max(-3,Math.min(3,(e.clientX-r.left-r.width/2)*.04))+'px');a.style.setProperty('--nav-y',Math.max(-2,Math.min(2,(e.clientY-r.top-r.height/2)*.1))+'px');
      a.style.setProperty('--spot-x',((e.clientX-r.left)/r.width*100)+'%');
    });
    a.addEventListener('pointerleave',()=>{a.style.removeProperty('--nav-x');a.style.removeProperty('--nav-y');a.style.removeProperty('--spot-x');});
    a.addEventListener('pointerdown',e=>{
      if(reduced()||prefs.speed==='off'||e.button!==0)return;
      const r=a.getBoundingClientRect(), wave=document.createElement('span');wave.className='prism-ripple';wave.style.left=(e.clientX-r.left)+'px';wave.style.top=(e.clientY-r.top)+'px';a.append(wave);setTimeout(()=>wave.remove(),650);
    });
  }
}
buildStudio(nav,true);buildStudio(mobile,false);

/* Prism 7: local navigation history, keyboard launcher and visual presets. */
(() => {
  if (!nav || typeof HTMLDialogElement === 'undefined') return;
  const entries = [...nav.querySelectorAll('a[href]')].filter(a => {
    try { const u = new URL(a.href); return u.origin === location.origin && /^https?:$/.test(u.protocol); } catch { return false; }
  }).map(a => ({href:a.href, label:a.textContent.trim() || a.getAttribute('aria-label') || a.title || ''})).filter(a=>a.label);
  const unique = [...new Map(entries.map(a=>[a.href,a])).values()];
  let history = {};
  try { history = JSON.parse(localStorage.getItem('mg.prism.history') || '{}') || {}; } catch {}
  if (typeof history !== 'object' || Array.isArray(history)) history = {};
  const current = unique.find(a=>new URL(a.href).pathname===location.pathname);
  if(current){const old=history[current.href]||{};history[current.href]={count:(Number(old.count)||0)+1,at:Date.now()};}
  try {localStorage.setItem('mg.prism.history',JSON.stringify(Object.fromEntries(Object.entries(history).sort((a,b)=>b[1].at-a[1].at).slice(0,60))));} catch {}
  const dialog=document.createElement('dialog');dialog.className='prism-command';
  const heading=document.createElement('h2');heading.textContent='Quick navigation';dialog.append(heading);
  const input=control('input','Search pages');input.type='search';input.placeholder='Search pages…';dialog.append(input);
  const results=document.createElement('div');results.className='prism-command-results';dialog.append(results);
  const close=control('button','Close quick navigation');close.type='button';close.textContent='Close';close.onclick=()=>dialog.close();dialog.append(close);
  document.body.append(dialog);
  function render(){
    const q=input.value.trim().toLowerCase();results.replaceChildren();
    const items=unique.filter(a=>a.label.toLowerCase().includes(q)).sort((a,b)=>(history[b.href]?.count||0)-(history[a.href]?.count||0)).slice(0,20);
    for(const item of items){const a=document.createElement('a');a.href=item.href;a.textContent=item.label;results.append(a);}
    if(!items.length)results.textContent='No matching pages';
  }
  input.addEventListener('input',render);
  input.addEventListener('keydown',e=>{if(e.key==='ArrowDown'){e.preventDefault();results.querySelector('a')?.focus();}});
  results.addEventListener('keydown',e=>{if(!['ArrowDown','ArrowUp'].includes(e.key))return;e.preventDefault();const next=e.key==='ArrowDown'?document.activeElement.nextElementSibling:document.activeElement.previousElementSibling;next?.focus();});
  function open(){if(dialog.open)return;input.value='';render();dialog.showModal();input.focus();}
  document.addEventListener('keydown',e=>{if(!document.getElementById('globalSearchBtn')&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!e.isComposing){e.preventDefault();open();}});
  for(const host of [nav,mobile].filter(Boolean)){
    const launch=control('button','Quick navigation');launch.type='button';launch.className='prism-launch';launch.textContent='Quick navigation · Ctrl K';launch.onclick=open;host.prepend(launch);
    const studio=host.querySelector('.prism-studio');if(!studio)continue;
    for(const [label,key,values] of [['Visual theme','visual',['classic','aurora','ocean','violet']],['Effects quality','quality',['low','medium','high']],['Layout','layout',['classic','floating']]]){
      const row=document.createElement('label');row.textContent=label;const select=control('select',label);
      for(const v of values){const option=document.createElement('option');option.value=v;option.textContent=v;select.append(option);}
      select.value=values.includes(prefs[key])?prefs[key]:values[0];root.dataset['prism'+key[0].toUpperCase()+key.slice(1)]=select.value;
      select.onchange=()=>{prefs[key]=select.value;root.dataset['prism'+key[0].toUpperCase()+key.slice(1)]=select.value;applyNav();};row.append(select);studio.append(row);
    }
  }
  document.addEventListener('visibilitychange',()=>root.classList.toggle('prism-background',document.hidden));
})();

/* Prism 8: optional quick-access dock and detachable navigation panel. */
(() => {
  if (!nav) return;
  const routes = [...nav.querySelectorAll('.side-links a[href]')].filter(a=>!a.hasAttribute('data-open-drawer'));
  const dock=document.createElement('nav');dock.className='prism-dock';dock.setAttribute('aria-label','Quick access dock');dock.hidden=true;
  const targets=[['/app','Download','ডাউনলোড'],['/app#dashboard','Dashboard','ড্যাশবোর্ড'],['/tools?tool=image','Images','ছবি'],['/tools?tool=frame','Frames','ফ্রেম'],['/tools?tool=audio','Audio','অডিও']];
  const bn=document.documentElement.lang==='bn';
  for(const [path,en,bangla] of targets){
    const original=routes.find(a=>a.getAttribute('href')===path);if(!original)continue;
    const a=document.createElement('a');a.href=path;a.className='prism-dock-link';
    const icon=original.querySelector('svg, [data-icon]')?.cloneNode(true);
    if(icon){icon.removeAttribute('id');icon.setAttribute('aria-hidden','true');a.append(icon);}
    const label=document.createElement('span');label.className='prism-dock-caption';label.textContent=bn?bangla:en;a.append(label);
    a.title=original.querySelector('[data-i18n]')?.textContent?.trim()||label.textContent;
    a.setAttribute('aria-label',a.title);dock.append(a);
  }
  const launch=control('button',bn?'আরও নেভিগেশন':'Open quick navigation');launch.type='button';
  const dots=document.createElement('span');dots.className='prism-dock-more';dots.textContent='•••';dots.setAttribute('aria-hidden','true');
  const caption=document.createElement('span');caption.className='prism-dock-caption';caption.textContent=bn?'আরও':'More';
  launch.append(dots,caption);launch.onclick=()=>nav.querySelector('.prism-launch')?.click();dock.append(launch);
  const markCurrent=()=>{
    const current=location.pathname.replace(/\/$/,'')||'/';
    for(const link of dock.querySelectorAll('a')){
      const url=new URL(link.href,location.href);
      const matches=url.pathname===current && (url.pathname==='/tools'?url.searchParams.get('tool')===(new URLSearchParams(location.search).get('tool')||'image'):url.hash===location.hash);
      if(matches)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
    }
  };
  markCurrent();window.addEventListener('hashchange',markCurrent);window.addEventListener('popstate',markCurrent);
  document.body.append(dock);
  const sync=()=>{
    const mode=['off','dock','island'].includes(prefs.dock)?prefs.dock:'off';
    root.dataset.prismDock=mode;dock.hidden=mode==='off';
    root.dataset.prismSurface=['standard','refraction','holographic'].includes(prefs.surface)?prefs.surface:'standard';
    root.dataset.prismDetached=String(!!prefs.detached);
  };
  sync();
  for(const host of [nav,mobile].filter(Boolean)){
    const studio=host.querySelector('.prism-studio');if(!studio)continue;
    for(const [label,key,values] of [['Quick access dock','dock',['off','dock','island']],['Glass surface','surface',['standard','refraction','holographic']]]){
      const row=document.createElement('label');row.textContent=label;const select=control('select',label);
      for(const value of values){const option=document.createElement('option');option.value=value;option.textContent=value;select.append(option);}
      select.value=values.includes(prefs[key])?prefs[key]:values[0];
      select.addEventListener('change',()=>{prefs[key]=select.value;applyNav();sync();document.querySelectorAll('.prism-studio select').forEach(el=>{if(el.getAttribute('aria-label')===label)el.value=select.value;});});
      row.append(select);studio.append(row);
    }
    if(host===nav){
      const row=document.createElement('label');row.textContent='Floating detached style';const toggle=control('input','Floating detached style');toggle.type='checkbox';toggle.checked=!!prefs.detached;
      toggle.onchange=()=>{prefs.detached=toggle.checked;applyNav();sync();};row.append(toggle);studio.append(row);
    }
  }
  const lowPower=()=>root.classList.toggle('prism-constrained',navigator.connection?.saveData===true||['slow-2g','2g'].includes(navigator.connection?.effectiveType)||(navigator.deviceMemory>0&&navigator.deviceMemory<=2));
  navigator.connection?.addEventListener?.('change',lowPower);lowPower();
})();

/* Prism 9: optional secondary workspace, local ordering and adaptive motion. */
(() => {
  if (!nav) return;
  const routes=[...nav.querySelectorAll('.side-links a[href]')].filter(a=>!a.hasAttribute('data-open-drawer')&&a.origin===location.origin);
  const items=[...new Map(routes.map(a=>[a.href,{href:a.href,label:a.textContent.trim()}])).values()].filter(a=>a.label);
  const valid=new Set(items.map(a=>a.href));
  if(!Array.isArray(prefs.quickOrder))prefs.quickOrder=[];
  prefs.quickOrder=prefs.quickOrder.filter((x,i,a)=>valid.has(x)&&a.indexOf(x)===i);
  for(const item of items.slice(0,5))if(!prefs.quickOrder.includes(item.href))prefs.quickOrder.push(item.href);
  const widget=document.createElement('aside');widget.className='prism-workspace';widget.setAttribute('aria-label','Quick workspace');widget.hidden=true;
  const bar=document.createElement('div');bar.className='prism-workspace-bar';
  const title=document.createElement('span');title.textContent='Quick workspace';bar.append(title);
  const grip=control('button','Move workspace');grip.type='button';grip.textContent='Move';grip.className='prism-grip';bar.append(grip);
  const hide=control('button','Close workspace');hide.type='button';hide.textContent='Close';bar.append(hide);widget.append(bar);
  const list=document.createElement('div');list.className='prism-workspace-links';widget.append(list);
  const editor=document.createElement('details');const sum=document.createElement('summary');sum.textContent='Arrange shortcuts';editor.append(sum);const edits=document.createElement('div');editor.append(edits);widget.append(editor);
  document.body.append(widget);
  const buttons=[];
  function render(){
    list.replaceChildren();edits.replaceChildren();
    for(const [index,href] of prefs.quickOrder.entries()){
      const item=items.find(x=>x.href===href);if(!item)continue;
      const a=document.createElement('a');a.href=href;a.textContent=item.label;list.append(a);
      const row=document.createElement('div');row.className='prism-arrange';const label=document.createElement('span');label.textContent=item.label;row.append(label);
      for(const [delta,caption] of [[-1,'Up'],[1,'Down']]){
        const b=control('button',caption+' '+item.label);b.type='button';b.textContent=caption;b.disabled=index+delta<0||index+delta>=prefs.quickOrder.length;
        b.onclick=()=>{const next=index+delta;[prefs.quickOrder[index],prefs.quickOrder[next]]=[prefs.quickOrder[next],prefs.quickOrder[index]];applyNav();render();edits.querySelectorAll('button')[next*2+(delta===1?1:0)]?.focus();};row.append(b);
      }
      edits.append(row);
    }
  }
  function place(x,y){
    const maxX=Math.max(8,innerWidth-widget.offsetWidth-8),maxY=Math.max(8,innerHeight-widget.offsetHeight-8);
    const left=Math.max(8,Math.min(maxX,Number(x)||8)),top=Math.max(8,Math.min(maxY,Number(y)||8));
    widget.style.left=left+'px';widget.style.top=top+'px';widget.style.right='auto';widget.style.bottom='auto';return [left,top];
  }
  function sync(){
    widget.hidden=!prefs.workspace;buttons.forEach(b=>b.setAttribute('aria-expanded',String(!widget.hidden)));
    root.dataset.prismAutoHide=String(!!prefs.workspaceAutoHide);
    if(!widget.hidden&&Array.isArray(prefs.workspacePosition))place(...prefs.workspacePosition);
  }
  function setOpen(value){prefs.workspace=value;applyNav();sync();}
  hide.onclick=()=>{setOpen(false);buttons.find(b=>b.getClientRects().length)?.focus();};
  let drag=null;
  grip.addEventListener('pointerdown',e=>{if(e.button!==0)return;const rect=widget.getBoundingClientRect();drag={id:e.pointerId,x:e.clientX-rect.left,y:e.clientY-rect.top};grip.setPointerCapture(e.pointerId);});
  grip.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId)place(e.clientX-drag.x,e.clientY-drag.y);});
  function finish(e){if(drag?.id!==e.pointerId)return;drag=null;const r=widget.getBoundingClientRect();prefs.workspacePosition=[r.left,r.top];applyNav();}
  grip.addEventListener('pointerup',finish);grip.addEventListener('pointercancel',finish);
  grip.addEventListener('keydown',e=>{const directions={ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]};if(!directions[e.key])return;e.preventDefault();const r=widget.getBoundingClientRect(),d=directions[e.key];prefs.workspacePosition=place(r.left+d[0],r.top+d[1]);applyNav();});
  addEventListener('resize',()=>{if(!widget.hidden&&Array.isArray(prefs.workspacePosition))place(...prefs.workspacePosition);});
  for(const host of [nav,mobile].filter(Boolean)){
    const studio=host.querySelector('.prism-studio');if(!studio)continue;
    const b=control('button','Toggle quick workspace');b.type='button';b.textContent='Quick workspace';b.onclick=()=>setOpen(widget.hidden);buttons.push(b);studio.append(b);
    const row=document.createElement('label');row.textContent='Minimize idle workspace';const toggle=control('input','Minimize idle workspace');toggle.type='checkbox';toggle.checked=!!prefs.workspaceAutoHide;toggle.onchange=()=>{prefs.workspaceAutoHide=toggle.checked;applyNav();sync();};row.append(toggle);studio.append(row);
  }
  render();sync();
  // Sample only the currently displayed same-origin wallpaper, once per change.
  let sampleToken=0,lastWallpaper='';
  function sample(){
    const bg=document.querySelector('.bg-image');
    const match=bg&&getComputedStyle(bg).backgroundImage.match(/^url\(["']?(.*?)["']?\)$/);
    const source=root.dataset.bg==='wallpaper'&&match?match[1]:'';
    if(source===lastWallpaper)return;lastWallpaper=source;const token=++sampleToken;root.style.removeProperty('--prism-wallpaper-tint');
    if(!source)return;
    let u;try{u=new URL(source,location.href);}catch{return;}
    if(u.origin!==location.origin||!u.pathname.startsWith('/static/wallpapers/'))return;
    const img=new Image();img.onload=()=>{if(token!==sampleToken)return;try{const canvas=document.createElement('canvas');canvas.width=8;canvas.height=8;const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return;ctx.drawImage(img,0,0,8,8);const data=ctx.getImageData(0,0,8,8).data;let r=0,g=0,b=0,n=0;for(let i=0;i<data.length;i+=4){if(data[i+3]<128)continue;r+=data[i];g+=data[i+1];b+=data[i+2];n++;}if(n)root.style.setProperty('--prism-wallpaper-tint','rgb('+Math.round(r/n)+' '+Math.round(g/n)+' '+Math.round(b/n)+')');}catch{}};img.src=u.href;
  }
  const bg=document.querySelector('.bg-image');if(bg)new MutationObserver(sample).observe(bg,{attributes:true,attributeFilter:['style','class']});
  new MutationObserver(sample).observe(root,{attributes:true,attributeFilter:['data-bg','data-wallpaper','style']});sample();
})();

/* Resize navigation using a dedicated touch-safe grip. */
for (const host of [nav,mobile].filter(Boolean)) {
  const grip=control('button','Resize sidebar: drag or use arrow keys');
  grip.type='button';grip.className='prism-resize-grip';grip.textContent='↔';host.prepend(grip);
  let drag=null;
  const direction=()=>host.getBoundingClientRect().left < innerWidth/2 && host===nav ? 1 : -1;
  function width(value){prefs.width=Math.round(Math.max(220,Math.min(360,value)));prefs.compact=false;applyNav();syncStudio();}
  grip.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();drag={id:e.pointerId,x:e.clientX,w:host.getBoundingClientRect().width,dir:direction()};grip.setPointerCapture(e.pointerId);});
  grip.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId)width(drag.w+(e.clientX-drag.x)*drag.dir);});
  for(const event of ['pointerup','pointercancel','lostpointercapture'])grip.addEventListener(event,()=>{drag=null;});
  grip.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();width(e.key==='Home'?220:e.key==='End'?360:(Number(prefs.width)||256)+(e.key==='ArrowRight'?10:-10)*direction());});
  grip.addEventListener('dblclick',()=>width(256));
}

/* Dual glass sidebar: direct mode switch, existing navigation preserved. */
if(nav){
  const toggle=control('button','Toggle expanded or compact sidebar');
  toggle.type='button';toggle.className='prism-dual-toggle';
  const dots=document.createElement('span');dots.className='prism-dual-dots';dots.setAttribute('aria-hidden','true');
  for(let i=0;i<3;i++)dots.append(document.createElement('i'));
  const label=document.createElement('span');label.className='prism-dual-label';
  toggle.append(dots,label);nav.prepend(toggle);
  const sync=()=>{const compact=root.dataset.navCompact==='true';label.textContent=compact?'»':'«';toggle.setAttribute('aria-expanded',String(!compact));toggle.title=compact?'Expand sidebar':'Collapse sidebar';};
  toggle.onclick=()=>{prefs.compact=!prefs.compact;applyNav();syncStudio();sync();};
  new MutationObserver(sync).observe(root,{attributes:true,attributeFilter:['data-nav-compact']});sync();
  for(const a of nav.querySelectorAll('.side-link')){const name=a.textContent.trim();if(name){if(!a.hasAttribute('aria-label'))a.setAttribute('aria-label',name);if(!a.title)a.title=name;}}
}
