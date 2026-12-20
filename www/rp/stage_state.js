/* 舞台存档 schema（RP_STAGE_STATE）：把原著线/角色/记忆槽/定妆/组件选择打成带版本的
 * 可校验 JSON，导出导入不依赖远程服务。只接受白名单字段，深拷贝并限制大小。 */
(function(root){
"use strict";
var SCHEMA = "fusheng.stageState", VERSION = 1, MAX_BYTES = 500000;
function clone(o){ try{ return JSON.parse(JSON.stringify(o)); }catch(e){ return null; } }
function safeObj(o){ return (o && typeof o === "object" && !Array.isArray(o)) ? o : {}; }
function truncObj(o, depth, maxStr){
  o = safeObj(o); var out = {}; depth = depth || 0; maxStr = maxStr || 4000;
  Object.keys(o).slice(0, 80).forEach(function(k){
    if(k === "__proto__" || k === "constructor" || k === "prototype") return;
    var v = o[k];
    if(v == null || typeof v === "number" || typeof v === "boolean") out[k] = v;
    else if(typeof v === "string") out[k] = v.slice(0, maxStr);
    else if(depth < 4 && typeof v === "object") out[k] = Array.isArray(v) ? v.slice(0, 200).map(function(x){ return (typeof x === "string") ? x.slice(0, maxStr) : (typeof x === "number" || typeof x === "boolean" || x == null ? x : null); }) : truncObj(v, depth + 1, maxStr);
  });
  return out;
}
function normalize(state){
  state = safeObj(state);
  return { schema: SCHEMA, version: VERSION, exportedAt: Number(state.exportedAt) || Date.now(),
    runId: String(state.runId || ""), name: String(state.name || ""), chatKey: String(state.chatKey || ""),
    worldTick: truncObj(state.worldTick || {}), branch: truncObj(state.branch || {}), identity: truncObj(state.identity || {}),
    memorySlots: truncObj(state.memorySlots || {}), characterDesign: truncObj(state.characterDesign || {}),
    components: Array.isArray(state.components) ? state.components.map(String).slice(0, 60) : [] };
}
function validate(state){
  if(!state || typeof state !== "object" || Array.isArray(state)) return { ok: false, error: "不是对象" };
  if(state.schema !== SCHEMA) return { ok: false, error: "schema 不匹配" };
  if(Number(state.version) !== VERSION) return { ok: false, error: "版本不支持" };
  var size = 0; try{ size = JSON.stringify(state).length; }catch(e){ return { ok: false, error: "无法序列化" }; }
  if(size > MAX_BYTES) return { ok: false, error: "状态过大" };
  return { ok: true, error: "" };
}
function build(payload){
  var p = safeObj(payload);
  var st = normalize({ exportedAt: Date.now(), runId: p.runId, name: p.name, chatKey: p.chatKey,
    worldTick: p.worldTick, branch: p.branch, identity: p.identity, memorySlots: p.memorySlots,
    characterDesign: p.characterDesign, components: p.components });
  return st;
}
function serialize(state){ var st = normalize(state); return JSON.stringify(st, null, 2); }
function parse(text){
  try{
    var o = (typeof text === "string") ? JSON.parse(text) : text;
    var v = validate(o);
    if(!v.ok) return { ok: false, error: v.error, state: null };
    return { ok: true, error: "", state: normalize(o) };
  }catch(e){ return { ok: false, error: "JSON 解析失败", state: null }; }
}
function summary(state){
  var st = normalize(state); var ms = safeObj(st.memorySlots);
  var filled = Object.keys(ms).filter(function(k){ return String(ms[k] || "").trim(); }).length;
  var nComp = st.components.length;
  var nEv = st.worldTick && st.worldTick.events ? Object.keys(st.worldTick.events).length : 0;
  return { runId: st.runId, name: st.name, memoryFilled: filled, components: nComp, events: nEv,
    branch: !!(st.branch && st.branch.active) };
}
var api = { SCHEMA: SCHEMA, VERSION: VERSION, MAX_BYTES: MAX_BYTES, normalize: normalize,
  validate: validate, build: build, serialize: serialize, parse: parse, summary: summary };
if(root) root.RP_STAGE_STATE = api;
if(typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
