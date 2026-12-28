const fs = require("fs"), vm = require("vm"), assert = require("assert");
const src = fs.readFileSync("www/rp/group_host.js", "utf8");
const store = {};
const ctx = { console, Date, Math, JSON, localStorage: {
  getItem:k => Object.prototype.hasOwnProperty.call(store,k) ? store[k] : null,
  setItem:(k,v)=>{ store[k]=String(v); }, removeItem:k=>delete store[k]
}};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(src, ctx);
const H = vm.runInContext("RP_GROUP_HOST", ctx);
const K = "nd_group_run_A_B";
const M = ["甲", "乙", "丙"];
let pass = 0;
function t(name, fn){ fn(); pass++; console.log("ok -", name); }

ctx.RP_GROUP = { isMuted: () => false };

t("默认状态是手动 READY 且一轮一人", ()=>{
  const s = H.ensure(K, "run", M);
  assert.strictEqual(s.scheduler.phase, "READY");
  assert.strictEqual(s.turn.maxSpeakersPerRound, 1);
  assert.strictEqual(s.identity.autoEnabled, false);
});

t("一次输入 eventId 只接纳一次", ()=>{
  const a = H.acceptInput(K, "run", M, {eventId:"e1", mid:"m1", text:"点名甲"});
  const b = H.acceptInput(K, "run", M, {eventId:"e1", mid:"m1", text:"点名甲"});
  assert.strictEqual(a.duplicate, false);
  assert.strictEqual(b.duplicate, true);
  assert.strictEqual(H.read(K).guard.events.filter(e=>e.type === "input").length, 1);
});

t("旧操作在停止后不能提交", ()=>{
  const a = H.begin(K, "run", M, "甲", "m1");
  assert(a.ok);
  H.stop(K, "用户停止");
  const r = H.commitOne(K, a.op, {mid:"a1", speaker:"甲", content:"迟到"}, "甲");
  assert.strictEqual(r.ok, false);
  assert.strictEqual(H.read(K).guard.events.some(e=>e.mid === "a1"), false);
});

t("旧操作过期后不能停止新操作", ()=>{
  H.resume(K);
  const old = H.begin(K, "run", M, "甲", "m-old");
  assert(old.ok);
  H.stop(K, "切换");
  H.resume(K);
  const fresh = H.begin(K, "run", M, "乙", "m-new");
  assert(fresh.ok);
  assert.strictEqual(H.isCurrent(K, old.op), false);
  assert.strictEqual(H.isCurrent(K, fresh.op), true);
});

t("正常提交只记录指定一人", ()=>{
  H.resume(K);
  const a = H.begin(K, "run", M, "乙", "m2");
  const r = H.commitOne(K, a.op, {mid:"b1", speaker:"乙", content:"乙的回复"}, "乙");
  assert.strictEqual(r.ok, true);
  const s = H.read(K);
  assert.strictEqual(s.turn.lastSpeaker, "cast:乙");
  assert.strictEqual(s.guard.events.filter(e=>e.type === "assistant").length, 1);
});

t("禁言和未知角色不能进入主持队列", ()=>{
  ctx.RP_GROUP.isMuted = (run, name) => name === "丙";
  assert.strictEqual(H.setNext ? H.setNext(K, "run", M, "丙").ok : false, false);
  assert.strictEqual(H.setNext(K, "run", M, "不存在").ok, false);
  ctx.RP_GROUP.isMuted = () => false;
});

t("恢复不会自动创建在飞操作", ()=>{
  H.stop(K, "停止");
  const s = H.resume(K);
  assert.strictEqual(s.scheduler.phase, "READY");
  assert.strictEqual(s.scheduler.currentOpId, null);
  assert.strictEqual(s.scheduler.pendingTimer, false);
});

t("回溯按历史裁掉未来输入与提交事件", ()=>{
  const h = [{mid:"m1", role:"user", content:"早"}, {mid:"a1", role:"assistant", content:"早答"}];
  H.acceptInput(K, "run", M, {eventId:"e2", mid:"m1", text:"早"});
  const s = H.reconcile(K, h);
  assert.strictEqual(s.guard.events.some(e=>e.mid === "m1"), true);
  assert.strictEqual(s.guard.events.some(e=>e.mid === "b1"), false);
  assert.strictEqual(s.scheduler.currentOpId, null);
  assert.strictEqual(s.scheduler.phase, "READY");
});

t("回溯会清掉未来输入关联的 op-start", ()=>{
  H.resume(K);
  H.acceptInput(K, "run", M, {eventId:"e-future", mid:"future-mid", text:"未来"});
  const a = H.begin(K, "run", M, "甲", "future-mid");
  assert(a.ok);
  const s = H.reconcile(K, [{mid:"m1", role:"user", content:"早"}]);
  assert.strictEqual(s.guard.events.some(e=>e.type === "op-start" && e.inputMid === "future-mid"), false);
  assert.strictEqual(s.guard.acceptedInputIds.includes("e-future"), false);
});

t("读档恢复不会带回存档后的 in-flight 操作", ()=>{
  H.resume(K);
  const a = H.begin(K, "run", M, "乙", "future-save-mid");
  assert(a.ok);
  const s = H.restore(K, H.snapshot(K, "run", M), [{mid:"m1", role:"user", content:"早"}]);
  assert.strictEqual(s.scheduler.currentOpId, null);
  assert.strictEqual(s.scheduler.phase, "READY");
  assert.strictEqual(s.guard.events.some(e=>e.inputMid === "future-save-mid"), false);
});

const sendSrc = fs.readFileSync('www/rp/chat.js','utf8').match(/async function sendGroupHost\([\s\S]*?\n}/)[0];
function fixture(){
  const db={}, writes=[];
  const f={writes,db,history:[],serial:0,groupKey:()=>K, tagUserMsg:m=>m,
    newMsg:(role,content)=>({role,content,mid:'u'+(++f.serial)}),
    localStorage:{getItem:k=>{if(f.badRead) throw Error(); return db[k]??null;},
      setItem:(k,v)=>{if(f.badWrite) throw Error(); writes.push(k); db[k]=v;}},
    getHist:()=>JSON.parse(db[K]||'[]'),
    saveHist:(k,h)=>{if(f.reject){f.badWrite=true; return {durableSaved:false};}
      f.localStorage.setItem(k,JSON.stringify(h)); return {durableSaved:true};},
    genOneSpeaker:()=>new Promise(resolve=>{f.release=()=>resolve({draft:{mid:'late',content:'reply'}});})};
  f.window=f; vm.createContext(f); vm.runInContext(src+'\nthis.H=RP_GROUP_HOST;\n'+sendSrc,f);
  f.send=(autoContinue=false)=>f.sendGroupHost('run',M,'甲','hello',{history:f.history,eventId:'retry',autoContinue});
  return f;
}
async function check(name,fn){
  try{await fn(); pass++; console.log('ok -',name);}
  catch(e){console.error('FAIL',name,e.message);process.exitCode=1;}
}
(async()=>{
  await check('读异常零写',()=>{
    const f=fixture(); f.H.ensure(K,'run',M); assert.equal(f.writes.length,1);
    f.H.acceptInput(K,'run',M,{eventId:'e'}); f.writes.length=0; f.badRead=true;
    const r=f.H.ensure(K,'run',M); f.badRead=false;
    assert.equal(f.writes.length,0); assert.strictEqual(r.ok,false);
    assert(f.H.acceptInput(K,'run',M,{eventId:'e'}).duplicate);
  });
  await check('损坏留存',()=>{
    const f=fixture(), k=f.H.keyFor(K); f.db[k]='{';
    assert.strictEqual(f.H.acceptInput(K,'run',M,{eventId:'e'}).ok,false); assert.equal(f.db[k],'{');
  });
  for(const reject of [true,false]) await check('切走 stop 拒写='+reject,async()=>{
    const f=fixture(), p=f.send(); f.badWrite=reject;
    const r=f.H.stop(K,'离开'); f.badWrite=false; f.CHAT={runId:'s'}; f.release(); const out=await p;
    assert.equal(f.writes.filter(k=>k===K).length,1); assert(out.aborted); assert.equal(f.H.read(K).turn.turnNo,0);
    if(reject) assert.strictEqual(r.ok,false);
  });
  await check('拒写后新 op',async()=>{
    const f=fixture(), p=f.send(); f.badWrite=true; f.H.stop(K); f.badWrite=false;
    const next=f.H.begin(K,'run',M,'乙','new'); f.release(); assert((await p).aborted); assert(f.H.isCurrent(K,next.op));
  });
  await check('双拒写后重试',async()=>{
    const f=fixture(); f.reject=true; const r=await f.send(); f.reject=f.badWrite=false;
    f.genOneSpeaker=()=>({failed:true}); await f.send();
    assert.deepStrictEqual(f.getHist().map(m=>m.mid),['u1']); assert(r.failed && r.rollbackFailed);
    f.history=[]; f.db[K]='[]'; assert((await f.send()).duplicate);
  });
  await check('拒写后直接提交也失效',()=>{
    const f=fixture(), old=f.H.begin(K,'run',M,'甲','u');
    f.badWrite=true; f.H.stop(K); f.badWrite=false;
    assert(!f.H.isCurrent(K,old.op)); assert(!f.H.commitOne(K,old.op,{mid:'late'},'甲').ok);
  });
  await check('历史成功但确认拒写，重试只修复凭据',async()=>{
    const f=fixture(), save=f.saveHist;
    f.saveHist=(k,h)=>{const result=save(k,h); f.badWrite=true; return result;};
    assert((await f.send()).failed); f.badWrite=false;
    assert((await f.send()).duplicate); assert.equal(f.writes.filter(k=>k===K).length,1);
    f.db[K]='[]'; assert((await f.send()).duplicate);
  });
  await check('未确认且历史边界改变，拒绝重放',async()=>{
    const f=fixture(); f.reject=true; await f.send(); f.reject=f.badWrite=false;
    f.db[K]='[{"mid":"other"}]'; assert.equal((await f.send()).code,'pending-input-conflict');
  });
  await check('自动接话独立去重',async()=>{
    const f=fixture(); f.genOneSpeaker=()=>({failed:true}); await f.send(true);
    assert((await f.send(true)).duplicate); assert.equal(f.history.length,0);
  });
  console.log(`group_host: ${pass} pass`);
})();
