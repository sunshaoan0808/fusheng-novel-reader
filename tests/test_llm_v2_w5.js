/* llm-v2 W5：设置页「模型」节重建（§4.2 ①②③⑤）只读断言 + 写入闸。
 * 覆盖 §5.2 R-UI-1 / R-UI-2 / R-UI-3 / R-SEC-1，外加 W5 新增 v2 API（removeConn/fetchModels）。
 * 旧代码红测：LLM_V2_RED=1 node tests/test_llm_v2_w5.js（加载 4c4af5d=W4 完成点）
 *   ⇒ www/rp/llm_ui.js 不存在、LLM.v2.removeConn/fetchModels 未定义，UI 类断言精确变红。
 * Key 均为 sk-test-* 假值；所有 HTML 断言都做明文扫描。 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert"), cp = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const RED = !!process.env.LLM_V2_RED;
const BASE_REV = "4c4af5d"; /* W4 完成点：W5 的 UI 节与 removeConn/fetchModels 全部缺失 */
function gitShow(p){ try{ return cp.execSync("git show " + BASE_REV + ":" + p, {cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); }catch(e){ return ""; } }
function readSrc(p){ return fs.readFileSync(path.join(ROOT, p), "utf8"); }
const SRC_UI = RED ? gitShow("www/rp/llm_ui.js") : readSrc("www/rp/llm_ui.js");
const SRC_LLM = RED ? gitShow("www/rp/llm.js") : readSrc("www/rp/llm.js");
const SRC_SK = RED ? gitShow("www/rp/securekey.js") : readSrc("www/rp/securekey.js");
const SRC_ROLES = readSrc("www/rp/llm_roles.js");
const SRC_ADV = readSrc("www/rp/llm_adv.js");
const SRC_APP = readSrc("www/app.js");
const SRC_HTML = readSrc("www/index.html");

const J = JSON.stringify, P = o => JSON.parse(J(o));
const ROLES = ["chat", "distill", "image", "tts", "assist", "assistBackup", "summary", "director", "ppa", "heartbeat", "diag"];
const A = "https://a.test/v1", B = "https://b.test/v1";
const KA = "sk-test-w5-a-0101", KB = "sk-test-w5-b-0102";
const ON = J({mode:"on", by:"user"});
let pass = 0, fail = 0;
const tests = [];
function t(name, fn){ tests.push([name, fn]); }

function env(seed){
  function Storage(){}
  Storage.prototype.getItem = function(k){ return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; };
  Storage.prototype.setItem = function(k, v){ this._w.push(k); this._d[k] = String(v); };
  Storage.prototype.removeItem = function(k){ this._w.push(k); delete this._d[k]; };
  Storage.prototype.clear = function(){ this._d = {}; };
  Object.defineProperty(Storage.prototype, "length", {get(){ return Object.keys(this._d).length; }});
  Storage.prototype.key = function(i){ const ks = Object.keys(this._d); return i < ks.length ? ks[i] : null; };
  const ls = new Storage();
  ls._d = Object.assign({}, seed || {}); ls._w = [];
  const els = {};
  const calls = [], hdrBases = [];
  const win = {console, URL, setTimeout, clearTimeout, Date, Storage, localStorage: ls,
    Promise, JSON, Object, Array, String, Number, Math, Error, isFinite,
    rpToast: function(){}, uiConfirm: () => Promise.resolve(true)};
  win.escH = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  function mkEl(){ return {innerHTML:"", textContent:"", value:"", style:{}, classList:{add(){}, remove(){}}}; }
  win.document = {getElementById: id => (els[id] || (els[id] = mkEl())), createElement: () => mkEl(), body: mkEl()};
  win.__apiFetch = function(url, opts){ calls.push({url: String(url), headers: Object.assign({}, (opts && opts.headers) || {})});
    return Promise.resolve({ok:true, status:200, json: function(){ return Promise.resolve({data:[{id:"mA1"}, {id:"mA2"}]}); }}); };
  win.__apiHdr = function(base){ hdrBases.push(String(base)); return {"x-test-base": String(base)}; };
  win.window = win;
  vm.createContext(win);
  vm.runInContext(SRC_SK, win);
  vm.runInContext(SRC_ROLES, win);
  vm.runInContext(SRC_LLM, win);
  vm.runInContext(SRC_ADV, win);
  if(SRC_UI) vm.runInContext(SRC_UI, win);
  return {c:win, data:ls._d, writes:ls._w, els, calls, hdrBases};
}
function seedV2(extra){
  return Object.assign({
    nd_api_cfg_v1:J({base:A, key:KA, model:"m1"}),
    nd_llm_providers_v1:J([{id:"p1", name:"A 网关", base:A, key:KA, models:["m1","m2"]},
      {id:"p2", name:"B 网关", base:B, key:KB, models:["mb1"]}]),
    nd_llm_roles_v1:J({chat:{pid:"p1", model:"m1"}, assist:{pid:"p2", model:"mb1"}}),
    nd_llm_v2_mode:ON
  }, extra || {});
}
function bootOn(seed){
  const e = env(seed);
  const r = P(e.c.LLM.v2.boot());
  assert.strictEqual(r.ok, true, "boot: " + J(r));
  return e;
}
function ids(html){ const out = []; html.replace(/\sid="([^"]+)"/g, (m, id) => { out.push(id); return m; }); return out; }
function noSecrets(s){ assert.ok(String(s).indexOf("sk-test") < 0, "HTML 回显了 Key"); }
function inp(e, id, v){ const x = e.c.document.getElementById(id); if(v !== undefined) x.value = v; return x; }
const ALLOWED_WRITES = new Set(["nd_llm_v2", "nd_llm_v2_mig", "nd_llm_v2_bak", "nd_llm_v2_bak_last",
  "nd_api_cfg_v1", "nd_llm_providers_v1", "nd_llm_roles_v1", "nd_rp_cfg_v1", "nd_hb_cfg", "nd_ailog_model"]);

/* ---------- R-UI-1：设置页模块不直接碰 localStorage，写入只经 LLM.v2.save* ---------- */
t("R-UI-1 静态闸：llm_ui.js 零 localStorage / 零存储键字面量，写入只调 LLM.v2.save*/removeConn/fetchModels", () => {
  assert.ok(SRC_UI.indexOf("var LLM_UI") >= 0, "W5 llm_ui.js 缺失（RED 下为空）");
  assert.ok(SRC_HTML.indexOf('src="rp/llm_ui.js"') >= 0, "index.html 未加载 llm_ui.js");
  assert.ok(SRC_UI.indexOf("localStorage") < 0, "UI 直接碰 localStorage");
  assert.ok(!/nd_llm_v2|nd_api_cfg|nd_llm_providers|nd_llm_roles/.test(SRC_UI), "UI 直接拼存储键");
  assert.ok(!/\blsGet\b|\blsPut\b|\brawSet\b/.test(SRC_UI), "UI 直读写存储原语");
  ["saveChat", "saveConn", "saveRole", "removeConn", "fetchModels"].forEach(k => assert.ok(SRC_UI.indexOf("." + k + "(") >= 0, "UI 缺 v2 写入 " + k));
  assert.strictEqual((SRC_UI.match(/innerHTML\s*=/g) || []).length, 1, "UI 多处 innerHTML（XSS 面）");
});
t("R-UI-1 运行时闸：挂载 + 快速配置/用途/连接保存，写盘键全部落在 v2 与镜像白名单内", async () => {
  const e = bootOn(seedV2());
  const box = {innerHTML:""};
  assert.strictEqual(e.c.LLM_UI.mount(box), true, "mount 失败");
  assert.ok(String(box.innerHTML).indexOf("快速配置") >= 0);
  inp(e, "lm_quick_base", A); inp(e, "lm_quick_model", "m-quick"); inp(e, "lm_quick_key", "");
  assert.strictEqual(await e.c.LLM_UI.quickSave(), true, "快速配置保存失败");
  assert.deepStrictEqual([P(e.c.LLM.resolve("chat")).base, P(e.c.LLM.resolve("chat")).model], [A, "m-quick"]);
  inp(e, "lm_role_c_assist", ""); inp(e, "lm_role_m_assist", "");
  assert.strictEqual(e.c.LLM_UI.roleApply("assist"), true, "用途跟随保存失败");
  assert.strictEqual(P(e.c.LLM.v2.state()).roles.assist, null, "选择跟随对话应写 null");
  inp(e, "lm_name", "C 网关"); inp(e, "lm_base", "https://c.test/v1"); inp(e, "lm_key", "sk-test-w5-c-0103");
  assert.strictEqual(e.c.LLM_UI.connSave(), true, "新增连接失败");
  const bad = e.writes.filter(k => !ALLOWED_WRITES.has(k));
  assert.deepStrictEqual(bad, [], "UI 写了白名单外的键: " + J(bad));
});

/* ---------- R-UI-2：Key 永不回显；留空保存不改 Key ---------- */
t("R-UI-2 Key 不回显：快速配置/连接表单 value 恒为空 + placeholder 已保存；留空保存后 Key 逐字节不变", async () => {
  const e = bootOn(seedV2());
  const html = e.c.LLM_UI.cardHTML();
  assert.ok(html.indexOf(KA) < 0 && html.indexOf(KB) < 0, "HTML 回显了明文 Key");
  noSecrets(html);
  assert.ok(/id="lm_quick_key" type="password"[^>]*value=""/.test(html), "快速配置 Key 框未留空");
  assert.ok(html.indexOf("已保存（留空 = 不修改）") >= 0, "缺“已保存（留空 = 不修改）”提示");
  const key0 = P(e.c.LLM.v2.state()).conns.filter(c => c.id === "p1")[0].key;
  inp(e, "lm_quick_base", A); inp(e, "lm_quick_model", "m2"); inp(e, "lm_quick_key", "");
  assert.strictEqual(await e.c.LLM_UI.quickSave(), true);
  const st1 = P(e.c.LLM.v2.state());
  assert.strictEqual(st1.conns.filter(c => c.id === "p1")[0].key, key0, "留空保存改了 Key");
  assert.strictEqual(P(e.c.LLM.resolve("chat")).key, KA, "留空保存后 Key 不可用");
  e.c.LLM_UI.connEdit("p2");
  const html2 = e.c.LLM_UI.cardHTML();
  assert.ok(html2.indexOf(KB) < 0, "连接编辑表单回显了 Key");
  inp(e, "lm_name", "B 网关改名"); inp(e, "lm_base", B); inp(e, "lm_key", "");
  assert.strictEqual(e.c.LLM_UI.connSave(), true, "留空 Key 保存连接失败");
  const st2 = P(e.c.LLM.v2.state());
  assert.strictEqual(st2.conns.filter(c => c.id === "p2")[0].key, KB, "留空保存改了连接 Key");
  assert.strictEqual(st2.conns.filter(c => c.id === "p2")[0].name, "B 网关改名");
});

/* ---------- R-UI-3：“模型”节 DOM 位置与 hasKey 无关 ---------- */
t("R-UI-3 位置不变：hasKey 真/假两态 HTML 骨架（id 序列）逐项相等；app.js 唯一占位只由 v2on 决定", () => {
  const withKey = bootOn(seedV2());
  /* 无 Key 态：同一份已通过 boot 的 v2，仅在内存里把连接的 key 清空（hasKey 在设置页只由 getCfg().key 决定），
   * 用来断言「有/无 Key 两态挺在同一位置、同一骨架」。不重新 boot，避免裁降逻辑掺进来。 */
  const noKey = bootOn(seedV2());
  const v2 = P(noKey.c.LLM.v2.state());
  v2.conns.forEach(c => { c.key = ""; });
  noKey.data.nd_llm_v2 = J(v2);
  assert.deepStrictEqual(ids(withKey.c.LLM_UI.cardHTML()), ids(noKey.c.LLM_UI.cardHTML()), "hasKey 两态骨架不同");
  assert.ok(noKey.c.LLM_UI.cardHTML().indexOf("还没配可用 Key") >= 0, "无 Key 缺提示");
  assert.ok(withKey.c.LLM_UI.cardHTML().indexOf("已配置好") >= 0, "有 Key 缺状态条");
  /* app.js：新版占位唯一、且旧三卡的两种 hasKey 位置都被 v2on 短路 */
  assert.strictEqual((SRC_APP.match(/id="llm_v2_box"/g) || []).length, 1, "新版占位不唯一");
  assert.ok(SRC_APP.indexOf('(v2on ? `<div id="llm_v2_box"></div>` : (hasKey ? "" : apiSecHTML))') >= 0, "第一屏位置未由 v2on 决定");
  assert.ok(SRC_APP.indexOf('(v2on ? "" : (hasKey ? apiSecHTML : ""))') >= 0, "底部旧主表单未由 v2on 短路");
  assert.ok(SRC_APP.indexOf('(v2on ? "" : `<div class="setcard" id="llm_roles_box"></div>`)') >= 0, "旧用途卡未由 v2on 短路");
  const order = ["llm_v2_statuscard", "llm_v2_quickcard", "llm_v2_conncard", "llm_v2_rolecard"];
  const seq = ids(withKey.c.LLM_UI.cardHTML()).filter(id => /^llm_v2_(status|quick|conn|role)card$/.test(id));
  assert.deepStrictEqual(seq.slice(0, 4), order, "①②③ 顺序不对: " + J(seq));
  const all = ids(withKey.c.LLM_UI.cardHTML());
  assert.ok(all.indexOf("llm_adv_box") > all.indexOf("llm_v2_rolecard"), "⑤ 高级区应在节内末尾");
});

/* ---------- R-SEC-1：外发请求头里的 Key 只发往对应 conn 的 base ---------- */
t("R-SEC-1 Key 只发本连接 base：fetchModels(p1) 只发 KA 到 A、不出现 KB；拉取结果落 v2（模型 N 个）", async () => {
  const e = bootOn(seedV2());
  const added = await e.c.LLM.v2.fetchModels("p1");
  assert.deepStrictEqual(added, ["mA1", "mA2"]);
  assert.strictEqual(e.calls.length, 1, "应只发一次请求");
  const call = e.calls[0];
  assert.ok(call.url.indexOf(A + "/models") === 0, "请求去了错误的 base: " + call.url);
  assert.strictEqual(call.headers.Authorization, "Bearer " + KA, "Authorization 不是本连接的 Key");
  assert.ok(J(call.headers).indexOf(KB) < 0, "请求头串了别的连接的 Key");
  assert.deepStrictEqual(e.hdrBases, [A], "per-base 头用错了 base");
  const st = P(e.c.LLM.v2.state());
  assert.deepStrictEqual(st.conns.filter(c => c.id === "p1")[0].models, ["mA1", "mA2"], "模型列表未落 v2");
  assert.deepStrictEqual(st.conns.filter(c => c.id === "p2")[0].models, ["mb1"], "改到了别的连接");
  /* UI 侧入口同样经 fetchModels：chat 连接是 p1 */
  inp(e, "lm_quick_err", "");
  await e.c.LLM_UI.quickFetch();
  assert.strictEqual(e.calls.length, 2);
  assert.strictEqual(e.calls[1].headers.Authorization, "Bearer " + KA);
});

/* ---------- W5 新 API：删除连接引用回退（UI 确认文案的数据来源） ---------- */
t("removeConn：被引用连接删除后用途/聊天覆盖回退、profiles 留档 dangling；UI refs() 能列全回退目标", () => {
  const seed = seedV2({nd_soul_profile_c1:"P", nd_api_profiles:J([{name:"P", base:B, key:KB, model:"mb1"}]),
    nd_llm_roles_v1:J({chat:{pid:"p1", model:"m1"}, assist:{pid:"p2", model:"mb1"}, summary:{pid:"p2", model:"mb1"}})});
  const e = bootOn(seed);
  const refs = P(e.c.LLM_UI.refs(P(e.c.LLM.v2.state()), "p2"));
  assert.deepStrictEqual(refs.roles.sort(), ["assist", "summary"]);
  const r = P(e.c.LLM.v2.removeConn("p2"));
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.reverted.sort(), ["assist", "summary"]);
  const st = P(e.c.LLM.v2.state());
  assert.strictEqual(st.roles.assist, null); assert.strictEqual(st.roles.summary, null);
  assert.ok(st.conns.every(c => c.id !== "p2"));
  const pf = st.profiles.P;
  assert.deepStrictEqual([pf.conn, !!pf.dangling], [null, true], "profiles 未留档 dangling");
  const asst = P(e.c.LLM.resolve("assist"));
  assert.deepStrictEqual([asst.base, asst.key, asst.model], [A, KA, "m1"], "回退后应跟随对话");
  assert.strictEqual(e.c.LLM.v2.removeConn("p2"), false, "重复删除应被拒");
});

(async () => {
  for(const [name, fn] of tests){
    try{ await fn(); pass++; console.log("ok - " + name); }
    catch(e){ fail++; console.log("FAIL - " + name + " :: " + String(e && e.message || e).split("\n")[0]); if(process.env.TEST_STACK) console.log(e.stack); }
  }
  console.log(pass + " passed, " + fail + " failed" + (RED ? " (RED mode: " + BASE_REV + ")" : ""));
  process.exit(fail ? 1 : 0);
})();
