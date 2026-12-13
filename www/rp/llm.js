/* 统一读取器 (Unified LLM reader)
 * resolveLegacy：旧键读取链（中改版原样搬入，语义未改）。
 * LLM.v2（llm-v2 W1, 2026-12-13）：nd_llm_v2 结构 schema 1、resolveV2 纯函数、不变式 I1 校验器。
 *   构建默认 LLM_V2_DEFAULT="legacy"：未经用户覆盖时 resolve 一律走 resolveLegacy，线上行为零变化。
 *   v2 的 Key 由 securekey.js PROTECTED["nd_llm_v2"] 加密落盘。 */
var LLM = (function(){
"use strict";
var LLM_V2_DEFAULT = "legacy";
var V2_KEY = "nd_llm_v2", V2_MODE_KEY = "nd_llm_v2_mode", V2_SCHEMA = 1;
var V2_MODES = ["legacy", "shadow", "on"];
var V2_ROLES = ["chat", "distill", "image", "tts", "assist", "assistBackup", "summary", "director", "ppa", "heartbeat", "diag"];
var SPECIAL = {image: "pollinations", tts: "system"};

function read(k, fallback){ try{ return JSON.parse(localStorage.getItem(k) || "null") || fallback; }catch(e){ return fallback; } }
function assigned(role){
  if(typeof LLM_ROLES === "undefined") return null;
  if(typeof LLM_ROLES.getRoles !== "function") return LLM_ROLES.resolve(role);
  var a = LLM_ROLES.getRoles()[role];
  if(!a || !a.pid) return null;
  var p = LLM_ROLES.providerById(a.pid) || {};
  return {base:p.base || "", key:p.key || "", model:a.model || "", connName:p.name || "", provider:p.name || "", source:"role"};
}
function pair(custom, parent){
  return {base:custom.base || parent.base || "", key:custom.base ? (custom.key || "") : (parent.key || ""), model:custom.model || parent.model || "", source:custom.base ? "custom" : parent.source};
}
function resolveLegacy(role, ctx){
  role = role || "chat"; ctx = ctx || {};
  var old = read("nd_api_cfg_v1", {}), chat = assigned("chat") || {base:old.base || "",key:old.key || "",model:old.model || "",source:"legacy"};
  var r = assigned(role);
  if(!r){
    r = Object.assign({}, chat);
    if(role === "distill") { var d=read("nd_distill_llm",{}); r=pair({base:d.baseUrl,key:d.key,model:d.model},chat); }
    if(role === "image") r=pair({base:old.imgBase,key:old.imgKey,model:old.imgModel},chat);
    if(role === "tts") r.model=old.ttsModel || chat.model;
    var rp=read("nd_rp_cfg_v1",{});
    var models={assist:old.asstModel,assistBackup:old.asstBackup,summary:rp.summaryModel,director:rp.directorModel,ppa:rp.ppaModel,heartbeat:read("nd_hb_cfg",{}).model,diag:(function(){try{return localStorage.getItem("nd_ailog_model") || "";}catch(e){return "";}})()};
    if(models[role]) r.model=models[role];
  }
  function binding(value){
    if(typeof value === "string") return read("nd_api_profiles",[]).filter(function(p){return p.name===value;})[0];
    return value;
  }
  var chatBinding=binding(ctx.chat), soulBinding=binding(ctx.soul || ctx.profile);
  if(chatBinding && typeof chatBinding === "object") r=pair(chatBinding,r);
  if(soulBinding && typeof soulBinding === "object") r=pair(soulBinding,r);
  r.role=role; r.connName=r.connName || r.provider || "";
  return r;
}

/* ---------------- v2 ---------------- */
function isObj(o){ return !!o && typeof o === "object" && !Array.isArray(o); }
function str(v){ return v == null ? "" : String(v); }
/* 去重用：trim → 协议/主机小写 → 去末尾 /；路径大小写保留，不补 /v1 (§2.1) */
function normBase(b){
  b = str(b).trim();
  var m = /^([a-z][a-z0-9+.-]*:\/\/)([^\/?#]*)(.*)$/i.exec(b);
  if(m) b = m[1].toLowerCase() + m[2].toLowerCase() + m[3];
  return b.replace(/\/+$/, "");
}
function emptyV2(){
  var roles = {};
  V2_ROLES.forEach(function(r){ roles[r] = null; });
  return {v:2, schema:V2_SCHEMA, rev:0, updatedAt:0, conns:[], roles:roles, params:{timeoutMs:0},
    bindings:{chat:{}, soulDefault:null}, profiles:{}, migratedFrom:null};
}
function connOf(s, id){
  if(!id || !s || !Array.isArray(s.conns)) return null;
  for(var i = 0; i < s.conns.length; i++) if(s.conns[i] && s.conns[i].id === id) return s.conns[i];
  return null;
}
/* 结构校验：errors ⇒ 不可用（走 legacy）；warnings 只记悬空引用，读取时按跟随处理。不含 Key/base。 */
function validate(s){
  var errors = [], warnings = [];
  if(!isObj(s)) return {ok:false, errors:["not-object"], warnings:warnings};
  if(s.v !== 2) errors.push("v");
  if(typeof s.schema !== "number" || s.schema < 1 || s.schema !== Math.floor(s.schema)) errors.push("schema");
  else if(s.schema > V2_SCHEMA) errors.push("schema-newer");
  if(!Array.isArray(s.conns)) errors.push("conns");
  else {
    var seen = {};
    s.conns.forEach(function(c, i){
      if(!isObj(c) || typeof c.id !== "string" || !c.id){ errors.push("conn#" + i); return; }
      if(seen[c.id] || c.id === "pollinations" || c.id === "system") errors.push("conn-dup#" + i);
      seen[c.id] = 1;
      if(typeof c.base !== "string" || typeof c.key !== "string") errors.push("conn-field#" + i);
    });
  }
  if(!isObj(s.roles)) errors.push("roles");
  else V2_ROLES.forEach(function(r){
    var v = s.roles[r];
    if(v == null) return;
    if(!isObj(v) || (v.conn != null && typeof v.conn !== "string") || (v.model != null && typeof v.model !== "string")){ errors.push("role:" + r); return; }
    if(v.conn && v.conn !== SPECIAL[r] && Array.isArray(s.conns) && !connOf(s, v.conn)) warnings.push("dangling-role:" + r);
  });
  if(s.bindings != null && (!isObj(s.bindings) || (s.bindings.chat != null && !isObj(s.bindings.chat)))) errors.push("bindings");
  if(s.profiles != null && !isObj(s.profiles)) errors.push("profiles");
  return {ok:!errors.length, errors:errors, warnings:warnings};
}
/* ctx 规范化 (§1.2)：新形态 chatId/soulProfile；旧形态 chat=档案名|cfg 对象、soul/profile=档案名|cfg 对象 兼容 */
function normCtx(ctx){
  ctx = ctx || {};
  var o = {chatId:null, chatProfile:null, chatCfg:null, soulProfile:null, soulCfg:null};
  if(typeof ctx.chatId === "string" && ctx.chatId) o.chatId = ctx.chatId;
  if(typeof ctx.chat === "string") o.chatProfile = ctx.chat;
  else if(isObj(ctx.chat)) o.chatCfg = ctx.chat;
  if(typeof ctx.soulProfile === "string" && ctx.soulProfile) o.soulProfile = ctx.soulProfile;
  var sv = ctx.soul || ctx.profile;
  if(typeof sv === "string"){ if(!o.soulProfile) o.soulProfile = sv; }
  else if(isObj(sv)) o.soulCfg = sv;
  return o;
}
function fromConn(c, model){
  return {base:c ? str(c.base) : "", key:c ? str(c.key) : "", model:str(model), connId:c ? c.id : null, connName:c ? str(c.name) : ""};
}
/* 纯函数：不读不写存储、不改入参。优先级 soul 档案 > chat 覆盖 > roles[role] > 跟随 chat。
 * 连接存在但 key 空 ⇒ 返回该连接 base + 空 key，绝不借别的连接的 Key (§1.2 Key 判定统一)。 */
function resolveV2(s, role, ctx){
  role = role || "chat";
  var c = normCtx(ctx), notes = [];
  var roles = isObj(s && s.roles) ? s.roles : {}, bindings = isObj(s && s.bindings) ? s.bindings : {}, profiles = isObj(s && s.profiles) ? s.profiles : {};
  var cv = roles.chat, chatConn = isObj(cv) ? connOf(s, cv.conn) : null;
  if(isObj(cv) && cv.conn && !chatConn) notes.push("dangling-conn:chat");
  var chat = fromConn(chatConn, isObj(cv) ? cv.model : "");
  var r, follow = false, source = "v2", v = roles[role];
  if(role === "chat") r = Object.assign({}, chat);
  else if(!isObj(v)){ r = Object.assign({}, chat); follow = true; }
  else if(v.conn == null || v.conn === ""){ r = Object.assign({}, chat); r.model = str(v.model) || chat.model; }
  else if(SPECIAL[role] && v.conn === SPECIAL[role]) r = {base:"", key:"", model:str(v.model), connId:v.conn, connName:v.conn === "system" ? "系统朗读" : "Pollinations"};
  else {
    var cn = connOf(s, v.conn);
    if(cn) r = fromConn(cn, v.model);
    else { r = Object.assign({}, chat); follow = true; notes.push("dangling-conn:" + role); }
  }
  if(role === "tts" && isObj(v) && v.voice != null) r.voice = str(v.voice);
  function viaV2(b, label){
    if(!isObj(b)) return;
    if(typeof b.profile === "string"){
      var p = profiles[b.profile];
      if(!isObj(p)){ notes.push("missing-profile:" + label); return; }
      b = p;
    }
    if(b.conn){
      var bc = connOf(s, b.conn);
      if(!bc){ notes.push("dangling-conn:" + label); return; }
      r.base = str(bc.base); r.key = str(bc.key); r.connId = bc.id; r.connName = str(bc.name); source = "v2";
    }
    if(b.model) r.model = str(b.model);
    follow = false;
  }
  function viaCfg(cfg){ /* 旧形态 cfg 对象：沿用 pair() 配对语义；结果不受 I1 约束，source=custom */
    if(cfg.base){ r.base = str(cfg.base); r.key = str(cfg.key); r.connId = null; r.connName = ""; source = "custom"; }
    if(cfg.model) r.model = str(cfg.model);
    follow = false;
  }
  if(c.chatId && isObj(bindings.chat)) viaV2(bindings.chat[c.chatId], "chat");
  if(c.chatProfile) viaV2({profile:c.chatProfile}, "chat");
  if(c.chatCfg) viaCfg(c.chatCfg);
  if(c.soulProfile){
    if(isObj(profiles[c.soulProfile])) viaV2({profile:c.soulProfile}, "soul");
    else { notes.push("missing-profile:soul"); viaV2(bindings.soulDefault, "soulDefault"); }
  }
  if(c.soulCfg) viaCfg(c.soulCfg);
  r.role = role; r.source = source; r.follow = follow; r.provider = r.connName;
  if(notes.length) r.notes = notes;
  return r;
}
/* 不变式 I1：(base,key) 等于某个 conns[i] 的 (base,key)，或二者皆空 */
function checkI1(s, r){
  if(!r) return false;
  var b = str(r.base), k = str(r.key);
  if(!b && !k) return true;
  var cs = (s && Array.isArray(s.conns)) ? s.conns : [];
  for(var i = 0; i < cs.length; i++) if(isObj(cs[i]) && str(cs[i].base) === b && str(cs[i].key) === k) return true;
  return false;
}
/* 11 用途 × {无 ctx, 每个 chatId 绑定, 每个档案名}；违例只记用途名与 ctx 标签，不含 Key/base */
function verifyI1(s, resolver){
  resolver = resolver || resolveV2;
  var b = isObj(s && s.bindings) ? s.bindings : {}, pf = isObj(s && s.profiles) ? s.profiles : {};
  var ctxs = [{label:"", ctx:{}}];
  Object.keys(isObj(b.chat) ? b.chat : {}).forEach(function(id){ ctxs.push({label:"chat:" + id, ctx:{chatId:id}}); });
  Object.keys(pf).forEach(function(n){ ctxs.push({label:"profile:" + n, ctx:{soulProfile:n}}); });
  var violations = [], checked = 0;
  V2_ROLES.forEach(function(role){
    ctxs.forEach(function(x){
      checked++;
      var r = null;
      try{ r = resolver(s, role, x.ctx); }catch(e){ r = null; }
      if(!checkI1(s, r)) violations.push({role:role, ctx:x.label});
    });
  });
  return {ok:!violations.length, checked:checked, violations:violations};
}
/* 模式：用户覆盖(by=user) > 构建默认；by=auto 只允许降级到 legacy（W4 完善重新评估） */
function getMode(){
  var m = read(V2_MODE_KEY, null);
  if(isObj(m) && V2_MODES.indexOf(m.mode) >= 0){
    if(m.by === "user") return m.mode;
    if(m.by === "auto" && m.mode === "legacy") return "legacy";
  }
  return LLM_V2_DEFAULT;
}
/* 只有 mode=on 且 v2 结构有效（含 schema 不高于本版本）才返回；否则 null ⇒ legacy，本版本绝不改写 */
function v2State(){
  if(getMode() !== "on") return null;
  var s = read(V2_KEY, null);
  return validate(s).ok ? s : null;
}

function resolve(role, ctx){
  var s = v2State();
  return s ? resolveV2(s, role || "chat", ctx) : resolveLegacy(role, ctx);
}
function syncChat(c){
  if(typeof LLM_ROLES === "undefined") return true;
  var pid=LLM_ROLES.addProvider({name:"对话连接",base:c.base,key:c.key,models:read("nd_models",[])});
  return LLM_ROLES.setRole("chat",pid,c.model);
}
function config(){ return Object.assign({},read("nd_api_cfg_v1",{}),resolve("chat")); }
return {resolve:resolve, resolveLegacy:resolveLegacy, syncChat:syncChat, config:config,
  v2:{KEY:V2_KEY, MODE_KEY:V2_MODE_KEY, SCHEMA:V2_SCHEMA, DEFAULT_MODE:LLM_V2_DEFAULT, MODES:V2_MODES.slice(), ROLES:V2_ROLES.slice(),
    empty:emptyV2, normBase:normBase, validate:validate, normCtx:normCtx, resolve:resolveV2,
    checkI1:checkI1, verifyI1:verifyI1, mode:getMode, state:v2State}};
})();
function llmNeedCfg(role){
  var names={chat:"对话",distill:"小说整理",assist:"小助手",tts:"朗读",image:"配图",summary:"记忆摘要",director:"导演",ppa:"剧情推进",heartbeat:"心跳",diag:"诊断"};
  var msg="还没设置" + (names[role] || "对话") + "模型";
  var action={label:"去设置",text:"去设置",onClick:function(){ if(typeof setNav === "function") setNav("settings","api"); }};
  if(typeof rpToast === "function") rpToast(msg,action);
  return msg + "，请去设置补地址、Key 和模型";
}
