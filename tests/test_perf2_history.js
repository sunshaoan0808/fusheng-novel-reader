/* PERF2：历史回填的调度行为，抽取实际生产块在 VM 中执行。 */
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const src = fs.readFileSync('www/js/app_prefs.js', 'utf8');
const block = src.slice(src.indexOf('if(__firstFrom > 0){'), src.indexOf('\nrenderCtxBar();', src.indexOf('if(__firstFrom > 0){')));
let now = 0, timers = [], idle = [], listeners = {}, inserts = [], generation = 1;
const log = {isConnected:true,scrollHeight:1000,scrollTop:900,clientHeight:100,
 addEventListener:(k,f)=>listeners[k]=f,removeEventListener:(k)=>delete listeners[k],
 insertAdjacentHTML:(pos,html)=>{inserts.push(html);log.scrollHeight+=100;}};
const ctx = {log, __firstFrom:18, __BATCH_MSGS:6, __batchGen:1, __chatBatchGen:1, STREAMING:false,
 Date:{now:()=>now}, setTimeout:f=>{timers.push(f);return timers.length;}, clearTimeout:()=>{},
 requestIdleCallback:f=>idle.push(f), document:{getElementById:()=>log}, console,
 __buildRange:(a,b)=>`${a}:${b}`, markProgScroll:()=>{}};
vm.createContext(ctx);vm.runInContext(block,ctx);
const tick=()=>{now+=300;timers.shift()();while(idle.length)idle.shift()();};
assert.equal(inserts.length,0,'no history work in first frame');
ctx.STREAMING=true;tick();assert.equal(inserts.length,0,'yield during stream');
ctx.STREAMING=false;now+=290;listeners.scroll();tick(); // stationary >=300 allows next batch
assert.deepEqual(inserts,['12:18']);
now+=290;listeners.scroll();now+=10;timers.shift()();assert.equal(inserts.length,1,'yield while scrolling');
tick();tick();assert.deepEqual(inserts,['12:18','6:12','0:6'],'complete ordered history, original indices');
assert.equal(listeners.scroll,undefined,'listener removed after completion');
assert.equal(log.scrollTop,log.scrollHeight,'bottom preserved');
inserts=[];timers=[];idle=[];ctx.__chatBatchGen=1;vm.runInContext(block,ctx);ctx.__chatBatchGen=2;tick();assert.equal(inserts.length,0,'stale render cancelled');
console.log('perf2_history: 8 pass, 0 fail');
