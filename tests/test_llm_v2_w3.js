/* llm-v2 W3：双写镜像 + 启动一致性校验 + alerts 环形缓冲（设计 §2.5/§3.5，测试 §5.2）。
 * 覆盖 R-RES-2（mode=on 每次 save* 后镜像重投影深相等）与 R-ALERT-1（alerts ≤20 条、不含 key/base）。
 * 旧代码红测：LLM_V2_RED=1 node tests/test_llm_v2_w3.js（加载 b88067d 的 llm.js）
 *   ⇒ LLM.v2.save 系列、projection/mirror/check/alerts 均未定义，所有断言精确变红（TypeError）。
 * 夹具沿用 W2 的真实旧键形态（providers/roles/api 三套并存），Key 均为 sk-test-* 假值。 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert"), cp = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const RED = !!process.env.LLM_V2_RED;
const BASE_REV = "b88067d"; /* W2 完成点：W3 API 全部缺失 */
function gitShow(p){ return cp.execSync("git show " + BASE_REV + ":" + p, {cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"]}); }
const SRC_ROLES = fs.readFileSync(path.join(ROOT, "www/rp/llm_roles.js"), "utf8");
const SRC_LLM = RED ? gitShow("www/rp/llm.js") : fs.readFileSync(path.join(ROOT, "www/rp/llm.js"), "utf8");
const SRC_SK = RED ? gitShow("www/rp/securekey.js") : fs.readFileSync(path.join(ROOT, "www/rp/securekey.js"), "utf8");

const J = JSON.stringify, P = o => JSON.parse(J(o));
const A = "https://a.test/v1", B = "https://b.test/v1", C = "https://c.test/v1";
const KA = "sk-test-main-0101", KB = "sk-test-b-0102", KC = "sk-test-c-0103";
const ON = J({mode:"on", by:"user"}), SHADOW = J({mode:"shadow", by:"user"});
const API_FIELDS = ["base", "key", "model", "asstModel", "asstBackup", "imgModel", "imgSrc", "imgBase", "imgKey", "ttsModel", "ttsVoice", "timeoutMs"];
let pass = 0, fail = 0;
function t(name, fn){ try{ fn(); pass++; console.log("ok - " + name); }catch(e){ fail++; console.log("FAIL - " + name + " :: " + String(e && e.message || e).split("\n")[0]); if(process.env.TEST_STACK) console.log(e.stack); } }

function mkBridge(opts){
  opts = opts || {};
  const store = {};
  return {store,
    ndSecretAvailable(){ return true; },
    ndSecretPut(n, v){ store[n] = "ENC(" + v + ")"; return true; },
    ndSecretGet(n){ if(!(n in store)) return null; if(opts.getBroken && n !== "nd_selftest") return "\u0000ND_IO_ERROR"; return store[n].slice(4, -1); },
    ndSecretDel(n){ delete store[n]; return true; },
    ndSecretClear(){ for(const k in store) delete store[k]; return true; }};
}
/* 与 app 一致：Storage.prototype hook 让 securekey 能拦截；bridge=null 时无桥（明文路径） */
function env(seed, opts){
  opts = opts || {};
  function Storage(){}
  Storage.prototype.getItem = function(k){ return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; };
  Storage.prototype.setItem = function(k, v){ this._w.push(k); this._d[k] = String(v); };
  Storage.prototype.removeItem = function(k){ this._w.push(k); delete this._d[k]; };
  Storage.prototype.clear = function(){ this._d = {}; };
  Object.defineProperty(Storage.prototype, "length", {get(){ return Object.keys(this._d).length; }});
  Storage.prototype.key = function(i){ const ks = Object.keys(this._d); return i < ks.length ? ks[i] : null; };
  const ls = new Storage();
  ls._d = Object.assign({}, seed || {}); ls._w = [];
  const win = {console, URL, setTimeout, clearTimeout, Storage, localStorage: ls};
  if(opts.bridge) win.Android = opts.bridge;
  win.window = win;
  vm.createContext(win);
  vm.runInContext(SRC_SK, win);
  vm.runInContext(SRC_ROLES, win);
  vm.runInContext(SRC_LLM, win);
  return {c:win, data:ls._d, writes:ls._w, ls, raw:k => ls._d[k]};
}
/* 干净形态：只有主表单 + 对应 providers/roles.chat，其余用途跟随 ⇒ 启动校验应零告警 */
function cleanSeed(extra){
  return Object.assign({
    nd_api_cfg_v1:J({base:A, key:KA, model:"m1"}),
    nd_llm_providers_v1:J([{id:"p1", name:"P1", base:A, key:KA, models:["m1"]}]),
    nd_llm_roles_v1:J({chat:{pid:"p1", model:"m1"}}),
    nd_llm_v2_mode:ON
  }, extra || {});
}
/* 多用途形态：p2 独立连接 + assist 指向 p2，用于 save* 双写 */
function fullSeed(extra){
  return Object.assign({
    nd_api_cfg_v1:J({base:A, key:KA, model:"m1"}),
    nd_llm_providers_v1:J([{id:"p1", name:"P1", base:A, key:KA, models:["m1"]},
      {id:"p2", name:"P2", base:B, key:KB, models:["m2"]}]),
    nd_llm_roles_v1:J({chat:{pid:"p1", model:"m1"}, assist:{pid:"p2", model:"as"}}),
    nd_llm_v2_mode:ON
  }, extra || {});
}
function bootOn(seed, opts){ const e = env(seed, opts); const r = P(e.c.LLM.v2.boot()); assert.strictEqual(r.ok, true, "boot: " + J(r)); return {e, r, v2: e.c.LLM.v2.state()}; }
function migOf(e){ return P(JSON.parse(e.data.nd_llm_v2_mig)); }
/* R-RES-2 同口径：v2 → projection 与镜像回读/真实落盘逐字段相等 */
function assertMirror(e){
  const L = e.c.LLM.v2, v2 = L.state();
  assert.ok(v2, "v2 state 不可用");
  const p = L.projection(v2), m = L.mirror();
  API_FIELDS.forEach(f => assert.strictEqual(m.api[f], p.api[f], "api." + f));
  assert.deepStrictEqual(P(m.providers), P(p.providers), "providers");
  assert.deepStrictEqual(P(m.roles), P(p.roles), "roles");
  assert.deepStrictEqual(P(m.rp), P(p.rp), "rp");
  assert.strictEqual(m.hb.model, p.hb.model, "hb");
  assert.strictEqual(m.ailog, p.ailog, "ailog");
  assert.strictEqual(m.rev, v2.rev, "__v2rev = rev");
  const raw = JSON.parse(e.c.localStorage.getItem("nd_api_cfg_v1"));
  API_FIELDS.forEach(f => assert.strictEqual(String(raw[f] == null ? "" : raw[f]), String(p.api[f]), "落盘 api." + f));
  assert.strictEqual(raw.__v2rev, v2.rev, "落盘 __v2rev");
  return {p, m, v2};
}
function noSecrets(s){ assert.ok(String(s).indexOf("sk-test") < 0 && String(s).indexOf("https://") < 0, "包含 Key/base: " + s); }

/* ---------- R-RES-2：saveRole 双写 ---------- */
t("R-RES-2 saveRole：assist 换连接 / summary 跟随 chat，镜像重投影深相等、__v2rev 跟 rev", () => {
  const {e, v2} = bootOn(fullSeed());
  const rev0 = v2.rev;
  assert.ok(e.c.LLM.v2.saveRole("assist", {conn:"p2", model:"as2"}));
  let m = assertMirror(e);
  assert.strictEqual(m.v2.rev, rev0 + 1);
  assert.strictEqual(m.p.api.asstModel, "as2");
  assert.strictEqual(m.p.roles.assist.pid, "p2");
  let rl = P(e.c.LLM.resolveLegacy("assist"));
  assert.deepStrictEqual([rl.base, rl.key, rl.model], [B, KB, "as2"]);
  assert.ok(e.c.LLM.v2.saveRole("summary", {conn:null, model:"sm"}));
  m = assertMirror(e);
  assert.strictEqual(m.p.rp.summaryModel, "sm");
  rl = P(e.c.LLM.resolveLegacy("summary"));
  assert.deepStrictEqual([rl.base, rl.key, rl.model], [A, KA, "sm"]); /* 跟随 chat */
  assert.ok(e.c.LLM.v2.saveRole("summary", null));
  m = assertMirror(e);
  assert.strictEqual(m.p.rp.summaryModel, "");
});

/* ---------- R-RES-2：saveChat / saveConn / saveParams / saveBinding ---------- */
t("R-RES-2 saveChat：地址新建连接 / 换已有连接；旧链立即读到同一组值", () => {
  const {e, v2} = bootOn(fullSeed());
  const rev0 = v2.rev;
  const role = P(e.c.LLM.v2.saveChat({base:C, key:KC, model:"cm", name:"新连接"}));
  let m = assertMirror(e);
  assert.strictEqual(m.v2.rev, rev0 + 1);
  assert.ok(role.conn && role.conn !== "p1");
  assert.deepStrictEqual([m.p.api.base, m.p.api.key, m.p.api.model], [C, KC, "cm"]);
  assert.strictEqual(m.m.providers.length, 3);
  let rl = P(e.c.LLM.resolveLegacy("chat"));
  assert.deepStrictEqual([rl.base, rl.key, rl.model], [C, KC, "cm"]);
  assert.ok(e.c.LLM.v2.saveChat({conn:"p2", model:"zm"}));
  m = assertMirror(e);
  assert.deepStrictEqual([m.p.api.base, m.p.api.key, m.p.api.model], [B, KB, "zm"]);
  rl = P(e.c.LLM.resolveLegacy("chat"));
  assert.deepStrictEqual([rl.base, rl.key, rl.model], [B, KB, "zm"]);
});
t("R-RES-2 saveConn/saveParams/saveBinding：新增、留空不改 Key、timeout 取整归零、绑定增删", () => {
  const {e, v2} = bootOn(fullSeed());
  const id = e.c.LLM.v2.saveConn({name:"D", base:C, key:KC, models:["cm"]});
  assert.ok(id);
  let m = assertMirror(e);
  assert.ok(m.m.providers.some(p => p.id === id && p.base === C && p.key === KC));
  assert.ok(e.c.LLM.v2.saveConn({id:id, name:"D2", base:C, key:"", models:["cm", "cz"]}));
  m = assertMirror(e);
  const d = m.m.providers.filter(p => p.id === id)[0];
  assert.strictEqual(d.key, KC, "留空保存改了 Key（R-UI-2）");
  assert.deepStrictEqual(P(d.models), ["cm", "cz"]);
  assert.ok(e.c.LLM.v2.saveParams({timeoutMs:2345.9}));
  assert.strictEqual(assertMirror(e).p.api.timeoutMs, 2345);
  assert.ok(e.c.LLM.v2.saveParams({timeoutMs:-1}));
  assert.strictEqual(assertMirror(e).p.api.timeoutMs, 0);
  assert.ok(e.c.LLM.v2.saveBinding("c9", {profile:"P"}));
  assert.deepStrictEqual(P(e.c.LLM.v2.state().bindings.chat.c9), {profile:"P"});
  assertMirror(e);
  assert.ok(e.c.LLM.v2.saveBinding("c9", null));
  assert.strictEqual(e.c.LLM.v2.state().bindings.chat.c9, undefined);
  assertMirror(e);
});

/* ---------- R-RES-2：加密桥下镜像仍可重投影，落盘无明文 ---------- */
t("R-RES-2 加密桥：镜像含 __nd_sec 且落盘无明文，重投影（注回 Key 后）深相等", () => {
  const {e} = bootOn(fullSeed(), {bridge:mkBridge()});
  assert.strictEqual(e.c.RP_SECURE.enabled(), true);
  assert.ok(e.c.LLM.v2.saveRole("assist", {conn:"p2", model:"as2"}));
  const m = assertMirror(e); /* 读路径经 securekey 注回 */
  assert.strictEqual(m.p.api.key, KA);
  ["nd_api_cfg_v1", "nd_llm_providers_v1", "nd_llm_v2"].forEach(k => {
    assert.ok(e.data[k].indexOf(KA) < 0 && e.data[k].indexOf(KB) < 0, "明文落盘于 " + k);
  });
  assert.ok(e.data.nd_api_cfg_v1.indexOf("__nd_sec") >= 0);
});

/* ---------- 模式闸门 + shadow diffs 可见 ---------- */
t("模式闸门：默认 legacy 时 save* 一律 false 且不写任何 nd_llm_v2/镜像；构建默认仍 legacy", () => {
  const seed = fullSeed(); delete seed.nd_llm_v2_mode;
  const e = env(seed);
  assert.strictEqual(e.c.LLM.v2.DEFAULT_MODE, "legacy");
  assert.strictEqual(e.c.LLM.v2.mode(), "legacy");
  const before = [e.data.nd_api_cfg_v1, e.data.nd_llm_providers_v1, e.data.nd_llm_roles_v1];
  ["saveRole", "saveChat", "saveConn", "saveParams", "saveBinding"].forEach(fn => {
    const args = fn === "saveRole" ? ["assist", {conn:"p2", model:"x"}] : fn === "saveChat" ? [{conn:"p1", model:"x"}]
      : fn === "saveConn" ? [{base:"https://z.test/v1", key:"k"}] : fn === "saveParams" ? [{timeoutMs:1}] : ["c1", {profile:"P"}];
    assert.strictEqual(e.c.LLM.v2[fn].apply(null, args), false, fn + " 在 legacy 下应拒绝");
  });
  assert.deepStrictEqual([e.data.nd_api_cfg_v1, e.data.nd_llm_providers_v1, e.data.nd_llm_roles_v1], before);
  assert.ok(!e.writes.some(k => /^nd_llm_v2/.test(k)), "legacy 写了 nd_llm_v2*");
  assert.deepStrictEqual(P(e.c.LLM.v2.boot()), {ok:true, mode:"legacy", step:"skip"});
});
t("shadow：不落盘 v2，只写 diffs 计数；LLM.v2.shadow() 可读（伸手可及的闸门数据）", () => {
  const seed = fullSeed(); seed.nd_llm_v2_mode = SHADOW;
  const e = env(seed);
  const r = P(e.c.LLM.v2.boot({now:1234}));
  assert.deepStrictEqual([r.ok, r.mode, r.step], [true, "shadow", "shadow"]);
  assert.strictEqual(typeof r.diffs, "number");
  const sh = P(e.c.LLM.v2.shadow());
  assert.strictEqual(sh.at, 1234);
  assert.strictEqual(sh.diffs, r.diffs);
  assert.ok("sample" in sh);
  assert.strictEqual(e.data.nd_llm_v2, undefined);
  assert.strictEqual(e.c.LLM.v2.saveRole("assist", {conn:"p2", model:"x"}), false);
  assert.strictEqual(e.data.nd_llm_v2, undefined);
});

/* ---------- R-ALERT-1：环形缓冲 20 条 + 不含 key/base ---------- */
t("R-ALERT-1：alerts 环形缓冲最多 20 条，条目只含 {at,kind,role}，旧脏条目也被净化", () => {
  const {e, v2} = bootOn(cleanSeed());
  const dirty = [];
  for(let i = 0; i < 25; i++) dirty.push({at:1000 + i, kind:"old-" + i, role:"chat", key:"sk-test-leak", base:C});
  e.c.localStorage.setItem("nd_llm_v2_mig", J({step:"done", alerts:dirty, okBoots:3}));
  const v2m = P(v2);
  v2m.roles.chat = {conn:"gone", model:"m1"}; /* 悬空引用 ⇒ 产生 dangling 告警 */
  v2m.roles.assist = {conn:"gone2", model:"x"};
  ["c1", "c2"].forEach(id => v2m.bindings.chat[id] = {profile:"NOPE"});
  e.c.localStorage.setItem("nd_llm_v2", J(v2m));
  const list = P(e.c.LLM.v2.check({now:2000}));
  assert.ok(list.length > 0);
  const al = P(e.c.LLM.v2.alerts());
  assert.strictEqual(al.length, e.c.LLM.v2.ALERT_MAX);
  assert.strictEqual(al.length, 20);
  al.forEach(a => {
    assert.deepStrictEqual(Object.keys(a).sort(), ["at", "kind", "role"], "条目字段: " + J(a));
    assert.strictEqual(typeof a.at, "number");
    assert.strictEqual(typeof a.kind, "string");
    assert.strictEqual(typeof a.role, "string");
  });
  assert.ok(al.some(a => a.kind === "dangling-conn"));
  noSecrets(J(al));
});
t("R-ALERT-1 okBoots：零告警的启动计数 +1；一旦有告警立刻归零", () => {
  const {e, v2} = bootOn(cleanSeed(), {now:500});
  let mig = migOf(e);
  assert.deepStrictEqual(P(mig.alerts), [], "干净启动不应有告警: " + J(mig.alerts));
  assert.ok(mig.okBoots >= 1);
  const n0 = mig.okBoots;
  assert.strictEqual(P(e.c.LLM.v2.check({now:600})).length, 0);
  assert.strictEqual(migOf(e).okBoots, n0 + 1);
  const v2m = P(v2);
  v2m.roles.chat = {conn:"gone", model:"m1"};
  e.c.localStorage.setItem("nd_llm_v2", J(v2m));
  assert.ok(P(e.c.LLM.v2.check({now:700})).length > 0);
  assert.strictEqual(migOf(e).okBoots, 0);
  assert.strictEqual(P(e.c.LLM.v2.boot({now:800})).ok, true); /* 下次启动再校验，仍归零 */
  assert.strictEqual(migOf(e).okBoots, 0);
});

console.log(pass + " passed, " + fail + " failed" + (RED ? " (RED mode: " + BASE_REV + ")" : ""));
process.exit(fail ? 1 : 0);
