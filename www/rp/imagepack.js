/* 图像包与角色定妆（RP_IMAGEPACK）：
 * 1) 图像编号单调递增、永不复用（删除/清图只删目录项，不回收编号）
 * 2) 目录记录 kind/ref/runId/name/cgId/prompt/createdAt，供画廊与备份追溯
 * 3) 角色定妆：别名 + 固定外观/服饰 + 参考图 ref；生图 prompt 自动带一致性约束
 * 存储全部本地：nd_rp_imagepack_seq_v1 / nd_rp_imagepack_v1 / nd_rp_character_designs_v1 */
(function(root){
"use strict";
var SEQ_KEY = "nd_rp_imagepack_seq_v1", CAT_KEY = "nd_rp_imagepack_v1", DES_KEY = "nd_rp_character_designs_v1";
var CAT_MAX = 300;
function ls(){ try{ return (typeof localStorage !== "undefined") ? localStorage : null; }catch(e){ return null; } }
function getSeq(){ var s = ls(); if(!s) throw Error("图像包存储不可用"); var raw = s.getItem(SEQ_KEY); if(raw == null) return 0; if(!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw Error("图像编号损坏"); return Number(raw); }
function readObj(k){ var s = ls(); if(!s) throw Error("图像包存储不可用"); var raw = s.getItem(k); var o = raw == null ? {} : JSON.parse(raw); if(!o || typeof o !== "object" || Array.isArray(o)) throw Error("图像包数据损坏：" + k); return o; }
function writeObj(k, o){ var s = ls(); if(!s) throw Error("图像包存储不可用"); s.setItem(k, JSON.stringify(o || {})); return o || {}; }
function formatId(n){ var x = String(Math.max(0, parseInt(n, 10) || 0)); while(x.length < 6) x = "0" + x; return "img-" + x; }
function catalog(){ return readObj(CAT_KEY); }
/* 发一个新编号并登记。即使目录被清空/删除，序号也绝不回退。 */
function issue(meta){
  meta = meta || {};
  var cat = catalog(); /* 坏目录先拒绝，不能用空表覆盖。 */
  var n = getSeq() + 1;
  while(cat[formatId(n)]) n++;
  if(!Number.isSafeInteger(n)) throw Error("图像编号已超限");
  ls().setItem(SEQ_KEY, String(n)); /* 失败不签发；目录失败可以留空号，但绝不复用。 */
  var id = formatId(n);
  var rec = { id: id, kind: String(meta.kind || "image"), ref: String(meta.ref || ""),
    runId: String(meta.runId || ""), name: String(meta.name || ""), cgId: String(meta.cgId || ""),
    prompt: String(meta.prompt || "").slice(0, 2000), createdAt: Number(meta.createdAt) || Date.now() };
  cat[id] = rec;
  var keys = Object.keys(cat);
  if(keys.length > CAT_MAX){ keys.sort(); while(keys.length > CAT_MAX){ delete cat[keys.shift()]; } }
  writeObj(CAT_KEY, cat);
  return id;
}
function get(id){ var c = catalog(); return c[String(id || "")] || null; }
function list(){ var c = catalog(); return Object.keys(c).sort().map(function(k){ return c[k]; }); }
function remove(id){ var c = catalog(); var k = String(id || ""); if(c[k]){ delete c[k]; writeObj(CAT_KEY, c); } return true; }
function count(){ return Object.keys(catalog()).length; }
/* ---------- 角色定妆 ---------- */
function normDesign(d){
  d = (d && typeof d === "object") ? d : {};
  var aliases = Array.isArray(d.aliases) ? d.aliases : String(d.aliases || "").split(/[,，、\s]+/);
  aliases = aliases.map(function(x){ return String(x || "").trim(); }).filter(Boolean).slice(0, 12);
  return { aliases: aliases, outfit: String(d.outfit || "").trim().slice(0, 800),
    refImg: String(d.refImg || "").trim().slice(0, 500), updatedAt: Number(d.updatedAt) || Date.now() };
}
function allDesigns(){ return readObj(DES_KEY); }
function designKey(runId, name){ return String(runId == null ? "imported" : runId) + "::" + String(name || ""); }
function getDesign(key){ var d = allDesigns()[String(key || "")]; return d ? normDesign(d) : null; }
function setDesign(key, data){
  key = String(key || ""); if(!key) return null;
  var all = allDesigns(); var d = normDesign(data); d.updatedAt = Date.now(); all[key] = d; writeObj(DES_KEY, all); return d;
}
function deleteDesign(key){ var all = allDesigns(); delete all[String(key || "")]; writeObj(DES_KEY, all); return true; }
/* 按角色名/别名匹配所有定妆；用于生图时追加固定外观。 */
function designsForName(name, runId){
  var want = String(name || "").trim(); if(!want) return [];
  var all = allDesigns(), out = [];
  Object.keys(all).forEach(function(k){
    /* 未提供作用域不猜书；裸键仅作为显式全局定妆兼容。 */
    var sep = k.indexOf("::");
    if(sep >= 0 && (runId == null || k.slice(0, sep) !== String(runId))) return;
    var d = normDesign(all[k]);
    var base = k.indexOf("::") >= 0 ? k.slice(k.indexOf("::") + 2) : k;
    if(base === want || d.aliases.indexOf(want) >= 0) out.push({ key: k, name: base, design: d });
  });
  return out;
}
function promptFor(names, runId){
  names = Array.isArray(names) ? names : [names];
  var lines = [];
  names.forEach(function(nm){
    designsForName(nm, runId).forEach(function(it){
      var d = it.design;
      var bits = [];
      if(d.outfit) bits.push("固定外观/服饰：" + d.outfit);
      if(d.aliases.length) bits.push("别名：" + d.aliases.join("、"));
      if(d.refImg) bits.push("参考图：" + d.refImg);
      if(bits.length) lines.push(String(nm) + "（" + bits.join("；") + "）");
    });
  });
  if(!lines.length) return "";
  return "角色定妆一致性（不得改动固定特征）：" + lines.join("；");
}
var api = { SEQ_KEY: SEQ_KEY, CAT_KEY: CAT_KEY, DES_KEY: DES_KEY, formatId: formatId,
  issue: issue, get: get, list: list, remove: remove, count: count,
  designKey: designKey, getDesign: getDesign, setDesign: setDesign, deleteDesign: deleteDesign,
  allDesigns: allDesigns, designsForName: designsForName, promptFor: promptFor };
if(root) root.RP_IMAGEPACK = api;
if(typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
