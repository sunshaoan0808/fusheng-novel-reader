/* 角色卡字段本地覆盖层 (2026-12-04, 小助手能力补缺):
 * 原著卡 (蒸馏 run 的 rp_cards / 蒸馏包卡 / 导入卡) 是管线或外部数据, 本体只读;
 * 用户要改的字段 (如给林冲补 ooc_redline) 存 localStorage 覆盖层
 * nd_card_override_<runId>, 结构 {v, fields:{角色名:{字段:值}}}。
 * 在 RP.findCard 出口统一合并 (与 RP_WCOVERRIDE 在 getWorldcard 出口合并同范式):
 * 聊天/导演提示组装、画像、连续性检查、卡面展示全部自动读到覆盖后的值,
 * 原始数据对象永不被改 (有覆盖时 findCard 返回克隆, 无覆盖时原样返回)。
 * 自创卡不走这里 (RP_WRITER 本体可直改)。 */
var RP_CARDOVERRIDE = (function(){
"use strict";

function key(runId){ return "nd_card_override_" + runId; }
function norm(o){
  return {v: 1, fields: (o && typeof o.fields === "object" && o.fields) ? o.fields : {}};
}
/* 解析缓存: findCard 是热路径, 原始串不变就复用解析结果 */
var cache = {};
function load(runId){
  var raw = null;
  try{ raw = localStorage.getItem(key(runId)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!raw) return norm(null);
  var c = cache[runId];
  if(c && c.raw === raw) return c.ov;
  var ov;
  try{ ov = norm(JSON.parse(raw)); }catch(e){ return norm(null); }
  cache[runId] = {raw: raw, ov: ov};
  return ov;
}
function save(runId, ov){
  try{ localStorage.setItem(key(runId), JSON.stringify(norm(ov))); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  delete cache[runId];
}
function has(runId){
  try{ return !!localStorage.getItem(key(runId)); }catch(e){ return false; }
}
/* 某角色的覆盖字段表 {field: value}; 无覆盖返回 null */
function fieldsFor(runId, name){
  if(!runId || !name) return null;
  var f = load(runId).fields[name];
  if(!f || typeof f !== "object") return null;
  return Object.keys(f).length ? f : null;
}
function setField(runId, name, field, value){
  var ov = load(runId);
  var f = ov.fields[name] || {};
  f[field] = String(value == null ? "" : value);
  ov.fields[name] = f;
  save(runId, ov);
}
function clearField(runId, name, field){
  var ov = load(runId);
  var f = ov.fields[name];
  if(f && typeof f === "object"){
    delete f[field];
    if(!Object.keys(f).length) delete ov.fields[name];
  }
  save(runId, ov);
}
/* 合并出口: 无覆盖原样返回 (同一引用, 下游行为零变化);
 * 有覆盖返回浅克隆: fields 换成合并后的新对象, 并挂 fieldOverrides
 * 供卡面展示标「已改」。绝不改动入参卡与其 fields。 */
function apply(runId, card){
  if(!card || !card.name) return card;
  var f = fieldsFor(runId, card.name);
  if(!f) return card;
  var out = {};
  /* 安全审计 F-P1: 卡体/字段来自导入卡(不可信)，__proto__/constructor/prototype
   * 不得随拷贝带入本地对象（否则读缺失字段会拿到伪造值）。只拷自有键。 */
  Object.keys(card).forEach(function(k){
    if(k === "__proto__" || k === "constructor" || k === "prototype") return;
    out[k] = card[k];
  });
  var nf = {};
  var src = card.fields || {};
  Object.keys(src).forEach(function(k2){
    if(k2 === "__proto__" || k2 === "constructor" || k2 === "prototype") return;
    nf[k2] = src[k2];
  });
  var fov = {};
  Object.keys(f).forEach(function(k3){
    if(k3 === "__proto__" || k3 === "constructor" || k3 === "prototype") return;
    nf[k3] = f[k3]; fov[k3] = f[k3];
  });
  out.fields = nf;
  out.fieldOverrides = fov;
  return out;
}

return {key: key, load: load, save: save, has: has,
  fieldsFor: fieldsFor, setField: setField, clearField: clearField, apply: apply};
})();
