'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('assert');
let frames=new Map(), timers=new Map(), next=1, systemReduce=false;
const docListeners={};
const ctx={console,document:{documentElement:{getAttribute:()=>null},activeElement:null,body:{appendChild:e=>{e.isConnected=true;}},querySelector:()=>null,addEventListener:(n,f)=>{docListeners[n]=f;},removeEventListener:(n,f)=>{if(docListeners[n]===f)delete docListeners[n];}},
requestAnimationFrame:f=>{const id=next++;frames.set(id,f);return id;},cancelAnimationFrame:id=>frames.delete(id),setTimeout:(f,ms)=>{const id=next++;timers.set(id,{f,ms});return id;},clearTimeout:id=>timers.delete(id),getComputedStyle:()=>({transitionDuration:'0.081s',transitionDelay:'0.01s'}),matchMedia:()=>({get matches(){return systemReduce;},addEventListener:(n,f)=>{ctx.reduceChanged=f;}})};
ctx.window=ctx;vm.createContext(ctx);vm.runInContext(fs.readFileSync('www/rp/motion.js','utf8'),ctx);
function node(){const classes=new Set(),listeners={};return {isConnected:true,style:{},classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x)},querySelector:()=>null,querySelectorAll:()=>[],removeAttribute(){},addEventListener:(n,f)=>{listeners[n]=f;},removeEventListener:n=>delete listeners[n],remove(){this.isConnected=false;},fire(target,propertyName='opacity'){if(listeners.transitionend)listeners.transitionend({target,propertyName});}};}
const frame=()=>{const batch=[...frames.values()];frames.clear();batch.forEach(f=>f(0));};
let el=node();ctx.openAnimated(el);assert(!el.classList.contains('on'));frame();assert(!el.classList.contains('on'));frame();assert(el.classList.contains('on'));
el=node();ctx.openAnimated(el,'show');frame();ctx.closeAnimated(el,'show');frame();assert(!el.classList.contains('show'));assert(el.inert,'invisible elements cannot receive focus');
el=node();ctx.mountModal(el);ctx.unmountModal(el);frame();frame();assert(!el.classList.contains('on'),'close before pending open cannot revive');assert(el.isConnected);assert.equal([...timers.values()].at(-1).ms,141,'fallback includes actual 81ms + 10ms delay + 50ms slack');
el.fire(node());assert(el.isConnected,'child transition cannot finish parent');el.fire(el,'transform');assert(el.isConnected,'only opacity lifecycle owns removal');el.fire(el);assert(!el.isConnected);
el=node();ctx.mountModal(el);frame();frame();ctx.unmountModal(el,true);const stale=[...timers.values()].at(-1).f;ctx.mountModal(el);frame();frame();stale();assert(el.isConnected && el.classList.contains('on'),'reverse opening cancels old removal');ctx.unmountModal(el,true);[...timers.values()].at(-1).f();assert.equal(el.style.visibility,'hidden');assert(el.isConnected);
systemReduce=true;el=node();ctx.mountModal(el);assert(el.classList.contains('on'));ctx.unmountModal(el);assert(!el.isConnected,'reduce closes immediately');
systemReduce=false;ctx.getComputedStyle=()=>({transitionDuration:'0s',transitionDelay:'0s'});el=node();ctx.mountModal(el);ctx.unmountModal(el);assert(!el.isConnected,'zero duration does not await transitionend');
ctx.getComputedStyle=()=>({transitionDuration:'0.081s',transitionDelay:'0s'});el=node();ctx.mountModal(el);frame();frame();ctx.unmountModal(el);systemReduce=true;ctx.reduceChanged();assert(!el.isConnected,'system changes finish active exit immediately');
console.log('animation lifecycle cancellation, reversal, timing, reduce: passed');
