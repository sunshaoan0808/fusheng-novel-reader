/* llm-v2 W1：nd_llm_v2 结构 / resolveV2 纯函数 / 不变式 I1 / mode 默认 legacy（R-RES-1）/ securekey 加密 v2 + rawGet。
 * 旧代码红测：LLM_V2_RED=1 node tests/test_llm_v2_w1.js（加载 a7bb975 的 llm.js、securekey.js）。
 *   预期红：T1–T9（LLM.v2 未定义 → TypeError）；S1/S2/S4/S5/S7（nd_llm_v2 未受保护、明文落盘）；S3（RP_SECURE.rawGet 不存在）。
 *   预期绿：T10/T11（R-RES-1 新旧同源）、S6。
 * 夹具 Key 均为 sk-test-* 假值。 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert"), cp = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const RED = !!process.env.LLM_V2_RED;
const BASE_REV = "a7bb975";
function gitShow(p){ return cp.execSync("git show " + BASE_REV + ":" + p, {cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"]}); }
const SRC_ROLES = fs.readFileSync(path.join(ROOT, "www/rp/llm_roles.js"), "utf8");
const SRC_LLM = RED ? gitShow("www/rp/llm.js") : fs.readFileSync(path.join(ROOT, "www/rp/llm.js"), "utf8");
const SRC_SK = RED ? gitShow("www/rp/securekey.js") : fs.readFileSync(path.join(ROOT, "www/rp/securekey.js"), "utf8");
let OLD_LLM = null; try{ OLD_LLM = gitShow("www/rp/llm.js"); }catch(e){ OLD_LLM = null; }

const J = JSON.stringify, P = o => JSON.parse(JSON.stringify(o));
const KA = "sk-test-main-0001", KD = "sk-test-dist-0002";
const A = "https://a.test/v1", D = "https://d.test/v1", I = "https://i.test/v1";
const ROLES = ["chat", "distill", "image", "tts", "assist", "assistBackup", "summary", "director", "ppa", "heartbeat", "diag"];
let pass = 0, fail = 0;
function t(name, fn){ try{ fn(); pass++; console.log("ok - " + name); }catch(e){ fail++; console.log("FAIL - " + name + " :: " + String(e && e.message || e).split("\n")[0]); } }

function env(seed, src){
  const data = Object.assign({}, seed || {});
  const writes = [];
  const ls = {
    getItem: k => Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null,
    setItem: (k, v) => { writes.push(k); data[k] = String(v); },
    removeItem: k => { writes.push(k); delete data[k]; },
    key: i => { const ks = Object.keys(data); return i < ks.length ? ks[i] : null; },
    get length(){ return Object.keys(data).length; }
  };
  const c = {console, URL, setTimeout, clearTimeout, localStorage: ls, document: {getElementById: () => null}};
  c.window = c; vm.createContext(c);
  vm.runInContext(SRC_ROLES, c); vm.runInContext(src || SRC_LLM, c);
  return {c, data, writes};
}
function fx(){
  return {v:2, schema:1, rev:1, updatedAt:0,
    conns:[{id:"c_main", name:"主", base:A, key:KA, models:["m1"], modelsAt:0, kind:"openai"},
           {id:"c_img", name:"配图", base:I, key:"", models:[], modelsAt:0, kind:"openai"},
           {id:"c_dis", name:"小说整理", base:D, key:KD, models:[], modelsAt:0, kind:"openai"}],
    roles:{chat:{conn:"c_main", model:"m1"}, assist:{conn:null, model:"asst"}, assistBackup:null, summary:{conn:"c_dis", model:"sum"},
           director:null, ppa:null, heartbeat:null, diag:{conn:null, model:"dg"}, distill:{conn:"c_dis", model:"dm"},
           image:{conn:"pollinations", model:"flux"}, tts:{conn:"system", model:"", voice:"v1"}},
    params:{timeoutMs:0},
    bindings:{chat:{chat1:{conn:"c_dis", model:"x"}, chat2:{profile:"P"}, chat3:{profile:"NOPE"}}, soulDefault:{profile:"P"}},
    profiles:{P:{conn:"c_main", model:"pm", incomplete:false}, Q:{conn:null, model:"qm", incomplete:false}},
    migratedFrom:{at:0, appVer:"", srcHash:{}, notes:[]}};
}
function pick(r, keys){ const o = {}; keys.forEach(k => o[k] = r[k]); return o; }

/* ---------- LLM.v2 ---------- */
t("T1 LLM.v2 命名空间导出、构建默认 legacy、用途表与 LLM_ROLES 一致", () => {
  const {c} = env();
  const v2 = c.LLM.v2;
  assert.strictEqual(v2.DEFAULT_MODE, "legacy");
  assert.strictEqual(v2.mode(), "legacy");
  assert.strictEqual(v2.KEY, "nd_llm_v2");
  assert.deepStrictEqual(P(v2.ROLES), P(c.LLM_ROLES.ROLES));
  assert.deepStrictEqual(P(v2.MODES), ["legacy", "shadow", "on"]);
  assert.strictEqual(typeof c.LLM.resolveLegacy, "function");
});
t("T2 validate：合法夹具/空 v2 通过；坏结构拒绝；normBase 规则", () => {
  const v2 = env().c.LLM.v2;
  assert.ok(v2.validate(fx()).ok);
  assert.ok(v2.validate(v2.empty()).ok);
  const bad = [
    Object.assign(fx(), {v:1}), Object.assign(fx(), {schema:2}), Object.assign(fx(), {schema:1.5}),
    Object.assign(fx(), {conns:"x"}), Object.assign(fx(), {roles:null}), null, [], "{"
  ];
  const dup = fx(); dup.conns.push({id:"c_main", base:"z", key:""}); bad.push(dup);
  const special = fx(); special.conns.push({id:"system", base:"z", key:""}); bad.push(special);
  const rv = fx(); rv.roles.summary = 5; bad.push(rv);
  const rc = fx(); rc.roles.summary = {conn:7, model:"m"}; bad.push(rc);
  const nokey = fx(); delete nokey.conns[0].key; bad.push(nokey);
  bad.forEach((b, i) => assert.ok(!v2.validate(b).ok, "bad#" + i));
  assert.ok(P(v2.validate(Object.assign(fx(), {schema:2}))).errors.includes("schema-newer"));
  const dang = fx(); dang.roles.summary = {conn:"gone", model:"m"};
  const vr = P(v2.validate(dang));
  assert.ok(vr.ok); assert.deepStrictEqual(vr.warnings, ["dangling-role:summary"]);
  assert.strictEqual(v2.normBase("  HTTPS://API.X.com/V1/ "), "https://api.x.com/V1");
  assert.strictEqual(v2.normBase("https://a.test/custom/v2//"), "https://a.test/custom/v2");
});
t("T3 resolveV2：手写 v2 → 11 用途逐一正确（三态 + 特殊值 + voice）", () => {
  const v2 = env().c.LLM.v2;
  const F = (base, key, model, connId, follow) => ({base, key, model, connId, follow});
  const exp = {
    chat: F(A, KA, "m1", "c_main", false), assist: F(A, KA, "asst", "c_main", false),
    assistBackup: F(A, KA, "m1", "c_main", true), summary: F(D, KD, "sum", "c_dis", false),
    director: F(A, KA, "m1", "c_main", true), ppa: F(A, KA, "m1", "c_main", true), heartbeat: F(A, KA, "m1", "c_main", true),
    diag: F(A, KA, "dg", "c_main", false), distill: F(D, KD, "dm", "c_dis", false),
    image: F("", "", "flux", "pollinations", false), tts: F("", "", "", "system", false)
  };
  ROLES.forEach(role => {
    const r = P(v2.resolve(fx(), role));
    assert.deepStrictEqual(pick(r, ["base", "key", "model", "connId", "follow"]), exp[role], role);
    assert.strictEqual(r.source, "v2"); assert.strictEqual(r.role, role);
  });
  assert.strictEqual(v2.resolve(fx(), "tts").voice, "v1");
  assert.strictEqual(v2.resolve(fx()).role, "chat");
});
t("T4 连接存在但 Key 空：返回本连接 base + 空 key，不借主 Key", () => {
  const v2 = env().c.LLM.v2, s = fx();
  s.roles.image = {conn:"c_img", model:"im"};
  const r = v2.resolve(s, "image");
  assert.strictEqual(r.base, I); assert.strictEqual(r.key, ""); assert.strictEqual(r.model, "im");
});
t("T5 悬空连接 / 空 chat：跟随对话并留 notes，不抛错", () => {
  const v2 = env().c.LLM.v2, s = fx();
  s.roles.summary = {conn:"gone", model:"m"};
  const r = P(v2.resolve(s, "summary"));
  assert.strictEqual(r.base, A); assert.strictEqual(r.key, KA); assert.strictEqual(r.follow, true);
  assert.ok(r.notes.includes("dangling-conn:summary"));
  const e = P(v2.resolve(v2.empty(), "distill"));
  assert.deepStrictEqual(pick(e, ["base", "key", "model", "follow"]), {base:"", key:"", model:"", follow:true});
});
t("T6 ctx：chatId/档案/soulDefault/旧形态兼容与优先级 soul > chat > role", () => {
  const v2 = env().c.LLM.v2;
  const R = (role, ctx) => pick(P(v2.resolve(fx(), role, ctx)), ["base", "key", "model"]);
  const T = (base, key, model) => ({base, key, model});
  assert.deepStrictEqual(R("chat", {chatId:"chat1"}), T(D, KD, "x"));
  assert.deepStrictEqual(R("chat", {chatId:"chat2"}), T(A, KA, "pm"));
  assert.deepStrictEqual(R("chat", {chatId:"chat3"}), T(A, KA, "m1"));
  assert.deepStrictEqual(R("chat", {chatId:"nobody"}), T(A, KA, "m1"));
  assert.deepStrictEqual(R("chat", {soulProfile:"Q"}), T(A, KA, "qm"));
  assert.deepStrictEqual(R("chat", {soulProfile:"NOPE"}), T(A, KA, "pm"));
  assert.deepStrictEqual(R("chat", {chatId:"chat1", soulProfile:"P"}), T(A, KA, "pm"));
  assert.deepStrictEqual(R("chat", {chatId:"chat1", soulProfile:"Q"}), T(D, KD, "qm"));
  assert.deepStrictEqual(R("distill", {soulProfile:"Q"}), T(D, KD, "qm"));
  assert.deepStrictEqual(R("chat", {soul:"Q"}), T(A, KA, "qm"));
  assert.deepStrictEqual(R("chat", {profile:"Q"}), T(A, KA, "qm"));
  assert.deepStrictEqual(R("chat", {chat:"P"}), T(A, KA, "pm"));
  const cu = P(v2.resolve(fx(), "chat", {chat:{base:"z", key:"Z", model:"zm"}}));
  assert.deepStrictEqual(pick(cu, ["base", "key", "model", "source"]), {base:"z", key:"Z", model:"zm", source:"custom"});
  assert.deepStrictEqual(R("chat", {chat:{model:"only", key:"orphan"}}), T(A, KA, "only"));
  assert.ok(P(v2.resolve(fx(), "chat", {chatId:"chat3"})).notes.includes("missing-profile:chat"));
});
t("T7 I2 纯函数：resolveV2/verifyI1/validate 不写存储、不改入参", () => {
  const {c, writes} = env();
  const v2 = c.LLM.v2, s = fx(), before = J(s);
  writes.length = 0;
  const ctxs = [undefined, {}, {chatId:"chat1"}, {chatId:"chat2", soulProfile:"NOPE"}, {soul:"Q"}, {chat:{base:"z", key:"Z"}}];
  ROLES.forEach(role => ctxs.forEach(x => v2.resolve(s, role, x)));
  v2.verifyI1(s); v2.validate(s);
  assert.strictEqual(writes.length, 0);
  assert.strictEqual(J(s), before);
});
t("T8 不变式 I1：夹具 66 组全过；跨连接拼字段判违例；违例记录不含 Key/base", () => {
  const v2 = env().c.LLM.v2;
  const res = P(v2.verifyI1(fx()));
  assert.strictEqual(res.ok, true); assert.strictEqual(res.checked, 66);
  const s = fx();
  assert.strictEqual(v2.checkI1(s, {base:A, key:KD}), false);
  assert.strictEqual(v2.checkI1(s, {base:A, key:""}), false);
  assert.strictEqual(v2.checkI1(s, {base:"", key:""}), true);
  assert.strictEqual(v2.checkI1(s, {base:I, key:""}), true);
  assert.strictEqual(v2.checkI1(s, null), false);
  const bad = P(v2.verifyI1(s, (st, role) => role === "summary" ? {base:A, key:KD} : v2.resolve(st, role)));
  assert.strictEqual(bad.ok, false);
  assert.ok(bad.violations.length === 6 && bad.violations.every(v => v.role === "summary"));
  const txt = J(bad.violations);
  assert.ok(txt.indexOf("sk-test") < 0 && txt.indexOf("https") < 0);
});
t("T9 模式门：默认/auto/shadow 走 legacy；仅 user on + 合法 v2 走 v2；坏/更新 schema 回 legacy 且不写 v2", () => {
  const legacy = {nd_api_cfg_v1:J({base:"https://legacy.test", key:"sk-test-legacy-0005", model:"lm", imgSrc:"api"}), nd_llm_v2:J(fx())};
  let e = env(legacy);
  assert.strictEqual(e.c.LLM.v2.mode(), "legacy");
  assert.strictEqual(e.c.LLM.resolve("chat").base, "https://legacy.test");
  assert.notStrictEqual(e.c.LLM.resolve("chat").source, "v2");
  for(const m of [{mode:"on", by:"auto"}, {mode:"shadow", by:"user"}, {mode:"bogus", by:"user"}, "on"]){
    e = env(Object.assign({}, legacy, {nd_llm_v2_mode:J(m)}));
    assert.strictEqual(e.c.LLM.resolve("chat").base, "https://legacy.test", J(m));
  }
  e = env(Object.assign({}, legacy, {nd_llm_v2_mode:J({mode:"on", by:"user"})}));
  assert.strictEqual(e.c.LLM.v2.mode(), "on");
  const r = e.c.LLM.resolve("chat");
  assert.strictEqual(r.base, A); assert.strictEqual(r.source, "v2");
  const cfg = e.c.LLM.config();
  assert.strictEqual(cfg.base, A); assert.strictEqual(cfg.imgSrc, "api");
  for(const broken of ["{bad", J(Object.assign(fx(), {schema:2})), J(Object.assign(fx(), {v:3}))]){
    e = env(Object.assign({}, legacy, {nd_llm_v2_mode:J({mode:"on", by:"user"}), nd_llm_v2:broken}));
    assert.strictEqual(e.c.LLM.resolve("chat").base, "https://legacy.test");
    assert.strictEqual(e.data.nd_llm_v2, broken);
    assert.ok(!e.writes.some(k => /^nd_llm_v2/.test(k)));
  }
});

/* ---------- R-RES-1：mode=legacy 时与 a7bb975 逐字节一致 ---------- */
t("T10 R-RES-1：legacy 下 resolve/config 输出与中改版逐字节一致（含存在 v2 键时）", () => {
  assert.ok(OLD_LLM, "git show " + BASE_REV + " 失败");
  const ctxs = [undefined, {}, {soul:"p"}, {chat:"p"}, {profile:"p"}, {chat:{base:"c", key:"C", model:"cm"}}, {soul:{model:"sm"}},
    {chat:{base:"c", key:"C"}, soul:{base:"s", key:"S"}}, {chatId:"chat1", soulProfile:"P"}];
  let cmp = 0;
  for(const withV2 of [false, true]) for(const withRoles of [false, true])
  for(const base of ["", "b"]) for(const key of ["", "B"]) for(const imgBase of ["", "i"]) for(const imgKey of ["", "I"]){
    const seed = {
      nd_api_cfg_v1:J({base:"a", key:"A", model:"m", imgModel:"im", imgBase, imgKey, asstModel:"as", ttsModel:"tt"}),
      nd_distill_llm:J({baseUrl:base, key, model:"d"}), nd_api_profiles:J([{name:"p", base:"p", key:"", model:"pm"}]),
      nd_rp_cfg_v1:J({summaryModel:"sm2"}), nd_hb_cfg:J({model:"hb"}), nd_ailog_model:"dg"
    };
    if(withV2) seed.nd_llm_v2 = J(fx());
    if(withRoles){
      seed.nd_llm_providers_v1 = J([{id:"p1", name:"P1", base:"r", key:"R", models:[]}]);
      seed.nd_llm_roles_v1 = J({chat:{pid:"p1", model:"rm"}, summary:{pid:"p1", model:"rs"}});
    }
    const a = env(seed), b = env(seed, OLD_LLM);
    for(const role of ROLES) for(const x of ctxs){
      assert.strictEqual(J(a.c.LLM.resolve(role, x)), J(b.c.LLM.resolve(role, x)), role + " " + J(x));
      cmp++;
    }
    assert.strictEqual(J(a.c.LLM.config()), J(b.c.LLM.config()));
    assert.deepStrictEqual(Object.keys(a.data).sort(), Object.keys(b.data).sort());
  }
  assert.strictEqual(cmp, 2 * 2 * 16 * 11 * 9);
});
t("T11 legacy 加载期写入序列与中改版一致，且不触碰 nd_llm_v2*", () => {
  assert.ok(OLD_LLM);
  for(const seed of [{}, {nd_api_cfg_v1:J({base:"a", key:"A", model:"m", asstModel:"x"})}]){
    const a = env(seed), b = env(seed, OLD_LLM);
    a.c.LLM.resolve("chat"); b.c.LLM.resolve("chat");
    assert.deepStrictEqual(a.writes, b.writes);
    assert.ok(!a.writes.some(k => /^nd_llm_v2/.test(k)));
  }
});

/* ---------- securekey：v2 加密 + rawGet/rawSet ---------- */
function mkEnv(bridge, initial){
  function Storage(){}
  Storage.prototype.getItem = function(k){ return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; };
  Storage.prototype.setItem = function(k, v){ this._d[k] = String(v); };
  Storage.prototype.removeItem = function(k){ delete this._d[k]; };
  Storage.prototype.clear = function(){ this._d = {}; };
  const ls = new Storage(); ls._d = Object.assign({}, initial || {});
  const win = {Storage, localStorage: ls};
  if(bridge) win.Android = bridge;
  win.window = win;
  vm.createContext(win);
  vm.runInContext(SRC_SK, win);
  return win;
}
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
t("S1 有桥：nd_llm_v2 的 conns Key 不落 localStorage，读回完整", () => {
  const w = mkEnv(mkBridge());
  w.localStorage.setItem("nd_llm_v2", J(fx()));
  const raw = w.localStorage._d.nd_llm_v2;
  assert.ok(raw.indexOf(KA) < 0 && raw.indexOf(KD) < 0, "v2 明文落盘");
  assert.deepStrictEqual(P(JSON.parse(w.localStorage.getItem("nd_llm_v2"))), fx());
});
t("S2 有桥：nd_llm_v2_bak 内嵌明文源串也不落盘，读回原样", () => {
  const w = mkEnv(mkBridge());
  const bak = {schema:1, at:0, srcHash:"h", appV:"", keys:{nd_rp_cfg_v1:J({summaryModel:"s"}), nd_x_plain:J({key:"sk-test-plain-0003"})}};
  w.localStorage.setItem("nd_llm_v2_bak", J(bak));
  assert.ok(w.localStorage._d.nd_llm_v2_bak.indexOf("sk-test-plain-0003") < 0);
  assert.deepStrictEqual(P(JSON.parse(w.localStorage.getItem("nd_llm_v2_bak"))), bak);
});
t("S3 rawGet 读落盘原串（无明文）；rawSet 原样写回且不毁 Keystore（对照：setItem 回写会丢 Key）", () => {
  const w = mkEnv(mkBridge());
  w.localStorage.setItem("nd_api_cfg_v1", J({base:"b", key:KA, model:"m", imgKey:"sk-test-img-0004"}));
  const r = w.RP_SECURE.rawGet("nd_api_cfg_v1");
  assert.strictEqual(r, w.localStorage._d.nd_api_cfg_v1);
  assert.ok(r.indexOf(KA) < 0 && r.indexOf("sk-test-img-0004") < 0);
  assert.strictEqual(w.RP_SECURE.rawSet("nd_api_cfg_v1", r), true);
  assert.strictEqual(w.localStorage._d.nd_api_cfg_v1, r);
  const back = JSON.parse(w.localStorage.getItem("nd_api_cfg_v1"));
  assert.strictEqual(back.key, KA); assert.strictEqual(back.imgKey, "sk-test-img-0004");
  w.localStorage.setItem("nd_api_cfg_v1", r); /* 对照：经 hook 回写落盘态 → 主 Key 被清 */
  assert.strictEqual(JSON.parse(w.localStorage.getItem("nd_api_cfg_v1")).key, "");
  const w2 = mkEnv(null);
  w2.localStorage.setItem("nd_api_cfg_v1", J({key:KA}));
  assert.strictEqual(w2.RP_SECURE.rawGet("nd_api_cfg_v1"), w2.localStorage.getItem("nd_api_cfg_v1"));
  assert.strictEqual(w2.RP_SECURE.rawSet("nd_k", "v"), true); assert.strictEqual(w2.localStorage._d.nd_k, "v");
});
t("S4 启动迁移：已存在的明文 nd_llm_v2 立刻搬进 Keystore", () => {
  const w = mkEnv(mkBridge(), {nd_llm_v2:J(fx())});
  assert.ok(w.localStorage._d.nd_llm_v2.indexOf(KA) < 0);
  assert.strictEqual(JSON.parse(w.localStorage.getItem("nd_llm_v2")).conns[0].key, KA);
});
t("S5 PROTECTED 登记 nd_llm_v2 / nd_llm_v2_bak", () => {
  const w = mkEnv(null);
  assert.strictEqual(w.RP_SECURE.PROTECTED.nd_llm_v2, "v2");
  assert.strictEqual(w.RP_SECURE.PROTECTED.nd_llm_v2_bak, "v2bak");
});
t("S6 解密失败：v2 的 Key 读回空串，不抛错，结构完好", () => {
  const w = mkEnv(mkBridge({getBroken:true}));
  w.localStorage.setItem("nd_llm_v2", J(fx()));
  const o = JSON.parse(w.localStorage.getItem("nd_llm_v2"));
  assert.strictEqual(o.conns.length, 3);
  assert.ok(o.conns.every(c => c.key === "" || RED));
});
t("S7 removeItem nd_llm_v2 同时删除 Keystore 条目", () => {
  const b = mkBridge(), w = mkEnv(b);
  w.localStorage.setItem("nd_llm_v2", J(fx()));
  assert.ok("nd_llm_v2__key" in b.store);
  w.localStorage.removeItem("nd_llm_v2");
  assert.ok(!("nd_llm_v2__key" in b.store));
});

console.log(pass + " passed, " + fail + " failed" + (RED ? " (RED mode: " + BASE_REV + ")" : ""));
process.exit(fail ? 1 : 0);
