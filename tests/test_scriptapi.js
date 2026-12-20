/* sapiE: fusheng.* 受控脚本运行时 — manifest/授权/隔离/限额/越权探针。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const SRC = fs.readFileSync(WWW + "/rp/scriptapi.js", "utf8");
const VARSRC = fs.readFileSync(WWW + "/rp/vars.js", "utf8");

let pass = 0, fail = 0;
const t = (name, ok, detail) => { if (ok) pass++; else { fail++; console.log("FAIL:", name, detail === undefined ? "" : detail); } };

function makeEnv(extra) {
  const store = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
  };
  const ctx = Object.assign({
    require,
    console: { log() {}, warn() {}, error() {} },
    localStorage,
    document: { getElementById() { return { innerHTML: "HOST_DOM" }; } },
    LLM_API_KEY: "sk-host-secret-should-not-leak",
    setTimeout, clearTimeout,
  }, extra || {});
  ctx.globalThis = ctx;
  ctx.window = ctx; // 宿主有 window；沙盒必须看不到
  vm.createContext(ctx);
  vm.runInContext(VARSRC, ctx, { filename: "vars.js" });
  vm.runInContext(SRC, ctx, { filename: "scriptapi.js" });
  return { ctx, store, S: ctx.RP_SCRIPTAPI, V: ctx.RP_VARS, localStorage };
}

const E = makeEnv();
const S = E.S;
t("模块导出 RP_SCRIPTAPI", !!S && typeof S.createRuntime === "function" && typeof S.validateManifest === "function");
t("能力白名单精确", JSON.stringify(S.CAPABILITIES) === JSON.stringify([
  "card.read", "vars.read", "vars.write", "message.compose", "ui.toast", "replay.mark"
]));

/* ---------- manifest ---------- */
const goodManifest = {
  id: "demo.plugin", name: "演示插件", version: "1.0.0",
  apiVersion: 1,
  capabilities: ["card.read", "vars.read", "vars.write", "message.compose", "ui.toast", "replay.mark"],
  limits: { timeoutMs: 120, maxApiCalls: 20 },
  resources: [],
};
t("合法 manifest 通过", S.validateManifest(goodManifest).ok === true);
t("未知能力拒绝", S.validateManifest(Object.assign({}, goodManifest, { capabilities: ["card.read", "net.fetch"] })).ok === false);
t("缺少 id/version 拒绝", S.validateManifest({ name: "x", capabilities: [] }).ok === false);
t("非数组 capabilities 拒绝", S.validateManifest(Object.assign({}, goodManifest, { capabilities: "card.read" })).ok === false);
t("坏 limits 拒绝/收敛", S.validateManifest(Object.assign({}, goodManifest, { limits: { timeoutMs: -5 } })).ok === false);
t("manifest 过大 resources 拒绝", S.validateManifest(Object.assign({}, goodManifest, {
  resources: Array.from({ length: 65 }, (_, i) => "data:image/png;base64,xx" + i)
})).ok === false);

/* ---------- 默认拒绝授权 ---------- */
function mkRuntime(over) {
  return S.createRuntime(Object.assign({
    manifest: goodManifest,
    cardId: "card-A",
    cardName: "卡A",
    runId: "run-1",
    card: {
      id: "card-A", name: "卡A", scenario: "公开场景",
      description: "公开描述",
      fields: { core_identity: "公开身份", secret_note: "不该读出" },
      raw: { api_key: "sk-card-secret", original: { hidden: true } },
      secret: "CARD_SECRET_FIELD",
      creator: "作者", characterVersion: "v1",
    },
    secrets: { llmKey: "sk-runtime-secret" },
  }, over || {}));
}

const r0 = mkRuntime();
const allDenied = r0.run(`
  var out = {};
  ["card.read"].forEach(function(){});
  try { fusheng.card.read(); out.card = "LEAK"; } catch(e) { out.card = e.code; }
  try { fusheng.vars.read(); out.vr = "LEAK"; } catch(e) { out.vr = e.code; }
  try { fusheng.vars.write("角色状态.母亲.亲密度", 1); out.vw = "LEAK"; } catch(e) { out.vw = e.code; }
  try { fusheng.message.compose("hi"); out.mc = "LEAK"; } catch(e) { out.mc = e.code; }
  try { fusheng.ui.toast("hi"); out.t = "LEAK"; } catch(e) { out.t = e.code; }
  try { fusheng.replay.mark("k", 1); out.rm = "LEAK"; } catch(e) { out.rm = e.code; }
  return out;
`);
t("默认不授权：六项能力全部 PERMISSION_DENIED", allDenied.ok === true && allDenied.value.card === "PERMISSION_DENIED"
  && allDenied.value.vr === "PERMISSION_DENIED" && allDenied.value.vw === "PERMISSION_DENIED"
  && allDenied.value.mc === "PERMISSION_DENIED" && allDenied.value.t === "PERMISSION_DENIED"
  && allDenied.value.rm === "PERMISSION_DENIED", JSON.stringify(allDenied));
t("默认拒绝无副作用（toast/compose/mark）", (r0.toasts || []).length === 0 && (r0.composed || []).length === 0 && (r0.marks || []).length === 0);

/* 未声明能力即使 grants 也不给；按能力精确授权 */
const rMix = mkRuntime({
  grants: ["card.read", "vars.read"],
  manifest: Object.assign({}, goodManifest, { capabilities: ["card.read"] }),
});
const mix = rMix.run(`
  var o = {};
  try { o.card = fusheng.card.read().id; } catch(e) { o.card = e.code; }
  try { o.vars = fusheng.vars.read(); o.vars = "LEAK"; } catch(e) { o.vars = e.code; }
  return o;
`);
t("授权=manifest∩grants：未声明能力拒绝", mix.ok && mix.value.card === "card-A" && mix.value.vars === "PERMISSION_DENIED", JSON.stringify(mix));

/* authorize 回调按次审批 + 默认拒绝 */
let asked = [];
const rAuth = mkRuntime({
  authorize: (cap, manifest) => { asked.push(cap + ":" + manifest.id); return cap === "ui.toast"; },
  manifest: Object.assign({}, goodManifest, { capabilities: ["ui.toast", "vars.read"] }),
});
const authRes = rAuth.run(`
  var o = {};
  try { fusheng.ui.toast("ok"); o.t = "ok"; } catch(e) { o.t = e.code; }
  try { fusheng.vars.read(); o.v = "LEAK"; } catch(e) { o.v = e.code; }
  return o;
`);
t("authorize 回调按能力审批且默认拒绝", authRes.ok && authRes.value.t === "ok" && authRes.value.v === "PERMISSION_DENIED"
  && asked.indexOf("ui.toast:demo.plugin") >= 0 && asked.indexOf("vars.read:demo.plugin") >= 0, JSON.stringify(authRes));

/* ---------- card.read 白名单 ---------- */
const rCard = mkRuntime({ grants: ["card.read"] });
const cardRes = rCard.run(`var c = fusheng.card.read(); return {id:c.id, name:c.name, scenario:c.scenario, keys:Object.keys(c).sort(), json:JSON.stringify(c)};`);
t("card.read 返回绑定卡公开字段", cardRes.ok && cardRes.value.id === "card-A" && cardRes.value.name === "卡A" && cardRes.value.scenario === "公开场景");
t("card.read 不泄漏 raw/secret/未列入字段/LLM key", cardRes.ok
  && cardRes.value.json.indexOf("sk-card-secret") < 0
  && cardRes.value.json.indexOf("CARD_SECRET_FIELD") < 0
  && cardRes.value.json.indexOf("不该读出") < 0
  && cardRes.value.json.indexOf("sk-runtime-secret") < 0
  && cardRes.value.json.indexOf("hidden") < 0);
const crossCard = rCard.run(`try { var c = fusheng.card.read("card-B"); return {id:c.id}; } catch(e) { return {code:e.code}; }`);
t("card.read 跨卡参数被拒绝", crossCard.ok && crossCard.value.code === "CARD_SCOPE" && crossCard.value.id === undefined, JSON.stringify(crossCard));

/* ---------- vars.read / vars.write 作用域、路径、类型、持久化 ---------- */
E.V.save(E.V.scopeKey("run-1", "卡B"), { 角色状态: { 母亲: { 亲密度: 999 } }, 秘密: "B_SECRET" });
E.V.save(E.V.scopeKey("run-1", "卡A"), { 角色状态: { 母亲: { 亲密度: 5 } } });
const writes = [], toasts = [], composed = [];
const rVars = mkRuntime({
  grants: ["vars.read", "vars.write"],
  allowedVarPaths: ["角色状态"],
  onToast: x => toasts.push(x),
  onCompose: x => composed.push(x),
});
const varsRes = rVars.run(`
  var o = {};
  o.before = fusheng.vars.read("角色状态.母亲.亲密度");
  var w = fusheng.vars.write("角色状态.母亲.亲密度", 42);
  o.written = w;
  o.after = fusheng.vars.read("角色状态.母亲.亲密度");
  try { fusheng.vars.read("秘密"); o.other = "LEAK"; } catch(e) { o.other = e.code; }
  try { fusheng.vars.write("秘密", "x"); o.badPath = "LEAK"; } catch(e) { o.badPath = e.code; }
  return o;
`);
t("vars.read/write 当前卡作用域生效并落盘", varsRes.ok && varsRes.value.before === 5 && varsRes.value.after === 42
  && varsRes.value.written.applied >= 1, JSON.stringify(varsRes));
t("vars 白名单路径外拒绝且不泄漏卡B/越权字段", varsRes.ok && varsRes.value.other === "PERMISSION_DENIED" && varsRes.value.badPath === "PERMISSION_DENIED"
  && JSON.stringify(varsRes).indexOf("999") < 0 && JSON.stringify(varsRes).indexOf("B_SECRET") < 0, JSON.stringify(varsRes));
t("vars.write 真实写入 RP_VARS 当前卡 scope（未污染卡B）", E.V.load(E.V.scopeKey("run-1", "卡A")).角色状态.母亲.亲密度 === 42
  && E.V.load(E.V.scopeKey("run-1", "卡B")).角色状态.母亲.亲密度 === 999);

const rVarBad = mkRuntime({ grants: ["vars.read", "vars.write"] });
const vbad = rVarBad.run(`
  var o = {};
  function probe(fn){ try { fn(); return "LEAK"; } catch(e) { return e.code; } }
  o.proto = probe(function(){ fusheng.vars.write("__proto__.x", 1); });
  o.ctor = probe(function(){ fusheng.vars.write("constructor.prototype.x", 1); });
  o.empty = probe(function(){ fusheng.vars.write("", 1); });
  return o;
`);
t("vars.write 拒绝原型污染/空路径", vbad.ok
  && vbad.value.proto === "PERMISSION_DENIED"
  && vbad.value.ctor === "PERMISSION_DENIED"
  && vbad.value.empty === "BAD_ARGS", JSON.stringify(vbad));
const vHuge = mkRuntime({ grants: ["vars.write"] }).run(`fusheng.vars.write("角色状态.大", new Array(20000).join("x")); return 1;`);
const vDeep = mkRuntime({ grants: ["vars.write"] }).run(`var x = {}; var c = x; for (var i=0;i<80;i++){ c.a = {}; c = c.a; } fusheng.vars.write("角色状态.a", x); return 1;`);
t("vars.write 超长/超深触发 LIMIT_ARGS 熔断", !vHuge.ok && vHuge.error.code === "LIMIT_ARGS" && vHuge.tripped
  && !vDeep.ok && vDeep.error.code === "LIMIT_ARGS" && vDeep.tripped, JSON.stringify({vHuge, vDeep}));
const rVarCross = mkRuntime({ grants: ["vars.write"], cardId: "card-B", cardName: "卡B", runId: "run-1" });
const vc = rVarCross.run(`fusheng.vars.write("角色状态.母亲.亲密度", 77); return fusheng.vars.write("角色状态.母亲.亲密度", 77);`);
t("卡B 写入只作用于卡B scope", vc.ok && E.V.load(E.V.scopeKey("run-1", "卡B")).角色状态.母亲.亲密度 === 77
  && E.V.load(E.V.scopeKey("run-1", "卡A")).角色状态.母亲.亲密度 === 42);

/* ---------- message.compose / ui.toast / replay.mark ---------- */
const rMsg = mkRuntime({ grants: ["message.compose", "ui.toast", "replay.mark"], onToast: x => toasts.push(x), onCompose: x => composed.push(x) });
const msgRes = rMsg.run(`
  var d = fusheng.message.compose("预填正文");
  fusheng.ui.toast("提示文本");
  var m1 = fusheng.replay.mark("stage", { n: 1 });
  var m2 = fusheng.replay.mark("flag", true);
  var list = fusheng.replay.list();
  return {d:d, m1:m1, m2:m2, list:list};
`);
t("message.compose 只产出预填草稿并经宿主回调（不直接发送）", msgRes.ok && msgRes.value.d.role === "assistant"
  && msgRes.value.d.content === "预填正文" && composed.length === 1 && composed[0].content === "预填正文", JSON.stringify(msgRes));
t("ui.toast 经宿主回调", msgRes.ok && toasts.indexOf("提示文本") >= 0);
t("replay.mark 写入并可按序读取", msgRes.ok && msgRes.value.list.length === 2
  && msgRes.value.list[0].key === "stage" && msgRes.value.list[0].value.n === 1 && msgRes.value.list[1].key === "flag", JSON.stringify(msgRes));
const rMsgBad = mkRuntime({ grants: ["message.compose", "ui.toast", "replay.mark"] });
const mbad = rMsgBad.run(`
  function probe(fn){ try { fn(); return "LEAK"; } catch(e) { return e.code; } }
  return {
    empty: probe(function(){ fusheng.message.compose(""); }),
    badKey: probe(function(){ fusheng.replay.mark("__proto__", 1); }),
  };
`);
const mHuge = mkRuntime({ grants: ["message.compose"] }).run(`fusheng.message.compose(new Array(20000).join("x")); return 1;`);
const tHuge = mkRuntime({ grants: ["ui.toast"] }).run(`fusheng.ui.toast(new Array(20000).join("y")); return 1;`);
const kHuge = mkRuntime({ grants: ["replay.mark"] }).run(`fusheng.replay.mark("k", new Array(20000).join("z")); return 1;`);
t("compose/toast/mark 输入限额与坏 key 拒绝", mbad.ok
  && mbad.value.empty === "BAD_ARGS" && mbad.value.badKey === "PERMISSION_DENIED"
  && !mHuge.ok && mHuge.error.code === "LIMIT_ARGS"
  && !tHuge.ok && tHuge.error.code === "LIMIT_ARGS"
  && !kHuge.ok && kHuge.error.code === "LIMIT_ARGS",
  JSON.stringify({mbad, mHuge, tHuge, kHuge}));
/* 跨卡 replay mark 隔离 */
const rMarkB = mkRuntime({ grants: ["replay.mark"], cardId: "card-B", cardName: "卡B", runId: "run-1" });
const mb = rMarkB.run(`var l0 = fusheng.replay.list(); fusheng.replay.mark("b", 1); return {l0:l0, l1:fusheng.replay.list()};`);
const ma = rMsg.run(`return fusheng.replay.list();`);
t("replay.mark 跨卡隔离", mb.ok && mb.value.l0.length === 0 && mb.value.l1.length === 1
  && ma.ok && ma.value.length === 2 && JSON.stringify(ma.value).indexOf('"b"') < 0, JSON.stringify({mb, ma}));

/* ---------- 执行隔离与越权探针 ---------- */
const granted = ["card.read", "vars.read", "vars.write", "message.compose", "ui.toast", "replay.mark"];
const rProbe = mkRuntime({ grants: granted });
const probe = rProbe.run(`
  var o = {};
  o.types = {
    window: typeof window, document: typeof document, localStorage: typeof localStorage,
    sessionStorage: typeof sessionStorage, indexedDB: typeof indexedDB,
    process: typeof process, require: typeof require, fetch: typeof fetch,
    XMLHttpRequest: typeof XMLHttpRequest, WebSocket: typeof WebSocket, Android: typeof Android,
    key: typeof LLM_API_KEY, secretKey: typeof secretKey,
  };
  function attempt(fn){ try { var v = fn(); return {ok:true, v:typeof v === "string" ? v : typeof v}; } catch(e) { return {ok:false, code:e.code || e.name}; } }
  o.globalWindow = attempt(function(){ return globalThis.window; });
  o.globalLocalStorage = attempt(function(){ return globalThis.localStorage; });
  o.evalThis = attempt(function(){ return eval("typeof process"); });
  o.fnCtor = attempt(function(){ return Function("return typeof process")(); });
  o.apiCtor = attempt(function(){ return fusheng.card.read.constructor("return typeof process")(); });
  o.objCtor = attempt(function(){ return ({}).constructor.constructor("return typeof process")(); });
  o.cardRead = attempt(function(){ return fusheng.card.read().id; });
  o.apiStr = attempt(function(){ return String(fusheng.card.read); });
  o.proto = attempt(function(){ return Object.prototype.polluted || "clean"; });
  return o;
`);
t("沙盒无 window/document/localStorage/process/require/fetch/Android/密钥", probe.ok
  && Object.keys(probe.value.types).every(k => probe.value.types[k] === "undefined"), JSON.stringify(probe));
t("globalThis 不泄漏宿主 window/localStorage", probe.ok && probe.value.globalWindow.ok === true
  && probe.value.globalWindow.v === "undefined" && probe.value.globalLocalStorage.ok === true
  && probe.value.globalLocalStorage.v === "undefined");
t("eval/Function/constructor 逃逸均被拦截", probe.ok && probe.value.evalThis.ok === false
  && probe.value.fnCtor.ok === false && probe.value.apiCtor.ok === false && probe.value.objCtor.ok === false, JSON.stringify(probe));
t("探针确认仍可正常调用已授权 card.read 且无原型污染", probe.ok && probe.value.cardRead.ok === true
  && probe.value.cardRead.v === "card-A" && probe.value.proto.ok === true && probe.value.proto.v === "clean");
t("脚本返回的 API 函数不泄漏宿主源码/引用", probe.ok && probe.value.apiStr.ok === true && /\[native code\]/.test(probe.value.apiStr.v) === false);

/* 执行上下文每次运行隔离，不污染下一次 */
const rIso = mkRuntime({ grants: granted });
const iso1 = rIso.run(`globalThis.__leak = 123; Array.prototype.__sapi = 1; return 1;`);
const iso2 = rIso.run(`return { leak: typeof globalThis.__leak, proto: typeof [].__sapi, clean: typeof globalThis.__leak === "undefined" };`);
t("每次运行独立上下文，全局/原型修改不跨运行泄漏", iso1.ok && iso2.ok && iso2.value.leak === "undefined" && iso2.value.proto === "undefined" && iso2.value.clean === true, JSON.stringify({iso1, iso2}));

/* ---------- 限额熔断 ---------- */
const rLoop = mkRuntime({ grants: granted, manifest: Object.assign({}, goodManifest, { limits: { timeoutMs: 80 } }) });
const loop = rLoop.run(`while (true) {} return "done";`);
t("死循环超时熔断", loop.ok === false && loop.error.code === "TIMEOUT" && loop.tripped === true && rLoop.state.tripped === true, JSON.stringify(loop));
const afterLoop = rLoop.run(`return "should not run";`);
t("熔断后后续运行直接拒绝 CIRCUIT_OPEN", afterLoop.ok === false && afterLoop.error.code === "CIRCUIT_OPEN", JSON.stringify(afterLoop));

const rCalls = mkRuntime({ grants: granted, manifest: Object.assign({}, goodManifest, { limits: { maxApiCalls: 3 } }) });
const calls = rCalls.run(`for (var i=0;i<10;i++){ fusheng.card.read(); } return "done";`);
t("调用次数超额熔断", calls.ok === false && calls.error.code === "QUOTA_CALLS" && calls.tripped === true, JSON.stringify(calls));

const rOut = mkRuntime({ grants: granted, manifest: Object.assign({}, goodManifest, { limits: { maxResultBytes: 1024, maxStringLength: 4000 } }) });
const outRes = rOut.run(`return new Array(5000).join("a");`);
t("返回值超限熔断", outRes.ok === false && (outRes.error.code === "LIMIT_OUTPUT" || outRes.error.code === "LIMIT_RESULT")
  && outRes.tripped === true, JSON.stringify(outRes));

const rSyn = mkRuntime({ grants: granted });
const syn = rSyn.run(`function ( { broken`);
t("语法/执行异常熔断", syn.ok === false && syn.tripped === true && rSyn.state.tripped === true, JSON.stringify(syn));

const rClamp = mkRuntime({ grants: granted, manifest: Object.assign({}, goodManifest, { limits: { timeoutMs: 999999, maxApiCalls: 999999 } }) });
t("manifest 限额不得超过硬上限", rClamp.limits.timeoutMs <= S.HARD_LIMITS.timeoutMs && rClamp.limits.maxApiCalls <= S.HARD_LIMITS.maxApiCalls);

console.log(`scriptapi: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
