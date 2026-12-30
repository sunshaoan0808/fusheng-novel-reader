/* heartbeat 投递（2026-12-12）：主动消息必须写回它原本那段会话，
 * 不能只看当前 CHAT；当前会话不在目标上时不抢渲。
 * 覆盖：目标键落历史、proactive/hbType/studyEntry 字段、错会话不 render、need=false 不投递。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkStore() {
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length() { return Object.keys(m).length; }
  };
}
const hist = { orig: [{ role: "user", content: "我出门了", ts: 1 }] };
let currentKey = "other";
let rendered = 0;
const store = mkStore();
const ctx = {
  console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout() {},
  localStorage: store, getHist: k => (hist[k] || []).slice(),
  saveHist: (k, h) => { hist[k] = h; },
  chatHistKey: () => currentKey,
  renderChat: () => { rendered++; },
  rpToast: () => {},
  document: { body: { classList: { remove(){} }, appendChild(){} }, addEventListener() {},
    getElementById: () => null, querySelector: () => null, createElement: () => ({}) },
  navigator: { userAgent: "node" }
};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx, { filename: "rp/escutil.js" });
vm.runInContext(fs.readFileSync(WWW + "/js/app_chat_settings.js", "utf8"), ctx, { filename: "js/app_chat_settings.js" });

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; }
  catch (e) { fail++; console.log("FAIL:", name, "—", e.message); }
};

t("hbDeliver：投递到目标会话，带 proactive/类型/同修入口", () => {
  const ok = vm.runInContext(`hbDeliver({key:"orig",name:"林黛玉"},{ok:true,need:true,message:"桥头风大，我等你。",type:"promise",die:6,study:{due:2,unfinished:null,habit:null}})`, ctx);
  assert.equal(ok, true);
  const h = hist.orig;
  const m = h[h.length - 1];
  assert.equal(m.role, "assistant");
  assert.equal(m.content, "桥头风大，我等你。");
  assert.equal(m.proactive, true);
  assert.equal(m.hbType, "promise");
  assert.equal(m.hbDie, 6);
  assert(m.studyEntry && m.studyEntry.due === 2);
  assert.equal(rendered, 0, "当前不在目标会话，不抢渲");
});

t("hbDeliver：当前就在目标会话时重渲一次", () => {
  currentKey = "orig";
  rendered = 0;
  const ok = vm.runInContext(`hbDeliver({key:"orig",name:"林黛玉"},{ok:true,need:true,message:"雨停了。",type:"greeting",die:4})`, ctx);
  assert.equal(ok, true);
  assert.equal(rendered, 1);
});

t("hbDeliver：need=false / 空消息不写历史", () => {
  const before = hist.orig.length;
  const ok = vm.runInContext(`hbDeliver({key:"orig",name:"林黛玉"},{ok:true,need:false,message:""})`, ctx);
  assert.equal(ok, false);
  assert.equal(hist.orig.length, before);
});

t("重复投递防抖：同一句主动消息 60 秒内只落一次", () => {
  const before = hist.orig.length;
  const ok = vm.runInContext(`hbDeliver({key:"orig",name:"林黛玉"},{ok:true,need:true,message:"雨停了。",type:"greeting",die:4})`, ctx);
  assert.equal(ok, false);
  assert.equal(hist.orig.length, before);
});

t("hbDeliver：目标历史读失败不写不 ack，恢复后保留旧消息且重放不增行", () => {
  const target = "nd_chat_1_A", other = "nd_chat_1_B";
  const old = '[{"role":"user","content":"old","mid":"old-1"}]';
  store.setItem(target, old);
  store.setItem(other, "[]");
  const writes = [], acks = [];
  let failRead = true;
  const c = {...ctx, chatHistKey: () => other,
    ND_STUDY: {ackReminder: id => acks.push(id)},
    localStorage: {...store,
      getItem(k) {
        if(k === target && failRead){ failRead = false; throw new Error("read denied"); }
        return store.getItem(k);
      },
      setItem(k, v) { writes.push(k); store.setItem(k, v); }
    }};
  c.window = c; c.globalThis = c;
  vm.createContext(c);
  const core = fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8");
  vm.runInContext(core.slice(core.indexOf("const getHist ="), core.indexOf("let CHAT =")), c);
  const settings = fs.readFileSync(WWW + "/js/app_chat_settings.js", "utf8");
  vm.runInContext(settings.slice(settings.indexOf("function hbDeliver("), settings.indexOf("window.hbDeliver =")), c);
  const deliver = () => c.hbDeliver({key:target}, {ok:true, need:true, message:"new", reminderId:"r"});
  assert.equal(deliver(), false);
  assert.deepStrictEqual(writes, []);
  assert.deepStrictEqual(acks, []);
  assert.equal(store.getItem(target), old);
  assert.equal(store.getItem(other), "[]");
  assert.equal(deliver(), true);
  assert.deepStrictEqual(JSON.parse(store.getItem(target)).map(m => m.content), ["old", "new"]);
  assert.deepStrictEqual(acks, ["r"]);
  assert.deepStrictEqual(writes, [target]);
  assert.equal(deliver(), true);
  assert.equal(JSON.parse(store.getItem(target)).length, 2);
  assert.equal(store.getItem(other), "[]");
});

console.log(`heartbeat_delivery: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
