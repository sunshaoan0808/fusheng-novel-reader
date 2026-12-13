/* llm-v2 W4：mode 三态开关 / §3.3 降级回流重迁 / “恢复迁移前备份” / 切回 legacy 零损失。
 * 覆盖 §5.1 M14、§5.2 R-RB-1、§3.2/§3.4 回滚动作；高级折叠区最小 UI 只做静态闸（不碰存储）。
 * 旧代码红测：LLM_V2_RED=1 node tests/test_llm_v2_w4.js（加载 c849611=W3 的 llm.js）
 *   ⇒ setMode/modeInfo/backupInfo/reflow 均未定义，模式与回滚类断言精确变红（TypeError）。
 * Key 均为 sk-test-* 假值；所有日志/备份断言都做明文扫描。 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert"), cp = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const RED = !!process.env.LLM_V2_RED;
const BASE_REV = "c849611"; /* W3 完成点：W4 的 mode 切换/回流/高级区 API 全部缺失 */
function gitShow(p){ return cp.execSync("git show " + BASE_REV + ":" + p, {cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); }
const SRC_ROLES = fs.readFileSync(path.join(ROOT, "www/rp/llm_roles.js"), "utf8");
const SRC_LLM = RED ? gitShow("www/rp/llm.js") : fs.readFileSync(path.join(ROOT, "www/rp/llm.js"), "utf8");
const SRC_SK = RED ? gitShow("www/rp/securekey.js") : fs.readFileSync(path.join(ROOT, "www/rp/securekey.js"), "utf8");
const SRC_ADV = fs.readFileSync(path.join(ROOT, "www/rp/llm_adv.js"), "utf8");

const J = JSON.stringify, P = o => JSON.parse(J(o));
const ROLES = ["chat", "distill", "image", "tts", "assist", "assistBackup", "summary", "director", "ppa", "heartbeat", "diag"];
const A = "https://a.test/v1", B = "https://b.test/v1", C = "https://c.test/v1";
const KA = "sk-test-main-0101", KB = "sk-test-b-0102", KC = "sk-test-c-0103";
const ON = J({mode:"on", by:"user"}), SHADOW = J({mode:"shadow", by:"user"}), LEGACY = J({mode:"legacy", by:"user"});
let pass = 0, fail = 0;
function t(name, fn){ try{ fn(); pass++; console.log("ok - " + name); }catch(e){ fail++; console.log("FAIL - " + name + " :: " + String(e && e.message || e).split("\n")[0]); if(process.env.TEST_STACK) console.log(e.stack); } }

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
  const win = {console, URL, setTimeout, clearTimeout, Date, Storage, localStorage: ls};
  win.escH = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  win.rpToast = function(){};
  win.window = win;
  vm.createContext(win);
  vm.runInContext(SRC_SK, win);
  vm.runInContext(SRC_ROLES, win);
  vm.runInContext(SRC_LLM, win);
  vm.runInContext(SRC_ADV, win);
  return {c:win, data:ls._d, writes:ls._w, ls};
}
function fullSeed(extra){
  return Object.assign({
    nd_api_cfg_v1:J({base:A, key:KA, model:"m1"}),
    nd_llm_providers_v1:J([{id:"p1", name:"P1", base:A, key:KA, models:["m1"]}]),
    nd_llm_roles_v1:J({chat:{pid:"p1", model:"m1"}, assist:{pid:"p1", model:"as"}}),
    nd_api_profiles:J([{name:"P", base:B, key:KB, model:"pm"}]),
    nd_soul_profile_c1:"P",
    nd_llm_v2_mode:ON
  }, extra || {});
}
function bootOn(seed, opts){ const e = env(seed, opts); const r = P(e.c.LLM.v2.boot()); assert.strictEqual(r.ok, true, "boot: " + J(r)); return {e, r}; }
function bytesOf(e, keys){ const o = {}; keys.forEach(k => o[k] = e.data[k] == null ? null : e.data[k]); return o; }
function triple(r){ return [r.base, r.key, r.model]; }
function noSecrets(s){ assert.ok(String(s).indexOf("sk-test") < 0 && String(s).indexOf("https://") < 0, "包含 Key/base: " + s); }
function migOf(e){ return P(JSON.parse(e.data.nd_llm_v2_mig || "{}")); }

/* ---------- 默认 mode：构建默认仍 legacy，绝不切默认 ---------- */
t("默认 mode：构建默认 legacy、无覆盖时 boot skip、save* 全拒且不写 nd_llm_v2*（W6 闸门前不切默认）", () => {
  const seed = fullSeed(); delete seed.nd_llm_v2_mode;
  const e = env(seed);
  assert.strictEqual(e.c.LLM.v2.DEFAULT_MODE, "legacy");
  assert.strictEqual(e.c.LLM.v2.mode(), "legacy");
  assert.deepStrictEqual(P(e.c.LLM.v2.modeInfo()), {mode:"legacy", build:"legacy", record:null});
  const before = [e.data.nd_api_cfg_v1, e.data.nd_llm_providers_v1, e.data.nd_llm_roles_v1];
  assert.strictEqual(e.c.LLM.v2.saveRole("assist", {conn:"p1", model:"x"}), false);
  assert.deepStrictEqual(P(e.c.LLM.v2.boot()), {ok:true, mode:"legacy", step:"skip"});
  assert.deepStrictEqual([e.data.nd_api_cfg_v1, e.data.nd_llm_providers_v1, e.data.nd_llm_roles_v1], before);
  assert.ok(!e.writes.some(k => /^nd_llm_v2/.test(k)), "legacy 写了 nd_llm_v2*");
});

/* ---------- §3.2 三态切换：shadow 只算不落盘；on 迁移；legacy 立即生效 ---------- */
t("§3.2 模式切换：setMode('shadow') 只算 diffs 不落盘 → on 迁移 → legacy 读旧链 → 再 on 幂等", () => {
  const e = env(fullSeed());
  const bad = P(e.c.LLM.v2.setMode("nope"));
  assert.strictEqual(bad.ok, false); assert.strictEqual(e.c.LLM.v2.mode(), "on"); /* 非法值不改已存模式 */
  assert.strictEqual(P(e.c.LLM.v2.setMode("shadow")).ok, true);
  let r = P(e.c.LLM.v2.boot({now:100}));
  assert.deepStrictEqual([r.ok, r.mode, r.step], [true, "shadow", "shadow"]);
  assert.strictEqual(typeof r.diffs, "number");
  assert.strictEqual(e.data.nd_llm_v2, undefined, "shadow 落了 v2");
  assert.strictEqual(P(e.c.LLM.v2.setMode("on")).ok, true);
  r = P(e.c.LLM.v2.boot({now:200}));
  assert.strictEqual(r.step, "done");
  const rev = P(e.c.LLM.v2.state()).rev;
  const v2raw = e.data.nd_llm_v2, mirRaw = e.data.nd_api_cfg_v1;
  assert.deepStrictEqual(P(e.c.LLM.resolve("chat")).source, "v2");
  assert.strictEqual(P(e.c.LLM.v2.setMode("legacy")).ok, true);
  assert.strictEqual(e.c.LLM.v2.mode(), "legacy");
  assert.notStrictEqual(P(e.c.LLM.resolve("chat")).source, "v2");
  assert.strictEqual(e.data.nd_llm_v2, v2raw, "切 legacy 改了 v2");
  assert.strictEqual(e.data.nd_api_cfg_v1, mirRaw, "切 legacy 改了镜像");
  r = P(e.c.LLM.v2.boot({now:300}));
  assert.deepStrictEqual(r, {ok:true, mode:"legacy", step:"skip"});
  e.c.LLM.v2.setMode("on");
  r = P(e.c.LLM.v2.boot({now:400}));
  assert.deepStrictEqual(r, {ok:true, mode:"on", step:"done", skipped:true}, "再切 on 不应回流: " + J(r));
  assert.strictEqual(P(e.c.LLM.v2.state()).rev, rev);
});

/* ---------- 切回 legacy 零损失实测：11 用途读取一致、v2/镜像字节不变 ---------- */
t("切回 legacy 零损失：on 下保存 → resolveV2 快照 → 切 legacy 后 resolveLegacy 逐用途相等；再切 on 不变", () => {
  const {e} = bootOn(fullSeed());
  const L = e.c.LLM.v2;
  assert.ok(L.saveChat({conn:"p1", model:"zm"}));
  assert.ok(L.saveRole("assist", {conn:"p1", model:"as9"}));
  assert.ok(L.saveParams({timeoutMs:1500}));
  const snap = {}; ROLES.forEach(r => snap[r] = triple(P(e.c.LLM.resolve(r))));
  const v2raw = e.data.nd_llm_v2, mirRaw = e.data.nd_api_cfg_v1, provRaw = e.data.nd_llm_providers_v1, roleRaw = e.data.nd_llm_roles_v1;
  const rev = P(L.state()).rev;
  assert.deepStrictEqual(P(L.setMode("legacy")), {ok:true, mode:"legacy", by:"user", at:P(L.modeInfo()).record.at});
  ROLES.forEach(r => assert.deepStrictEqual(triple(P(e.c.LLM.resolve(r))), snap[r], "legacy 读取不一致: " + r));
  assert.deepStrictEqual([e.data.nd_llm_v2, e.data.nd_api_cfg_v1, e.data.nd_llm_providers_v1, e.data.nd_llm_roles_v1], [v2raw, mirRaw, provRaw, roleRaw]);
  e.c.LLM.v2.setMode("on");
  assert.strictEqual(P(e.c.LLM.v2.boot()).step, "done");
  assert.strictEqual(P(L.state()).rev, rev, "零损失切换不应改 rev");
  assert.strictEqual(e.data.nd_llm_v2, v2raw);
  ROLES.forEach(r => assert.deepStrictEqual(triple(P(e.c.LLM.resolve(r))), snap[r], "切回 on 后不一致: " + r));
});

/* ---------- M14：legacy 期间改了旧键再切回 on ⇒ §3.3 回流重迁 ---------- */
t("M14 回流重迁：legacy 期间按旧版写法改 主表单+连接+用途 → 切回 on 触发 reflow，v2 反映新值且 rev+1", () => {
  const {e} = bootOn(fullSeed());
  const L = e.c.LLM.v2;
  const rev0 = P(L.state()).rev;
  const legacyKeys = ["nd_api_cfg_v1", "nd_llm_providers_v1", "nd_llm_roles_v1", "nd_api_profiles", "nd_soul_profile_c1"];
  L.setMode("legacy");
  /* 模拟旧版 saveCfg+syncChat：主表单写新地址/Key，addProvider 去重后 setRole('chat') 回写两键 */
  const main = P(JSON.parse(e.data.nd_api_cfg_v1));
  e.c.localStorage.setItem("nd_api_cfg_v1", J(Object.assign(main, {base:C, key:KC, model:"cm"})));
  const pid = e.c.LLM_ROLES.addProvider({name:"对话连接", base:C, key:KC, models:["cm"]});
  assert.ok(pid);
  assert.ok(e.c.LLM_ROLES.setRole("chat", pid, "cm"));
  const mirEdited = bytesOf(e, legacyKeys);
  L.setMode("on");
  const r = P(L.boot({now:9000}));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.step, "reflow", "应触发回流: " + J(r));
  assert.strictEqual(r.rev, rev0 + 1);
  const v2 = P(L.state());
  const rv = P(L.resolve(v2, "chat", {}));
  assert.deepStrictEqual([rv.base, rv.key, rv.model, rv.connId], [C, KC, "cm", pid]);
  assert.deepStrictEqual(triple(P(e.c.LLM.resolve("chat"))), [C, KC, "cm"]);
  const mig = migOf(e);
  assert.strictEqual(mig.downgradeSeen, true);
  assert.strictEqual(mig.okBoots, 0);
  assert.ok(mig.reflow && mig.reflow.rev === rev0 + 1);
  assert.ok(e.data.nd_llm_v2_bak_last, "缺回流备份");
  const bl = P(JSON.parse(e.data.nd_llm_v2_bak_last));
  assert.ok(bl.prevRev === rev0 && bl.keys.nd_api_cfg_v1 === mirEdited.nd_api_cfg_v1);
  assert.deepStrictEqual(bytesOf(e, legacyKeys), mirEdited, "回流不应改旧键");
  assert.deepStrictEqual(P(L.boot({now:9500})), {ok:true, mode:"on", step:"done", skipped:true}, "回流后第二次启动不应重复");
});

/* ---------- §3.3 迁移后未同步镜像 ≠ 降级：不得误判回流 ---------- */
t("§3.3 判定口径：迁移完成但镜像尚未同步（跟随化差异）不触发回流；无差异不写 bak_last", () => {
  const seed = fullSeed({nd_llm_roles_v1:J({chat:{pid:"p1", model:"m1"}, assist:{pid:"p1", model:"as"}})});
  const {e} = bootOn(seed);
  assert.strictEqual(typeof e.c.LLM.v2.modeInfo, "function", "W4 modeInfo 缺失");
  const v2raw = e.data.nd_llm_v2;
  assert.deepStrictEqual(P(e.c.LLM.v2.boot()), {ok:true, mode:"on", step:"done", skipped:true});
  assert.strictEqual(e.data.nd_llm_v2, v2raw);
  assert.strictEqual(e.data.nd_llm_v2_bak_last, undefined);
});

/* ---------- R-RB-1：恢复迁移前备份 ---------- */
t("R-RB-1 恢复迁移前备份：旧键与 bak 原串逐字节相等、v2 删除、mode={legacy,by:user}、旧读取链复原", () => {
  const {e} = bootOn(fullSeed());
  const L = e.c.LLM.v2;
  const bak = P(JSON.parse(e.data.nd_llm_v2_bak));
  const before = bak.keys;
  assert.ok(L.saveChat({base:C, key:KC, model:"cm", name:"新连接"}));
  assert.notStrictEqual(e.data.nd_api_cfg_v1, before.nd_api_cfg_v1);
  const r = P(L.restoreBackup({now:7000}));
  assert.strictEqual(r.ok, true); assert.strictEqual(r.restored, r.total);
  Object.keys(before).forEach(k => assert.strictEqual(e.data[k], before[k], "旧键未逐字节复原: " + k));
  assert.strictEqual(e.data.nd_llm_v2, undefined);
  const mi = P(L.modeInfo());
  assert.strictEqual(mi.mode, "legacy"); assert.strictEqual(mi.record.by, "user");
  assert.deepStrictEqual(triple(P(e.c.LLM.resolve("chat"))), [A, KA, "m1"]);
  assert.strictEqual(migOf(e).step, "restored");
  assert.deepStrictEqual(P(L.boot()), {ok:true, mode:"legacy", step:"skip"});
  assert.strictEqual(e.data.nd_llm_v2, undefined);
});

/* ---------- 高级折叠区最小 UI：静态闸（R-UI-1 口径，不直接碰存储） ---------- */
t("§4.2⑤ 高级区：index 已加载 llm_adv.js、含「切回旧版设置」/「恢复迁移前备份」、不直接读写存储键", () => {
  const html = fs.readFileSync(path.join(ROOT, "www/index.html"), "utf8");
  assert.ok(html.indexOf('src="rp/llm_adv.js"') >= 0, "index.html 未加载 llm_adv.js");
  assert.ok(SRC_ADV.indexOf("localStorage") < 0, "UI 直接碰 localStorage（R-UI-1）");
  assert.ok(SRC_ADV.indexOf("nd_llm_v2") < 0, "UI 直接拼存储键");
  assert.ok(SRC_ADV.indexOf("切回旧版设置") >= 0 && SRC_ADV.indexOf("恢复迁移前备份") >= 0);
  assert.ok(/LLM_ADV\.cardHTML/.test(fs.readFileSync(path.join(ROOT, "www/app.js"), "utf8")), "设置页未挂载高级区");
  const {e} = bootOn(fullSeed());
  const card = e.c.LLM_ADV.cardHTML();
  assert.ok(card.indexOf("高级（模型存储 / 回滚）") >= 0 && card.indexOf("<details") >= 0);
  assert.ok(card.indexOf("用户选择 · 新版设置（on）") >= 0);
  e.c.LLM_ADV.act("legacy"); /* 只调 LLM.v2.setMode，不写 v2 */
  assert.strictEqual(e.c.LLM.v2.mode(), "legacy");
  noSecrets(card);
});

console.log(pass + " passed, " + fail + " failed" + (RED ? " (RED mode: " + BASE_REV + ")" : ""));
process.exit(fail ? 1 : 0);
