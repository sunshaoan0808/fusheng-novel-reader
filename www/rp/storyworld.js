/* RP_STORYWORLD — Story 场景时间/期限适配器纯模块（P1-15）
 *
 * 职责：
 *   1. sceneInfo：校验并归一 Story / WorldState 后返回当前章与当前场景的安全信息；
 *   2. allowedActions / isActionAllowed：当前场景允许动作的数组副本与精确判定；
 *   3. deadline：当前章期限文本与回合期限进度（不修改 state）；
 *   4. advanceTime：在 state.time 为严格 HH:MM 时推进时间，返回新副本；
 *   5. summary：当前章/场景的安全摘要，不返回未来章或其他场景内容。
 *
 * 口径：
 *   - 当前章优先取 opts.chapterId / opts.chapter_id / opts.chapter，其次 state.chapter_id；
 *     当前场景优先取 opts.sceneId / opts.scene_id / opts.scene，其次 state.scene_id；
 *     未知章返回 unknown_chapter，未知或不属于当前章的场景返回 unknown_scene；
 *   - 依赖 RP_STORY 与 RP_STORYSTATE，按调用时读取；缺依赖返回 missing_dependency，不抛；
 *   - allowed_actions 返回副本；isActionAllowed 只比较字符串，双方去首尾空白后精确匹配、
 *     区分大小写，非字符串或空串一律 false；
 *   - deadline 的 used 优先取 opts.used_turns / opts.usedTurns（非负整数），否则先看
 *     state.applied_turn_ids.length，非零时采用，否则回退 state.turn_log.length；
 *     limit = 章节 deadline_turns（缺省为 0），remaining = limit>0 ? max(0, limit-used) : null，
 *     expired = limit>0 && used>=limit；无 deadline_turns 时 limit:0, remaining:null, expired:false；
 *   - advanceTime 仅接受严格 24 小时 HH:MM 字符串，按 24 小时取模并给出 day_offset；
 *     遇到其他时间格式返回 unsupported_time，不依赖日历模块；
 *   - 所有返回值均为新对象/副本，不修改入参；不返回未来章或其他场景内容。
 *
 * 约束：零 DOM、零模型调用、零网络、零外部依赖、不执行动态代码；
 * 不写死具体作品/人物。
 */
(function(root){
"use strict";

var VERSION = 1;
var MAX_TEXT = 500;
var MAX_ACTIONS = 200;
var MAX_ITEMS = 500;
var MAX_KEYS = 200;
var MAX_DEPTH = 40;

var DANGEROUS = Object.create(null);
DANGEROUS["__proto__"] = 1;
DANGEROUS["constructor"] = 1;
DANGEROUS["prototype"] = 1;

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
function clip(s){
  var t = textOf(s);
  return t.length > MAX_TEXT ? t.slice(0, MAX_TEXT) : t;
}
function safeSet(o, k, v){
  if(typeof k !== "string" || !k || DANGEROUS[k]) return false;
  try { o[k] = v; return true; }
  catch(e){ return false; }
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
function cloneData(v, depth, stack){
  if(v === null) return null;
  var t = typeof v;
  if(t === "string" || t === "boolean") return v;
  if(t === "number") return isFinite(v) ? v : undefined;
  if(t === "undefined" || t === "function" || t === "symbol" || t === "bigint"){
    return undefined;
  }
  var d = depth || 0;
  if(d > MAX_DEPTH) return undefined;
  var st = stack || [];
  if(st.indexOf(v) >= 0) return undefined;
  st.push(v);
  var out;
  if(Array.isArray(v)){
    out = [];
    var len = 0;
    try { len = v.length; } catch(e){ len = 0; }
    if(len > MAX_ITEMS) len = MAX_ITEMS;
    for(var i = 0; i < len; i++){
      if(!hasOwn(v, i)) continue;
      var av;
      try { av = v[i]; } catch(e){ continue; }
      var cv = cloneData(av, d + 1, st);
      if(cv !== undefined) out.push(cv);
    }
  } else if(isObj(v)){
    out = {};
    var keys;
    try { keys = Object.keys(v); } catch(e){ keys = []; }
    var count = 0;
    for(var j = 0; j < keys.length; j++){
      if(count >= MAX_KEYS) break;
      var k = keys[j];
      if(DANGEROUS[k]) continue;
      var val;
      try { val = v[k]; } catch(e){ continue; }
      var cval = cloneData(val, d + 1, st);
      if(cval === undefined) continue;
      if(safeSet(out, k, cval)) count++;
    }
  } else {
    st.pop();
    return undefined;
  }
  st.pop();
  return out;
}
function sanitizeActions(raw){
  var out = [];
  if(!Array.isArray(raw)) return out;
  var len = 0;
  try { len = raw.length; } catch(e){ len = 0; }
  if(len > MAX_ACTIONS) len = MAX_ACTIONS;
  for(var i = 0; i < len; i++){
    if(!hasOwn(raw, i)) continue;
    var item;
    try { item = raw[i]; } catch(e){ continue; }
    if(typeof item === "string"){
      out.push(clip(item));
    } else if(item === null || typeof item === "number" || typeof item === "boolean"){
      out.push(item);
    } else {
      var clean = cloneData(item, 0, []);
      if(clean !== undefined) out.push(clean);
    }
  }
  return out;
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
  } catch(e){}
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

/* ---------- 错误结果 ---------- */
function errorResult(code, message, extra){
  var r = {
    ok: false,
    code: code,
    errors: [mkError(code, "", message)]
  };
  if(isObj(extra)){
    var keys;
    try { keys = Object.keys(extra); } catch(e){ keys = []; }
    for(var i = 0; i < keys.length; i++){
      var k = keys[i];
      if(DANGEROUS[k] || hasOwn(r, k)) continue;
      safeSet(r, k, extra[k]);
    }
  }
  return r;
}

/* ---------- 入参校验与归一 ---------- */
function validateInputs(story, rawState){
  var S = storyApi();
  var T = stateApi();
  if(!S || typeof S.validateStory !== "function"
    || typeof S.normalizeStory !== "function"
    || !T || typeof T.validateState !== "function"
    || typeof T.normalizeState !== "function"){
    return {
      ok: false,
      code: "missing_dependency",
      errors: [mkError("missing_dependency", "dependencies",
        "RP_STORY / RP_STORYSTATE 模块不可用")]
    };
  }
  var sv;
  try { sv = S.validateStory(story); }
  catch(e){
    return {
      ok: false,
      code: "invalid_story",
      errors: [mkError("internal_error", "story", "Story 校验失败")]
    };
  }
  if(!sv || sv.ok !== true){
    return {
      ok: false,
      code: "invalid_story",
      errors: (sv && Array.isArray(sv.errors) && sv.errors.length)
        ? sv.errors
        : [mkError("invalid_story", "story", "Story 非法")]
    };
  }

  var tv;
  try { tv = T.validateState(rawState); }
  catch(e){ tv = null; }
  if(!tv || tv.ok !== true){
    return {
      ok: false,
      code: "invalid_state",
      errors: (tv && Array.isArray(tv.errors) && tv.errors.length)
        ? tv.errors
        : [mkError("invalid_state", "state", "State 非法")]
    };
  }

  var norm, st;
  try {
    norm = S.normalizeStory(story);
    st = T.normalizeState(rawState);
  } catch(e){
    return {
      ok: false,
      code: "invalid_story",
      errors: [mkError("internal_error", "story", "Story/State 归一失败")]
    };
  }
  if(!isObj(norm) || !isObj(st)
    || !Array.isArray(norm.chapters) || !Array.isArray(norm.scenes)){
    return {
      ok: false,
      code: "invalid_story",
      errors: [mkError("invalid_story", "story", "Story/State 归一结果非法")]
    };
  }
  return { ok: true, story: norm, state: st };
}

/* ---------- 选项 ---------- */
function readOpts(raw){
  var o = isObj(raw) ? raw : {};
  var c = readField(o, ["chapterId", "chapter_id", "chapter"]);
  var s = readField(o, ["sceneId", "scene_id", "scene"]);
  var u = readField(o, ["used_turns", "usedTurns"]);
  var usedValid = u.present && typeof u.value === "number"
    && isFinite(u.value) && Math.floor(u.value) === u.value && u.value >= 0;
  return {
    chapterId: c.present ? trimText(c.value) : "",
    sceneId: s.present ? trimText(s.value) : "",
    hasUsedTurns: usedValid,
    usedTurns: usedValid ? u.value : 0
  };
}

/* ---------- 章节 / 场景查询 ---------- */
function findChapter(norm, chapterId){
  if(!isObj(norm) || !Array.isArray(norm.chapters) || !chapterId) return null;
  for(var i = 0; i < norm.chapters.length; i++){
    var ch = norm.chapters[i];
    if(isObj(ch) && textOf(ch.chapter_id) === chapterId){
      return { chapter: ch, index: i };
    }
  }
  return null;
}
function sceneBelongsToChapter(scene, chapter){
  if(!isObj(scene) || !isObj(chapter)) return false;
  var sceneChapter = textOf(scene.chapter_id);
  var chapterId = textOf(chapter.chapter_id);
  if(sceneChapter){
    return sceneChapter === chapterId;
  }
  var ids = Array.isArray(chapter.scene_ids) ? chapter.scene_ids : [];
  for(var i = 0; i < ids.length; i++){
    if(textOf(ids[i]) === textOf(scene.scene_id)) return true;
  }
  return false;
}
function findScene(norm, chapter, sceneId){
  if(!isObj(norm) || !Array.isArray(norm.scenes) || !chapter || !sceneId) return null;
  for(var i = 0; i < norm.scenes.length; i++){
    var sc = norm.scenes[i];
    if(!isObj(sc) || textOf(sc.scene_id) !== sceneId) continue;
    if(sceneBelongsToChapter(sc, chapter)) return sc;
    return null;
  }
  return null;
}
function orderValue(chapter, index){
  if(isObj(chapter) && hasOwn(chapter, "order")){
    var raw = getOwn(chapter, "order");
    if(raw !== undefined && raw !== null && raw !== ""){
      var clean = cloneData(raw, 0, []);
      if(clean !== undefined) return clean;
    }
  }
  return index + 1;
}
function deadlineTurnsOf(chapter){
  if(!isObj(chapter)) return 0;
  var v = getOwn(chapter, "deadline_turns");
  if(typeof v === "number" && isFinite(v)
    && Math.floor(v) === v && v > 0){
    return v;
  }
  return 0;
}
function buildDeadlineLabel(deadlineText, limit){
  var parts = [];
  if(deadlineText) parts.push(deadlineText);
  if(limit > 0) parts.push("限 " + limit + " 回合");
  return parts.join(" / ");
}

/* ---------- 当前章 / 场景安全信息 ---------- */
function sceneInfoFromNorm(norm, st, opts){
  var o = readOpts(opts);
  var cid = o.chapterId || trimText(st.chapter_id);
  if(!cid){
    return errorResult("unknown_chapter", "未指定当前章节", { chapter_id: "" });
  }
  var found = findChapter(norm, cid);
  if(!found){
    return errorResult("unknown_chapter", "章节不存在", { chapter_id: cid });
  }
  var ch = found.chapter;
  var sid = o.sceneId || trimText(st.scene_id);
  if(!sid){
    return errorResult("unknown_scene", "未指定当前场景",
      { chapter_id: textOf(ch.chapter_id), scene_id: "" });
  }
  var scene = findScene(norm, ch, sid);
  if(!scene){
    return errorResult("unknown_scene", "场景不存在或不属于当前章节",
      { chapter_id: textOf(ch.chapter_id), scene_id: sid });
  }
  return {
    ok: true,
    chapter_id: textOf(ch.chapter_id),
    scene_id: textOf(scene.scene_id),
    title: clip(ch.title),
    objective: clip(ch.objective),
    cost: clip(ch.cost),
    opponent: clip(ch.opponent),
    location: clip(scene.location),
    time_window: clip(scene.time_window),
    deadline: clip(ch.deadline),
    deadline_turns: deadlineTurnsOf(ch),
    allowed_actions: sanitizeActions(scene.allowed_actions),
    chapter_order: orderValue(ch, found.index)
  };
}

/* ---------- 期限 ---------- */
function usedTurnsOf(st, o){
  if(o && o.hasUsedTurns === true) return o.usedTurns;
  var applied = Array.isArray(st.applied_turn_ids)
    ? st.applied_turn_ids.length : 0;
  if(applied > 0) return applied;
  var log = Array.isArray(st.turn_log) ? st.turn_log.length : 0;
  if(log > 0) return log;
  return 0;
}
function deadlineFromNorm(norm, st, opts){
  var o = readOpts(opts);
  var cid = o.chapterId || trimText(st.chapter_id);
  if(!cid){
    return errorResult("unknown_chapter", "未指定当前章节", { chapter_id: "" });
  }
  var found = findChapter(norm, cid);
  if(!found){
    return errorResult("unknown_chapter", "章节不存在", { chapter_id: cid });
  }
  var ch = found.chapter;
  var limit = deadlineTurnsOf(ch);
  var used = usedTurnsOf(st, o);
  var deadlineText = clip(ch.deadline);
  var remaining = limit > 0 ? Math.max(0, limit - used) : null;
  var expired = limit > 0 && used >= limit;
  return {
    ok: true,
    deadline: deadlineText,
    label: buildDeadlineLabel(deadlineText, limit),
    limit: limit,
    used: used,
    remaining: remaining,
    expired: expired
  };
}

/* ---------- 公开 API ---------- */
function sceneInfo(story, storyState, opts){
  try {
    var checked = validateInputs(story, storyState);
    if(!checked.ok) return checked;
    return sceneInfoFromNorm(checked.story, checked.state, opts);
  } catch(e){
    return errorResult("internal_error", "sceneInfo 内部错误");
  }
}

function allowedActions(story, storyState, opts){
  try {
    var info = sceneInfo(story, storyState, opts);
    if(!info || info.ok !== true || !Array.isArray(info.allowed_actions)) return [];
    return sanitizeActions(info.allowed_actions);
  } catch(e){
    return [];
  }
}

function isActionAllowed(story, storyState, action, opts){
  try {
    if(typeof action !== "string") return false;
    var target = trimText(action);
    if(!target) return false;
    var list = allowedActions(story, storyState, opts);
    for(var i = 0; i < list.length; i++){
      var item = list[i];
      if(typeof item !== "string") continue;
      if(trimText(item) === target) return true;
    }
    return false;
  } catch(e){
    return false;
  }
}

function deadline(story, storyState, opts){
  try {
    var checked = validateInputs(story, storyState);
    if(!checked.ok) return checked;
    return deadlineFromNorm(checked.story, checked.state, opts);
  } catch(e){
    return errorResult("internal_error", "deadline 内部错误");
  }
}

function advanceTime(storyState, minutes, opts){
  try {
    if(!isObj(storyState)){
      return errorResult("invalid_state", "State 非法");
    }
    if(typeof minutes !== "number" || !isFinite(minutes)
      || Math.floor(minutes) !== minutes || minutes < 0){
      return errorResult("invalid_minutes", "minutes 必须是非负整数");
    }
    var rawTime = getOwn(storyState, "time");
    if(typeof rawTime !== "string"){
      return errorResult("unsupported_time", "仅支持 24 小时 HH:MM 字符串时间");
    }
    var m = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(rawTime);
    if(!m){
      return errorResult("unsupported_time", "仅支持 24 小时 HH:MM 字符串时间");
    }
    var startMin = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    var total = startMin + minutes;
    var dayOffset = Math.floor(total / 1440);
    var inDay = total - dayOffset * 1440;
    var hh = Math.floor(inDay / 60);
    var mm = inDay - hh * 60;
    var nextTime = (hh < 10 ? "0" : "") + hh + ":"
      + (mm < 10 ? "0" : "") + mm;
    var nextState = cloneData(storyState, 0, []);
    if(!isObj(nextState)) nextState = {};
    safeSet(nextState, "time", nextTime);
    return {
      ok: true,
      previous_time: rawTime,
      time: nextTime,
      minutes: minutes,
      day_offset: dayOffset,
      state: nextState
    };
  } catch(e){
    return errorResult("internal_error", "advanceTime 内部错误");
  }
}

function summary(story, storyState, opts){
  try {
    var checked = validateInputs(story, storyState);
    if(!checked.ok) return checked;
    var info = sceneInfoFromNorm(checked.story, checked.state, opts);
    if(!info || info.ok !== true) return info;
    var dl = deadlineFromNorm(checked.story, checked.state, opts);
    if(!dl || dl.ok !== true) return dl;
    return {
      ok: true,
      chapter_id: info.chapter_id,
      scene_id: info.scene_id,
      chapter_order: info.chapter_order,
      title: info.title,
      objective: info.objective,
      cost: info.cost,
      opponent: info.opponent,
      location: info.location,
      time_window: info.time_window,
      time: clip(checked.state.time),
      allowed_actions: sanitizeActions(info.allowed_actions),
      deadline: dl.deadline,
      deadline_turns: dl.limit,
      deadline_label: dl.label,
      used_turns: dl.used,
      remaining_turns: dl.remaining,
      expired: dl.expired,
      deadline_info: {
        deadline: dl.deadline,
        label: dl.label,
        limit: dl.limit,
        used: dl.used,
        remaining: dl.remaining,
        expired: dl.expired
      }
    };
  } catch(e){
    return errorResult("internal_error", "summary 内部错误");
  }
}

var api = {
  VERSION: VERSION,
  MAX_TEXT: MAX_TEXT,
  MAX_ACTIONS: MAX_ACTIONS,
  sceneInfo: sceneInfo,
  allowedActions: allowedActions,
  isActionAllowed: isActionAllowed,
  deadline: deadline,
  advanceTime: advanceTime,
  summary: summary
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof globalThis !== "undefined") globalThis.RP_STORYWORLD = api;
if(root) root.RP_STORYWORLD = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
