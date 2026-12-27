const vm=require('vm'),assert=require('assert');
const c={getRpCfg:()=>({maxContext:8192}),localStorage:{getItem(){return null},setItem(){}}}; c.window=c;
vm.runInNewContext(require('fs').readFileSync(__dirname+'/../www/rp/assistant.js','utf8'),c);
const A=c.ASSISTANT, cfg={key:'test'};
(async()=>{
 let system,tools;
 const hooks={callChatEx:async(_,ms,t,s)=>{system=ms[0].content; tools=s;return {text:'回答'}}};
 const run=fn=>A.chat('你好',cfg,fn,{},hooks);
 await run(async()=> '回答'); assert(tools.length>10); assert(!system.includes('- compare_original '));
 const fill=(n,size=4)=>{while(A.getHistory().length<n) A.getHistory().push({role:'user',content:'查'.repeat(size)})};
 fill(28); await run(async()=> '足够长的早前工具查询结果摘要');assert(A.getHistory()[0].content.includes('[早前对话摘要]'));
 fill(36); const before=JSON.stringify(A.getHistory());
 const r=await run(async()=>{throw Object.assign(Error('abort'),{name:'AbortError'})}); assert(r.stopped);assert.equal(JSON.stringify(A.getHistory()),before);
 A.getHistory().length=0;fill(10,1500);await run(async()=> '按预算提前生成的工具结果摘要'); assert(A.getHistory()[0].content.includes('[早前对话摘要]'));
})();
