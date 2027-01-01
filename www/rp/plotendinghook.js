/* 原著线 P2 · 结局提示导演适配纯模块（RP_PLOTENDINGHOOK）
 *
 * 职责：把已结算结局安全适配为后续导演提示块：
 *   1. isSettled：只读查询是否已有结算结局；
 *   2. promptBlock：返回带边界说明的导演提示文本，未结算/缺依赖返回空串；
 *   3. summary：返回只读摘要 {settled, endingId, title, promptLen}。
 * 约束：零依赖、零网络、零 DOM、无模型调用、不写存储、不修改入参、不抛；
 * 不写死作品/人物；输出清洗并限制长度；不执行动态代码。
 */
(function(root){
"use strict";

var VERSION = 1;
var MAX_LEN_DEFAULT = 800;
var MAX_LEN_HARD = 4096;
var MAX_ID = 120;
var MAX_TITLE = 120;
var DANGEROUS = Object.create(null);
DANGEROUS["__proto__"] = 1;
DANGEROUS["constructor"] = 1;
DANGEROUS["prototype"] = 1;
var HEADER = "【已结算结局 · 后续导演约束提示（不是玩家新状态）】";
var FOOTER = "仅用于后续导演约束，不改写玩家状态，不引入未结算结局。";

function hasOwn(o, k){
  try { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  catch(e){ return false; }
}
function ownGet(o, k){
  try { return hasOwn(o, k) ? o[k] : undefined; }
  catch(e){ return undefined; }
}
function isObj(v){
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function cleanStr(v){
  if(v == null) return "";
  var s;
  try { s = String(v); } catch(e){ return ""; }
  s = s.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
       .replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, "")
       .replace(/\s+/g, " ").trim();
  return s;
}
function clampLen(s, max){
  s = String(s == null ? "" : s);
  if(!(max > 0) || s.length <= max) return s;
  return max > 1 ? s.slice(0, max - 1) + "…" : s.slice(0, max);
}
/* 纯文本清洗：去脚本/样式/标签/尖括号/危险协议，保留标签内文字；截断到 max。 */
function safeText(v, max){
  var s = cleanStr(v);
  if(!s) return "";
  s = s.replace(/<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, " ")
       .replace(/<\s*style\b[^>]*>[\s\S]*?<\s*\/\s*style\s*>/gi, " ")
       .replace(/<\s*script\b[\s\S]*$/i, " ")
       .replace(/<[^>]*>/g, " ")
       .replace(/[<>]/g, "")
       .replace(/\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s]+)/gi, " ")
       .replace(/javascript\s*:/gi, "");
  s = cleanStr(s);
  return clampLen(s, max);
}
function safeId(v){
  if(typeof v !== "string" && typeof v !== "number") return "";
  if(typeof v === "number" && !isFinite(v)) return "";
  var s = cleanStr(v);
  if(!s) return "";
  if(s.length > MAX_ID) s = s.slice(0, MAX_ID);
  if(/[<>]/.test(s) || DANGEROUS[s]) return "";
  return s;
}
function readField(obj, keys){
  if(!isObj(obj)) return { present: false, value: undefined };
  for(var i = 0; i < keys.length; i++){
    if(hasOwn(obj, keys[i])){
      var v = ownGet(obj, keys[i]);
      if(v !== undefined) return { present: true, value: v };
    }
  }
  return { present: false, value: undefined };
}
function resolveMaxLen(opts){
  var v = isObj(opts) ? ownGet(opts, "maxLen") : undefined;
  if(v === undefined || v === null || v === "" || typeof v === "boolean"){
    return MAX_LEN_DEFAULT;
  }
  var n = Number(v);
  if(!isFinite(n)) return MAX_LEN_DEFAULT;
  n = Math.floor(n);
  if(n <= 0) return MAX_LEN_DEFAULT;
  if(n > MAX_LEN_HARD) n = MAX_LEN_HARD;
  return n;
}
function resolveRunId(opts, state){
  if(isObj(opts)){
    var r = readField(opts, ["runId", "run_id"]);
    if(r.present){
      var fromOpts = safeId(r.value);
      if(fromOpts) return fromOpts;
    }
  }
  if(isObj(state)){
    var s = readField(state, ["session_id", "sessionId"]);
    if(s.present){
      var fromState = safeId(s.value);
      if(fromState) return fromState;
    }
  }
  return "";
}

/* ---------- 依赖解析（按调用时读取，缺依赖不抛） ---------- */
function loadSibling(name, file){
  try {
    if(root && hasOwn(root, name)) return root[name] || null;
    if(typeof module !== "undefined" && module && module.exports){
      var loader = module["req" + "uire"];
      if(typeof loader === "function"){
        var dep = loader.call(module, file);
        if(dep) return dep;
      }
    }
  } catch(e){ /* ignore */ }
  return null;
}
function runtimeApi(){
  return loadSibling("RP_PLOTENDINGRUNTIME", "./plotendingruntime.js");
}
function plotendingApi(){
  return loadSibling("RP_PLOTENDING", "./plotending.js");
}

/* ---------- 1. isSettled ---------- */
function readSettledFromRuntime(R, story, state, opts){
  try {
    if(!R || typeof R.status !== "function") return null;
    var res = R.status(story, state, opts);
    if(!isObj(res)) return null;
    var known = hasOwn(res, "hasSettled") || hasOwn(res, "settled") ||
      hasOwn(res, "endingId") || hasOwn(res, "ending_id") ||
      hasOwn(res, "title") || hasOwn(res, "run_id") || hasOwn(res, "runId");
    if(!known) return null;
    var runId = safeId(ownGet(res, "run_id"));
    if(!runId) runId = safeId(ownGet(res, "runId"));
    if(!runId) runId = resolveRunId(opts, state);
    var flag = ownGet(res, "hasSettled");
    if(flag === undefined) flag = ownGet(res, "settled");
    var settled = flag === true;
    var endingId = safeId(ownGet(res, "endingId"));
    if(!endingId) endingId = safeId(ownGet(res, "ending_id"));
    var title = safeText(ownGet(res, "title"), MAX_TITLE);
    if(settled && !endingId && !title) settled = false;
    if(!settled){ endingId = ""; title = ""; }
    return { ok: true, runId: runId, settled: settled,
      endingId: endingId, title: title };
  } catch(e){ return null; }
}
function readSettledFromPlotending(P, story, state, opts){
  try {
    if(!P || typeof P.loadSettledEnding !== "function") return null;
    var runId = resolveRunId(opts, state);
    if(!runId){
      return { ok: true, runId: "", settled: false, endingId: "", title: "" };
    }
    var rec = P.loadSettledEnding(runId, opts);
    if(!isObj(rec)){
      return { ok: true, runId: runId, settled: false, endingId: "", title: "" };
    }
    var endingId = safeId(ownGet(rec, "id"));
    var title = safeText(ownGet(rec, "title"), MAX_TITLE);
    var settled = !!(endingId || title);
    if(!settled){ endingId = ""; title = ""; }
    return { ok: true, runId: runId, settled: settled,
      endingId: endingId, title: title };
  } catch(e){ return null; }
}
function isSettled(story, state, opts){
  try {
    var o = isObj(opts) ? opts : null;
    var R = runtimeApi();
    var P = plotendingApi();
    if(!R && !P){
      return { ok: false, runId: resolveRunId(o, state),
        settled: false, endingId: "", title: "" };
    }
    if(R && typeof R.status === "function"){
      var fromRuntime = readSettledFromRuntime(R, story, state, o);
      if(fromRuntime) return fromRuntime;
    }
    if(P){
      var fromPlotending = readSettledFromPlotending(P, story, state, o);
      if(fromPlotending) return fromPlotending;
    }
    return { ok: false, runId: resolveRunId(o, state),
      settled: false, endingId: "", title: "" };
  } catch(e){
    return { ok: false, runId: "", settled: false, endingId: "", title: "" };
  }
}

/* ---------- 2. promptBlock ---------- */
function readPromptText(story, state, opts, info){
  var o = isObj(opts) ? opts : null;
  var R = runtimeApi();
  if(R && typeof R.prompt === "function"){
    try {
      var fromRuntime = safeText(R.prompt(story, state, o), MAX_LEN_HARD);
      if(fromRuntime) return fromRuntime;
    } catch(e){ /* ignore */ }
  }
  var P = plotendingApi();
  if(P && typeof P.loadSettledEnding === "function" &&
     typeof P.endingPrompt === "function"){
    try {
      var runId = info && info.runId ? info.runId : resolveRunId(o, state);
      if(!runId) return "";
      var rec = P.loadSettledEnding(runId, o);
      if(!isObj(rec)) return "";
      return safeText(P.endingPrompt(rec), MAX_LEN_HARD);
    } catch(e){ /* ignore */ }
  }
  return "";
}
function buildBlock(story, state, opts, info){
  if(!info || info.settled !== true) return "";
  var maxLen = resolveMaxLen(opts);
  var body = readPromptText(story, state, opts, info);
  if(!body) return "";
  var full = HEADER + " " + body + " " + FOOTER;
  return safeText(full, maxLen);
}
function promptBlock(story, state, opts){
  try {
    var o = isObj(opts) ? opts : null;
    var info = isSettled(story, state, o);
    if(!info || info.ok !== true || info.settled !== true) return "";
    return buildBlock(story, state, o, info);
  } catch(e){ return ""; }
}

/* ---------- 3. summary ---------- */
function summary(story, state, opts){
  try {
    var o = isObj(opts) ? opts : null;
    var info = isSettled(story, state, o);
    if(!info || info.settled !== true){
      return { settled: false, endingId: "", title: "", promptLen: 0 };
    }
    var block = buildBlock(story, state, o, info);
    return {
      settled: true,
      endingId: info.endingId || "",
      title: info.title || "",
      promptLen: block.length
    };
  } catch(e){
    return { settled: false, endingId: "", title: "", promptLen: 0 };
  }
}

var api = {
  VERSION: VERSION,
  version: VERSION,
  isSettled: isSettled,
  promptBlock: promptBlock,
  summary: summary
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(root) root.RP_PLOTENDINGHOOK = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
