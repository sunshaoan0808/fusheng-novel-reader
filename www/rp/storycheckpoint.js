/* RP_STORYCHECKPOINT — Story WorldState 检查点快照与回滚纯模块（P1-9）
 *
 * 职责：
 *   1. create：校验 Story / WorldState 后生成独立检查点快照；
 *   2. validate：校验检查点结构、版本、Story/版本、章节/场景引用与快照一致性；
 *   3. restore：还原独立 WorldState 副本，并支持 sessionId 约束；
 *   4. add / latest：检查点列表去重、上限与选择辅助；
 *   5. serialize / parse：检查点 JSON 往返（失败返回 null，不抛异常）。
 *
 * 约束：零 DOM、零模型调用、零网络、零外部依赖、不执行动态代码；不写死具体作品/人物。
 *
 * 约定：
 *   - id：opts.id 非空字符串优先，否则确定性 cp:<chapter_id>:<scene_id>:<state_version>；
 *   - created_at：opts.created_at（非负有限数字）或 0，不隐式读取当前时间；
 *   - add：返回新数组；按 id 与 state_version 去重（同 id 保留 state_version 较大者，
 *     同版本冲突以后出现者为准）；按 state_version 降序，最多保留 max 条（默认 20）；
 *   - latest：默认取 state_version 最大者，并列时取 created_at 较大、再取靠后条目；
 *     若 opts.id 给出则仅在该 id 中按同规则选择；均不修改入参；
 *   - restore：opts.sessionId 给出时必须与恢复后的 state.session_id 相等，
 *     否则返回 { ok:false, code:"session_mismatch" }。
 */
(function(root){
"use strict";

var VERSION = 1;
var CHECKPOINT_VERSION = 1;
var DEFAULT_MAX = 20;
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
function isNonNegInt(v){
  return typeof v === "number" && isFinite(v) && Math.floor(v) === v && v >= 0;
}
function isNonNegNum(v){
  return typeof v === "number" && isFinite(v) && v >= 0;
}
function nonNegNumOr(v, def){
  return isNonNegNum(v) ? v : def;
}
function safeSet(o, k, v){
  if(typeof k !== "string" || !k || DANGEROUS[k]) return false;
  try { o[k] = v; return true; }
  catch(e){ return false; }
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
function cloneData(v, depth, stack){
  if(v === null) return null;
  var t = typeof v;
  if(t === "string" || t === "boolean") return v;
  if(t === "number") return isFinite(v) ? v : undefined;
  if(t === "undefined" || t === "function" || t === "symbol" || t === "bigint") return undefined;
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
    for(var j = 0; j < keys.length; j++){
      var k = keys[j];
      if(DANGEROUS[k]) continue;
      var val;
      try { val = v[k]; } catch(e){ continue; }
      var cval = cloneData(val, d + 1, st);
      if(cval !== undefined) safeSet(out, k, cval);
    }
  } else {
    st.pop();
    return undefined;
  }
  st.pop();
  return out;
}

/* ---------- 依赖解析（按调用时全局读取，缺依赖不抛） ---------- */
function storyApi(){
  var r = root;
  var api = r && r.RP_STORY;
  if(api && typeof api.validateStory === "function") return api;
  return null;
}
function stateApi(need){
  var r = root;
  var api = r && r.RP_STORYSTATE;
  if(!api || typeof api.validateState !== "function") return null;
  if(need === "create" && typeof api.snapshot !== "function") return null;
  if(need === "restore" && typeof api.restore !== "function") return null;
  return api;
}
function storyIdentity(story){
  var S = storyApi();
  var norm = null;
  if(S && typeof S.normalizeStory === "function"){
    try { norm = S.normalizeStory(story); } catch(e){ norm = null; }
  }
  if(!isObj(norm)) norm = isObj(story) ? story : {};
  var id = textOf(readField(norm, ["story_id", "storyId"]).value);
  var verRaw = readField(norm, ["version"]).value;
  var version = verRaw === undefined ? 1 : verRaw;
  return { id: id, version: version, norm: norm };
}
function indexChapters(norm){
  var map = Object.create(null);
  var list = isObj(norm) && Array.isArray(norm.chapters) ? norm.chapters : [];
  for(var i = 0; i < list.length; i++){
    var ch = list[i];
    if(!isObj(ch)) continue;
    var id = textOf(readField(ch, ["chapter_id", "chapterId"]).value);
    if(id && !hasOwn(map, id)) map[id] = ch;
  }
  return map;
}
function indexScenes(norm){
  var map = Object.create(null);
  var list = isObj(norm) && Array.isArray(norm.scenes) ? norm.scenes : [];
  for(var i = 0; i < list.length; i++){
    var sc = list[i];
    if(!isObj(sc)) continue;
    var id = textOf(readField(sc, ["scene_id", "sceneId"]).value);
    if(id && !hasOwn(map, id)) map[id] = sc;
  }
  return map;
}
function snapshotCanon(T, snap){
  if(T && typeof T.normalizeState === "function"){
    try {
      var n = T.normalizeState(snap);
      if(isObj(n)) return n;
    } catch(e){}
  }
  if(!isObj(snap)) return {};
  return {
    story_id: textOf(readField(snap, ["story_id", "storyId"]).value),
    story_version: readField(snap, ["story_version", "storyVersion"]).value,
    chapter_id: textOf(readField(snap, ["chapter_id", "chapterId"]).value),
    scene_id: textOf(readField(snap, ["scene_id", "sceneId"]).value),
    state_version: readField(snap, ["state_version", "stateVersion"]).value,
    session_id: textOf(readField(snap, ["session_id", "sessionId"]).value)
  };
}
function scanDangerous(v, path, errors, stack, depth){
  if(!v || typeof v !== "object") return;
  if(depth > MAX_DEPTH){
    errors.push(mkError("invalid_checkpoint", path, "value nesting too deep"));
    return;
  }
  if(stack.indexOf(v) >= 0){
    errors.push(mkError("invalid_checkpoint", path, "cyclic value is not allowed"));
    return;
  }
  stack.push(v);
  var keys;
  try { keys = Object.keys(v); } catch(e){ keys = []; }
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    if(DANGEROUS[k]){
      errors.push(mkError("invalid_checkpoint", path ? path + "." + k : k,
        "dangerous key is not allowed"));
      continue;
    }
    var val;
    try { val = v[k]; } catch(e){
      errors.push(mkError("invalid_checkpoint", path ? path + "." + k : k,
        "cannot read value"));
      continue;
    }
    scanDangerous(val, path ? path + "." + k : k, errors, stack, depth + 1);
  }
  stack.pop();
}
function checkStringField(cp, key, nonEmpty, errors){
  if(!hasOwn(cp, key)){
    errors.push(mkError("invalid_checkpoint", key, key + " is required"));
    return;
  }
  var v = getOwn(cp, key);
  if(typeof v !== "string"){
    errors.push(mkError("invalid_checkpoint", key, key + " must be a string"));
    return;
  }
  if(nonEmpty && !v.trim()){
    errors.push(mkError("invalid_checkpoint", key, key + " must not be empty"));
  }
}
function checkIntField(cp, key, errors){
  if(!hasOwn(cp, key)){
    errors.push(mkError("invalid_checkpoint", key, key + " is required"));
    return;
  }
  if(!isNonNegInt(getOwn(cp, key))){
    errors.push(mkError("invalid_checkpoint", key,
      key + " must be a non-negative integer"));
  }
}
function checkCheckpointFields(cp, errors){
  if(!hasOwn(cp, "version")){
    errors.push(mkError("invalid_checkpoint", "version", "version is required"));
  } else if(getOwn(cp, "version") !== CHECKPOINT_VERSION){
    errors.push(mkError("invalid_checkpoint_version", "version",
      "version must be " + CHECKPOINT_VERSION));
  }
  checkStringField(cp, "id", true, errors);
  checkStringField(cp, "label", false, errors);
  checkStringField(cp, "story_id", true, errors);
  checkIntField(cp, "story_version", errors);
  checkStringField(cp, "chapter_id", true, errors);
  checkStringField(cp, "scene_id", true, errors);
  checkIntField(cp, "state_version", errors);
  if(!hasOwn(cp, "created_at")){
    errors.push(mkError("invalid_checkpoint", "created_at", "created_at is required"));
  } else if(!isNonNegNum(getOwn(cp, "created_at"))){
    errors.push(mkError("invalid_checkpoint", "created_at",
      "created_at must be a non-negative number"));
  }
  if(!hasOwn(cp, "snapshot")){
    errors.push(mkError("invalid_snapshot", "snapshot", "snapshot is required"));
  } else if(!isObj(getOwn(cp, "snapshot"))){
    errors.push(mkError("invalid_snapshot", "snapshot", "snapshot must be an object"));
  }
}
function optValue(opts, keys){
  var o = isObj(opts) ? opts : {};
  var r = readField(o, keys);
  if(!r.present || r.value === null || r.value === undefined){
    return { present: false, value: undefined };
  }
  return { present: true, value: r.value };
}

/* ---------- create ---------- */
function create(story, state, opts){
  try {
    var S = storyApi();
    var T = stateApi("create");
    if(!S || !T) return { ok: false, code: "missing_dependency" };

    var sr;
    try { sr = S.validateStory(story); }
    catch(e){ sr = { ok: false, errors: [mkError("invalid_story", "story", "Story validation failed")] }; }
    if(!sr || !sr.ok){
      return {
        ok: false,
        code: "invalid_story",
        errors: (sr && Array.isArray(sr.errors) && sr.errors.length)
          ? sr.errors.slice()
          : [mkError("invalid_story", "story", "Story is invalid")]
      };
    }

    var tr;
    try { tr = T.validateState(state); }
    catch(e){ tr = { ok: false, errors: [mkError("invalid_state", "state", "State validation failed")] }; }
    if(!tr || !tr.ok){
      return {
        ok: false,
        code: "invalid_state",
        errors: (tr && Array.isArray(tr.errors) && tr.errors.length)
          ? tr.errors.slice()
          : [mkError("invalid_state", "state", "State is invalid")]
      };
    }

    var ident = storyIdentity(story);
    var stateStoryId = textOf(readField(state, ["story_id", "storyId"]).value);
    var stateStoryVersion = readField(state, ["story_version", "storyVersion"]).value;
    if(ident.id !== stateStoryId || ident.version !== stateStoryVersion){
      return { ok: false, code: "state_story_mismatch" };
    }

    var snap = null;
    try { snap = T.snapshot(state); } catch(e){ snap = null; }
    if(!isObj(snap)){
      return {
        ok: false,
        code: "invalid_state",
        errors: [mkError("invalid_state", "state", "snapshot failed")]
      };
    }
    var snapCheck = null;
    try { snapCheck = T.validateState(snap); } catch(e){ snapCheck = null; }
    if(!snapCheck || !snapCheck.ok){
      return {
        ok: false,
        code: "invalid_state",
        errors: (snapCheck && Array.isArray(snapCheck.errors) && snapCheck.errors.length)
          ? snapCheck.errors.slice()
          : [mkError("invalid_state", "state", "snapshot is invalid")]
      };
    }

    var o = isObj(opts) ? opts : {};
    var idField = readField(o, ["id"]);
    var id = (typeof idField.value === "string" && idField.value.trim())
      ? idField.value.trim()
      : ("cp:" + snap.chapter_id + ":" + snap.scene_id + ":" + snap.state_version);
    var labelField = readField(o, ["label"]);
    var label = labelField.present ? textOf(labelField.value) : "";
    var createdField = readField(o, ["created_at", "createdAt"]);
    var createdAt = nonNegNumOr(createdField.value, 0);

    return {
      ok: true,
      checkpoint: {
        version: CHECKPOINT_VERSION,
        id: id,
        label: label,
        story_id: ident.id,
        story_version: ident.version,
        chapter_id: snap.chapter_id,
        scene_id: snap.scene_id,
        state_version: snap.state_version,
        snapshot: snap,
        created_at: createdAt
      }
    };
  } catch(e){
    return { ok: false, code: "internal_error" };
  }
}

/* ---------- validate ---------- */
function validate(checkpoint, story, opts){
  var errors = [];
  try {
    var S = storyApi();
    var T = stateApi();
    if(!S || !T){
      return {
        ok: false,
        code: "missing_dependency",
        errors: [mkError("missing_dependency", "dependency",
          "RP_STORY / RP_STORYSTATE unavailable")]
      };
    }

    var vr;
    try { vr = S.validateStory(story); }
    catch(e){ vr = { ok: false, errors: [mkError("invalid_story", "story", "Story validation failed")] }; }
    if(!vr || !vr.ok){
      return {
        ok: false,
        code: "invalid_story",
        errors: (vr && Array.isArray(vr.errors) && vr.errors.length)
          ? vr.errors.slice()
          : [mkError("invalid_story", "story", "Story is invalid")]
      };
    }

    if(!isObj(checkpoint)){
      return {
        ok: false,
        code: "invalid_checkpoint",
        errors: [mkError("invalid_checkpoint", "checkpoint", "checkpoint must be an object")]
      };
    }
    scanDangerous(checkpoint, "checkpoint", errors, [], 0);
    checkCheckpointFields(checkpoint, errors);

    var ident = storyIdentity(story);
    if(typeof getOwn(checkpoint, "story_id") === "string"
      && getOwn(checkpoint, "story_id") !== ident.id){
      errors.push(mkError("story_mismatch", "story_id",
        "checkpoint does not belong to this Story"));
    }
    if(isNonNegInt(getOwn(checkpoint, "story_version"))
      && getOwn(checkpoint, "story_version") !== ident.version){
      errors.push(mkError("story_version_mismatch", "story_version",
        "checkpoint Story version does not match"));
    }

    var norm = ident.norm;
    var chapters = indexChapters(norm);
    var scenes = indexScenes(norm);
    var chapterId = getOwn(checkpoint, "chapter_id");
    var sceneId = getOwn(checkpoint, "scene_id");
    var chapterFound = false;
    if(typeof chapterId === "string" && chapterId.trim()){
      chapterFound = hasOwn(chapters, chapterId);
      if(!chapterFound){
        errors.push(mkError("unknown_chapter", "chapter_id",
          "checkpoint chapter is not in Story"));
      }
    }
    if(chapterFound && typeof sceneId === "string" && sceneId.trim()){
      if(!hasOwn(scenes, sceneId)){
        errors.push(mkError("unknown_scene", "scene_id",
          "checkpoint scene is not in Story"));
      } else {
        var sceneChapter = textOf(readField(scenes[sceneId], ["chapter_id", "chapterId"]).value);
        if(sceneChapter && sceneChapter !== chapterId){
          errors.push(mkError("scene_chapter_mismatch", "scene_id",
            "checkpoint scene does not belong to checkpoint chapter"));
        }
      }
    }

    var snap = getOwn(checkpoint, "snapshot");
    if(isObj(snap)){
      var sres;
      try { sres = T.validateState(snap); } catch(e){ sres = null; }
      if(!sres || !sres.ok){
        errors.push(mkError("invalid_snapshot", "snapshot",
          "snapshot is not a valid WorldState"));
        if(sres && Array.isArray(sres.errors)){
          for(var se = 0; se < sres.errors.length; se++){
            var item = sres.errors[se];
            if(!isObj(item)) continue;
            errors.push(mkError("invalid_snapshot",
              "snapshot" + (typeof item.path === "string" && item.path ? "." + item.path : ""),
              textOf(item.message) || "invalid snapshot field"));
          }
        }
      } else {
        var canon = snapshotCanon(T, snap);
        if(canon.story_id !== getOwn(checkpoint, "story_id")){
          errors.push(mkError("invalid_snapshot", "snapshot.story_id",
            "snapshot story_id does not match checkpoint"));
        }
        if(canon.story_version !== getOwn(checkpoint, "story_version")){
          errors.push(mkError("invalid_snapshot", "snapshot.story_version",
            "snapshot story_version does not match checkpoint"));
        }
        if(canon.chapter_id !== getOwn(checkpoint, "chapter_id")){
          errors.push(mkError("invalid_snapshot", "snapshot.chapter_id",
            "snapshot chapter_id does not match checkpoint"));
        }
        if(canon.scene_id !== getOwn(checkpoint, "scene_id")){
          errors.push(mkError("invalid_snapshot", "snapshot.scene_id",
            "snapshot scene_id does not match checkpoint"));
        }
        if(canon.state_version !== getOwn(checkpoint, "state_version")){
          errors.push(mkError("invalid_snapshot", "snapshot.state_version",
            "snapshot state_version does not match checkpoint"));
        }
      }
    }

    var reqChapter = optValue(opts, ["requireChapter", "require_chapter"]);
    if(reqChapter.present && textOf(reqChapter.value) !== chapterId){
      errors.push(mkError("chapter_mismatch", "requireChapter",
        "checkpoint chapter does not match required chapter"));
    }
    var reqScene = optValue(opts, ["requireScene", "require_scene"]);
    if(reqScene.present && textOf(reqScene.value) !== sceneId){
      errors.push(mkError("scene_mismatch", "requireScene",
        "checkpoint scene does not match required scene"));
    }

    if(errors.length){
      return { ok: false, code: errors[0].code, errors: errors };
    }
    return { ok: true, errors: [] };
  } catch(e){
    return {
      ok: false,
      code: "internal_error",
      errors: [mkError("internal_error", "", "checkpoint validation failed")]
    };
  }
}

/* ---------- restore ---------- */
function restore(checkpoint, story, opts){
  try {
    var S = storyApi();
    var T = stateApi("restore");
    if(!S || !T){
      return {
        ok: false,
        code: "missing_dependency",
        errors: [mkError("missing_dependency", "dependency",
          "RP_STORY / RP_STORYSTATE unavailable")]
      };
    }

    var vr = validate(checkpoint, story, opts);
    if(!vr || !vr.ok){
      return {
        ok: false,
        code: (vr && vr.code) || "invalid_checkpoint",
        errors: (vr && Array.isArray(vr.errors))
          ? vr.errors
          : [mkError("invalid_checkpoint", "checkpoint", "checkpoint is invalid")]
      };
    }

    var restored = null;
    try { restored = T.restore(checkpoint.snapshot); } catch(e){ restored = null; }
    if(!isObj(restored)){
      return { ok: false, code: "invalid_snapshot" };
    }
    var rv;
    try { rv = T.validateState(restored); } catch(e){ rv = null; }
    if(!rv || !rv.ok){
      return { ok: false, code: "invalid_snapshot" };
    }
    var independent = cloneData(restored, 0, []);
    if(!isObj(independent)){
      return { ok: false, code: "invalid_snapshot" };
    }
    restored = independent;

    var session = optValue(opts, ["sessionId", "session_id"]);
    if(session.present && textOf(session.value) !== textOf(restored.session_id)){
      return { ok: false, code: "session_mismatch" };
    }
    return { ok: true, state: restored };
  } catch(e){
    return { ok: false, code: "internal_error" };
  }
}

/* ---------- add / latest ---------- */
function isCheckpointLike(cp){
  if(!isObj(cp)) return false;
  var id = getOwn(cp, "id");
  if(typeof id !== "string" || !id.trim()) return false;
  var ver = readField(cp, ["state_version", "stateVersion"]).value;
  return isNonNegInt(ver);
}
function checkpointId(cp){
  return textOf(readField(cp, ["id"]).value);
}
function checkpointVersion(cp){
  return readField(cp, ["state_version", "stateVersion"]).value;
}
function checkpointCreatedAt(cp){
  return nonNegNumOr(readField(cp, ["created_at", "createdAt"]).value, 0);
}
function add(list, checkpoint, max){
  try {
    var limit = isNonNegInt(max) ? max : DEFAULT_MAX;
    var working = [];

    function ingest(cp, incoming){
      if(!isCheckpointLike(cp)) return;
      var id = checkpointId(cp);
      var ver = checkpointVersion(cp);
      var idx = -1;
      for(var i = 0; i < working.length; i++){
        if(checkpointId(working[i]) === id){ idx = i; break; }
      }
      if(idx >= 0){
        var old = working[idx];
        var oldVer = checkpointVersion(old);
        if(ver < oldVer) return;
        if(ver === oldVer && !incoming) return;
        working.splice(idx, 1);
      }
      for(var j = working.length - 1; j >= 0; j--){
        if(checkpointVersion(working[j]) === ver) working.splice(j, 1);
      }
      working.push(cp);
    }

    var src = Array.isArray(list) ? list : [];
    for(var s = 0; s < src.length; s++){
      if(hasOwn(src, s)) ingest(src[s], false);
    }
    ingest(checkpoint, true);

    var out = [];
    for(var k = 0; k < working.length; k++){
      var copy = cloneData(working[k], 0, []);
      if(isObj(copy)) out.push(copy);
    }
    out.sort(function(a, b){
      var av = checkpointVersion(a), bv = checkpointVersion(b);
      if(av !== bv) return bv - av;
      var ac = checkpointCreatedAt(a), bc = checkpointCreatedAt(b);
      if(ac !== bc) return bc - ac;
      var aid = checkpointId(a), bid = checkpointId(b);
      if(aid < bid) return -1;
      if(aid > bid) return 1;
      return 0;
    });
    if(out.length > limit) out = out.slice(0, limit);
    return out;
  } catch(e){
    return [];
  }
}
function latest(list, opts){
  try {
    if(!Array.isArray(list)) return null;
    var o = isObj(opts) ? opts : (typeof opts === "string" ? { id: opts } : null);
    var idFilter = null;
    if(o){
      var f = readField(o, ["id", "checkpoint_id", "checkpointId"]);
      if(f.present && f.value !== null && f.value !== undefined){
        idFilter = textOf(f.value);
      }
    }
    var best = null;
    for(var i = 0; i < list.length; i++){
      if(!hasOwn(list, i)) continue;
      var cp = list[i];
      if(!isCheckpointLike(cp)) continue;
      if(idFilter !== null && checkpointId(cp) !== idFilter) continue;
      if(best === null){
        best = cp;
        continue;
      }
      var cv = checkpointVersion(cp), bv = checkpointVersion(best);
      if(cv > bv){
        best = cp;
      } else if(cv === bv){
        var cc = checkpointCreatedAt(cp), bc = checkpointCreatedAt(best);
        if(cc >= bc) best = cp;
      }
    }
    if(best === null) return null;
    var copy = cloneData(best, 0, []);
    return isObj(copy) ? copy : null;
  } catch(e){
    return null;
  }
}

/* ---------- serialize / parse ---------- */
function serialize(checkpoint){
  try {
    if(!isObj(checkpoint)) return null;
    var text = JSON.stringify(checkpoint);
    return typeof text === "string" ? text : null;
  } catch(e){
    return null;
  }
}
function parse(text){
  try {
    if(typeof text !== "string") return null;
    var trimmed = text.trim();
    if(!trimmed) return null;
    var parsed = JSON.parse(trimmed);
    if(!isObj(parsed)) return null;
    var safe = cloneData(parsed, 0, []);
    return isObj(safe) ? safe : null;
  } catch(e){
    return null;
  }
}

var api = {
  VERSION: VERSION,
  CHECKPOINT_VERSION: CHECKPOINT_VERSION,
  DEFAULT_MAX: DEFAULT_MAX,
  create: create,
  validate: validate,
  restore: restore,
  add: add,
  latest: latest,
  serialize: serialize,
  parse: parse
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof globalThis !== "undefined") globalThis.RP_STORYCHECKPOINT = api;
if(root) root.RP_STORYCHECKPOINT = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
