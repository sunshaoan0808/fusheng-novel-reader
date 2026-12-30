const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const src = f => fs.readFileSync(path.join(__dirname, '../www', f), 'utf8');
const app = src('app.js');
const ws = 'nd_travws_A', hk = 'nd_travchat_A';
const deferred = ()=>{ let resolve, reject; const promise = new Promise((a,b)=>{resolve=a; reject=b;}); return {promise,resolve,reject}; };

for(const fault of ['user spoke','switched','switched back','history key','history read','world read','history denied','superseded offline','stale warmup','offline','normal']){
  test(`traverse opening: ${fault}`, async ()=>{
    let nav = 0, historyKey = hk, wait, stateReadError = false, historyReadError = false;
    const history = new Map(), writes = [], gen = [], notices = [];
    const data = new Map([['nd_trav_A',JSON.stringify({id:'A',mode:'soul'})]]);
    const warm = deferred();
    const log = {insertAdjacentHTML(){ const node = {remove(){if(wait===node) wait = null;}}; wait = node; }};
    const localStorage = {
      getItem(k){ if(k === ws && stateReadError) throw Error('world unavailable'); return data.get(k) ?? null; },
      setItem(k,v){ data.set(k,v); writes.push(k); }
    };
    const noop = ()=>{};
    const c = vm.createContext({window:{}, CHAT:{mode:'traverse',travId:'A'}, NAV:'chat', STREAMING:false,
      console:{warn(){}}, localStorage, view:{set innerHTML(v){wait=null;}}, document:{body:{classList:{add:noop,remove:noop}},
        getElementById:id=>id==='chatlog'?log:id==='travOpenWait'?wait:null},
      __navToken:()=>nav, __navStale:n=>nav!==n, travPlayerName:()=>'', warmFonts:async()=>{}, warmWallpaper:async()=>{},
      warmGlobalWall:async()=>{}, warmChatMedia:async()=>{}, chatBgHTML:noop, esc:noop, icon:noop, chatbarInner:noop,
      mountChatModelEntry:noop, attachHeadHide:noop, renderChat:noop, renderWsBar:noop, paintChatBg:noop,
      chatHistKey:()=>historyKey, readChatHistWithWarmup:()=>fault==='stale warmup'?warm.promise:{ok:true,history:[]},
      getHist:k=>{ if(historyReadError) throw Error('history unavailable'); return history.get(k)||[]; },
      saveHist:(k,h)=>{ writes.push(k); if(fault==='history denied') return {durableSaved:false}; history.set(k,h); return {durableSaved:true}; },
      getRpCfg:()=>({}), resolveStPreset:noop, rpToast:m=>notices.push(m)});
    vm.runInContext(src('rp/traverse.js'),c);
    vm.runInContext('globalThis.traverse = RP_TRAVERSE; RP_TRAVERSE.offlineOpening = ()=>"offline";',c);
    c.traverse.genOpening = ()=>{ const req = deferred(); gen.push(req); return req.promise; };
    vm.runInContext(app.slice(app.indexOf('async function showTraverseChat('),app.indexOf('function renderWsBar(')),c);
    const old = c.showTraverseChat({});
    const tick = ()=>new Promise(setImmediate);
    await tick();
    c.traverse.saveState('A',{loc:'NEW'});
    writes.length = 0;
    if(fault==='stale warmup'){
      nav++; c.CHAT.travId='B'; warm.resolve({ok:true,history:[]});
      await tick();
      for(const req of gen) req.resolve('late<ws>{"loc":"OLD"}</ws>');
      await old;
      assert.equal(gen.length,0);
      assert.deepEqual(writes,[]);
      return;
    }
    assert.equal(gen.length,1);
    if(fault==='user spoke') history.set(hk,[{role:'user'}]);
    if(fault==='switched'){nav++; c.CHAT.travId='B';}
    if(fault==='switched back'){nav+=2;}
    if(fault==='history key') historyKey = 'nd_travchat_B';
    if(fault==='history read') historyReadError = true;
    if(fault==='world read') stateReadError = true;
    let newer;
    if(fault==='superseded offline'){
      newer = c.showTraverseChat({}); await tick();
      assert.equal(gen.length,2);
    }
    const placeholder = wait;
    if(fault==='superseded offline' || fault==='offline') gen[0].reject(Error('network'));
    else gen[0].resolve('opening<ws>{"loc":"OLD"}</ws>');
    await old;
    if(newer){
      assert.equal(wait,placeholder);
      assert.deepEqual(writes,[]);
      gen[1].resolve('new opening<ws>{"loc":"NEWER"}</ws>');
      await newer;
    }
    if(fault==='normal' || newer){
      assert.deepEqual([...writes].sort(),[hk,ws].sort());
      assert.equal(history.get(hk).length,1);
      assert.equal(JSON.parse(data.get(ws)).loc,newer?'NEWER':'OLD');
    }else if(fault==='offline'){
      assert.deepEqual(writes,[hk]); assert.equal(history.get(hk)[0].content,'offline');
    }else{
      assert.deepEqual(writes,fault==='history denied'?[hk]:[]);
      assert.equal(JSON.parse(data.get(ws)).loc,'NEW');
      assert.equal(history.get(hk)?.[0]?.role,fault==='user spoke'?'user':undefined);
    }
  });
}
