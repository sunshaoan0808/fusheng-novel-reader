/* RP_STORYENGINE — Story / Chapter / Scene / State 编排的纯规则层（P1-3）
 *
 * 职责：
 *   1. init：校验 Story 并从首章首场景创建 WorldState；
 *   2. currentChapter / currentScene / chapterUnlocked / chapterStatus：只读查询；
 *   3. proposeTurn：校验候选事件/目标章场景/玩家贡献后幂等提交，并计算当前章完成；
 *   4. advanceChapter：当前章完成后切到下一章首场景，幂等与乐观锁交给状态层；
 *   5. getCurrentEvidence：当前章已完成事件/锚点/玩家贡献的只读副本，不泄露未来章。
 *
 * 约束：零 DOM、零模型调用、零网络、零外部依赖；不写死具体作品/人物；
 * 不自动完成锚点，text/eventEvidence 只作日志，不能替代状态证据。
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
function copyState(state){
  return cloneValue(state);
}
function mkError(code, message){
  return { code: code, message: message };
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
  STORY_REF = loadSibling("RP_STORY", "./story.js");
  return STORY_REF;
}
function stateApi(){
  if(STATE_REF) return STATE_REF;
  if(root && root.RP_STORYSTATE){ STATE_REF = root.RP_STORYSTATE; return STATE_REF; }
  STATE_REF = loadSibling("RP_STORYSTATE", "./storystate.js");
  return STATE_REF;
}
function normStory(story){
  var S = storyApi();
  if(!S || typeof S.normalizeStory !== "function") return null;
  try { return S.normalizeStory(story); } catch(e){ return null; }
}
function chapterIndex(norm, chapterId){
  if(!norm || !Array.isArray(norm.chapters)) return -1;
  for(var i = 0; i < norm.chapters.length; i++){
    if(norm.chapters[i] && norm.chapters[i].chapter_id === chapterId) return i;
  }
  return -1;
}
function findScene(norm, sceneId){
  if(!norm || !Array.isArray(norm.scenes)) return null;
  for(var i = 0; i < norm.scenes.length; i++){
    if(norm.scenes[i] && norm.scenes[i].scene_id === sceneId) return norm.scenes[i];
  }
  return null;
}
function firstSceneId(norm, ch){
  if(!norm || !ch) return "";
  var ids = Array.isArray(ch.scene_ids) ? ch.scene_ids : [];
  for(var i = 0; i < ids.length; i++){
    if(findScene(norm, ids[i])) return ids[i];
  }
  for(var j = 0; j < norm.scenes.length; j++){
    var sc = norm.scenes[j];
    if(sc && sc.chapter_id === ch.chapter_id && sc.scene_id) return sc.scene_id;
  }
  return ids.length ? ids[0] : "";
}
function stateChapterId(state){
  if(!isObj(state)) return "";
  return textOf(readField(state, ["chapter_id", "chapterId"]).value);
}
function stateSceneId(state){
  if(!isObj(state)) return "";
  return textOf(readField(state, ["scene_id", "sceneId"]).value);
}

/* ---------- init / 查询 ---------- */

function init(story, opts){
  try {
    var S = storyApi(), T = stateApi();
    if(!S || typeof S.validateStory !== "function"
      || !T || typeof T.create !== "function"){
      return { ok: false, errors: [mkError("missing_dependency", "Story/State 模块不可用")] };
    }
    var vr = S.validateStory(story);
    if(!vr || !vr.ok){
      return { ok: false, errors: (vr && vr.errors) || [mkError("invalid_story", "Story 非法")] };
    }
    var norm = S.normalizeStory(story);
    if(!norm.chapters.length){
      return { ok: false, errors: [mkError("missing_chapter", "Story 没有章节")] };
    }
    var ch = norm.chapters[0];
    var sid = firstSceneId(norm, ch);
    var scene = findScene(norm, sid);
    if(!scene){
      return { ok: false, errors: [mkError("missing_scene", "首章没有可用场景")] };
    }
    var o = isObj(opts) ? opts : {};
    var st = T.create({
      storyId: norm.story_id,
      storyVersion: norm.version,
      sessionId: readField(o, ["sessionId", "session_id"]).value,
      chapterId: ch.chapter_id,
      sceneId: scene.scene_id,
      checkpointId: ch.checkpoint,
      time: readField(o, ["time"]).value,
      location: readField(o, ["location"]).value
    });
    return { ok: true, state: st };
  } catch(e){
    return { ok: false, errors: [mkError("internal_error", "init 失败")] };
  }
}

function currentChapter(story, state){
  var S = storyApi();
  if(!S || typeof S.chapterById !== "function" || !isObj(state)) return null;
  return S.chapterById(story, stateChapterId(state));
}

function currentScene(story, state){
  if(!isObj(state)) return null;
  var norm = normStory(story);
  if(!norm) return null;
  return findScene(norm, stateSceneId(state));
}

function chapterUnlocked(story, state, chapterId){
  var S = storyApi();
  if(!S || typeof S.chapterCompletion !== "function"
    || typeof chapterId !== "string" || !chapterId) return false;
  var norm = normStory(story);
  if(!norm) return false;
  var idx = chapterIndex(norm, chapterId);
  if(idx < 0) return false;
  if(idx === 0) return true;
  var prev = norm.chapters[idx - 1];
  var comp = S.chapterCompletion(story, prev.chapter_id, state);
  return !!(comp && comp.complete);
}

function chapterStatus(story, state, chapterId){
  var S = storyApi();
  if(!S || typeof S.chapterCompletion !== "function"){
    return { complete: false, missing: [], reasons: ["missing dependency"] };
  }
  try { return S.chapterCompletion(story, chapterId, state); }
  catch(e){ return { complete: false, missing: [], reasons: ["internal error"] }; }
}

/* ---------- proposeTurn 预校验 ---------- */

function knownEventMap(norm){
  var map = Object.create(null);
  if(!norm) return map;
  for(var i = 0; i < norm.anchors.length; i++){
    var id = norm.anchors[i] && norm.anchors[i].event_id;
    if(id) map[id] = 1;
  }
  return map;
}
function knownRoleMap(norm){
  var map = Object.create(null);
  if(!norm) return map;
  for(var i = 0; i < norm.anchors.length; i++){
    var roles = norm.anchors[i] && norm.anchors[i].required_player_roles;
    if(!Array.isArray(roles)) continue;
    for(var j = 0; j < roles.length; j++){
      var r = textOf(roles[j]).trim();
      if(r) map[r] = 1;
    }
  }
  return map;
}
function eventIdOf(v){
  if(typeof v === "string" || typeof v === "number") return textOf(v);
  if(!isObj(v)) return "";
  return textOf(readField(v, ["event_id", "eventId", "anchor_id", "anchorId", "id"]).value);
}
function isKnownEventValue(v, known){
  var id = eventIdOf(v);
  return !!id && !!known[id];
}
function contributionItemOk(v, known, roles){
  if(typeof v === "string"){
    var s = v.trim();
    return !!s && (!!known[s] || !!roles[s]);
  }
  if(!isObj(v)) return true;
  var idField = readField(v, ["event_id", "eventId", "anchor_id", "anchorId", "id"]);
  if(idField.present){
    var id = textOf(idField.value);
    return !!id && !!known[id];
  }
  var roleField = readField(v, ["role", "roles", "player_role", "playerRole"]);
  if(roleField.present){
    var raw = roleField.value;
    var list = Array.isArray(raw) ? raw : [raw];
    var found = false, any = false;
    for(var i = 0; i < list.length; i++){
      var r = textOf(list[i]).trim();
      if(!r) continue;
      any = true;
      if(roles[r]){ found = true; break; }
    }
    return !any || found;
  }
  return true;
}
function sceneAllowed(norm, sceneId, chapterId, nextId, state){
  if(stateSceneId(state) === sceneId) return true;
  var sc = findScene(norm, sceneId);
  if(!sc) return false;
  if(sc.chapter_id === chapterId) return true;
  if(nextId && sc.chapter_id === nextId) return true;
  if(!sc.chapter_id){
    var ci = chapterIndex(norm, chapterId);
    if(ci >= 0 && norm.chapters[ci].scene_ids.indexOf(sceneId) >= 0) return true;
    var ni = nextId ? chapterIndex(norm, nextId) : -1;
    if(ni >= 0 && norm.chapters[ni].scene_ids.indexOf(sceneId) >= 0) return true;
  }
  return false;
}
function precheckProposal(story, state, proposal, norm){
  if(!isObj(proposal)) return "";
  var dField = readField(proposal, ["proposedDelta", "proposed_delta"]);
  if(!dField.present || !isObj(dField.value)) return "";
  var delta = dField.value;
  var known = knownEventMap(norm);

  var ce = readField(delta, ["completedEvents", "completed_events"]);
  if(ce.present && Array.isArray(ce.value)){
    for(var i = 0; i < ce.value.length; i++){
      if(hasOwn(ce.value, i) && !isKnownEventValue(ce.value[i], known)) return "unknown_event";
    }
  }
  var ac = readField(delta, ["anchorsCompleted", "anchors_completed"]);
  if(ac.present && Array.isArray(ac.value)){
    for(var j = 0; j < ac.value.length; j++){
      if(hasOwn(ac.value, j) && !isKnownEventValue(ac.value[j], known)) return "unknown_event";
    }
  }

  var curId = stateChapterId(state);
  var curIdx = chapterIndex(norm, curId);
  var nextId = "", nextUnlocked = false;
  if(curIdx >= 0 && curIdx + 1 < norm.chapters.length){
    nextId = norm.chapters[curIdx + 1].chapter_id;
    nextUnlocked = chapterUnlocked(story, state, nextId);
  }
  var chField = readField(delta, ["chapterId", "chapter_id"]);
  if(chField.present){
    var chVal = textOf(chField.value);
    if(!chVal || (chVal !== curId && !(nextUnlocked && chVal === nextId))){
      return "invalid_target";
    }
  }
  var scField = readField(delta, ["sceneId", "scene_id"]);
  if(scField.present){
    var scVal = textOf(scField.value);
    if(!scVal || !sceneAllowed(norm, scVal, curId, nextUnlocked ? nextId : "", state)){
      return "invalid_target";
    }
  }

  var roles = knownRoleMap(norm);
  var pc = readField(delta, ["playerContributions", "player_contributions"]);
  if(pc.present && Array.isArray(pc.value)){
    for(var k = 0; k < pc.value.length; k++){
      if(!hasOwn(pc.value, k)) continue;
      if(!contributionItemOk(pc.value[k], known, roles)) return "invalid_contribution";
    }
  }
  return "";
}

function proposeTurn(story, state, proposal){
  try {
    var S = storyApi(), T = stateApi();
    if(!S || !T || typeof T.commitProposal !== "function"){
      return { ok: false, code: "missing_dependency", state: copyState(state) };
    }
    var norm = normStory(story);
    if(!norm){
      return { ok: false, code: "invalid_story", state: copyState(state) };
    }
    var bad = precheckProposal(story, state, proposal, norm);
    if(bad){
      return { ok: false, code: bad, state: copyState(state) };
    }
    var res = T.commitProposal(state, proposal);
    if(!res || !res.ok) return res;
    var cid = stateChapterId(res.state);
    var chapter = S.chapterCompletion(story, cid, res.state);
    return {
      ok: true,
      duplicate: !!res.duplicate,
      state: res.state,
      version: res.version,
      chapter: chapter
    };
  } catch(e){
    return { ok: false, code: "internal_error", state: copyState(state) };
  }
}

/* ---------- advanceChapter ---------- */

function makeAdvanceProposal(raw, turnId, stateVersion, chapterId, sceneId){
  var p = isObj(raw) ? raw : {};
  var bv = readField(p, ["baseVersion", "base_version"]);
  var out = {
    turnId: turnId,
    baseVersion: bv.present ? bv.value : stateVersion,
    proposedDelta: { chapterId: chapterId, sceneId: sceneId }
  };
  var text = readField(p, ["text"]);
  if(text.present) out.text = text.value;
  return out;
}

function advanceChapter(story, state, proposal){
  try {
    var S = storyApi(), T = stateApi();
    if(!S || !T || typeof T.commitProposal !== "function"
      || typeof T.normalizeState !== "function"){
      return { ok: false, code: "missing_dependency", state: copyState(state) };
    }
    var norm = normStory(story);
    if(!norm){
      return { ok: false, code: "invalid_story", state: copyState(state) };
    }
    var st = T.normalizeState(state);
    var curId = st.chapter_id;
    var curIdx = chapterIndex(norm, curId);
    var next = (curIdx >= 0 && curIdx + 1 < norm.chapters.length)
      ? norm.chapters[curIdx + 1] : null;
    var nextScene = next ? firstSceneId(norm, next) : "";
    var raw = isObj(proposal) ? proposal : {};
    var tf = readField(raw, ["turnId", "turn_id"]);
    var hasTurn = tf.present && tf.value !== undefined;
    var explicitTurn = hasTurn ? tf.value : undefined;
    var explicitValid = hasTurn && typeof explicitTurn === "string"
      && explicitTurn.trim() !== "";
    var explicitId = explicitValid ? explicitTurn.trim() : "";

    /* 已提交的推进重放：先让状态层按 turnId 返回 duplicate。 */
    if(explicitValid && st.applied_turn_ids.indexOf(explicitId) >= 0){
      return T.commitProposal(state, makeAdvanceProposal(raw, explicitId,
        st.state_version,
        next ? next.chapter_id : st.chapter_id,
        next ? nextScene : st.scene_id));
    }
    var generated = (!hasTurn && next)
      ? ("chapter:" + curId + ":" + next.chapter_id) : "";
    if(generated && st.applied_turn_ids.indexOf(generated) >= 0){
      return T.commitProposal(state, makeAdvanceProposal(raw, generated,
        st.state_version, next.chapter_id, nextScene));
    }

    var comp = S.chapterCompletion(story, curId, state);
    if(!comp || !comp.complete){
      return {
        ok: false, code: "chapter_incomplete",
        state: copyState(state), chapter: comp
      };
    }
    if(!next){
      return { ok: false, code: "no_next_chapter", state: copyState(state) };
    }

    var turnId = hasTurn ? explicitTurn : generated;
    return T.commitProposal(state, makeAdvanceProposal(raw, turnId,
      st.state_version, next.chapter_id, nextScene));
  } catch(e){
    return { ok: false, code: "internal_error", state: copyState(state) };
  }
}

/* ---------- getCurrentEvidence ---------- */

function currentAnchorIds(norm, chapterId){
  var set = Object.create(null);
  if(!norm || !chapterId) return set;
  for(var i = 0; i < norm.anchors.length; i++){
    var a = norm.anchors[i];
    if(a && a.event_id && a.chapter_id === chapterId) set[a.event_id] = 1;
  }
  var ci = chapterIndex(norm, chapterId);
  if(ci >= 0){
    var ch = norm.chapters[ci];
    var lists = [ch.required_anchor_ids, ch.optional_anchor_ids];
    for(var l = 0; l < lists.length; l++){
      var arr = Array.isArray(lists[l]) ? lists[l] : [];
      for(var j = 0; j < arr.length; j++){ if(arr[j]) set[arr[j]] = 1; }
    }
    var sids = Array.isArray(ch.scene_ids) ? ch.scene_ids : [];
    for(var s = 0; s < sids.length; s++){
      var sc = findScene(norm, sids[s]);
      var aids = sc && Array.isArray(sc.anchor_ids) ? sc.anchor_ids : [];
      for(var k = 0; k < aids.length; k++){ if(aids[k]) set[aids[k]] = 1; }
    }
  }
  return set;
}
function currentRoleSet(norm, ids){
  var set = Object.create(null);
  if(!norm) return set;
  for(var i = 0; i < norm.anchors.length; i++){
    var a = norm.anchors[i];
    if(!a || !ids[a.event_id]) continue;
    var roles = Array.isArray(a.required_player_roles) ? a.required_player_roles : [];
    for(var j = 0; j < roles.length; j++){
      var r = textOf(roles[j]).trim();
      if(r) set[r] = 1;
    }
  }
  return set;
}
function filterEventList(list, ids){
  var out = [];
  if(!Array.isArray(list)) return out;
  for(var i = 0; i < list.length; i++){
    if(!hasOwn(list, i)) continue;
    var id = eventIdOf(list[i]);
    if(id && ids[id]) out.push(cloneValue(list[i]));
  }
  return out;
}
function roleTokensOf(v){
  var out = [];
  if(!isObj(v)) return out;
  var keys = ["role", "roles", "player_role", "playerRole"];
  for(var i = 0; i < keys.length; i++){
    if(!hasOwn(v, keys[i])) continue;
    var raw = getOwn(v, keys[i]);
    if(typeof raw === "string"){
      var s = raw.trim();
      if(s) out.push(s);
    } else if(Array.isArray(raw)){
      for(var j = 0; j < raw.length; j++){
        var t = textOf(raw[j]).trim();
        if(t) out.push(t);
      }
    }
  }
  return out;
}
function filterContributionList(list, ids, roles){
  var out = [];
  if(!Array.isArray(list)) return out;
  for(var i = 0; i < list.length; i++){
    if(!hasOwn(list, i)) continue;
    var v = list[i];
    if(typeof v === "string"){
      var s = v.trim();
      if(s && (ids[s] || roles[s])) out.push(cloneValue(v));
      continue;
    }
    if(!isObj(v)) continue;
    var id = eventIdOf(v);
    if(id){
      if(ids[id]) out.push(cloneValue(v));
      continue;
    }
    var rl = roleTokensOf(v);
    if(!rl.length){
      out.push(cloneValue(v));
      continue;
    }
    for(var j = 0; j < rl.length; j++){
      if(roles[rl[j]]){ out.push(cloneValue(v)); break; }
    }
  }
  return out;
}

function getCurrentEvidence(story, state){
  try {
    var T = stateApi();
    var norm = normStory(story);
    var st = (T && typeof T.normalizeState === "function")
      ? T.normalizeState(state) : (isObj(state) ? copyState(state) : {});
    var cid = textOf(st.chapter_id);
    var ids = currentAnchorIds(norm, cid);
    var roles = currentRoleSet(norm, ids);
    var ce = filterEventList(st.completed_events, ids);
    var ac = filterEventList(st.anchors_completed, ids);
    var pc = filterContributionList(st.player_contributions, ids, roles);
    return {
      chapterId: cid,
      chapter_id: cid,
      completedEvents: ce,
      completed_events: ce,
      anchorsCompleted: ac,
      anchors_completed: ac,
      playerContributions: pc,
      player_contributions: pc
    };
  } catch(e){
    return {
      chapterId: "", chapter_id: "",
      completedEvents: [], completed_events: [],
      anchorsCompleted: [], anchors_completed: [],
      playerContributions: [], player_contributions: []
    };
  }
}

var api = {
  VERSION: VERSION,
  init: init,
  currentChapter: currentChapter,
  currentScene: currentScene,
  chapterUnlocked: chapterUnlocked,
  chapterStatus: chapterStatus,
  proposeTurn: proposeTurn,
  advanceChapter: advanceChapter,
  getCurrentEvidence: getCurrentEvidence
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof globalThis !== "undefined") globalThis.RP_STORYENGINE = api;
if(root) root.RP_STORYENGINE = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
