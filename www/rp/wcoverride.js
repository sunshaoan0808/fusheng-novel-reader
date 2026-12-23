/* 世界卡本地覆盖层 (2026-12-02, 小助手三期·自定义幕):
 * 管线世界卡是只读数据, 用户自建/改的幕与节点存 localStorage 覆盖层
 * nd_wc_override_<runId>, 在 getWorldcard 出口统一合并 —— 下游剧情线/金路/
 * 穿越/小助手全部自动生效, 原始数据永不被改。
 * 覆盖结构: {v, addedStages:[{id,title,description,afterId}],
 *   addedNodes:[{id,stageId,title,intent,actorIds,...}],
 *   editedStages:{stageId:{title?,description?}},
 *   editedNodes:{nodeId:{title?,intent?}}, hiddenStages:[stageId]}
 */
var RP_WCOVERRIDE = (function(){
"use strict";

function key(runId){ return "nd_wc_override_" + runId; }
function load(runId){
  try{
    var o = JSON.parse(localStorage.getItem(key(runId)) || "null");
    if(o && typeof o === "object") return norm(o);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return norm({});
}
function norm(o){
  return {v: 1,
    addedStages: Array.isArray(o.addedStages) ? o.addedStages : [],
    addedNodes: Array.isArray(o.addedNodes) ? o.addedNodes : [],
    editedStages: (o.editedStages && typeof o.editedStages === "object") ? o.editedStages : {},
    editedNodes: (o.editedNodes && typeof o.editedNodes === "object") ? o.editedNodes : {},
    hiddenStages: Array.isArray(o.hiddenStages) ? o.hiddenStages : []};
}
function save(runId, ov){
  localStorage.setItem(key(runId), JSON.stringify(norm(ov)));
  delete cache[runId];
}
function has(runId){
  try{ return !!localStorage.getItem(key(runId)); }catch(e){ return false; }
}
function uid(p){ return p + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }

/* ---------- 合并 (带缓存: 覆盖原文不变就复用上次结果) ---------- */
var cache = {};
function merged(runId, wc){
  if(!wc) return wc;
  var raw = null;
  try{ raw = localStorage.getItem(key(runId)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!raw) return wc;
  var c = cache[runId];
  if(c && c.raw === raw && c.src === wc) return c.out;
  var ov;
  try{ ov = norm(JSON.parse(raw)); }catch(e){ return wc; }
  var out = buildMerge(wc, ov);
  cache[runId] = {raw: raw, src: wc, out: out};
  return out;
}
function clone(o){ return JSON.parse(JSON.stringify(o)); }
function buildMerge(wc, ov){
  var dd0 = (wc.directorDefinitions || [])[0];
  if(!dd0) return wc;
  var hidden = {};
  ov.hiddenStages.forEach(function(id){ hidden[id] = 1; });
  /* 原著幕: 隐藏过滤 + 字段覆盖 */
  var stages = [];
  (dd0.stages || []).forEach(function(s){
    if(hidden[s.id]) return;
    var c = clone(s); /* 一律克隆: 后面要重写 nodeIds, 绝不能污染原始世界卡 */
    var ed = ov.editedStages[s.id];
    if(ed){
      if(ed.title) c.title = ed.title;
      if(ed.description) c.description = ed.description;
      if(ed.goal) c.goal = ed.goal;
      if(ed.entry) c.entry = ed.entry;
    }
    stages.push(c);
  });
  /* 自建幕: 按 afterId 插入 (锚点不在就排末尾), 保持存储顺序 */
  ov.addedStages.forEach(function(as){
    if(hidden[as.id]) return;
    var st = {id: as.id, title: as.title, description: as.description || "",
      goal: as.goal || "", entry: as.entry || "", nodeIds: [], custom: true};
    var ed = ov.editedStages[as.id];
    if(ed){ if(ed.title) st.title = ed.title; if(ed.description) st.description = ed.description;
      if(ed.goal) st.goal = ed.goal; if(ed.entry) st.entry = ed.entry; }
    var at = -1;
    if(as.afterId) for(var i = 0; i < stages.length; i++) if(stages[i].id === as.afterId) at = i;
    if(at >= 0) stages.splice(at + 1, 0, st); else stages.push(st);
  });
  /* 节点: 原著 (含字段覆盖) + 自建; 隐藏幕的节点剔除 */
  var stageOk = {};
  stages.forEach(function(s){ stageOk[s.id] = 1; });
  var nodes = [];
  (dd0.nodes || []).forEach(function(n){
    if(!stageOk[n.stageId]) return;
    var ed = ov.editedNodes[n.id];
    if(ed){
      var c = clone(n);
      if(ed.title) c.title = ed.title;
      if(ed.intent) c.intent = ed.intent;
      nodes.push(c);
    } else nodes.push(n);
  });
  ov.addedNodes.forEach(function(n){
    if(!stageOk[n.stageId]) return;
    var ed = ov.editedNodes[n.id];
    var c = clone(n);
    if(ed){ if(ed.title) c.title = ed.title; if(ed.intent) c.intent = ed.intent; }
    nodes.push(c);
  });
  /* nodeIds 与节点表对齐 (plotrun 按 stageId 过滤, 这里只为数据完整) */
  stages.forEach(function(s){
    s.nodeIds = nodes.filter(function(n){ return n.stageId === s.id; })
      .map(function(n){ return n.id; });
  });
  var dd = clone(dd0);
  dd.stages = stages; dd.nodes = nodes;
  var out = {};
  for(var k in wc) out[k] = wc[k];
  out.directorDefinitions = [dd].concat((wc.directorDefinitions || []).slice(1));
  return out;
}

/* ---------- 增删改 (供小助手工具调用) ---------- */
function addStage(runId, spec){
  var ov = load(runId);
  var st = {id: uid("cst_"), title: String(spec.title || "未命名幕"),
    description: String(spec.description || ""), afterId: spec.afterId || null,
    goal: String(spec.goal || ""), entry: String(spec.entry || "")};
  ov.addedStages.push(st);
  var nodeIds = [];
  (spec.nodes || []).forEach(function(n){
    var nd = addNodeTo(ov, st.id, n);
    nodeIds.push(nd.id);
  });
  save(runId, ov);
  return {stage: st, nodeIds: nodeIds};
}
function addNodeTo(ov, stageId, n){
  var nd = {id: uid("cnd_"), stageId: stageId,
    title: String(n.title || "未命名节点"), intent: String(n.intent || ""),
    actorIds: Array.isArray(n.actors) ? n.actors : (Array.isArray(n.actorIds) ? n.actorIds : []),
    execution: "foreground", conditions: [], dependsOn: [], constraints: [], sourceRefs: [],
    custom: true};
  ov.addedNodes.push(nd);
  return nd;
}
function addNode(runId, stageId, n){
  var ov = load(runId);
  var nd = addNodeTo(ov, stageId, n);
  save(runId, ov);
  return nd;
}
function editStage(runId, stageId, patch){
  var ov = load(runId);
  var cur = ov.editedStages[stageId] || {};
  if(patch.title) cur.title = String(patch.title);
  if(patch.description) cur.description = String(patch.description);
  if(patch.goal != null) cur.goal = String(patch.goal);
  if(patch.entry != null) cur.entry = String(patch.entry);
  ov.editedStages[stageId] = cur;
  save(runId, ov);
}
function editNode(runId, nodeId, patch){
  var ov = load(runId);
  var cur = ov.editedNodes[nodeId] || {};
  if(patch.title) cur.title = String(patch.title);
  if(patch.intent) cur.intent = String(patch.intent);
  ov.editedNodes[nodeId] = cur;
  save(runId, ov);
}
function deleteStage(runId, stageId){
  var ov = load(runId);
  var before = ov.addedStages.length;
  ov.addedStages = ov.addedStages.filter(function(s){ return s.id !== stageId; });
  if(ov.addedStages.length === before) return false;
  ov.addedNodes = ov.addedNodes.filter(function(n){ return n.stageId !== stageId; });
  delete ov.editedStages[stageId];
  /* 删掉的幕若曾被隐藏，把 hiddenStages 里的残留 id 一并清掉，避免脏数据。 */
  ov.hiddenStages = (ov.hiddenStages || []).filter(function(id){ return id !== stageId; });
  save(runId, ov);
  return true;
}
function setHidden(runId, stageId, hide){
  var ov = load(runId);
  var i = ov.hiddenStages.indexOf(stageId);
  if(hide && i < 0) ov.hiddenStages.push(stageId);
  if(!hide && i >= 0) ov.hiddenStages.splice(i, 1);
  save(runId, ov);
}
function isCustomStage(runId, stageId){
  return load(runId).addedStages.some(function(s){ return s.id === stageId; });
}

/* 幕列表（小助手写后复核用，assistant.js VERIFIES 消费 .title/.length）：
 * 形状与 RP_PLOTRUN.listStages 对齐（id/title/description/total/done/pct/
 * resumable/finished/plotrunId）。剧情运行时在场时直接委托它——它读的
 * 正是本模块合并后的世界卡，两处口径永远一致；运行时不在场（独立加载）
 * 时用合并结果自算，进度字段无状态可读、归零。 */
function listStages(runId){
  try{
    if(typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN && typeof RP_PLOTRUN.listStages === "function")
      return RP_PLOTRUN.listStages(runId);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var wc = null;
  try{ if(typeof window !== "undefined") wc = window["__WORLDCARD_" + runId] || null; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(wc) wc = merged(runId, wc);
  var dd = wc && (wc.directorDefinitions || [])[0];
  var stages = (dd && dd.stages) || [], nodes = (dd && dd.nodes) || [];
  return stages.map(function(s){
    var total = 0;
    nodes.forEach(function(n){ if(n && n.stageId === s.id) total++; });
    return {id: s.id, title: s.title, description: s.description,
      total: total, done: 0, pct: 0, resumable: false, finished: false,
      plotrunId: null, custom: !!s.custom};
  });
}

function importOverride(runId, data){
  if(!data || !Array.isArray(data.addedStages) || !Array.isArray(data.addedNodes))
    return {err: "格式不对：需要含 addedStages / addedNodes 的自定义幕 JSON。"};
  var ov = load(runId);
  var haveS = {}, haveN = {};
  ov.addedStages.forEach(function(x){ haveS[x.id] = 1; });
  ov.addedNodes.forEach(function(x){ haveN[x.id] = 1; });
  var ns = 0, nn = 0;
  data.addedStages.forEach(function(x){
    if(x && x.id && x.title && !haveS[x.id]){ ov.addedStages.push(x); ns++; }
  });
  data.addedNodes.forEach(function(x){
    if(x && x.id && x.stageId && !haveN[x.id]){ ov.addedNodes.push(x); nn++; }
  });
  save(runId, ov);
  return {stages: ns, nodes: nn};
}

return {key: key, load: load, save: save, has: has, merged: merged,
  importOverride: importOverride,
  addStage: addStage, addNode: addNode, editStage: editStage, editNode: editNode,
  deleteStage: deleteStage, setHidden: setHidden, isCustomStage: isCustomStage,
  listStages: listStages};
})();
