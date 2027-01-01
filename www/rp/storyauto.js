/* RP_STORYAUTO — Story 自动推进 / 速度控制纯状态机（P1-12）
 *
 * 职责：
 *   1. MODES / normalizeMode / modeLabel：固定四种速度模式与未知值归一；
 *   2. evaluate：校验 Story/WorldState，计算章节完成与当前场景，按固定优先级
 *      判断是否允许自动推进；不提交状态、不生成文本、不启动任何后台循环；
 *   3. planNext：仅返回下一步 action=stop|continue 的只读计划；
 *   4. explain：把 evaluate 结果压缩成短摘要（不抛异常）。
 *
 * 模式（固定顺序，未知/空值统一归为 immersive）：
 *   - immersive：沉浸，永不自动前进（最低优先级停止原因 mode_immersive）；
 *   - standard ：标准，默认可前进；opts.allowAuto === false 时停止；
 *   - main     ：主线，可推进但只到当前章节边界，chapterComplete 必停；
 *   - auto     ：自动推进，默认可前进；chapterComplete 仍默认停在结算，
 *                仅当 opts.allowChapterAdvance === true 时允许跨过章节边界。
 *
 * 停止优先级（高 → 低）：
 *   user_stopped > chapter_complete > mandatory_gate > decision_L3/decision_L4
 *   > relation_change > checkpoint_pending > scene_not_skippable
 *   > 模式不允许（mode_immersive / auto_disabled）
 *
 * 约定：
 *   - 依赖 RP_STORY.validateStory/chapterCompletion 与 RP_STORYSTATE.validateState；
 *     依赖缺失返回 { ok:false, code:"missing_dependency" }，不抛异常；
 *     Story/State 非法返回 invalid_story / invalid_state，不抛异常；
 *   - chapterComplete 始终由模块经 RP_STORY.chapterCompletion 计算，忽略调用方
 *     signals.chapterComplete；chapterCompletion 抛错时按未完成处理；
 *   - sceneSkippable 仅在 signals.sceneSkippable 为布尔值时采用，否则读取当前场景
 *     skippable，场景缺失或未声明按不可跳过（false）处理；
 *   - decisionLevel 缺省/非法按 L0；L3/L4 停止，L0-L2 不因决策级别停止；
 *   - 不修改 story/state/signals/opts；不读取时钟；lastAdvanceAt 可传入但不参与判定；
 *   - 允许推进时 stopReason 为 "none"、reasons 为空数组；停止时 stopReason 为最高
 *     优先级触发项，reasons 为所有触发项（按优先级顺序）；
 *   - 本模块只输出计划，不实现定时器、后台循环、网络、模型或 DOM。
 */
(function(root){
"use strict";

var VERSION = 1;
var DANGEROUS = Object.create(null);
DANGEROUS["__proto__"] = 1;
DANGEROUS["constructor"] = 1;
DANGEROUS["prototype"] = 1;

var MODES = ["immersive", "standard", "main", "auto"];
var MODE_LABELS = {
  immersive: "沉浸",
  standard: "标准",
  main: "主线",
  auto: "自动推进"
};

var DECISION_LEVELS = Object.create(null);
DECISION_LEVELS.L0 = 1;
DECISION_LEVELS.L1 = 1;
DECISION_LEVELS.L2 = 1;
DECISION_LEVELS.L3 = 1;
DECISION_LEVELS.L4 = 1;

var STORY_REF = null;
var STATE_REF = null;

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
function mkError(code, path, message){
  return { code: code, path: path, message: message };
}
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
  } catch(e){}
  return null;
}
function storyApi(){
  if(STORY_REF) return STORY_REF;
  if(root && root.RP_STORY){ STORY_REF = root.RP_STORY; return STORY_REF; }
  var s = loadSibling("RP_STORY", "./story.js");
  if(s) STORY_REF = s;
  return s;
}
function stateApi(){
  if(STATE_REF) return STATE_REF;
  if(root && root.RP_STORYSTATE){ STATE_REF = root.RP_STORYSTATE; return STATE_REF; }
  var t = loadSibling("RP_STORYSTATE", "./storystate.js");
  if(t) STATE_REF = t;
  return t;
}
function depsAvailable(){
  var S = storyApi();
  var T = stateApi();
  if(!S || !T) return false;
  if(typeof S.validateStory !== "function") return false;
  if(typeof S.chapterCompletion !== "function") return false;
  if(typeof T.validateState !== "function") return false;
  return true;
}

function normalizeMode(mode){
  var s = textOf(mode).trim();
  for(var i = 0; i < MODES.length; i++){
    if(MODES[i] === s) return s;
  }
  return "immersive";
}
function modeLabel(mode){
  return MODE_LABELS[normalizeMode(mode)];
}
function normalizeDecisionLevel(raw){
  var s = textOf(raw).trim();
  return DECISION_LEVELS[s] ? s : "L0";
}
function signalBool(signals, keys){
  var f = readField(signals, keys);
  return f.present && f.value === true;
}

function findChapter(story, chapterId){
  try {
    if(!isObj(story) || !chapterId) return null;
    var list = readField(story, ["chapters"]).value;
    if(!Array.isArray(list)) return null;
    for(var i = 0; i < list.length; i++){
      var ch = list[i];
      if(!isObj(ch)) continue;
      var id = readField(ch, ["chapter_id", "chapterId"]).value;
      if(id === chapterId) return ch;
    }
    return null;
  } catch(e){
    return null;
  }
}
function findSceneInList(list, sceneId){
  if(!Array.isArray(list) || !sceneId) return null;
  for(var i = 0; i < list.length; i++){
    var sc = list[i];
    if(!isObj(sc)) continue;
    var id = readField(sc, ["scene_id", "sceneId"]).value;
    if(id === sceneId) return sc;
  }
  return null;
}
function findScene(story, chapterId, sceneId){
  try {
    if(!isObj(story) || !sceneId) return null;
    var top = findSceneInList(readField(story, ["scenes", "scene_list", "sceneList"]).value, sceneId);
    if(top) return top;
    var chapters = readField(story, ["chapters"]).value;
    if(Array.isArray(chapters)){
      for(var i = 0; i < chapters.length; i++){
        var ch = chapters[i];
        if(!isObj(ch)) continue;
        if(chapterId){
          var cid = readField(ch, ["chapter_id", "chapterId"]).value;
          if(cid !== chapterId) continue;
        }
        var embedded = findSceneInList(
          readField(ch, ["scenes", "scene_list", "sceneList"]).value, sceneId);
        if(embedded) return embedded;
      }
    }
    return null;
  } catch(e){
    return null;
  }
}
function readSceneSkippable(scene){
  if(!isObj(scene)) return false;
  var f = readField(scene, ["skippable"]);
  return f.present ? f.value === true : false;
}

function validateInputs(story, state){
  if(!depsAvailable()){
    return {
      ok: false,
      code: "missing_dependency",
      errors: [mkError("missing_dependency", "dependencies",
        "RP_STORY / RP_STORYSTATE 模块不可用")]
    };
  }
  var S = storyApi();
  var T = stateApi();
  var sr;
  try { sr = S.validateStory(story); }
  catch(e){ sr = { ok: false, errors: [mkError("invalid_story", "story", "Story 校验失败")] }; }
  if(!sr || !sr.ok){
    return {
      ok: false,
      code: "invalid_story",
      errors: (sr && Array.isArray(sr.errors) && sr.errors.length)
        ? sr.errors : [mkError("invalid_story", "story", "Story 非法")]
    };
  }
  var tr;
  try { tr = T.validateState(state); }
  catch(e){ tr = { ok: false, errors: [mkError("invalid_state", "state", "State 校验失败")] }; }
  if(!tr || !tr.ok){
    return {
      ok: false,
      code: "invalid_state",
      errors: (tr && Array.isArray(tr.errors) && tr.errors.length)
        ? tr.errors : [mkError("invalid_state", "state", "State 非法")]
    };
  }
  return { ok: true, S: S };
}

function evaluate(story, state, signals, opts){
  try {
    var checked = validateInputs(story, state);
    if(!checked.ok) return checked;
    var S = checked.S;
    var sig = isObj(signals) ? signals : {};
    var o = isObj(opts) ? opts : {};

    var modeField = readField(o, ["mode"]);
    var modeRaw = modeField.present ? modeField.value
      : (readField(sig, ["mode"]).present ? readField(sig, ["mode"]).value : "");
    var mode = normalizeMode(modeRaw);

    var chapterId = textOf(readField(state, ["chapter_id", "chapterId"]).value);
    var sceneId = textOf(readField(state, ["scene_id", "sceneId"]).value);
    var chapter = findChapter(story, chapterId);
    var scene = findScene(story, chapterId, sceneId);

    var chapterComplete = false;
    try {
      var comp = S.chapterCompletion(story, chapterId, state);
      chapterComplete = !!(comp && comp.complete === true);
    } catch(e){
      chapterComplete = false;
    }

    var levelRaw = readField(sig, ["decisionLevel", "decision_level"]);
    var decisionLevel = normalizeDecisionLevel(levelRaw.present ? levelRaw.value : "");

    var relationStageChanged = signalBool(sig, ["relationStageChanged", "relation_stage_changed"]);
    var mandatoryGate = signalBool(sig, ["mandatoryGate", "mandatory_gate"]);
    var checkpointPending = signalBool(sig, ["checkpointPending", "checkpoint_pending"]);
    var userStopped = signalBool(sig, ["userStopped", "user_stopped"]);

    var skField = readField(sig, ["sceneSkippable", "scene_skippable"]);
    var sceneSkippable = skField.present && typeof skField.value === "boolean"
      ? skField.value : readSceneSkippable(scene);

    var allowAuto = !(readField(o, ["allowAuto", "allow_auto"]).present
      && readField(o, ["allowAuto", "allow_auto"]).value === false);
    var allowChapterAdvanceRef = readField(o, ["allowChapterAdvance", "allow_chapter_advance"]);
    var allowChapterAdvance = allowChapterAdvanceRef.present
      && allowChapterAdvanceRef.value === true;

    var reasons = [];
    function trigger(code){ reasons.push(code); }

    /* 固定停止优先级：由高到低逐项记录全部触发项，首项为 stopReason。 */
    if(userStopped) trigger("user_stopped");
    if(chapterComplete && !(mode === "auto" && allowChapterAdvance)) trigger("chapter_complete");
    if(mandatoryGate) trigger("mandatory_gate");
    if(decisionLevel === "L3") trigger("decision_L3");
    else if(decisionLevel === "L4") trigger("decision_L4");
    if(relationStageChanged) trigger("relation_change");
    if(checkpointPending) trigger("checkpoint_pending");
    if(!sceneSkippable) trigger("scene_not_skippable");
    if(mode === "immersive") trigger("mode_immersive");
    else if(!allowAuto) trigger("auto_disabled");

    var shouldAdvance = reasons.length === 0;
    return {
      ok: true,
      mode: mode,
      shouldAdvance: shouldAdvance,
      stopReason: shouldAdvance ? "none" : reasons[0],
      decisionLevel: decisionLevel,
      reasons: reasons,
      chapterId: chapterId,
      sceneId: sceneId,
      chapterComplete: chapterComplete
    };
  } catch(e){
    return {
      ok: false,
      code: "internal_error",
      errors: [mkError("internal_error", "storyauto", "evaluate 内部错误")]
    };
  }
}

function planNext(story, state, signals, opts){
  var res = evaluate(story, state, signals, opts);
  if(!res || !res.ok){
    var code = (res && res.code) ? res.code : "invalid_context";
    var out = {
      ok: false,
      action: "stop",
      code: code,
      stopReason: code,
      shouldAdvance: false
    };
    if(res && Array.isArray(res.errors)) out.errors = res.errors;
    return out;
  }
  return {
    ok: true,
    action: res.shouldAdvance ? "continue" : "stop",
    mode: res.mode,
    stopReason: res.stopReason,
    decisionLevel: res.decisionLevel,
    reasons: res.reasons.slice(),
    chapterId: res.chapterId,
    sceneId: res.sceneId,
    chapterComplete: res.chapterComplete,
    shouldAdvance: res.shouldAdvance
  };
}

function explain(result){
  try {
    if(!isObj(result)) return "storyauto: no result";
    if(result.ok === false){
      var code = textOf(result.code) || "error";
      return "storyauto: " + code;
    }
    var parts = [];
    parts.push("mode=" + normalizeMode(result.mode));
    if(result.shouldAdvance) parts.push("advance");
    else parts.push("stop:" + (textOf(result.stopReason) || "unknown"));
    if(textOf(result.decisionLevel)) parts.push(textOf(result.decisionLevel));
    return "storyauto: " + parts.join(" ");
  } catch(e){
    return "storyauto: result unavailable";
  }
}

var api = {
  VERSION: VERSION,
  version: VERSION,
  MODES: MODES.slice(),
  MODE_LABELS: MODE_LABELS,
  normalizeMode: normalizeMode,
  modeLabel: modeLabel,
  evaluate: evaluate,
  planNext: planNext,
  explain: explain
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof globalThis !== "undefined") globalThis.RP_STORYAUTO = api;
if(root) root.RP_STORYAUTO = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
