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
let filter=platforms.includes(requested)?requested:'All',observer,shared=[];
let liked=new Set();try{liked=new Set(JSON.parse(localStorage.getItem('mg-reel-likes')||'[]'))}catch{}
const refreshStatus=$('[data-refresh-status]');
$('[data-filter]').value=filter;
const feed=$('[data-feed]'),status=$('[data-status]');
function move(step){const cards=[...feed.children];if(!cards.length)return;const index=Math.round(feed.scrollTop/feed.clientHeight);const next=Math.max(0,Math.min(cards.length-1,index+step));if(step>0&&index===cards.length-1){refreshFeed();refreshStatus.textContent='End of available videos — checking for new content';return;}feed.scrollTo({top:next*feed.clientHeight,behavior:'smooth'});}
$('[data-next]').onclick=()=>move(1);$('[data-prev]').onclick=()=>move(-1);
function save(){try{localStorage.setItem(key,JSON.stringify(items.map(x=>x.url)))}catch{status.textContent='Storage unavailable; links are session only.'}}
function render(){
 observer?.disconnect();feed.replaceChildren();
 const list=[...new Map([...shared,...items].map(x=>[x.embed,x])).values()].filter(x=>filter==='All'||x.platform===filter);
 if(!list.length){status.textContent='No shared videos available for this platform yet. You can add a personal link.';return}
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
 const profile=document.createElement('a');profile.target='_blank';profile.rel='noopener noreferrer';const u=new URL(item.url);const parts=u.pathname.split('/').filter(Boolean);const handle=item.platform==='TikTok'&&parts[0]?.startsWith('@');profile.href=handle?'https://www.tiktok.com/'+parts[0]:item.url;profile.textContent=handle?'Creator profile':'Creator on original';
 const comment=document.createElement('button');comment.type='button';comment.textContent='Comments';comment.onclick=()=>showComments(item);
 const post=document.createElement('a');post.href=item.url;post.target='_blank';post.rel='noopener noreferrer';post.textContent='Write comment on original';
 const like=document.createElement('button');like.type='button';const syncLike=()=>{like.textContent=liked.has(item.embed)?'♥ Liked':'♡ Like';like.setAttribute('aria-pressed',String(liked.has(item.embed)))};syncLike();like.onclick=()=>{if(liked.has(item.embed))liked.delete(item.embed);else liked.add(item.embed);try{localStorage.setItem('mg-reel-likes',JSON.stringify([...liked]))}catch{}syncLike()};like.title='Personal MediaGrab like, not a platform like';
 const share=document.createElement('button');share.type='button';share.textContent='Share';share.onclick=async()=>{try{if(navigator.share)await navigator.share({url:item.url});else{await navigator.clipboard.writeText(item.url);share.textContent='Copied';setTimeout(()=>share.textContent='Share',1800)}}catch(e){if(e.name!=='AbortError')window.prompt('Copy video link',item.url)}};
 const meta=document.createElement('div');meta.className='mg-reel-meta';meta.append(label,profile,link);const actions=document.createElement('div');actions.className='mg-reel-actions';actions.append(like,comment,share,post);bar.append(meta,actions);if(items.some(x=>x.embed===item.embed))bar.append(remove);bar.append(next);card.append(frame,bar);feed.append(card);observer.observe(card);
 }
}
$('[data-add]').addEventListener('submit',e=>{e.preventDefault();const input=$('[data-url]'),item=parse(input.value.trim());if(!item){status.textContent='Use a full public YouTube, Facebook, Instagram or TikTok video URL.';return}if(!items.some(x=>x.embed===item.embed)){if(items.length>=100){status.textContent='Maximum 100 saved videos.';return}items.push(item);save()}input.value='';filter=item.platform;$('[data-filter]').value=filter;render()});
$('[data-filter]').onchange=e=>{filter=e.target.value;render()};
feed.addEventListener('keydown',e=>{if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();move(e.key==='ArrowDown'?1:-1)}});
const dialog=$('[data-comment-dialog]'), results=$('[data-comment-results]');
let commentRequest=0;
$('[data-close-comments]').onclick=()=>{commentRequest++;dialog.close()};
async function showComments(item){
 const request=++commentRequest;results.textContent='Loading comments…';if(!dialog.open)dialog.showModal();
 const original=$('[data-original-comment]');original.href=item.url;
 try{
 const res=await fetch('/api/comments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:item.url,limit:25})});
 if(!res.ok)throw Error('Comments unavailable');
 const data=await res.json();if(request!==commentRequest)return;
 results.replaceChildren();
 if(!Array.isArray(data.comments)||!data.comments.length){results.textContent='No comments returned. They may be restricted; open the original post to read or write comments.';return}
 for(const cm of data.comments){const p=document.createElement('p'),b=document.createElement('strong');b.textContent=cm.author||'Unknown author';p.append(b,document.createTextNode(': '+(cm.text||'')));results.append(p)}
 }catch{if(request===commentRequest)results.textContent='Comments unavailable through the API. Open the original post.'}
}
render();
let loading=false;
async function refreshFeed(){if(loading)return;loading=true;try{const r=await fetch('/api/reels/feed',{cache:'no-store'});if(!r.ok)throw Error();const d=await r.json();const updated=Array.isArray(d.urls)?d.urls.map(parse).filter(Boolean):[];if(JSON.stringify(updated)!==JSON.stringify(shared)){const top=feed.scrollTop;shared=updated;render();feed.scrollTop=top}refreshStatus.textContent='Feed checked just now';}catch{refreshStatus.textContent='Feed refresh unavailable; keeping existing videos'}finally{loading=false}}
$('[data-refresh]').onclick=refreshFeed;
refreshFeed();setInterval(()=>{if(!document.hidden)refreshFeed()},120000);
if(platforms.includes(requested))root.scrollIntoView({block:'start'});
}
