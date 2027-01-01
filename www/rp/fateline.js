/* RP_FATELINE — 命运线目标层纯模块（P0 WP1/WP5）：目标卡/变量/Steer/HUD 文本。
 * 只做目标层视图与轻量元数据：不保存章节状态真相，不调用模型，不访问网络。
 * 存储键：有 scope 用 nd_fateline_<runId>_<scopeId>，无 scope 保留 nd_fateline_<runId>
 * （所有 localStorage 读写均 try/catch，Node 可导入）。 */
(function(root){
"use strict";

var STORAGE_PREFIX = "nd_fateline_";
var VAR_MIN = 0, VAR_MAX = 3;
var HISTORY_MAX = 20;
var DANGEROUS_KEYS = { "__proto__": 1, "constructor": 1, "prototype": 1 };

var PILOT_ID = "distill_pkg_my43x5m2_bqf0";
var PILOT_NORTH_STAR = "天亮前弄清 87 万旧账，把珺珺安全带回来";

var PILOT_TEMPLATE = {
  runId: PILOT_ID,
  storyId: PILOT_ID,
  title: "爱与家庭",
  mode: "restore",
  northStar: PILOT_NORTH_STAR,
  chapters: [
    {
      id: "ch-1",
      chapterId: "ch-1",
      order: 1,
      title: "验纸",
      objective: "拿到老季的底册，或确认老季肯当面验纸",
      vars: { ledger: 0, address: 0, tongye_out: 0, gua_safe: 0 },
      checks: {
        mode: "any",
        items: [
          { key: "ledger", op: "gte", value: 1 },
          { key: "address", op: "gte", value: 1 }
        ]
      },
      cost: "童叶不能同行；江柏必须选谁留下看珺珺",
      opponent: "老方 / 老季的沉默 / 童叶",
      deadline: "天亮前",
      deadlineTurns: 12,
      endHook: "底册缺页，地址指向城南",
      nextQuestion: "谁去城南，谁留下"
    },
    {
      id: "ch-2",
      chapterId: "ch-2",
      order: 2,
      title: "对账",
      objective: "87 万的来路与签字人被证实",
      vars: { truth: 0, signer: 0, ledger: 0 },
      checks: {
        mode: "any",
        items: [
          {
            all: [
              { key: "truth", op: "gte", value: 2 },
              { key: "signer", op: "gte", value: 1 }
            ]
          },
          { key: "ledger", op: "gte", value: 2 }
        ]
      },
      cost: "石望舒或童叶其中一个失去对局面的控制",
      opponent: "童叶 / 老方 / 背后签字人",
      deadlineTurns: 14,
      endHook: "签字人反咬，旧账升级",
      nextQuestion: "谁背锅，公开多少"
    },
    {
      id: "ch-3",
      chapterId: "ch-3",
      order: 3,
      title: "收束",
      objective: "旧账定性、珺珺安全；三人关系不可逆地重组",
      vars: { ledger_resolved: 0, gua_safe: 0 },
      checks: {
        mode: "all",
        items: [
          { key: "ledger_resolved", op: "gte", value: 1 },
          { key: "gua_safe", op: "gte", value: 1 }
        ]
      },
      cost: "至少一个人离开 / 背责 / 失去信任",
      opponent: "最后期限 / 旧账本身",
      deadlineTurns: 16,
      endHook: "结局钩子",
      nextQuestion: "下一段留白"
    }
  ]
};

var BUILTIN_LINES = {};
BUILTIN_LINES[PILOT_ID] = PILOT_TEMPLATE;

/* ---------- 通用工具 ---------- */
function hasOwn(o, k){
  try { return Object.prototype.hasOwnProperty.call(o, k); } catch(e){ return false; }
}
function isObj(v){
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function cloneValue(v, depth){
  if(v == null) return v;
  if(typeof v === "number") return isFinite(v) ? v : 0;
  if(typeof v === "string" || typeof v === "boolean") return v;
  if(depth <= 0) return "";
  if(Array.isArray(v)){
    var arr = [];
    for(var i = 0; i < v.length && i < 200; i++) arr.push(cloneValue(v[i], depth - 1));
    return arr;
  }
  if(isObj(v)){
    var o = {}, keys;
    try { keys = Object.keys(v); } catch(e){ keys = []; }
    for(var j = 0; j < keys.length && j < 200; j++){
      var k = keys[j];
      if(DANGEROUS_KEYS[k]) continue;
      try { o[k] = cloneValue(v[k], depth - 1); } catch(e){}
    }
    return o;
  }
  return "";
}
function num(v){
  var n = (typeof v === "number") ? v : Number(v);
  return isFinite(n) ? n : 0;
}
function clampVar(v){
  var n = num(v);
  if(n < VAR_MIN) return VAR_MIN;
  if(n > VAR_MAX) return VAR_MAX;
  return n;
}
function intNum(v){
  var n = Math.floor(num(v));
  return n < 0 ? 0 : n;
}
function textOf(v){
  if(v == null) return "";
  try { return String(v); } catch(e){ return ""; }
}
function cleanText(v){
  return textOf(v).replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/g, " ").trim();
}
function safeKey(v){
  var s = cleanText(v);
  if(!s || s.length > 80 || DANGEROUS_KEYS[s]) return "";
  return s;
}
function cleanScopeId(v){
  var s = cleanText(v);
  if(s.length > 120) s = s.slice(0, 120);
  return s;
}
function scopeKeyPart(v){
  var s = cleanScopeId(v);
  if(!s) return "";
  s = s.replace(/[^A-Za-z0-9_.-]/g, "_");
  if(s.length > 64) s = s.slice(0, 64);
  return s;
}
function boolOf(v){
  if(v === true) return true;
  if(typeof v === "number") return v === 1;
  if(typeof v === "string"){
    var s = cleanText(v).toLowerCase();
    return s === "true" || s === "1";
  }
  return false;
}

/* 转义：浏览器优先用全局 escH()，独立加载时回退同款全实体转义。 */
function fallbackEscape(s){
  return textOf(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
function escOut(s){
  try {
    if(typeof escH === "function") return escH(s);
  } catch(e){}
  return fallbackEscape(s);
}

/* ---------- 存储（全部 try/catch） ---------- */
function storageKey(runId, scopeId){
  var base = STORAGE_PREFIX + textOf(runId);
  var sp = scopeKeyPart(scopeId);
  return sp ? base + "_" + sp : base;
}
function keyOf(runId, scopeId){ return storageKey(runId, scopeId); }
function getLS(){
  try {
    if(typeof localStorage !== "undefined" && localStorage) return localStorage;
  } catch(e){}
  try {
    if(root && root.localStorage) return root.localStorage;
  } catch(e){}
  return null;
}
function lsGet(key){
  try {
    var ls = getLS();
    if(!ls || typeof ls.getItem !== "function") return null;
    var raw = ls.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch(e){ return null; }
}
function lsSet(key, val){
  try {
    var ls = getLS();
    if(!ls || typeof ls.setItem !== "function") return false;
    ls.setItem(key, JSON.stringify(val));
    return true;
  } catch(e){ return false; }
}
function lsDel(key){
  try {
    var ls = getLS();
    if(!ls || typeof ls.removeItem !== "function") return false;
    ls.removeItem(key);
    return true;
  } catch(e){ return false; }
}

/* ---------- 卡/行规范化 ---------- */
function normalizeChecks(raw){
  if(!raw) return null;
  if(Array.isArray(raw)){
    var arr = [], arrMode = "";
    try { arrMode = cleanText(raw.mode); } catch(e){}
    for(var i = 0; i < raw.length && i < 200; i++) arr.push(cloneValue(raw[i], 12));
    if(arrMode) return { mode: arrMode, items: arr };
    return { mode: "all", items: arr };
  }
  if(!isObj(raw)) return null;
  return cloneValue(raw, 12);
}

function normalizeChapter(raw, idx){
  if(!isObj(raw)) return null;
  var o = cloneValue(raw, 12);
  var id = cleanText(hasOwn(o, "id") ? o.id :
    (hasOwn(o, "chapterId") ? o.chapterId :
      (hasOwn(o, "chapter_id") ? o.chapter_id : "")));
  if(!id) id = "ch-" + (idx + 1);
  o.id = id;
  if(!hasOwn(o, "chapterId")) o.chapterId = id;
  if(!hasOwn(o, "title")) o.title = "";
  if(!hasOwn(o, "objective")) o.objective = "";
  if(!hasOwn(o, "vars")) o.vars = {};
  if(!hasOwn(o, "checks")){
    if(hasOwn(o, "goalChecks")) o.checks = o.goalChecks;
    else if(hasOwn(o, "goal_checks")) o.checks = o.goal_checks;
  }
  if(hasOwn(o, "checks")) o.checks = normalizeChecks(o.checks);
  if(!hasOwn(o, "deadlineTurns") && hasOwn(o, "deadline_turns")){
    o.deadlineTurns = o.deadline_turns;
  }
  /* 章节卡只是目标数据，不承载 chapter status 真相。 */
  try { delete o.status; } catch(e){ o.status = undefined; }
  return o;
}

function chapterIdOf(ch){
  if(!isObj(ch)) return "";
  return cleanText(hasOwn(ch, "id") ? ch.id :
    (hasOwn(ch, "chapterId") ? ch.chapterId :
      (hasOwn(ch, "chapter_id") ? ch.chapter_id : "")));
}

function checkKeysOf(checks, out){
  if(!checks || typeof checks !== "object") return;
  if(Array.isArray(checks)){
    for(var ai = 0; ai < checks.length && ai < 200; ai++) checkKeysOf(checks[ai], out);
    return;
  }
  var k = "";
  if(hasOwn(checks, "key")) k = safeKey(checks.key);
  else if(hasOwn(checks, "var")) k = safeKey(checks["var"]);
  if(k && !hasOwn(out, k)) out[k] = 0;
  var groupKeys = ["items", "any", "all", "and", "or", "conditions", "checks"];
  for(var gi = 0; gi < groupKeys.length; gi++){
    var gk = groupKeys[gi];
    if(hasOwn(checks, gk) && Array.isArray(checks[gk])){
      for(var j = 0; j < checks[gk].length && j < 200; j++) checkKeysOf(checks[gk][j], out);
    }
  }
}

function normalizeVarMap(raw){
  var out = {};
  if(!raw) return out;
  if(Array.isArray(raw)){
    for(var i = 0; i < raw.length && i < 200; i++){
      var ak = safeKey(raw[i]);
      if(ak) out[ak] = 0;
    }
    return out;
  }
  if(!isObj(raw)) return out;
  var keys;
  try { keys = Object.keys(raw); } catch(e){ keys = []; }
  for(var j = 0; j < keys.length && j < 200; j++){
    var k = safeKey(keys[j]);
    if(!k) continue;
    out[k] = clampVar(raw[keys[j]]);
  }
  return out;
}

function collectInitialVars(template, chapters){
  var vars = {};
  function addMap(map){
    if(!map) return;
    var keys;
    if(Array.isArray(map)){
      for(var i = 0; i < map.length && i < 200; i++){
        var ak = safeKey(map[i]);
        if(ak && !hasOwn(vars, ak)) vars[ak] = 0;
      }
    } else if(isObj(map)){
      try { keys = Object.keys(map); } catch(e){ keys = []; }
      for(var j = 0; j < keys.length && j < 200; j++){
        var k = safeKey(keys[j]);
        if(k && !hasOwn(vars, k)) vars[k] = clampVar(map[keys[j]]);
      }
    }
  }
  if(isObj(template)){
    if(hasOwn(template, "vars")) addMap(template.vars);
  }
  for(var c = 0; c < chapters.length; c++){
    var ch = chapters[c];
    if(!ch) continue;
    addMap(ch.vars);
    var probe = {};
    if(ch.checks) checkKeysOf(ch.checks, probe);
    var pkeys = Object.keys(probe);
    for(var p = 0; p < pkeys.length; p++){
      if(!hasOwn(vars, pkeys[p])) vars[pkeys[p]] = 0;
    }
  }
  return vars;
}

function normalizeLastSteer(raw){
  if(raw == null) return null;
  if(typeof raw === "string"){
    var s = cleanText(raw);
    if(!s) return null;
    return { text: s, missing: "", pacing: "", used: false };
  }
  if(!isObj(raw)) return null;
  var out = {
    text: textOf(hasOwn(raw, "text") ? raw.text : ""),
    missing: textOf(hasOwn(raw, "missing") ? raw.missing : ""),
    pacing: textOf(hasOwn(raw, "pacing") ? raw.pacing : ""),
    used: raw.used === true
  };
  return out;
}

function normalizeHistory(raw){
  var out = [];
  if(!Array.isArray(raw)) return out;
  var start = Math.max(0, raw.length - HISTORY_MAX);
  for(var i = start; i < raw.length; i++){
    if(!isObj(raw[i])) continue;
    var e = cloneValue(raw[i], 3);
    out.push(e);
  }
  return out;
}

function normalizeOutcome(raw){
  if(!isObj(raw)) return null;
  return cloneValue(raw, 3);
}

function normalizeLine(raw, fallbackRunId, fallbackScopeId){
  if(!isObj(raw)) return null;
  var rawChapters = raw.chapters;
  if(!Array.isArray(rawChapters) || !rawChapters.length) return null;
  var chapters = [];
  for(var i = 0; i < rawChapters.length && i < 200; i++){
    var ch = normalizeChapter(rawChapters[i], i);
    if(ch) chapters.push(ch);
  }
  if(!chapters.length) return null;
  var runId = cleanText(hasOwn(raw, "runId") ? raw.runId :
    (hasOwn(raw, "run_id") ? raw.run_id : textOf(fallbackRunId)));
  var storyId = cleanText(hasOwn(raw, "storyId") ? raw.storyId :
    (hasOwn(raw, "story_id") ? raw.story_id : runId));
  var northStar = textOf(hasOwn(raw, "northStar") ? raw.northStar :
    (hasOwn(raw, "north_star") ? raw.north_star : ""));
  var activeId = cleanText(hasOwn(raw, "activeChapterId") ? raw.activeChapterId :
    (hasOwn(raw, "active_chapter_id") ? raw.active_chapter_id : ""));
  if(!activeId || !chapters.some(function(c){ return chapterIdOf(c) === activeId; })){
    activeId = chapterIdOf(chapters[0]);
  }
  var vars = {};
  if(hasOwn(raw, "vars")){
    var rv = normalizeVarMap(raw.vars);
    var rvk = Object.keys(rv);
    for(var v = 0; v < rvk.length; v++) vars[rvk[v]] = rv[rvk[v]];
  }
  for(var ci = 0; ci < chapters.length; ci++){
    var defaults = normalizeVarMap(chapters[ci].vars);
    var dkeys = Object.keys(defaults);
    for(var d = 0; d < dkeys.length; d++){
      if(!hasOwn(vars, dkeys[d])) vars[dkeys[d]] = defaults[dkeys[d]];
    }
    var probe = {};
    if(chapters[ci].checks) checkKeysOf(chapters[ci].checks, probe);
    var pkeys = Object.keys(probe);
    for(var p = 0; p < pkeys.length; p++){
      if(!hasOwn(vars, pkeys[p])) vars[pkeys[p]] = 0;
    }
  }
  var vkeys = Object.keys(vars);
  for(var vi = 0; vi < vkeys.length; vi++) vars[vkeys[vi]] = clampVar(vars[vkeys[vi]]);
  var line = {
    v: 1,
    runId: runId,
    storyId: storyId,
    scopeId: cleanScopeId(hasOwn(raw, "scopeId") ? raw.scopeId :
      (hasOwn(raw, "scope_id") ? raw.scope_id : fallbackScopeId)),
    title: textOf(hasOwn(raw, "title") ? raw.title : ""),
    northStar: northStar,
    chapters: chapters,
    activeChapterId: activeId,
    vars: vars,
    stalled: intNum(raw.stalled),
    turn: intNum(raw.turn),
    chapterTurn: intNum(raw.chapterTurn),
    chapterStartTurn: intNum(hasOwn(raw, "chapterStartTurn") ? raw.chapterStartTurn : raw.turn),
    lastProgressTurn: intNum(hasOwn(raw, "lastProgressTurn") ? raw.lastProgressTurn : 0),
    lastSteer: normalizeLastSteer(hasOwn(raw, "lastSteer") ? raw.lastSteer :
      (hasOwn(raw, "last_steer") ? raw.last_steer : null)),
    history: normalizeHistory(raw.history),
    outcome: normalizeOutcome(raw.outcome),
    costPaid: boolOf(hasOwn(raw, "costPaid") ? raw.costPaid :
      (hasOwn(raw, "cost_paid") ? raw.cost_paid : false)),
    createdAt: num(hasOwn(raw, "createdAt") ? raw.createdAt : 0),
    updatedAt: num(hasOwn(raw, "updatedAt") ? raw.updatedAt : Date.now())
  };
  return line;
}

function resolveTemplate(runId, template){
  if(Array.isArray(template)) return { chapters: template };
  if(isObj(template)){
    if(Array.isArray(template.chapters)) return template;
    if(isObj(template.template) && Array.isArray(template.template.chapters)) return template.template;
  }
  var key = (typeof template === "string" && template) ? template : textOf(runId);
  return hasOwn(BUILTIN_LINES, key) ? BUILTIN_LINES[key] : null;
}

/* ---------- 生命周期 ---------- */
function create(runId, template, scopeId){
  runId = cleanText(runId);
  if(!runId) return null;
  scopeId = cleanScopeId(scopeId);
  var tpl = resolveTemplate(runId, template);
  if(!isObj(tpl) || !Array.isArray(tpl.chapters) || !tpl.chapters.length) return null;
  var chapters = [];
  for(var i = 0; i < tpl.chapters.length && i < 200; i++){
    var ch = normalizeChapter(tpl.chapters[i], i);
    if(ch) chapters.push(ch);
  }
  if(!chapters.length) return null;
  var vars = collectInitialVars(tpl, chapters);
  var now = Date.now();
  var firstId = chapterIdOf(chapters[0]);
  var templateActive = cleanText(hasOwn(tpl, "activeChapterId") ? tpl.activeChapterId :
    (hasOwn(tpl, "active_chapter_id") ? tpl.active_chapter_id : ""));
  if(templateActive && chapters.some(function(c){ return chapterIdOf(c) === templateActive; })){
    firstId = templateActive;
  }
  var line = {
    v: 1,
    runId: runId,
    storyId: cleanText(hasOwn(tpl, "storyId") ? tpl.storyId :
      (hasOwn(tpl, "story_id") ? tpl.story_id : runId)),
    scopeId: scopeId,
    title: textOf(hasOwn(tpl, "title") ? tpl.title : ""),
    northStar: textOf(hasOwn(tpl, "northStar") ? tpl.northStar :
      (hasOwn(tpl, "north_star") ? tpl.north_star : "")),
    chapters: chapters,
    activeChapterId: firstId,
    vars: vars,
    stalled: 0,
    turn: 0,
    chapterTurn: 0,
    chapterStartTurn: 0,
    lastProgressTurn: 0,
    lastSteer: null,
    history: [],
    outcome: null,
    costPaid: false,
    createdAt: now,
    updatedAt: now
  };
  save(line);
  return line;
}

function load(runId, scopeId){
  runId = cleanText(runId);
  if(!runId) return null;
  scopeId = cleanScopeId(scopeId);
  var raw = lsGet(keyOf(runId, scopeId));
  if(!raw) return null;
  var line = normalizeLine(raw, runId, scopeId);
  if(!line) return null;
  if(!line.runId) line.runId = runId;
  return line;
}

function save(line){
  if(!isObj(line)) return null;
  var runId = cleanText(hasOwn(line, "runId") ? line.runId :
    (hasOwn(line, "run_id") ? line.run_id : ""));
  if(!runId) return null;
  var scopeId = cleanScopeId(hasOwn(line, "scopeId") ? line.scopeId :
    (hasOwn(line, "scope_id") ? line.scope_id : ""));
  line.runId = runId;
  line.scopeId = scopeId;
  line.updatedAt = Date.now();
  lsSet(keyOf(runId, scopeId), line);
  return line;
}

function ensure(runId, scopeId, template){
  runId = cleanText(runId);
  if(!runId) return null;
  if(isObj(scopeId) || Array.isArray(scopeId)){
    template = scopeId;
    scopeId = "";
  }
  scopeId = cleanScopeId(scopeId);
  var existing = load(runId, scopeId);
  if(existing) return existing;
  return create(runId, template, scopeId);
}

function reset(runId, scopeId){
  runId = cleanText(runId);
  if(!runId) return false;
  scopeId = cleanScopeId(scopeId);
  lsDel(keyOf(runId, scopeId));
  return true;
}

/* ---------- 当前章 / 条件求值 ---------- */
function chapterIndex(line){
  if(!isObj(line) || !Array.isArray(line.chapters)) return -1;
  var id = cleanText(line.activeChapterId);
  if(!id) return line.chapters.length ? 0 : -1;
  for(var i = 0; i < line.chapters.length; i++){
    if(chapterIdOf(line.chapters[i]) === id) return i;
  }
  return -1;
}

function activeChapter(line){
  if(!isObj(line) || !Array.isArray(line.chapters)) return null;
  var idx = chapterIndex(line);
  if(idx < 0) return null;
  return line.chapters[idx] || null;
}

function opCheck(actual, op, target){
  var o = cleanText(op || "gte").toLowerCase();
  if(o === "gte" || o === ">=" || o === "min") return actual >= target;
  if(o === "gt" || o === ">") return actual > target;
  if(o === "lte" || o === "<=" || o === "max") return actual <= target;
  if(o === "lt" || o === "<") return actual < target;
  if(o === "eq" || o === "==" || o === "===") return actual === target;
  if(o === "ne" || o === "!=" || o === "!==") return actual !== target;
  return false;
}

function evalCond(cond, vars){
  if(cond == null) return false;
  if(Array.isArray(cond)){
    for(var ai = 0; ai < cond.length; ai++){
      if(!evalCond(cond[ai], vars)) return false;
    }
    return cond.length > 0;
  }
  if(!isObj(cond)) return false;
  if(Array.isArray(cond.all)){
    for(var i = 0; i < cond.all.length; i++){
      if(!evalCond(cond.all[i], vars)) return false;
    }
    return cond.all.length > 0;
  }
  if(Array.isArray(cond.and)){
    for(var j = 0; j < cond.and.length; j++){
      if(!evalCond(cond.and[j], vars)) return false;
    }
    return cond.and.length > 0;
  }
  if(Array.isArray(cond.any)){
    for(var k = 0; k < cond.any.length; k++){
      if(evalCond(cond.any[k], vars)) return true;
    }
    return false;
  }
  if(Array.isArray(cond.or)){
    for(var l = 0; l < cond.or.length; l++){
      if(evalCond(cond.or[l], vars)) return true;
    }
    return false;
  }
  var key = "";
  if(hasOwn(cond, "key")) key = safeKey(cond.key);
  else if(hasOwn(cond, "var")) key = safeKey(cond["var"]);
  else if(hasOwn(cond, "name")) key = safeKey(cond.name);
  if(!key) return false;
  var actual = hasOwn(vars, key) ? num(vars[key]) : num(cond["default"]);
  if(hasOwn(cond, "op") || hasOwn(cond, "value")){
    return opCheck(actual, hasOwn(cond, "op") ? cond.op : "gte", num(cond.value));
  }
  if(hasOwn(cond, "gte")) return actual >= num(cond.gte);
  if(hasOwn(cond, "gt")) return actual > num(cond.gt);
  if(hasOwn(cond, "lte")) return actual <= num(cond.lte);
  if(hasOwn(cond, "lt")) return actual < num(cond.lt);
  if(hasOwn(cond, "eq")) return actual === num(cond.eq);
  if(hasOwn(cond, "min")) return actual >= num(cond.min);
  if(hasOwn(cond, "max")) return actual <= num(cond.max);
  return actual >= 1;
}

function evalChecks(checks, vars){
  if(!checks) return false;
  vars = isObj(vars) ? vars : {};
  if(Array.isArray(checks)){
    var mode = "";
    try { mode = cleanText(checks.mode).toLowerCase(); } catch(e){}
    if(mode === "any"){
      for(var a = 0; a < checks.length; a++) if(evalCond(checks[a], vars)) return true;
      return false;
    }
    for(var b = 0; b < checks.length; b++) if(!evalCond(checks[b], vars)) return false;
    return checks.length > 0;
  }
  if(!isObj(checks)) return false;
  if(Array.isArray(checks.any)){
    for(var c = 0; c < checks.any.length; c++) if(evalCond(checks.any[c], vars)) return true;
    return false;
  }
  if(Array.isArray(checks.all)){
    for(var d = 0; d < checks.all.length; d++) if(!evalCond(checks.all[d], vars)) return false;
    return checks.all.length > 0;
  }
  var items = null;
  if(Array.isArray(checks.items)) items = checks.items;
  else if(Array.isArray(checks.conditions)) items = checks.conditions;
  else if(Array.isArray(checks.checks)) items = checks.checks;
  if(items){
    var cmode = cleanText(checks.mode || "").toLowerCase();
    if(cmode === "any"){
      for(var e = 0; e < items.length; e++) if(evalCond(items[e], vars)) return true;
      return false;
    }
    for(var f = 0; f < items.length; f++) if(!evalCond(items[f], vars)) return false;
    return items.length > 0;
  }
  return evalCond(checks, vars);
}

function evaluate(line){
  if(!isObj(line)) return false;
  var ch = activeChapter(line);
  if(!ch) return false;
  var checks = ch.checks;
  if(checks == null && hasOwn(ch, "goalChecks")) checks = ch.goalChecks;
  if(checks == null && hasOwn(ch, "goal_checks")) checks = ch.goal_checks;
  return evalChecks(checks, line.vars);
}

function isCostPaid(line){
  if(!isObj(line)) return false;
  return boolOf(line.costPaid);
}

function markCostPaid(line, bool){
  if(!isObj(line)) return line;
  var next = boolOf(bool);
  if(line.costPaid !== next){
    line.costPaid = next;
    line.updatedAt = Date.now();
  }
  return line;
}

/* ---------- 时间与进展 ---------- */
function deadlineExceeded(line){
  if(!isObj(line)) return false;
  var ch = activeChapter(line);
  if(!ch) return false;
  var limitRaw = hasOwn(ch, "deadlineTurns") ? ch.deadlineTurns : ch.deadline_turns;
  var limit = num(limitRaw);
  if(!(limit > 0)) return false;
  var chapterTurn = Math.max(0, num(line.chapterTurn));
  var totalTurn = Math.max(0, num(line.turn));
  var startTurn = Math.max(0, num(line.chapterStartTurn));
  var used = Math.max(chapterTurn, totalTurn > startTurn ? totalTurn - startTurn : 0);
  return used >= limit;
}

function applyDelta(line, delta, progressed){
  if(!isObj(line)) return line;
  if(!isObj(line.vars)) line.vars = {};
  var changed = false, positive = false;
  if(isObj(delta)){
    var source = (isObj(delta.vars) || Array.isArray(delta.vars)) ? delta.vars : delta;
    var keys;
    if(Array.isArray(source)){
      keys = source;
    } else {
      try { keys = Object.keys(source); } catch(e){ keys = []; }
    }
    for(var i = 0; i < keys.length && i < 200; i++){
      var rawK = keys[i];
      var k = safeKey(rawK);
      if(!k) continue;
      var dv = Array.isArray(source) ? 0 : source[rawK];
      if(typeof dv !== "number" || !isFinite(dv)) continue;
      var old = num(line.vars[k]);
      var next = clampVar(old + dv);
      line.vars[k] = next;
      if(next !== old){
        changed = true;
        if(dv > 0) positive = true;
      }
    }
  }
  var didProgress;
  if(typeof progressed === "boolean") didProgress = progressed;
  else if(progressed != null) didProgress = !!progressed;
  else didProgress = positive;
  line.turn = Math.max(0, Math.floor(num(line.turn))) + 1;
  line.chapterTurn = Math.max(0, Math.floor(num(line.chapterTurn))) + 1;
  if(didProgress){
    line.stalled = 0;
    line.lastSteer = null;
    line.lastProgressTurn = line.turn;
  } else {
    line.stalled = Math.max(0, Math.floor(num(line.stalled))) + 1;
  }
  line.updatedAt = Date.now();
  if(!line.outcome && deadlineExceeded(line) && !evaluate(line)){
    resolveChapter(line, "failed", "deadline");
  }
  return line;
}

/* ---------- Steer ---------- */
function hasPendingSteer(line){
  if(!isObj(line)) return false;
  var s = line.lastSteer;
  if(!s) return false;
  if(typeof s === "string") return cleanText(s).length > 0;
  if(typeof s !== "object") return false;
  if(s.used === true) return false;
  return textOf(s.text).length > 0 || textOf(s.missing).length > 0 || textOf(s.pacing).length > 0;
}

function needsSteer(line, n){
  if(!isObj(line)) return false;
  if(line.outcome) return false;
  if(hasPendingSteer(line)) return false;
  var threshold = (n == null) ? 3 : num(n);
  if(threshold <= 0) threshold = 3;
  return intNum(line.stalled) >= threshold;
}

function setSteer(line, obj){
  if(!isObj(line)) return line;
  if(obj == null) return line;
  var steer;
  if(typeof obj === "string"){
    steer = { text: cleanText(obj), missing: "", pacing: "", used: false };
  } else if(isObj(obj)){
    steer = {
      text: textOf(hasOwn(obj, "text") ? obj.text : ""),
      missing: textOf(hasOwn(obj, "missing") ? obj.missing : ""),
      pacing: textOf(hasOwn(obj, "pacing") ? obj.pacing : ""),
      used: false
    };
  } else {
    return line;
  }
  line.lastSteer = steer;
  line.updatedAt = Date.now();
  return line;
}

function consumeSteer(line){
  if(!isObj(line)) return line;
  var s = line.lastSteer;
  if(!s) return line;
  if(typeof s === "string") line.lastSteer = { text: s, missing: "", pacing: "", used: true };
  else if(isObj(s)) s.used = true;
  line.updatedAt = Date.now();
  return line;
}

/* ---------- 章节结算（只写 activeChapterId/history/outcome 元数据） ---------- */
function isFailureStatus(status){
  var s = cleanText(status).toLowerCase();
  if(!s) return false;
  if(s === "lost" || s === "失败" || s.indexOf("失败") >= 0) return true;
  return s.indexOf("fail") >= 0 || s.indexOf("expire") >= 0
    || s.indexOf("deadline") >= 0 || s.indexOf("timeout") >= 0;
}

function resolveChapter(line, status, note){
  if(!isObj(line)) return line;
  var ch = activeChapter(line);
  if(!ch) return line;
  var idx = chapterIndex(line);
  var st = cleanText(status) || "completed";
  var nt = note == null ? "" : textOf(note);
  var now = Date.now();
  var cid = chapterIdOf(ch) || cleanText(line.activeChapterId);
  var paid = isCostPaid(line);
  var entry = {
    chapterId: cid,
    title: textOf(hasOwn(ch, "title") ? ch.title : ""),
    status: st,
    note: nt,
    turn: Math.max(0, Math.floor(num(line.turn))),
    chapterTurn: Math.max(0, Math.floor(num(line.chapterTurn))),
    at: now
  };
  if(!Array.isArray(line.history)) line.history = [];
  line.history.push(entry);
  if(line.history.length > HISTORY_MAX) line.history = line.history.slice(-HISTORY_MAX);
  line.stalled = 0;
  line.lastSteer = null;
  line.updatedAt = now;
  if(isFailureStatus(st)){
    line.outcome = {
      status: st,
      chapterId: cid,
      note: nt,
      turn: entry.turn,
      chapterTurn: entry.chapterTurn,
      costPaid: paid,
      at: now
    };
    return line;
  }
  var chapters = Array.isArray(line.chapters) ? line.chapters : [];
  var next = chapters[idx + 1];
  if(next){
    line.activeChapterId = chapterIdOf(next);
    line.chapterTurn = 0;
    line.chapterStartTurn = Math.max(0, Math.floor(num(line.turn)));
    line.outcome = null;
    line.costPaid = false;
  } else {
    line.outcome = {
      status: st,
      chapterId: cid,
      note: nt,
      turn: entry.turn,
      chapterTurn: entry.chapterTurn,
      costPaid: paid,
      at: now
    };
  }
  return line;
}

/* ---------- HUD / prompt / 选项约束 ---------- */
function varsSummary(vars){
  if(!isObj(vars)) return "";
  var keys;
  try { keys = Object.keys(vars); } catch(e){ keys = []; }
  var parts = [];
  for(var i = 0; i < keys.length && i < 40; i++){
    var k = safeKey(keys[i]);
    if(!k) continue;
    parts.push(k + " " + clampVar(vars[keys[i]]));
  }
  return parts.join(" · ");
}

function hudHTML(line){
  if(!isObj(line)) return "";
  var ch = activeChapter(line);
  var chapters = Array.isArray(line.chapters) ? line.chapters : [];
  var idx = chapterIndex(line);
  var total = chapters.length;
  var html = '<div class="quest-journal fate-hud">';
  html += '<div class="qj-head"><b>Quest Journal</b> · 命运线</div>';
  html += '<div class="qj-north">North Star：' + escOut(textOf(line.northStar)) + '</div>';
  if(ch){
    html += '<div class="qj-chapter">第 ' + escOut(String(idx + 1)) + '/' + escOut(String(total))
      + ' 章 ' + escOut(textOf(ch.title)) + '</div>';
    html += '<div class="qj-objective">当前目标：' + escOut(textOf(ch.objective)) + '</div>';
    if(ch.cost != null && textOf(ch.cost)){
      html += '<div class="qj-cost">代价：' + escOut(textOf(ch.cost))
        + '（' + (isCostPaid(line) ? '已付' : '未付') + '）</div>';
    }
    var deadlineParts = [];
    if(textOf(ch.deadline)) deadlineParts.push(textOf(ch.deadline));
    if(ch.deadlineTurns != null){
      deadlineParts.push("限 " + textOf(ch.deadlineTurns) + " 回合");
    }
    if(deadlineParts.length){
      html += '<div class="qj-deadline">期限：' + escOut(deadlineParts.join(" / ")) + '</div>';
    }
    if(ch.opponent != null && textOf(ch.opponent)){
      html += '<div class="qj-opponent">阻力：' + escOut(textOf(ch.opponent)) + '</div>';
    }
  }
  var vs = varsSummary(line.vars);
  if(vs) html += '<div class="qj-vars">进度变量：' + escOut(vs) + '</div>';
  if(line.lastSteer && textOf(line.lastSteer.text)){
    var steerLabel = line.lastSteer.used === true ? "最近提示" : "待用提示";
    var steerHtml = escOut(textOf(line.lastSteer.text));
    if(textOf(line.lastSteer.missing)) steerHtml += '（缺：' + escOut(textOf(line.lastSteer.missing)) + '）';
    if(textOf(line.lastSteer.pacing)) steerHtml += ' · ' + escOut(textOf(line.lastSteer.pacing));
    html += '<div class="qj-steer">' + escOut(steerLabel) + '：' + steerHtml + '</div>';
  }
  if(Array.isArray(line.history) && line.history.length){
    var last = line.history[line.history.length - 1];
    if(isObj(last)){
      html += '<div class="qj-history">已了结：' + escOut(textOf(last.title || last.chapterId))
        + ' · ' + escOut(textOf(last.status)) + (textOf(last.note) ? ' · ' + escOut(textOf(last.note)) : '') + '</div>';
    }
  }
  if(isObj(line.outcome)){
    html += '<div class="qj-outcome">结局：' + escOut(textOf(line.outcome.status))
      + (textOf(line.outcome.note) ? ' · ' + escOut(textOf(line.outcome.note)) : '') + '</div>';
  }
  html += '</div>';
  return html;
}

function promptBlock(line){
  if(!isObj(line)) return "";
  var ch = activeChapter(line);
  if(!ch) return "";
  var out = [];
  out.push("【命运线 · 当前章节】");
  var heading = textOf(ch.id) + (textOf(ch.title) ? " " + textOf(ch.title) : "");
  out.push("章节：" + cleanText(heading));
  out.push("当前目标：" + cleanText(ch.objective));
  if(ch.cost != null && cleanText(ch.cost)) out.push("代价：" + cleanText(ch.cost));
  var deadlineBits = [];
  if(textOf(ch.deadline)) deadlineBits.push(cleanText(ch.deadline));
  if(ch.deadlineTurns != null) deadlineBits.push("限 " + cleanText(ch.deadlineTurns) + " 回合");
  if(deadlineBits.length) out.push("期限：" + deadlineBits.join(" / "));
  if(line.lastSteer && line.lastSteer.used !== true){
    var s = line.lastSteer;
    var steerLine = "最近提示（Steer）：" + cleanText(s.text);
    if(cleanText(s.missing)) steerLine += "；缺什么：" + cleanText(s.missing);
    if(cleanText(s.pacing)) steerLine += "；节奏：" + cleanText(s.pacing);
    out.push(steerLine);
  }
  if(evaluate(line) && !isCostPaid(line)){
    out.push("目标条件已满足，但代价尚未支付：" + cleanText(ch.cost));
  }
  return out.join("\n");
}

function objectiveOptionBlock(line){
  if(!isObj(line)) return "";
  var ch = activeChapter(line);
  if(!ch) return "";
  var out = [];
  out.push("【选项生成约束 · 目标+方法+代价】");
  out.push("当前目标：" + cleanText(ch.objective));
  if(ch.cost != null && cleanText(ch.cost)) out.push("代价：" + cleanText(ch.cost));
  out.push("每个选项必须同时写清：目标（想推进什么）+ 方法（具体怎么做）+ 代价（要付出或放弃什么）。");
  out.push("只给现阶段可尝试的行动，不剧透结果，不泄露后续章节计划，不替玩家做决定。");
  return out.join("\n");
}

var api = {
  BUILTIN_LINES: BUILTIN_LINES,
  STORAGE_PREFIX: STORAGE_PREFIX,
  storageKey: storageKey,
  keyOf: keyOf,
  create: create,
  load: load,
  save: save,
  ensure: ensure,
  reset: reset,
  activeChapter: activeChapter,
  evaluate: evaluate,
  deadlineExceeded: deadlineExceeded,
  isExpired: deadlineExceeded,
  applyDelta: applyDelta,
  needsSteer: needsSteer,
  setSteer: setSteer,
  consumeSteer: consumeSteer,
  resolveChapter: resolveChapter,
  isCostPaid: isCostPaid,
  markCostPaid: markCostPaid,
  hudHTML: hudHTML,
  promptBlock: promptBlock,
  objectiveOptionBlock: objectiveOptionBlock
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof globalThis !== "undefined") globalThis.RP_FATELINE = api;
if(root) root.RP_FATELINE = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
