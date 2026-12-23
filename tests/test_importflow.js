/* sapiG: 酒馆卡导入全链路集成。
 * 验收 A–F 串成一条链：规范化 → 内容转换 → 清洗 → 统一报告 → 脚本授权 → vars/replay，
 * 且 UI 入口可达（index.html 加载 / app.js 渲染报告与授权 / startup 重建）。
 * 端到端只用真实模块，不桩化各层；只对 localStorage 做内存替身。 */
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, detail === undefined ? "" : String(detail).slice(0, 700)); }
};
const J = x => { try { return JSON.stringify(x); } catch (e) { return String(x); } };

/* ---------- 环境 ---------- */
function makeEnv() {
  const store = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    key: i => Object.keys(store)[i] || null,
    get length() { return Object.keys(store).length; }
  };
  const ctx = { console: { log() {}, warn() {}, error() {} }, localStorage, setTimeout, clearTimeout, require, TextDecoder, JSON, Math, Date };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.createContext(ctx);
  const files = [
    "rp/preset.js", "rp/vars.js", "rp/cardexport.js", "rp/cardformat.js", "rp/cardconvert.js",
    "rp/lorebook.js", "rp/cardimport.js", "rp/cardreport.js", "rp/scriptapi.js", "rp/varsadapter.js",
    "rp/importflow.js"
  ];
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f });
  return { ctx, store };
}

let E;
try { E = makeEnv(); }
catch (e) { console.log("LOAD FAIL:", e && e.message); process.exit(1); }
const C = E.ctx;
const OF = C.RP_IMPORTFLOW, CF = C.RP_CARDFORMAT, CC = C.RP_CARDCONVERT;
const CI = C.RP_CARDIMPORT, CR = C.RP_CARDREPORT, SA = C.RP_SCRIPTAPI, VA = C.RP_VARSADAPTER, V = C.RP_VARS;

t("模块 RP_IMPORTFLOW 导出（含 importCard）", !!OF && typeof OF === "object" &&
  typeof OF.VERSION === "number" && typeof OF.importCard === "function" &&
  typeof OF.createScriptSession === "function" && typeof OF.runScript === "function" &&
  typeof OF.replayVars === "function" && typeof OF.importAndStore === "function" &&
  typeof OF.reportText === "function");
if (!OF || typeof OF.importCard !== "function") {
  console.log(`importflow: ${pass} pass, ${fail} fail`);
  process.exit(1);
}

/* ---------- 端到端链路 ---------- */
const FIX = JSON.parse(fs.readFileSync("tests/fixtures/importflow/plugin-card.json", "utf8"));
const flow = OF.importCard(FIX, { runId: "imported" });

t("六段流水线按序登记", J(flow.stages) === J(["normalize", "convert", "sanitize", "report", "authorize", "vars"]), J(flow.stages));
t("链路整体成功（rejected 不算失败）", flow.ok === true && flow.error === undefined, J(flow.error));
t("A 规范化：识别 v2 并产出输入报告", flow.input && flow.input.format === "v2" &&
  flow.input.report && Array.isArray(flow.input.report.entries) && flow.input.report.entries.length > 0);
t("B 内容转换：五类产物齐全", flow.converted && Array.isArray(flow.converted.worldbook) &&
  flow.converted.worldbook.length >= 2 && Array.isArray(flow.converted.promptSlots) &&
  flow.converted.promptSlots.length >= 2 && flow.converted.report &&
  flow.converted.report.entries.length > 0);
t("C 清洗：恶意 regex 替换内容被剥离且可报告", (() => {
  const rs = flow.card.regexScripts || [];
  const bad = rs.find(r => String(r.replaceString || "").indexOf("onerror") >= 0);
  const rep = flow.card.conversionReport || {};
  return !bad && Array.isArray(rep.discarded) &&
    rep.discarded.some(d => /replaceString/.test(String(d.source || "")));
})(), J(flow.card.regexScripts));
t("C 清洗：世界书/正文的模板标记不落地", String(flow.card.fields.core_identity || "").indexOf("<%") < 0 &&
  String(flow.card.greeting || "").indexOf("{{char}}") >= 0);
t("D 统一报告：状态合法且每项带 path/source/reason", (() => {
  const rep = flow.report || {};
  const valid = ["converted", "degraded", "stripped", "rejected", "manual"];
  return rep.version === 2 && valid.indexOf(rep.status) >= 0 && Array.isArray(rep.entries) &&
    rep.entries.length > 0 && rep.entries.every(e => valid.indexOf(e.status) >= 0 &&
      typeof e.path === "string" && e.path.length > 0 &&
      typeof e.source === "string" && e.source.length > 0 &&
      typeof e.reason === "string" && e.reason.length > 0);
})(), J(flow.report && flow.report.status));
t("D 报告可定位导入卡的输入路径", (() => {
  const p = (flow.report.entries || []).map(e => e.path).join("\n");
  return /extensions\.unknown_widget|character_book|regex_scripts/.test(p);
})());
t("D 三种格式导出可用且稳定（同输入字节一致）", (() => {
  const a = OF.reportText(flow, "json"), b = OF.reportText(flow, "json");
  const txt = OF.reportText(flow, "text"), md = OF.reportText(flow, "markdown");
  return a === b && JSON.parse(a).entries.length === flow.report.entries.length &&
    /stripped|manual|converted/.test(txt) && /^\|\s*状态/.test(md.split("\n").find(l => /^\|/.test(l)) || "");
})());

/* ---------- E 脚本授权：收集 manifest、默认拒绝、按授权执行 ---------- */
t("E 收集脚本 manifest：合法 2 个、非法 1 个被拒", flow.script && Array.isArray(flow.script.manifests) &&
  flow.script.manifests.length === 2 && flow.script.rejected.length === 1 &&
  /bad id|manifest/i.test(String(flow.script.rejected[0].reason || flow.script.rejected[0].errors || "")));
t("E 脚本声明进入统一报告（可定位 extensions.fusheng_plugins）", (flow.report.entries || [])
  .some(e => /fusheng_plugins/.test(e.path)));

const sess0 = OF.createScriptSession(flow, {});
t("E 默认拒绝：未授权时全部能力 PERMISSION_DENIED", (() => {
  const r = OF.runScript(flow, "demo.lamp", { session: sess0 });
  return r && r.ok === false && r.error && r.error.code === "PERMISSION_DENIED";
})(), J(OF.runScript(flow, "demo.lamp", { session: sess0 })));

const sess1 = OF.createScriptSession(flow, { grants: { "demo.lamp": ["card.read", "vars.read", "vars.write", "ui.toast"] }, runId: "imported" });
const toasts = [];
sess1.onToast = x => toasts.push(x);
const run1 = OF.runScript(flow, "demo.lamp", { session: sess1 });
t("E 授权后脚本可读卡、写自身作用域 vars、发 toast", run1.ok === true &&
  run1.value && run1.value.k === "灯下试剑" && run1.value.v === 42 &&
  toasts.some(x => /灯下/.test(x)), J(run1));
t("E 脚本写入真实落到卡作用域（不污染其它卡）", (() => {
  const sc = V.scopeKey("imported", flow.card.name);
  const doc = V.load(sc) || {};
  const other = V.load(V.scopeKey("imported", "别的卡")) || {};
  return doc && doc.角色状态 && doc.角色状态.母亲 && doc.角色状态.母亲.亲密度 === 42 &&
    Object.keys(other).length === 0;
})(), J(V.load(V.scopeKey("imported", flow.card.name))));
const runEsc = OF.runScript(flow, "demo.escape", { session: sess1 });
t("E 越界写入被 vars/replay 适配层拒绝（OUT_OF_BOUNDS）", runEsc.ok === false &&
  runEsc.error && runEsc.error.code === "OUT_OF_BOUNDS", J(runEsc));
t("E 越权探针：沙盒内无 window/DOM/Key/localStorage", (() => {
  /* 用独立会话：sess1 里的 demo.escape 已因越界写入触发熔断，复用它所有后续 run
   * 都会直接 CIRCUIT_OPEN，探针根本进不了沙箱。 */
  const probeSess = OF.createScriptSession(flow, { grants: { "demo.lamp": ["card.read", "vars.read", "vars.write", "ui.toast"] }, runId: "imported" });
  const probe = OF.runScript(flow, "demo.lamp", { session: probeSess, source: `
    function attempt(fn){ try { return { ok: true, v: typeof fn() }; }
      catch(e){ return { ok: false, code: String(e && (e.code || e.name) || "ERR") }; } }
    return {win: typeof window, doc: typeof document, ls: typeof localStorage,
            key: typeof LLM_API_KEY,
            host: attempt(function(){ return fusheng.vars.read.constructor("return typeof window")(); })};` });
  /* 宿主逃逸：constructor 必须被拦（抛错）或至少拿不到宿主 window；
   * 两者任一都算隔离成立，拿不到“真的 window”才是关键。 */
  const hostBlocked = probe.ok === true && probe.value.host &&
    (probe.value.host.ok === false || probe.value.host.v === "undefined");
  return probe.ok === true && probe.value.win === "undefined" && probe.value.doc === "undefined" &&
    probe.value.ls === "undefined" && probe.value.key === "undefined" && hostBlocked;
})(), J(OF.runScript(flow, "demo.lamp", { session: sess1 })));

/* ---------- F vars/replay：初值、变更事件、重放一致性 ---------- */
t("F 初值映射：InitVar → 规范化 vars（个位数强转 + 点路径展开）", flow.vars && flow.vars.initial &&
  flow.vars.initial.角色状态 && flow.vars.initial.角色状态.母亲 &&
  flow.vars.initial.角色状态.母亲.亲密度 === 30 && flow.vars.initial.角色状态.关系 === "陌生", J(flow.vars && flow.vars.initial));
t("F 初值已播种到卡作用域（首写之前可读回）", (() => {
  /* 用一张全新 run 的链路快照验证播种：前面的脚本运行已经合法改写过同一个 scope
   * （亲密度 30→42），拿它去测“首写之前”只能测到 42。 */
  const fresh = OF.importCard(FIX, { runId: "seed-check" });
  const doc = V.load(V.scopeKey("seed-check", fresh.card.name)) || {};
  return doc.角色状态 && doc.角色状态.母亲 && doc.角色状态.母亲.亲密度 === 30;
})());
t("F 边界/枚举 schema 来自卡内 tavern_helper", !!(flow.vars && flow.vars.schema &&
  flow.vars.schema.bounds && flow.vars.schema.bounds["角色状态.母亲.亲密度"]), J(flow.vars && flow.vars.schema));

const MSGS = [
  { role: "assistant", mid: "m1", content: "她把剑收回鞘。<UpdateVariable><JSONPatch>[{\"op\":\"replace\",\"path\":\"/角色状态/母亲/亲密度\",\"value\":55}]</JSONPatch></UpdateVariable>" },
  { role: "assistant", mid: "m2", content: "母亲笑了。<UpdateVariable><JSONPatch>[{\"op\":\"replace\",\"path\":\"/角色状态/母亲/亲密度\",\"value\":999}]</JSONPatch></UpdateVariable>" },
  { role: "assistant", mid: "m3", content: "雪停了。<UpdateVariable><JSONPatch>[{\"op\":\"replace\",\"path\":\"/角色状态/母亲/亲密度\",\"value\":70}]</JSONPatch></UpdateVariable>" }
];
const rp = OF.replayVars(flow, MSGS, { runId: "imported", persist: false });
t("F 重放：合法变更生效、越界变更被拒", rp.ok === true && rp.vars.角色状态.母亲.亲密度 === 70 &&
  rp.rejected >= 1 && (rp.errors || []).some(e => /OUT_OF_BOUNDS/.test(J(e))), J({ v: rp.vars, rej: rp.rejected, err: rp.errors }));
t("F 重放：两次重放字节一致（快照重放一致）", (() => {
  const a = OF.replayVars(flow, MSGS, { runId: "imported", persist: false });
  const b = OF.replayVars(flow, MSGS, { runId: "imported", persist: false });
  return J(a.vars) === J(b.vars) && J(a.events) === J(b.events);
})());
t("F 变更事件带单调 seq 与来源", (() => {
  const ev = rp.events || [];
  return ev.length >= 2 && ev.every((e, i) => i === 0 || e.seq > ev[i - 1].seq) &&
    ev.every(e => e.type === "change" && e.path);
})(), J((rp.events || []).slice(0, 2)));

/* ---------- 入库与失败止损 ---------- */
const stored = OF.importAndStore(FIX, { runId: "imported" });
t("入库：卡片带报告入本地库且可再取", (() => {
  const list = CI.list();
  const card = list.find(c => c.name === "灯下试剑");
  return !!card && card.contentReport && card.inputReport && card.conversionReport &&
    typeof OF.reportText === "function";
})(), J((CI.list() || []).map(c => c.name)));
const bad = OF.importCard("{ bad json", { runId: "imported" });
t("止损：坏输入返回 rejected 报告而不是抛错", bad.ok === false && bad.report &&
  bad.report.status === "rejected" && bad.stages && bad.stages.length > 0, J(bad && bad.report && bad.report.status));
t("止损：无插件卡也能走完全链路", (() => {
  const plain = OF.importCard({ name: "素卡", description: "无插件", first_mes: "你好" }, { runId: "imported" });
  return plain.ok === true && plain.script.manifests.length === 0 &&
    plain.report.entries.every(e => e.path && e.reason);
})());

/* ---------- UI 入口可达 ---------- */
const HTML = fs.readFileSync(path.join(WWW, "index.html"), "utf8");
const APP = fs.readFileSync(path.join(WWW, "app.js"), "utf8") + fs.readFileSync(path.join(WWW, "js/app_shelf.js"), "utf8"); /* 导入流水线入口按钮已迁 app_shelf.js，面板定义仍在 app.js */
t("UI: index.html 加载 rp/importflow.js（顺序在 varsadapter 之后）", (() => {
  const i = HTML.indexOf('src="rp/importflow.js"');
  const j = HTML.indexOf('src="rp/varsadapter.js"');
  return i > 0 && j > 0 && j < i;
})());
t("UI: app.js 渲染导入链路报告（RP_IMPORTFLOW 消费）", /RP_IMPORTFLOW/.test(APP) &&
  /importflow/i.test(APP) && /reportText|stageSummary/.test(APP));
t("UI: 导入成功页给出「导入流水线」入口按钮", /importFlowPanel\(/.test(APP) &&
  /onclick="[^"]*importFlowPanel/.test(APP));
t("UI: 导入卡列表入口带报告与授权摘要", /importFlowSummaryHTML|flowSummary/.test(APP));
t("UI: 授权 UI 只按能力白名单渲染（无自由 JS）", (() => {
  const capAt = APP.indexOf("IMPORTFLOW_CAP_LABEL"); /* 白名单标签表在面板定义前，入口按钮已迁 app_shelf.js */
  const win = APP.slice(capAt, capAt + 9000);
  return /card\.read/.test(win) && /vars\.write/.test(win) && !/eval\(|new Function/.test(win);
})());
t("startup 源清单包含 importflow.js", (() => {
  const manifest = /<!-- STARTUP-SOURCES\n([\s\S]*?)\nEND-STARTUP-SOURCES -->/.exec(HTML);
  return !!manifest && /<script src="rp\/importflow\.js"><\/script>/.test(manifest[1]);
})());

console.log(`importflow: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
