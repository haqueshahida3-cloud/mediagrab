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
function buildStudio(host, desktop) {
  if (!host) return;
  const links = [...host.querySelectorAll(desktop ? '.side-links > a, .side-group > a' : ':scope > a:not(.mm-mail)')];
  const panel = document.createElement('details'); panel.className = 'prism-studio';
  const title = document.createElement('summary'); title.textContent = 'Sidebar Motion Studio'; panel.append(title);
  const search = control('input','Search menu'); search.type='search'; search.placeholder='Search menu'; search.className='prism-search';
  search.addEventListener('input', () => { const q=search.value.trim().toLowerCase(); links.forEach(a=>a.classList.toggle('prism-filtered', !a.textContent.toLowerCase().includes(q))); });
  host.prepend(search); host.append(panel);
  const field = (label, key, values) => {
    const row=document.createElement('label'); row.textContent=label;
    const el=control(values?'select':'input',label);
    if(values) { for(const v of values){const o=document.createElement('option');o.value=v;o.textContent=v;el.append(o);} el.value=prefs[key]; }
    else if(typeof defaults[key]==='boolean'){el.type='checkbox';el.checked=!!prefs[key];}
    else {el.type='range';el.min=key==='width'?220:0;el.max=key==='width'?360:100;el.value=prefs[key];}
    el.addEventListener('input',()=>{prefs[key]=el.type==='checkbox'?el.checked:el.type==='range'?Number(el.value):el.value;applyNav();});
    row.append(el);panel.append(row);
  };
  field('Speed','speed',['slow','normal','fast','off']); field('Motion','style',['spring','smooth','elastic','cinematic']);
  field('Glass','glass');field('Glow','glow');field('Magnetic hover','magnet');
  if(desktop){field('Compact sidebar','compact');field('Width','width');field('Position','side',['start','end']);}
  const reset=control('button','Reset sidebar settings');reset.type='button';reset.textContent='Reset';reset.addEventListener('click',()=>{prefs={...defaults};applyNav();location.reload();});panel.append(reset);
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
