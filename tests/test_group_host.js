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

console.log(`group_host: ${pass} pass`);
