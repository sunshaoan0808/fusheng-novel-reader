/* 统一读取器 (Unified LLM reader)
 * resolveLegacy：旧键读取链（中改版原样搬入，语义未改）。
 * LLM.v2（llm-v2 W1, 2026-12-13）：nd_llm_v2 结构 schema 1、resolveV2 纯函数、不变式 I1 校验器。
 *   构建默认 LLM_V2_DEFAULT="legacy"：未经用户覆盖时 resolve 一律走 resolveLegacy，线上行为零变化。
 *   W3：mode=on 时 save*() 单次写 v2 后同步投影镜像（nd_api_cfg_v1 永久镜像）；启动一致性校验；
 *   nd_llm_v2_mig.alerts 为 20 条环形缓冲。默认 mode 仍 legacy，零行为变化。
 *   W4：mode 三态切换（legacy/shadow/on，用户覆盖 > 构建默认；by=auto 换版本重评估）、
 *   §3.3 降级检测与回流重迁（镜像签名不一致才回流，迁移后未同步不误判）、§3.4 恢复迁移前备份。
 *   设置页高级折叠区最小 UI 在 rp/llm_adv.js，只调 LLM.v2 API，不直接读写存储。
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
/* ---------------- W2：旧键 → v2 迁移（§2） ---------------- */
var V2_BAK_KEY = "nd_llm_v2_bak", V2_MIG_KEY = "nd_llm_v2_mig", V2_BAK_LAST_KEY = "nd_llm_v2_bak_last";
var LEGACY_KEYS = ["nd_api_cfg_v1", "nd_llm_providers_v1", "nd_llm_roles_v1", "nd_api_profiles", "nd_distill_llm",
  "nd_models", "nd_rp_cfg_v1", "nd_hb_cfg", "nd_ailog_model"];
var SOUL_PREFIX = "nd_soul_profile_", SEC_MARK = "__nd_sec";
function lsGet(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
function lsPut(k, v){ try{ localStorage.setItem(k, v); return true; }catch(e){ return false; } }
function rawRead(k){
  try{ if(typeof RP_SECURE !== "undefined" && RP_SECURE && typeof RP_SECURE.rawGet === "function") return RP_SECURE.rawGet(k); }catch(e){}
  return lsGet(k);
}
function rawWrite(k, v){
  try{ if(typeof RP_SECURE !== "undefined" && RP_SECURE && typeof RP_SECURE.rawSet === "function") return RP_SECURE.rawSet(k, String(v)) !== false; }catch(e){}
  return lsPut(k, String(v));
}
/* FNV-1a：srcHash / 确定性 id 用；不引入随机数，保证同一 snapshot 输出字节稳定 */
function fnv1a(s){ s = String(s); var h = 0x811c9dc5; for(var i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return ("0000000" + h.toString(16)).slice(-8); }
function scrub(v){
  if(Array.isArray(v)) return v.map(scrub);
  if(isObj(v)){ var o = {}; Object.keys(v).forEach(function(k){ if(k !== "key") o[k] = scrub(v[k]); }); return o; }
  return v;
}
function canon(v){
  if(Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  if(isObj(v)) return "{" + Object.keys(v).sort().map(function(k){ return JSON.stringify(k) + ":" + canon(v[k]); }).join(",") + "}";
  return JSON.stringify(v == null ? null : v);
}
function jparse(s){ if(s == null) return null; if(typeof s !== "string") return s; try{ return JSON.parse(s); }catch(e){ return null; } }
function arrOf(v){ return Array.isArray(v) ? v : []; }
function objOf(v){ return isObj(v) ? v : {}; }
function legacyKeyList(){
  var out = LEGACY_KEYS.slice();
  try{
    var n = localStorage.length || 0;
    for(var i = 0; i < n; i++){ var k = localStorage.key(i); if(k && k.indexOf(SOUL_PREFIX) === 0 && out.indexOf(k) < 0) out.push(k); }
  }catch(e){}
  return out;
}
/* R7/M9：源键带 __nd_sec 标记、注回后 Key 仍为空 = 解密失败（只记槽位，不记 Key） */
function brokenSlots(raw, plain){
  var out = {};
  function objCheck(k){
    var r = raw[k];
    if(typeof r !== "string" || r.indexOf(SEC_MARK) < 0) return;
    var pr = jparse(r), p = jparse(plain[k]), slots = [];
    if(isObj(pr) && pr[SEC_MARK] && !(isObj(p) && p.key)) slots.push("key");
    if(isObj(pr) && pr[SEC_MARK + "_img"] && !(isObj(p) && p.imgKey)) slots.push("imgKey");
    if(slots.length) out[k] = slots;
  }
  function arrCheck(k){
    var r = raw[k];
    if(typeof r !== "string" || r.indexOf(SEC_MARK) < 0) return;
    var pr = jparse(r), p = jparse(plain[k]);
    if(!Array.isArray(pr)) return;
    var pa = Array.isArray(p) ? p : [], slots = [];
    pr.forEach(function(x, i){ if(isObj(x) && x[SEC_MARK] && !(isObj(pa[i]) && pa[i].key)) slots.push("i:" + i); });
    if(slots.length) out[k] = slots;
  }
  objCheck("nd_api_cfg_v1"); objCheck("nd_distill_llm");
  arrCheck("nd_llm_providers_v1"); arrCheck("nd_api_profiles");
  return out;
}
/* snapshot：一次性读出全部旧键。raw = 落盘原串（备份用，绕过注回）；plain = 注回 Key 后的明文视图（迁移用） */
function snapshot(){
  var keys = legacyKeyList(), raw = {}, plain = {}, present = [];
  keys.forEach(function(k){
    var r = rawRead(k); raw[k] = r;
    if(r != null) present.push(k);
    var p = null;
    try{ p = localStorage.getItem(k); }catch(e){ p = r; }
    plain[k] = p;
  });
  var prov = jparse(plain.nd_llm_providers_v1), profs = jparse(plain.nd_api_profiles), models = jparse(plain.nd_models);
  var sn = {
    api: objOf(jparse(plain.nd_api_cfg_v1)), providers: arrOf(prov), roles: objOf(jparse(plain.nd_llm_roles_v1)),
    profiles: arrOf(profs), distill: objOf(jparse(plain.nd_distill_llm)), models: arrOf(models),
    rp: objOf(jparse(plain.nd_rp_cfg_v1)), hb: objOf(jparse(plain.nd_hb_cfg)),
    ailog: typeof plain.nd_ailog_model === "string" ? plain.nd_ailog_model : "", soul: {}
  };
  keys.forEach(function(k){ if(k.indexOf(SOUL_PREFIX) === 0 && plain[k] != null) sn.soul[k.slice(SOUL_PREFIX.length)] = String(plain[k]); });
  var hashInput = {api:sn.api, providers:sn.providers, roles:sn.roles, profiles:sn.profiles, distill:sn.distill,
    models:sn.models, rp:sn.rp, hb:sn.hb, ailog:sn.ailog, soul:sn.soul};
  sn.__hash = fnv1a(canon(scrub(hashInput)));
  sn.__broken = brokenSlots(raw, plain);
  return {keys:keys, present:present, raw:raw, snap:sn, hash:sn.__hash};
}
function hasAnySource(sn){
  var api = objOf(sn.api), d = objOf(sn.distill), rp = objOf(sn.rp), hb = objOf(sn.hb);
  if(arrOf(sn.providers).some(function(p){ return isObj(p) && (str(p.base) || str(p.key)); })) return true;
  if(str(api.base) || str(api.key) || str(api.imgBase) || str(api.imgKey) || str(api.asstModel) || str(api.asstBackup) || str(api.ttsModel)) return true;
  if(str(d.baseUrl) || str(d.key) || str(d.model)) return true;
  if(arrOf(sn.profiles).length || Object.keys(objOf(sn.soul)).length) return true;
  var rs = objOf(sn.roles);
  for(var r in rs){ if(isObj(rs[r]) && (rs[r].pid || rs[r].model)) return true; }
  return !!(str(rp.summaryModel) || str(rp.directorModel) || str(rp.ppaModel) || str(hb.model) || str(sn.ailog));
}
/* 纯函数迁移 (§2.2/§2.3)。不读不写存储，不生成时间戳/随机数：相同输入必然深相等。
 * 输出只含 conn/roles/params/bindings/profiles/migratedFrom；Key 只在 conns[i].key（落盘由 securekey 加密）。 */
function migrateV2(sn){
  sn = objOf(sn);
  var api = objOf(sn.api), provs = arrOf(sn.providers), oldRoles = objOf(sn.roles), profs = arrOf(sn.profiles),
      distill = objOf(sn.distill), models = arrOf(sn.models), rp = objOf(sn.rp), hb = objOf(sn.hb),
      ailog = str(sn.ailog), broken = objOf(sn.__broken);
  var conns = [], byDedup = {}, aliases = {}, notes = [], conflicts = [], alerts = [], seq = 0, order = 0;
  function brokenAt(k, slot){ return !!(Array.isArray(broken[k]) && broken[k].indexOf(slot) >= 0); }
  function addConn(src){
    var base = str(src.base).trim(), key = str(src.key);
    if(!base) return null;
    var dk = normBase(base) + "\u0001" + key, ex = byDedup[dk];
    if(ex){
      if(src.id) aliases[src.id] = ex.id;
      if(arrOf(src.models).length) ex.models = uniq(ex.models.concat(src.models));
      if(src.keyBroken) ex.keyBroken = true;
      ex._src.push(src);
      return ex;
    }
    var id = src.id ? String(src.id) : ("c_" + fnv1a(normBase(base) + "|" + (src.label || "src") + "|" + (seq++)));
    while(connById(conns, id)) id += "_";
    var name = str(src.name) || "未命名连接";
    if(conns.some(function(x){ return x.name === name; })) name += "（配置档）";
    var c = {id:id, name:name, base:base, key:key, models:uniq(arrOf(src.models).slice()), modelsAt:0, kind:"openai"};
    if(!key) c.incomplete = true;
    if(src.keyBroken) c.keyBroken = true;
    c._src = [src]; conns.push(c); byDedup[dk] = c;
    if(src.id) aliases[src.id] = id;
    return c;
  }
  provs.forEach(function(p, i){
    if(!isObj(p)) return;
    addConn({id:typeof p.id === "string" ? p.id : null, name:p.name, base:p.base, key:p.key,
      models:arrOf(p.models), label:"provider", idx:order++, source:"provider",
      keyBroken:brokenAt("nd_llm_providers_v1", "i:" + i)});
  });
  var apiConn = addConn({name:"主表单", base:api.base, key:api.key, label:"main", idx:order++, source:"main",
    keyBroken:brokenAt("nd_api_cfg_v1", "key")});
  var dConn = str(distill.baseUrl) ? addConn({name:"小说整理", base:distill.baseUrl, key:distill.key, label:"distill",
    idx:order++, source:"distill", keyBroken:brokenAt("nd_distill_llm", "key")}) : null;
  var imgConn = str(api.imgBase) ? addConn({name:"配图", base:api.imgBase, key:api.imgKey, label:"image",
    idx:order++, source:"image", keyBroken:brokenAt("nd_api_cfg_v1", "imgKey")}) : null;
  var profiles = {};
  profs.forEach(function(p, i){
    if(!isObj(p) || !str(p.name)) return;
    var name = str(p.name), entry = {conn:null, model:str(p.model), incomplete:false};
    if(str(p.base)){
      var c = addConn({name:name, base:p.base, key:p.key, label:"profile:" + name, idx:order++, source:"profile",
        keyBroken:brokenAt("nd_api_profiles", "i:" + i)});
      if(c){ entry.conn = c.id; entry.incomplete = !c.key; }
    }else if(p.dangling || p.conn || p.pid){ entry.dangling = true; }
    profiles[name] = entry;
  });
  var roles = {}, oldChat = isObj(oldRoles.chat) ? oldRoles.chat : null;
  V2_ROLES.forEach(function(r){ roles[r] = null; });
  var chatPid = oldChat && typeof oldChat.pid === "string" ? oldChat.pid : null;
  var roleChat = chatPid && aliases[chatPid] ? connById(conns, aliases[chatPid]) : null;
  var roleChatModel = oldChat ? str(oldChat.model) : "", apiModel = str(api.model);
  if(chatPid && !roleChat) notes.push("对话连接已删除，按主表单的设置");
  var apiCover = !!(str(api.base) && str(api.key) && apiModel);
  if(roleChat){
    roles.chat = {conn:roleChat.id, model:roleChatModel || apiModel};
    if(apiCover && apiConn && (roleChat.id !== apiConn.id || apiModel !== roleChatModel)){
      roles.chat = {conn:apiConn.id, model:apiModel};
      conflicts.push({rule:"R1", role:"chat", kept:apiConn.name, dropped:roleChat.name + (roleChatModel ? "/" + roleChatModel : "")});
      notes.push("已按主表单的设置使用 " + apiConn.name + "，原来的 " + roleChat.name + " 仍在连接列表里");
      alerts.push({kind:"conflict", role:"chat"});
    }
  }else if(apiConn){
    roles.chat = {conn:apiConn.id, model:apiModel};
  }
  if(roles.chat && roles.chat.conn && models.length){
    var cc = connById(conns, roles.chat.conn);
    if(cc && !cc.models.length) cc.models = uniq(models.slice()); /* M5 */
  }
  ["distill", "image", "tts", "assist", "assistBackup", "summary", "director", "ppa", "heartbeat", "diag"].forEach(function(role){
    var rv = isObj(oldRoles[role]) ? oldRoles[role] : null;
    if(!rv || !rv.pid) return;
    var cid = aliases[rv.pid];
    if(!cid){ notes.push("用途 " + role + " 指向已删除的连接，已忽略"); return; }
    if(chatPid && rv.pid === chatPid) roles[role] = {conn:null, model:str(rv.model)}; /* M3 跟随化 */
    else roles[role] = {conn:cid, model:str(rv.model)};
    if(role === "tts" && api.ttsVoice) roles[role].voice = str(api.ttsVoice);
  });
  if(!roles.distill){
    if(str(distill.baseUrl)) roles.distill = {conn:dConn ? dConn.id : null, model:str(distill.model)};
    else if(str(distill.model)) roles.distill = {conn:null, model:str(distill.model)};
  }
  if(!roles.image){
    var imgSrc = str(api.imgSrc), imgModel = str(api.imgModel);
    if(imgSrc === "api") roles.image = {conn:imgConn ? imgConn.id : null, model:imgModel};
    else if(imgSrc) roles.image = {conn:"pollinations", model:imgModel};
    else if(imgModel) roles.image = {conn:null, model:imgModel};
  }
  if(!roles.tts){
    var tm = str(api.ttsModel), tv = str(api.ttsVoice);
    if(tm) roles.tts = {conn:null, model:tm};
    else if(tv) roles.tts = {conn:"system", model:"", voice:tv};
    if(roles.tts && tv) roles.tts.voice = tv;
  }
  var aux = {assist:api.asstModel, assistBackup:api.asstBackup, summary:rp.summaryModel, director:rp.directorModel,
    ppa:rp.ppaModel, heartbeat:hb.model, diag:ailog};
  Object.keys(aux).forEach(function(role){ if(!roles[role] && str(aux[role])) roles[role] = {conn:null, model:str(aux[role])}; });
  var tmo = api.timeoutMs;
  var timeoutMs = (typeof tmo === "number" && isFinite(tmo) && tmo > 0) ? Math.floor(tmo) : 0; /* M11 */
  var bindings = {chat:{}, soulDefault:null}, soul = objOf(sn.soul);
  Object.keys(soul).sort().forEach(function(id){
    var name = str(soul[id]).trim();
    if(!name) return;
    if(!profiles[name]){
      notes.push("聊天 " + id + " 的配置档 " + name + " 不存在，已丢弃");
      alerts.push({kind:"binding-dropped", role:"chat"});
      return;
    }
    bindings.chat[id] = {profile:name};
  });
  if(profs.length && isObj(profs[0]) && str(profs[0].name) && profiles[str(profs[0].name)]) bindings.soulDefault = {profile:str(profs[0].name)};
  conns.forEach(function(c){
    if(c._src.length < 2) return;
    var best = null, bn = -1, bi = 1e9;
    c._src.forEach(function(src){
      var n = 0;
      if(src.id) V2_ROLES.forEach(function(r){ var rv = r === "chat" ? oldChat : oldRoles[r]; if(isObj(rv) && rv.pid === src.id) n++; });
      var idx = typeof src.idx === "number" ? src.idx : 0;
      if(n > bn || (n === bn && idx < bi)){ best = src; bn = n; bi = idx; }
    });
    if(best && str(best.name)) c.name = str(best.name); /* R6 */
  });
  conns.forEach(function(c){
    if(!c.keyBroken) return;
    var hit = null;
    V2_ROLES.forEach(function(r){ if(!hit && isObj(roles[r]) && roles[r].conn === c.id) hit = r; });
    alerts.push({kind:"key-broken", role:hit || "chat"}); /* M9：Key 读不出 ⇒ 标记连接，状态条提示重填 */
  });
  var out = emptyV2();
  out.conns = conns.map(function(c){
    var o = {id:c.id, name:c.name, base:c.base, key:c.key, models:c.models.slice(), modelsAt:0, kind:"openai"};
    if(c.incomplete) o.incomplete = true;
    if(c.keyBroken) o.keyBroken = true;
    return o;
  });
  out.roles = roles;
  out.params = {timeoutMs:timeoutMs};
  out.bindings = bindings;
  out.profiles = profiles;
  out.migratedFrom = {at:0, appVer:"", srcHash:{all:str(sn.__hash)}, notes:notes, conflicts:conflicts, aliases:aliases, alerts:alerts};
  return out;
}
function connById(cs, id){ for(var i = 0; i < cs.length; i++) if(cs[i] && cs[i].id === id) return cs[i]; return null; }
function uniq(a){ var o = [], seen = {}; a.forEach(function(x){ if(!seen[x]){ seen[x] = 1; o.push(x); } }); return o; }

/* 模式：用户覆盖(by=user) > 构建默认；by=auto 是系统回退，只允许 legacy，
 * 但换版本（构建默认已变）时重新评估一次，不让一次自动回退永久钉死。 */
function getMode(){
  var m = read(V2_MODE_KEY, null);
  if(isObj(m) && V2_MODES.indexOf(m.mode) >= 0){
    if(m.by === "user") return m.mode;
    if(m.by === "auto" && m.mode === "legacy"){
      if(m.def == null || m.def === LLM_V2_DEFAULT) return "legacy";
      return LLM_V2_DEFAULT;
    }
  }
  return LLM_V2_DEFAULT;
}
/* 写模式覆盖：by=user 用户亲手切换；by=auto 系统回退（记录当时的构建默认 def 供重评估）。 */
function setMode(mode, opts){
  opts = opts || {};
  if(V2_MODES.indexOf(mode) < 0) return {ok:false, err:"bad-mode"};
  var by = opts.by === "auto" ? "auto" : "user";
  var now = typeof opts.now === "number" ? opts.now : Date.now();
  var rec = {mode:mode, by:by, at:now};
  if(by === "auto") rec.def = LLM_V2_DEFAULT;
  if(!lsPut(V2_MODE_KEY, JSON.stringify(rec))) return {ok:false, err:"write"};
  return {ok:true, mode:mode, by:by, at:now};
}
/* 高级区读取用：当前生效模式 + 构建默认 + 原始覆盖记录（不暴露任何 Key/base） */
function modeInfo(){
  var rec = read(V2_MODE_KEY, null);
  return {mode:getMode(), build:LLM_V2_DEFAULT,
    record:isObj(rec) ? {mode:str(rec.mode), by:str(rec.by), at:typeof rec.at === "number" ? rec.at : 0} : null};
}
function backupInfo(){
  var b = read(V2_BAK_KEY, null);
  return isObj(b) ? {at:typeof b.at === "number" ? b.at : 0, n:isObj(b.keys) ? Object.keys(b.keys).length : 0} : null;
}
/* 只有 mode=on 且 v2 结构有效（含 schema 不高于本版本）才返回；否则 null ⇒ legacy，本版本绝不改写 */
function v2State(){
  if(getMode() !== "on") return null;
  var s = read(V2_KEY, null);
  return validate(s).ok ? s : null;
}
function migState(){ var m = read(V2_MIG_KEY, null); return isObj(m) ? m : {}; }
function saveMig(m){ return lsPut(V2_MIG_KEY, JSON.stringify(m)); }
/* 校验用的 ctx 对：v2 用新形态，legacy 用旧形态（chat=档案名/soul=档案名），两边应得同结果 */
function ctxPairs(sn){
  var pairs = [{label:"", v2:{}, legacy:{}}];
  var soul = objOf(sn.soul), profs = objOf(sn.profiles);
  Object.keys(profs).sort().forEach(function(name){ pairs.push({label:"profile:" + name, v2:{soulProfile:name}, legacy:{soul:name}}); });
  Object.keys(soul).sort().forEach(function(id){
    var name = str(soul[id]).trim();
    if(name && profs[name]) pairs.push({label:"chat:" + id, v2:{chatId:id}, legacy:{chat:name}});
  });
  return pairs;
}
/* 11 用途 × {无 ctx, 每个档案名, 每个 chatId 绑定} 比对 (base,key,model)；差异条目不含 Key/base。
 * 已声明差异：image→pollinations、tts→system、R1 裁决后的 chat 与跟随化用途。 */
function diffList(v2, pairs, opts){
  opts = opts || {};
  var diffs = [];
  V2_ROLES.forEach(function(role){
    pairs.forEach(function(p){
      var a = null, b = null;
      try{ a = resolveV2(v2, role, p.v2); }catch(e){ a = null; }
      try{ b = resolveLegacy(role, p.legacy); }catch(e){ b = null; }
      if(!a || !b){ diffs.push({role:role, ctx:p.label, why:"throw"}); return; }
      if(str(a.base) === str(b.base) && str(a.key) === str(b.key) && str(a.model) === str(b.model)) return;
      var ok = false;
      if(role === "image" && a.connId === "pollinations") ok = true;
      if(role === "tts" && a.connId === "system") ok = true;
      if(opts.chatConflict && p.label === "" && (role === "chat" || a.follow)) ok = true;
      if(!ok) diffs.push({role:role, ctx:p.label, v2:{base:!!str(a.base), model:str(a.model)}, legacy:{base:!!str(b.base), model:str(b.model)}});
    });
  });
  return diffs;
}
/* §2.4 步骤日志 + 断点续跑：写入是单键原子替换，续跑 = 从 snap 重来；backup 只写一次。
 * mode=legacy 完全不动（默认零行为变化）；shadow 只算不落盘 v2；on 才真迁移。
 * opts: {now, failAt:"backup"|"write"|"verify", appV} 注入异常供测试。 */
function boot(opts){
  opts = opts || {};
  var mode = getMode();
  if(mode !== "on" && mode !== "shadow") return {ok:true, mode:mode, step:"skip"};
  var snap = snapshot(), now = typeof opts.now === "number" ? opts.now : Date.now(), mig = migState();
  var existing = read(V2_KEY, null), valid = validate(existing).ok;
  var done = valid && mig.step === "done";
  /* §3.3 向前兼容：读到更新版本写下的 v2（schema 更高）⇒ 走 legacy，本版本绝不改写 */
  if(isObj(existing) && typeof existing.schema === "number" && existing.schema > V2_SCHEMA) return {ok:false, mode:mode, step:"skip-newer"};
  if(mode === "shadow"){
    var sv = migrateV2(snap.snap), sd = diffList(sv, ctxPairs(snap.snap), {});
    mig.shadow = {at:now, diffs:sd.length, hash:snap.hash, sample:sd.slice(0, 5)};
    saveMig(mig);
    return {ok:true, mode:"shadow", step:"shadow", diffs:sd.length};
  }
  if(done){
    var rf = reflowCheck(existing, snap, mig, now); /* §3.3 降级检测/回流重迁 */
    if(rf) return rf;
    runCheck(mig, now, existing, snap); return {ok:true, mode:"on", step:"done", skipped:true};
  }
  if((mig.tries || 0) >= 3) return {ok:false, mode:"on", step:"stopped", tries:mig.tries}; /* R7：连续 3 次失败停自动迁移 */
  if(!hasAnySource(snap.snap)){
    mig.step = "empty"; mig.at = now; mig.srcHash = snap.hash; saveMig(mig);
    return {ok:true, mode:"on", step:"empty"};
  }
  function step(name){
    mig.step = name; mig.at = now; mig.srcHash = snap.hash;
    if(opts.failAt === name) mig.err = "injected";
    saveMig(mig);
    return opts.failAt === name;
  }
  if(step("backup")) return {ok:false, mode:"on", step:"backup", injected:true};
  if(lsGet(V2_BAK_KEY) == null){ /* §3.1 只写一次、不覆盖；按原始字节备份，Key 保持密文态 */
    var keys = {};
    snap.present.forEach(function(k){ if(snap.raw[k] != null) keys[k] = snap.raw[k]; });
    if(!rawWrite(V2_BAK_KEY, JSON.stringify({schema:1, at:now, srcHash:snap.hash, appV:str(opts.appV), keys:keys}))){
      mig.tries = (mig.tries || 0) + 1; mig.err = "bak-write"; saveMig(mig);
      return {ok:false, mode:"on", step:"backup", err:"bak-write"};
    }
  }
  if(step("write")) return {ok:false, mode:"on", step:"write", injected:true};
  var v2 = migrateV2(snap.snap);
  v2.rev = (valid && typeof existing.rev === "number") ? existing.rev + 1 : 1;
  v2.updatedAt = now;
  v2.migratedFrom.at = now;
  v2.migratedFrom.appVer = str(opts.appV);
  if(!lsPut(V2_KEY, JSON.stringify(v2))){
    mig.tries = (mig.tries || 0) + 1; mig.err = "v2-write"; saveMig(mig);
    return {ok:false, mode:"on", step:"write", err:"v2-write"};
  }
  if(step("verify")) return {ok:false, mode:"on", step:"verify", injected:true};
  var back = read(V2_KEY, null), vb = validate(back);
  var conflicts = isObj(back && back.migratedFrom) ? arrOf(back.migratedFrom.conflicts) : [];
  var diffs = vb.ok ? diffList(back, ctxPairs(snap.snap), {chatConflict:conflicts.some(function(c){ return c.rule === "R1"; })}) : [{why:"invalid"}];
  var i1 = vb.ok ? verifyI1(back) : {ok:false};
  if(!vb.ok || diffs.length || !i1.ok){
    try{ localStorage.removeItem(V2_KEY); }catch(e){}
    mig.tries = (mig.tries || 0) + 1; mig.diffs = diffs.length; mig.err = !vb.ok ? "invalid" : (diffs.length ? "diff" : "i1");
    saveMig(mig);
    return {ok:false, mode:"on", step:"verify", diffs:diffs.length, err:mig.err};
  }
  mig.step = "done"; mig.at = now; mig.srcHash = snap.hash; mig.tries = 0; mig.diffs = 0;
  mig.conflicts = conflicts; mig.alerts = [];
  mig.mirrorSig = mirrorSig(); /* 迁移完成时的镜像签名；之后只由 save* 的镜像写入更新 */
  ringAppend(mig, arrOf(back.migratedFrom.alerts), now); /* 迁移告警入环（含 at） */
  if(mig.alerts.length) mig.okBoots = 0;
  saveMig(mig);
  runCheck(mig, now, back, snap); /* §3.5 启动一致性校验 */
  return {ok:true, mode:"on", step:"done", rev:v2.rev};
}
/* ---------------- W3：双写镜像 + 启动一致性校验 + alerts 环形缓冲（§2.5/§3.5） ---------------- */
/* 投影：v2 真相源 → 旧键镜像视图。跟随用途（role=null）镜像为空串，旧读取链自动跟随 chat。
 * 只投影，不碰 nd_distill_llm / nd_api_profiles（§2.5 只读冻结）。 */
function projection(v2){
  var roles = objOf(v2 && v2.roles), chat = resolveV2(v2, "chat");
  function rv(role){ return isObj(roles[role]) ? roles[role] : null; }
  function rm(role){ var x = rv(role); return x ? str(x.model) : ""; }
  var img = rv("image"), tts = rv("tts"), imgConn = img && img.conn ? connOf(v2, img.conn) : null;
  var api = {base:str(chat.base), key:str(chat.key), model:str(chat.model),
    asstModel:rm("assist"), asstBackup:rm("assistBackup"),
    imgModel:img ? str(img.model) : "",
    imgSrc:img ? (img.conn === "pollinations" ? "pollinations" : (imgConn ? "api" : "")) : "",
    imgBase:imgConn ? str(imgConn.base) : "", imgKey:imgConn ? str(imgConn.key) : "",
    ttsModel:(tts && tts.conn !== "system") ? str(tts.model) : "",
    ttsVoice:tts ? str(tts.voice) : "",
    timeoutMs:(isObj(v2.params) && typeof v2.params.timeoutMs === "number") ? v2.params.timeoutMs : 0,
    __v2rev:typeof v2.rev === "number" ? v2.rev : 0};
  var providers = arrOf(v2.conns).map(function(c){
    return {id:str(c.id), name:str(c.name), base:str(c.base), key:str(c.key), models:arrOf(c.models).slice()};
  });
  var rv1 = {};
  V2_ROLES.forEach(function(role){
    var x = rv(role);
    if(!x){ rv1[role] = null; return; }
    var real = x.conn && connOf(v2, x.conn) ? x.conn : null; /* pollinations/system/悬空 ⇒ 旧链无对应 pid */
    rv1[role] = {pid:real, model:str(x.model)};
  });
  return {api:api, providers:providers, roles:rv1,
    rp:{summaryModel:rm("summary"), directorModel:rm("director"), ppaModel:rm("ppa")},
    hb:{model:rm("heartbeat")}, ailog:rm("diag")};
}
var V2_ALERT_MAX = 20;
var API_MIRROR_FIELDS = ["base", "key", "model", "asstModel", "asstBackup", "imgModel", "imgSrc", "imgBase", "imgKey", "ttsModel", "ttsVoice", "timeoutMs"];
/* 镜像回读：只取投影字段，未知旧字段（温度等杂项）不参与比较。 */
function mirrorRead(){
  var api = objOf(read("nd_api_cfg_v1", null)), rp = objOf(read("nd_rp_cfg_v1", null)), hb = objOf(read("nd_hb_cfg", null));
  var av = {};
  API_MIRROR_FIELDS.forEach(function(f){ av[f] = api[f] == null ? (f === "timeoutMs" ? 0 : "") : api[f]; });
  var rs = objOf(read("nd_llm_roles_v1", null)), rv = {};
  V2_ROLES.forEach(function(r){ var x = isObj(rs[r]) ? rs[r] : null; rv[r] = x ? {pid:str(x.pid) || null, model:str(x.model)} : null; });
  return {api:av, rev:typeof api.__v2rev === "number" ? api.__v2rev : 0,
    providers:arrOf(read("nd_llm_providers_v1", null)).map(function(c){
      return {id:str(c && c.id), name:str(c && c.name), base:str(c && c.base), key:str(c && c.key), models:arrOf(c && c.models).slice()};
    }),
    roles:rv, rp:{summaryModel:str(rp.summaryModel), directorModel:str(rp.directorModel), ppaModel:str(rp.ppaModel)},
    hb:{model:str(hb.model)}, ailog:str(lsGet("nd_ailog_model") || "")};
}
/* 镜像重投影差异：只记字段/用途名，不带 key/base 值（R-RES-2 同一口径）。 */
function mirrorDiffs(v2){
  var p = projection(v2), m = mirrorRead(), out = [];
  var apiDiff = API_MIRROR_FIELDS.some(function(f){ return str(p.api[f]) !== str(m.api[f]); });
  if(apiDiff) out.push({kind:"mirror-drift", role:"api"});
  if(canon(p.providers) !== canon(m.providers)) out.push({kind:"mirror-drift", role:"conns"});
  if(canon(p.roles) !== canon(m.roles)) out.push({kind:"mirror-drift", role:"roles"});
  if(canon(p.rp) !== canon(m.rp)) out.push({kind:"mirror-drift", role:"rp"});
  if(str(p.hb.model) !== str(m.hb.model)) out.push({kind:"mirror-drift", role:"hb"});
  if(str(p.ailog) !== str(m.ailog)) out.push({kind:"mirror-drift", role:"ailog"});
  return out;
}
/* 双写：真实写盘。nd_api_cfg_v1 永久镜像；nd_llm_providers_v1/nd_llm_roles_v1 投影给降级旧版。
 * 已有旧对象里的未知字段保留（不重置温度等杂项）。 */
function writeMirror(v2){
  var p = projection(v2);
  var api = read("nd_api_cfg_v1", {});
  lsPut("nd_api_cfg_v1", JSON.stringify(Object.assign({}, isObj(api) ? api : {}, p.api)));
  lsPut("nd_llm_providers_v1", JSON.stringify(p.providers));
  lsPut("nd_llm_roles_v1", JSON.stringify(p.roles));
  var rp = read("nd_rp_cfg_v1", {}); lsPut("nd_rp_cfg_v1", JSON.stringify(Object.assign({}, isObj(rp) ? rp : {}, p.rp)));
  var hb = read("nd_hb_cfg", {}); lsPut("nd_hb_cfg", JSON.stringify(Object.assign({}, isObj(hb) ? hb : {}, p.hb)));
  lsPut("nd_ailog_model", p.ailog);
  return p;
}
function deep(v){ return JSON.parse(JSON.stringify(v)); }
function findConn(v2, base, key){
  var dk = normBase(base) + "\u0001" + str(key), cs = arrOf(v2 && v2.conns);
  for(var i = 0; i < cs.length; i++) if(normBase(cs[i].base) + "\u0001" + str(cs[i].key) === dk) return cs[i];
  return null;
}
function newConnId(v2, base){ return "c_" + fnv1a(normBase(base) + "|save|" + arrOf(v2.conns).length); }
/* 保存 = 单次写 v2（rev+1）→ 同步写镜像。仅 mode=on 生效；shadow/legacy 返回 false，不落盘。 */
function persist(v2){
  if(getMode() !== "on" || !validate(v2).ok) return false;
  v2.rev = (typeof v2.rev === "number" ? v2.rev : 0) + 1;
  v2.updatedAt = Date.now();
  if(!lsPut(V2_KEY, JSON.stringify(v2))) return false;
  writeMirror(v2);
  var mig = migState(); mig.mirrorSig = mirrorSig(); saveMig(mig); /* §3.3 降级检测基线 */
  return true;
}
function saveChat(val){
  var s = v2State();
  if(!s || !isObj(val)) return false;
  var next = deep(s);
  if(val.conn){
    if(!connOf(next, val.conn)) return false;
    next.roles.chat = {conn:str(val.conn), model:str(val.model)};
  }else{
    var base = str(val.base).trim();
    if(!base) return false;
    var c = findConn(next, base, val.key);
    if(!c){
      var cid = newConnId(next, base); while(connOf(next, cid)) cid += "_";
      c = {id:cid, name:str(val.name) || "对话连接", base:base, key:str(val.key), models:[], modelsAt:0, kind:"openai"};
      next.conns.push(c);
    }
    next.roles.chat = {conn:c.id, model:str(val.model)};
  }
  return persist(next) ? deep(next.roles.chat) : false;
}
function saveRole(role, val){
  if(role === "chat") return saveChat(isObj(val) ? val : {});
  var s = v2State();
  if(!s || V2_ROLES.indexOf(role) < 0) return false;
  var next = deep(s);
  if(val == null){ next.roles[role] = null; return persist(next); }
  if(!isObj(val)) return false;
  var conn = val.conn == null || val.conn === "" ? null : str(val.conn);
  if(conn && conn !== SPECIAL[role] && !connOf(next, conn)) return false;
  var o = {conn:conn, model:str(val.model)};
  if(val.voice != null) o.voice = str(val.voice);
  next.roles[role] = o;
  return persist(next);
}
function saveConn(c){
  var s = v2State();
  if(!s || !isObj(c) || !str(c.base).trim()) return false;
  var next = deep(s), x = c.id && connOf(next, c.id) ? connOf(next, c.id) : null;
  if(x){
    x.name = str(c.name) || x.name; x.base = str(c.base).trim();
    if(c.key != null && c.key !== "") x.key = str(c.key); /* 留空 = 不修改（R-UI-2） */
    if(c.models != null) x.models = arrOf(c.models).slice();
    if(str(x.key)) delete x.incomplete;
  }else{
    var nid = newConnId(next, c.base); while(connOf(next, nid)) nid += "_";
    x = {id:nid, name:str(c.name) || "连接", base:str(c.base).trim(), key:str(c.key), models:arrOf(c.models).slice(), modelsAt:0, kind:"openai"};
    next.conns.push(x);
  }
  return persist(next) ? x.id : false;
}
function saveParams(patch){
  var s = v2State();
  if(!s || !isObj(patch)) return false;
  var next = deep(s);
  next.params = Object.assign({}, objOf(next.params), patch);
  var t = next.params.timeoutMs; /* §2.2 M11：非正/非法值一律归 0，取整 */
  next.params.timeoutMs = (typeof t === "number" && isFinite(t) && t > 0) ? Math.floor(t) : 0;
  return persist(next);
}
function saveBinding(chatId, val){
  var s = v2State();
  if(!s || !str(chatId)) return false;
  var next = deep(s);
  if(val == null) delete next.bindings.chat[chatId];
  else if(isObj(val)) next.bindings.chat[chatId] = deep(val);
  else return false;
  return persist(next);
}
/* 删除连接（W5 §4.2② 需要；UI 只调本 API，不碰存储）。引用方一律回退“跟随对话”：
 * 用途 roles[role]=null、聊天绑定删除、profiles 条目保留但 conn=null + dangling（§4.4 不清档）。
 * 返回 {ok, id, reverted:[用途], chats:[chatId]} 供 UI 列出回退目标。 */
function removeConn(id){
  var s = v2State();
  if(!s || !str(id) || !connOf(s, id)) return false;
  var next = deep(s), reverted = [], chats = [];
  next.conns = arrOf(next.conns).filter(function(c){ return c && c.id !== str(id); });
  V2_ROLES.forEach(function(role){
    var v = next.roles[role];
    if(isObj(v) && v.conn === str(id)){ next.roles[role] = null; reverted.push(role); }
  });
  var bc = objOf(objOf(next.bindings).chat);
  Object.keys(bc).forEach(function(key){
    var b = bc[key];
    if(isObj(b) && b.conn === str(id)){ delete bc[key]; chats.push(key); }
  });
  if(isObj(next.bindings.soulDefault) && next.bindings.soulDefault.conn === str(id)) next.bindings.soulDefault = null;
  Object.keys(objOf(next.profiles)).forEach(function(n){
    var p = next.profiles[n];
    if(isObj(p) && p.conn === str(id)){ p.conn = null; p.dangling = true; }
  });
  if(!persist(next)) return false;
  return {ok:true, id:str(id), reverted:reverted, chats:chats};
}
/* 拉取连接模型列表（W5 §4.2①/②）：Key 只发往该连接自己的 base（R-SEC-1），
 * 成功后经 saveConn 落 v2（不直接写旧键；镜像由 persist 投影）。 */
function fetchModels(id){
  var s = v2State(), c = s && connOf(s, id);
  if(getMode() !== "on") return Promise.reject(new Error("新版设置未启用"));
  if(!c) return Promise.reject(new Error("连接不存在"));
  if(!str(c.base) || !str(c.key)) return Promise.reject(new Error("先填好接口地址与 Key"));
  var root = typeof window !== "undefined" ? window : {};
  var hdr = typeof root.__apiHdr === "function" ? root.__apiHdr(str(c.base)) : {};
  var f = typeof root.__apiFetch === "function" ? root.__apiFetch : (typeof fetch === "function" ? fetch : null);
  if(typeof f !== "function") return Promise.reject(new Error("当前环境不支持拉取模型"));
  return f(str(c.base).replace(/\/$/, "") + "/models",
    {headers: Object.assign({"Authorization": "Bearer " + str(c.key)}, hdr || {})})
    .then(function(resp){
      if(!resp || !resp.ok){
        return resp && resp.text ? resp.text().then(function(b){ throw new Error("HTTP " + resp.status + (b ? ": " + String(b).replace(/\s+/g, " ").slice(0, 140) : "")); }, function(){ throw new Error("HTTP " + (resp && resp.status)); }) : null;
      }
      return resp.json ? resp.json() : null;
    })
    .then(function(d){
      if(d == null) throw new Error("接口无返回");
      var models = arrOf(d && d.data).map(function(m){ return m && m.id; }).filter(Boolean);
      if(!models.length) throw new Error("接口未返回模型列表");
      if(!saveConn({id:str(id), name:c.name, base:c.base, models:models})) throw new Error("保存模型列表失败");
      return models;
    });
}
/* 启动一致性校验（只读）：I1 / 悬空引用 / Key 读不出 / 镜像重投影漂移 / 11 用途新旧链差异。
 * 返回的条目只有 {kind, role}，不含 Key/base；环形缓冲最多 20 条（§3.5）。 */
function checkV2(v2, sn){
  var out = [], i1 = verifyI1(v2), vr = validate(v2), pf = objOf(v2.profiles), b = objOf(v2.bindings);
  i1.violations.forEach(function(v){ out.push({kind:"i1", role:v.role}); });
  vr.warnings.forEach(function(w){ if(w.indexOf("dangling-role:") === 0) out.push({kind:"dangling-conn", role:w.split(":")[1]}); });
  Object.keys(objOf(b.chat)).forEach(function(id){
    var x = b.chat[id];
    if(isObj(x) && x.profile && !pf[x.profile]) out.push({kind:"binding-profile-missing", role:"chat"});
  });
  if(isObj(b.soulDefault) && b.soulDefault.profile && !pf[b.soulDefault.profile]) out.push({kind:"binding-profile-missing", role:"soul"});
  arrOf(v2.conns).forEach(function(c){ if(c && c.keyBroken) out.push({kind:"key-broken", role:"chat"}); });
  mirrorDiffs(v2).forEach(function(d){ out.push(d); });
  if(sn){
    var cf = isObj(v2.migratedFrom) ? arrOf(v2.migratedFrom.conflicts) : [];
    var diffs = diffList(v2, ctxPairs(sn), {chatConflict:cf.some(function(c){ return c.rule === "R1"; })});
    diffs.forEach(function(d){ out.push({kind:"resolve-diff", role:d.role}); });
  }
  return out;
}
function normAlert(a, now){
  a = isObj(a) ? a : {};
  return {at:typeof a.at === "number" ? a.at : now, kind:str(a.kind), role:str(a.role)}; /* R-ALERT-1：只留这三项 */
}
function ringAppend(mig, list, now){
  var arr = arrOf(mig.alerts).map(function(a){ return normAlert(a, now); });
  arrOf(list).forEach(function(a){ arr.push(normAlert(a, now)); });
  mig.alerts = arr.slice(-V2_ALERT_MAX);
  return mig.alerts;
}
function runCheck(mig, now, v2, sn){
  var list = checkV2(v2, sn);
  ringAppend(mig, list, now);
  mig.okBoots = (list.length || arrOf(mig.alerts).length) ? 0 : (mig.okBoots || 0) + 1; /* 任一告警 ⇒ okBoots 归零（§2.6） */
  saveMig(mig);
  return list;
}
/* 手动/启动校验入口：只读 v2，唯一写出是 nd_llm_v2_mig。 */
function checkNow(opts){
  opts = opts || {};
  var s = v2State();
  if(!s) return [];
  var now = typeof opts.now === "number" ? opts.now : Date.now();
  return runCheck(migState(), now, s, {snap:snapshot().snap});
}
/* §3.3 降级检测：镜像重投影签名。只在内存里算哈希，不落 Key/base。 */
function mirrorSig(){ return fnv1a(canon(mirrorRead())); }
/* §3.3 回流重迁：v2 已完成但镜像与其投影不一致，且镜像在最近一次 v2 写入之后又被改过
 * （签名变了）⇒ 判定「旧版本/旧代码路径改过设置」。写 bak_last → 以当前旧键重跑
 * migrateV2 → verify → 替换 v2（rev+1），downgradeSeen=true、okBoots 归零。
 * 迁移后首次 save 之前镜像本来就与投影不同（跟随化等声明差异），签名未变 ⇒ 不误判。 */
function reflowCheck(existing, snap, mig, now){
  if(!mirrorDiffs(existing).length) return null;
  if(typeof mig.mirrorSig !== "string"){ /* W4 之前完成迁移的老装：只补基线，不在本次启动改 v2 */
    mig.mirrorSig = mirrorSig(); saveMig(mig); return null;
  }
  if(mig.mirrorSig === mirrorSig()) return null;
  if(isObj(snap.snap.__broken) && Object.keys(snap.snap.__broken).length) return null; /* Key 读不出，不裁降级 */
  var v2 = migrateV2(snap.snap);
  v2.rev = (typeof existing.rev === "number" ? existing.rev : 0) + 1;
  v2.updatedAt = now; v2.migratedFrom.at = now; v2.migratedFrom.appVer = str((existing.migratedFrom || {}).appVer);
  var vb = validate(v2), conflicts = arrOf(v2.migratedFrom.conflicts);
  var diffs = vb.ok ? diffList(v2, ctxPairs(snap.snap), {chatConflict:conflicts.some(function(c){ return c.rule === "R1"; })}) : [{why:"invalid"}];
  if(!vb.ok || diffs.length || !verifyI1(v2).ok){
    mig.reflowErr = !vb.ok ? "invalid" : (diffs.length ? "diff" : "i1");
    saveMig(mig);
    return {ok:false, mode:"on", step:"reflow-verify", diffs:diffs.length, err:mig.reflowErr};
  }
  var keys = {};
  arrOf(snap.present).forEach(function(k){ if(snap.raw[k] != null) keys[k] = snap.raw[k]; });
  if(!rawWrite(V2_BAK_LAST_KEY, JSON.stringify({schema:1, at:now, srcHash:snap.hash, prevRev:existing.rev, keys:keys}))){
    mig.reflowErr = "bak-write"; saveMig(mig);
    return {ok:false, mode:"on", step:"reflow-backup", err:"bak-write"};
  }
  if(!lsPut(V2_KEY, JSON.stringify(v2))){
    mig.reflowErr = "v2-write"; saveMig(mig);
    return {ok:false, mode:"on", step:"reflow-write", err:"v2-write"};
  }
  mig.step = "done"; mig.at = now; mig.srcHash = snap.hash; mig.tries = 0; mig.diffs = 0;
  mig.mirrorSig = mirrorSig();
  mig.downgradeSeen = true; mig.okBoots = 0;
  mig.reflow = {at:now, rev:v2.rev, srcHash:snap.hash};
  mig.reflowErr = null;
  ringAppend(mig, [{kind:"reflow", role:"chat"}], now);
  saveMig(mig);
  return {ok:true, mode:"on", step:"reflow", rev:v2.rev};
}
function shadowSummary(){ var m = migState(); return isObj(m.shadow) ? m.shadow : null; }
function alertList(){ return arrOf(migState().alerts); }
/* §3.4 “恢复迁移前备份”：bak.keys 原串逐个 rawSet 写回（保住密文，不让 securekey 重新 strip），删除 v2，
 * 并把模式钉成 {legacy, by:user}（二次确认在 UI 层）。二次确认文案写明会丢失迁移后的改动。 */
function restoreBackup(opts){
  opts = opts || {};
  var bak = read(V2_BAK_KEY, null);
  if(!isObj(bak) || !isObj(bak.keys)) return {ok:false, err:"no-backup"};
  var ks = Object.keys(bak.keys), n = 0;
  ks.forEach(function(k){ if(rawWrite(k, bak.keys[k])) n++; });
  try{ localStorage.removeItem(V2_KEY); }catch(e){}
  setMode("legacy", {by:"user", now:opts.now});
  var mig = migState();
  mig.step = "restored"; mig.at = typeof opts.now === "number" ? opts.now : Date.now();
  mig.mirrorSig = null; mig.reflow = null; mig.reflowErr = null; mig.downgradeSeen = false; mig.okBoots = 0;
  saveMig(mig);
  return {ok:n === ks.length, restored:n, total:ks.length};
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
function hasAssistBackup(){
  var s = v2State();
  if(s) return !!(s.roles && s.roles.assistBackup);
  return !!(assigned("assistBackup") || read("nd_api_cfg_v1", {}).asstBackup);
}
return {hasAssistBackup:hasAssistBackup, resolve:resolve, resolveLegacy:resolveLegacy, syncChat:syncChat, config:config,
  v2:{KEY:V2_KEY, MODE_KEY:V2_MODE_KEY, SCHEMA:V2_SCHEMA, DEFAULT_MODE:LLM_V2_DEFAULT, MODES:V2_MODES.slice(), ROLES:V2_ROLES.slice(),
    empty:emptyV2, normBase:normBase, validate:validate, normCtx:normCtx, resolve:resolveV2,
    checkI1:checkI1, verifyI1:verifyI1, mode:getMode, state:v2State,
    migrateV2:migrateV2, snapshot:snapshot, boot:boot, restoreBackup:restoreBackup, mig:migState,
    setMode:setMode, modeInfo:modeInfo, backupInfo:backupInfo, mirrorSig:mirrorSig,
    saveChat:saveChat, saveRole:saveRole, saveConn:saveConn, saveParams:saveParams, saveBinding:saveBinding,
    removeConn:removeConn, fetchModels:fetchModels,
    projection:projection, mirror:mirrorRead, check:checkNow, checkV2:checkV2,
    alerts:alertList, shadow:shadowSummary, ALERT_MAX:V2_ALERT_MAX,
    BAK_KEY:V2_BAK_KEY, BAK_LAST_KEY:V2_BAK_LAST_KEY, MIG_KEY:V2_MIG_KEY}};
})();
function llmNeedCfg(role){
  var names={chat:"对话",distill:"小说整理",assist:"小助手",tts:"朗读",image:"配图",summary:"记忆摘要",director:"导演",ppa:"剧情推进",heartbeat:"心跳",diag:"诊断"};
  var msg="还没设置" + (names[role] || "对话") + "模型";
  var action={label:"去设置",text:"去设置",onClick:function(){ if(typeof setNav === "function") setNav("settings","api"); }};
  if(typeof rpToast === "function") rpToast(msg,action);
  return msg + "，请去设置补地址、Key 和模型";
}
