/* llm-v2 W2：migrateV2 旧键→v2 / 冲突裁决 R1–R7 / nd_llm_v2_bak 原始字节备份 / nd_llm_v2_mig 断点续跑幂等。
 * 覆盖设计 §5.1 M1–M13 + 幂等 + 备份恢复 + R1 声明差异不泄 Key/base。
 * 旧代码红测：LLM_V2_RED=1 node tests/test_llm_v2_w2.js（加载 0834038 的 llm.js/securekey.js）
 *   ⇒ LLM.v2.migrateV2/snapshot/boot/restoreBackup 未定义，迁移类断言应精确变红（直接 TypeError）。
 * 夹具形态来自 llm_roles.js ensureMigrated/setRole 真实写出的形状（providers/roles/旧字段三套并存），
 *   不做“理想化”手写；Key 均为 sk-test-* 假值。 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert"), cp = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const RED = !!process.env.LLM_V2_RED;
const BASE_REV = "0834038";
function gitShow(p){ return cp.execSync("git show " + BASE_REV + ":" + p, {cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"]}); }
const SRC_ROLES = fs.readFileSync(path.join(ROOT, "www/rp/llm_roles.js"), "utf8");
const SRC_LLM = RED ? gitShow("www/rp/llm.js") : fs.readFileSync(path.join(ROOT, "www/rp/llm.js"), "utf8");
const SRC_SK = RED ? gitShow("www/rp/securekey.js") : fs.readFileSync(path.join(ROOT, "www/rp/securekey.js"), "utf8");

const J = JSON.stringify, P = o => JSON.parse(J(o));
const A = "https://a.test/v1", B = "https://b.test/v1", I = "https://i.test/v1", D2 = "https://d2.test/v1";
const KA = "sk-test-main-0101", KB = "sk-test-b-0102", KI = "sk-test-img-0103", KD = "sk-test-dist-0104";
const ROLES = ["chat", "distill", "image", "tts", "assist", "assistBackup", "summary", "director", "ppa", "heartbeat", "diag"];
const ON = J({mode:"on", by:"user"});
let pass = 0, fail = 0;
function t(name, fn){ try{ fn(); pass++; console.log("ok - " + name); }catch(e){ fail++; console.log("FAIL - " + name + " :: " + String(e && e.message || e).split("\n")[0]); if(process.env.TEST_STACK) console.log(e.stack); } }

/* 与 app 一致：Storage.prototype hook 让 securekey 能拦截；bridge=null 时无桥（明文路径） */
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
  return {c:win, data:ls._d, writes:ls._w, ls, raw:k => ls._d[k], snap:() => win.LLM.v2.snapshot()};
}
/* 纯迁移：seed → snapshot → migrateV2 */
function migrate(seed){
  const e = env(seed);
  const s = e.snap();
  return {e, s, v2: e.c.LLM.v2.migrateV2(s.snap)};
}
function stripVolatile(v2){
  const o = P(v2);
  delete o.rev; delete o.updatedAt;
  if(o.migratedFrom){ delete o.migratedFrom.at; delete o.migratedFrom.appVer; }
  return o;
}
function connById(v2, id){ return (v2.conns || []).filter(c => c.id === id)[0] || null; }
/* 声明差异与实现同口径：image→pollinations、tts→system、R1 裁决后的 no-ctx chat/跟随用途 */
function equiv(e, v2, allowR1){
  const pairs = [{label:"", v2:{}, legacy:{}}];
  Object.keys(v2.profiles || {}).sort().forEach(n => pairs.push({label:"profile:" + n, v2:{soulProfile:n}, legacy:{soul:n}}));
  Object.keys((v2.bindings || {}).chat || {}).sort().forEach(id => {
    const b = v2.bindings.chat[id];
    if(b && b.profile) pairs.push({label:"chat:" + id, v2:{chatId:id}, legacy:{chat:b.profile}});
  });
  let checked = 0;
  ROLES.forEach(role => pairs.forEach(p => {
    const a = P(e.c.LLM.v2.resolve(v2, role, p.v2)), b = P(e.c.LLM.resolveLegacy(role, p.legacy));
    checked++;
    const same = a.base === b.base && a.key === b.key && a.model === b.model;
    if(same) return;
    let ok = false;
    if(role === "image" && a.connId === "pollinations") ok = true;
    if(role === "tts" && a.connId === "system") ok = true;
    if(allowR1 && p.label === "" && (role === "chat" || a.follow)) ok = true;
    assert.ok(ok, "未声明差异 " + role + " " + p.label + " v2=" + J([a.base, a.key, a.model]) + " legacy=" + J([b.base, b.key, b.model]));
  }));
  return checked;
}
function noSecrets(s){ assert.ok(String(s).indexOf("sk-test") < 0 && String(s).indexOf("https://") < 0, "包含 Key/base: " + s); }

/* ---------- 夹具 ---------- */
function seedMain(extra){ return Object.assign({nd_api_cfg_v1:J({base:A, key:KA, model:"m1"})}, extra || {}); }
function seedProvidersRoles(){
  return {
    nd_llm_providers_v1:J([
      {id:"p1", name:"厂家A", base:A, key:KA, models:["m1"]},
      {id:"p2", name:"厂家B", base:B, key:KB, models:["m2"]}
    ]),
    nd_llm_roles_v1:J({chat:{pid:"p1", model:"m1"}, assist:{pid:"p1", model:"as"}, distill:{pid:"p2", model:"dm"}})
  };
}

/* ---------- M1：全空（新装） ---------- */
t("M1 全空：默认 legacy boot 不动任何键；显式 on 也只留空日志，不写 v2/bak", () => {
  let e = env({});
  assert.strictEqual(e.c.LLM.v2.mode(), "legacy");
  assert.deepStrictEqual(P(e.c.LLM.v2.boot()), {ok:true, mode:"legacy", step:"skip"});
  assert.ok(!e.writes.some(k => /^nd_llm_v2/.test(k)), "legacy 写了 nd_llm_v2*");
  e = env({nd_llm_v2_mode:ON});
  const r = P(e.c.LLM.v2.boot());
  assert.deepStrictEqual(r, {ok:true, mode:"on", step:"empty"});
  assert.strictEqual(e.data.nd_llm_v2, undefined);
  assert.strictEqual(e.data.nd_llm_v2_bak, undefined);
  assert.strictEqual(P(JSON.parse(e.data.nd_llm_v2_mig)).step, "empty");
});

/* ---------- M2：只有旧主表单 ---------- */
t("M2 只有旧主表单：providers 空表 + api_cfg → conns=1，roles.chat 指向它，其余用途跟随", () => {
  const {e, s, v2} = migrate({nd_llm_providers_v1:"[]", nd_llm_roles_v1:"{}", nd_api_cfg_v1:J({base:A, key:KA, model:"m1"})});
  assert.strictEqual(v2.conns.length, 1);
  const c0 = v2.conns[0];
  assert.strictEqual(c0.base, A); assert.strictEqual(c0.key, KA);
  assert.deepStrictEqual(P(v2.roles.chat), {conn:c0.id, model:"m1"});
  ROLES.filter(r => r !== "chat").forEach(r => assert.strictEqual(v2.roles[r], null, r));
  const rc = P(e.c.LLM.v2.resolve(v2, "chat"));
  assert.deepStrictEqual([rc.base, rc.key, rc.model], [A, KA, "m1"]);
  assert.strictEqual(rc.follow, false);
  assert.strictEqual(P(e.c.LLM.v2.resolve(v2, "summary")).follow, true);
  assert.ok(v2.migratedFrom.srcHash.all && /^[0-9a-f]{8}$/.test(v2.migratedFrom.srcHash.all));
  assert.deepStrictEqual(P(s.snap.__broken), {});
  equiv(e, v2, false);
});

/* ---------- M3：只有 llm_roles 厂家 + 用途 ---------- */
t("M3 providers+roles：pid→connId 映射落 mig；chat 同 pid 的辅助用途跟随化为 {conn:null,model}", () => {
  const seed = seedProvidersRoles();
  const {e, v2} = migrate(Object.assign({nd_api_cfg_v1:J({})}, seed));
  assert.deepStrictEqual(P(v2.conns.map(c => c.id)), ["p1", "p2"]);
  assert.strictEqual(v2.roles.chat.conn, "p1");
  assert.deepStrictEqual(P(v2.roles.assist), {conn:null, model:"as"});
  assert.deepStrictEqual(P(v2.roles.distill), {conn:"p2", model:"dm"});
  assert.strictEqual(v2.migratedFrom.aliases.p1, "p1");
  assert.strictEqual(v2.migratedFrom.aliases.p2, "p2");
  assert.strictEqual(P(e.c.LLM.v2.resolve(v2, "assist")).connId, "p1");
  assert.strictEqual(P(e.c.LLM.v2.resolve(v2, "assist")).model, "as");
  assert.strictEqual(P(e.c.LLM.v2.resolve(v2, "distill")).base, B);
  equiv(e, v2, false);
});

/* ---------- M4：只有配置档 ---------- */
t("M4 只有配置档：profiles 全保留；soulDefault=第一项；chat/soul 覆盖可解析", () => {
  const seed = {
    nd_llm_providers_v1:"[]", nd_llm_roles_v1:"{}",
    nd_api_profiles:J([{name:"P", base:A, key:KA, model:"pm"}, {name:"Q", base:B, key:"", model:"qm"}])
  };
  const {e, v2} = migrate(seed);
  assert.deepStrictEqual(Object.keys(v2.profiles).sort(), ["P", "Q"]);
  assert.strictEqual(v2.profiles.Q.incomplete, true);
  assert.deepStrictEqual(P(v2.bindings.soulDefault), {profile:"P"});
  const rp = P(e.c.LLM.v2.resolve(v2, "chat", {soulProfile:"P"}));
  assert.deepStrictEqual([rp.base, rp.key, rp.model], [A, KA, "pm"]);
  const rq = P(e.c.LLM.v2.resolve(v2, "chat", {soulProfile:"Q"}));
  assert.deepStrictEqual([rq.base, rq.key, rq.model], [B, "", "qm"]);
  equiv(e, v2, false);
});

/* ---------- M5：主表单 + roles 同 base/key ---------- */
t("M5 同址同 Key 去重：providers 两条 + 主表单 → conns=1；pid alias；models 取并集；R6 命名确定", () => {
  const seed = {
    nd_api_cfg_v1:J({base:A, key:KA, model:"m1"}),
    nd_llm_providers_v1:J([
      {id:"p1", name:"P1", base:A, key:KA, models:["x"]},
      {id:"p2", name:"P2", base:A, key:KA, models:["y"]}
    ]),
    nd_llm_roles_v1:J({chat:{pid:"p1", model:"m1"}, summary:{pid:"p2", model:"sm"}})
  };
  const {e, v2} = migrate(seed);
  assert.strictEqual(v2.conns.length, 1);
  assert.strictEqual(v2.conns[0].id, "p1");
  assert.deepStrictEqual(P(v2.conns[0].models), ["x", "y"]);
  assert.strictEqual(v2.migratedFrom.aliases.p2, "p1");
  assert.strictEqual(v2.roles.summary.conn, "p1");
  assert.strictEqual(v2.conns[0].name, "P1"); /* 引用数平票 → providers 中最早 */
  equiv(e, v2, false);
});

/* ---------- M6：主表单与 roles.chat 冲突（不同 model） ---------- */
t("M6 主表单 wins（R1）：roles.chat 保留为连接；mig.conflicts 记录且不泄 Key/base", () => {
  const seed = {
    nd_api_cfg_v1:J({base:A, key:KA, model:"am"}),
    nd_llm_providers_v1:J([{id:"p1", name:"P1", base:A, key:KA, models:[]}]),
    nd_llm_roles_v1:J({chat:{pid:"p1", model:"rm"}})
  };
  const {e, v2} = migrate(seed);
  assert.deepStrictEqual(P(v2.roles.chat), {conn:"p1", model:"am"});
  const cf = P(v2.migratedFrom.conflicts);
  assert.strictEqual(cf.length, 1); assert.strictEqual(cf[0].rule, "R1");
  assert.ok(v2.migratedFrom.notes.some(n => n.indexOf("主表单") >= 0));
  assert.ok(v2.migratedFrom.alerts.some(a => a.kind === "conflict"));
  assert.strictEqual(e.c.LLM.resolveLegacy("chat").model, "rm"); /* 旧键未动 */
  noSecrets(J(cf) + J(v2.migratedFrom.notes));
  equiv(e, v2, true);
});

/* ---------- M7：三套全有且互相冲突 ---------- */
t("M7 三套冲突：roles_v1 赢辅助用途（R3/R4）、主表单赢 chat、输方连接保留、R1 doubt 记 alert", () => {
  const seed = {
    nd_api_cfg_v1:J({base:A, key:KA, model:"am", imgSrc:"api", imgBase:I, imgKey:KI, imgModel:"im",
      asstModel:"amodel", ttsModel:"tm", ttsVoice:"v1", timeoutMs:12345}),
    nd_llm_providers_v1:J([
      {id:"p1", name:"厂家A", base:A, key:KA, models:[]},
      {id:"p2", name:"厂家B", base:I, key:KI, models:[]}
    ]),
    nd_llm_roles_v1:J({chat:{pid:"p1", model:"m1"}, assist:{pid:"p2", model:"ra"}, summary:{pid:"p1", model:"rs"},
      image:{pid:"p2", model:"ri"}, distill:{pid:"p1", model:"rd"}}),
    nd_distill_llm:J({baseUrl:D2, key:KD, model:"ddm"}),
    nd_rp_cfg_v1:J({summaryModel:"rpSm", directorModel:"dm", ppaModel:"pm"}),
    nd_hb_cfg:J({model:"hbm"}), nd_ailog_model:"dgm"
  };
  const {e, v2} = migrate(seed);
  assert.deepStrictEqual(P(v2.roles.chat), {conn:"p1", model:"am"});
  assert.deepStrictEqual(P(v2.roles.assist), {conn:"p2", model:"ra"});
  assert.deepStrictEqual(P(v2.roles.summary), {conn:null, model:"rs"});
  assert.deepStrictEqual(P(v2.roles.image), {conn:"p2", model:"ri"});
  assert.deepStrictEqual(P(v2.roles.distill), {conn:null, model:"rd"});
  assert.strictEqual(v2.roles.tts.conn, null); assert.strictEqual(v2.roles.tts.model, "tm"); assert.strictEqual(v2.roles.tts.voice, "v1");
  assert.deepStrictEqual(P(v2.roles.heartbeat), {conn:null, model:"hbm"});
  assert.deepStrictEqual(P(v2.roles.diag), {conn:null, model:"dgm"});
  assert.deepStrictEqual(P(v2.roles.director), {conn:null, model:"dm"});
  assert.deepStrictEqual(P(v2.roles.ppa), {conn:null, model:"pm"});
  assert.strictEqual(v2.params.timeoutMs, 12345);
  const dconn = v2.conns.filter(c => c.base === D2)[0];
  assert.ok(dconn && dconn.name === "小说整理"); /* R4：输方仍建连接保留 */
  assert.ok(v2.conns.length >= 3);
  assert.ok(v2.migratedFrom.conflicts.some(c => c.rule === "R1"));
  assert.ok(v2.migratedFrom.alerts.some(a => a.kind === "conflict"));
  noSecrets(J(v2.migratedFrom));
  equiv(e, v2, true);
});

/* ---------- M8：Key 是加密态（含 imgKey） ---------- */
t("M8 有桥：v2/bak/日志全程不出现明文 Key（含 imgKey）；读回完整", () => {
  const bridge = mkBridge();
  const e = env({
    nd_api_cfg_v1:J({base:A, key:KA, model:"m1", imgSrc:"api", imgBase:I, imgKey:KI, imgModel:"im"}),
    nd_llm_providers_v1:"[]", nd_llm_roles_v1:"{}", nd_llm_v2_mode:ON
  }, {bridge});
  assert.strictEqual(e.c.RP_SECURE.enabled(), true);
  const r = P(e.c.LLM.v2.boot());
  assert.strictEqual(r.ok, true);
  assert.ok(e.data.nd_llm_v2 && e.data.nd_llm_v2.indexOf("__nd_sec") >= 0);
  Object.keys(e.data).forEach(k => {
    assert.ok(e.data[k].indexOf(KA) < 0 && e.data[k].indexOf(KI) < 0, "明文落盘于 " + k);
  });
  const back = P(JSON.parse(e.c.localStorage.getItem("nd_llm_v2")));
  const keys = back.conns.map(c => c.key).sort();
  assert.deepStrictEqual(keys, [KA, KI].sort());
  const bakRaw = JSON.parse(e.data.nd_llm_v2_bak);
  assert.ok(bakRaw.keys.nd_api_cfg_v1.indexOf(KI) < 0 && bakRaw.keys.nd_api_cfg_v1.indexOf(KA) < 0);
  const restored = P(JSON.parse(e.c.localStorage.getItem("nd_llm_v2_bak")));
  assert.strictEqual(restored.keys.nd_api_cfg_v1, e.data.nd_api_cfg_v1, "备份读回 = 落盘原串");
  assert.ok(restored.keys.nd_api_cfg_v1.indexOf("__nd_sec") >= 0, "备份保留密文态");
});

/* ---------- M9：Key 解密失败/损坏 ---------- */
t("M9 Key 解密失败：不中断迁移；conn 标记 keyBroken + alert；resolve 返回空 Key（触发补 Key 提示）", () => {
  const e = env({
    nd_api_cfg_v1:J({base:A, key:KA, model:"m1"}),
    nd_llm_providers_v1:"[]", nd_llm_roles_v1:"{}", nd_llm_v2_mode:ON
  }, {bridge:mkBridge({getBroken:true})});
  const r = P(e.c.LLM.v2.boot());
  assert.strictEqual(r.ok, true, "M9 要求不中断迁移");
  const v2 = P(JSON.parse(e.c.localStorage.getItem("nd_llm_v2")));
  const c0 = v2.conns[0];
  assert.strictEqual(c0.keyBroken, true);
  assert.strictEqual(c0.key, "");
  assert.ok(v2.migratedFrom.alerts.some(a => a.kind === "key-broken"));
  const rc = P(e.c.LLM.resolve("chat"));
  assert.strictEqual(rc.base, A); assert.strictEqual(rc.key, "");
  noSecrets(J(v2.migratedFrom.alerts));
});

/* ---------- M10：配置档引用已删除的厂家 ---------- */
t("M10 配置档引用已删除厂家：profile 保留 + dangling；resolve 回退 default chat，不抛错", () => {
  const seed = seedMain({nd_llm_providers_v1:"[]", nd_llm_roles_v1:"{}",
    nd_api_profiles:J([{name:"P", pid:"gone", model:"pm"}])});
  const {e, v2} = migrate(seed);
  assert.strictEqual(v2.profiles.P.conn, null);
  assert.strictEqual(v2.profiles.P.dangling, true);
  assert.deepStrictEqual(P(v2.bindings.soulDefault), {profile:"P"});
  const r = P(e.c.LLM.v2.resolve(v2, "chat", {soulProfile:"P"}));
  assert.strictEqual(r.base, A); assert.strictEqual(r.key, KA); assert.strictEqual(r.model, "pm");
  equiv(e, v2, false);
});

/* ---------- M11：聊天覆盖指向不存在的配置档 ---------- */
t("M11 聊天覆盖指向不存在配置档：丢弃覆盖 + alert；该聊天跟随 default", () => {
  const seed = seedMain({nd_llm_providers_v1:"[]", nd_llm_roles_v1:"{}",
    nd_api_profiles:J([{name:"P", base:B, key:KB, model:"pm"}]),
    nd_soul_profile_c1:"NOPE"});
  const {e, v2} = migrate(seed);
  assert.deepStrictEqual(P(v2.bindings.chat), {});
  assert.ok(v2.migratedFrom.alerts.some(a => a.kind === "binding-dropped"));
  assert.ok(v2.migratedFrom.notes.some(n => n.indexOf("NOPE") >= 0));
  const r = P(e.c.LLM.v2.resolve(v2, "chat", {chatId:"c1"}));
  assert.deepStrictEqual([r.base, r.key, r.model], [A, KA, "m1"]);
});

/* ---------- M12：迁移中途中断 ---------- */
function fullSeed(){
  return {
    nd_api_cfg_v1:J({base:A, key:KA, model:"m1"}),
    nd_llm_providers_v1:J([{id:"p1", name:"P1", base:A, key:KA, models:["m1"]}]),
    nd_llm_roles_v1:J({chat:{pid:"p1", model:"m1"}, assist:{pid:"p1", model:"as"}}),
    nd_api_profiles:J([{name:"P", base:B, key:KB, model:"pm"}]),
    nd_soul_profile_c1:"P",
    nd_llm_v2_mode:ON
  };
}
function bytesOf(e, keys){ const o = {}; keys.forEach(k => o[k] = e.data[k] == null ? null : e.data[k]); return o; }
t("M12 第 k 步注入异常：write/verify/backup 中断后重跑能续上，终态等于一次跑完", () => {
  const legacyKeys = ["nd_api_cfg_v1", "nd_llm_providers_v1", "nd_llm_roles_v1", "nd_api_profiles", "nd_soul_profile_c1"];
  const one = env(fullSeed()); assert.strictEqual(P(one.c.LLM.v2.boot({now:5000})).ok, true);
  const ref = stripVolatile(JSON.parse(one.data.nd_llm_v2));
  const refBak = P(JSON.parse(one.data.nd_llm_v2_bak).keys);
  for(const step of ["backup", "write", "verify"]){
    const e = env(fullSeed()), before = bytesOf(e, legacyKeys);
    const r1 = P(e.c.LLM.v2.boot({now:1000, failAt:step}));
    assert.strictEqual(r1.ok, false, step); assert.strictEqual(r1.injected, true, step);
    assert.strictEqual(P(JSON.parse(e.data.nd_llm_v2_mig)).step, step);
    if(step === "backup") assert.strictEqual(e.data.nd_llm_v2_bak, undefined);
    if(step === "write") { assert.strictEqual(e.data.nd_llm_v2, undefined); assert.ok(e.data.nd_llm_v2_bak); }
    const r2 = P(e.c.LLM.v2.boot({now:2000}));
    assert.strictEqual(r2.ok, true, step + " 续跑失败: " + J(r2));
    assert.deepStrictEqual(stripVolatile(JSON.parse(e.data.nd_llm_v2)), ref, step + " 终态不一致");
    assert.deepStrictEqual(P(JSON.parse(e.data.nd_llm_v2_bak).keys), refBak, step + " 备份被覆盖");
    assert.deepStrictEqual(bytesOf(e, legacyKeys), before, step + " 改了旧键");
    assert.strictEqual(P(JSON.parse(e.data.nd_llm_v2_mig)).step, "done");
  }
});

/* ---------- M13：v2 JSON 损坏 / schema 更新 ---------- */
t("M13 v2 JSON 损坏：先回 legacy，boot 重迁修复，旧键不变；schema 更高则绝不改写", () => {
  const corrupt = Object.assign({}, fullSeed(), {nd_llm_v2:"{bad-json"});
  const e = env(corrupt);
  const before = bytesOf(e, ["nd_api_cfg_v1", "nd_llm_providers_v1", "nd_llm_roles_v1", "nd_api_profiles", "nd_soul_profile_c1"]);
  assert.strictEqual(e.c.LLM.v2.state(), null);
  assert.strictEqual(P(e.c.LLM.resolve("chat")).source, "role"); /* v2 关闭时读旧链 */
  assert.strictEqual(P(e.c.LLM.v2.boot()).ok, true);
  assert.ok(P(e.c.LLM.v2.state()).schema === 1);
  assert.deepStrictEqual(bytesOf(e, ["nd_api_cfg_v1", "nd_llm_providers_v1", "nd_llm_roles_v1", "nd_api_profiles", "nd_soul_profile_c1"]), before);

  const newer = P(env(fullSeed()).c.LLM.v2.migrateV2(env(fullSeed()).snap().snap));
  newer.schema = 2;
  const e2 = env(Object.assign({}, fullSeed(), {nd_llm_v2:J(newer)}));
  const rawV2 = e2.data.nd_llm_v2;
  assert.deepStrictEqual(P(e2.c.LLM.v2.boot()), {ok:false, mode:"on", step:"skip-newer"});
  assert.strictEqual(e2.data.nd_llm_v2, rawV2);
});

/* ---------- 幂等 + 纯函数 ---------- */
t("幂等：同一 snapshot 迁移两次深相等；boot 二次 skip，v2/bak/旧键字节不变", () => {
  const e = env(fullSeed()), before = bytesOf(e, ["nd_api_cfg_v1", "nd_llm_providers_v1", "nd_llm_roles_v1", "nd_api_profiles", "nd_soul_profile_c1"]);
  const s = e.snap();
  assert.deepStrictEqual(P(e.c.LLM.v2.migrateV2(s.snap)), P(e.c.LLM.v2.migrateV2(s.snap)));
  assert.strictEqual(P(e.c.LLM.v2.boot({now:7000})).ok, true);
  const v2raw = e.data.nd_llm_v2, bakRaw = e.data.nd_llm_v2_bak;
  assert.deepStrictEqual(P(e.c.LLM.v2.boot({now:8000})), {ok:true, mode:"on", step:"done", skipped:true});
  assert.strictEqual(e.data.nd_llm_v2, v2raw);
  assert.strictEqual(e.data.nd_llm_v2_bak, bakRaw);
  assert.deepStrictEqual(bytesOf(e, ["nd_api_cfg_v1", "nd_llm_providers_v1", "nd_llm_roles_v1", "nd_api_profiles", "nd_soul_profile_c1"]), before);
});

/* ---------- R7：连续 3 次失败停止自动迁移 ---------- */
t("R7 tries≥3：boot 停止自动迁移，不写 v2；旧键不动", () => {
  const seed = Object.assign(fullSeed(), {nd_llm_v2_mig:J({step:"verify", tries:3})});
  const e = env(seed);
  assert.deepStrictEqual(P(e.c.LLM.v2.boot()), {ok:false, mode:"on", step:"stopped", tries:3});
  assert.strictEqual(e.data.nd_llm_v2, undefined);
  assert.strictEqual(P(e.c.LLM.resolve("chat")).base, A);
});

/* ---------- 备份恢复 ---------- */
t("备份恢复：bak.keys 原始字节逐个写回、v2 删除、改过的旧键回到迁移前", () => {
  const e = env(fullSeed());
  const keys = ["nd_api_cfg_v1", "nd_llm_providers_v1", "nd_llm_roles_v1", "nd_api_profiles", "nd_soul_profile_c1"];
  const before = bytesOf(e, keys);
  assert.strictEqual(P(e.c.LLM.v2.boot({now:100})).ok, true);
  assert.strictEqual(P(JSON.parse(e.data.nd_llm_v2_bak).keys.nd_api_cfg_v1), before.nd_api_cfg_v1);
  e.c.localStorage.setItem("nd_api_cfg_v1", J({base:"https://mut.test/v1", key:"sk-test-mut-9999", model:"mut"}));
  const r = P(e.c.LLM.v2.restoreBackup());
  assert.strictEqual(r.ok, true); assert.strictEqual(r.restored, r.total);
  keys.forEach(k => assert.strictEqual(e.data[k], before[k], k));
  assert.strictEqual(e.data.nd_llm_v2, undefined);
  const rc = P(e.c.LLM.resolve("chat"));
  assert.deepStrictEqual([rc.base, rc.key, rc.model], [A, KA, "m1"]);
  assert.strictEqual(P(JSON.parse(e.data.nd_llm_v2_mig)).step, "restored");
});

console.log(pass + " passed, " + fail + " failed" + (RED ? " (RED mode: " + BASE_REV + ")" : ""));
process.exit(fail ? 1 : 0);
