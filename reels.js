const root=document.querySelector('#mg-reels');
if(root){
const $=s=>root.querySelector(s), key='mg-reels-v1';
function parse(raw){
 let u;try{u=new URL(raw)}catch{return null}
 if(u.protocol!=='https:'||u.username||u.password)return null;
 const h=u.hostname.toLowerCase(),p=u.pathname.split('/').filter(Boolean);
 let id,platform,embed;
 if(['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(h)){
 id=h==='youtu.be'?p[0]:p[0]==='watch'?u.searchParams.get('v'):['shorts','embed','live'].includes(p[0])?p[1]:null;
 if(!/^[\w-]{11}$/.test(id||''))return null;
 platform='YouTube';embed='https://www.youtube-nocookie.com/embed/'+id+'?autoplay=1&mute=1&playsinline=1';
 }else if(['instagram.com','www.instagram.com'].includes(h)&&['reel','p','tv'].includes(p[0])&&/^[\w-]+$/.test(p[1]||'')){
 platform='Instagram';embed='https://www.instagram.com/'+p[0]+'/'+p[1]+'/embed/';
 }else if(['tiktok.com','www.tiktok.com'].includes(h)&&/^@[^/]+$/.test(p[0]||'')&&p[1]==='video'&&/^\d+$/.test(p[2]||'')){
 platform='TikTok';embed='https://www.tiktok.com/player/v1/'+p[2]+'?autoplay=1&muted=1';
 }else if(['facebook.com','www.facebook.com','m.facebook.com'].includes(h)&&(p.includes('reel')||p.includes('videos')||p[0]==='watch')){
 platform='Facebook';embed='https://www.facebook.com/plugins/video.php?href='+encodeURIComponent(u.href)+'&autoplay=true&mute=true';
 }else return null;
 return {url:u.href,platform,embed};
}
let items=[];try{items=JSON.parse(localStorage.getItem(key)||'[]').map(parse).filter(Boolean)}catch{}
const platforms=['All','Instagram','TikTok','YouTube','Facebook'];
const requested=new URLSearchParams(location.search).get('reels');
let filter=platforms.includes(requested)?requested:'All',observer;
$('[data-filter]').value=filter;
const feed=$('[data-feed]'),status=$('[data-status]');
function move(step){const cards=[...feed.children];if(!cards.length)return;const index=Math.round(feed.scrollTop/feed.clientHeight);const next=(index+step+cards.length)%cards.length;feed.scrollTo({top:next*feed.clientHeight,behavior:'smooth'});}
$('[data-next]').onclick=()=>move(1);$('[data-prev]').onclick=()=>move(-1);
function save(){try{localStorage.setItem(key,JSON.stringify(items.map(x=>x.url)))}catch{status.textContent='Storage unavailable; links are session only.'}}
function render(){
 observer?.disconnect();feed.replaceChildren();
 const list=items.filter(x=>filter==='All'||x.platform===filter);
 if(!list.length){status.textContent='Add a public video link to start your feed.';return}
 status.textContent=list.length+' videos • Swipe or use arrow keys';
 observer=new IntersectionObserver(entries=>{for(const e of entries){const frame=e.target.querySelector('iframe');if(e.isIntersecting){if(!frame.getAttribute('src'))frame.src=e.target.dataset.embed}else{frame.removeAttribute('src')}}},{root:feed,threshold:0.65});
 for(const item of list){
 const card=document.createElement('article');card.className='mg-reel-card';card.dataset.embed=item.embed;
 const frame=document.createElement('iframe');frame.title=item.platform+' video';frame.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';frame.allowFullscreen=true;frame.referrerPolicy='strict-origin-when-cross-origin';
 const bar=document.createElement('div');bar.className='mg-reel-bar';
 const label=document.createElement('strong');label.textContent=item.platform;
 const link=document.createElement('a');link.href=item.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Open original';
 const remove=document.createElement('button');remove.type='button';remove.textContent='Remove';remove.onclick=()=>{items=items.filter(x=>x.embed!==item.embed);save();render()};
 const next=document.createElement('button');next.type='button';next.textContent='Next ↓';next.onclick=()=>move(1);
 bar.append(label,link,remove,next);card.append(frame,bar);feed.append(card);observer.observe(card);
 }
}
$('[data-add]').addEventListener('submit',e=>{e.preventDefault();const input=$('[data-url]'),item=parse(input.value.trim());if(!item){status.textContent='Use a full public YouTube, Facebook, Instagram or TikTok video URL.';return}if(!items.some(x=>x.embed===item.embed)){if(items.length>=100){status.textContent='Maximum 100 saved videos.';return}items.push(item);save()}input.value='';filter=item.platform;$('[data-filter]').value=filter;render()});
$('[data-filter]').onchange=e=>{filter=e.target.value;render()};
feed.addEventListener('keydown',e=>{if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();move(e.key==='ArrowDown'?1:-1)}});
render();
if(platforms.includes(requested))root.scrollIntoView({block:'start'});
}
