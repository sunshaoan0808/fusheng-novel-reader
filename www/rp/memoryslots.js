/* 结构化记忆槽（RP_MEMORYSLOTS）：每聊本地保存有限槽位，只把槽位摘要注入 prompt，
 * 不灌原始记忆全文。槽位为空时不注入、旧 prompt 零变化。
 * 存储键：nd_rp_memoryslots_v1::<runId>::<name>（与 points/vars 同 scope 口径） */
(function(root){
"use strict";
var PREFIX = "nd_rp_memoryslots_v1::";
var MAX_LEN = 280;
var KEYS = ["relationship", "goal", "secret", "state"];
function str(v){ return String(v == null ? "" : v).replace(/\r\n?/g, "\n").trim(); }
function scopeKey(runId, name){ return PREFIX + str(runId || "imported") + "::" + str(name); }
function scopeFromPointsKey(k){
  k = str(k);
  var p = "nd_rp_points_v1::";
  return k.indexOf(p) === 0 ? PREFIX + k.slice(p.length) : "";
}
function empty(){ return { version: 1, relationship: "", goal: "", secret: "", state: "", updatedAt: 0 }; }
function normalize(s){
  s = (s && typeof s === "object") ? s : {};
  var o = empty();
  KEYS.forEach(function(k){ o[k] = str(s[k]).slice(0, MAX_LEN); });
  o.version = 1; o.updatedAt = Number(s.updatedAt) || 0;
  return o;
}
function load(scope){
  try{
    if(typeof localStorage === "undefined") return empty();
    var raw = localStorage.getItem(str(scope));
    if(!raw) return empty();
    return normalize(JSON.parse(raw));
  }catch(e){ return empty(); }
}
function save(scope, data){
  var o = normalize(data); o.updatedAt = Date.now();
  try{ if(typeof localStorage !== "undefined") localStorage.setItem(str(scope), JSON.stringify(o)); }catch(e){}
  return o;
}
function update(scope, patch){
  var cur = load(scope);
  if(patch && typeof patch === "object"){
    KEYS.forEach(function(k){ if(patch[k] != null) cur[k] = str(patch[k]).slice(0, MAX_LEN); });
  }
  return save(scope, cur);
}
function hasContent(s){
  s = normalize(s);
  return KEYS.some(function(k){ return !!s[k]; });
}
var LABELS = { relationship: "关系", goal: "目标", secret: "秘密", state: "当前状态" };
function promptInjection(state){
  var s = normalize(state); if(!hasContent(s)) return "";
  var lines = [];
  KEYS.forEach(function(k){ if(s[k]) lines.push("- " + LABELS[k] + "：" + s[k]); });
  return "【结构化记忆槽（优先于零散记忆，冲突时以此为准）】\n" + lines.join("\n");
}
var api = { PREFIX: PREFIX, KEYS: KEYS, LABELS: LABELS, scopeKey: scopeKey,
  scopeFromPointsKey: scopeFromPointsKey, empty: empty, normalize: normalize,
  load: load, save: save, update: update, hasContent: hasContent, promptInjection: promptInjection };
if(root) root.RP_MEMORYSLOTS = api;
if(typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
