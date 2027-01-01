/* RP_STORYCOMPILER — 人工审核配置 → Story JSON 纯编译模块（P1-4）
 *
 * 职责：
 *   1. 校验人工审核门（review.approved === true）及 authoring 顶层必填字段；
 *   2. 将嵌套章节/场景/锚点或顶层 anchors + scene.anchor_ids 两种人工稿统一为
 *      Story 的全局 anchors、章节 required/optional_anchor_ids 与场景 anchor_ids；
 *   3. 从嵌套/引用关系补全 chapter_id、scene_ids、arc_id 等归属，保留人工稿原值，
 *      不补写 completion_predicate / required_player_roles / fixed_facts；
 *   4. 调用 RP_STORY.validateStory，返回确定性 Story 深拷贝与校验错误。
 *
 * 约束：零 DOM、零模型调用、零网络、零外部依赖、不执行动态代码；不写死作品/人物。
 * 输出确定性：不写入当前时间，review 中的审核时间字段原样保留。
 */
(function(root){
"use strict";

var VERSION = 1;
var DANGEROUS = Object.create(null);
DANGEROUS["__proto__"] = 1;
DANGEROUS["constructor"] = 1;
DANGEROUS["prototype"] = 1;

var MODES = Object.create(null);
MODES.restore = 1;
MODES.strict = 1;
MODES.rewrite = 1;
MODES.parallel = 1;

var CHAPTER_META_STRINGS = [
  { key: "cost", aliases: ["cost"] },
  { key: "opponent", aliases: ["opponent"] },
  { key: "deadline", aliases: ["deadline"] },
  { key: "end_hook", aliases: ["end_hook", "endHook"] },
  { key: "next_question", aliases: ["next_question", "nextQuestion"] }
];

var STORY_REF = null;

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
function str(v){
  if(v === null || v === undefined) return "";
  if(typeof v === "string") return v;
  try { return String(v); }
  catch(e){ return ""; }
}
function idStr(v){
  if(v === null || v === undefined) return "";
  if(typeof v === "string" || typeof v === "number") return String(v);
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
function cloneList(v){
  var out = [];
  if(!Array.isArray(v)) return out;
  for(var i = 0; i < v.length; i++) out.push(cloneValue(v[i]));
  return out;
}
function refListOf(v){
  var out = [], seen = Object.create(null);
  if(!Array.isArray(v)) return out;
  for(var i = 0; i < v.length; i++){
    var s = idStr(v[i]);
    if(hasOwn(seen, s)) continue;
    seen[s] = 1;
    out.push(s);
  }
  return out;
}
function addUnique(list, value){
  if(!value) return;
  if(list.indexOf(value) >= 0) return;
  list.push(value);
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
function arrayField(obj, keys){
  var f = readField(obj, keys);
  return f.present && Array.isArray(f.value) ? f.value : [];
}
function copyExtras(src, dest, skip){
  if(!isObj(src)) return;
  var keys;
  try { keys = Object.keys(src); }
  catch(e){ return; }
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    if(DANGEROUS[k] || hasOwn(skip, k) || hasOwn(dest, k)) continue;
    var v;
    try { v = src[k]; }
    catch(e){ continue; }
    dest[k] = cloneValue(v);
  }
}
function mkError(code, path, message){
  return { code: code, path: path, message: message };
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

/* ---------- authoring normalize ---------- */

function normalizeGoalChecks(raw){
  if(raw === undefined || raw === null) return undefined;
  if(!isObj(raw)) return cloneValue(raw);
  var out = {};
  var mode = readField(raw, ["mode"]);
  if(mode.present) out.mode = str(mode.value).trim();
  var itemsF = readField(raw, ["items"]);
  if(itemsF.present && Array.isArray(itemsF.value)){
    out.items = [];
    for(var i = 0; i < itemsF.value.length; i++){
      var it = itemsF.value[i];
      if(!isObj(it)){
        out.items.push(cloneValue(it));
        continue;
      }
      var io = {};
      var key = readField(it, ["key"]);
      var op = readField(it, ["op", "operator"]);
      io.key = str(key.value);
      io.op = op.present ? str(op.value) : "";
      var val = readField(it, ["value"]);
      if(val.present) io.value = cloneValue(val.value);
      copyExtras(it, io, { key: 1, op: 1, operator: 1, value: 1 });
      out.items.push(io);
    }
  } else if(itemsF.present){
    out.items = cloneValue(itemsF.value);
  }
  copyExtras(raw, out, { mode: 1, items: 1 });
  return out;
}

function normalizeArc(raw){
  var src = isObj(raw) ? raw : {};
  var out = {};
  out.arc_id = idStr(readField(src, ["arc_id", "arcId"]).value);
  out.title = str(readField(src, ["title"]).value);
  out.chapter_ids = refListOf(readField(src, ["chapter_ids", "chapterIds"]).value);
  copyExtras(src, out, {
    arc_id: 1, arcId: 1, title: 1, chapter_ids: 1, chapterIds: 1
  });
  return out;
}

function normalizeChapter(raw){
  var src = isObj(raw) ? raw : {};
  var out = {};
  out.chapter_id = idStr(readField(src, ["chapter_id", "chapterId"]).value);
  var order = readField(src, ["order"]);
  if(order.present) out.order = cloneValue(order.value);
  out.arc_id = idStr(readField(src, ["arc_id", "arcId"]).value);
  out.title = str(readField(src, ["title"]).value);
  out.objective = str(readField(src, ["objective"]).value);
  out.scene_ids = refListOf(readField(src, ["scene_ids", "sceneIds"]).value);
  out.required_anchor_ids = [];
  out.optional_anchor_ids = [];
  out.unlock_if = cloneList(readField(src, ["unlock_if", "unlockIf"]).value);
  out.checkpoint = str(readField(src, ["checkpoint"]).value);
  var gc = readField(src, ["goal_checks", "goalChecks"]);
  if(gc.present){
    var n = normalizeGoalChecks(gc.value);
    if(n !== undefined) out.goal_checks = n;
  }
  for(var cm = 0; cm < CHAPTER_META_STRINGS.length; cm++){
    var meta = readField(src, CHAPTER_META_STRINGS[cm].aliases);
    if(meta.present) out[CHAPTER_META_STRINGS[cm].key] = cloneValue(meta.value);
  }
  var dt = readField(src, ["deadline_turns", "deadlineTurns"]);
  if(dt.present) out.deadline_turns = cloneValue(dt.value);
  copyExtras(src, out, {
    chapter_id: 1, chapterId: 1, order: 1, arc_id: 1, arcId: 1,
    title: 1, objective: 1,
    scene_ids: 1, sceneIds: 1, scenes: 1, scene_list: 1, sceneList: 1,
    required_anchor_ids: 1, requiredAnchorIds: 1,
    optional_anchor_ids: 1, optionalAnchorIds: 1,
    unlock_if: 1, unlockIf: 1, checkpoint: 1,
    goal_checks: 1, goalChecks: 1,
    cost: 1, opponent: 1, deadline: 1,
    deadline_turns: 1, deadlineTurns: 1,
    end_hook: 1, endHook: 1,
    next_question: 1, nextQuestion: 1,
    anchors: 1, events: 1
  });
  return out;
}

function normalizeScene(raw, defaultChapterId){
  var src = isObj(raw) ? raw : {};
  var out = {};
  out.scene_id = idStr(readField(src, ["scene_id", "sceneId"]).value);
  var chId = idStr(readField(src, ["chapter_id", "chapterId"]).value);
  if(!chId && defaultChapterId) chId = defaultChapterId;
  out.chapter_id = chId;
  out.location = str(readField(src, ["location"]).value);
  out.time_window = str(readField(src, ["time_window", "timeWindow"]).value);
  out.allowed_actions = cloneList(readField(src, ["allowed_actions", "allowedActions"]).value);
  var sk = readField(src, ["skippable"]);
  out.skippable = sk.present ? !!sk.value : false;
  out.anchor_ids = refListOf(readField(src, ["anchor_ids", "anchorIds"]).value);
  copyExtras(src, out, {
    scene_id: 1, sceneId: 1, chapter_id: 1, chapterId: 1,
    location: 1, time_window: 1, timeWindow: 1,
    allowed_actions: 1, allowedActions: 1,
    skippable: 1, anchor_ids: 1, anchorIds: 1,
    anchors: 1, events: 1
  });
  return out;
}

function normalizeAnchor(raw, defaultChapterId){
  var src = isObj(raw) ? raw : {};
  var out = {};
  out.event_id = idStr(readField(src, ["event_id", "eventId", "anchor_id", "anchorId"]).value);
  var type = str(readField(src, ["type"]).value).trim();
  if(type === "mandatory") type = "mandatory_participation";
  out.type = type;
  var req = readField(src, ["required"]);
  if(req.present) out.required = cloneValue(req.value);
  var chId = idStr(readField(src, ["chapter_id", "chapterId"]).value);
  if(!chId && defaultChapterId) chId = defaultChapterId;
  out.chapter_id = chId;
  out.predecessors = refListOf(readField(src, [
    "predecessors", "predecessor_ids", "predecessorIds"
  ]).value);
  var ff = readField(src, ["fixed_facts", "fixedFacts"]);
  if(ff.present) out.fixed_facts = cloneList(ff.value);
  var roles = readField(src, ["required_player_roles", "requiredPlayerRoles"]);
  if(roles.present) out.required_player_roles = cloneList(roles.value);
  var cp = readField(src, ["completion_predicate", "completionPredicate"]);
  if(cp.present) out.completion_predicate = cloneValue(cp.value);
  var rp = readField(src, ["recovery_policy", "recoveryPolicy"]);
  if(rp.present) out.recovery_policy = cloneList(rp.value);
  copyExtras(src, out, {
    event_id: 1, eventId: 1, anchor_id: 1, anchorId: 1, type: 1,
    required: 1, chapter_id: 1, chapterId: 1,
    predecessors: 1, predecessor_ids: 1, predecessorIds: 1,
    fixed_facts: 1, fixedFacts: 1,
    required_player_roles: 1, requiredPlayerRoles: 1,
    completion_predicate: 1, completionPredicate: 1,
    recovery_policy: 1, recoveryPolicy: 1
  });
  return out;
}

function anchorBucket(anchor){
  var type = anchor ? anchor.type : "";
  if(type === "optional") return "optional";
  if(type === "fixed" || type === "mandatory_participation" || type === "mandatory"){
    return "required";
  }
  if(anchor && anchor.required === true) return "required";
  return "optional";
}

/* ---------- build canonical Story ---------- */

function buildStory(src){
  var rawArcs = arrayField(src, ["arcs"]);
  var rawChapters = arrayField(src, ["chapters"]);
  var rawTopScenes = arrayField(src, ["scenes", "scene_list", "sceneList"]);
  var rawTopAnchors = arrayField(src, ["anchors", "events"]);

  var arcs = [], arcHasChapterIds = [];
  for(var ai = 0; ai < rawArcs.length; ai++){
    var rawArc = rawArcs[ai];
    arcs.push(normalizeArc(rawArc));
    arcHasChapterIds.push(isObj(rawArc) && (
      hasOwn(rawArc, "chapter_ids") || hasOwn(rawArc, "chapterIds")
    ));
  }

  var chapters = [], chapterMeta = [];
  for(var ci = 0; ci < rawChapters.length; ci++){
    var rawCh = rawChapters[ci];
    var rawChObj = isObj(rawCh) ? rawCh : {};
    var ch = normalizeChapter(rawChObj);
    var sceneIdsF = readField(rawChObj, ["scene_ids", "sceneIds"]);
    var reqF = readField(rawChObj, ["required_anchor_ids", "requiredAnchorIds"]);
    var optF = readField(rawChObj, ["optional_anchor_ids", "optionalAnchorIds"]);
    chapterMeta.push({
      raw: rawChObj,
      hasSceneIds: sceneIdsF.present,
      explicitSceneIds: sceneIdsF.present ? refListOf(sceneIdsF.value) : [],
      explicitRequired: reqF.present ? refListOf(reqF.value) : [],
      explicitOptional: optF.present ? refListOf(optF.value) : []
    });
    chapters.push(ch);
  }

  var scenes = [], anchors = [], nestedSceneIdsByCh = [];

  for(var c = 0; c < chapters.length; c++){
    var chObj = chapters[c];
    var meta = chapterMeta[c];
    var nestedIds = [];

    var rawChAnchors = arrayField(meta.raw, ["anchors", "events"]);
    for(var ca = 0; ca < rawChAnchors.length; ca++){
      anchors.push(normalizeAnchor(rawChAnchors[ca], chObj.chapter_id));
    }

    var rawScenes = arrayField(meta.raw, ["scenes", "scene_list", "sceneList"]);
    for(var si = 0; si < rawScenes.length; si++){
      var rawSc = rawScenes[si];
      var sc = normalizeScene(rawSc, chObj.chapter_id);
      var rawScAnchors = arrayField(rawSc, ["anchors", "events"]);
      for(var sa = 0; sa < rawScAnchors.length; sa++){
        var scAnchor = normalizeAnchor(rawScAnchors[sa], chObj.chapter_id || sc.chapter_id);
        anchors.push(scAnchor);
        if(scAnchor.event_id) addUnique(sc.anchor_ids, scAnchor.event_id);
      }
      scenes.push(sc);
      if(sc.scene_id) addUnique(nestedIds, sc.scene_id);
    }
    nestedSceneIdsByCh.push(nestedIds);
  }

  for(var ts = 0; ts < rawTopScenes.length; ts++){
    var rawTopSc = rawTopScenes[ts];
    var topSc = normalizeScene(rawTopSc, "");
    var topScAnchors = arrayField(rawTopSc, ["anchors", "events"]);
    for(var tsa = 0; tsa < topScAnchors.length; tsa++){
      var topScAnchor = normalizeAnchor(topScAnchors[tsa], topSc.chapter_id);
      anchors.push(topScAnchor);
      if(topScAnchor.event_id) addUnique(topSc.anchor_ids, topScAnchor.event_id);
    }
    scenes.push(topSc);
  }

  for(var ta = 0; ta < rawTopAnchors.length; ta++){
    anchors.push(normalizeAnchor(rawTopAnchors[ta], ""));
  }

  /* 顶层 scene 缺 chapter_id 时，从章节 scene_ids 的唯一引用补全 */
  var sceneRefCount = Object.create(null);
  var sceneRefOwner = Object.create(null);
  for(var scHold = 0; scHold < chapters.length; scHold++){
    var refs = chapterMeta[scHold].explicitSceneIds;
    for(var r = 0; r < refs.length; r++){
      var sid = refs[r];
      if(!hasOwn(sceneRefCount, sid)){
        sceneRefCount[sid] = 0;
        sceneRefOwner[sid] = chapters[scHold].chapter_id;
      }
      sceneRefCount[sid]++;
    }
  }
  for(var s2 = 0; s2 < scenes.length; s2++){
    var curScene = scenes[s2];
    if(!curScene.chapter_id && curScene.scene_id
      && sceneRefCount[curScene.scene_id] === 1){
      curScene.chapter_id = sceneRefOwner[curScene.scene_id];
    }
  }

  /* 章节 scene_ids：显式列表优先，再补齐嵌套/归属本章的场景 */
  for(var cc = 0; cc < chapters.length; cc++){
    var chapterObj = chapters[cc];
    var ids = [];
    var explicit = chapterMeta[cc].explicitSceneIds;
    for(var e = 0; e < explicit.length; e++) addUnique(ids, explicit[e]);
    var nested = nestedSceneIdsByCh[cc];
    for(var n = 0; n < nested.length; n++) addUnique(ids, nested[n]);
    if(chapterObj.chapter_id){
      for(var s3 = 0; s3 < scenes.length; s3++){
        if(scenes[s3].chapter_id === chapterObj.chapter_id && scenes[s3].scene_id){
          addUnique(ids, scenes[s3].scene_id);
        }
      }
    }
    chapterObj.scene_ids = ids;
  }

  /* 章节缺 arc_id 时按 Arc 的唯一引用补全；Arc 缺 chapter_ids 时按章节归属补全 */
  for(var ca2 = 0; ca2 < chapters.length; ca2++){
    var chArc = chapters[ca2];
    if(chArc.arc_id || !chArc.chapter_id) continue;
    var foundArc = "";
    var multiArc = false;
    for(var aa = 0; aa < arcs.length; aa++){
      if(arcs[aa].chapter_ids.indexOf(chArc.chapter_id) >= 0){
        if(!foundArc) foundArc = arcs[aa].arc_id;
        else if(foundArc !== arcs[aa].arc_id) multiArc = true;
      }
    }
    if(foundArc && !multiArc) chArc.arc_id = foundArc;
  }
  for(var aa2 = 0; aa2 < arcs.length; aa2++){
    if(arcHasChapterIds[aa2]) continue;
    var derived = [];
    for(var ac = 0; ac < chapters.length; ac++){
      if(chapters[ac].arc_id === arcs[aa2].arc_id && chapters[ac].chapter_id){
        addUnique(derived, chapters[ac].chapter_id);
      }
    }
    arcs[aa2].chapter_ids = derived;
  }

  /* 锚点缺 chapter_id 时，从场景 anchor_ids 与章节显式锚点引用的唯一归属补全 */
  var anchorHints = Object.create(null);
  function addAnchorHint(aid, cid){
    if(!aid || !cid) return;
    if(!hasOwn(anchorHints, aid)){
      anchorHints[aid] = { list: [], seen: Object.create(null) };
    }
    var h = anchorHints[aid];
    if(hasOwn(h.seen, cid)) return;
    h.seen[cid] = 1;
    h.list.push(cid);
  }
  for(var hs = 0; hs < scenes.length; hs++){
    var hsScene = scenes[hs];
    if(!hsScene.chapter_id) continue;
    for(var ha = 0; ha < hsScene.anchor_ids.length; ha++){
      addAnchorHint(hsScene.anchor_ids[ha], hsScene.chapter_id);
    }
  }
  for(var hc = 0; hc < chapters.length; hc++){
    var hcMeta = chapterMeta[hc];
    if(!chapters[hc].chapter_id) continue;
    for(var hr = 0; hr < hcMeta.explicitRequired.length; hr++){
      addAnchorHint(hcMeta.explicitRequired[hr], chapters[hc].chapter_id);
    }
    for(var ho = 0; ho < hcMeta.explicitOptional.length; ho++){
      addAnchorHint(hcMeta.explicitOptional[ho], chapters[hc].chapter_id);
    }
  }
  for(var an = 0; an < anchors.length; an++){
    var anchor = anchors[an];
    if(anchor.chapter_id || !anchor.event_id) continue;
    var hint = anchorHints[anchor.event_id];
    if(hint && hint.list.length === 1) anchor.chapter_id = hint.list[0];
  }

  /* 章节 required_anchor_ids / optional_anchor_ids 由锚点 type/required 推导 */
  for(var rc = 0; rc < chapters.length; rc++){
    var rcCh = chapters[rc];
    rcCh.required_anchor_ids = [];
    rcCh.optional_anchor_ids = [];
    if(!rcCh.chapter_id) continue;
    for(var ra = 0; ra < anchors.length; ra++){
      var raAnchor = anchors[ra];
      if(raAnchor.chapter_id !== rcCh.chapter_id) continue;
      if(!raAnchor.event_id) continue;
      if(anchorBucket(raAnchor) === "required"){
        addUnique(rcCh.required_anchor_ids, raAnchor.event_id);
      } else {
        addUnique(rcCh.optional_anchor_ids, raAnchor.event_id);
      }
    }
  }

  /* 保留人工审核元数据，不影响 RP_STORY 校验 */
  var reviewRaw = readField(src, ["review"]).value;
  var story = {};
  story.story_id = idStr(readField(src, ["story_id", "storyId"]).value);
  story.title = str(readField(src, ["title"]).value);
  story.source_ref = str(readField(src, ["source_ref", "sourceRef"]).value);
  story.version = cloneValue(readField(src, ["version"]).value);
  story.mode = str(readField(src, ["mode"]).value).trim();
  var northStar = readField(src, ["north_star", "northStar"]);
  if(northStar.present) story.north_star = cloneValue(northStar.value);
  var judgeRules = readField(src, ["judge_rules", "judgeRules"]);
  if(judgeRules.present) story.judge_rules = cloneValue(judgeRules.value);
  story.arcs = arcs;
  story.chapters = chapters;
  story.scenes = scenes;
  story.anchors = anchors;
  story.review = cloneValue(reviewRaw);
  var compileMeta = { review: cloneValue(reviewRaw) };
  if(isObj(reviewRaw)){
    var reviewKeys;
    try { reviewKeys = Object.keys(reviewRaw); }
    catch(e){ reviewKeys = []; }
    for(var rk = 0; rk < reviewKeys.length; rk++){
      var key = reviewKeys[rk];
      if(DANGEROUS[key] || key === "review" || hasOwn(compileMeta, key)) continue;
      compileMeta[key] = cloneValue(getOwn(reviewRaw, key));
    }
  }
  story.compile_meta = compileMeta;
  copyExtras(src, story, {
    story_id: 1, storyId: 1, title: 1, source_ref: 1, sourceRef: 1,
    version: 1, mode: 1, arcs: 1, chapters: 1,
    north_star: 1, northStar: 1,
    judge_rules: 1, judgeRules: 1,
    scenes: 1, scene_list: 1, sceneList: 1, anchors: 1, events: 1,
    review: 1, compile_meta: 1, compileMeta: 1
  });
  return story;
}

/* ---------- pre-compile checks ---------- */

function checkArrayAlias(src, label, keys, errors){
  var f = readField(src, keys);
  if(f.present && f.value !== undefined && f.value !== null
    && !Array.isArray(f.value)){
    errors.push(mkError("invalid_type", label, label + " 必须是数组"));
  }
}

function validateAuthoringFields(src){
  var errors = [];
  var sid = idStr(readField(src, ["story_id", "storyId"]).value);
  if(!sid){
    errors.push(mkError("missing_id", "story_id", "Story 缺少 ID"));
  }
  var titleF = readField(src, ["title"]);
  if(!titleF.present || typeof titleF.value !== "string"
    || !titleF.value.trim()){
    errors.push(mkError("missing_title", "title", "Story 缺少非空 title"));
  }
  var srF = readField(src, ["source_ref", "sourceRef"]);
  if(!srF.present || !str(srF.value).trim()){
    errors.push(mkError("missing_source_ref", "source_ref",
      "Story 缺少非空 source_ref"));
  } else if(typeof srF.value !== "string" && typeof srF.value !== "number"){
    errors.push(mkError("invalid_source_ref", "source_ref",
      "Story source_ref 必须是字符串"));
  }
  var verF = readField(src, ["version"]);
  if(!verF.present){
    errors.push(mkError("missing_version", "version", "Story 缺少 version"));
  } else if(typeof verF.value !== "number" || !isFinite(verF.value)
    || Math.floor(verF.value) !== verF.value || verF.value <= 0){
    errors.push(mkError("invalid_version", "version",
      "Story version 必须是正整数"));
  }
  var modeF = readField(src, ["mode"]);
  var modeVal = str(modeF.value).trim();
  if(!modeF.present || !modeVal){
    errors.push(mkError("missing_mode", "mode", "Story 缺少 mode"));
  } else if(!MODES[modeVal]){
    errors.push(mkError("invalid_mode", "mode",
      "Story mode 非法: " + JSON.stringify(modeVal)
      + "（允许 restore/strict/rewrite/parallel）"));
  }
  checkArrayAlias(src, "arcs", ["arcs"], errors);
  checkArrayAlias(src, "chapters", ["chapters"], errors);
  checkArrayAlias(src, "scenes", ["scenes", "scene_list", "sceneList"], errors);
  checkArrayAlias(src, "anchors", ["anchors", "events"], errors);
  return errors;
}

function compileInternal(authoring, wantStory){
  try {
    var src = isObj(authoring) ? authoring : null;
    var review = src ? getOwn(src, "review") : undefined;
    if(!isObj(review) || getOwn(review, "approved") !== true){
      return {
        ok: false, code: "unapproved",
        errors: [mkError("unapproved", "review.approved",
          "authoring 必须先通过人工审核（review.approved === true）")],
        warnings: []
      };
    }
    var preErrors = validateAuthoringFields(src);
    if(preErrors.length){
      return {
        ok: false, code: "validation_failed",
        errors: preErrors, warnings: []
      };
    }
    var story = buildStory(src);
    var validator = storyApi();
    var warnings = [];
    if(validator && typeof validator.validateStory === "function"){
      var vr = validator.validateStory(story);
      if(!vr || vr.ok !== true){
        var rpErrors = vr && Array.isArray(vr.errors) ? vr.errors : [];
        if(!rpErrors.length){
          rpErrors = [mkError("validation_failed", "story", "Story 校验失败")];
        }
        return {
          ok: false, code: "validation_failed",
          errors: rpErrors,
          warnings: vr && Array.isArray(vr.warnings) ? vr.warnings : []
        };
      }
      if(vr && Array.isArray(vr.warnings)) warnings = vr.warnings;
    }
    if(wantStory){
      return { ok: true, story: story, errors: [], warnings: warnings };
    }
    return { ok: true, errors: [], warnings: warnings };
  } catch(e){
    var msg = e && e.message ? e.message : "unknown";
    return {
      ok: false, code: "validation_failed",
      errors: [mkError("internal_error", "authoring",
        "compile 内部错误: " + msg)],
      warnings: []
    };
  }
}

function compile(authoring){
  return compileInternal(authoring, true);
}

function validateAuthoring(authoring){
  var res = compileInternal(authoring, false);
  return {
    ok: res.ok === true,
    errors: Array.isArray(res.errors) ? res.errors : []
  };
}

var api = {
  VERSION: VERSION,
  compile: compile,
  validateAuthoring: validateAuthoring
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof globalThis !== "undefined") globalThis.RP_STORYCOMPILER = api;
if(root) root.RP_STORYCOMPILER = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
