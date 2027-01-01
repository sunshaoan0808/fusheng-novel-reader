/* RP_STORYSETTLE — Story 章末结算纯视图模型（P1-13）
 *
 * 职责：
 *   1. settle：校验并归一 Story / WorldState 后生成当前章的无剧透结算视图；
 *   2. previewNext：返回下一章安全预览，默认只含 chapter_id / order / locked；
 *   3. toText：把结算结果转成短中文纯文本（不生成 HTML，转义交给 UI）；
 *   4. validateResult / summary：结果结构校验与精简摘要辅助。
 *
 * 口径：
 *   - 当前章优先取 opts.chapterId，其次取 state.chapter_id；不存在返回 unknown_chapter；
 *   - 章节完成度复用 RP_STORY.chapterCompletion；必选锚点完成数才计入 counts.completed，
 *     可选锚点完成数单独计入 counts.optionalCompleted；
 *   - 未完成时默认返回 { ok:false, code:"chapter_incomplete" }；opts.allowIncomplete:true
 *     返回 complete:false 的进行中视图（只给当前章字段，不泄露未来章内容）；
 *   - next / previewNext 默认只含 { chapter_id, order, locked }，locked 表示下一章尚未解锁；
 *     opts.revealNext:true（settle）或 opts.reveal:true（previewNext）才附带 title / objective；
 *   - state.relationships 兼容对象与数组；所有字符串截断、数组限量、输出深拷贝；
 *     不修改入参，不读取 FateLine 全局模块；opts.fateLine 只读取摘要字段。
 *
 * 约束：零 DOM、零模型调用、零网络、零外部依赖、不执行动态代码；
 * 不写死具体作品/人物。
 */
(function(root){
"use strict";

var VERSION = 1;
var MAX_TEXT = 500;
var MAX_FACTS = 50;
var MAX_MEMORIES = 20;
var MAX_RELATIONSHIPS = 50;
var MAX_ANCHORS = 100;
var MAX_ITEMS = 50;
var MAX_KEYS = 50;
var MAX_DEPTH = 20;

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
function sanitizeValue(v, depth, stack){
  if(v === null) return null;
  var t = typeof v;
  if(t === "string") return clip(v);
  if(t === "boolean") return v;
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
      var cv = sanitizeValue(av, d + 1, st);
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
      var cval = sanitizeValue(val, d + 1, st);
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
function stableKey(v, depth, stack){
  if(v === null) return "null";
  var t = typeof v;
  if(t === "string") return "s:" + v;
  if(t === "number") return "n:" + (isFinite(v) ? String(v) : "NaN");
  if(t === "boolean") return "b:" + (v ? "1" : "0");
  if(t === "undefined") return "u";
  var d = depth || 0;
  if(d > MAX_DEPTH) return "deep";
  var st = stack || [];
  if(st.indexOf(v) >= 0) return "cycle";
  st.push(v);
  var out;
  if(Array.isArray(v)){
    var parts = [];
    for(var i = 0; i < v.length; i++) parts.push(stableKey(v[i], d + 1, st));
    out = "a:[" + parts.join(",") + "]";
  } else if(isObj(v)){
    var keys;
    try { keys = Object.keys(v); } catch(e){ keys = []; }
    var safeKeys = [];
    for(var j = 0; j < keys.length; j++){
      if(!DANGEROUS[keys[j]]) safeKeys.push(keys[j]);
    }
    safeKeys.sort();
    var bits = [];
    for(var m = 0; m < safeKeys.length; m++){
      var k = safeKeys[m];
      bits.push(JSON.stringify(k) + ":" + stableKey(getOwn(v, k), d + 1, st));
    }
    out = "o:{" + bits.join(",") + "}";
  } else {
    out = "?";
  }
  st.pop();
  return out;
}
function cloneRaw(v, depth, stack){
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
      var cv = cloneRaw(av, d + 1, st);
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
      var cval = cloneRaw(val, d + 1, st);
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
function uniqueIds(list, max){
  var out = [], seen = Object.create(null);
  if(!Array.isArray(list)) return out;
  var limit = max || MAX_ANCHORS;
  for(var i = 0; i < list.length; i++){
    if(out.length >= limit) break;
    var id = textOf(list[i]).trim();
    if(!id || hasOwn(seen, id)) continue;
    seen[id] = 1;
    out.push(id);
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

/* ---------- 关系数组兼容 ---------- */
function relationshipArrayToMap(arr){
  var out = {};
  if(!Array.isArray(arr)) return out;
  for(var i = 0; i < arr.length; i++){
    if(!hasOwn(arr, i)) continue;
    var item;
    try { item = arr[i]; } catch(e){ continue; }
    var id = "";
    if(isObj(item)){
      id = textOf(readField(item, ["character_id", "characterId", "id"]).value).trim();
    } else if(typeof item === "string" || typeof item === "number"){
      id = textOf(item).trim();
    }
    if(!id || DANGEROUS[id]) id = "rel-" + (i + 1);
    var val = {};
    if(isObj(item)){
      var clean = cloneRaw(item, 0, []);
      if(isObj(clean)) val = clean;
    } else if(typeof item === "string"){
      val = { stage: clip(item) };
    }
    safeSet(out, id, val);
  }
  return out;
}
function adaptStateForValidation(state){
  if(!isObj(state)) return null;
  var keys;
  try { keys = Object.keys(state); } catch(e){ return null; }
  for(var i = 0; i < keys.length; i++){
    if(DANGEROUS[keys[i]]) return null;
  }
  var out = {};
  for(var j = 0; j < keys.length; j++){
    var k = keys[j];
    if(k === "relationships"){
      safeSet(out, k, relationshipArrayToMap(getOwn(state, k)));
    } else {
      safeSet(out, k, getOwn(state, k));
    }
  }
  return out;
}

/* ---------- 入参校验与归一 ---------- */
function validateInputs(story, rawState){
  var S = storyApi();
  var T = stateApi();
  if(!S || typeof S.validateStory !== "function"
    || typeof S.normalizeStory !== "function"
    || typeof S.chapterCompletion !== "function"
    || !T || typeof T.validateState !== "function"){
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

  var stateInput = rawState;
  var tv;
  try { tv = T.validateState(rawState); }
  catch(e){ tv = null; }
  if((!tv || tv.ok !== true) && isObj(rawState)
    && Array.isArray(getOwn(rawState, "relationships"))){
    var adapted = adaptStateForValidation(rawState);
    if(adapted){
      var tv2;
      try { tv2 = T.validateState(adapted); }
      catch(e2){ tv2 = null; }
      if(tv2 && tv2.ok === true){
        stateInput = adapted;
        tv = tv2;
      } else if(tv2 && Array.isArray(tv2.errors) && tv2.errors.length){
        tv = tv2;
      }
    }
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
    if(T && typeof T.normalizeState === "function"){
      st = T.normalizeState(stateInput);
    } else {
      st = fallbackState(stateInput);
    }
  } catch(e){
    return {
      ok: false,
      code: "invalid_story",
      errors: [mkError("internal_error", "story", "Story/State 归一失败")]
    };
  }
  if(!isObj(norm) || !isObj(st) || !Array.isArray(norm.chapters)){
    return {
      ok: false,
      code: "invalid_story",
      errors: [mkError("invalid_story", "story", "Story/State 归一结果非法")]
    };
  }
  return { ok: true, story: norm, state: st };
}
function fallbackState(raw){
  var src = isObj(raw) ? raw : {};
  var rel = readField(src, ["relationships"]).value;
  if(Array.isArray(rel)) rel = relationshipArrayToMap(rel);
  return {
    chapter_id: textOf(readField(src, ["chapter_id", "chapterId"]).value),
    completed_events: cloneRaw(readField(src, ["completed_events", "completedEvents"]).value, 0, []),
    anchors_completed: cloneRaw(readField(src, ["anchors_completed", "anchorsCompleted"]).value, 0, []),
    established_facts: cloneRaw(readField(src, ["established_facts", "establishedFacts"]).value, 0, []),
    relationships: cloneRaw(rel, 0, [])
  };
}

/* ---------- 章节辅助 ---------- */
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
    var ov = (hasOwn(ch, "order") && ch.order !== undefined
      && ch.order !== null && ch.order !== "") ? cloneRaw(ch.order, 0, []) : (i + 1);
    if(ov === undefined || ov === null || ov === "") ov = i + 1;
    items.push({ chapter: ch, index: i, orderValue: ov });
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
function findChapter(items, chapterId){
  for(var i = 0; i < items.length; i++){
    if(textOf(items[i].chapter.chapter_id) === chapterId) return i;
  }
  return -1;
}
function nextItemAfter(items, chapterId){
  var idx = findChapter(items, chapterId);
  if(idx < 0 || idx + 1 >= items.length) return null;
  return items[idx + 1];
}

/* ---------- 选项 ---------- */
function readOpts(raw){
  var o = isObj(raw) ? raw : {};
  var cid = readField(o, ["chapterId", "chapter_id"]);
  var allow = readField(o, ["allowIncomplete", "allow_incomplete"]);
  var revealNext = readField(o, ["revealNext", "reveal_next"]);
  var reveal = readField(o, ["reveal"]);
  return {
    chapterId: cid.present ? textOf(cid.value).trim() : "",
    allowIncomplete: allow.present && allow.value === true,
    revealNext: (revealNext.present && revealNext.value === true)
      || (reveal.present && reveal.value === true),
    reveal: reveal.present && reveal.value === true
  };
}

/* ---------- 锚点 / 事实 / 关系 / 记忆 ---------- */
function completedIdSet(state){
  var set = Object.create(null);
  function add(v){
    if(v === null || v === undefined) return;
    if(typeof v === "string" || typeof v === "number"){
      var s = textOf(v).trim();
      if(s) set[s] = 1;
      return;
    }
    if(isObj(v)){
      if(v.contributed === false || v.player === false || v.verified === false
        || v.completed === false || v.done === false || v.ok === false) return;
      var id = textOf(readField(v,
        ["event_id", "eventId", "anchor_id", "anchorId", "id"]).value).trim();
      if(id) set[id] = 1;
    }
  }
  function addList(list){
    if(!Array.isArray(list)) return;
    for(var i = 0; i < list.length; i++){
      if(!hasOwn(list, i)) continue;
      var it;
      try { it = list[i]; } catch(e){ continue; }
      add(it);
    }
  }
  addList(state.completed_events);
  addList(state.anchors_completed);
  addList(state.completedEvents);
  addList(state.anchorsCompleted);
  return set;
}
function missingIdSet(comp){
  var set = Object.create(null);
  if(!comp || !Array.isArray(comp.missing)) return set;
  for(var i = 0; i < comp.missing.length; i++){
    var id = textOf(comp.missing[i]).trim();
    if(id) set[id] = 1;
  }
  return set;
}
function buildAnchors(norm, st, chapter, comp){
  var required = uniqueIds(chapter.required_anchor_ids, MAX_ANCHORS);
  var optional = uniqueIds(chapter.optional_anchor_ids, MAX_ANCHORS);
  var done = completedIdSet(st);
  var missing = missingIdSet(comp);
  var complete = !!(comp && comp.complete === true);
  var reqDone = [], optDone = [];
  for(var i = 0; i < required.length; i++){
    var rid = required[i];
    if(missing[rid]) continue;
    if(complete || done[rid]) reqDone.push(rid);
  }
  for(var j = 0; j < optional.length; j++){
    var oid = optional[j];
    if(done[oid]) optDone.push(oid);
  }
  var completed = uniqueIds(reqDone.concat(optDone), MAX_ANCHORS * 2);
  return {
    completed_anchors: completed,
    required_anchors: required,
    optional_anchors: optional,
    counts: {
      completed: reqDone.length,
      required: required.length,
      optionalCompleted: optDone.length
    }
  };
}
function buildFacts(state){
  var raw = Array.isArray(state.established_facts) ? state.established_facts : [];
  var out = [], seen = Object.create(null);
  for(var i = 0; i < raw.length; i++){
    if(out.length >= MAX_FACTS) break;
    if(!hasOwn(raw, i)) continue;
    var item;
    try { item = raw[i]; } catch(e){ continue; }
    var clean = sanitizeValue(item, 0, []);
    if(clean === undefined) continue;
    if(typeof clean === "string" && !clean.trim()) continue;
    var key = stableKey(clean, 0, []);
    if(hasOwn(seen, key)) continue;
    seen[key] = 1;
    out.push(clean);
  }
  return out;
}
function buildRelationships(state){
  var out = [];
  var rel = state.relationships;
  if(Array.isArray(rel)) rel = relationshipArrayToMap(rel);
  if(isObj(rel)){
    var keys;
    try { keys = Object.keys(rel); } catch(e){ keys = []; }
    for(var i = 0; i < keys.length; i++){
      if(out.length >= MAX_RELATIONSHIPS) break;
      var key = keys[i];
      if(DANGEROUS[key] || !key) continue;
      var rawVal;
      try { rawVal = rel[key]; } catch(e){ continue; }
      var clean = sanitizeValue(rawVal, 0, []);
      var entry = {};
      if(isObj(clean)){
        var ekeys = Object.keys(clean);
        for(var j = 0; j < ekeys.length; j++){
          var ek = ekeys[j];
          if(DANGEROUS[ek] || ek === "id" || ek === "characterId") continue;
          safeSet(entry, ek, clean[ek]);
        }
      } else if(typeof clean === "string"){
        safeSet(entry, "stage", clip(clean));
      }
      safeSet(entry, "character_id", clip(key));
      if(!hasOwn(entry, "stage")) safeSet(entry, "stage", "");
      out.push(entry);
    }
  }
  return out;
}
function buildMemories(opts){
  if(!isObj(opts) || !hasOwn(opts, "memories")) return undefined;
  var raw;
  try { raw = opts.memories; } catch(e){ return undefined; }
  if(!Array.isArray(raw)) return undefined;
  var out = [];
  for(var i = 0; i < raw.length; i++){
    if(out.length >= MAX_MEMORIES) break;
    if(!hasOwn(raw, i)) continue;
    var item;
    try { item = raw[i]; } catch(e){ continue; }
    var clean = sanitizeValue(item, 0, []);
    if(clean === undefined) continue;
    out.push(clean);
  }
  return out;
}

/* ---------- 下一章 / 结算视图 ---------- */
function buildNext(items, currentId, complete, reveal){
  var next = nextItemAfter(items, currentId);
  if(!next) return null;
  var ch = next.chapter;
  var out = {
    chapter_id: textOf(ch.chapter_id),
    order: next.orderValue,
    locked: !complete
  };
  if(reveal === true){
    out.title = clip(ch.title);
    out.objective = clip(ch.objective);
  }
  return out;
}
function chapterMeta(ch){
  return {
    title: clip(ch.title),
    objective: clip(ch.objective),
    cost: clip(ch.cost),
    opponent: clip(ch.opponent),
    deadline: clip(ch.deadline),
    deadline_turns: (typeof ch.deadline_turns === "number"
      && isFinite(ch.deadline_turns) && ch.deadline_turns >= 0)
      ? ch.deadline_turns : 0,
    end_hook: clip(ch.end_hook),
    next_question: clip(ch.next_question)
  };
}
function attachFateLine(result, opts){
  if(!isObj(opts) || !hasOwn(opts, "fateLine")) return;
  var fl;
  try { fl = opts.fateLine; } catch(e){ return; }
  if(!isObj(fl)) return;
  var cp = readField(fl, ["costPaid", "cost_paid"]);
  if(cp.present){
    var cleanCp = sanitizeValue(cp.value, 0, []);
    if(cleanCp !== undefined) result.costPaid = cleanCp;
  }
  var vs = readField(fl, ["vars"]);
  if(vs.present){
    var cleanVs = sanitizeValue(vs.value, 0, []);
    if(cleanVs !== undefined) result.vars = cleanVs;
  }
}
function errorResult(code, message, extra){
  var r = {
    ok: false,
    code: code,
    errors: [mkError(code, "", message)]
  };
  if(isObj(extra)){
    var keys = Object.keys(extra);
    for(var i = 0; i < keys.length; i++){
      var k = keys[i];
      if(DANGEROUS[k] || hasOwn(r, k)) continue;
      safeSet(r, k, extra[k]);
    }
  }
  return r;
}

/* ---------- 公开 API ---------- */
function settle(story, storyState, opts){
  try {
    var checked = validateInputs(story, storyState);
    if(!checked.ok) return checked;
    var S = storyApi();
    var o = readOpts(opts);
    var norm = checked.story;
    var st = checked.state;
    var items = sortedChapters(norm);
    var cid = o.chapterId || textOf(st.chapter_id).trim();
    if(!cid) return errorResult("unknown_chapter", "未指定当前章节", { chapter_id: "" });
    var idx = findChapter(items, cid);
    if(idx < 0) return errorResult("unknown_chapter", "章节不存在", { chapter_id: cid });
    var chapter = items[idx].chapter;

    var comp, compFailed = false;
    try { comp = S.chapterCompletion(norm, cid, st); }
    catch(e){ comp = null; compFailed = true; }
    if(compFailed || !comp || typeof comp !== "object"){
      return errorResult("completion_failed", "章节完成度计算失败",
        { chapter_id: cid });
    }
    var complete = comp.complete === true;
    if(!complete && !o.allowIncomplete){
      return errorResult("chapter_incomplete", "当前章节尚未完成", {
        chapter_id: cid,
        complete: false
      });
    }

    var meta = chapterMeta(chapter);
    var anchors = buildAnchors(norm, st, chapter, comp);
    var result = {
      ok: true,
      chapter_id: cid,
      title: meta.title,
      objective: meta.objective,
      cost: meta.cost,
      opponent: meta.opponent,
      deadline: meta.deadline,
      deadline_turns: meta.deadline_turns,
      complete: complete,
      completed_anchors: anchors.completed_anchors,
      required_anchors: anchors.required_anchors,
      optional_anchors: anchors.optional_anchors,
      counts: anchors.counts,
      facts: buildFacts(st),
      relationships: buildRelationships(st),
      next: buildNext(items, cid, complete, o.revealNext),
      end_hook: meta.end_hook,
      next_question: meta.next_question
    };
    var memories = buildMemories(opts);
    if(memories !== undefined) result.memories = memories;
    attachFateLine(result, opts);
    return result;
  } catch(e){
    return errorResult("internal_error", "settle 内部错误");
  }
}

function previewNext(story, storyState, opts){
  try {
    var checked = validateInputs(story, storyState);
    if(!checked.ok) return null;
    var S = storyApi();
    var o = readOpts(opts);
    var norm = checked.story;
    var st = checked.state;
    var items = sortedChapters(norm);
    var cid = o.chapterId || textOf(st.chapter_id).trim();
    if(!cid) return null;
    var idx = findChapter(items, cid);
    if(idx < 0) return null;
    var next = nextItemAfter(items, cid);
    if(!next) return null;
    var comp;
    try { comp = S.chapterCompletion(norm, cid, st); }
    catch(e){ comp = null; }
    var complete = !!(comp && comp.complete === true);
    return buildNext(items, cid, complete, o.reveal);
  } catch(e){
    return null;
  }
}

function toText(summary, opts){
  try {
    if(!isObj(summary) || summary.ok !== true) return "";
    var lines = [];
    var title = clip(summary.title);
    var cid = clip(summary.chapter_id);
    var head = "章末结算：" + (title || cid || "当前章");
    if(summary.complete === false) head += "（进行中）";
    lines.push(head);
    if(summary.objective) lines.push("目标：" + clip(summary.objective));
    if(summary.cost) lines.push("代价：" + clip(summary.cost));
    if(summary.opponent) lines.push("对手：" + clip(summary.opponent));
    if(summary.deadline) lines.push("期限：" + clip(summary.deadline));
    var c = isObj(summary.counts) ? summary.counts : null;
    if(c){
      var countLine = "必选锚点：" + textOf(c.completed) + "/" + textOf(c.required);
      if(typeof c.optionalCompleted === "number" && c.optionalCompleted > 0){
        countLine += "，可选完成：" + textOf(c.optionalCompleted);
      }
      lines.push(countLine);
    }
    if(summary.end_hook) lines.push("本章钩子：" + clip(summary.end_hook));
    if(summary.next_question) lines.push("下一步问题：" + clip(summary.next_question));
    if(isObj(summary.next)){
      var n = summary.next;
      var nextLine = "下一章：" + clip(n.chapter_id);
      if(n.title) nextLine += " " + clip(n.title);
      if(n.objective) nextLine += "——" + clip(n.objective);
      if(n.locked === true) nextLine += "（未解锁）";
      lines.push(nextLine);
    }
    var out = lines.join("\n");
    var limit = MAX_TEXT * 4;
    return out.length > limit ? out.slice(0, limit) : out;
  } catch(e){
    return "";
  }
}

function validateResult(result){
  try {
    if(!isObj(result) || result.ok !== true){
      return {
        ok: false,
        code: "invalid_result",
        errors: [mkError("invalid_result", "", "result must be an ok settle result")]
      };
    }
    var errors = [];
    function needType(k, t, nullable){
      if(!hasOwn(result, k)){
        errors.push(mkError("missing_field", k, k + " is required"));
        return;
      }
      var v = result[k];
      if(nullable === true && v === null) return;
      if(typeof v !== t){
        errors.push(mkError("invalid_type", k, k + " must be " + t));
      }
    }
    function needString(k){
      if(!hasOwn(result, k) || typeof result[k] !== "string"
        || result[k].length > MAX_TEXT){
        errors.push(mkError("invalid_result", k, k + " must be a bounded string"));
      }
    }
    needString("chapter_id");
    needString("title");
    needString("objective");
    needString("cost");
    needString("opponent");
    needString("deadline");
    needString("end_hook");
    needString("next_question");
    if(typeof result.deadline_turns !== "number" || !isFinite(result.deadline_turns)
      || result.deadline_turns < 0){
      errors.push(mkError("invalid_result", "deadline_turns",
        "deadline_turns must be a non-negative number"));
    }
    if(typeof result.complete !== "boolean"){
      errors.push(mkError("invalid_result", "complete", "complete must be boolean"));
    }
    ["completed_anchors", "required_anchors", "optional_anchors",
      "facts", "relationships"].forEach(function(k){
      if(!Array.isArray(result[k])){
        errors.push(mkError("invalid_result", k, k + " must be an array"));
      }
    });
    if(!isObj(result.counts)){
      errors.push(mkError("invalid_result", "counts", "counts must be an object"));
    } else {
      ["completed", "required", "optionalCompleted"].forEach(function(k){
        var v = result.counts[k];
        if(typeof v !== "number" || !isFinite(v) || Math.floor(v) !== v || v < 0){
          errors.push(mkError("invalid_result", "counts." + k,
            k + " must be a non-negative integer"));
        }
      });
    }
    if(isObj(result.next)){
      if(typeof result.next.chapter_id !== "string" || !result.next.chapter_id){
        errors.push(mkError("invalid_result", "next.chapter_id",
          "next.chapter_id must be a non-empty string"));
      }
      if(hasOwn(result.next, "locked") && typeof result.next.locked !== "boolean"){
        errors.push(mkError("invalid_result", "next.locked",
          "next.locked must be boolean"));
      }
    }
    if(result.next !== null && result.next !== undefined
      && !isObj(result.next)){
      errors.push(mkError("invalid_result", "next", "next must be object or null"));
    }
    if(errors.length){
      return { ok: false, code: "invalid_result", errors: errors };
    }
    return { ok: true };
  } catch(e){
    return {
      ok: false,
      code: "invalid_result",
      errors: [mkError("invalid_result", "", "validateResult failed")]
    };
  }
}

function compactOf(r){
  if(!r || r.ok !== true) return r;
  return {
    ok: true,
    chapter_id: r.chapter_id,
    complete: r.complete,
    counts: cloneRaw(r.counts, 0, []),
    next: cloneRaw(r.next, 0, []),
    end_hook: r.end_hook,
    next_question: r.next_question
  };
}
function summary(a, b, c){
  try {
    if(b === undefined && isObj(a) && hasOwn(a, "ok")
      && hasOwn(a, "chapter_id")
      && (hasOwn(a, "counts") || hasOwn(a, "completed_anchors"))){
      return compactOf(a);
    }
    var r = settle(a, b, c);
    if(!r || r.ok !== true) return r;
    return compactOf(r);
  } catch(e){
    return errorResult("internal_error", "summary 内部错误");
  }
}

var api = {
  VERSION: VERSION,
  MAX_TEXT: MAX_TEXT,
  MAX_FACTS: MAX_FACTS,
  MAX_MEMORIES: MAX_MEMORIES,
  MAX_RELATIONSHIPS: MAX_RELATIONSHIPS,
  MAX_ANCHORS: MAX_ANCHORS,
  settle: settle,
  previewNext: previewNext,
  toText: toText,
  validateResult: validateResult,
  summary: summary
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof globalThis !== "undefined") globalThis.RP_STORYSETTLE = api;
if(root) root.RP_STORYSETTLE = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
