const assert=require('assert'),vm=require('vm'),src=require('fs').readFileSync(__dirname+'/../www/rp/chat.js','utf8');
let status,reason,seen;
const c={adapterFor:()=>({buildRequest:()=>({body:{messages:[]}})}),__reEffort(){},__mkTimeout:()=>({clear(){},timedOut:()=>false}),__fetch:async()=>{if(!status) throw Error('timeout');return {status,text:async()=>reason}},complete:async(a,b,t,m,x)=>{seen=x;return 'ok'}};
vm.runInNewContext(['function httpErr','async function completeTools'].map(k=>src.slice(src.indexOf(k),src.indexOf('\n}',src.indexOf(k))+2)).join('\n'),c);
(async()=>{
 const ctrl=new AbortController(), run=()=>c.completeTools({},[],0,[{}],{signal:ctrl.signal});
 reason='invalid request'; for(status of [500,429,0,400,422]) await assert.rejects(run);
 assert(!seen); status=400; reason='tools are not supported'; await run(); assert.strictEqual(seen.signal,ctrl.signal); ctrl.abort(); assert(seen.signal.aborted); await assert.rejects(run);
})();
