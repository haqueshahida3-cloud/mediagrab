import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const load=async name=>import('data:text/javascript;base64,'+Buffer.from(readFileSync(new URL('../../'+name,import.meta.url),'utf8')).toString('base64'));
const {readJobBatches}=await load('queue-recovery.js');
const ids=Array.from({length:251},(_,i)=>i.toString(16).padStart(16,'0'));
const sizes=[];
const result=await readJobBatches(ids,async(path,{signal})=>{assert.ok(signal);const ids=path.split('=')[1].split(',');sizes.push(ids.length);return {jobs:ids.map(id=>({id})),missing:[]};});
assert.deepEqual(sizes,[100,100,51]);assert.equal(result.jobs.length,251);
await assert.rejects(readJobBatches(['x'],async(path,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('timeout')))),5),/timeout/);
const src=readFileSync(new URL('../../app.js',import.meta.url),'utf8');
// Real resubmit function: a rejected POST must not remove the retryable record.
{
 const old={id:'old',url:'https://youtube.com/watch?v=a',status:'error'};const state={jobs:new Map([['old',old]]),jobMeta:{old:{req:{url:old.url}}},rowJobs:{r:'old'},plMap:{p:'old'},pendingMap:{}};
 let fail=true;
 const body=src.slice(src.indexOf('function resubmit('),src.indexOf('async function removeJob'));
 const retry=new Function('state','submitJob','persistJobs','updateRowButtons','updatePlaylistStates','renderQueue',body+';return resubmit;')(state,async()=>{if(fail)throw Error('offline');return {id:'new'};},()=>{},()=>{},()=>{},()=>{});
 await retry('old');assert.equal(state.jobs.get('old'),old);assert.ok(state.jobMeta.old);
 fail=false;await retry('old');assert.ok(!state.jobs.has('old'));assert.equal(state.rowJobs.r,'new');assert.equal(state.plMap.p,'new');
}
// Real poll function: batch all IDs; don't overwrite a newer cancel response; offline does no GET/POST.
{
 const state={jobs:new Map(ids.map(id=>[id,{id,status:'downloading'}])),pending:[],pollTimer:null};let reads=0,pumps=0;
 const cancelled={id:ids[0],status:'cancelled'};
 const body=src.slice(src.indexOf('async function poll()'),src.indexOf('// Progress ticks arrive'));
 const nav={onLine:true};
 const make=new Function('state','navigator','ACTIVE','readJobBatches','api','onJobUpdate','pumpPending','pollDelay','setTimeout','toast','t','let pollRunning=false,pollFailures=0;'+body+';return poll;');
 const poll=make(state,nav,new Set(['downloading']),async i=>{reads++;assert.equal(i.length,251);state.jobs.set(ids[0],cancelled);return {jobs:ids.map(id=>({id,status:'downloading'})),missing:[]};},()=>{},j=>state.jobs.set(j.id,j),()=>pumps++,()=>900,()=>1,()=>{},k=>k);
 await poll();assert.equal(state.jobs.get(ids[0]),cancelled);assert.equal(reads,1);assert.equal(pumps,1);
 nav.onLine=false;await poll();assert.equal(reads,1);assert.equal(pumps,1);
}
// Privacy category controls operate on actual modal handlers, retaining appearance and active queue memory.
{
 const dom=new JSDOM('<button data-privacy-open></button><main id="modal"></main>',{url:'https://app.test'});const w=dom.window,doc=w.document;const data=new Map([['mg.history','private'],['mg.recent','private'],['mg.jobs','job'],['mg.pending','request'],['mg.theme','forest'],['mg.wallpaper','scene-001'],['mg.settings','x'],['mg.qualityPreference','audio']]);
 const store={get:(k,d)=>data.has('mg.'+k)?JSON.parse(data.get('mg.'+k)):d,set:(k,v)=>data.set('mg.'+k,JSON.stringify(v)),raw:(k,v)=>{if(v===null)data.delete('mg.'+k);}};
 const events=[];w.addEventListener('mg:privacy',e=>events.push(e.detail));
 const privacy=readFileSync(new URL('../../privacy.js',import.meta.url),'utf8').replace(/^import .*;$/m,'');
 new Function('document','window','navigator','store','openModal','closeModal','CONTACT_EMAIL','esc','confirm','CustomEvent',privacy)(doc,w,{},store,(title,html)=>doc.querySelector('main').innerHTML=html,()=>{},'test@example.org',s=>s,()=>true,w.CustomEvent);
 doc.querySelector('button').click();doc.querySelector('#privacyClearHistory').click();assert.ok(!data.has('mg.history'));assert.equal(events.at(-1).history,false);
 doc.querySelector('#privacyClearRecovery').click();assert.ok(!data.has('mg.jobs'));assert.equal(events.at(-1).recovery,false);
 doc.querySelector('#privacyClearPreferences').click();assert.ok(!data.has('mg.settings'));assert.ok(!data.has('mg.qualityPreference'));assert.equal(data.get('mg.theme'),'forest');assert.equal(data.get('mg.wallpaper'),'scene-001');
 dom.window.close();
}
console.log('Flow QA: 251-job batching, read timeout, offline polling, cancel race, retry record retention and separate privacy controls passed');
// Restoration failures retry GET only; pending batches stay gated until active jobs are known.
{
 const id='0123456789abcdef';const state={jobMeta:{[id]:{req:{url:'source'}}},jobs:new Map(),pending:[]};let fail=true,scheduled;
 const body=src.slice(src.indexOf('let recoveryPending ='),src.indexOf('/* ------------------------------------------------------------------ events */'));
 const harness=new Function('state','navigator','readJobBatches','api','renderQueue','updateBadge','persistJobs','ensurePolling','pumpPending','setTimeout','clearTimeout','drawRecoveryCenter',body+';return {restoreJobs,pending:()=>recoveryPending};')(state,{onLine:true},async()=>{if(fail)throw Error('offline');return {jobs:[{id,status:'downloading'}],missing:[]};},()=>{},()=>{},()=>{},()=>{},()=>{},()=>{},fn=>{scheduled=fn;return 1;},()=>{},()=>{});
 await harness.restoreJobs();assert.equal(harness.pending(),true);assert.equal(typeof scheduled,'function');assert.equal(state.jobs.size,0);
 fail=false;await scheduled();assert.equal(harness.pending(),false);assert.equal(state.jobs.get(id).status,'downloading');
}
// Actual submission implementation: unknown restored queue blocks POST; concurrent identical clicks share it.
{
 const body=src.slice(src.indexOf('async function submitJob('),src.indexOf('function registerJob('));
 const state={jobs:new Map(),jobMeta:{},rules:[],uncertain:[],collections:[]};let recovering=true,posts=0,resolve;
 const make=new Function('state','ACTIVE','submitKey','pendingSubmits','api','registerJob','toast','t','truncate','openDrawer','ui','restoreJobs','planRequestKey','let recoveryPending=true;'+body+';return {submitJob,ready:()=>{recoveryPending=false;}};');
 const harness=make(state,new Set(['queued']),b=>JSON.stringify(b),new Map(),async()=>{posts++;return new Promise(r=>{resolve=r;});},()=>{},()=>{},k=>k,s=>s,()=>{},{lang:'en'},async()=>{},b=>JSON.stringify(b));
 await assert.rejects(harness.submitJob({url:'x'}),/Previous queue/);assert.equal(posts,0);
 harness.ready();const a=harness.submitJob({url:'x'}),b=harness.submitJob({url:'x'});assert.equal(posts,1);resolve({id:'new',url:'x'});assert.equal((await a).id,(await b).id);
}
console.log('Recovery read retry, unknown-queue POST guard and concurrent submit single-flight passed');
