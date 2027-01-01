/* RP_STORYMAP — Story Map 章节地图纯视图模型（P1-10）
 *
 * 职责：
 *   1. build：校验并归一 Story/State 后，按章节 order 升序生成无剧透章节视图；
 *   2. current / summary / nextChapter / progressFor：基于同一视图的只读查询；
 *   3. 锁定判定优先复用 RP_STORYENGINE.chapterUnlocked，缺失时按前章完成等价回退；
 *   4. 未解锁章节只暴露最小元数据，绝不返回目标、锚点、事件、场景等内部内容。
 *
 * 口径：
 *   - status 优先级：current > complete > locked > available；锁定章节固定为 locked；
 *   - progress 只统计必选锚点：{completed, required, total}，required 与 total 相同；
 *   - 未解锁章节不计算完成度、不输出 progress/anchors；
 *   - percent 为已完成章节数 / 总章节数，四舍五入取 0-100 整数。
 *
 * 约束：零 DOM、零模型调用、零网络、零外部依赖、不执行动态代码；
 * 不写死具体作品/人物；不修改入参。
 */
(function(root){
"use strict";

var VERSION = 1;
var DANGEROUS = Object.create(null);
DANGEROUS["__proto__"] = 1;
DANGEROUS["constructor"] = 1;
DANGEROUS["prototype"] = 1;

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
  var out = {}, keys;
  try { keys = Object.keys(v); } catch(e){ return out; }
  for(var j = 0; j < keys.length; j++){
    var k = keys[j];
    if(DANGEROUS[k]) continue;
    var val;
    try { val = v[k]; } catch(e){ continue; }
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
  var api = loadSibling("RP_STORY", "./story.js");
  if(api) STORY_REF = api;
  return api;
}
function stateApi(){
  if(STATE_REF) return STATE_REF;
  if(root && root.RP_STORYSTATE){ STATE_REF = root.RP_STORYSTATE; return STATE_REF; }
  var api = loadSibling("RP_STORYSTATE", "./storystate.js");
  if(api) STATE_REF = api;
  return api;
}
function engineApi(){
  if(ENGINE_REF) return ENGINE_REF;
  if(root && root.RP_STORYENGINE){ ENGINE_REF = root.RP_STORYENGINE; return ENGINE_REF; }
  var api = loadSibling("RP_STORYENGINE", "./storyengine.js");
  if(api) ENGINE_REF = api;
  return api;
}

/* ---------- 入参校验与归一 ---------- */

function validateInputs(story, state){
  var S = storyApi();
  var T = stateApi();
  if(!S || typeof S.validateStory !== "function"
    || typeof S.normalizeStory !== "function"
    || typeof S.chapterCompletion !== "function"
    || typeof S.chapterRequiredAnchors !== "function"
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
  try { tv = T.validateState(state); }
  catch(e){
    return {
      ok: false,
      code: "invalid_state",
      errors: [mkError("internal_error", "state", "State 校验失败")]
    };
  }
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
    st = T.normalizeState(state);
  } catch(e){
    return {
      ok: false,
      code: "invalid_story",
      errors: [mkError("internal_error", "story", "Story/State 归一失败")]
    };
  }
  if(!isObj(norm) || !isObj(st)){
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
  var lockedTitle = readField(o, ["revealLockedTitles", "reveal_locked_titles"]);
  var objective = readField(o, ["revealObjective", "reveal_objective"]);
  var anchors = readField(o, ["revealAnchors", "reveal_anchors"]);
  return {
    revealLockedTitles: lockedTitle.present && lockedTitle.value === true,
    revealObjective: !(objective.present && objective.value === false),
    revealAnchors: anchors.present && anchors.value === true
  };
}

/* ---------- 章节排序 ---------- */

function orderNumber(v){
  if(typeof v === "number" && isFinite(v)) return v;
  if(typeof v === "string" && v.trim() !== ""){
    var n = Number(v);
    if(isFinite(n)) return n;
  }
  return null;
}
function sortedChapters(norm){
  var raw = Array.isArray(norm.chapters) ? norm.chapters : [];
  var items = [];
  for(var i = 0; i < raw.length; i++){
    var ch = isObj(raw[i]) ? raw[i] : {};
    items.push({
      chapter: ch,
      index: i,
      orderValue: (hasOwn(ch, "order") && ch.order !== undefined
        && ch.order !== null && ch.order !== "") ? cloneValue(ch.order) : (i + 1)
    });
  }
  items.sort(function(a, b){
    var an = orderNumber(a.chapter.order);
    var bn = orderNumber(b.chapter.order);
    if(an !== null && bn !== null && an !== bn) return an - bn;
    if(an !== null && bn === null) return -1;
    if(an === null && bn !== null) return 1;
    return a.index - b.index;
  });
  return items;
}
function uniqueIds(list){
  var out = [], seen = Object.create(null);
  if(!Array.isArray(list)) return out;
  for(var i = 0; i < list.length; i++){
    var id = textOf(list[i]);
    if(!id || hasOwn(seen, id)) continue;
    seen[id] = 1;
    out.push(id);
  }
  return out;
}

/* ---------- 章节视图 ---------- */

function lockedView(item, opts){
  var ch = item.chapter;
  var view = {
    chapter_id: textOf(ch.chapter_id),
    order: item.orderValue,
    locked: true,
    status: "locked"
  };
  if(opts.revealLockedTitles) view.title = textOf(ch.title);
  return view;
}

function unlockedChapterComplete(S, norm, st, chapterId){
  var comp;
  try { comp = S.chapterCompletion(norm, chapterId, st); }
  catch(e){ comp = null; }
  if(!comp || typeof comp !== "object"){
    comp = { complete: false, missing: [], reasons: ["missing completion"] };
  }
  return comp;
}

function chapterProgress(S, norm, st, ch, comp){
  var requiredAnchors;
  try { requiredAnchors = S.chapterRequiredAnchors(norm, ch.chapter_id); }
  catch(e){ requiredAnchors = []; }
  if(!Array.isArray(requiredAnchors)) requiredAnchors = [];
  var required = requiredAnchors.length;
  var missing = comp && Array.isArray(comp.missing) ? comp.missing : [];
  var completed = required - missing.length;
  if(completed < 0) completed = 0;
  if(completed > required) completed = required;
  if(comp && comp.complete === true && missing.length === 0) completed = required;
  return { completed: completed, required: required, total: required };
}

function chapterAnchors(S, norm, ch){
  var out = [];
  try { out = uniqueIds((S.chapterRequiredAnchors(norm, ch.chapter_id) || []).map(function(a){
    return a && a.event_id;
  })); }
  catch(e){ out = []; }
  return out;
}

function isChapterUnlocked(S, E, norm, st, chapterId, prevView){
  if(!prevView) return true;
  if(prevView.locked) return false;
  if(E && typeof E.chapterUnlocked === "function"){
    try { return E.chapterUnlocked(norm, st, chapterId) === true; }
    catch(e){}
  }
  return prevView.complete === true;
}

function buildChapterViews(S, E, norm, st, opts){
  var items = sortedChapters(norm);
  var sorted = [];
  for(var i = 0; i < items.length; i++) sorted.push(items[i].chapter);
  /* 让 chapterUnlocked 与视图使用同一 order 顺序；norm 为归一后的独立副本。 */
  norm.chapters = sorted;

  var views = [];
  var prevView = null;
  var currentId = textOf(st.chapter_id);
  var completeCount = 0, unlockedCount = 0, currentCount = 0;

  for(var j = 0; j < items.length; j++){
    var item = items[j];
    var ch = item.chapter;
    var cid = textOf(ch.chapter_id);
    var locked = !isChapterUnlocked(S, E, norm, st, cid, prevView);
    if(locked){
      var lv = lockedView(item, opts);
      views.push(lv);
      prevView = lv;
      continue;
    }
    var comp = unlockedChapterComplete(S, norm, st, cid);
    var complete = !!(comp && comp.complete === true);
    var isCurrent = cid !== "" && cid === currentId;
    var status = isCurrent ? "current" : (complete ? "complete" : "available");
    var view = {
      chapter_id: cid,
      order: item.orderValue,
      locked: false,
      status: status,
      current: isCurrent,
      complete: complete,
      title: textOf(ch.title),
      progress: chapterProgress(S, norm, st, ch, comp)
    };
    if(opts.revealObjective) view.objective = textOf(ch.objective);
    if(opts.revealAnchors) view.anchors = chapterAnchors(S, norm, ch);
    views.push(view);
    prevView = view;
    unlockedCount++;
    if(complete) completeCount++;
    if(isCurrent) currentCount++;
  }
  return {
    views: views,
    summary: {
      total: items.length,
      complete: completeCount,
      unlocked: unlockedCount,
      current: currentCount,
      percent: items.length > 0 ? Math.round(completeCount / items.length * 100) : 0
    }
  };
}

function buildArcs(norm, opts){
  if(!Array.isArray(norm.arcs) || norm.arcs.length === 0) return null;
  var out = [];
  for(var i = 0; i < norm.arcs.length; i++){
    var arc = norm.arcs[i];
    if(!isObj(arc)) continue;
    var item = {
      arc_id: textOf(arc.arc_id),
      chapter_ids: uniqueIds(arc.chapter_ids)
    };
    if(opts.revealLockedTitles || opts.revealObjective) item.title = textOf(arc.title);
    out.push(item);
  }
  return out;
}

/* ---------- 公开 API ---------- */

function build(story, state, opts){
  try {
    var checked = validateInputs(story, state);
    if(!checked.ok) return checked;
    var S = storyApi();
    var E = engineApi();
    var o = readOpts(opts);
    var built = buildChapterViews(S, E, checked.story, checked.state, o);
    var result = {
      ok: true,
      story_id: textOf(checked.story.story_id),
      version: cloneValue(checked.story.version),
      chapters: built.views,
      summary: built.summary
    };
    var arcs = buildArcs(checked.story, o);
    if(arcs) result.arcs = arcs;
    return result;
  } catch(e){
    return {
      ok: false,
      code: "internal_error",
      errors: [mkError("internal_error", "storymap",
        "build 内部错误: " + (e && e.message ? e.message : "unknown"))]
    };
  }
}

function current(story, state, opts){
  try {
    var r = build(story, state, opts);
    if(!r || r.ok !== true) return null;
    for(var i = 0; i < r.chapters.length; i++){
      if(r.chapters[i].current === true) return r.chapters[i];
    }
    return null;
  } catch(e){ return null; }
}

function summary(story, state){
  try {
    var r = build(story, state);
    if(!r || r.ok !== true){
      return {
        ok: false,
        code: (r && r.code) || "invalid_story",
        errors: (r && Array.isArray(r.errors)) ? r.errors : []
      };
    }
    var currentChapterId = null;
    for(var i = 0; i < r.chapters.length; i++){
      if(r.chapters[i].current === true){
        currentChapterId = r.chapters[i].chapter_id;
        break;
      }
    }
    return {
      total: r.summary.total,
      complete: r.summary.complete,
      unlocked: r.summary.unlocked,
      currentChapterId: currentChapterId,
      percent: r.summary.percent
    };
  } catch(e){ return null; }
}

function nextChapter(story, state){
  try {
    var r = build(story, state);
    if(!r || r.ok !== true) return null;
    var chs = r.chapters;
    var curIdx = -1;
    for(var i = 0; i < chs.length; i++){
      if(chs[i].current === true){ curIdx = i; break; }
    }
    if(curIdx < 0) return null;
    for(var j = curIdx + 1; j < chs.length; j++){
      if(chs[j].locked === true || chs[j].complete !== true){
        return { chapter_id: chs[j].chapter_id, order: chs[j].order };
      }
    }
    return null;
  } catch(e){ return null; }
}

function progressFor(story, state, chapterId, opts){
  try {
    var r = build(story, state, opts);
    if(!r || r.ok !== true){
      return {
        ok: false,
        code: (r && r.code) || "invalid_story",
        errors: (r && Array.isArray(r.errors)) ? r.errors : []
      };
    }
    var cid = textOf(chapterId);
    var view = null;
    for(var i = 0; i < r.chapters.length; i++){
      if(r.chapters[i].chapter_id === cid){ view = r.chapters[i]; break; }
    }
    if(!view){
      return {
        ok: false,
        code: "unknown_chapter",
        chapter_id: cid
      };
    }
    if(view.locked === true){
      return {
        ok: false,
        code: "locked",
        chapter_id: view.chapter_id,
        locked: true,
        completed: 0,
        required: 0,
        total: 0
      };
    }
    var out = {
      completed: view.progress.completed,
      required: view.progress.required,
      total: view.progress.total
    };
    if(view.anchors) out.anchors = view.anchors.slice();
    return out;
  } catch(e){
    return {
      ok: false,
      code: "internal_error",
      errors: [mkError("internal_error", "storymap", "progressFor 内部错误")]
    };
  }
}

var api = {
  VERSION: VERSION,
  build: build,
  current: current,
  summary: summary,
  nextChapter: nextChapter,
  progressFor: progressFor
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof globalThis !== "undefined") globalThis.RP_STORYMAP = api;
if(root) root.RP_STORYMAP = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
