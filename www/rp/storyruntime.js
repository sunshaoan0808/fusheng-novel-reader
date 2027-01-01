/* RP_STORYRUNTIME — Story / State / Engine 纯运行时适配层（P1-6b）
 *
 * 职责：
 *   1. compile：调用 RP_STORYCOMPILER 编译 authoring 并缓存编译结果；
 *   2. open：按 session 复用匹配的 WorldState，缺失时初始化并落盘；
 *   3. status / getState：只读章节、场景、完成状态与规范 state 副本；
 *   4. chapterPrompt：只输出当前章节与当前场景的紧凑提示，不泄露未来内容；
 *   5. commitEvidence / advance：把证据与推进委托给 RP_STORYENGINE，
 *      仅在成功后保存 state，失败与幂等规则透传。
 *
 * 约束：零 DOM、零模型调用、零网络、零外部依赖、不执行动态代码；
 * 不写死具体作品/人物；不自动完成锚点，不自动切章。
 */
(function(root){
"use strict";

var VERSION = 1;
var DANGEROUS = Object.create(null);
DANGEROUS["__proto__"] = 1;
DANGEROUS["constructor"] = 1;
DANGEROUS["prototype"] = 1;

var STORY_CACHE = Object.create(null);
var STATE_CACHE = Object.create(null);
var STORY_REF = null;
var STATE_REF = null;
var ENGINE_REF = null;
var COMPILER_REF = null;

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
function escapeHTML(v){
  var s;
  if(v === null || v === undefined) s = "";
  else {
    try { s = String(v); }
    catch(e){ s = ""; }
  }
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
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
function compilerApi(){
  if(COMPILER_REF) return COMPILER_REF;
  if(root && root.RP_STORYCOMPILER){ COMPILER_REF = root.RP_STORYCOMPILER; return COMPILER_REF; }
  COMPILER_REF = loadSibling("RP_STORYCOMPILER", "./storycompiler.js");
  return COMPILER_REF;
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
function storyApi(){
  if(STORY_REF) return STORY_REF;
  if(root && root.RP_STORY){ STORY_REF = root.RP_STORY; return STORY_REF; }
  STORY_REF = loadSibling("RP_STORY", "./story.js");
  return STORY_REF;
}

/* ---------- story compile / cache ---------- */

function compile(authoring){
  try {
    var C = compilerApi();
    if(!C || typeof C.compile !== "function"){
      return {
        ok: false, code: "missing_dependency",
        errors: [mkError("missing_dependency", "RP_STORYCOMPILER", "StoryCompiler 模块不可用")],
        warnings: []
      };
    }
    var res = C.compile(authoring);
    if(!res || res.ok !== true){
      if(res) return res;
      return {
        ok: false, code: "compile_failed",
        errors: [mkError("compile_failed", "authoring", "compile 失败")],
        warnings: []
      };
    }
    var story = cloneValue(res.story);
    var storyId = story && typeof story.story_id === "string" ? story.story_id : "";
    if(!isObj(story) || !storyId){
      return {
        ok: false, code: "validation_failed",
        errors: [mkError("missing_id", "story_id", "Story 缺少 ID")],
        warnings: []
      };
    }
    var version = story.version;
    STORY_CACHE[storyId] = {
      story: cloneValue(story),
      storyId: storyId,
      version: version
    };
    return {
      ok: true,
      story: cloneValue(story),
      storyId: storyId,
      version: version,
      errors: Array.isArray(res.errors) ? cloneValue(res.errors) : [],
      warnings: Array.isArray(res.warnings) ? cloneValue(res.warnings) : []
    };
  } catch(e){
    return {
      ok: false, code: "internal_error",
      errors: [mkError("internal_error", "authoring",
        "compile 内部错误: " + (e && e.message ? e.message : "unknown"))],
      warnings: []
    };
  }
}

function resolveStory(authoring){
  var c = compile(authoring);
  if(!c || c.ok !== true){
    return {
      ok: false,
      code: (c && c.code) || "compile_failed",
      errors: (c && Array.isArray(c.errors)) ? cloneValue(c.errors) : [],
      warnings: (c && Array.isArray(c.warnings)) ? cloneValue(c.warnings) : []
    };
  }
  return {
    ok: true, story: c.story, storyId: c.storyId,
    version: c.version, warnings: c.warnings
  };
}

/* ---------- state cache / storage ---------- */

function canonicalState(raw){
  if(!isObj(raw)) return null;
  var T = stateApi();
  if(T && typeof T.normalizeState === "function"){
    try {
      var norm = T.normalizeState(raw);
      return isObj(norm) ? norm : null;
    } catch(e){}
  }
  return cloneValue(raw);
}
function cacheGet(sessionId){
  var sid = textOf(sessionId);
  if(!sid || !sid.trim() || !hasOwn(STATE_CACHE, sid)) return null;
  return cloneValue(STATE_CACHE[sid]);
}
function cacheSet(sessionId, state){
  var sid = textOf(sessionId);
  if(!sid || !sid.trim() || !isObj(state)) return;
  STATE_CACHE[sid] = cloneValue(state);
}
function loadStored(sessionId){
  var T = stateApi();
  if(!T || typeof T.load !== "function") return null;
  try {
    var st = T.load(sessionId);
    return isObj(st) ? st : null;
  } catch(e){ return null; }
}
function saveState(sessionId, state){
  var T = stateApi();
  var out = canonicalState(state) || cloneValue(state);
  if(T && typeof T.save === "function"){
    try {
      var saved = T.save(out);
      if(saved){
        var norm = canonicalState(saved);
        if(norm) out = norm;
      }
    } catch(e){}
  }
  cacheSet(sessionId, out);
  return out;
}
function currentState(sessionId, preferStore){
  var sid = textOf(sessionId);
  if(!sid || !sid.trim()) return null;
  if(preferStore){
    var loaded = loadStored(sid);
    if(loaded){
      var normL = canonicalState(loaded);
      if(normL){ cacheSet(sid, normL); return cloneValue(normL); }
    }
    return cacheGet(sid);
  }
  var cached = cacheGet(sid);
  if(cached) return cached;
  var fromStore = loadStored(sid);
  if(!fromStore) return null;
  var normS = canonicalState(fromStore);
  if(!normS) return null;
  cacheSet(sid, normS);
  return cloneValue(normS);
}
function storyMismatch(state, story){
  if(!isObj(state) || !isObj(story)) return true;
  return state.story_id !== story.story_id
    || state.story_version !== story.version;
}

/* ---------- read helpers ---------- */

function normalizedStory(story){
  var S = storyApi();
  try {
    if(S && typeof S.normalizeStory === "function") return S.normalizeStory(story);
  } catch(e){}
  return isObj(story) ? cloneValue(story) : null;
}
function currentChapterOf(story, state){
  var E = engineApi();
  try {
    if(E && typeof E.currentChapter === "function"){
      var ch = E.currentChapter(story, state);
      if(ch) return cloneValue(ch);
    }
  } catch(e){}
  var S = storyApi();
  try {
    if(S && typeof S.chapterById === "function" && isObj(state)){
      var byId = S.chapterById(story, textOf(state.chapter_id));
      if(byId) return cloneValue(byId);
    }
  } catch(e2){}
  return null;
}
function currentSceneOf(story, state){
  var E = engineApi();
  try {
    if(E && typeof E.currentScene === "function"){
      var sc = E.currentScene(story, state);
      if(sc) return cloneValue(sc);
    }
  } catch(e){}
  return null;
}
function completionOf(story, state, chapterId){
  var E = engineApi();
  try {
    if(E && typeof E.chapterStatus === "function"){
      var r = E.chapterStatus(story, state, chapterId);
      if(r) return cloneValue(r);
    }
  } catch(e){}
  var S = storyApi();
  try {
    if(S && typeof S.chapterCompletion === "function"){
      return cloneValue(S.chapterCompletion(story, chapterId, state));
    }
  } catch(e2){}
  return { complete: false, missing: [], reasons: ["missing dependency"] };
}
function buildInitOpts(sessionId, opts){
  var out = {};
  if(isObj(opts)){
    var keys;
    try { keys = Object.keys(opts); } catch(e){ keys = []; }
    for(var i = 0; i < keys.length; i++){
      var k = keys[i];
      if(DANGEROUS[k]) continue;
      out[k] = cloneValue(getOwn(opts, k));
    }
  }
  out.sessionId = sessionId;
  out.session_id = sessionId;
  return out;
}
function applyStartTarget(story, state, opts){
  var chField = readField(opts, ["chapterId", "chapter_id"]);
  var scField = readField(opts, ["sceneId", "scene_id"]);
  var chReq = chField.present ? textOf(chField.value).trim() : "";
  var scReq = scField.present ? textOf(scField.value).trim() : "";
  if(!chReq && !scReq) return { ok: true, state: state };
  var norm = normalizedStory(story);
  if(!norm || !Array.isArray(norm.chapters) || !Array.isArray(norm.scenes)){
    return { ok: false, code: "invalid_story", state: cloneValue(state) };
  }
  var chapters = norm.chapters;
  var scenes = norm.scenes;
  var chosenCh = null, chosenScene = null, i;
  if(chReq){
    for(i = 0; i < chapters.length; i++){
      if(chapters[i] && chapters[i].chapter_id === chReq){ chosenCh = chapters[i]; break; }
    }
    if(!chosenCh){
      return { ok: false, code: "chapter_not_found", state: cloneValue(state) };
    }
  }
  if(scReq){
    for(i = 0; i < scenes.length; i++){
      if(scenes[i] && scenes[i].scene_id === scReq){ chosenScene = scenes[i]; break; }
    }
    if(!chosenScene){
      return { ok: false, code: "invalid_target", state: cloneValue(state) };
    }
  }
  if(!chosenCh){
    if(chosenScene && chosenScene.chapter_id){
      for(i = 0; i < chapters.length; i++){
        if(chapters[i] && chapters[i].chapter_id === chosenScene.chapter_id){
          chosenCh = chapters[i]; break;
        }
      }
    }
    if(!chosenCh) chosenCh = chapters.length ? chapters[0] : null;
  }
  if(!chosenCh){
    return { ok: false, code: "chapter_not_found", state: cloneValue(state) };
  }
  if(!chosenScene){
    var ids = Array.isArray(chosenCh.scene_ids) ? chosenCh.scene_ids : [];
    for(i = 0; i < ids.length; i++){
      for(var j = 0; j < scenes.length; j++){
        if(scenes[j] && scenes[j].scene_id === ids[i]){ chosenScene = scenes[j]; break; }
      }
      if(chosenScene) break;
    }
    if(!chosenScene){
      for(i = 0; i < scenes.length; i++){
        if(scenes[i] && scenes[i].chapter_id === chosenCh.chapter_id){ chosenScene = scenes[i]; break; }
      }
    }
    if(!chosenScene){
      return { ok: false, code: "scene_not_found", state: cloneValue(state) };
    }
  }
  if(chosenScene.chapter_id && chosenScene.chapter_id !== chosenCh.chapter_id){
    return { ok: false, code: "invalid_target", state: cloneValue(state) };
  }
  if(chReq && Array.isArray(chosenCh.scene_ids)
    && chosenCh.scene_ids.indexOf(chosenScene.scene_id) < 0
    && chosenScene.chapter_id !== chosenCh.chapter_id){
    return { ok: false, code: "invalid_target", state: cloneValue(state) };
  }
  var next = cloneValue(state);
  next.chapter_id = chosenCh.chapter_id;
  next.scene_id = chosenScene.scene_id;
  next.checkpoint_id = textOf(chosenCh.checkpoint);
  return { ok: true, state: next };
}

/* ---------- open ---------- */

function open(sessionId, authoring, opts){
  var sid = textOf(sessionId);
  if(!sid || !sid.trim()){
    return { ok: false, code: "invalid_session_id", errors: [mkError("invalid_session_id", "sessionId", "sessionId 不能为空")] };
  }
  var sr = resolveStory(authoring);
  if(!sr.ok){
    return { ok: false, code: sr.code, errors: sr.errors, warnings: sr.warnings };
  }
  var story = sr.story;
  var T = stateApi();
  var E = engineApi();
  if(!T || typeof T.create !== "function" || !E || typeof E.init !== "function"){
    return { ok: false, code: "missing_dependency", errors: [mkError("missing_dependency", "runtime", "State/Engine 模块不可用")] };
  }
  var existing = currentState(sid, true);
  var state = null;
  if(existing){
    if(storyMismatch(existing, story)){
      return { ok: false, code: "state_story_mismatch", state: cloneValue(existing) };
    }
    state = existing;
  } else {
    var initRes;
    try { initRes = E.init(story, buildInitOpts(sid, opts)); }
    catch(e){ initRes = { ok: false, errors: [mkError("internal_error", "init", "init 失败")] }; }
    if(!initRes || initRes.ok !== true || !isObj(initRes.state)){
      return {
        ok: false, code: "init_failed",
        errors: (initRes && Array.isArray(initRes.errors))
          ? cloneValue(initRes.errors)
          : [mkError("init_failed", "state", "init 失败")]
      };
    }
    var created = canonicalState(initRes.state);
    if(!created){
      return { ok: false, code: "init_failed", errors: [mkError("init_failed", "state", "init 返回非法 state")] };
    }
    if(created.session_id !== sid){
      created.session_id = sid;
    }
    var adjusted = applyStartTarget(story, created, opts);
    if(!adjusted || adjusted.ok !== true){
      return {
        ok: false,
        code: (adjusted && adjusted.code) || "invalid_target",
        state: adjusted && adjusted.state ? cloneValue(adjusted.state) : cloneValue(created)
      };
    }
    state = saveState(sid, adjusted.state);
  }
  var ch = currentChapterOf(story, state);
  if(!ch){
    return {
      ok: false, code: "chapter_not_found",
      state: cloneValue(state), story: cloneValue(story)
    };
  }
  cacheSet(sid, state);
  return {
    ok: true,
    story: cloneValue(story),
    state: cloneValue(state),
    chapter: cloneValue(ch)
  };
}

/* ---------- status / getState ---------- */

function status(sessionId, authoring){
  var sid = textOf(sessionId);
  if(!sid || !sid.trim()) return { ok: false, code: "invalid_session_id" };
  var sr = resolveStory(authoring);
  if(!sr.ok){
    return { ok: false, code: sr.code, errors: sr.errors, warnings: sr.warnings };
  }
  var story = sr.story;
  var state = currentState(sid, false);
  if(!state) return { ok: false, code: "no_state", state: null };
  var chapterId = textOf(state.chapter_id);
  var ch = currentChapterOf(story, state);
  var sc = currentSceneOf(story, state);
  var comp = completionOf(story, state, chapterId);
  return {
    ok: true,
    chapterId: chapterId,
    sceneId: textOf(state.scene_id),
    chapter: ch ? cloneValue(ch) : null,
    scene: sc ? cloneValue(sc) : null,
    chapterCompletion: cloneValue(comp),
    chapterStatus: cloneValue(comp),
    state_version: state.state_version,
    version: state.state_version,
    state: cloneValue(state)
  };
}

function getState(sessionId){
  var sid = textOf(sessionId);
  if(!sid || !sid.trim()) return null;
  var state = currentState(sid, false);
  if(!state) return null;
  return cloneValue(canonicalState(state) || state);
}

/* ---------- chapterPrompt ---------- */

function fmtValue(v){
  if(v === undefined || v === null) return "";
  if(typeof v === "string") return v;
  if(typeof v === "number" || typeof v === "boolean") return String(v);
  try { return JSON.stringify(v); }
  catch(e){ return ""; }
}
function anchorLine(anchor, optional){
  var prefix = "- " + fmtValue(anchor.event_id);
  if(optional) prefix += " | optional";
  var roles = Array.isArray(anchor.required_player_roles)
    ? anchor.required_player_roles : [];
  var facts = Array.isArray(anchor.fixed_facts)
    ? anchor.fixed_facts : [];
  return prefix
    + " | type=" + fmtValue(anchor.type)
    + " | required_player_roles=" + fmtValue(roles)
    + " | completion_predicate=" + fmtValue(anchor.completion_predicate)
    + " | fixed_facts=" + fmtValue(facts);
}
function chapterPrompt(sessionId, authoring){
  var sid = textOf(sessionId);
  if(!sid || !sid.trim()) return "";
  var sr = resolveStory(authoring);
  if(!sr.ok) return "";
  var norm = normalizedStory(sr.story);
  if(!norm || !Array.isArray(norm.chapters)) return "";
  var state = currentState(sid, false);
  if(!state) return "";
  var chapterId = textOf(state.chapter_id);
  if(!chapterId) return "";
  var ch = null, i;
  for(i = 0; i < norm.chapters.length; i++){
    if(norm.chapters[i] && norm.chapters[i].chapter_id === chapterId){
      ch = norm.chapters[i]; break;
    }
  }
  if(!ch) return "";
  var anchorsById = Object.create(null);
  var anchors = Array.isArray(norm.anchors) ? norm.anchors : [];
  for(i = 0; i < anchors.length; i++){
    var a = anchors[i];
    if(a && a.event_id && !hasOwn(anchorsById, a.event_id)) anchorsById[a.event_id] = a;
  }
  var scenes = Array.isArray(norm.scenes) ? norm.scenes : [];
  var sceneId = textOf(state.scene_id);
  var sc = null;
  for(i = 0; i < scenes.length; i++){
    if(scenes[i] && scenes[i].scene_id === sceneId){ sc = scenes[i]; break; }
  }
  var lines = [];
  lines.push("【当前章节】" + fmtValue(ch.chapter_id)
    + " | title=" + fmtValue(ch.title));
  lines.push("objective=" + fmtValue(ch.objective));
  lines.push("cost=" + fmtValue(ch.cost));
  lines.push("opponent=" + fmtValue(ch.opponent));
  lines.push("deadline=" + fmtValue(ch.deadline)
    + " | deadline_turns=" + fmtValue(ch.deadline_turns));
  lines.push("end_hook=" + fmtValue(ch.end_hook));
  lines.push("next_question=" + fmtValue(ch.next_question));
  if(sc){
    lines.push("【当前场景】" + fmtValue(sc.scene_id)
      + " | location=" + fmtValue(sc.location)
      + " | time_window=" + fmtValue(sc.time_window)
      + " | skippable=" + fmtValue(!!sc.skippable));
    lines.push("allowed_actions=" + fmtValue(sc.allowed_actions));
    lines.push("anchor_ids=" + fmtValue(sc.anchor_ids));
  }
  var reqIds = Array.isArray(ch.required_anchor_ids) ? ch.required_anchor_ids : [];
  var optIds = Array.isArray(ch.optional_anchor_ids) ? ch.optional_anchor_ids : [];
  var seen = Object.create(null);
  lines.push("【必选锚点】");
  for(i = 0; i < reqIds.length; i++){
    var rid = textOf(reqIds[i]);
    if(!rid || hasOwn(seen, rid)) continue;
    seen[rid] = 1;
    var ra = anchorsById[rid];
    if(ra) lines.push(anchorLine(ra, false));
  }
  lines.push("【可选锚点】");
  for(i = 0; i < optIds.length; i++){
    var oid = textOf(optIds[i]);
    if(!oid || hasOwn(seen, oid)) continue;
    seen[oid] = 1;
    var oa = anchorsById[oid];
    if(oa) lines.push(anchorLine(oa, true));
  }
  return lines.join("\n");
}

/* ---------- HUD ---------- */

function completedAnchorSet(state){
  var out = Object.create(null);
  var keys = ["completed_events", "completedEvents", "anchors_completed", "anchorsCompleted"];
  for(var k = 0; k < keys.length; k++){
    var list = getOwn(state, keys[k]);
    if(!Array.isArray(list)) continue;
    for(var i = 0; i < list.length; i++){
      var v = list[i], id = "";
      if(typeof v === "string" || typeof v === "number") id = textOf(v).trim();
      else if(isObj(v)){
        id = textOf(readField(v, ["event_id", "eventId", "anchor_id", "anchorId", "id"]).value).trim();
      }
      if(id) out[id] = 1;
    }
  }
  return out;
}
function hudHTML(sessionId, authoring, runId){
  try {
    var sid = textOf(sessionId).trim();
    if(!sid) return "";
    var rid = (runId === null || runId === undefined) ? "" : String(runId);
    if(!rid) return "";
    var sr = resolveStory(authoring);
    if(!sr || sr.ok !== true || !isObj(sr.story) || sr.story.story_id !== rid) return "";
    var state = currentState(sid, false);
    if(!isObj(state)) return "";
    if(state.story_id !== sr.story.story_id || state.story_version !== sr.story.version) return "";
    var norm = normalizedStory(sr.story);
    if(!norm || !Array.isArray(norm.chapters) || !Array.isArray(norm.scenes)) return "";
    var chapterId = textOf(state.chapter_id).trim();
    var sceneId = textOf(state.scene_id).trim();
    var ch = null, sc = null, i;
    for(i = 0; i < norm.chapters.length; i++){
      if(norm.chapters[i] && norm.chapters[i].chapter_id === chapterId){ ch = norm.chapters[i]; break; }
    }
    if(!ch) return "";
    for(i = 0; i < norm.scenes.length; i++){
      if(norm.scenes[i] && norm.scenes[i].scene_id === sceneId){ sc = norm.scenes[i]; break; }
    }
    var reqIds = Array.isArray(ch.required_anchor_ids) ? ch.required_anchor_ids : [];
    var done = completedAnchorSet(state);
    var total = 0, have = 0, seen = Object.create(null);
    for(i = 0; i < reqIds.length; i++){
      var aid = textOf(reqIds[i]).trim();
      if(!aid || hasOwn(seen, aid)) continue;
      seen[aid] = 1;
      total++;
      if(done[aid]) have++;
    }
    var comp = completionOf(sr.story, state, chapterId);
    var complete = !!(comp && comp.complete === true);
    var html = '<div class="quest-journal story-hud">';
    html += '<div class="qj-head"><b>Quest Journal</b> · 故事章节</div>';
    html += '<div class="qj-chapter">当前章：' + escapeHTML(chapterId)
      + (textOf(ch.title) ? ' · ' + escapeHTML(ch.title) : '') + '</div>';
    html += '<div class="qj-scene">当前场景：' + escapeHTML(sceneId)
      + (sc && textOf(sc.location) ? ' · ' + escapeHTML(sc.location) : '') + '</div>';
    html += '<div class="qj-anchors">必选锚点：完 ' + escapeHTML(String(have))
      + '/' + escapeHTML(String(total)) + '</div>';
    html += '<div class="qj-status">状态：' + (complete ? '已完成' : '进行中') + '</div>';
    html += '</div>';
    return html;
  } catch(e){ return ""; }
}

/* ---------- commitEvidence ---------- */

function commitFail(story, state, code, extra){
  var st = state && isObj(state) ? cloneValue(state) : null;
  var ch = st ? currentChapterOf(story, st) : null;
  var comp = st ? completionOf(story, st, textOf(st.chapter_id)) : null;
  var out = {
    ok: false,
    duplicate: false,
    code: code,
    state: st,
    version: st && typeof st.state_version === "number" ? st.state_version : 0,
    chapter: ch ? cloneValue(ch) : null,
    chapterStatus: comp ? cloneValue(comp) : null
  };
  if(isObj(extra)){
    var keys;
    try { keys = Object.keys(extra); } catch(e){ keys = []; }
    for(var i = 0; i < keys.length; i++){
      var k = keys[i];
      if(DANGEROUS[k] || hasOwn(out, k)) continue;
      out[k] = cloneValue(extra[k]);
    }
  }
  return out;
}
function hasTargetFields(obj){
  return hasOwn(obj, "chapterId") || hasOwn(obj, "chapter_id")
    || hasOwn(obj, "sceneId") || hasOwn(obj, "scene_id");
}
function commitEvidence(sessionId, authoring, evidence, opts){
  var sid = textOf(sessionId);
  if(!sid || !sid.trim()){
    return commitFail(null, null, "invalid_session_id",
      { errors: [mkError("invalid_session_id", "sessionId", "sessionId 不能为空")] });
  }
  var sr = resolveStory(authoring);
  if(!sr.ok){
    return commitFail(null, null, sr.code, { errors: sr.errors, warnings: sr.warnings });
  }
  var story = sr.story;
  var E = engineApi();
  if(!E || typeof E.proposeTurn !== "function"){
    return commitFail(null, null, "missing_dependency",
      { errors: [mkError("missing_dependency", "RP_STORYENGINE", "StoryEngine 模块不可用")] });
  }
  var state = currentState(sid, false);
  if(!state) return commitFail(story, null, "no_state");
  if(storyMismatch(state, story)){
    return commitFail(story, state, "state_story_mismatch");
  }
  var ev = isObj(evidence) ? evidence : {};
  var turnRaw = readField(ev, ["turnId", "turn_id"]).value;
  var turnId = typeof turnRaw === "string" ? turnRaw.trim() : "";
  if(!turnId){
    return commitFail(story, state, "invalid_proposal", {
      errors: [mkError("invalid_proposal", "turnId", "turnId 必须是非空字符串")]
    });
  }
  if(hasTargetFields(ev)){
    return commitFail(story, state, "invalid_target", {
      errors: [mkError("invalid_target", "evidence", "证据不能携带 chapterId/sceneId 跳章字段")]
    });
  }
  var pdIn = readField(ev, ["proposedDelta", "proposed_delta"]);
  if(pdIn.present && isObj(pdIn.value) && hasTargetFields(pdIn.value)){
    return commitFail(story, state, "invalid_target", {
      errors: [mkError("invalid_target", "proposedDelta", "证据不能携带 chapterId/sceneId 跳章字段")]
    });
  }
  var baseField = readField(ev, ["baseVersion", "base_version"]);
  var baseVersion = baseField.present ? baseField.value : state.state_version;
  var delta = {};
  var ce = readField(ev, ["completedEvents", "completed_events"]);
  if(ce.present) delta.completedEvents = cloneValue(ce.value);
  var ac = readField(ev, ["anchorsCompleted", "anchors_completed"]);
  if(ac.present) delta.anchorsCompleted = cloneValue(ac.value);
  var pc = readField(ev, ["playerContributions", "player_contributions"]);
  if(pc.present) delta.playerContributions = cloneValue(pc.value);

  var proposal = {
    turnId: turnId,
    baseVersion: baseVersion,
    proposedDelta: delta
  };
  var textF = readField(ev, ["text"]);
  if(textF.present && textF.value !== undefined) proposal.text = textF.value;
  var evF = readField(ev, ["eventEvidence", "event_evidence"]);
  if(evF.present && evF.value !== undefined) proposal.eventEvidence = cloneValue(evF.value);

  var result;
  try { result = E.proposeTurn(story, cloneValue(state), proposal); }
  catch(e){ result = { ok: false, code: "internal_error", state: cloneValue(state) }; }

  if(!result || result.ok !== true){
    var failState = isObj(result && result.state)
      ? (canonicalState(result.state) || cloneValue(result.state))
      : cloneValue(state);
    var extra = {};
    if(result && Array.isArray(result.errors)) extra.errors = result.errors;
    if(result && typeof result.currentVersion === "number") extra.currentVersion = result.currentVersion;
    return commitFail(story, failState, (result && result.code) || "proposal_failed", extra);
  }

  var newState = canonicalState(result.state) || cloneValue(result.state);
  var savedState = saveState(sid, newState);
  if(savedState) newState = savedState;
  var chAfter = currentChapterOf(story, newState);
  var compAfter = completionOf(story, newState, textOf(newState.chapter_id));
  return {
    ok: true,
    duplicate: !!result.duplicate,
    state: cloneValue(newState),
    version: typeof result.version === "number" ? result.version : newState.state_version,
    chapter: chAfter ? cloneValue(chAfter) : null,
    chapterStatus: cloneValue(compAfter)
  };
}

/* ---------- advance ---------- */

function advance(sessionId, authoring, opts){
  var sid = textOf(sessionId);
  if(!sid || !sid.trim()) return { ok: false, code: "invalid_session_id" };
  var sr = resolveStory(authoring);
  if(!sr.ok){
    return { ok: false, code: sr.code, errors: sr.errors, warnings: sr.warnings };
  }
  var story = sr.story;
  var E = engineApi();
  if(!E || typeof E.advanceChapter !== "function"){
    return { ok: false, code: "missing_dependency",
      errors: [mkError("missing_dependency", "RP_STORYENGINE", "StoryEngine 模块不可用")] };
  }
  var state = currentState(sid, false);
  if(!state) return { ok: false, code: "no_state", state: null, chapter: null, version: 0 };
  if(storyMismatch(state, story)){
    return { ok: false, code: "state_story_mismatch", state: cloneValue(state),
      chapter: currentChapterOf(story, state),
      version: state.state_version };
  }
  var o = isObj(opts) ? opts : {};
  var turnField = readField(o, ["turnId", "turn_id"]);
  var explicitTurn = (turnField.present && typeof turnField.value === "string")
    ? turnField.value.trim() : "";
  var baseField = readField(o, ["baseVersion", "base_version"]);
  var baseVersion = (baseField.present && baseField.value !== undefined && baseField.value !== null)
    ? baseField.value : state.state_version;

  var chapterId = textOf(state.chapter_id);
  var comp = completionOf(story, state, chapterId);
  var applied = Array.isArray(state.applied_turn_ids) ? state.applied_turn_ids : [];
  var isReplay = !!explicitTurn && applied.indexOf(explicitTurn) >= 0;
  if(!isReplay && !(comp && comp.complete === true)){
    return {
      ok: false,
      code: "chapter_incomplete",
      state: cloneValue(state),
      chapter: currentChapterOf(story, state),
      chapterStatus: cloneValue(comp),
      version: state.state_version
    };
  }

  var proposal = { baseVersion: baseVersion };
  if(explicitTurn) proposal.turnId = explicitTurn;
  var textF = readField(o, ["text"]);
  if(textF.present && textF.value !== undefined) proposal.text = textF.value;

  var result;
  try { result = E.advanceChapter(story, cloneValue(state), proposal); }
  catch(e){ result = { ok: false, code: "internal_error", state: cloneValue(state) }; }
  if(!result || result.ok !== true){
    var failState = isObj(result && result.state)
      ? (canonicalState(result.state) || cloneValue(result.state))
      : cloneValue(state);
    var failCh = currentChapterOf(story, failState);
    var failComp = completionOf(story, failState, textOf(failState.chapter_id));
    var failure = {
      ok: false,
      code: (result && result.code) || "advance_failed",
      state: cloneValue(failState),
      chapter: failCh ? cloneValue(failCh) : null,
      chapterStatus: cloneValue(failComp),
      version: failState.state_version
    };
    if(result && Array.isArray(result.errors)) failure.errors = cloneValue(result.errors);
    if(result && typeof result.currentVersion === "number") failure.currentVersion = result.currentVersion;
    return failure;
  }
  var newState = canonicalState(result.state) || cloneValue(result.state);
  var savedState = saveState(sid, newState);
  if(savedState) newState = savedState;
  var chAfter = currentChapterOf(story, newState);
  var compAfter = completionOf(story, newState, textOf(newState.chapter_id));
  return {
    ok: true,
    duplicate: !!result.duplicate,
    state: cloneValue(newState),
    chapter: chAfter ? cloneValue(chAfter) : null,
    chapterStatus: cloneValue(compAfter),
    version: typeof result.version === "number" ? result.version : newState.state_version
  };
}

/* ---------- test helper ---------- */

function clearCache(){
  STORY_CACHE = Object.create(null);
  STATE_CACHE = Object.create(null);
  return true;
}

var api = {
  VERSION: VERSION,
  compile: compile,
  open: open,
  status: status,
  chapterPrompt: chapterPrompt,
  hudHTML: hudHTML,
  commitEvidence: commitEvidence,
  advance: advance,
  getState: getState,
  clearCache: clearCache
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof globalThis !== "undefined") globalThis.RP_STORYRUNTIME = api;
if(root) root.RP_STORYRUNTIME = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
