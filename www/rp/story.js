/* RP_STORY — Story / Arc / Chapter / Scene / Anchor 纯数据模型与依赖图校验模块（P1-1）
 *
 * 职责：
 *   1. normalizeStory：统一 snake/camel 字段并深拷贝，不修改入参；
 *   2. validateStory：校验 ID、引用、归属、锚点类型约束与前置 DAG（不抛异常）；
 *   3. chapterById / anchorById / chapterRequiredAnchors：只读查询辅助；
 *   4. chapterCompletion：依据已提交事件与玩家贡献证据判定章节完成。
 *
 * 约束：零 DOM、零模型调用、零网络、零外部依赖；不写死具体作品/人物；
 * 不执行谓词字符串；字段读取兼容 snake_case 与 camelCase。
 */
(function(root){
"use strict";

var VERSION = 1;
var ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
var DANGEROUS = Object.create(null);
DANGEROUS["__proto__"] = 1;
DANGEROUS["constructor"] = 1;
DANGEROUS["prototype"] = 1;

var MODES = Object.create(null);
MODES.restore = 1;
MODES.strict = 1;
MODES.rewrite = 1;
MODES.parallel = 1;

var ANCHOR_TYPES = Object.create(null);
ANCHOR_TYPES.fixed = 1;
ANCHOR_TYPES.mandatory_participation = 1;
ANCHOR_TYPES.variable = 1;
ANCHOR_TYPES.optional = 1;
ANCHOR_TYPES.world_event = 1;

var GOAL_MODES = Object.create(null);
GOAL_MODES.any = 1;
GOAL_MODES.all = 1;

var GOAL_OPS = Object.create(null);
GOAL_OPS.gte = 1;
GOAL_OPS.lte = 1;
GOAL_OPS.eq = 1;
GOAL_OPS.gt = 1;
GOAL_OPS.lt = 1;
GOAL_OPS.neq = 1;

var JUDGE_RULE_KINDS = Object.create(null);
JUDGE_RULE_KINDS.forbidden_terms = 1;
JUDGE_RULE_KINDS.required_terms = 1;
JUDGE_RULE_KINDS.allowed_actions = 1;

var JUDGE_RULE_MODES = Object.create(null);
JUDGE_RULE_MODES.hard = 1;
JUDGE_RULE_MODES.soft = 1;

var DECISION_LEVELS = Object.create(null);
DECISION_LEVELS.L0 = 1;
DECISION_LEVELS.L1 = 1;
DECISION_LEVELS.L2 = 1;
DECISION_LEVELS.L3 = 1;
DECISION_LEVELS.L4 = 1;

var CHAPTER_META_STRINGS = [
  { key: "cost", aliases: ["cost"] },
  { key: "opponent", aliases: ["opponent"] },
  { key: "deadline", aliases: ["deadline"] },
  { key: "end_hook", aliases: ["end_hook", "endHook"] },
  { key: "next_question", aliases: ["next_question", "nextQuestion"] }
];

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
function pick(obj, keys){
  if(!isObj(obj)) return undefined;
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    if(hasOwn(obj, k)){
      var v = getOwn(obj, k);
      if(v !== undefined) return v;
    }
  }
  return undefined;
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
function roleListOf(v){
  var out = [], seen = Object.create(null);
  if(!Array.isArray(v)) return out;
  for(var i = 0; i < v.length; i++){
    var s = str(v[i]).trim();
    if(!s || hasOwn(seen, s)) continue;
    seen[s] = 1;
    out.push(s);
  }
  return out;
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
function isValidId(id){
  return typeof id === "string" && id.length > 0
    && !DANGEROUS[id] && ID_RE.test(id);
}
function hasCompletionPredicate(v){
  if(typeof v === "string") return v.trim().length > 0;
  if(Array.isArray(v)) return v.length > 0;
  if(isObj(v)) return Object.keys(v).length > 0;
  return false;
}
function isMandatoryType(type){
  return type === "mandatory_participation" || type === "mandatory";
}

/* ---------- normalize ---------- */

function normalizeArc(raw){
  var src = isObj(raw) ? raw : {};
  var out = {};
  out.arc_id = idStr(pick(src, ["arc_id", "arcId"]));
  out.title = str(pick(src, ["title"]));
  out.chapter_ids = refListOf(pick(src, ["chapter_ids", "chapterIds"]));
  copyExtras(src, out, {
    arc_id: 1, arcId: 1, title: 1, chapter_ids: 1, chapterIds: 1
  });
  return out;
}

function normalizeScene(raw, embeddedChapterId){
  var src = isObj(raw) ? raw : {};
  var out = {};
  out.scene_id = idStr(pick(src, ["scene_id", "sceneId"]));
  out.chapter_id = idStr(pick(src, ["chapter_id", "chapterId"]));
  if(!out.chapter_id && embeddedChapterId) out.chapter_id = embeddedChapterId;
  out.location = str(pick(src, ["location"]));
  out.time_window = str(pick(src, ["time_window", "timeWindow"]));
  out.allowed_actions = cloneList(pick(src, ["allowed_actions", "allowedActions"]));
  var sk = pick(src, ["skippable"]);
  out.skippable = sk === undefined ? false : !!sk;
  out.anchor_ids = refListOf(pick(src, ["anchor_ids", "anchorIds"]));
  copyExtras(src, out, {
    scene_id: 1, sceneId: 1, chapter_id: 1, chapterId: 1,
    location: 1, time_window: 1, timeWindow: 1,
    allowed_actions: 1, allowedActions: 1,
    skippable: 1, anchor_ids: 1, anchorIds: 1
  });
  return out;
}

function normalizeAnchor(raw, embeddedChapterId){
  var src = isObj(raw) ? raw : {};
  var out = {};
  out.event_id = idStr(pick(src, ["event_id", "eventId", "anchor_id", "anchorId"]));
  var type = str(pick(src, ["type"])).trim();
  if(type === "mandatory") type = "mandatory_participation";
  out.type = type;
  var req = pick(src, ["required"]);
  out.required = req;
  out.chapter_id = idStr(pick(src, ["chapter_id", "chapterId"]));
  if(!out.chapter_id && embeddedChapterId) out.chapter_id = embeddedChapterId;
  out.predecessors = refListOf(pick(src, ["predecessors", "predecessor_ids", "predecessorIds"]));
  out.fixed_facts = cloneList(pick(src, ["fixed_facts", "fixedFacts"]));
  out.required_player_roles = roleListOf(pick(src, ["required_player_roles", "requiredPlayerRoles"]));
  var cp = pick(src, ["completion_predicate", "completionPredicate"]);
  out.completion_predicate = cloneValue(cp);
  out.recovery_policy = cloneList(pick(src, ["recovery_policy", "recoveryPolicy"]));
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

function normalizeGoalChecks(raw){
  if(raw === undefined || raw === null) return undefined;
  if(!isObj(raw)) return cloneValue(raw);
  var out = {};
  var mode = pick(raw, ["mode"]);
  if(mode !== undefined) out.mode = str(mode).trim();
  var items = pick(raw, ["items"]);
  if(Array.isArray(items)){
    out.items = [];
    for(var i = 0; i < items.length; i++){
      var it = items[i];
      if(!isObj(it)){
        out.items.push(cloneValue(it));
        continue;
      }
      var io = {};
      io.key = str(pick(it, ["key"]));
      io.op = str(pick(it, ["op", "operator"]));
      if(hasOwn(it, "value")) io.value = cloneValue(getOwn(it, "value"));
      copyExtras(it, io, { key: 1, op: 1, operator: 1, value: 1 });
      out.items.push(io);
    }
  } else if(items !== undefined){
    out.items = cloneValue(items);
  }
  copyExtras(raw, out, { mode: 1, items: 1 });
  return out;
}

function normalizeJudgeRule(raw){
  if(!isObj(raw)) return cloneValue(raw);
  var out = {};
  var id = pick(raw, ["id"]);
  if(id !== undefined) out.id = str(id).trim();
  var kind = pick(raw, ["kind", "type"]);
  out.kind = kind === undefined ? "" : str(kind).trim();
  var terms = pick(raw, ["terms"]);
  if(terms !== undefined) out.terms = cloneValue(terms);
  var actions = pick(raw, ["actions"]);
  if(actions !== undefined) out.actions = cloneValue(actions);
  var mode = pick(raw, ["mode"]);
  if(mode !== undefined) out.mode = str(mode).trim();
  var code = pick(raw, ["code"]);
  if(code !== undefined) out.code = str(code);
  var reason = pick(raw, ["reason"]);
  if(reason !== undefined) out.reason = str(reason);
  var level = pick(raw, ["decision_level", "decisionLevel"]);
  if(level !== undefined) out.decision_level = str(level).trim();
  copyExtras(raw, out, {
    id: 1, kind: 1, type: 1, terms: 1, actions: 1, mode: 1,
    code: 1, reason: 1, decision_level: 1, decisionLevel: 1
  });
  return out;
}

function normalizeStory(story){
  var src = isObj(story) ? story : {};
  var out = {};
  out.story_id = idStr(pick(src, ["story_id", "storyId"]));
  out.title = str(pick(src, ["title"]));
  out.source_ref = str(pick(src, ["source_ref", "sourceRef"]));
  var ver = pick(src, ["version"]);
  out.version = ver === undefined ? 1 : cloneValue(ver);
  var mode = str(pick(src, ["mode"])).trim();
  out.mode = mode || "restore";
  if(hasOwn(src, "north_star") || hasOwn(src, "northStar")){
    var northStar = pick(src, ["north_star", "northStar"]);
    if(northStar !== undefined) out.north_star = cloneValue(northStar);
  }
  var rawJudgeRules = pick(src, ["judge_rules", "judgeRules"]);
  if(rawJudgeRules !== undefined){
    if(Array.isArray(rawJudgeRules)){
      out.judge_rules = [];
      for(var jri = 0; jri < rawJudgeRules.length; jri++){
        out.judge_rules.push(normalizeJudgeRule(rawJudgeRules[jri]));
      }
    } else {
      out.judge_rules = cloneValue(rawJudgeRules);
    }
  }

  var rawArcs = pick(src, ["arcs"]);
  out.arcs = [];
  if(Array.isArray(rawArcs)){
    for(var ai = 0; ai < rawArcs.length; ai++) out.arcs.push(normalizeArc(rawArcs[ai]));
  }

  var scenes = [];
  var rawScenes = pick(src, ["scenes", "scene_list", "sceneList"]);
  if(Array.isArray(rawScenes)){
    for(var si = 0; si < rawScenes.length; si++){
      scenes.push(normalizeScene(rawScenes[si], ""));
    }
  }

  var anchors = [];
  var topAnchorIds = Object.create(null);
  var rawAnchors = pick(src, ["anchors", "events"]);
  if(Array.isArray(rawAnchors)){
    for(var an = 0; an < rawAnchors.length; an++){
      var na0 = normalizeAnchor(rawAnchors[an], "");
      anchors.push(na0);
      if(na0.event_id) topAnchorIds[na0.event_id] = 1;
    }
  }

  var chapters = [];
  var embeddedScenes = [];
  var embeddedAnchors = [];
  var rawChapters = pick(src, ["chapters"]);
  if(Array.isArray(rawChapters)){
    for(var ci = 0; ci < rawChapters.length; ci++){
      var r = isObj(rawChapters[ci]) ? rawChapters[ci] : {};
      var chId = idStr(pick(r, ["chapter_id", "chapterId"]));
      var ch = {};
      ch.chapter_id = chId;
      var order = pick(r, ["order"]);
      if(order !== undefined) ch.order = cloneValue(order);
      ch.arc_id = idStr(pick(r, ["arc_id", "arcId"]));
      ch.title = str(pick(r, ["title"]));
      ch.objective = str(pick(r, ["objective"]));

      var hasSceneList = hasOwn(r, "scene_ids") || hasOwn(r, "sceneIds");
      ch.scene_ids = refListOf(pick(r, ["scene_ids", "sceneIds"]));
      var hasReq = hasOwn(r, "required_anchor_ids") || hasOwn(r, "requiredAnchorIds");
      var hasOpt = hasOwn(r, "optional_anchor_ids") || hasOwn(r, "optionalAnchorIds");
      ch.required_anchor_ids = refListOf(pick(r, ["required_anchor_ids", "requiredAnchorIds"]));
      ch.optional_anchor_ids = refListOf(pick(r, ["optional_anchor_ids", "optionalAnchorIds"]));
      ch.unlock_if = cloneList(pick(r, ["unlock_if", "unlockIf"]));
      var chk = pick(r, ["checkpoint"]);
      ch.checkpoint = chk === undefined ? "" : str(chk);
      var gc = normalizeGoalChecks(pick(r, ["goal_checks", "goalChecks"]));
      if(gc !== undefined) ch.goal_checks = gc;
      for(var cm = 0; cm < CHAPTER_META_STRINGS.length; cm++){
        var metaDef = CHAPTER_META_STRINGS[cm];
        var metaPresent = false;
        for(var ma = 0; ma < metaDef.aliases.length; ma++){
          if(hasOwn(r, metaDef.aliases[ma])){ metaPresent = true; break; }
        }
        if(!metaPresent) continue;
        var metaVal = pick(r, metaDef.aliases);
        if(metaVal !== undefined) ch[metaDef.key] = cloneValue(metaVal);
      }
      if(hasOwn(r, "deadline_turns") || hasOwn(r, "deadlineTurns")){
        var deadlineTurns = pick(r, ["deadline_turns", "deadlineTurns"]);
        if(deadlineTurns !== undefined) ch.deadline_turns = cloneValue(deadlineTurns);
      }
      copyExtras(r, ch, {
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

      var embSceneList = [];
      var rScenes = pick(r, ["scenes", "scene_list", "sceneList"]);
      if(Array.isArray(rScenes)){
        for(var es = 0; es < rScenes.length; es++){
          var ns = normalizeScene(rScenes[es], chId);
          embSceneList.push(ns);
          embeddedScenes.push(ns);
        }
      }
      if(!hasSceneList && embSceneList.length){
        var sceneIds = [];
        for(var es2 = 0; es2 < embSceneList.length; es2++){
          if(embSceneList[es2].scene_id) sceneIds.push(embSceneList[es2].scene_id);
        }
        ch.scene_ids = refListOf(sceneIds);
      }

      var embAnchorList = [];
      var rAnchors = pick(r, ["anchors", "events"]);
      if(Array.isArray(rAnchors)){
        for(var ea = 0; ea < rAnchors.length; ea++){
          var na = normalizeAnchor(rAnchors[ea], chId);
          embAnchorList.push(na);
        }
      }
      if(!hasReq && !hasOpt && embAnchorList.length){
        for(var ea2 = 0; ea2 < embAnchorList.length; ea2++){
          var embA = embAnchorList[ea2];
          if(!embA.event_id) continue;
          if(embA.type === "optional" || embA.required === false){
            if(ch.optional_anchor_ids.indexOf(embA.event_id) < 0) ch.optional_anchor_ids.push(embA.event_id);
          } else if(embA.required === true || embA.type === "fixed" || isMandatoryType(embA.type)){
            if(ch.required_anchor_ids.indexOf(embA.event_id) < 0) ch.required_anchor_ids.push(embA.event_id);
          }
        }
      }
      chapters.push(ch);

      for(var ea3 = 0; ea3 < embAnchorList.length; ea3++){
        var emb = embAnchorList[ea3];
        if(emb.event_id && hasOwn(topAnchorIds, emb.event_id)){
          for(var k = 0; k < anchors.length; k++){
            if(anchors[k].event_id === emb.event_id && !anchors[k].chapter_id){
              anchors[k].chapter_id = chId;
              break;
            }
          }
          continue;
        }
        embeddedAnchors.push(emb);
      }
    }
  }

  out.chapters = chapters;
  out.scenes = scenes.concat(embeddedScenes);
  out.anchors = anchors.concat(embeddedAnchors);

  copyExtras(src, out, {
    story_id: 1, storyId: 1, title: 1, source_ref: 1, sourceRef: 1,
    version: 1, mode: 1, arcs: 1, chapters: 1,
    north_star: 1, northStar: 1, judge_rules: 1, judgeRules: 1,
    scenes: 1, scene_list: 1, sceneList: 1, anchors: 1, events: 1
  });

  /* 补齐单一归属：scene.chapter_id / chapter.arc_id 仅在唯一引用时推断 */
  var sceneCount = Object.create(null);
  var sceneOwner = Object.create(null);
  for(var cs = 0; cs < out.chapters.length; cs++){
    var chS = out.chapters[cs];
    for(var ss = 0; ss < chS.scene_ids.length; ss++){
      var sid = chS.scene_ids[ss];
      if(!hasOwn(sceneCount, sid)){
        sceneCount[sid] = 0;
        sceneOwner[sid] = chS.chapter_id;
      }
      sceneCount[sid]++;
    }
  }
  for(var sc = 0; sc < out.scenes.length; sc++){
    var scene = out.scenes[sc];
    if(!scene.chapter_id && scene.scene_id && sceneCount[scene.scene_id] === 1){
      scene.chapter_id = sceneOwner[scene.scene_id];
    }
  }

  var arcCount = Object.create(null);
  var arcOwner = Object.create(null);
  for(var a2 = 0; a2 < out.arcs.length; a2++){
    var arc = out.arcs[a2];
    for(var ac = 0; ac < arc.chapter_ids.length; ac++){
      var cid = arc.chapter_ids[ac];
      if(!hasOwn(arcCount, cid)){
        arcCount[cid] = 0;
        arcOwner[cid] = arc.arc_id;
      }
      arcCount[cid]++;
    }
  }
  for(var cc = 0; cc < out.chapters.length; cc++){
    var chA = out.chapters[cc];
    if(!chA.arc_id && chA.chapter_id && arcCount[chA.chapter_id] === 1){
      chA.arc_id = arcOwner[chA.chapter_id];
    }
  }

  return out;
}

/* ---------- validate ---------- */

function indexBy(list, key){
  var map = Object.create(null);
  if(!Array.isArray(list)) return map;
  for(var i = 0; i < list.length; i++){
    var item = list[i];
    var id = item ? item[key] : "";
    if(typeof id === "string" && id && !hasOwn(map, id)) map[id] = item;
  }
  return map;
}
function refProblem(id, path, label, errors){
  if(!isValidId(id)){
    errors.push(mkError("invalid_reference", path, label + " 引用了非法 ID: " + JSON.stringify(id)));
    return true;
  }
  return false;
}
function validateArrayField(story, key, label, errors){
  if(!hasOwn(story, key)) return;
  var v = getOwn(story, key);
  if(v === undefined || v === null) return;
  if(!Array.isArray(v)){
    errors.push(mkError("invalid_type", key, label + " 必须是数组"));
  }
}
function validateGoalChecks(ch, i, cid, errors){
  if(ch.goal_checks === undefined) return;
  var p = "chapters[" + i + "].goal_checks";
  var gc = ch.goal_checks;
  if(!isObj(gc)){
    errors.push(mkError("invalid_goal_checks", p, "章节 " + cid + " 的 goal_checks 必须是对象"));
    return;
  }
  if(gc.mode !== undefined && gc.mode !== "" && !GOAL_MODES[gc.mode]){
    errors.push(mkError("invalid_goal_checks_mode", p + ".mode",
      "章节 " + cid + " 的 goal_checks.mode 必须是 any 或 all: " + JSON.stringify(gc.mode)));
  }
  if(gc.items !== undefined && !Array.isArray(gc.items)){
    errors.push(mkError("invalid_goal_checks_items", p + ".items",
      "章节 " + cid + " 的 goal_checks.items 必须是数组"));
    return;
  }
  var items = Array.isArray(gc.items) ? gc.items : [];
  for(var k = 0; k < items.length; k++){
    var it = items[k];
    var pp = p + ".items[" + k + "]";
    if(!isObj(it)){
      errors.push(mkError("invalid_goal_check_item", pp,
        "章节 " + cid + " 的 goal_checks 项必须是对象"));
      continue;
    }
    if(it.all !== undefined || it.any !== undefined) continue;
    if(typeof it.key !== "string" || !it.key.trim()){
      errors.push(mkError("invalid_goal_check_item", pp + ".key",
        "章节 " + cid + " 的 goal_checks 项缺少非空 key"));
    }
    if(typeof it.op !== "string" || !GOAL_OPS[it.op]){
      errors.push(mkError("invalid_goal_check_op", pp + ".op",
        "章节 " + cid + " 的 goal_checks 项 op 非法: " + JSON.stringify(it.op)));
    }
  }
}

function validateOptionalMetadataString(value, path, label, errors){
  if(typeof value !== "string"){
    errors.push(mkError("invalid_type", path, label + " 必须是字符串"));
  }
}

function validateOptionalDeadlineTurns(value, path, label, errors){
  if(typeof value !== "number" || !isFinite(value)
    || Math.floor(value) !== value || value <= 0){
    errors.push(mkError("invalid_deadline_turns", path, label + " 必须是正整数"));
  }
}

function isNonEmptyStringArray(v){
  if(!Array.isArray(v) || !v.length) return false;
  for(var i = 0; i < v.length; i++){
    if(typeof v[i] !== "string" || !v[i].trim()) return false;
  }
  return true;
}

function validateJudgeRules(story, errors){
  if(!hasOwn(story, "judge_rules")) return;
  var rules = getOwn(story, "judge_rules");
  if(!Array.isArray(rules)){
    errors.push(mkError("invalid_type", "judge_rules", "judge_rules 必须是数组"));
    return;
  }
  for(var i = 0; i < rules.length; i++){
    var rule = rules[i];
    var p = "judge_rules[" + i + "]";
    if(!isObj(rule)){
      errors.push(mkError("invalid_judge_rule", p, "judge_rules 项必须是对象"));
      continue;
    }
    var kind = rule.kind;
    var kindOk = typeof kind === "string" && !!JUDGE_RULE_KINDS[kind];
    if(!kindOk){
      errors.push(mkError("invalid_judge_rule_kind", p + ".kind",
        "规则类型非法: " + JSON.stringify(kind)
        + "（允许 forbidden_terms/required_terms/allowed_actions）"));
    }
    if(kind === "forbidden_terms" || kind === "required_terms"){
      if(!isNonEmptyStringArray(rule.terms)){
        errors.push(mkError("invalid_judge_rule_terms", p + ".terms",
          kind + " 规则必须有非空 terms 字符串数组"));
      }
    }
    if(kind === "allowed_actions"){
      if(!isNonEmptyStringArray(rule.actions)){
        errors.push(mkError("invalid_judge_rule_actions", p + ".actions",
          "allowed_actions 规则必须有非空 actions 字符串数组"));
      }
    }
    if(hasOwn(rule, "mode") && !JUDGE_RULE_MODES[rule.mode]){
      errors.push(mkError("invalid_judge_rule_mode", p + ".mode",
        "规则 mode 只能是 hard 或 soft: " + JSON.stringify(rule.mode)));
    }
    if(hasOwn(rule, "decision_level")){
      var level = rule.decision_level;
      if(typeof level !== "string" || !DECISION_LEVELS[level]){
        errors.push(mkError("invalid_judge_rule_decision_level",
          p + ".decision_level",
          "规则 decision_level 只能是 L0-L4: " + JSON.stringify(level)));
      }
    }
  }
}

function validateStory(story){
  var errors = [];
  var warnings = [];
  try {
    if(!isObj(story)){
      errors.push(mkError("invalid_story", "story", "story 必须是非空对象"));
      return { ok: false, errors: errors, warnings: warnings };
    }
    validateArrayField(story, "arcs", "arcs", errors);
    validateArrayField(story, "chapters", "chapters", errors);
    validateArrayField(story, "scenes", "scenes", errors);
    validateArrayField(story, "anchors", "anchors", errors);
    validateArrayField(story, "events", "events", errors);

    var s = normalizeStory(story);
    var seen = Object.create(null);

    if(hasOwn(s, "north_star")){
      validateOptionalMetadataString(s.north_star, "north_star",
        "Story north_star", errors);
    }
    validateJudgeRules(s, errors);

    function registerId(id, path, label){
      if(id === "" || id === null || id === undefined){
        errors.push(mkError("missing_id", path, label + " 缺少 ID"));
        return;
      }
      if(!isValidId(id)){
        errors.push(mkError("invalid_id", path,
          label + " ID 格式非法: " + JSON.stringify(id)));
        return;
      }
      if(hasOwn(seen, id)){
        errors.push(mkError("duplicate_id", path,
          "重复的 " + label + " ID " + id + "（首次出现于 " + seen[id] + "）"));
        return;
      }
      seen[id] = path;
    }

    registerId(s.story_id, "story_id", "Story");
    for(var i = 0; i < s.arcs.length; i++){
      registerId(s.arcs[i].arc_id, "arcs[" + i + "].arc_id", "Arc");
    }
    for(var j = 0; j < s.chapters.length; j++){
      registerId(s.chapters[j].chapter_id, "chapters[" + j + "].chapter_id", "Chapter");
    }
    for(var k = 0; k < s.scenes.length; k++){
      registerId(s.scenes[k].scene_id, "scenes[" + k + "].scene_id", "Scene");
    }
    for(var m = 0; m < s.anchors.length; m++){
      registerId(s.anchors[m].event_id, "anchors[" + m + "].event_id", "Anchor");
    }

    if(!MODES[s.mode]){
      errors.push(mkError("invalid_mode", "mode",
        "Story mode 非法: " + JSON.stringify(s.mode) + "（允许 restore/strict/rewrite/parallel）"));
    }

    var arcById = indexBy(s.arcs, "arc_id");
    var chapterByIdMap = indexBy(s.chapters, "chapter_id");
    var sceneByIdMap = indexBy(s.scenes, "scene_id");
    var anchorByIdMap = indexBy(s.anchors, "event_id");
    var anchorIndex = Object.create(null);
    for(var ai = 0; ai < s.anchors.length; ai++){
      var aid0 = s.anchors[ai].event_id;
      if(aid0 && !hasOwn(anchorIndex, aid0)) anchorIndex[aid0] = ai;
    }

    /* Arc 引用与归属 */
    var arcOwnerSeen = Object.create(null);
    for(var a = 0; a < s.arcs.length; a++){
      var arc = s.arcs[a];
      var arcLabel = arc.arc_id || ("arcs[" + a + "]");
      for(var ac = 0; ac < arc.chapter_ids.length; ac++){
        var cid = arc.chapter_ids[ac];
        var pArc = "arcs[" + a + "].chapter_ids[" + ac + "]";
        if(refProblem(cid, pArc, "Arc " + arcLabel, errors)) continue;
        var chRef = chapterByIdMap[cid];
        if(!chRef){
          errors.push(mkError("unknown_arc_chapter", pArc,
            "Arc " + arcLabel + " 引用了不存在的章节 " + cid));
          continue;
        }
        if(chRef.arc_id && chRef.arc_id !== arc.arc_id){
          errors.push(mkError("arc_chapter_mismatch", pArc,
            "章节 " + cid + " 的 arc_id=" + chRef.arc_id + " 与 Arc " + arcLabel + " 不一致"));
        }
        if(hasOwn(arcOwnerSeen, cid) && arcOwnerSeen[cid] !== arc.arc_id){
          errors.push(mkError("arc_chapter_mismatch", pArc,
            "章节 " + cid + " 同时被 Arc " + arcOwnerSeen[cid] + " 与 Arc " + arcLabel + " 引用"));
        } else {
          arcOwnerSeen[cid] = arc.arc_id;
        }
      }
    }

    var requiredSet = Object.create(null);

    /* Chapter 引用与必选/可选锚点关系 */
    for(var c = 0; c < s.chapters.length; c++){
      var ch = s.chapters[c];
      var cLabel = ch.chapter_id || ("chapters[" + c + "]");
      for(var cm = 0; cm < CHAPTER_META_STRINGS.length; cm++){
        var metaKey = CHAPTER_META_STRINGS[cm].key;
        if(!hasOwn(ch, metaKey)) continue;
        validateOptionalMetadataString(ch[metaKey],
          "chapters[" + c + "]." + metaKey,
          "章节 " + cLabel + " 的 " + metaKey, errors);
      }
      if(hasOwn(ch, "deadline_turns")){
        validateOptionalDeadlineTurns(ch.deadline_turns,
          "chapters[" + c + "].deadline_turns",
          "章节 " + cLabel + " 的 deadline_turns", errors);
      }
      if(ch.arc_id){
        var pArcId = "chapters[" + c + "].arc_id";
        if(!refProblem(ch.arc_id, pArcId, "章节 " + cLabel, errors)){
          var arcRef = arcById[ch.arc_id];
          if(!arcRef){
            errors.push(mkError("unknown_arc", pArcId,
              "章节 " + cLabel + " 引用了不存在的 Arc " + ch.arc_id));
          } else if(ch.chapter_id && arcRef.chapter_ids.indexOf(ch.chapter_id) < 0){
            errors.push(mkError("arc_chapter_mismatch", pArcId,
              "章节 " + cLabel + " 的 arc_id=" + ch.arc_id + "，但该 Arc 的 chapter_ids 不含此章节"));
          }
        }
      }
      for(var scn = 0; scn < ch.scene_ids.length; scn++){
        var sid = ch.scene_ids[scn];
        var pScene = "chapters[" + c + "].scene_ids[" + scn + "]";
        if(refProblem(sid, pScene, "章节 " + cLabel, errors)) continue;
        var scRef = sceneByIdMap[sid];
        if(!scRef){
          errors.push(mkError("unknown_scene", pScene,
            "章节 " + cLabel + " 引用了不存在的 Scene " + sid));
          continue;
        }
        if(scRef.chapter_id !== ch.chapter_id){
          errors.push(mkError("scene_chapter_mismatch", pScene,
            "Scene " + sid + " 的 chapter_id=" + (scRef.chapter_id || "(空)")
            + " 与章节 " + cLabel + " 不一致"));
        }
      }
      for(var req = 0; req < ch.required_anchor_ids.length; req++){
        var raid = ch.required_anchor_ids[req];
        var pReq = "chapters[" + c + "].required_anchor_ids[" + req + "]";
        if(refProblem(raid, pReq, "章节 " + cLabel, errors)) continue;
        var ra = anchorByIdMap[raid];
        if(!ra){
          errors.push(mkError("unknown_required_anchor", pReq,
            "章节 " + cLabel + " 的 required_anchor_ids 引用了不存在的 Anchor " + raid));
          continue;
        }
        requiredSet[raid] = 1;
        if(ra.chapter_id && ra.chapter_id !== ch.chapter_id){
          errors.push(mkError("anchor_chapter_mismatch", pReq,
            "Anchor " + raid + " 属于章节 " + ra.chapter_id
            + "，却被章节 " + cLabel + " 的 required_anchor_ids 引用"));
        }
        if(ra.type === "variable"){
          errors.push(mkError("variable_in_required", pReq,
            "variable 锚点 " + raid + " 不能出现在章节 " + cLabel + " 的 required_anchor_ids"));
        }
        if(ra.type === "optional"){
          errors.push(mkError("optional_in_required", pReq,
            "optional 锚点 " + raid + " 不能出现在章节 " + cLabel + " 的 required_anchor_ids"));
        }
      }
      for(var opt = 0; opt < ch.optional_anchor_ids.length; opt++){
        var oaid = ch.optional_anchor_ids[opt];
        var pOpt = "chapters[" + c + "].optional_anchor_ids[" + opt + "]";
        if(refProblem(oaid, pOpt, "章节 " + cLabel, errors)) continue;
        var oa = anchorByIdMap[oaid];
        if(!oa){
          errors.push(mkError("unknown_optional_anchor", pOpt,
            "章节 " + cLabel + " 的 optional_anchor_ids 引用了不存在的 Anchor " + oaid));
          continue;
        }
        if(oa.chapter_id && oa.chapter_id !== ch.chapter_id){
          errors.push(mkError("anchor_chapter_mismatch", pOpt,
            "Anchor " + oaid + " 属于章节 " + oa.chapter_id
            + "，却被章节 " + cLabel + " 的 optional_anchor_ids 引用"));
        }
      }
    }

    /* Scene 引用与所属章节 */
    for(var sIdx = 0; sIdx < s.scenes.length; sIdx++){
      var sc = s.scenes[sIdx];
      var sLabel = sc.scene_id || ("scenes[" + sIdx + "]");
      if(sc.chapter_id){
        var pScCh = "scenes[" + sIdx + "].chapter_id";
        if(!refProblem(sc.chapter_id, pScCh, "Scene " + sLabel, errors)){
          if(!chapterByIdMap[sc.chapter_id]){
            errors.push(mkError("unknown_chapter", pScCh,
              "Scene " + sLabel + " 引用了不存在的章节 " + sc.chapter_id));
          }
        }
      }
      for(var sa = 0; sa < sc.anchor_ids.length; sa++){
        var said = sc.anchor_ids[sa];
        var pSa = "scenes[" + sIdx + "].anchor_ids[" + sa + "]";
        if(refProblem(said, pSa, "Scene " + sLabel, errors)) continue;
        var saa = anchorByIdMap[said];
        if(!saa){
          errors.push(mkError("unknown_anchor", pSa,
            "Scene " + sLabel + " 引用了不存在的 Anchor " + said));
          continue;
        }
        if(saa.chapter_id && sc.chapter_id && saa.chapter_id !== sc.chapter_id){
          errors.push(mkError("anchor_chapter_mismatch", pSa,
            "Anchor " + said + " 属于章节 " + saa.chapter_id
            + "，却被章节 " + sc.chapter_id + " 的 Scene " + sLabel + " 引用"));
        }
      }
    }

    /* Anchor 属性、类型约束与前置引用 */
    for(var an = 0; an < s.anchors.length; an++){
      var anchor = s.anchors[an];
      var aLabel = anchor.event_id || ("anchors[" + an + "]");
      var pBase = "anchors[" + an + "]";
      if(anchor.chapter_id){
        var pACh = pBase + ".chapter_id";
        if(!refProblem(anchor.chapter_id, pACh, "Anchor " + aLabel, errors)){
          if(!chapterByIdMap[anchor.chapter_id]){
            errors.push(mkError("unknown_chapter", pACh,
              "Anchor " + aLabel + " 引用了不存在的章节 " + anchor.chapter_id));
          }
        }
      }
      var type = anchor.type;
      if(!type || !ANCHOR_TYPES[type]){
        errors.push(mkError("invalid_anchor_type", pBase + ".type",
          "Anchor " + aLabel + " 的 type 非法: " + JSON.stringify(type)));
      }
      if(type === "fixed" && anchor.required !== true){
        errors.push(mkError("fixed_required_false", pBase + ".required",
          "fixed 锚点 " + aLabel + " 必须 required=true"));
      }
      if(type === "mandatory_participation" && anchor.required !== true){
        errors.push(mkError("mandatory_required_false", pBase + ".required",
          "mandatory_participation 锚点 " + aLabel + " 必须 required=true"));
      }
      if(type === "optional" && anchor.required === true){
        errors.push(mkError("optional_required_true", pBase + ".required",
          "optional 锚点 " + aLabel + " 不能 required=true"));
      }
      if(type === "mandatory_participation"){
        var roles = anchor.required_player_roles;
        var hasRole = false;
        if(Array.isArray(roles)){
          for(var rI = 0; rI < roles.length; rI++){
            if(typeof roles[rI] === "string" && roles[rI].trim()){ hasRole = true; break; }
          }
        }
        if(!hasRole){
          errors.push(mkError("missing_required_player_roles", pBase + ".required_player_roles",
            "mandatory_participation 锚点 " + aLabel + " 必须有非空 required_player_roles"));
        }
      }
      var isRequired = anchor.required === true || hasOwn(requiredSet, aLabel);
      var predOk = hasCompletionPredicate(anchor.completion_predicate);
      if(type === "mandatory_participation"){
        if(!predOk){
          errors.push(mkError("missing_completion_predicate", pBase + ".completion_predicate",
            "mandatory_participation 锚点 " + aLabel + " 缺少非空 completion_predicate"));
        }
      } else if(isRequired && !predOk){
        errors.push(mkError("missing_completion_predicate", pBase + ".completion_predicate",
          "required 锚点 " + aLabel + " 缺少非空 completion_predicate"));
      }
      for(var pr = 0; pr < anchor.predecessors.length; pr++){
        var pid = anchor.predecessors[pr];
        var pPred = pBase + ".predecessors[" + pr + "]";
        if(!isValidId(pid)){
          errors.push(mkError("invalid_reference", pPred,
            "Anchor " + aLabel + " 的前置引用非法 ID: " + JSON.stringify(pid)));
          continue;
        }
        if(pid === aLabel){
          errors.push(mkError("self_predecessor", pPred,
            "Anchor " + aLabel + " 的前置不能指向自身 " + pid));
          continue;
        }
        if(!hasOwn(anchorByIdMap, pid)){
          errors.push(mkError("unknown_predecessor", pPred,
            "Anchor " + aLabel + " 引用了不存在的前置 " + pid));
          continue;
        }
        if(isRequired && anchorByIdMap[pid].type === "optional"){
          errors.push(mkError("optional_blocks_required", pPred,
            "required 锚点 " + aLabel + " 依赖 optional 锚点 " + pid
            + "，可选事件不能阻塞主线"));
        }
      }
    }

    /* 前置依赖图：检测环（跨章节依赖允许） */
    var color = Object.create(null);
    var stack = [];
    var reported = Object.create(null);
    function visit(id){
      color[id] = 1;
      stack.push(id);
      var cur = anchorByIdMap[id];
      var preds = cur && Array.isArray(cur.predecessors) ? cur.predecessors : [];
      for(var x = 0; x < preds.length; x++){
        var pid = preds[x];
        if(pid === id || !isValidId(pid) || !hasOwn(anchorByIdMap, pid)) continue;
        if(!color[pid]){
          visit(pid);
        } else if(color[pid] === 1){
          var at = stack.indexOf(pid);
          if(at >= 0){
            var cycle = stack.slice(at);
            var sorted = cycle.slice().sort();
            var key = sorted.join("|");
            if(!hasOwn(reported, key)){
              reported[key] = 1;
              var first = cycle[0];
              var idx = hasOwn(anchorIndex, first) ? anchorIndex[first] : 0;
              errors.push(mkError("dependency_cycle", "anchors[" + idx + "].predecessors",
                "前置依赖存在环: " + cycle.concat(pid).join(" -> ")
                + "（涉及 " + sorted.join(", ") + "）"));
            }
          }
        }
      }
      color[id] = 2;
      stack.pop();
    }
    for(var da = 0; da < s.anchors.length; da++){
      var did = s.anchors[da].event_id;
      if(isValidId(did) && !hasOwn(color, did)) visit(did);
    }

    /* 章节 order / checkpoint / goal_checks */
    var orderSeen = Object.create(null);
    for(var oc = 0; oc < s.chapters.length; oc++){
      var och = s.chapters[oc];
      var ocLabel = och.chapter_id || ("chapters[" + oc + "]");
      if(och.order !== undefined && och.order !== null && och.order !== ""){
        var orderKey = String(och.order);
        if(hasOwn(orderSeen, orderKey)){
          errors.push(mkError("duplicate_order", "chapters[" + oc + "].order",
            "章节 " + ocLabel + " 的 order=" + orderKey
            + " 与章节 " + orderSeen[orderKey] + " 重复"));
        } else {
          orderSeen[orderKey] = ocLabel;
        }
      }
      if(typeof och.checkpoint !== "string" || !och.checkpoint.trim()){
        warnings.push(mkError("missing_checkpoint", "chapters[" + oc + "].checkpoint",
          "章节 " + ocLabel + " 缺少 checkpoint"));
      }
      validateGoalChecks(och, oc, ocLabel, errors);
    }

    return { ok: errors.length === 0, errors: errors, warnings: warnings };
  } catch(e){
    errors.push(mkError("internal_error", "story",
      "validateStory 内部错误: " + (e && e.message ? e.message : "unknown")));
    return { ok: false, errors: errors, warnings: warnings };
  }
}

/* ---------- query helpers ---------- */

function chapterById(story, id){
  try {
    var s = normalizeStory(story);
    for(var i = 0; i < s.chapters.length; i++){
      if(s.chapters[i].chapter_id === id) return s.chapters[i];
    }
    return null;
  } catch(e){
    return null;
  }
}

function anchorById(story, id){
  try {
    var s = normalizeStory(story);
    for(var i = 0; i < s.anchors.length; i++){
      if(s.anchors[i].event_id === id) return s.anchors[i];
    }
    return null;
  } catch(e){
    return null;
  }
}

function resolveRequiredAnchors(s, chapterId){
  var ch = null;
  for(var i = 0; i < s.chapters.length; i++){
    if(s.chapters[i].chapter_id === chapterId){ ch = s.chapters[i]; break; }
  }
  if(!ch) return [];
  var map = Object.create(null);
  for(var j = 0; j < s.anchors.length; j++){
    var aid = s.anchors[j].event_id;
    if(aid && !hasOwn(map, aid)) map[aid] = s.anchors[j];
  }
  var out = [], seen = Object.create(null);
  for(var k = 0; k < ch.required_anchor_ids.length; k++){
    var id = ch.required_anchor_ids[k];
    if(!id || hasOwn(seen, id)) continue;
    seen[id] = 1;
    if(hasOwn(map, id)) out.push(map[id]);
  }
  return out;
}

function chapterRequiredAnchors(story, chapterId){
  try {
    return resolveRequiredAnchors(normalizeStory(story), chapterId);
  } catch(e){
    return [];
  }
}

/* ---------- completion evidence ---------- */

function truthyFlag(v){
  if(v === false || v === 0 || v === "" || v === null || v === undefined) return false;
  if(typeof v === "string"){
    var s = v.trim().toLowerCase();
    if(s === "false" || s === "0" || s === "no" || s === "none") return false;
  }
  return true;
}
function isNegativeEvidence(v){
  if(v === false || v === 0 || v === "" || v === null || v === undefined) return true;
  if(typeof v === "number") return v <= 0;
  if(Array.isArray(v)) return v.length === 0;
  if(!isObj(v)) return false;
  if(hasOwn(v, "contributed") && !truthyFlag(getOwn(v, "contributed"))) return true;
  if(hasOwn(v, "player") && !truthyFlag(getOwn(v, "player"))) return true;
  if(hasOwn(v, "real") && !truthyFlag(getOwn(v, "real"))) return true;
  if(hasOwn(v, "verified") && !truthyFlag(getOwn(v, "verified"))) return true;
  if(hasOwn(v, "byPlayer") && !truthyFlag(getOwn(v, "byPlayer"))) return true;
  if(hasOwn(v, "by_player") && !truthyFlag(getOwn(v, "by_player"))) return true;
  if(hasOwn(v, "completed") && !truthyFlag(getOwn(v, "completed"))) return true;
  if(hasOwn(v, "done") && !truthyFlag(getOwn(v, "done"))) return true;
  if(hasOwn(v, "ok") && !truthyFlag(getOwn(v, "ok"))) return true;
  if(hasOwn(v, "count") && !(Number(getOwn(v, "count")) > 0)) return true;
  if(hasOwn(v, "evidence")){
    var ev2 = getOwn(v, "evidence");
    if(ev2 === false || ev2 === null || ev2 === "" || (Array.isArray(ev2) && ev2.length === 0)){
      return true;
    }
  }
  return false;
}
function isPositiveCompletionValue(v){
  if(v === false || v === 0 || v === "" || v === null || v === undefined) return false;
  if(typeof v === "number") return v > 0;
  if(Array.isArray(v)) return v.length > 0;
  if(isObj(v)) return !isNegativeEvidence(v);
  return true;
}
function addCompletedValue(v, out){
  if(v === null || v === undefined) return;
  if(Array.isArray(v)){
    for(var i = 0; i < v.length; i++){
      var item = v[i];
      if(typeof item === "string" || typeof item === "number"){
        var s = idStr(item);
        if(s) out[s] = true;
      } else if(isObj(item)){
        var id = idStr(pick(item, ["event_id", "eventId", "anchor_id", "anchorId", "id"]));
        if(id && isPositiveCompletionValue(item)) out[id] = true;
      }
    }
    return;
  }
  if(typeof v === "string" || typeof v === "number"){
    var s2 = idStr(v);
    if(s2) out[s2] = true;
    return;
  }
  if(isObj(v)){
    if(isNegativeEvidence(v)) return;
    var keys;
    try { keys = Object.keys(v); }
    catch(e){ return; }
    for(var k = 0; k < keys.length; k++){
      var key = keys[k];
      if(DANGEROUS[key]) continue;
      if(isPositiveCompletionValue(getOwn(v, key))) out[key] = true;
    }
  }
}
function collectCompleted(state){
  var out = Object.create(null);
  var keys = [
    "completedEvents", "completed_events",
    "completedAnchorIds", "completed_anchor_ids",
    "anchorsCompleted", "anchors_completed",
    "completedAnchors", "completed_anchors"
  ];
  for(var i = 0; i < keys.length; i++){
    if(hasOwn(state, keys[i])) addCompletedValue(getOwn(state, keys[i]), out);
  }
  return out;
}
function collectContributionValue(v, tokens, depth){
  if(depth > 10 || v === null || v === undefined) return;
  if(typeof v === "string"){
    var s = v.trim();
    if(s) tokens[s] = true;
    return;
  }
  if(typeof v === "number" || typeof v === "boolean") return;
  if(Array.isArray(v)){
    for(var i = 0; i < v.length; i++) collectContributionValue(v[i], tokens, depth + 1);
    return;
  }
  if(!isObj(v) || isNegativeEvidence(v)) return;

  var idKeys = ["event_id", "eventId", "anchor_id", "anchorId", "event", "id"];
  for(var ik = 0; ik < idKeys.length; ik++){
    if(!hasOwn(v, idKeys[ik])) continue;
    var idv = idStr(getOwn(v, idKeys[ik]));
    if(idv) tokens[idv] = true;
  }
  var roleKeys = ["role", "roles", "player_role", "playerRole"];
  for(var rk = 0; rk < roleKeys.length; rk++){
    if(!hasOwn(v, roleKeys[rk])) continue;
    var rv = getOwn(v, roleKeys[rk]);
    if(typeof rv === "string"){
      var rs = rv.trim();
      if(rs) tokens[rs] = true;
    } else if(Array.isArray(rv) || isObj(rv)){
      collectContributionValue(rv, tokens, depth + 1);
    }
  }

  var meta = Object.create(null);
  var allMeta = [
    "event_id", "eventId", "anchor_id", "anchorId", "event", "id",
    "role", "roles", "player_role", "playerRole",
    "contributed", "player", "real", "verified", "byPlayer", "by_player",
    "count", "evidence", "source", "ts", "turn_id", "turnId", "ok",
    "note", "label", "text", "reason"
  ];
  for(var mi = 0; mi < allMeta.length; mi++) meta[allMeta[mi]] = 1;
  var keys;
  try { keys = Object.keys(v); }
  catch(e){ return; }
  for(var k = 0; k < keys.length; k++){
    var key = keys[k];
    if(DANGEROUS[key] || meta[key]) continue;
    var val = getOwn(v, key);
    if(val === false || val === 0 || val === "" || val === null || val === undefined) continue;
    if(typeof val === "string"){
      tokens[key] = true;
      var sv = val.trim();
      if(sv) tokens[sv] = true;
    } else if(typeof val === "number" || typeof val === "boolean"){
      tokens[key] = true;
    } else if(Array.isArray(val) || isObj(val)){
      if(!isNegativeEvidence(val)){
        tokens[key] = true;
        collectContributionValue(val, tokens, depth + 1);
      }
    }
  }
}
function collectContributions(state){
  var tokens = Object.create(null);
  var keys = ["playerContributions", "player_contributions", "playerContribution", "player_contribution"];
  for(var i = 0; i < keys.length; i++){
    if(hasOwn(state, keys[i])) collectContributionValue(getOwn(state, keys[i]), tokens, 0);
  }
  return tokens;
}
function hasPlayerContribution(anchor, tokens){
  if(!anchor) return false;
  var id = anchor.event_id;
  if(id && hasOwn(tokens, id)) return true;
  var roles = Array.isArray(anchor.required_player_roles) ? anchor.required_player_roles : [];
  for(var i = 0; i < roles.length; i++){
    var r = str(roles[i]).trim();
    if(r && hasOwn(tokens, r)) return true;
  }
  return false;
}

function chapterCompletion(story, chapterId, state){
  try {
    var s = normalizeStory(story);
    var required = resolveRequiredAnchors(s, chapterId);
    var chFound = false;
    for(var i = 0; i < s.chapters.length; i++){
      if(s.chapters[i].chapter_id === chapterId){ chFound = true; break; }
    }
    if(!chFound){
      return { complete: false, missing: [], reasons: ["unknown chapter: " + str(chapterId)] };
    }
    var st = isObj(state) ? state : {};
    var completed = collectCompleted(st);
    var tokens = collectContributions(st);
    var missing = [], reasons = [], seenMissing = Object.create(null);
    function markMissing(id, reason){
      if(id && !hasOwn(seenMissing, id)){
        seenMissing[id] = 1;
        missing.push(id);
      }
      if(reason) reasons.push(reason);
    }
    for(var a = 0; a < required.length; a++){
      var anchor = required[a];
      if(!isObj(anchor)) continue;
      var id = anchor.event_id || "";
      if(!id || !hasOwn(completed, id)){
        markMissing(id, "required anchor not completed: " + (id || "(missing id)"));
        continue;
      }
      if(isMandatoryType(anchor.type) && !hasPlayerContribution(anchor, tokens)){
        markMissing(id, "mandatory anchor lacks player contribution: " + id);
      }
    }
    return { complete: missing.length === 0, missing: missing, reasons: reasons };
  } catch(e){
    return { complete: false, missing: [], reasons: ["internal error"] };
  }
}

var api = {
  VERSION: VERSION,
  normalizeStory: normalizeStory,
  validateStory: validateStory,
  chapterById: chapterById,
  anchorById: anchorById,
  chapterRequiredAnchors: chapterRequiredAnchors,
  chapterCompletion: chapterCompletion
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof globalThis !== "undefined") globalThis.RP_STORY = api;
if(root) root.RP_STORY = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
