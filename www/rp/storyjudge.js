/* RP_STORYJUDGE — Action Adjudicator 确定性规则层（P1-7）
 *
 * 职责：
 *   1. compileRules：把配置规则编译为内部只读规则对象（禁用词、必需词、允许动作）；
 *   2. checkIntent：用 RP_STORY / RP_STORYSTATE / RP_STORYENGINE 校验上下文、
 *      章节边界、事件引用与规则，返回统一裁决结果；
 *   3. checkProposal：按同一套规则校验候选差量中的事件与目标章场景；
 *   4. explain：把裁决结果压成短摘要。
 *
 * 约束：零 UI、零模型调用、零网络、零外部依赖；不执行文本或动态代码；
 * 不写死具体作品/人物；不修改入参；不把玩家文本写入任何全局。
 * 判定优先级：上下文校验 → 目标章场景锁 → 未知事件/锚点 →
 *   禁用词（硬）→ 必需词硬模式 → 软提示（场景动作、必需词软模式、允许动作规则）。
 * decisionLevel：L0 纯规则放行且 skipLlm；L1 常规放行交模型；
 *   L2 软提示交模型；L3 规则硬拒绝；L4 上下文/完整性/章节门硬拒绝。
 */
(function(root){
"use strict";

var VERSION = 1;
var DANGEROUS = Object.create(null);
DANGEROUS["__proto__"] = 1;
DANGEROUS["constructor"] = 1;
DANGEROUS["prototype"] = 1;

var RULE_KINDS = Object.create(null);
RULE_KINDS.forbidden_terms = 1;
RULE_KINDS.required_terms = 1;
RULE_KINDS.allowed_actions = 1;

var DECISION_LEVELS = Object.create(null);
DECISION_LEVELS.L0 = 1;
DECISION_LEVELS.L1 = 1;
DECISION_LEVELS.L2 = 1;
DECISION_LEVELS.L3 = 1;
DECISION_LEVELS.L4 = 1;

var STORY_REF = null;
var STATE_REF = null;
var ENGINE_REF = null;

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
  return "";
}
function cloneValue(v, depth){
  if(v === null || typeof v !== "object") return v;
  var d = depth || 0;
  if(d > 40) return null;
  if(Array.isArray(v)){
    var arr = [];
    for(var i = 0; i < v.length; i++) arr.push(cloneValue(v[i], d + 1));
    return arr;
  }
  var out = {};
  var keys;
  try { keys = Object.keys(v); }
  catch(e){ return out; }
  for(var j = 0; j < keys.length; j++){
    var k = keys[j];
    if(DANGEROUS[k]) continue;
    var val;
    try { val = v[k]; }
    catch(e){ continue; }
    out[k] = cloneValue(val, d + 1);
  }
  return out;
}
function mkError(code, path, message){
  return { code: code, path: path, message: message };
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
function loadSibling(name, file){
  try {
    if(root && root[name]) return root[name];
    if(typeof globalThis !== "undefined" && globalThis[name]) return globalThis[name];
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
  STORY_REF = loadSibling("RP_STORY", "./story.js");
  return STORY_REF;
}
function stateApi(){
  if(STATE_REF) return STATE_REF;
  if(root && root.RP_STORYSTATE){ STATE_REF = root.RP_STORYSTATE; return STATE_REF; }
  STATE_REF = loadSibling("RP_STORYSTATE", "./storystate.js");
  return STATE_REF;
}
function engineApi(){
  if(ENGINE_REF) return ENGINE_REF;
  if(root && root.RP_STORYENGINE){ ENGINE_REF = root.RP_STORYENGINE; return ENGINE_REF; }
  ENGINE_REF = loadSibling("RP_STORYENGINE", "./storyengine.js");
  return ENGINE_REF;
}
function cloneErrors(list){
  var out = [];
  if(!Array.isArray(list)) return out;
  for(var i = 0; i < list.length; i++){
    var e = list[i];
    if(isObj(e)){
      out.push({
        code: textOf(e.code),
        path: textOf(e.path),
        message: textOf(e.message)
      });
    } else {
      out.push(mkError("error", "", textOf(e)));
    }
  }
  return out;
}
function indexBy(list, key){
  var map = Object.create(null);
  if(!Array.isArray(list)) return map;
  for(var i = 0; i < list.length; i++){
    var item = list[i];
    if(!isObj(item)) continue;
    var id = textOf(item[key]);
    if(id && !hasOwn(map, id)) map[id] = item;
  }
  return map;
}

/* ---------- 规则编译 ---------- */

function defaultTermCode(kind){
  return kind === "forbidden_terms" ? "forbidden_term" : "required_term_missing";
}
function defaultTermLevel(kind, mode){
  if(kind === "required_terms" && mode === "soft") return "L2";
  return "L3";
}
function compileTermRule(kind, raw, path, idx, errors, outRules){
  if(!isObj(raw)){
    errors.push(mkError("invalid_rule", path, "规则项必须是对象"));
    return;
  }
  var id = kind + "_" + idx;
  var idField = readField(raw, ["id"]);
  if(idField.present && idField.value !== undefined && idField.value !== null){
    if(typeof idField.value !== "string" || !idField.value.trim()){
      errors.push(mkError("invalid_rule_id", path + ".id", "规则 id 必须是非空字符串"));
      return;
    }
    id = idField.value.trim();
  }
  var termsRaw = readField(raw, ["terms"]).value;
  if(!Array.isArray(termsRaw) || !termsRaw.length){
    errors.push(mkError("invalid_terms", path + ".terms", "terms 必须是非空字符串数组"));
    return;
  }
  var terms = [];
  var seen = Object.create(null);
  for(var i = 0; i < termsRaw.length; i++){
    var t = termsRaw[i];
    if(typeof t !== "string" || !t.trim()){
      errors.push(mkError("invalid_terms", path + ".terms[" + i + "]",
        "terms 每一项必须是非空字符串"));
      return;
    }
    var tt = t.trim();
    if(!hasOwn(seen, tt)){ seen[tt] = 1; terms.push(tt); }
  }
  if(!terms.length){
    errors.push(mkError("invalid_terms", path + ".terms", "terms 不能为空"));
    return;
  }
  var code = defaultTermCode(kind);
  var codeField = readField(raw, ["code"]);
  if(codeField.present && codeField.value !== undefined && codeField.value !== null){
    if(typeof codeField.value !== "string" || !codeField.value.trim()){
      errors.push(mkError("invalid_code", path + ".code", "规则 code 必须是非空字符串"));
      return;
    }
    code = codeField.value.trim();
  }
  var reason = "";
  var reasonField = readField(raw, ["reason"]);
  if(reasonField.present && reasonField.value !== undefined && reasonField.value !== null){
    if(typeof reasonField.value !== "string"){
      errors.push(mkError("invalid_reason", path + ".reason", "规则 reason 必须是字符串"));
      return;
    }
    reason = reasonField.value;
  }
  var mode = "hard";
  if(kind === "required_terms"){
    mode = "soft";
    var modeField = readField(raw, ["mode"]);
    if(modeField.present && modeField.value !== undefined && modeField.value !== null){
      if(modeField.value !== "hard" && modeField.value !== "soft"){
        errors.push(mkError("invalid_mode", path + ".mode", "mode 只能是 hard 或 soft"));
        return;
      }
      mode = modeField.value;
    }
  }
  var level = defaultTermLevel(kind, mode);
  var lvlField = readField(raw, ["decisionLevel", "decision_level", "level"]);
  if(lvlField.present && lvlField.value !== undefined && lvlField.value !== null){
    var lv = textOf(lvlField.value).trim().toUpperCase();
    if(!DECISION_LEVELS[lv]){
      errors.push(mkError("invalid_level", path + ".decisionLevel",
        "decisionLevel 只能是 L0-L4"));
      return;
    }
    if(mode === "hard" || kind === "forbidden_terms"){
      if(lv !== "L3" && lv !== "L4"){
        errors.push(mkError("invalid_level", path + ".decisionLevel",
          "硬规则 decisionLevel 只能是 L3 或 L4"));
        return;
      }
    } else if(lv !== "L1" && lv !== "L2"){
      errors.push(mkError("invalid_level", path + ".decisionLevel",
        "软规则 decisionLevel 只能是 L1 或 L2"));
      return;
    }
    level = lv;
  }
  outRules.push({
    kind: kind,
    id: id,
    terms: terms,
    code: code,
    reason: reason,
    mode: mode,
    decisionLevel: level
  });
}
function compileAllowedRule(raw, path, idx, errors, outRules){
  if(!isObj(raw)){
    errors.push(mkError("invalid_rule", path, "规则项必须是对象"));
    return;
  }
  var id = "allowed_actions_" + idx;
  var idField = readField(raw, ["id"]);
  if(idField.present && idField.value !== undefined && idField.value !== null){
    if(typeof idField.value !== "string" || !idField.value.trim()){
      errors.push(mkError("invalid_rule_id", path + ".id", "规则 id 必须是非空字符串"));
      return;
    }
    id = idField.value.trim();
  }
  var actionsRaw = readField(raw, ["actions", "allowed_actions", "allowedActions"]).value;
  if(!Array.isArray(actionsRaw) || !actionsRaw.length){
    errors.push(mkError("invalid_actions", path + ".actions",
      "allowed_actions 必须是非空字符串数组"));
    return;
  }
  var actions = [];
  var seen = Object.create(null);
  for(var i = 0; i < actionsRaw.length; i++){
    var a = actionsRaw[i];
    if(typeof a !== "string" || !a.trim()){
      errors.push(mkError("invalid_actions", path + ".actions[" + i + "]",
        "allowed_actions 每一项必须是非空字符串"));
      return;
    }
    var aa = a.trim();
    if(!hasOwn(seen, aa)){ seen[aa] = 1; actions.push(aa); }
  }
  if(!actions.length){
    errors.push(mkError("invalid_actions", path + ".actions", "allowed_actions 不能为空"));
    return;
  }
  var code = "action_not_allowed";
  var codeField = readField(raw, ["code"]);
  if(codeField.present && codeField.value !== undefined && codeField.value !== null){
    if(typeof codeField.value !== "string" || !codeField.value.trim()){
      errors.push(mkError("invalid_code", path + ".code", "规则 code 必须是非空字符串"));
      return;
    }
    code = codeField.value.trim();
  }
  var reason = "";
  var reasonField = readField(raw, ["reason"]);
  if(reasonField.present && reasonField.value !== undefined && reasonField.value !== null){
    if(typeof reasonField.value !== "string"){
      errors.push(mkError("invalid_reason", path + ".reason", "规则 reason 必须是字符串"));
      return;
    }
    reason = reasonField.value;
  }
  var level = "L2";
  var lvlField = readField(raw, ["decisionLevel", "decision_level", "level"]);
  if(lvlField.present && lvlField.value !== undefined && lvlField.value !== null){
    var lv = textOf(lvlField.value).trim().toUpperCase();
    if(lv !== "L1" && lv !== "L2"){
      errors.push(mkError("invalid_level", path + ".decisionLevel",
        "allowed_actions 的 decisionLevel 只能是 L1 或 L2"));
      return;
    }
    level = lv;
  }
  outRules.push({
    kind: "allowed_actions",
    id: id,
    actions: actions,
    code: code,
    reason: reason,
    mode: "soft",
    decisionLevel: level
  });
}
function compileTermGroup(kind, raw, pathBase, errors, outRules){
  if(raw === undefined) return;
  if(!Array.isArray(raw)){
    errors.push(mkError("invalid_rule_list", pathBase,
      kind + " 必须是规则数组"));
    return;
  }
  for(var i = 0; i < raw.length; i++){
    compileTermRule(kind, raw[i], pathBase + "[" + i + "]", i, errors, outRules);
  }
}
function compileAllowedGroup(raw, pathBase, errors, outRules){
  if(raw === undefined) return;
  if(Array.isArray(raw)){
    if(!raw.length) return;
    var allStrings = true, allObjects = true;
    for(var i = 0; i < raw.length; i++){
      if(typeof raw[i] !== "string") allStrings = false;
      if(!isObj(raw[i])) allObjects = false;
    }
    if(allStrings){
      var wrapped = { actions: [] };
      for(var si = 0; si < raw.length; si++) wrapped.actions.push(raw[si]);
      compileAllowedRule(wrapped, pathBase, 0, errors, outRules);
      return;
    }
    if(allObjects){
      for(var oi = 0; oi < raw.length; oi++){
        compileAllowedRule(raw[oi], pathBase + "[" + oi + "]", oi, errors, outRules);
      }
      return;
    }
    errors.push(mkError("invalid_rule_list", pathBase,
      "allowed_actions 列表不能混用动作字符串与规则对象"));
    return;
  }
  if(isObj(raw)){
    compileAllowedRule(raw, pathBase, 0, errors, outRules);
    return;
  }
  errors.push(mkError("invalid_rule_list", pathBase,
    "allowed_actions 必须是动作数组或规则对象"));
}
function compileRules(spec){
  try {
    if(spec === null || spec === undefined){
      return { ok: true, rules: [], errors: [] };
    }
    if(isObj(spec) && Array.isArray(spec.rules)
      && (Array.isArray(spec.errors) || spec.compiled === true)){
      if(Array.isArray(spec.errors) && spec.errors.length){
        return { ok: false, rules: [], errors: cloneErrors(spec.errors) };
      }
      return compileRules(spec.rules);
    }
    if(isObj(spec) && Array.isArray(spec.rules)){
      var onlyRules = true;
      var sKeys;
      try { sKeys = Object.keys(spec); } catch(e){ sKeys = []; }
      for(var sk = 0; sk < sKeys.length; sk++){
        if(sKeys[sk] !== "rules"){ onlyRules = false; break; }
      }
      if(onlyRules) return compileRules(spec.rules);
    }
    var rules = [], errors = [];
    if(Array.isArray(spec)){
      for(var i = 0; i < spec.length; i++){
        var item = spec[i];
        var path = "rules[" + i + "]";
        if(!isObj(item)){
          errors.push(mkError("invalid_rule", path, "规则项必须是对象"));
          continue;
        }
        var kind = textOf(readField(item, ["kind", "type"]).value).trim();
        if(!RULE_KINDS[kind]){
          errors.push(mkError("unknown_rule", path + ".kind",
            "未知规则类型: " + JSON.stringify(kind)));
          continue;
        }
        if(kind === "allowed_actions") compileAllowedRule(item, path, i, errors, rules);
        else compileTermRule(kind, item, path, i, errors, rules);
      }
      return { ok: errors.length === 0, rules: rules, errors: errors };
    }
    if(!isObj(spec)){
      errors.push(mkError("invalid_spec", "rules", "规则配置必须是对象或数组"));
      return { ok: false, rules: rules, errors: errors };
    }
    var keys;
    try { keys = Object.keys(spec); }
    catch(e){
      return { ok: false, rules: rules,
        errors: [mkError("invalid_spec", "rules", "规则配置无法读取")] };
    }
    for(var k = 0; k < keys.length; k++){
      var key = keys[k];
      if(key === "forbidden_terms"){
        compileTermGroup(key, getOwn(spec, key), key, errors, rules);
      } else if(key === "required_terms"){
        compileTermGroup(key, getOwn(spec, key), key, errors, rules);
      } else if(key === "allowed_actions"){
        compileAllowedGroup(getOwn(spec, key), key, errors, rules);
      } else {
        errors.push(mkError("unknown_rule", key, "未知规则类型: " + key));
      }
    }
    return { ok: errors.length === 0, rules: rules, errors: errors };
  } catch(e){
    return { ok: false, rules: [],
      errors: [mkError("internal_error", "rules", "规则编译失败")] };
  }
}

/* ---------- 结果构造 ---------- */

function failResult(ok, code, errors, reasons){
  var errs = cloneErrors(errors);
  var rs = Array.isArray(reasons) ? reasons.slice() : [];
  if(!rs.length){
    for(var i = 0; i < errs.length; i++){
      var msg = errs[i].message || errs[i].code;
      if(msg) rs.push(msg);
    }
  }
  if(!rs.length) rs.push(code);
  return {
    ok: false,
    feasible: false,
    hardBlock: true,
    code: code,
    reasons: rs,
    needLlm: false,
    decisionLevel: "L4",
    errors: errs
  };
}
function invalidContext(errors){
  return failResult(false, "invalid_context", errors);
}
function invalidIntent(errors){
  return failResult(false, "invalid_intent", errors);
}
function invalidRules(errors){
  return failResult(false, "invalid_rules", errors);
}
function hardResult(code, reasons, level){
  var lv = (level === "L3" || level === "L4") ? level : "L3";
  return {
    ok: true,
    feasible: false,
    hardBlock: true,
    code: code || "hard_blocked",
    reasons: Array.isArray(reasons) ? reasons.slice() : [],
    needLlm: false,
    decisionLevel: lv
  };
}
function softResult(code, reasons, level){
  var lv = (level === "L1" || level === "L2") ? level : "L2";
  return {
    ok: true,
    feasible: true,
    hardBlock: false,
    code: code || "action_not_allowed",
    reasons: Array.isArray(reasons) ? reasons.slice() : [],
    needLlm: true,
    decisionLevel: lv
  };
}
function passResult(skipLlm){
  var skip = skipLlm === true;
  return {
    ok: true,
    feasible: true,
    hardBlock: false,
    code: "ok",
    reasons: [],
    needLlm: !skip,
    decisionLevel: skip ? "L0" : "L1"
  };
}

/* ---------- 规则匹配 / 目标校验 ---------- */

function normTermForCompare(s){
  return textOf(s).trim().toLowerCase();
}
function matchedTerm(terms, text){
  var hay = normTermForCompare(text);
  if(!hay) return "";
  for(var i = 0; i < terms.length; i++){
    var needle = normTermForCompare(terms[i]);
    if(needle && hay.indexOf(needle) >= 0) return terms[i];
  }
  return "";
}
function anyTermPresent(terms, text){
  return !!matchedTerm(terms, text);
}
function ruleReason(rule, fallback){
  if(rule && typeof rule.reason === "string" && rule.reason.trim()) return rule.reason;
  return fallback;
}
function eventIdOf(v){
  if(typeof v === "string" || typeof v === "number") return textOf(v).trim();
  if(!isObj(v)) return "";
  return textOf(readField(v, ["event_id", "eventId", "anchor_id", "anchorId", "id"]).value).trim();
}
function readIdList(obj, keys){
  var field = readField(obj, keys);
  if(!field.present || field.value === undefined || field.value === null){
    return { ids: [], error: null };
  }
  if(!Array.isArray(field.value)){
    return { ids: [], error: mkError("invalid_intent", "intent." + keys[0],
      keys[0] + " 必须是数组") };
  }
  var ids = [];
  for(var i = 0; i < field.value.length; i++){
    if(!hasOwn(field.value, i)) continue;
    ids.push(eventIdOf(field.value[i]));
  }
  return { ids: ids, error: null };
}
function collectUnknownReasons(completedIds, anchorIds, norm){
  var reasons = [];
  var known = Object.create(null);
  for(var i = 0; i < norm.anchors.length; i++){
    var id = textOf(norm.anchors[i] && norm.anchors[i].event_id);
    if(id) known[id] = 1;
  }
  function check(ids, label){
    for(var j = 0; j < ids.length; j++){
      var eid = ids[j];
      if(!eid || !known[eid]){
        reasons.push("unknown event/anchor in " + label + ": " + (eid || "(empty)"));
      }
    }
  }
  check(completedIds, "completedEvents");
  check(anchorIds, "anchorsCompleted");
  return reasons;
}
function chapterOrderIndex(norm, chapterId){
  if(!norm || !Array.isArray(norm.chapters)) return -1;
  for(var i = 0; i < norm.chapters.length; i++){
    if(norm.chapters[i] && norm.chapters[i].chapter_id === chapterId) return i;
  }
  return -1;
}
function chapterIsUnlocked(story, state, chapterId, norm){
  var engine = engineApi();
  if(engine && typeof engine.chapterUnlocked === "function"){
    try { return !!engine.chapterUnlocked(story, state, chapterId); }
    catch(e){}
  }
  var idx = chapterOrderIndex(norm, chapterId);
  if(idx < 0) return false;
  if(idx === 0) return true;
  var prev = norm.chapters[idx - 1];
  var S = storyApi();
  if(S && typeof S.chapterCompletion === "function"){
    try {
      var comp = S.chapterCompletion(story, prev.chapter_id, state);
      return !!(comp && comp.complete);
    } catch(e){}
  }
  return false;
}
function chapterTargetIssue(targetChapter, currentChapterId, story, state, norm){
  var idx = chapterOrderIndex(norm, targetChapter);
  if(idx < 0) return "target chapter locked or unknown: " + targetChapter;
  if(currentChapterId && targetChapter === currentChapterId) return "";
  if(chapterIsUnlocked(story, state, targetChapter, norm)) return "";
  return "target chapter locked: " + targetChapter;
}
function sceneTargetIssue(targetScene, targetChapter, currentChapterId, story, state, norm, sceneMap){
  if(!hasOwn(sceneMap, targetScene)){
    return { code: "unknown_scene", reason: "unknown target scene: " + targetScene, level: "L4" };
  }
  var sc = sceneMap[targetScene];
  var scCh = textOf(sc.chapter_id || sc.chapterId);
  if(targetChapter && scCh && scCh !== targetChapter){
    return { code: "locked_chapter",
      reason: "target scene " + targetScene + " does not belong to target chapter " + targetChapter,
      level: "L4" };
  }
  if(scCh){
    if(!(currentChapterId && scCh === currentChapterId)
      && !chapterIsUnlocked(story, state, scCh, norm)){
      return { code: "locked_chapter",
        reason: "target scene chapter locked: " + scCh,
        level: "L4" };
    }
  }
  return null;
}
function normalizeActions(list){
  var out = [];
  if(!Array.isArray(list)) return out;
  for(var i = 0; i < list.length; i++){
    var s = textOf(list[i]).trim();
    if(s) out.push(s);
  }
  return out;
}
function actionAllowed(actionType, allowedList){
  var want = normTermForCompare(actionType);
  if(!want) return true;
  for(var i = 0; i < allowedList.length; i++){
    if(normTermForCompare(allowedList[i]) === want) return true;
  }
  return false;
}
function resolveRules(input){
  if(input === undefined || input === null) return { ok: true, rules: [], errors: [] };
  return compileRules(input);
}

/* ---------- 意图校验 ---------- */

function checkIntent(story, state, intent, opts){
  try {
    var o = isObj(opts) ? opts : {};
    var S = storyApi();
    if(!S || typeof S.validateStory !== "function"
      || typeof S.normalizeStory !== "function"){
      return invalidContext([mkError("missing_dependency", "story", "RP_STORY 不可用")]);
    }
    var vr;
    try { vr = S.validateStory(story); }
    catch(e){ vr = { ok: false, errors: [mkError("internal_error", "story", "Story 校验失败")] }; }
    if(!vr || !vr.ok){
      return invalidContext((vr && vr.errors) || [mkError("invalid_story", "story", "Story 非法")]);
    }
    var norm;
    try { norm = S.normalizeStory(story); }
    catch(e){ norm = null; }
    if(!norm || !Array.isArray(norm.chapters) || !Array.isArray(norm.scenes)){
      return invalidContext([mkError("invalid_story", "story", "Story 归一失败")]);
    }
    var T = stateApi();
    if(!T || typeof T.validateState !== "function"){
      return invalidContext([mkError("missing_dependency", "state", "RP_STORYSTATE 不可用")]);
    }
    var sr;
    try { sr = T.validateState(state); }
    catch(e){ sr = { ok: false, errors: [mkError("internal_error", "state", "State 校验失败")] }; }
    if(!sr || !sr.ok){
      return invalidContext((sr && sr.errors) || [mkError("invalid_state", "state", "State 非法")]);
    }
    var stateStoryId = textOf(readField(state, ["story_id", "storyId"]).value);
    if(stateStoryId && norm.story_id && stateStoryId !== norm.story_id){
      return invalidContext([mkError("story_mismatch", "state.story_id",
        "State 不属于当前 Story")]);
    }
    var currentChapterId = textOf(readField(state, ["chapter_id", "chapterId"]).value).trim()
      || textOf(readField(o, ["chapter_id", "chapterId", "current_chapter", "currentChapter"]).value).trim();
    var currentSceneId = textOf(readField(state, ["scene_id", "sceneId"]).value).trim()
      || textOf(readField(o, ["scene_id", "sceneId", "current_scene", "currentScene"]).value).trim();
    var chapterMap = indexBy(norm.chapters, "chapter_id");
    var sceneMap = indexBy(norm.scenes, "scene_id");
    if(currentChapterId && !hasOwn(chapterMap, currentChapterId)){
      return invalidContext([mkError("unknown_state_chapter", "state.chapter_id",
        "State 当前章不存在: " + currentChapterId)]);
    }
    if(currentSceneId && !hasOwn(sceneMap, currentSceneId)){
      return invalidContext([mkError("unknown_state_scene", "state.scene_id",
        "State 当前场景不存在: " + currentSceneId)]);
    }
    if(currentChapterId && currentSceneId && hasOwn(sceneMap, currentSceneId)){
      var curSceneCh = textOf(sceneMap[currentSceneId].chapter_id
        || sceneMap[currentSceneId].chapterId);
      if(curSceneCh && curSceneCh !== currentChapterId){
        return invalidContext([mkError("scene_chapter_mismatch", "state.scene_id",
          "State 当前场景不属于当前章")]);
      }
    }

    if(!isObj(intent)){
      return invalidIntent([mkError("invalid_intent", "intent", "intent 必须是对象")]);
    }
    var textField = readField(intent, ["text"]);
    if(!textField.present || typeof textField.value !== "string"){
      return invalidIntent([mkError("invalid_intent", "intent.text", "intent.text 必须是字符串")]);
    }
    var text = textField.value;
    var actionType = textOf(readField(intent, ["action_type", "actionType"]).value).trim();
    var targetChapter = textOf(readField(intent, ["target_chapter", "targetChapter"]).value).trim();
    var targetScene = textOf(readField(intent, ["target_scene", "targetScene"]).value).trim();
    var evRes = readIdList(intent, ["completedEvents", "completed_events"]);
    if(evRes.error) return invalidIntent([evRes.error]);
    var anRes = readIdList(intent, ["anchorsCompleted", "anchors_completed"]);
    if(anRes.error) return invalidIntent([anRes.error]);

    var rr = resolveRules(o.rules);
    if(!rr || !rr.ok){
      return invalidRules((rr && rr.errors) || [mkError("invalid_rules", "rules", "规则非法")]);
    }
    var rules = Array.isArray(rr.rules) ? rr.rules : [];

    if(targetChapter){
      var chIssue = chapterTargetIssue(targetChapter, currentChapterId, story, state, norm);
      if(chIssue) return hardResult("locked_chapter", [chIssue], "L4");
    }
    if(targetScene){
      var scIssue = sceneTargetIssue(targetScene, targetChapter, currentChapterId,
        story, state, norm, sceneMap);
      if(scIssue) return hardResult(scIssue.code, [scIssue.reason], scIssue.level);
    }

    var unknownReasons = collectUnknownReasons(evRes.ids, anRes.ids, norm);
    if(unknownReasons.length){
      return hardResult("unknown_event", unknownReasons, "L4");
    }

    var forbiddenCode = "";
    var forbiddenLevel = "L3";
    var forbiddenReasons = [];
    for(var fi = 0; fi < rules.length; fi++){
      var fr = rules[fi];
      if(!fr || fr.kind !== "forbidden_terms") continue;
      var hit = matchedTerm(fr.terms || [], text);
      if(!hit) continue;
      if(!forbiddenCode){
        forbiddenCode = fr.code || "forbidden_term";
        forbiddenLevel = fr.decisionLevel || "L3";
      }
      forbiddenReasons.push(ruleReason(fr,
        "规则 " + (fr.id || "forbidden_terms") + " 命中禁用词: " + hit));
    }
    if(forbiddenReasons.length){
      return hardResult(forbiddenCode || "forbidden_term", forbiddenReasons, forbiddenLevel);
    }

    var reqHardCode = "";
    var reqHardLevel = "L3";
    var reqHardReasons = [];
    for(var hi = 0; hi < rules.length; hi++){
      var hr = rules[hi];
      if(!hr || hr.kind !== "required_terms" || hr.mode !== "hard") continue;
      if(anyTermPresent(hr.terms || [], text)) continue;
      if(!reqHardCode){
        reqHardCode = hr.code || "required_term_missing";
        reqHardLevel = hr.decisionLevel || "L3";
      }
      reqHardReasons.push(ruleReason(hr,
        "规则 " + (hr.id || "required_terms") + " 缺少必需词: "
        + (hr.terms || []).join(" / ")));
    }
    if(reqHardReasons.length){
      return hardResult(reqHardCode || "required_term_missing", reqHardReasons, reqHardLevel);
    }

    var softCode = "";
    var softLevel = "L2";
    var softReasons = [];
    function addSoft(code, level, reason){
      if(!softCode){
        softCode = code;
        softLevel = level || "L2";
      }
      if(reason) softReasons.push(reason);
    }
    if(actionType && currentSceneId && hasOwn(sceneMap, currentSceneId)){
      var curScene = sceneMap[currentSceneId];
      var sceneAllowed = normalizeActions(curScene.allowed_actions
        || curScene.allowedActions);
      if(sceneAllowed.length && !actionAllowed(actionType, sceneAllowed)){
        addSoft("action_not_allowed", "L2",
          "action_type \"" + actionType + "\" 不在场景 " + currentSceneId
          + " 的 allowed_actions 中");
      }
    }
    for(var si = 0; si < rules.length; si++){
      var sr0 = rules[si];
      if(!sr0) continue;
      if(sr0.kind === "required_terms" && sr0.mode === "soft"){
        if(!anyTermPresent(sr0.terms || [], text)){
          addSoft(sr0.code || "required_term_missing", sr0.decisionLevel || "L2",
            ruleReason(sr0, "规则 " + (sr0.id || "required_terms")
              + " 缺少必需词: " + (sr0.terms || []).join(" / ")));
        }
      } else if(sr0.kind === "allowed_actions"){
        if(actionType && !actionAllowed(actionType, sr0.actions || [])){
          addSoft(sr0.code || "action_not_allowed", sr0.decisionLevel || "L2",
            ruleReason(sr0, "action_type \"" + actionType
              + "\" 不在规则 " + (sr0.id || "allowed_actions") + " 的允许动作中"));
        }
      }
    }
    if(softReasons.length){
      return softResult(softCode || "action_not_allowed", softReasons, softLevel);
    }
    return passResult(o.skipLlm === true);
  } catch(e){
    return invalidContext([mkError("internal_error", "judge", "规则裁决内部错误")]);
  }
}

/* ---------- 候选差量校验 ---------- */

function collectProposalList(sources, keys, label){
  var out = [];
  for(var i = 0; i < sources.length; i++){
    var src = sources[i];
    if(!isObj(src)) continue;
    var field = readField(src, keys);
    if(!field.present || field.value === undefined || field.value === null) continue;
    if(!Array.isArray(field.value)){
      return { list: [], error: mkError("invalid_proposal", label,
        label + " 必须是数组") };
    }
    for(var j = 0; j < field.value.length; j++){
      if(hasOwn(field.value, j)) out.push(field.value[j]);
    }
  }
  return { list: out, error: null };
}
function firstNonEmptyField(sources, keys){
  for(var i = 0; i < sources.length; i++){
    var src = sources[i];
    if(!isObj(src)) continue;
    var f = readField(src, keys);
    if(f.present && f.value !== undefined && f.value !== null){
      var s = textOf(f.value).trim();
      if(s) return s;
    }
  }
  return "";
}
function checkProposal(story, state, proposal, opts){
  try {
    if(!isObj(proposal)){
      return failResult(false, "invalid_proposal",
        [mkError("invalid_proposal", "proposal", "proposal 必须是对象")]);
    }
    var deltaField = readField(proposal, ["proposedDelta", "proposed_delta", "delta"]);
    var delta = (deltaField.present && isObj(deltaField.value)) ? deltaField.value : null;
    var sources = delta ? [proposal, delta] : [proposal];
    var ce = collectProposalList(sources,
      ["completedEvents", "completed_events"], "completedEvents");
    if(ce.error){
      return failResult(false, "invalid_proposal", [ce.error]);
    }
    var ac = collectProposalList(sources,
      ["anchorsCompleted", "anchors_completed"], "anchorsCompleted");
    if(ac.error){
      return failResult(false, "invalid_proposal", [ac.error]);
    }
    var targetChapter = firstNonEmptyField(sources,
      ["target_chapter", "targetChapter", "chapter_id", "chapterId"]);
    var targetScene = firstNonEmptyField(sources,
      ["target_scene", "targetScene", "scene_id", "sceneId"]);
    var textRaw = readField(proposal, ["text"]).value;
    var text = typeof textRaw === "string" ? textRaw : "";
    var actionType = textOf(readField(proposal, ["action_type", "actionType"]).value).trim();
    var built = { text: text };
    if(actionType) built.action_type = actionType;
    if(targetChapter) built.target_chapter = targetChapter;
    if(targetScene) built.target_scene = targetScene;
    if(ce.list.length) built.completedEvents = ce.list;
    if(ac.list.length) built.anchorsCompleted = ac.list;
    return checkIntent(story, state, built, opts);
  } catch(e){
    return invalidContext([mkError("internal_error", "proposal", "候选差量校验内部错误")]);
  }
}

/* ---------- 摘要 ---------- */

function explain(result){
  try {
    if(!isObj(result)) return "storyjudge: no result";
    var parts = [];
    var lvl = textOf(result.decisionLevel);
    if(lvl) parts.push(lvl);
    if(result.hardBlock) parts.push("hard-block");
    else if(result.feasible === false) parts.push("infeasible");
    else if(result.needLlm) parts.push("needs-llm");
    else parts.push("allowed");
    var code = textOf(result.code);
    if(code) parts.push(code);
    var reasons = [];
    if(Array.isArray(result.reasons)){
      for(var i = 0; i < result.reasons.length; i++){
        var r = textOf(result.reasons[i]).trim();
        if(r) reasons.push(r);
      }
    }
    if(reasons.length) parts.push(reasons.join("; "));
    return parts.join(" | ");
  } catch(e){
    return "storyjudge: result unavailable";
  }
}

var api = {
  VERSION: VERSION,
  version: VERSION,
  compileRules: compileRules,
  checkIntent: checkIntent,
  checkProposal: checkProposal,
  explain: explain
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof globalThis !== "undefined") globalThis.RP_STORYJUDGE = api;
if(root) root.RP_STORYJUDGE = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
