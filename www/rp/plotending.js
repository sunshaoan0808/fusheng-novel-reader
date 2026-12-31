/* 原著线 · 分支事件重排 + 多结局结算纯模块（P2 第一阶段 / RP_PLOTENDING）
 *
 * 职责：
 *   1. rearrangeEvents：把分支失效/待重排事件按依赖顺序转成确定性重排计划；
 *   2. endingCandidates：基于当前世界状态产出 2–3 个非原著结局候选；
 *   3. settleEnding / loadSettledEnding：把所选结局记录保存在
 *      localStorage["nd_rp_plotending_v1::<runId>"]（只存结算记录，不写聊天历史）；
 *   4. endingPrompt：把已结算结局转成短中文提示，供后续导演/正文注入。
 *
 * 约束：零依赖、无 LLM、无网络、无 DOM；输入不抛、输出有上限；
 * 不写死书名/人物名；不修改入参；旧数据缺字段安全降级。
 */
(function(root){
"use strict";

var VERSION = 1;
var STORE_PREFIX = "nd_rp_plotending_v1::";
var DANGEROUS = { "__proto__": 1, "constructor": 1, "prototype": 1 };
var MAX_SCAN = 5000;
var MAX_LIST = 100;
var MAX_REARRANGE_DEFAULT = 8;
var MAX_REARRANGE_HARD = 30;
var MAX_CANDIDATES = 3;
var MAX_CANDIDATES_MIN = 2;
var MAX_EVENT_TITLE = 120;
var MAX_EVENT_INTENT = 240;
var MAX_REASON = 180;
var MAX_STAGE = 120;
var MAX_CANDIDATE_TITLE = 60;
var MAX_CANDIDATE_SUMMARY = 160;
var MAX_CANDIDATE_BASIS = 200;
var MAX_CANDIDATE_TONE = 24;
var MAX_ENDING_TITLE = 80;
var MAX_ENDING_SUMMARY = 200;
var MAX_ENDING_BASIS = 240;
var MAX_STAMP = 40;
var MAX_PROMPT = 280;
var VALID_STATUS = { canon: 1, at_risk: 1, invalidated: 1, replaced: 1, original: 1 };

function hasOwn(o, k){
  try { return Object.prototype.hasOwnProperty.call(o, k); } catch(e){ return false; }
}
function ownGet(o, k){
  try { return (o && typeof o === "object" && hasOwn(o, k)) ? o[k] : undefined; }
  catch(e){ return undefined; }
}
function isObj(v){
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function cleanStr(v){
  if(v == null) return "";
  var s;
  try { s = String(v); } catch(e){ return ""; }
  s = s.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
       .replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, "")
       .replace(/\s+/g, " ").trim();
  return s;
}
function clampLen(s, max){
  s = String(s == null ? "" : s);
  if(!(max > 0) || s.length <= max) return s;
  return max > 1 ? s.slice(0, max - 1) + "…" : s.slice(0, max);
}
/* 纯文本清洗：去脚本/样式/标签/尖括号/危险协议，保留标签内文字；截断到 max。 */
function safeText(v, max){
  var s = cleanStr(v);
  if(!s) return "";
  s = s.replace(/<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, " ")
       .replace(/<\s*style\b[^>]*>[\s\S]*?<\s*\/\s*style\s*>/gi, " ")
       .replace(/<\s*script\b[\s\S]*$/i, " ")
       .replace(/<[^>]*>/g, " ")
       .replace(/[<>]/g, "")
       .replace(/\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s]+)/gi, " ")
       .replace(/javascript\s*:/gi, "");
  s = cleanStr(s);
  return clampLen(s, max);
}
function safeId(v){
  if(typeof v !== "string" && typeof v !== "number") return "";
  var s = cleanStr(v);
  if(s.length > 120) s = s.slice(0, 120);
  if(/[<>]/.test(s)) return "";
  if(!s || DANGEROUS[s]) return "";
  return s;
}
function compareStr(a, b){
  a = String(a == null ? "" : a);
  b = String(b == null ? "" : b);
  return a < b ? -1 : (a > b ? 1 : 0);
}
function listIds(v, max){
  var out = [], seen = Object.create(null);
  if(!Array.isArray(v)) return out;
  var lim = Math.min(v.length, max || MAX_LIST);
  for(var i = 0; i < lim; i++){
    var id = safeId(ownGet(v, String(i)));
    if(!id || seen[id]) continue;
    seen[id] = 1;
    out.push(id);
  }
  return out;
}
function safeIntNum(v, def, min, max){
  if(v === undefined || v === null || v === "" || typeof v === "boolean") return def;
  var n = Number(v);
  if(!isFinite(n)) return def;
  n = Math.floor(n);
  if(n < min) n = min;
  if(n > max) n = max;
  return n;
}
function optInt(opts, keys, def, min, max){
  var v;
  for(var i = 0; i < keys.length; i++){
    try {
      if(isObj(opts) && hasOwn(opts, keys[i])){ v = ownGet(opts, keys[i]); break; }
    } catch(e){ v = undefined; }
  }
  return safeIntNum(v, def, min, max);
}
function validStatus(v){
  var s = cleanStr(v);
  return VALID_STATUS[s] ? s : "";
}
function makeSet(){
  return Object.create(null);
}
function setHas(set, id){
  return !!id && !!set && hasOwn(set, id) && set[id] === 1;
}
function addUnique(arr, item, max){
  if(item === undefined || item === null || item === "") return;
  if(max > 0 && arr.length >= max) return;
  if(arr.indexOf(item) >= 0) return;
  arr.push(item);
}

/* ================= 输入解析（run/state/branch/worldTick 兼容） ================= */
function looksLikeBranch(o){
  if(!isObj(o)) return false;
  return hasOwn(o, "active") || hasOwn(o, "brokenAnchors") ||
    hasOwn(o, "invalidatedEventIds") || hasOwn(o, "eventsInvalidated") ||
    hasOwn(o, "state") || hasOwn(o, "mode") || hasOwn(o, "replacements");
}
function looksLikeWorld(o){
  if(!isObj(o)) return false;
  return hasOwn(o, "clock") || hasOwn(o, "actors") || hasOwn(o, "events") ||
    hasOwn(o, "log") || hasOwn(o, "v");
}
function resolveBranch(run, state, branchArg){
  var raw = null, fallbackMode = null;
  if(isObj(branchArg)) raw = branchArg;
  else {
    var sb = isObj(state) ? ownGet(state, "branch") : undefined;
    var rb = isObj(run) ? ownGet(run, "branch") : undefined;
    if(isObj(sb)) raw = sb;
    else if(isObj(rb)) raw = rb;
    else if(looksLikeBranch(state)) raw = state;
    else if(looksLikeBranch(run)) raw = run;
  }
  if(isObj(state)) fallbackMode = ownGet(state, "mode");
  if(!fallbackMode && isObj(run)) fallbackMode = ownGet(run, "mode");
  if(isObj(raw) && ownGet(raw, "mode")) fallbackMode = ownGet(raw, "mode");
  return normalizeBranch(raw, fallbackMode);
}
function resolveWorldTick(run, state, worldTickArg){
  if(isObj(worldTickArg)) return worldTickArg;
  var sw = isObj(state) ? ownGet(state, "worldTick") : undefined;
  if(isObj(sw)) return sw;
  var sww = isObj(state) ? ownGet(state, "world") : undefined;
  if(isObj(sww) && looksLikeWorld(sww)) return sww;
  var rw = isObj(run) ? ownGet(run, "worldTick") : undefined;
  if(isObj(rw)) return rw;
  var rww = isObj(run) ? ownGet(run, "world") : undefined;
  if(isObj(rww) && looksLikeWorld(rww)) return rww;
  if(looksLikeWorld(state)) return state;
  if(looksLikeWorld(run)) return run;
  return null;
}

/* ================= 分支归一化 ================= */
function normalizeAnchor(raw){
  if(!isObj(raw)) return null;
  var kind = cleanStr(ownGet(raw, "kind"));
  var refId = safeId(ownGet(raw, "refId"));
  var eventIds = listIds(ownGet(raw, "eventIds"), MAX_LIST);
  var label = safeText(ownGet(raw, "label"), 80);
  if(!kind && !refId && !eventIds.length) return null;
  return { kind: kind, refId: refId, label: label, eventIds: eventIds };
}
function normalizeBranch(raw, fallbackMode){
  var src = isObj(raw) ? raw : null;
  var rawMode = cleanStr(fallbackMode);
  var mode = rawMode === "canon" ? "canon" : "rewrite";
  if(src){
    var m = cleanStr(ownGet(src, "mode"));
    if(m === "canon") mode = "canon";
    else if(m === "rewrite" || m === "branch") mode = "rewrite";
  }
  var anchors = [];
  if(src){
    var rawAnchors = ownGet(src, "brokenAnchors");
    if(Array.isArray(rawAnchors)){
      var alim = Math.min(rawAnchors.length, 200);
      for(var i = 0; i < alim; i++){
        var a = normalizeAnchor(ownGet(rawAnchors, String(i)));
        if(a) anchors.push(a);
      }
    }
  }
  var rawInv = src ? ownGet(src, "invalidatedEventIds") : null;
  if(!Array.isArray(rawInv) && src) rawInv = ownGet(src, "eventsInvalidated");
  var inv = listIds(rawInv, 500);
  var rawState = src ? cleanStr(ownGet(src, "state")) : "";
  var active = false;
  if(src){
    active = ownGet(src, "active") === true || rawState === "branch" ||
      anchors.length > 0 || inv.length > 0;
  }
  return {
    active: active,
    mode: mode,
    state: rawState || (active ? "branch" : ""),
    brokenAnchors: anchors,
    invalidatedEventIds: inv
  };
}

/* ================= 事件 / 人物归一化 ================= */
function makeEventRecord(id, raw){
  var title = safeText(ownGet(raw, "title") || ownGet(raw, "label") || ownGet(raw, "name"), MAX_EVENT_TITLE);
  var intent = safeText(ownGet(raw, "intent") || ownGet(raw, "description") || ownGet(raw, "summary"), MAX_EVENT_INTENT);
  var reason = safeText(ownGet(raw, "reason") || ownGet(raw, "note"), MAX_REASON);
  var status = validStatus(ownGet(raw, "status"));
  return {
    id: id,
    title: title || id,
    intent: intent,
    status: status,
    reason: reason,
    dependsOn: listIds(ownGet(raw, "dependsOn") || ownGet(raw, "deps"), MAX_LIST),
    actorIds: listIds(ownGet(raw, "actorIds") || ownGet(raw, "actors"), MAX_LIST),
    stageId: safeId(ownGet(raw, "stageId")) || ""
  };
}
function mergeEventRecord(map, ev, orderRef){
  if(!ev || !ev.id) return;
  var cur = hasOwn(map, ev.id) ? map[ev.id] : null;
  if(!cur){
    ev.order = orderRef.n++;
    map[ev.id] = ev;
    return;
  }
  if((!cur.title || cur.title === cur.id) && ev.title && ev.title !== ev.id) cur.title = ev.title;
  if(!cur.intent && ev.intent) cur.intent = ev.intent;
  if(!cur.reason && ev.reason) cur.reason = ev.reason;
  if(!cur.stageId && ev.stageId) cur.stageId = ev.stageId;
  if(!cur.status && ev.status) cur.status = ev.status;
  addList(cur.dependsOn, ev.dependsOn);
  addList(cur.actorIds, ev.actorIds);
}
function addList(target, extra){
  if(!Array.isArray(extra)) return;
  for(var i = 0; i < extra.length && target.length < MAX_LIST; i++){
    if(target.indexOf(extra[i]) < 0) target.push(extra[i]);
  }
}
function scanEventSource(src, map, orderRef){
  if(Array.isArray(src)){
    var lim = Math.min(src.length, MAX_SCAN);
    for(var i = 0; i < lim; i++){
      var raw = ownGet(src, String(i));
      if(typeof raw === "string" || typeof raw === "number"){
        var sid = safeId(raw);
        if(sid) mergeEventRecord(map, makeEventRecord(sid, null), orderRef);
        continue;
      }
      if(!isObj(raw)) continue;
      var id = safeId(ownGet(raw, "id") || ownGet(raw, "refId"));
      if(!id) continue;
      mergeEventRecord(map, makeEventRecord(id, raw), orderRef);
    }
    return;
  }
  if(!isObj(src)) return;
  var keys;
  try { keys = Object.keys(src).sort(); } catch(e){ keys = []; }
  var klim = Math.min(keys.length, MAX_SCAN);
  for(var j = 0; j < klim; j++){
    var k = keys[j];
    if(DANGEROUS[k]) continue;
    var val = ownGet(src, k);
    var kid = safeId(k);
    if(typeof val === "string" || typeof val === "number"){
      if(kid) mergeEventRecord(map, makeEventRecord(kid, { title: safeText(val, MAX_EVENT_TITLE) }), orderRef);
      continue;
    }
    if(!isObj(val)) continue;
    var vid = safeId(ownGet(val, "id") || ownGet(val, "refId")) || kid;
    if(!vid) continue;
    mergeEventRecord(map, makeEventRecord(vid, val), orderRef);
  }
}
function collectEvents(run, state, branch, worldTick, opts){
  var map = makeSet();
  var orderRef = { n: 0 };
  function pushSrc(src){
    if(src === undefined || src === null) return;
    scanEventSource(src, map, orderRef);
  }
  function pushWorld(w){
    if(!isObj(w)) return;
    pushSrc(ownGet(w, "events"));
  }
  if(isObj(worldTick)) pushWorld(worldTick);
  if(isObj(state)){
    pushWorld(ownGet(state, "worldTick"));
    pushWorld(ownGet(state, "world"));
    pushSrc(ownGet(state, "events"));
    pushSrc(ownGet(state, "nodes"));
  }
  if(isObj(run)){
    pushWorld(ownGet(run, "worldTick"));
    pushWorld(ownGet(run, "world"));
    pushSrc(ownGet(run, "events"));
    pushSrc(ownGet(run, "nodes"));
  }
  if(isObj(branch)){
    pushSrc(ownGet(branch, "events"));
    pushSrc(ownGet(branch, "nodes"));
  }
  if(isObj(opts)) pushSrc(ownGet(opts, "events"));
  /* 分支失效清单里没有定义的事件：补最小记录（title 用 id），不因缺字段崩溃。 */
  if(isObj(branch)){
    var inv = branch.invalidatedEventIds || [];
    for(var i = 0; i < inv.length; i++){
      var id = safeId(inv[i]);
      if(id && !hasOwn(map, id)) map[id] = makeEventRecord(id, null);
    }
  }
  return map;
}

function planLabelOf(raw){
  var parts = [], seen = makeSet();
  function addPart(v){
    var s = safeText(v, 80);
    if(!s || seen[s]) return;
    seen[s] = 1;
    if(parts.length < 6) parts.push(s);
  }
  if(Array.isArray(raw)){
    for(var i = 0; i < raw.length && i < 30; i++){
      var item = ownGet(raw, String(i));
      if(typeof item === "string" || typeof item === "number") addPart(item);
      else if(isObj(item)) addPart(ownGet(item, "label") || ownGet(item, "title") || ownGet(item, "text") || ownGet(item, "id"));
    }
  } else if(isObj(raw)){
    var keys;
    try { keys = Object.keys(raw).sort(); } catch(e){ keys = []; }
    for(var j = 0; j < keys.length && j < 20; j++) addPart(ownGet(raw, keys[j]));
  } else if(typeof raw === "string" || typeof raw === "number"){
    addPart(raw);
  }
  return clampLen(parts.join("/"), 120);
}
function scanActorSource(src, map){
  if(Array.isArray(src)){
    for(var i = 0; i < src.length && i < MAX_SCAN; i++){
      var it = ownGet(src, String(i));
      if(!isObj(it)) continue;
      mergeActor(map, safeId(ownGet(it, "id")), it);
    }
    return;
  }
  if(!isObj(src)) return;
  var keys;
  try { keys = Object.keys(src).sort(); } catch(e){ keys = []; }
  for(var j = 0; j < keys.length && j < MAX_SCAN; j++){
    var k = keys[j];
    if(DANGEROUS[k]) continue;
    var val = ownGet(src, k);
    if(!isObj(val)) continue;
    mergeActor(map, safeId(ownGet(val, "id")) || safeId(k), val);
  }
}
function mergeActor(map, id, raw){
  if(!id || !isObj(raw)) return;
  var aliveRaw = ownGet(raw, "alive");
  var alive = !(aliveRaw === false || aliveRaw === 0 || aliveRaw === "false");
  var name = safeText(ownGet(raw, "name") || ownGet(raw, "label") || id, 80) || id;
  var plan = planLabelOf(ownGet(raw, "plan"));
  if(!plan){
    var pid = ownGet(raw, "planId");
    if(typeof pid === "string" || typeof pid === "number") plan = safeText(pid, 80);
  }
  var cur = hasOwn(map, id) ? map[id] : null;
  if(!cur){
    map[id] = { id: id, name: name, alive: alive, plan: plan };
    return;
  }
  if((!cur.name || cur.name === cur.id) && name && name !== id) cur.name = name;
  if(!cur.plan && plan) cur.plan = plan;
  if(!alive) cur.alive = false;
}
function collectActors(run, state, branch, worldTick, opts){
  var map = makeSet();
  function pushActors(w){
    if(!isObj(w)) return;
    scanActorSource(ownGet(w, "actors"), map);
  }
  if(isObj(worldTick)) pushActors(worldTick);
  if(isObj(state)){
    pushActors(ownGet(state, "worldTick"));
    pushActors(ownGet(state, "world"));
    scanActorSource(ownGet(state, "actors"), map);
  }
  if(isObj(run)){
    pushActors(ownGet(run, "worldTick"));
    pushActors(ownGet(run, "world"));
    scanActorSource(ownGet(run, "actors"), map);
  }
  if(isObj(branch)) scanActorSource(ownGet(branch, "actors"), map);
  if(isObj(opts)) scanActorSource(ownGet(opts, "actors"), map);
  return map;
}

/* ================= 分支上下文 ================= */
function buildContext(run, state, branchArg, worldTickArg, opts){
  var branch = resolveBranch(run, state, branchArg);
  var wt = resolveWorldTick(run, state, worldTickArg);
  var events = collectEvents(run, state, branch, wt, opts);
  var actors = collectActors(run, state, branch, wt, opts);
  var branchInvSet = makeSet();
  for(var i = 0; i < branch.invalidatedEventIds.length; i++){
    branchInvSet[branch.invalidatedEventIds[i]] = 1;
  }
  var deadActors = makeSet();
  for(var ai = 0; ai < branch.brokenAnchors.length; ai++){
    var an = branch.brokenAnchors[ai];
    if((an.kind === "actor_dead" || an.kind === "actor_missing") && an.refId) deadActors[an.refId] = 1;
  }
  var actorIds = Object.keys(actors).sort();
  for(var a = 0; a < actorIds.length; a++){
    if(actors[actorIds[a]].alive === false) deadActors[actorIds[a]] = 1;
  }
  var invalidatedSet = makeSet();
  var selectedStatus = makeSet();
  var atRiskIds = [];
  var eventIds = Object.keys(events).sort();
  for(var e = 0; e < eventIds.length; e++){
    var id = eventIds[e];
    var ev = events[id];
    var inBranch = setHas(branchInvSet, id);
    if(ev.status === "at_risk" && !inBranch){ atRiskIds.push(id); continue; }
    if(ev.status === "invalidated" || inBranch){
      invalidatedSet[id] = 1;
      selectedStatus[id] = "invalidated";
    } else if(ev.status === "replaced"){
      selectedStatus[id] = "replaced";
    }
  }
  var selectedIds = Object.keys(selectedStatus).sort();
  var active = branch.active === true || branch.state === "branch" ||
    branch.brokenAnchors.length > 0 || branch.invalidatedEventIds.length > 0;
  var day = 0;
  if(isObj(wt)){
    var clock = ownGet(wt, "clock");
    if(isObj(clock)) day = safeIntNum(ownGet(clock, "day"), 0, 0, 100000000);
    if(!day) day = safeIntNum(ownGet(wt, "day"), 0, 0, 100000000);
  }
  return {
    branch: branch,
    wt: wt,
    events: events,
    actors: actors,
    deadActors: deadActors,
    branchInvSet: branchInvSet,
    invalidatedSet: invalidatedSet,
    selectedStatus: selectedStatus,
    selectedIds: selectedIds,
    atRiskIds: atRiskIds,
    active: active,
    day: day
  };
}
function orderSelectedIds(ctx){
  var selected = ctx.selectedIds.slice();
  var selectedSet = makeSet();
  for(var s = 0; s < selected.length; s++) selectedSet[selected[s]] = 1;
  var indeg = makeSet();
  var adj = makeSet();
  for(var i = 0; i < selected.length; i++){
    var id = selected[i];
    indeg[id] = 0;
  }
  for(var j = 0; j < selected.length; j++){
    var eid = selected[j];
    var ev = ctx.events[eid];
    if(!ev) continue;
    for(var d = 0; d < ev.dependsOn.length; d++){
      var dep = ev.dependsOn[d];
      if(dep === eid || !setHas(selectedSet, dep)) continue;
      if(!hasOwn(adj, dep)) adj[dep] = [];
      if(adj[dep].indexOf(eid) < 0){
        adj[dep].push(eid);
        indeg[eid]++;
      }
    }
  }
  var ready = [];
  for(var r = 0; r < selected.length; r++){
    if(indeg[selected[r]] === 0) ready.push(selected[r]);
  }
  ready.sort(compareStr);
  var out = [], seen = makeSet(), guard = 0;
  while(ready.length && guard < MAX_SCAN * 4){
    guard++;
    var cur = ready.shift();
    if(seen[cur]) continue;
    seen[cur] = 1;
    out.push(cur);
    var nexts = hasOwn(adj, cur) ? adj[cur] : null;
    if(!nexts) continue;
    for(var n = 0; n < nexts.length; n++){
      var nid = nexts[n];
      if(!hasOwn(indeg, nid)) continue;
      indeg[nid]--;
      if(indeg[nid] <= 0 && !seen[nid]){
        ready.push(nid);
      }
    }
    ready.sort(compareStr);
  }
  /* 环或异常：剩余事件按 id 确定性补在末尾，不死循环。 */
  var rest = selected.filter(function(id){ return !seen[id]; }).sort(compareStr);
  for(var q = 0; q < rest.length && out.length < MAX_SCAN; q++) out.push(rest[q]);
  return out;
}

/* ================= 1. rearrangeEvents ================= */
function replacementTitle(ev, id){
  var base = safeText(ev && ev.title ? ev.title : id, MAX_EVENT_TITLE - 8) || id;
  var text = /^改道后续：/.test(base) ? ("后续：" + base)
    : (/^改道：/.test(base) ? ("后续：" + base) : ("改道：" + base));
  return safeText(text, MAX_EVENT_TITLE) || id;
}
function replacementReason(ctx, ev, id, status){
  var existing = safeText(ev && ev.reason ? ev.reason : "", MAX_REASON);
  if(existing) return existing;
  var title = safeText(ev && ev.title ? ev.title : id, 60) || id;
  var anchors = ctx.branch.brokenAnchors || [];
  for(var i = 0; i < anchors.length; i++){
    var a = anchors[i];
    if(a.refId === id || a.eventIds.indexOf(id) >= 0){
      var who = safeText(a.label || a.refId || id, 60) || id;
      return safeText("因改写「" + who + "」，原著事件「" + title + "」已失效，按当前世界状态重排后续。", MAX_REASON);
    }
  }
  if(status === "replaced"){
    return safeText("原著事件「" + title + "」已被分支改写替代，按当前世界状态重排后续。", MAX_REASON);
  }
  return safeText("原著事件「" + title + "」已失效，按当前世界状态重排后续。", MAX_REASON);
}
function buildReplacement(ctx, ev, id, status){
  var actorIds = [], seenAct = makeSet();
  var rawActors = (ev && Array.isArray(ev.actorIds)) ? ev.actorIds : [];
  for(var i = 0; i < rawActors.length && actorIds.length < MAX_LIST; i++){
    var aid = safeId(rawActors[i]);
    if(!aid || seenAct[aid] || setHas(ctx.deadActors, aid)) continue;
    seenAct[aid] = 1;
    actorIds.push(aid);
  }
  var dependsOn = [], seenDep = makeSet();
  var rawDeps = (ev && Array.isArray(ev.dependsOn)) ? ev.dependsOn : [];
  for(var j = 0; j < rawDeps.length && dependsOn.length < MAX_LIST; j++){
    var dep = safeId(rawDeps[j]);
    if(!dep || dep === id || seenDep[dep]) continue;
    if(setHas(ctx.invalidatedSet, dep)) continue;
    seenDep[dep] = 1;
    dependsOn.push(dep);
  }
  return {
    title: replacementTitle(ev, id),
    actorIds: actorIds,
    reason: replacementReason(ctx, ev, id, status),
    dependsOn: dependsOn
  };
}
function rearrangeEvents(run, state, branch, worldTick, opts){
  try {
    var maxEvents = optInt(opts, ["maxEvents", "max", "limit"], MAX_REARRANGE_DEFAULT, 0, MAX_REARRANGE_HARD);
    var ctx = buildContext(run, state, branch, worldTick, opts);
    if(!ctx.selectedIds.length || maxEvents <= 0) return [];
    var ordered = orderSelectedIds(ctx);
    var out = [];
    for(var i = 0; i < ordered.length && out.length < maxEvents; i++){
      var id = ordered[i];
      var ev = ctx.events[id];
      if(!ev) continue;
      var status = ctx.selectedStatus[id] || "invalidated";
      out.push({
        eventId: id,
        original: {
          title: safeText(ev.title || id, MAX_EVENT_TITLE) || id,
          actorIds: ev.actorIds.slice(),
          dependsOn: ev.dependsOn.slice()
        },
        status: status,
        replacement: buildReplacement(ctx, ev, id, status)
      });
    }
    return out;
  } catch(e){ return []; }
}

/* ================= 2. endingCandidates ================= */
function divergenceInfo(divergence){
  var out = { text: "", invTitles: [], atRiskTitles: [] };
  try {
    if(typeof divergence === "string" || typeof divergence === "number"){
      out.text = safeText(divergence, 160);
      return out;
    }
    if(!isObj(divergence)) return out;
    var sum = ownGet(divergence, "summary");
    if(isObj(sum)) out.text = safeText(ownGet(sum, "text"), 160);
    if(!out.text) out.text = safeText(ownGet(divergence, "text"), 160);
    var invs = ownGet(divergence, "invalidatedEvents");
    if(Array.isArray(invs)){
      for(var i = 0; i < invs.length && out.invTitles.length < 4; i++){
        var it = invs[i];
        var t = "";
        if(typeof it === "string" || typeof it === "number") t = safeText(it, 60);
        else if(isObj(it)) t = safeText(ownGet(it, "title") || ownGet(it, "id"), 60);
        addUnique(out.invTitles, t, 4);
      }
    }
    var risks = ownGet(divergence, "atRiskEvents");
    if(Array.isArray(risks)){
      for(var j = 0; j < risks.length && out.atRiskTitles.length < 3; j++){
        var ri = risks[j];
        var rt = "";
        if(typeof ri === "string" || typeof ri === "number") rt = safeText(ri, 60);
        else if(isObj(ri)) rt = safeText(ownGet(ri, "title") || ownGet(ri, "id"), 60);
        addUnique(out.atRiskTitles, rt, 3);
      }
    }
  } catch(e){}
  return out;
}
function collectEvidence(ctx, divergence){
  var div = divergenceInfo(divergence);
  var invIds = [], invTitles = [], atRiskTitles = [];
  var ordered = orderSelectedIds(ctx);
  for(var i = 0; i < ordered.length && invIds.length < 4; i++){
    var id = ordered[i];
    invIds.push(id);
    var ev = ctx.events[id];
    addUnique(invTitles, safeText(ev && ev.title ? ev.title : id, 60) || id, 4);
  }
  for(var di = 0; di < div.invTitles.length && invTitles.length < 4; di++){
    addUnique(invTitles, div.invTitles[di], 4);
  }
  var riskIds = ctx.atRiskIds || [];
  for(var r = 0; r < riskIds.length && atRiskTitles.length < 3; r++){
    var rv = ctx.events[riskIds[r]];
    addUnique(atRiskTitles, safeText(rv && rv.title ? rv.title : riskIds[r], 60) || riskIds[r], 3);
  }
  for(var dr = 0; dr < div.atRiskTitles.length && atRiskTitles.length < 3; dr++){
    addUnique(atRiskTitles, div.atRiskTitles[dr], 3);
  }
  var surviving = [];
  var actorIds = Object.keys(ctx.actors).sort();
  for(var a = 0; a < actorIds.length; a++){
    var actor = ctx.actors[actorIds[a]];
    if(!actor || actor.alive === false || setHas(ctx.deadActors, actorIds[a])) continue;
    surviving.push(actor);
  }
  var actorNames = [], actorPlans = [];
  for(var s = 0; s < surviving.length; s++){
    addUnique(actorNames, safeText(surviving[s].name || surviving[s].id, 30) || surviving[s].id, 4);
    if(surviving[s].plan) addUnique(actorPlans, safeText(surviving[s].plan, 50), 3);
  }
  var anchorLabels = [];
  for(var an = 0; an < ctx.branch.brokenAnchors.length && anchorLabels.length < 3; an++){
    var anchor = ctx.branch.brokenAnchors[an];
    var label = safeText(anchor.label || anchor.refId, 50);
    addUnique(anchorLabels, label, 3);
  }
  return {
    div: div,
    invIds: invIds,
    invTitles: invTitles,
    atRiskTitles: atRiskTitles,
    surviving: surviving,
    actorNames: actorNames,
    actorPlans: actorPlans,
    anchorLabels: anchorLabels,
    invCount: Object.keys(ctx.invalidatedSet).length,
    replacedCount: ctx.selectedIds.filter(function(id){ return ctx.selectedStatus[id] === "replaced"; }).length,
    selectedCount: ctx.selectedIds.length,
    anchorsCount: ctx.branch.brokenAnchors.length,
    atRiskCount: ctx.atRiskIds.length
  };
}
function buildCandidates(ctx, ev){
  var invCountText = String(ev.invCount + ev.replacedCount);
  var actorText = ev.actorNames.length ? ev.actorNames.join("、") : "相关人物";
  var anchorText = ev.anchorLabels.length ? "「" + ev.anchorLabels[0] + "」的因果已断" : "原著因果已经分岔";
  var invText = ev.invTitles.length ? ev.invTitles.slice(0, 2).join("、") : "失效的原著事件";
  var riskText = ev.atRiskTitles.length ? ev.atRiskTitles.slice(0, 2).join("、") : "未被改写的事件";
  var divNote = ev.div.text ? "；" + safeText(ev.div.text, 60) : "";

  var c1Summary = "原著在此分岔：" + anchorText + "；" + invText + " 等 " + invCountText +
    " 件原著事件不再照旧发生；" + actorText + " 按现有计划与关系承受余波，旧秩序留下空缺，故事在余波中收束。";
  var c2Summary = "已失效的原著事件不会重演（" + invText + "）；" + actorText +
    " 依当前世界状态重排后续，把改写留下的选择与代价走成一条新的结局。";
  var c3Summary = "原著线在此分岔；" + riskText + " 仍悬而未决；" + actorText +
    " 的去向与残存线索留在开放余波里，结局不作强行收束。";

  var sampleIds = ev.invIds.length ? "；事件：" + ev.invIds.join("、") : "";
  var planText = ev.actorPlans.length ? "；计划：" + ev.actorPlans.join("、") : "";
  var dayText = ctx.day > 0 ? "；第 " + ctx.day + " 天" : "";
  var c1Basis = "失效 " + ev.invCount + " 件；重排 " + ev.replacedCount + " 件；断点 " +
    ev.anchorsCount + " 处；在世人物 " + ev.surviving.length + " 人" + sampleIds + divNote;
  var c2Basis = "重排事件 " + ev.selectedCount + " 件；在世人物 " + ev.surviving.length +
    " 人" + planText + dayText + divNote;
  var c3Basis = "动摇事件 " + ev.atRiskCount + " 件；断点 " + ev.anchorsCount +
    " 处；余波未定；在世人物 " + ev.surviving.length + " 人" + dayText + divNote;

  return [
    {
      id: "branch-aftermath",
      title: "余波收束",
      tone: "bittersweet",
      summary: safeText(c1Summary, MAX_CANDIDATE_SUMMARY),
      basis: safeText(c1Basis, MAX_CANDIDATE_BASIS),
      canonical: false
    },
    {
      id: "branch-rebuild",
      title: "另起新局",
      tone: "hopeful",
      summary: safeText(c2Summary, MAX_CANDIDATE_SUMMARY),
      basis: safeText(c2Basis, MAX_CANDIDATE_BASIS),
      canonical: false
    },
    {
      id: "branch-open",
      title: "未竟留白",
      tone: "open",
      summary: safeText(c3Summary, MAX_CANDIDATE_SUMMARY),
      basis: safeText(c3Basis, MAX_CANDIDATE_BASIS),
      canonical: false
    }
  ];
}
function endingCandidates(run, state, branch, worldTick, divergence, opts){
  try {
    var maxC = optInt(opts, ["maxCandidates", "max", "limit"], MAX_CANDIDATES,
      MAX_CANDIDATES_MIN, MAX_CANDIDATES);
    var ctx = buildContext(run, state, branch, worldTick, opts);
    if(!ctx.active) return [];
    var ev = collectEvidence(ctx, divergence);
    var all = buildCandidates(ctx, ev);
    var out = [], seenId = makeSet(), seenText = makeSet();
    for(var i = 0; i < all.length && out.length < maxC; i++){
      var c = all[i];
      var key = c.id + "\u0001" + c.title + "\u0001" + c.summary;
      if(seenId[c.id] || seenText[key]) continue;
      seenId[c.id] = 1;
      seenText[key] = 1;
      out.push(c);
    }
    return out;
  } catch(e){ return []; }
}

/* ================= 3. settleEnding / loadSettledEnding ================= */
function getStorage(opts){
  try {
    if(isObj(opts) && hasOwn(opts, "storage")){
      var s = ownGet(opts, "storage");
      return s ? s : null;
    }
  } catch(e){ return null; }
  try {
    if(typeof localStorage !== "undefined" && localStorage) return localStorage;
  } catch(e){ return null; }
  return null;
}
function normalizeStamp(opts){
  var raw = null;
  try {
    if(isObj(opts)){
      if(hasOwn(opts, "settledAt")) raw = ownGet(opts, "settledAt");
      else if(hasOwn(opts, "now")) raw = ownGet(opts, "now");
    }
  } catch(e){ raw = null; }
  var s = safeText(raw, MAX_STAMP);
  if(s) return s;
  try { return new Date().toISOString(); } catch(e){ return ""; }
}
function normalizeEndingRecord(ending, opts){
  if(!isObj(ending)) return null;
  var title = safeText(ownGet(ending, "title"), MAX_ENDING_TITLE);
  if(!title) return null;
  var id = safeId(ownGet(ending, "id")) || safeId(title);
  if(!id) return null;
  var summary = safeText(ownGet(ending, "summary"), MAX_ENDING_SUMMARY);
  var basis = safeText(ownGet(ending, "basis"), MAX_ENDING_BASIS);
  var settledAt = normalizeStamp(opts);
  return { id: id, title: title, summary: summary, basis: basis, settledAt: settledAt };
}
function keyOf(runId){
  var rid = safeId(runId);
  return rid ? (STORE_PREFIX + rid) : "";
}
function settleEnding(runId, ending, opts){
  try {
    var key = keyOf(runId);
    if(!key) return { ok: false, error: "invalid runId" };
    var storage = getStorage(opts);
    if(!storage) return { ok: false, error: "storage unavailable" };
    var clear = false;
    try {
      if(isObj(opts) && (ownGet(opts, "clear") === true || ownGet(opts, "remove") === true)) clear = true;
      if(ending === null) clear = true;
      if(isObj(ending) && (ownGet(ending, "clear") === true || ownGet(ending, "remove") === true) &&
         !safeText(ownGet(ending, "title"), MAX_ENDING_TITLE)) clear = true;
    } catch(e){ clear = false; }
    if(clear){
      try { storage.removeItem(key); } catch(e){ return { ok: false, error: "storage error" }; }
      return { ok: true, cleared: true, record: null };
    }
    var rec = normalizeEndingRecord(ending, opts);
    if(!rec) return { ok: false, error: "invalid ending" };
    try { storage.setItem(key, JSON.stringify(rec)); }
    catch(e){ return { ok: false, error: "storage error" }; }
    return { ok: true, record: rec };
  } catch(e){
    return { ok: false, error: "internal error" };
  }
}
function clearSettledEnding(runId, opts){
  return settleEnding(runId, null, opts);
}
function loadSettledEnding(runId, opts){
  try {
    var key = keyOf(runId);
    if(!key) return null;
    var storage = getStorage(opts);
    if(!storage) return null;
    var raw;
    try { raw = storage.getItem(key); } catch(e){ return null; }
    if(raw == null || raw === "") return null;
    var parsed;
    try { parsed = JSON.parse(raw); } catch(e){ return null; }
    if(!isObj(parsed)) return null;
    var title = safeText(ownGet(parsed, "title"), MAX_ENDING_TITLE);
    if(!title) return null;
    var id = safeId(ownGet(parsed, "id")) || safeId(title);
    if(!id) return null;
    return {
      id: id,
      title: title,
      summary: safeText(ownGet(parsed, "summary"), MAX_ENDING_SUMMARY),
      basis: safeText(ownGet(parsed, "basis"), MAX_ENDING_BASIS),
      settledAt: safeText(ownGet(parsed, "settledAt"), MAX_STAMP)
    };
  } catch(e){ return null; }
}

/* ================= 4. endingPrompt ================= */
function endingPrompt(ending){
  try {
    if(!isObj(ending)) return "";
    var title = safeText(ownGet(ending, "title"), 60);
    if(!title) title = safeId(ownGet(ending, "id"));
    if(!title) return "";
    var summary = safeText(ownGet(ending, "summary"), 100);
    var basis = safeText(ownGet(ending, "basis"), 80);
    var text = "【已结算分支结局（非原著结局）】「" + title + "」" +
      (summary ? "：" + summary : "") +
      (basis ? "（依据：" + basis + "）" : "") +
      "。后续正文按此结局收束，不得把分支结局称作原著结局，不得复活已失效事件。";
    return safeText(text, MAX_PROMPT);
  } catch(e){ return ""; }
}

var api = {
  VERSION: VERSION,
  STORE_PREFIX: STORE_PREFIX,
  rearrangeEvents: rearrangeEvents,
  endingCandidates: endingCandidates,
  settleEnding: settleEnding,
  clearSettledEnding: clearSettledEnding,
  loadSettledEnding: loadSettledEnding,
  endingPrompt: endingPrompt
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(root) root.RP_PLOTENDING = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
