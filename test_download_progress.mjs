import assert from 'node:assert/strict';
import {downloadProgress,renderDownloadProgress} from './download-progress.js';
for(const value of [0,1,45,99,100,150]){
 const model=downloadProgress({status:'downloading',progress:value});
 assert.equal(model.percent,Math.min(99,value));assert.ok(model.determinate);
}
for(const value of [undefined,null,NaN,-1,'bad']) assert.equal(downloadProgress({status:'downloading',progress:value}).determinate,false);
assert.equal(downloadProgress({status:'processing',progress:100}).determinate,false);
assert.equal(downloadProgress({status:'finished',progress:0}).percent,100);
const html=renderDownloadProgress({status:'downloading',progress:35,speed:10,downloaded:20,eta:5},{stage:()=> 'Downloading',speed:n=>n+' B/s',duration:n=>n+'s',bytes:n=>n+' B'});
assert.match(html,/aria-valuenow="35"/);assert.match(html,/10 B\/s/);assert.match(html,/ETA 5s/);
assert.ok(!renderDownloadProgress({status:'preparing'}).includes('aria-valuenow='));
console.log('Real progress states, zero, unknown, completion gate and telemetry passed');
