'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const src=fs.readFileSync('www/js/app_prefs.js','utf8');
const code=src.slice(src.indexOf('let TW = {'),src.indexOf('/* v37 性能: 渲染签名'));
function fixture(){let frames=new Map(),next=1,chatKey='a',renders=0;const writes=[],listeners={};
 const bub={classList:{remove(){},contains(){return false;}},set innerHTML(v){writes.push(v);},set textContent(v){writes.push(v);},insertAdjacentHTML(p,v){writes.push(v);}};
 const msg={dataset:{mid:'mid'},querySelector:()=>bub,classList:{add(){},remove(){}}};
 const log={scrollTop:500,scrollHeight:1000,clientHeight:500,scrollTo(o){log.scrollTop=o.top;}};
 const ctx={console,document:{hidden:false,body:{classList:{add(){},remove(){}}},querySelectorAll:()=>[],getElementById:()=>msg,addEventListener:(n,f)=>{listeners[n]=f;}},$:()=>log,
 requestAnimationFrame:f=>{const id=next++;frames.set(id,f);return id;},cancelAnimationFrame:id=>frames.delete(id),chatHistKey:()=>chatKey,RP_TYPEWRITER:{progressFrames:()=>['a','ab','abc','abcd']},chatNearBottom:()=>log.scrollHeight-log.scrollTop-log.clientHeight<140,markProgScroll(){},SEARCH:{active:false},md:x=>x,hlRestore:x=>x,hlSearchRaw:x=>x,chatSegHTML:x=>x,renderChat:()=>{renders++;},__chatRenderSig:'old'};
 ctx.window=ctx;vm.createContext(ctx);vm.runInContext(fs.readFileSync('www/js/app_stream_ui.js','utf8'),ctx);vm.runInContext(code,ctx);
 return {ctx,log,writes,tick(t){const batch=[...frames.values()];frames.clear();batch.forEach(f=>f(t));},pending:()=>frames.size,renders:()=>renders,changeKey:()=>{chatKey='b';},hide(){ctx.document.hidden=true;listeners.visibilitychange();}};
}
let f=fixture();f.ctx.twStart(0,'abcd','<card>','mid');f.tick(0);assert.equal(f.writes.length,1,'first frame only establishes timestamp');f.log.scrollTop=100;f.tick(45);assert.equal(f.log.scrollTop,100,'upward reading is not pinned');assert(f.writes.at(-1).includes('ab'));f.log.scrollTop=500;f.ctx.streamFollowResume(f.log);f.tick(90);assert.equal(f.log.scrollTop,1000,'returning to bottom resumes following');f.tick(180);assert(f.writes.includes('abcd<card>'));assert.equal(f.renders(),1,'final structure rendered once');assert.equal(f.pending(),0);assert.equal(vm.runInContext('__twSettledMid',f.ctx),'mid');
f=fixture();f.ctx.twStart(0,'abcd','','mid');f.tick(0);f.tick(16);f.tick(32);assert.equal(f.writes.length,1,'16ms rendering frames do not each reveal a character');f.tick(48);assert.equal(f.writes.length,2);
f=fixture();f.ctx.twStart(0,'abcd','','mid');f.changeKey();f.tick(45);assert.equal(f.pending(),0,'switching chat cancels old frames');assert.equal(f.renders(),0,'old chat cannot redraw new chat');
f=fixture();f.ctx.twStart(0,'abcd','','mid');f.hide();assert.equal(f.pending(),0,'background cancels queued reveal');assert.equal(f.renders(),1,'background completes from full saved history');assert.equal(vm.runInContext('__twSettledMid',f.ctx),'mid');
console.log('typewriter elapsed-time, scroll intent, final text, chat/background cancellation: passed');
