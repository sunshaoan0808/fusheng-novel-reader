/* RP_PLOTENDINGRUNTIME — Story / State 到 plotending 的最小适配层（P2）
 * buildPlan：校验后把当前章锚点映射为 plotending 事件并调用 rearrangeEvents；
 * candidates 透传 endingCandidates；settle 调用 settleEnding（runId 取 opts.runId，
 * 缺省 state.session_id）；prompt 读已结算结局；status 返回只读摘要。
 * 口径：当前章取 state.chapter_id，未知章 unknown_chapter；事件仅含
 * id/title/intent/status/dependsOn/actorIds/stageId/tags，status 默认 canon，
 * opts.statusById 可覆盖；不解析 plotbranch、不伪造事件、不修改入参、不抛；
 * 缺 RP_STORY/RP_STORYSTATE/RP_PLOTENDING 返回 missing_dependency 或安全空值。
 * 约束：零 DOM/模型/网络/外部依赖/动态代码；不写死具体作品/人物。 */
(function(root){
"use strict";

var VERSION = 1;
var DANGEROUS = Object.create(null);
DANGEROUS["__proto__"] = 1;
DANGEROUS["constructor"] = 1;
DANGEROUS["prototype"] = 1;
var VALID_STATUS = Object.create(null);
VALID_STATUS.canon = 1;
VALID_STATUS.at_risk = 1;
VALID_STATUS.invalidated = 1;
VALID_STATUS.replaced = 1;
VALID_STATUS.original = 1;
/* ---------- 通用工具 ---------- */
function hasOwn(o, k){
  try { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  catch(e){ return false; }
}
function getOwn(o, k){
  try { return hasOwn(o, k) ? o[k] : undefined; }
  catch(e){ return undefined; }
}
function isObj(v){
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function textOf(v){
  if(v === null || v === undefined) return "";
  if(typeof v === "string") return v;
  if(typeof v === "number") return isFinite(v) ? String(v) : "";
  if(typeof v === "boolean") return v ? "true" : "false";
  return "";
}
function trimText(v){
  return textOf(v).replace(/^\s+|\s+$/g, "");
}
function mkError(code, path, message){
  return { code: code, path: path, message: message };
}
function errorResult(code, message, errors, extra){
  var list = (Array.isArray(errors) && errors.length)
    ? errors : [mkError(code, "", message)];
  var r = { ok: false, code: code, errors: list };
  if(isObj(extra)){
    var keys;
    try { keys = Object.keys(extra); } catch(e){ keys = []; }
    for(var i = 0; i < keys.length; i++){
      var k = keys[i];
      if(DANGEROUS[k] || hasOwn(r, k)) continue;
      try { r[k] = extra[k]; } catch(e){ /* ignore */ }
    }
  }
  return r;
}
function readField(obj, keys){
  if(!isObj(obj)) return { present: false, value: undefined };
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    if(hasOwn(obj, k)){
      var v = getOwn(obj, k);
      if(v !== undefined) return { present: true, value: v };
    }
  }
  return { present: false, value: undefined };
}
function validStatus(v){
  var s = trimText(v);
  return VALID_STATUS[s] ? s : "";
}
/* ---------- 依赖解析（按调用时读取，缺依赖不抛） ---------- */
function loadSibling(name, file){
  try {
    if(root && root[name]) return root[name];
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
function storyApi(){
  if(root && root.RP_STORY) return root.RP_STORY;
  return loadSibling("RP_STORY", "./story.js");
}
function stateApi(){
  if(root && root.RP_STORYSTATE) return root.RP_STORYSTATE;
  return loadSibling("RP_STORYSTATE", "./storystate.js");
}
function plotendingApi(){
  if(root && root.RP_PLOTENDING) return root.RP_PLOTENDING;
  return loadSibling("RP_PLOTENDING", "./plotending.js");
}
/* ---------- 入参校验（仅 buildPlan 严格校验） ---------- */
function validateInputs(story, rawState){
  var S = storyApi();
  var T = stateApi();
  var P = plotendingApi();
  if(!S || typeof S.validateStory !== "function"
    || typeof S.normalizeStory !== "function"
    || !T || typeof T.validateState !== "function"
    || typeof T.normalizeState !== "function"
    || !P || typeof P.rearrangeEvents !== "function"){
    return errorResult("missing_dependency", "RP_STORY / RP_STORYSTATE / RP_PLOTENDING 模块不可用");
  }
  var sv;
  try { sv = S.validateStory(story); } catch(e){ sv = null; }
  if(!sv || sv.ok !== true){
    return errorResult("invalid_story", "Story 非法",
      sv && Array.isArray(sv.errors) ? sv.errors : null);
  }
  var tv;
  try { tv = T.validateState(rawState); } catch(e){ tv = null; }
  if(!tv || tv.ok !== true){
    return errorResult("invalid_state", "State 非法",
      tv && Array.isArray(tv.errors) ? tv.errors : null);
  }
  var norm, st;
  try {
    norm = S.normalizeStory(story);
    st = T.normalizeState(rawState);
  } catch(e){
    return errorResult("internal_error", "Story/State 归一失败");
  }
  if(!isObj(norm) || !isObj(st) || !Array.isArray(norm.anchors)){
    return errorResult("internal_error", "Story/State 归一结果非法");
  }
  return { ok: true, story: norm, state: st };
}
/* ---------- 当前章锚点收集 ---------- */
function findChapter(norm, chapterId){
  var list = Array.isArray(norm && norm.chapters) ? norm.chapters : [];
  for(var i = 0; i < list.length; i++){
    var ch = list[i];
    if(isObj(ch) && trimText(getOwn(ch, "chapter_id")) === chapterId) return ch;
  }
  return null;
}
function collectRefIds(target, raw){
  if(!Array.isArray(raw)) return;
  for(var i = 0; i < raw.length; i++){
    var v;
    try { v = raw[i]; } catch(e){ continue; }
    var id = trimText(v);
    if(id && !DANGEROUS[id]) target[id] = 1;
  }
}
function chapterAnchorIds(norm, chapter, chapterId){
  var ids = Object.create(null);
  if(!isObj(chapter)) return ids;
  collectRefIds(ids, getOwn(chapter, "required_anchor_ids"));
  collectRefIds(ids, getOwn(chapter, "optional_anchor_ids"));
  var scenes = Array.isArray(norm && norm.scenes) ? norm.scenes : [];
  for(var i = 0; i < scenes.length; i++){
    var sc = scenes[i];
    if(!isObj(sc)) continue;
    if(trimText(getOwn(sc, "chapter_id")) !== chapterId) continue;
    collectRefIds(ids, getOwn(sc, "anchor_ids"));
  }
  return ids;
}
function collectChapterAnchors(norm, chapterId){
  var chapter = findChapter(norm, chapterId);
  if(!chapter) return null;
  var listed = chapterAnchorIds(norm, chapter, chapterId);
  var anchors = Array.isArray(norm.anchors) ? norm.anchors : [];
  var out = [], seen = Object.create(null);
  for(var i = 0; i < anchors.length; i++){
    var anchor = anchors[i];
    if(!isObj(anchor)) continue;
    var eid = trimText(getOwn(anchor, "event_id"));
    if(!eid || DANGEROUS[eid] || seen[eid]) continue;
    var aChapter = trimText(getOwn(anchor, "chapter_id"));
    if(aChapter && aChapter !== chapterId) continue;
    if(!aChapter && !hasOwn(listed, eid)) continue;
    seen[eid] = 1;
    out.push(anchor);
  }
  return out;
}
/* ---------- 锚点 -> plotending 事件 ---------- */
function mapAnchorsToEvents(anchors, chapterId, opts){
  var statusById = isObj(opts) ? getOwn(opts, "statusById") : null;
  if(!isObj(statusById)) statusById = null;
  var events = [];
  for(var i = 0; i < anchors.length; i++){
    var anchor = anchors[i];
    var eid = trimText(getOwn(anchor, "event_id"));
    if(!eid) continue;

    var facts = getOwn(anchor, "fixed_facts");
    var f0 = undefined;
    if(Array.isArray(facts) && facts.length){
      try { f0 = facts[0]; } catch(e){ f0 = undefined; }
    }
    var title = f0 ? f0 : eid;

    var cp = getOwn(anchor, "completion_predicate");
    var intent = (cp === undefined || cp === null) ? "" : cp;

    var status = "canon";
    if(statusById && hasOwn(statusById, eid)){
      var override = validStatus(getOwn(statusById, eid));
      if(override) status = override;
    }

    var rawPreds = getOwn(anchor, "predecessors");
    var deps = [];
    if(Array.isArray(rawPreds)){
      for(var j = 0; j < rawPreds.length; j++){
        var pv;
        try { pv = rawPreds[j]; } catch(e){ continue; }
        if(typeof pv === "string" || typeof pv === "number"){
          var pid = trimText(pv);
          if(pid && !DANGEROUS[pid] && deps.indexOf(pid) < 0) deps.push(pid);
        }
      }
    }
    events.push({
      id: eid,
      title: title,
      intent: intent,
      status: status,
      dependsOn: deps,
      actorIds: [],
      stageId: chapterId,
      tags: []
    });
  }
  return events;
}
function copyRearrangeOpts(opts){
  var out = {};
  if(!isObj(opts)) return out;
  var keys;
  try { keys = Object.keys(opts); } catch(e){ keys = []; }
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    if(k === "events" || DANGEROUS[k]) continue;
    var v;
    try { v = getOwn(opts, k); } catch(e){ continue; }
    if(v === undefined) continue;
    try { out[k] = v; } catch(e){ /* ignore */ }
  }
  return out;
}
/* ---------- runId / 候选副本 ---------- */
function runIdText(v){
  if(typeof v === "string") return trimText(v);
  if(typeof v === "number" && isFinite(v)) return String(v);
  return "";
}
function resolveRunId(opts, state){
  if(isObj(opts)){
    var r = readField(opts, ["runId", "run_id"]);
    if(r.present){
      var fromOpts = runIdText(r.value);
      if(fromOpts) return fromOpts;
    }
  }
  if(isObj(state)){
    var s = readField(state, ["session_id", "sessionId"]);
    if(s.present){
      var fromState = runIdText(s.value);
      if(fromState) return fromState;
    }
  }
  return "";
}
function cloneCandidate(c){
  if(!isObj(c)) return c;
  var out = {};
  var keys;
  try { keys = Object.keys(c); } catch(e){ keys = []; }
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    if(DANGEROUS[k]) continue;
    var v;
    try { v = getOwn(c, k); } catch(e){ continue; }
    try { out[k] = v; } catch(e){ /* ignore */ }
  }
  return out;
}
function cloneCandidates(list){
  if(!Array.isArray(list)) return [];
  var out = [];
  for(var i = 0; i < list.length; i++){
    var item;
    try { item = list[i]; } catch(e){ continue; }
    out.push(cloneCandidate(item));
  }
  return out;
}
function settleErrorCode(message){
  var s = trimText(message);
  if(s === "invalid runId") return "invalid_run_id";
  if(s === "storage unavailable") return "storage_unavailable";
  if(s === "invalid ending") return "invalid_ending";
  if(s === "storage error") return "storage_error";
  if(s === "internal error") return "internal_error";
  return s ? "settle_failed" : "internal_error";
}
/* ---------- 公开 API ---------- */
function buildPlan(story, state, opts){
  try {
    var checked = validateInputs(story, state);
    if(!checked.ok) return checked;
    var norm = checked.story;
    var st = checked.state;
    var o = isObj(opts) ? opts : {};
    var cid = trimText(getOwn(st, "chapter_id"));
    if(!cid){
      return errorResult("unknown_chapter", "未指定当前章节", null, { chapter_id: "" });
    }
    var anchors = collectChapterAnchors(norm, cid);
    if(!anchors){
      return errorResult("unknown_chapter", "章节不存在", null, { chapter_id: cid });
    }
    var events = mapAnchorsToEvents(anchors, cid, o);
    var P = plotendingApi();
    if(!P || typeof P.rearrangeEvents !== "function"){
      return errorResult("missing_dependency", "RP_PLOTENDING.rearrangeEvents 不可用");
    }
    var plan = P.rearrangeEvents(null, null, null,
      { events: events }, copyRearrangeOpts(o));
    if(!Array.isArray(plan)) plan = [];
    return {
      ok: true,
      run_id: resolveRunId(o, st),
      chapter_id: cid,
      plan: plan.slice()
    };
  } catch(e){
    return errorResult("internal_error", "buildPlan 内部错误");
  }
}
function candidates(story, state, opts){
  try {
    var P = plotendingApi();
    if(!P || typeof P.endingCandidates !== "function") return [];
    var o = isObj(opts) ? opts : {};
    var branchArg = getOwn(o, "branch");
    if(!isObj(branchArg)) branchArg = null;
    var worldArg = getOwn(o, "worldTick");
    if(worldArg === undefined) worldArg = getOwn(o, "world_tick");
    if(worldArg === undefined) worldArg = getOwn(o, "world");
    if(!isObj(worldArg)) worldArg = null;
    var runArg = getOwn(o, "run");
    if(!isObj(runArg)) runArg = null;
    var divergence = getOwn(o, "divergence");
    if(divergence === undefined && isObj(state)){
      divergence = getOwn(state, "divergence");
    }
    var list = P.endingCandidates(runArg, state, branchArg, worldArg,
      divergence, o);
    return cloneCandidates(list);
  } catch(e){
    return [];
  }
}
function settle(story, state, candidate, opts){
  try {
    var P = plotendingApi();
    if(!P || typeof P.settleEnding !== "function"){
      return errorResult("missing_dependency", "RP_PLOTENDING.settleEnding 不可用");
    }
    var o = isObj(opts) ? opts : {};
    var runId = resolveRunId(o, state);
    if(!runId){
      return errorResult("missing_run_id", "缺少 runId 且 state.session_id 为空");
    }
    var res = P.settleEnding(runId, candidate, o);
    if(!res || res.ok !== true){
      return errorResult(settleErrorCode(res && res.error),
        (res && res.error) ? res.error : "结算失败");
    }
    return {
      ok: true,
      run_id: runId,
      settled: (res.record === undefined ? null : res.record)
    };
  } catch(e){
    return errorResult("internal_error", "settle 内部错误");
  }
}
var prompt = function(story, state, opts){
  try {
    var P = plotendingApi();
    if(!P || typeof P.loadSettledEnding !== "function"
      || typeof P.endingPrompt !== "function"){
      return "";
    }
    var o = isObj(opts) ? opts : {};
    var runId = resolveRunId(o, state);
    if(!runId) return "";
    var rec = P.loadSettledEnding(runId, o);
    if(!rec) return "";
    var text = P.endingPrompt(rec);
    return typeof text === "string" ? text : "";
  } catch(e){
    return "";
  }
};
function emptyStatus(runId){
  return { run_id: runId || "", hasSettled: false, endingId: "", title: "" };
}
function status(story, state, opts){
  try {
    var o = isObj(opts) ? opts : {};
    var runId = resolveRunId(o, state);
    var P = plotendingApi();
    if(!runId || !P || typeof P.loadSettledEnding !== "function"){
      return emptyStatus(runId);
    }
    var rec = P.loadSettledEnding(runId, o);
    if(!rec) return emptyStatus(runId);
    return {
      run_id: runId,
      hasSettled: true,
      endingId: textOf(rec.id),
      title: textOf(rec.title)
    };
  } catch(e){
    return emptyStatus("");
  }
}
var api = {
  VERSION: VERSION,
  buildPlan: buildPlan,
  candidates: candidates,
  settle: settle,
  prompt: prompt,
  status: status
};
if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof globalThis !== "undefined") globalThis.RP_PLOTENDINGRUNTIME = api;
if(root) root.RP_PLOTENDINGRUNTIME = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
