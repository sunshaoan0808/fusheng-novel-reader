/* 提示词组件库（RP_COMPONENTS）：本地分类组件，按聊天 scope 勾选后拼接到 prompt；
 * 与电子姬 ComponentPicker 同思路的轻量实现，不搬运其资产/文案。
 * 选择为空时零 prompt 变化；组件正文只来自本地保存，不做远程加载。 */
(function(root){
"use strict";
var LIB_KEY = "nd_rp_components_lib_v1";
var SEL_PREFIX = "nd_rp_components_sel_v1::";
var CATS = ["前置", "后置", "文风", "格式", "分区", "其他"];
var MAX_TEXT = 2000, MAX_ITEMS = 60, MAX_PROMPT = 5000;
var BUILTINS = [
  { id: "bi_narration", title: "正文纯叙事", category: "格式", text: "正文只写场景、动作与对白，不写解释、提纲、创作说明或分析。" },
  { id: "bi_colloquial", title: "对白口语化", category: "文风", text: "人物对白简洁口语化，符合身份与时代，不要现代网络腔，不要长篇说教。" },
  { id: "bi_show", title: "少总结多呈现", category: "文风", text: "多用动作、细节与感官描写呈现，少用总结式抒情和空泛形容词。" },
  { id: "bi_short", title: "限制篇幅", category: "后置", text: "控制在本轮合理篇幅，不抢后续剧情，不替玩家做决定。" }
];
function ls(){ try{ return (typeof localStorage !== "undefined") ? localStorage : null; }catch(e){ return null; } }
function str(v){ return String(v == null ? "" : v); }
function scopeKey(runId, name){ return SEL_PREFIX + str(runId || "imported") + "::" + str(name); }
function scopeFromPointsKey(k){
  k = str(k); var p = "nd_rp_points_v1::";
  return k.indexOf(p) === 0 ? SEL_PREFIX + k.slice(p.length) : "";
}
function readObj(k){ try{ var s=ls(); var raw=s&&s.getItem(k); var o=raw?JSON.parse(raw):{}; return (o&&typeof o==="object"&&!Array.isArray(o))?o:{}; }catch(e){ return {}; } }
function writeObj(k,o){ try{ var s=ls(); if(s) s.setItem(k,JSON.stringify(o||{})); }catch(e){} }
function normCategory(c){ c = str(c).trim(); return CATS.indexOf(c) >= 0 ? c : "其他"; }
function normItem(it, i){
  it = (it && typeof it === "object") ? it : {};
  return { id: str(it.id) || ("c" + Date.now().toString(36) + i), title: str(it.title).trim().slice(0, 40) || "未命名组件",
    category: normCategory(it.category), text: str(it.text).trim().slice(0, MAX_TEXT), builtin: !!it.builtin };
}
function loadLib(){
  var lib = readObj(LIB_KEY); var items = Array.isArray(lib.items) ? lib.items : [];
  var out = BUILTINS.map(function(x, i){ return normItem(x, i); });
  var seen = {}; out.forEach(function(x){ seen[x.id] = 1; });
  items.forEach(function(x, i){ var n = normItem(x, i); if(!seen[n.id] && out.length < MAX_ITEMS){ out.push(n); seen[n.id] = 1; } });
  return out;
}
function saveLib(items){
  var arr = (Array.isArray(items) ? items : []).map(normItem).slice(0, MAX_ITEMS);
  writeObj(LIB_KEY, { version: 1, items: arr }); return arr;
}
function addItem(item){
  var items = loadLib(); var n = normItem(item, items.length);
  if(!n.title || !n.text) return null;
  n.id = "c" + Date.now().toString(36) + Math.floor(Math.random()*1e4).toString(36);
  items.push(n); saveLib(items); return n;
}
function removeItem(id){
  var items = loadLib().filter(function(x){ return x.id !== str(id) || x.builtin; });
  saveLib(items); return true;
}
function getSelection(scope){
  try{
    var s = ls(); var raw = s && s.getItem(str(scope) || "");
    var arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.map(str).filter(Boolean) : [];
  }catch(e){ return []; }
}
function setSelection(scope, ids){
  ids = Array.isArray(ids) ? ids.map(str).filter(Boolean) : [];
  try{ var s = ls(); if(s) s.setItem(str(scope) || "", JSON.stringify(ids)); }catch(e){}
  return ids;
}
function promptTextFor(scope){
  var sel = getSelection(scope); if(!sel.length) return "";
  var items = loadLib(); var map = {}; items.forEach(function(x){ map[x.id] = x; });
  var parts = [], total = 0;
  ["前置", "文风", "格式", "分区", "后置", "其他"].forEach(function(cat){
    var seg = [];
    sel.forEach(function(id){ var it = map[id]; if(it && it.category === cat && it.text) seg.push("- " + it.title + "：" + it.text); });
    if(seg.length){ var chunk = "【" + cat + "】\n" + seg.join("\n"); if(total + chunk.length <= MAX_PROMPT){ parts.push(chunk); total += chunk.length; } }
  });
  return parts.join("\n");
}
var api = { LIB_KEY: LIB_KEY, SEL_PREFIX: SEL_PREFIX, CATS: CATS, scopeKey: scopeKey,
  scopeFromPointsKey: scopeFromPointsKey, loadLib: loadLib, saveLib: saveLib, addItem: addItem,
  removeItem: removeItem, getSelection: getSelection, setSelection: setSelection, promptTextFor: promptTextFor };
if(root) root.RP_COMPONENTS = api;
if(typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
