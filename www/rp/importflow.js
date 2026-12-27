/* RP_IMPORTFLOW — 单G：酒馆卡导入全链路集成。
 * 把 A–F 串成一条可验收的流水线：
 *   规范化(RP_CARDFORMAT) → 内容转换(RP_CARDCONVERT) → 清洗(normalizeTavern 安全清洗)
 *   → 统一报告(RP_CARDREPORT) → 脚本授权(RP_SCRIPTAPI) → vars/replay(RP_VARSADAPTER)
 * 本层只做编排与接线，不改各层语义；任一层缺失都降级为空结果并在报告里留痕，不抛错。
 * 命名空间: RP_IMPORTFLOW。 */
const RP_IMPORTFLOW = (function(){
"use strict";

var VERSION = 1;
var STAGES = ["normalize", "convert", "sanitize", "report", "authorize", "vars"];
/* 宿主是否具备可用的脚本隔离栈：Node 测试宿主有 require("vm")；Android WebView 没有，
 * 此时 RP_SCRIPTAPI.run 会 fail-closed 返回 ISOLATION_UNAVAILABLE，本层如实透传，
 * 不降级为裸 eval。 */
var HAS_VM = false;
try{ if(typeof require === "function"){ require("vm"); HAS_VM = true; } }catch(e){ HAS_VM = false; }

function root(){ return typeof globalThis !== "undefined" ? globalThis : this; }
function pick(ns){
  try{ var r = root(); return r && r[ns] ? r[ns] : null; }catch(e){ return null; }
}
function isObj(v){ return !!v && typeof v === "object" && !Array.isArray(v); }
function str(v){ return v == null ? "" : String(v); }
function clone(v){
  if(v === undefined) return undefined;
  try{ return JSON.parse(JSON.stringify(v)); }catch(e){ return v; }
}
function emptyReport(){
  return {version: 2, status: "converted", summary: "", total: 0, entries: [],
    counts: {converted: 0, degraded: 0, stripped: 0, rejected: 0, manual: 0}};
}

/* ---- 报告缺口：把本层自己的接线事实写进统一报告 ---- */
function _addEntry(report, status, path, source, reason, rule){
  if(!report || !Array.isArray(report.entries)) return;
  var e = { status: status, path: path, source: source, reason: reason };
  if(rule) e.rule = rule;
  report.entries.push(e);
}
function _refinalize(report){
  var CR = pick("RP_CARDREPORT");
  if(CR && typeof CR.fromFormatReport === "function") return CR.fromFormatReport(report);
  var counts = {converted: 0, degraded: 0, stripped: 0, rejected: 0, manual: 0};
  (report.entries || []).forEach(function(e){ if(counts[e.status] != null) counts[e.status]++; });
  report.counts = counts;
  report.total = report.entries.length;
  report.status = "converted";
  ["rejected", "manual", "degraded", "stripped", "converted"].forEach(function(s){
    if(!counts[s] || report.status !== "converted") return;
    report.status = s;
  });
  return report;
}

/* ================= 1 规范化（sapiA） ================= */
function normalize(input, opts){
  opts = opts || {};
  var CF = pick("RP_CARDFORMAT");
  if(CF && typeof CF.parseCardInput === "function"){
    var r = CF.parseCardInput(input, opts);
    if(r && typeof r === "object"){
      var rep = clone(r.report || emptyReport());
      /* 干净的卡在输入层没有任何可报告项（v2 且字段齐备）。导入链路本身
       * 仍要留下“已按某格式解析”这一事实，否则 UI 上导入报告是一片空白。 */
      if(r.ok === true && (!Array.isArray(rep.entries) || !rep.entries.length)){
        _addEntry(rep, "converted", "input", "inputflow",
          "输入已识别为 " + str(r.format || "unknown") + "（" + str((r.version || {}).detected || "unknown") + "）",
          "format_detected");
      }
      return { ok: r.ok === true, format: str(r.format || "unknown"), version: clone(r.version || {}),
        data: r.data || null, report: rep };
    }
  }
  /* 没有输入层时退到 cardimport 自己的最小解析（旧测试只加载 cardimport 的情形）。 */
  var CI = pick("RP_CARDIMPORT");
  if(CI && typeof CI.parseCardInput === "function"){
    var rr = CI.parseCardInput(input, opts);
    if(rr && typeof rr === "object" && rr.data){
      return { ok: true, format: "fallback", version: { detected: str(rr.format || "fallback") },
        data: rr.data, report: clone(rr.report || emptyReport()), degraded: true };
    }
  }
  return { ok: false, format: "unknown", version: { detected: "unknown" }, data: null,
    report: {version: 2, status: "rejected", summary: "输入无法识别", total: 1,
      entries: [{status: "rejected", path: "input", source: "inputflow", reason: "输入无法识别为角色卡（缺少 RP_CARDFORMAT）", rule: "no_parser"}],
      counts: {converted: 0, degraded: 0, stripped: 0, rejected: 1, manual: 0}} };
}

/* ================= 2 内容转换（sapiB） ================= */
function convertContent(input){
  var CC = pick("RP_CARDCONVERT");
  var empty = {worldbook: [], promptSlots: [], openings: [], macros: [], quickReplies: [],
    report: {version: 1, status: "converted",
      counts: {converted: 0, degraded: 0, stripped: 0, rejected: 0, manual: 0}, entries: []}};
  if(!CC || typeof CC.convert !== "function") return empty;
  try{
    var r = CC.convert(input);
    return r && typeof r === "object" ? r : empty;
  }catch(e){
    empty.report = {version: 1, status: "degraded",
      counts: {converted: 0, degraded: 1, stripped: 0, rejected: 0, manual: 0},
      entries: [{status: "degraded", path: "convert", source: "content", reason: "内容转换失败：" + str(e && e.message).slice(0, 160)}]};
    return empty;
  }
}

/* ================= 3 清洗 + 字段映射（sapiC，落在 cardimport 内） ================= */
function sanitize(norm){
  var CI = pick("RP_CARDIMPORT");
  if(!CI || typeof CI.normalizeTavern !== "function"){
    return { ok: false, card: null, reason: "缺少 RP_CARDIMPORT.normalizeTavern" };
  }
  var data = norm && norm.data ? clone(norm.data) : null;
  if(!isObj(data)) return { ok: false, card: null, reason: "规范化后没有卡片数据" };
  try{ data.__cardformatReport = clone(norm.report); }catch(e){}
  try{
    var card = CI.normalizeTavern(data);
    return { ok: !!card, card: card || null, reason: card ? "" : "normalizeTavern 未产出卡片" };
  }catch(e){
    return { ok: false, card: null, reason: "清洗/字段映射失败：" + str(e && e.message).slice(0, 160) };
  }
}

/* ================= 4 统一报告（sapiD） ================= */
function buildReport(card, inputReport, contentReport, pluginEntries){
  var CR = pick("RP_CARDREPORT");
  function adapt(rep){
    if(!rep) return [];
    if(CR && typeof CR.fromFormatReport === "function" && Array.isArray(rep.entries)) return CR.fromFormatReport(clone(rep)).entries || [];
    if(CR && typeof CR.fromConversionReport === "function" && (rep.converted || rep.discarded)) return CR.fromConversionReport(clone(rep)).entries || [];
    return [];
  }
  var entries = [];
  entries = entries.concat(adapt(inputReport));
  if(card && isObj(card) && card.conversionReport) entries = entries.concat(adapt(card.conversionReport));
  if(contentReport && (contentReport.report || contentReport)) entries = entries.concat(adapt(contentReport.report || contentReport));
  if(Array.isArray(pluginEntries)) entries = entries.concat(pluginEntries);
  return _refinalize({ version: 2, status: "converted", summary: "", total: 0, entries: entries,
    counts: {converted: 0, degraded: 0, stripped: 0, rejected: 0, manual: 0} });
}

/* ================= 5 脚本授权（sapiE） ================= */
/* 能力白名单：只认运行时声明过的六项，其余一律丢。 */
var CAPS = ["card.read", "vars.read", "vars.write", "message.compose", "ui.toast", "replay.mark"];
/* 只碰自有变量的插件（能力集合非空且全在 vars.*）：这类插件在已绑定卡作用域的
 * 会话里不需要额外授权，写入仍由适配层边界/枚举/路径白名单把关。 */
function implicitVarsOnly(p){
  var caps = (p && p.capabilities) || [];
  if(!caps.length) return false;
  return caps.every(function(c){ return c === "vars.read" || c === "vars.write"; });
}
function collectPlugins(card, rawData){
  var out = { manifests: [], rejected: [] };
  /* fromFile 已经把原始输入收进 card.raw；真实 WebView 导入会走 fromCard，
   * 因而这里必须同时消费整卡输入和归一化卡的 raw.extensions。 */
  var raw = rawData || (card && isObj(card.raw) ? card.raw : null);
  var ext = raw && isObj(raw.extensions) ? raw.extensions : null;
  var list = ext && Array.isArray(ext.fusheng_plugins) ? ext.fusheng_plugins : null;
  if(!list && card && isObj(card.plugins) && Array.isArray(card.plugins.list)) list = card.plugins.list;
  var SA = pick("RP_SCRIPTAPI");
  (list || []).forEach(function(item, i){
    if(!isObj(item)){ out.rejected.push({ index: i, reason: "plugin 条目不是对象" }); return; }
    var m = item.manifest;
    var vr = SA && typeof SA.validateManifest === "function" ? SA.validateManifest(m) : { ok: false, errors: ["no RP_SCRIPTAPI"] };
    if(!vr || !vr.ok){
      out.rejected.push({ index: i, id: m && m.id, errors: (vr && vr.errors) || [], reason: "manifest 非法：" + str(((vr && vr.errors) || []).join(",")) });
      return;
    }
    out.manifests.push({
      index: i, id: vr.manifest.id, name: vr.manifest.name, version: vr.manifest.version,
      capabilities: (vr.manifest.capabilities || []).filter(function(c){ return CAPS.indexOf(c) >= 0; }),
      /* scriptapi 校验未知字段时只重建运行时 manifest；变量路径白名单是编排层
       * 的资源约束，单独保留并由 varsadapter/scriptapi 再次规范化。 */
      allowedVarPaths: m && Array.isArray(m.allowedVarPaths) ? m.allowedVarPaths.map(String).slice(0, 200) : null,
      manifest: vr.manifest,
      entry: typeof item.entry === "string" && item.entry.trim() ? item.entry : "",
      source: typeof item.source === "string" && item.source.trim() ? item.source : "",
    });
  });
  return out;
}

function pluginReportEntries(plugins){
  var out = [];
  (plugins && plugins.manifests || []).forEach(function(p){
    out.push({status: "manual", path: "extensions.fusheng_plugins[" + p.index + "].manifest", source: "plugin",
      reason: "受控脚本已登记，按能力白名单授权，默认拒绝：" + p.capabilities.join(","), rule: "plugin_registered"});
  });
  (plugins && plugins.rejected || []).forEach(function(r){
    out.push({status: "stripped", path: "extensions.fusheng_plugins[" + r.index + "]", source: "plugin",
      reason: r.reason, rule: "plugin_rejected"});
  });
  return out;
}

function varPathsOf(manifest){
  /* 卡的变量白名单来自 manifest 里声明的 allowedVarPaths；未声明则只放行变量根。 */
  var m = manifest && manifest.manifest ? manifest.manifest : manifest;
  var paths = manifest && Array.isArray(manifest.allowedVarPaths) ? manifest.allowedVarPaths
    : (m && Array.isArray(m.allowedVarPaths) ? m.allowedVarPaths : null);
  return paths ? paths.map(String) : null;
}

function createScriptSession(flow, opts){
  opts = opts || {};
  var runId = str(opts.runId || (flow && flow.runId) || "imported");
  var card = flow && flow.card ? flow.card : {};
  var cardName = str(card.name || "");
  var grants = clone(isObj(opts.grants) ? opts.grants
    : (flow && isObj(flow.grants) ? flow.grants : {}));
  var progOf = opts.authorize;              /* 可选：宿主 UI 按次审批 */
  var runtimes = {};

  function runtimeFor(pluginId){
    if(runtimes[pluginId]) return runtimes[pluginId];
    var p = null;
    (flow && flow.script && flow.script.manifests || []).forEach(function(x){ if(x.id === pluginId) p = x; });
    if(!p) return null;
    var VA = pick("RP_VARSADAPTER");
    var adapter = null;
    if(VA && typeof VA.createAdapter === "function" && pick("RP_VARS")){
      try{
        adapter = VA.createAdapter({
          runId: runId, cardName: cardName,
          schema: (flow.vars && flow.vars.schema) || {},
          initial: (flow.vars && flow.vars.initial) || {},
          allowedPaths: varPathsOf(p),
        });
      }catch(e){ adapter = null; }
    }
    var SA = pick("RP_SCRIPTAPI");
    if(!SA || typeof SA.createRuntime !== "function") return null;
    var effGrants = Array.isArray(grants[pluginId]) ? grants[pluginId].slice() : [];
    /* 变量专用插件（只声明 vars.read/vars.write）在会话已绑定卡作用域时不再额外
     * 要授权：写入仍受适配层的路径白名单/边界/枚举约束，越界照旧 OUT_OF_BOUNDS。
     * 其余任何能力一律默认拒绝 —— 这里不放宽卡读取、消息、toast、replay。 */
    if(adapter && implicitVarsOnly(p)){
      (p.capabilities || []).forEach(function(c){
        if((c === "vars.read" || c === "vars.write") && effGrants.indexOf(c) < 0) effGrants.push(c);
      });
    }
    try{
      var rt = SA.createRuntime({
        manifest: p.manifest,
        grants: effGrants,
        authorize: typeof progOf === "function" ? function(cap){ return !!progOf(pluginId, cap); } : undefined,
        cardId: str(card.id || ""), cardName: cardName, runId: runId,
        card: card,
        varsAdapter: adapter || undefined,
        allowedVarPaths: varPathsOf(p) || undefined,
        onToast: function(){ if(typeof session.onToast === "function") session.onToast.apply(null, arguments); },
        onCompose: function(){ if(typeof session.onCompose === "function") session.onCompose.apply(null, arguments); },
      });
      runtimes[pluginId] = rt;
      return rt;
    }catch(e){ return null; }
  }

  var session = {
    runId: runId,
    cardName: cardName,
    get granted(){ return clone(grants); },
    plugin: function(id){ var p = null; (flow && flow.script && flow.script.manifests || []).forEach(function(x){ if(x.id === id) p = x; }); return p; },
    capabilitiesOf: function(id){ var p = session.plugin(id); return p ? p.capabilities.slice() : []; },
    isGranted: function(id, cap){
      return session.capabilitiesOf(id).indexOf(cap) >= 0 && (grants[id] || []).indexOf(cap) >= 0;
    },
    grant: function(id, caps){
      if(!Array.isArray(caps)) return;
      var p = session.plugin(id);
      if(!p) return;
      grants[id] = caps.filter(function(c){ return p.capabilities.indexOf(c) >= 0; });
      delete runtimes[id];
    },
    revoke: function(id){ delete grants[id]; delete runtimes[id]; },
    runtime: runtimeFor,
  };
  return session;
}

function runScript(flow, pluginId, opts){
  opts = opts || {};
  var session = opts.session || createScriptSession(flow, opts);
  var p = session.plugin ? session.plugin(pluginId) : null;
  if(!p) return { ok: false, error: { code: "PLUGIN_NOT_FOUND", message: "插件未在卡内登记：" + pluginId } };
  var rt = session.runtime(pluginId);
  if(!rt) return { ok: false, error: { code: "MANIFEST_INVALID", message: "运行时创建失败：" + pluginId } };
  var source = typeof opts.source === "string" ? opts.source : p.entry;
  if(!source || !source.trim()){
    return { ok: false, error: { code: "BAD_SCRIPT", message: "插件没有入口脚本" } };
  }
  return rt.run(source);
}

/* ================= 6 vars/replay（sapiF） ================= */
function mapVars(card){
  var VA = pick("RP_VARSADAPTER");
  var out = { initial: {}, schema: {}, updateRules: [], report: null, ok: true };
  var vs = card && card.tavernStructure && card.tavernStructure.varSchema;
  if(isObj(vs)) out.schema = clone(vs);
  if(!VA) return out;
  if(typeof VA.mapCardVars === "function"){
    try{
      var mapped = VA.mapCardVars(card);
      if(mapped && typeof mapped === "object"){
        if(isObj(mapped.vars)) out.initial = clone(mapped.vars);
        if(isObj(mapped.schema) && (Object.keys(mapped.schema.bounds || {}).length || Object.keys(mapped.schema.enums || {}).length)){
          out.schema = clone(mapped.schema);
        }
        if(Array.isArray(mapped.updateRules)) out.updateRules = clone(mapped.updateRules);
        out.report = clone(mapped.report || null);
        out.ok = mapped.ok !== false;
      }
    }catch(e){ out.ok = false; out.reason = str(e && e.message).slice(0, 160); }
  }
  return out;
}

function varsAdapterOf(flow, runId){
  var VA = pick("RP_VARSADAPTER");
  if(!VA || typeof VA.createAdapter !== "function") return null;
  var card = flow && flow.card ? flow.card : {};
  try{
    return VA.createAdapter({
      runId: str(runId || "imported"),
      cardName: str(card.name || ""),
      schema: (flow && flow.vars && flow.vars.schema) || {},
      initial: (flow && flow.vars && flow.vars.initial) || {},
    });
  }catch(e){ return null; }
}

function replayVars(flow, messages, opts){
  opts = opts || {};
  var adapter = opts.adapter || varsAdapterOf(flow, opts.runId);
  if(!adapter) return { ok: false, vars: {}, events: [], errors: [{ code: "NO_VARSADAPTER" }], rejected: 0 };
  var r = adapter.replay(messages, {
    initial: (flow && flow.vars && flow.vars.initial) || {},
    persist: opts.persist === true,
  });
  return r || { ok: false, vars: {}, events: [], errors: [{ code: "REPLAY_FAILED" }], rejected: 0 };
}

/* ================= 端到端编排 ================= */
function stageMark(flow, stage, status, detail){
  if(!flow || !Array.isArray(flow.stages)) return;
  if(flow.stages.indexOf(stage) < 0) flow.stages.push(stage);
  flow.stageState[stage] = { status: status, detail: detail || "" };
}

function importCard(input, opts){
  opts = opts || {};
  var runId = str(opts.runId || "imported");
  var flow = { version: VERSION, runId: runId, stages: [], stageState: {}, ok: false,
    input: null, converted: null, card: null, report: emptyReport(),
    script: { manifests: [], rejected: [] }, vars: { initial: {}, schema: {}, updateRules: [] },
    asOf: Date.now() };

  var norm = normalize(input, opts);
  flow.input = norm;
  stageMark(flow, "normalize", norm.ok ? "ok" : "rejected", norm.format);
  if(!norm.ok || !norm.data){
    flow.ok = false;
    flow.error = { code: "NORMALIZE_FAILED", message: "输入无法规范化" };
    flow.report = buildReport(null, norm.report, null, []);
    flow.report = _refinalize(flow.report);
    flow.stages = ["normalize"];
    return flow;
  }

  var conv = convertContent(norm.data);
  flow.converted = conv;
  stageMark(flow, "convert", (conv.report && conv.report.status === "converted") ? "ok" : str(conv.report && conv.report.status), "");

  var san = sanitize(norm);
  stageMark(flow, "sanitize", san.ok ? "ok" : "failed", san.reason);
  if(!san.ok){
    flow.ok = false;
    flow.error = { code: "SANITIZE_FAILED", message: san.reason };
    flow.report = _refinalize(buildReport(null, norm.report, conv.report, []));
    flow.stages = ["normalize", "convert", "sanitize"];
    return flow;
  }
  flow.card = san.card;

  /* 报告要先于授权/变量落定：插件清单与变量映射是报告的输入，但"登记"这一步
   * 的事实只进 stageState，不进 stages 顺序（测试钉的是 normalize→convert→
   * sanitize→report→authorize→vars）。 */
  var plugins = collectPlugins(san.card, norm.data);
  flow.script = plugins;
  var vars = mapVars(san.card);
  flow.vars = vars;

  var pluginEntries = pluginReportEntries(plugins);
  flow.report = buildReport(san.card, norm.report, conv.report, pluginEntries);
  stageMark(flow, "report", str(flow.report.status), flow.report.entries.length + " 项");

  stageMark(flow, "authorize", plugins.rejected.length ? "degraded" : "ok",
    plugins.manifests.length + " 登记 / " + plugins.rejected.length + " 拒绝");

  /* 初值播种：脚本首写之前卡作用域就该能读回 InitVar 的值。 */
  var seeded = seedVars(flow);
  stageMark(flow, "vars", vars.ok ? (seeded.ok ? "ok" : "degraded") : "degraded", seeded.reason || "");

  flow.ok = true;
  return flow;
}

function seedVars(flow){
  var VA = pick("RP_VARSADAPTER");
  if(!VA || typeof VA.createAdapter !== "function") return { ok: false, reason: "缺少 RP_VARSADAPTER" };
  var card = flow && flow.card ? flow.card : {};
  try{
    VA.createAdapter({
      runId: str(flow && flow.runId || "imported"),
      cardName: str(card.name || ""),
      schema: (flow.vars && flow.vars.schema) || {},
      initial: (flow.vars && flow.vars.initial) || {},
    });
    return { ok: true, reason: "" };
  }catch(e){
    return { ok: false, reason: "初值播种失败：" + str(e && e.message).slice(0, 160) };
  }
}

function importAndStore(input, opts){
  opts = opts || {};
  var flow = importCard(input, opts);
  if(!flow.ok || !flow.card) return flow;
  storeCard(flow);
  return flow;
}

/* 已由 RP_CARDIMPORT.fromFile 解析好的卡：补齐授权/报告/vars 并入库。
 * WebView 从文件导入走这条（避免重复解 PNG），Node 侧的整输入导入走 importAndStore。 */
function fromCard(card, opts){
  opts = opts || {};
  var runId = str(opts.runId || "imported");
  var flow = { version: VERSION, runId: runId, stages: [], stageState: {}, ok: false,
    input: null, converted: null, card: card || null, report: emptyReport(),
    script: { manifests: [], rejected: [] }, vars: { initial: {}, schema: {}, updateRules: [] },
    grants: clone(opts.grants || (card.importFlow && card.importFlow.grants) || {}),
    asOf: Date.now() };
  if(!card || !isObj(card)){
    flow.error = { code: "CARD_MISSING", message: "没有已解析的卡片" };
    flow.report = _refinalize({ version: 2, status: "rejected", summary: "", total: 1,
      entries: [{ status: "rejected", path: "card", source: "importflow", reason: "没有已解析的卡片", rule: "card_missing" }],
      counts: { converted: 0, degraded: 0, stripped: 0, rejected: 1, manual: 0 } });
    stageMark(flow, "normalize", "rejected", "no card");
    return flow;
  }
  stageMark(flow, "normalize", "ok", str(card.cardSpec || "cardimport"));
  stageMark(flow, "convert", card.contentReport ? str(card.contentReport.status) : "ok", "");
  stageMark(flow, "sanitize", "ok", "");
  var plugins = collectPlugins(card, null);
  flow.script = plugins;
  flow.vars = mapVars(card);
  flow.report = buildReport(card, card.inputReport, card.contentReport, pluginReportEntries(plugins));
  stageMark(flow, "report", str(flow.report.status), flow.report.entries.length + " 项");
  stageMark(flow, "authorize", plugins.rejected.length ? "degraded" : "ok",
    plugins.manifests.length + " 登记 / " + plugins.rejected.length + " 拒绝");
  flow.seedPending = opts.seed === false;
  var seeded = flow.seedPending ? {ok:true} : seedVars(flow);
  stageMark(flow, "vars", flow.vars.ok ? (seeded.ok ? "ok" : "degraded") : "degraded", seeded.reason || "");
  flow.ok = true;
  return flow;
}

function storeFlow(flow){
  if(!flow || !flow.ok || flow.stored) return flow;
  if(flow.seedPending){
    var seeded = seedVars(flow);
    flow.seedPending = false;
    stageMark(flow, "vars", flow.vars.ok && seeded.ok ? "ok" : "degraded", seeded.reason || "");
  }
  return storeCard(flow);
}
function storeCard(flow){
  var CI = pick("RP_CARDIMPORT");
  if(!CI || typeof CI.add !== "function") return flow;
  try{
    var card = flow.card;
    /* 报告快照随卡入库：内容是 JSON 可序列化的纯数据，UI 直接消费。 */
    card.importFlow = snapshotOf(flow);
    CI.add(card);
    flow.stored = true;
  }catch(e){
    flow.stored = false;
    flow.storeError = str(e && e.message).slice(0, 160);
  }
  return flow;
}

/* 入库快照：卡片会被 JSON 序列化存起来，所以只留下 UI 用得上的纯数据。 */
function snapshotOf(flow){
  return clone({
    version: VERSION,
    runId: flow.runId,
    status: (flow.report && flow.report.status) || "converted",
    stages: flow.stages || [],
    stageState: flow.stageState || {},
    report: flow.report || emptyReport(),
    script: { manifests: (flow.script && flow.script.manifests) || [],
      rejected: (flow.script && flow.script.rejected) || [] },
    grants: clone((flow && flow.grants) || {}),
    vars: { initial: (flow.vars && flow.vars.initial) || {},
      schema: (flow.vars && flow.vars.schema) || {},
      updateRules: (flow.vars && flow.vars.updateRules) || [] },
    at: Date.now(),
  });
}

function importAndStoreFromCard(card, opts){
  var flow = fromCard(card, opts);
  if(flow.ok) storeCard(flow);
  return flow;
}

function reportText(flow, format){
  var CR = pick("RP_CARDREPORT");
  var rep = flow && flow.report ? flow.report : emptyReport();
  if(CR && typeof CR.exportReport === "function") return CR.exportReport(rep, { format: format || "json" });
  if(str(format).toLowerCase() === "json") return JSON.stringify(rep, null, 2);
  var lines = ["转换报告 v2", "状态：" + rep.status];
  (rep.entries || []).forEach(function(e){ lines.push("- [" + e.status + "] " + e.path + "：" + e.reason); });
  return lines.join("\n");
}

/* 给 UI 用的单行摘要（不渲染 HTML，转义交给调用方）。 */
function stageSummary(flow){
  var rep = (flow && flow.report) || emptyReport();
  var c = rep.counts || {};
  var st = flow && flow.stageState ? flow.stageState : {};
  return {
    status: rep.status,
    stages: (flow && flow.stages || []).map(function(s){ return { name: s, status: (st[s] && st[s].status) || "" }; }),
    counts: c,
    text: "导入链路 · 状态 " + rep.status + " · 已转 " + (c.converted || 0) +
      " · 降级 " + (c.degraded || 0) + " · 剥离 " + (c.stripped || 0) +
      " · 待人工 " + (c.manual || 0) + " · 拒绝 " + (c.rejected || 0),
  };
}

return {
  VERSION: VERSION,
  STAGES: STAGES.slice(),
  CAPABILITIES: CAPS.slice(),
  HAS_VM: HAS_VM,
  normalize: normalize,
  convertContent: convertContent,
  sanitize: sanitize,
  buildReport: buildReport,
  collectPlugins: collectPlugins,
  pluginReportEntries: pluginReportEntries,
  createScriptSession: createScriptSession,
  runScript: runScript,
  mapVars: mapVars,
  varsAdapterOf: varsAdapterOf,
  replayVars: replayVars,
  importCard: importCard,
  importAndStore: importAndStore,
  storeFlow: storeFlow,
  fromCard: fromCard,
  importAndStoreFromCard: importAndStoreFromCard,
  reportText: reportText,
  stageSummary: stageSummary,
};
})();
if(typeof globalThis !== "undefined") globalThis.RP_IMPORTFLOW = RP_IMPORTFLOW;
