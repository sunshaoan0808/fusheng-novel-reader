/* 浮生小助手 · 命令层 (2026-12-08)
 * 命令 = {id, desc, args, ro, run(args,ctx), summary(args)}
 *   id      唯一命令名，直接作为 assistant.js TOOLS 的工具名
 *   desc    给模型看的说明（会进系统提示与 function schema）
 *   args    参数格式说明
 *   ro      true=只读（静默执行）；省略/false=写操作（走改动单，必须有 summary）
 *   run     实际执行体；可返回 Promise（assistant 的 runLoop / execPending 都会 await）
 *   summary 写命令的改动单文案；只读命令不需要
 *
 * 这是小助手「新能力」的唯一注册处：旧 46 个工具仍在 assistant.js 的 TOOLS 里原样不动，
 * assistant.js 启动时把本表合并进去（同名不覆盖）。二期（蒸馏）、三期命令只要
 * 在这里追加定义或调用 RP_COMMANDS.register(...) 即可，assistant 会自动收编。
 */
var RP_COMMANDS = (function(){
"use strict";

var REG = {};
var ROLE_NAMES = {chat: "对话", distill: "蒸馏", image: "生图", tts: "TTS 朗读"};

function cut(v, n){ v = String(v == null ? "" : v); n = n || 300; return v.length > n ? v.slice(0, n) + "…" : v; }
function lsGet(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
function readRawCfg(){ return typeof LLM !== "undefined" ? LLM.config() : (typeof getCfg === "function" ? getCfg() : {}); }
/* Key 只回掩码：前 3 后 2；太短就整段打码，绝不回明文 */
function maskKey(k){
  k = String(k == null ? "" : k);
  if(!k) return "（未设置）";
  if(k.length <= 5) return "***";
  return k.slice(0, 3) + "***" + k.slice(-2);
}
function hostOf(base){
  base = String(base == null ? "" : base).trim();
  if(!base) return "（未设置）";
  var m = base.match(/^[a-z][a-z0-9+.-]*:\/\/([^\/?#]+)/i);
  return m ? m[1] : base;
}
function valOf(v){
  if(v == null) return "（空）";
  if(typeof v === "object") return JSON.stringify(v);
  return String(v);
}
function parseBool(v){
  if(typeof v === "boolean") return v;
  var s = String(v == null ? "" : v).trim().toLowerCase();
  if(["true", "1", "yes", "on", "开", "是"].indexOf(s) >= 0) return true;
  if(["false", "0", "no", "off", "关", "否", ""].indexOf(s) >= 0) return false;
  return null;
}
function parseNum(v){
  var s = String(v == null ? "" : v).trim();
  if(!s) return null;
  var n = Number(s);
  return isFinite(n) ? n : null;
}

/* ================= 白名单 ================= */
var API_KEYS = ["base", "key", "model", "imgModel", "imgSrc", "imgBase", "imgKey",
  "ttsModel", "ttsVoice", "asstModel", "asstBackup", "timeoutMs"];
var RP_KEYS = ["maxContext", "respTokens", "summaryModel", "temperature", "topP",
  "ooc", "preset", "stPreset", "optCards", "optCount", "optMood", "ttsAuto", "ttsMode",
  "typewriter", "worldsim", "wsPerMsg", "wsStepMin", "wsWxAuto", "wsWxEvery",
  "temporal", "leanmem", "apex", "cgAuto", "memCycle", "memPoolRatio", "memWindowN",
  "ppaMode", "ppaModel", "director", "directorTier", "directorStyle", "directorEvery",
  "directorStale", "directorModel"];
var ROLE_KEYS = ["chat", "distill", "image", "tts"];
var RP_BOOL = {ooc: 1, optCards: 1, ttsAuto: 1, typewriter: 1, worldsim: 1, wsWxAuto: 1,
  temporal: 1, leanmem: 1, apex: 1, cgAuto: 1, director: 1};
var RP_NUM = {maxContext: 1, respTokens: 1, temperature: 1, topP: 1, optCount: 1,
  wsPerMsg: 1, wsStepMin: 1, wsWxEvery: 1, memCycle: 1, memWindowN: 1,
  directorEvery: 1, directorStale: 1};

/* ================= get_config ================= */
function cmdGetConfig(){
  var cfg = {}, rcfg = {}, roles = null;
  try{ cfg = (typeof getCfg === "function") ? (getCfg() || {}) : {}; }catch(e){ cfg = {}; }
  try{ rcfg = (typeof getRpCfg === "function") ? (getRpCfg() || {}) : {}; }catch(e){ rcfg = {}; }
  try{ if(typeof LLM_ROLES !== "undefined" && LLM_ROLES.getRoles) roles = LLM_ROLES.getRoles(); }catch(e){ roles = null; }

  var L = [];
  L.push("【聊天接口（getCfg 生效值）】");
  L.push("- 端点 host：" + hostOf(cfg.base));
  L.push("- 当前模型：" + (cfg.model || "（未设置）"));
  var backup = cfg.asstBackup || "";
  try{ if(typeof LLM !== "undefined" && LLM.resolve) backup = (LLM.resolve("assistBackup") || {}).model || backup; }catch(e){}
  L.push("- 备用模型：" + (backup || "（未设置）"));
  L.push("- API Key：" + maskKey(cfg.key) + "（只回掩码，明文不出口）");

  L.push("");
  L.push("【RP 参数（getRpCfg 生效值）】");
  var rk = Object.keys(rcfg).sort();
  if(!rk.length) L.push("- （读不到 RP 配置）");
  rk.forEach(function(k){ L.push("- " + k + "：" + valOf(rcfg[k])); });

  L.push("");
  L.push("【模型用途分配】");
  ROLE_KEYS.forEach(function(role){
    var a = roles && roles[role];
    if(!a || !a.pid){ L.push("- " + ROLE_NAMES[role] + "：未分配（沿用旧配置）"); return; }
    var p = null;
    try{ p = (typeof LLM_ROLES !== "undefined" && LLM_ROLES.providerById) ? LLM_ROLES.providerById(a.pid) : null; }catch(e){ p = null; }
    L.push("- " + ROLE_NAMES[role] + "：" + (p ? p.name : "（连接已删除）") +
      " / " + (a.model || "（未选模型）") + (p && p.base ? "（" + hostOf(p.base) + "）" : ""));
  });
  return L.join("\n");
}

/* ================= set_config ================= */
function cmdSetConfig(args){
  args = args || {};
  var scope = String(args.scope || "").trim();
  var key = String(args.key || "").trim();
  var value = args.value;
  if(!scope) return "要给 scope（api / rp / role）。";
  if(!key) return "要给 key。";

  var v2 = typeof LLM !== "undefined" && LLM.v2 && LLM.v2.mode() === "on" ? LLM.v2 : null;
  function finishV2(ok){
    if(!ok) return {err:"用途分配接口拒绝写入。"};
    if(typeof LLM_UI !== "undefined" && LLM_UI.refresh) LLM_UI.refresh();
    return "已更新 " + scope + "." + key + "，下一条消息立即生效。";
  }
  var state = v2 && v2.state && v2.state();
  var roles = state && state.roles || {};
  if(scope === "api"){
    if(API_KEYS.indexOf(key) < 0)
      return "api 不允许改 key「" + key + "」。允许的 key：" + API_KEYS.join("、") + "。";
    /* 切聊天模型：严格按 getCfg 的解析顺序——有 chat 指派改指派，没有才写 nd_api_cfg_v1.model */
    if(key === "model"){
      var m = String(value == null ? "" : value).trim();
      if(!m) return "模型名不能为空。";
      if(v2){
        var chat = roles.chat || {};
        var current = chat.conn ? {conn:chat.conn} : Object.assign({}, LLM.resolve("chat"));
        current.model = m;
        return finishV2(v2.saveChat(current));
      }
      var role = null;
      try{ if(typeof LLM_ROLES !== "undefined" && LLM_ROLES.resolve) role = LLM_ROLES.resolve("chat"); }catch(e){ role = null; }
      if(role){
        if(typeof LLM_ROLES.setRole !== "function") return "LLM_ROLES.setRole 不可用，改不了用途分配。";
        if(!LLM_ROLES.setRole("chat", role.pid, m)) return "用途分配接口拒绝写入。";
        return "当前对话已指定连接「" + (role.provider || role.pid) + "」，已把模型改为「" + m +
          "」（写 nd_llm_roles_v1.chat.model）。下一条消息立即生效。";
      }
      var rawM = readRawCfg();
      rawM.model = m;
      if(typeof saveCfg !== "function") return "saveCfg 不可用，配置没写回。";
      saveCfg(rawM);
      return "当前对话未指定连接，已写入旧表单 model =「" + m + "」。下一条消息立即生效。";
    }
    if(v2 && (key === "base" || key === "key")){
      var resolved = LLM.resolve("chat") || {};
      var next = {base:resolved.base, key:resolved.key, model:resolved.model};
      next[key] = String(value == null ? "" : value).trim();
      if(key === "base"){
        var url;
        try{ url = new URL(next.base); }catch(e){ return {err:"无效的接口地址。"}; }
        if(url.protocol !== "https:" && !(url.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname))) return {err:"接口地址必须使用 HTTPS。"};
        try{ if(new URL(resolved.base).origin !== url.origin) next.key = ""; }catch(e){ next.key = ""; }
      }
      return finishV2(v2.saveChat(next));
    }
    var raw = readRawCfg();
    var nv = (key === "timeoutMs") ? parseNum(value) : String(value == null ? "" : value);
    if(key === "timeoutMs" && nv === null) return "timeoutMs 必须是数字（毫秒）。";
    if(key === "imgBase" && nv){
      var imgUrl;
      try{ imgUrl = new URL(nv); }catch(e){ return "imgBase 必须是有效的 HTTPS 地址。"; }
      var localHttp = imgUrl.protocol === "http:" && (imgUrl.hostname.toLowerCase() === "localhost" || imgUrl.hostname === "127.0.0.1" || imgUrl.hostname === "::1");
      if(imgUrl.protocol !== "https:" && !localHttp) return "imgBase 必须使用 HTTPS（本机 localhost/回环地址可用 HTTP）。";
    }
    var old = raw[key];
    raw[key] = nv;
    var keyNote = "";
    if(key === "imgBase"){
      var priorImgBase = old || raw.base || "";
      try{
        if(new URL(priorImgBase).origin !== new URL(nv || raw.base || "").origin){
          raw.imgKey = "";
          keyNote = "；生图地址已变更，旧生图 Key 已清空";
        }
      }catch(e){ if(old && old !== nv){ raw.imgKey = ""; keyNote = "；生图地址已变更，旧生图 Key 已清空"; } }
    }
    /* T-3: 改 base 时旧 Key 不得跟着发往新地址；改 key 时记录 Key 归属地址 */
    if(key === "base"){
      var kb = (typeof RP_KEYBIND !== "undefined") ? RP_KEYBIND.resolveKey(raw, nv, "") : (raw.key || "");
      if(raw.key && !kb) keyNote = "；旧地址的 Key 已清空，请重新设置 key";
      raw.key = kb;
      raw.keyBase = kb ? nv : "";
    }else if(key === "key"){
      raw.keyBase = nv ? raw.base : "";
    }
    if(typeof saveCfg !== "function") return "saveCfg 不可用，配置没写回。";
    saveCfg(raw);
    var shownOld = (key === "key" || key === "imgKey") ? maskKey(old) : valOf(old);
    var shownNew = (key === "key" || key === "imgKey") ? maskKey(nv) : valOf(nv);
    var note = "";
    try{
      if((key === "base" || key === "key") && typeof LLM_ROLES !== "undefined" && LLM_ROLES.resolve && LLM_ROLES.resolve("chat"))
        note = "（注意：对话模型已在设置页单独指定连接和模型，改这里的 base/key 不影响实际聊天；要换聊天端点请去设置）";
    }catch(e){ note = ""; }
    return "已写入 nd_api_cfg_v1." + key + "：" + shownOld + " → " + shownNew + note + keyNote + "。";
  }

  if(scope === "rp"){
    if(RP_KEYS.indexOf(key) < 0)
      return "rp 不允许改 key「" + key + "」。允许的 key：" + RP_KEYS.join("、") + "。";
    var cur = null;
    try{ cur = (typeof getRpCfg === "function") ? getRpCfg() : null; }catch(e){ cur = null; }
    if(!cur || typeof cur !== "object") return "getRpCfg 不可用，读不到当前 RP 配置。";
    var rv;
    if(key === "memPoolRatio"){
      rv = String(value == null ? "" : value).trim();
      if(!/^\d+\/\d+\/\d+$/.test(rv) || !rv.split("/").some(function(n){ return Number(n) > 0; }))
        return "memPoolRatio 必须是三段非负整数比例，且不能全为 0（如 3/2/1）。";
    }else if(RP_BOOL[key]){
      rv = parseBool(value);
      if(rv === null) return key + " 必须是布尔值（true/false）。";
    }else if(RP_NUM[key]){
      rv = parseNum(value);
      if(rv === null) return key + " 必须是数字。";
    }else{
      rv = String(value == null ? "" : value);
    }
    var rold = cur[key];
    cur[key] = rv;
    if(typeof saveRpCfg !== "function") return "saveRpCfg 不可用，配置没写回。";
    saveRpCfg(cur);
    return "已写入 nd_rp_cfg_v1." + key + "：" + valOf(rold) + " → " + valOf(rv) + "。下一条回复即按新参数生成。";
  }

  if(scope === "role"){
    if(ROLE_KEYS.indexOf(key) < 0)
      return "role 的 key 必须是用途名：" + ROLE_KEYS.join("、") + "。";
    if(v2){
      var prev = roles[key] || {};
      var change = value && typeof value === "object" ? value : {model:value};
      var assignment = {conn:change.conn || change.pid || prev.conn, model:String(change.model == null ? prev.model || "" : change.model).trim()};
      return finishV2(v2.saveRole(key, assignment));
    }
    if(typeof LLM_ROLES === "undefined" || typeof LLM_ROLES.setRole !== "function")
      return "LLM_ROLES 分配接口不可用。";
    var curRole = null;
    try{ curRole = LLM_ROLES.getRoles()[key]; }catch(e){ curRole = null; }
    var pid = null, model = "";
    if(value && typeof value === "object"){
      pid = value.pid || (curRole && curRole.pid) || null;
      model = String(value.model != null ? value.model : ((curRole && curRole.model) || "")).trim();
    }else{
      pid = (curRole && curRole.pid) || null;
      model = String(value == null ? "" : value).trim();
    }
    if(!pid)
      return "用途「" + key + "」还没有分配连接。要一次指定，value 传 {pid, model}（pid 取自 LLM_ROLES.getProviders()）。";
    if(!LLM_ROLES.setRole(key, pid, model)) return "用途分配接口拒绝写入（用途不存在）。";
    return "已把「" + ROLE_NAMES[key] + "」用途分配为连接 " + pid + " / 模型「" +
      (model || "（未选）") + "」（写 nd_llm_roles_v1）。";
  }

  return "未知 scope「" + scope + "」，只支持 api / rp / role。";
}
function summarySetConfig(a){
  a = a || {};
  var scope = String(a.scope || ""), key = String(a.key || ""), old = "?", nv;
  try{
    if(scope === "rp") old = valOf((getRpCfg() || {})[key]);
    else if(scope === "api"){
      var raw = readRawCfg();
      old = (key === "key" || key === "imgKey") ? maskKey(raw[key]) : valOf(raw[key]);
    }else if(scope === "role"){
      var rr = (typeof LLM_ROLES !== "undefined" && LLM_ROLES.getRoles) ? LLM_ROLES.getRoles()[key] : null;
      old = rr ? (rr.model || "（未选模型）") : "未分配";
    }
  }catch(e){ old = "?"; }
  if(a.value && typeof a.value === "object")
    nv = String(a.value.model != null ? a.value.model : JSON.stringify(a.value));
  else if(scope === "api" && (key === "key" || key === "imgKey"))
    nv = maskKey(a.value);
  else
    nv = valOf(a.value);
  return "改 " + (scope || "?") + "." + (key || "?") + "：「" + old + "」→「" + nv + "」";
}

/* ================= 聊天消息操作 ================= */
function inChat(){
  try{
    if(typeof asstOnChatPage === "function" ? !asstOnChatPage() : (typeof NAV !== "undefined" && NAV !== "chat")) return false;
    if(typeof CHAT === "undefined" || !CHAT) return false;
    if(CHAT.mode === "traverse") return !!CHAT.travId;
    if(CHAT.mode === "group") return !!(CHAT.runId && CHAT.members && CHAT.members.length);
    return !!CHAT.name;
  }catch(e){ return false; }
}
function histKeyNow(){
  try{ if(typeof chatHistKey === "function") return chatHistKey(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
function cmdChatSend(args){
  var text = String((args && args.text) == null ? "" : args.text).trim();
  if(!text) return "要发的内容不能为空。";
  if(!inChat()) return "当前不在聊天里，先打开一个角色聊天再发。";
  if(typeof sendChatText !== "function") return "发送管线 sendChatText 不可用。";
  function accepted(ok){
    if(ok === false) return {err: "当前聊天未接受发送（可能正在回复中或未配置模型）。"};
    return "已把这条用户消息发进当前聊天：" + cut(text, 60);
  }
  var p = sendChatText(text);
  if(p && typeof p.then === "function")
    return p.then(accepted).catch(function(e){ return {err: "发送失败：" + (e && e.message || e)}; });
  return accepted(p);
}
async function cmdChatRegen(args){
  if(!inChat()) return "当前不在聊天里，没有可重生的回复。";
  if(typeof regenMsg !== "function") return "重生函数 regenMsg 不可用。";
  var instruction = String((args && args.instruction) || "").trim();
  try{
    var ok = await regenMsg(instruction);
    if(ok === false) return "重生未完成，原回复已保留；请查看聊天提示后重试。";
    var k = histKeyNow(), h = k && typeof getHist === "function" ? getHist(k) : [];
    var last = h.slice().reverse().find(function(m){ return m && m.role === "assistant"; });
    return "已重生最后一条 AI 回复。" + (last ? "\n[新回复]\n" + cut(last.content, 2000) : "");
  }catch(e){ return "重生失败：" + (e && e.message || e); }
}
function resolveMsgIndex(args, h){
  args = args || {};
  if(args.index != null && String(args.index) !== ""){
    var n = parseInt(args.index, 10);
    if(!isFinite(n)) return {err: "index 必须是数字。"};
    if(n < 0 || n >= h.length) return {err: "index 越界（当前 0.." + (h.length - 1) + "）。"};
    return {idx: n};
  }
  var which = String(args.which || "").trim();
  if(!which) return {err: "要给 index（从 0 数）或 which=last_user|last_ai。"};
  if(which !== "last_user" && which !== "last_ai")
    return {err: "which 只能是 last_user 或 last_ai。"};
  var role = which === "last_user" ? "user" : "assistant";
  for(var i = h.length - 1; i >= 0; i--)
    if(h[i] && h[i].role === role) return {idx: i};
  return {err: "聊天里没有" + (role === "user" ? "用户" : "AI") + "消息。"};
}
function cmdChatEdit(args){
  args = args || {};
  var text = String(args.text == null ? "" : args.text);
  if(!text.trim()) return "编辑后的内容不能为空。";
  if(!inChat()) return "当前不在聊天里。";
  var k = histKeyNow();
  if(!k) return "当前不在聊天里。";
  if(typeof getHist !== "function" || typeof saveHist !== "function") return "聊天历史接口不可用。";
  var h = null;
  try{ h = getHist(k); }catch(e){ return "聊天记录读取失败：" + (e && e.message || e); }
  if(!h || !h.length) return "当前聊天还没有消息。";
  var r = resolveMsgIndex(args, h);
  if(r.err) return r.err;
  var role = h[r.idx].role;
  h[r.idx].content = text;
  saveHist(k, h);
  try{ if(typeof renderChat === "function") renderChat(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "已把第 " + (r.idx + 1) + " 条（" + (role === "user" ? "用户" : "AI") + "）消息改成：" + cut(text, 60) + "。";
}
function cmdChatDelete(args){
  args = args || {};
  if(!inChat()) return "当前不在聊天里。";
  var k = histKeyNow();
  if(!k) return "当前不在聊天里。";
  if(typeof getHist !== "function" || typeof saveHist !== "function") return "聊天历史接口不可用。";
  var h = null;
  try{ h = getHist(k); }catch(e){ return "聊天记录读取失败：" + (e && e.message || e); }
  if(!h || !h.length) return "当前聊天还没有消息。";
  var r = resolveMsgIndex(args, h);
  if(r.err) return r.err;
  var role = h[r.idx].role;
  h.splice(r.idx, 1);
  saveHist(k, h);
  try{ if(typeof renderChat === "function") renderChat(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "已删除第 " + (r.idx + 1) + " 条（" + (role === "user" ? "用户" : "AI") + "）消息，剩 " + h.length + " 条。";
}

/* ================= 开聊 ================= */
function dataNow(){
  try{ return (typeof window !== "undefined" && window.__DATA__) || {}; }catch(e){ return {}; }
}
function resolveRunForName(name){
  var d = dataNow(), idx = d.index || [], runs = d.runs || {}, k;
  for(var i = 0; i < idx.length; i++)
    if(idx[i] && (idx[i].characters || []).indexOf(name) >= 0) return idx[i].run_id;
  for(k in runs)
    if(runs[k] && (runs[k].characters || []).indexOf(name) >= 0) return k;
  try{
    if(typeof RP_WRITER !== "undefined" && RP_WRITER.findCustom && RP_WRITER.findCustom(name)) return "custom";
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var rp = d.rp_cards || {};
  for(k in rp){
    var arr = rp[k] || [];
    for(var j = 0; j < arr.length; j++) if(arr[j] && arr[j].name === name) return k;
  }
  try{
    if(typeof RP_CARDIMPORT !== "undefined" && RP_CARDIMPORT && typeof RP_CARDIMPORT.find === "function"){
      var imported = RP_CARDIMPORT.find(name);
      if(imported) return imported.runId || "imported";
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
/* 当前是否正停在某个聊天里（与 setNav 的 NAV 同一口径）。
 * 只有 NAV==="chat" 才做同角色不重开守卫；其它页面不继承陈旧 CHAT。
 * 正常进入也不算重开。单聊按 runId+name 认；穿越按会话的 worldId+charName 认
 * （魂穿/异世界会话里 charName 就是用户正在对话/扮演的角色）。 */
function currentChatView(){
  try{
    if(typeof NAV === "undefined" || NAV !== "chat") return null;
    if(typeof CHAT === "undefined" || !CHAT) return null;
    if(CHAT.mode === "single" && CHAT.runId && CHAT.name)
      return {mode: "single", runId: String(CHAT.runId), name: String(CHAT.name)};
    if(CHAT.mode === "traverse" && CHAT.travId && typeof RP_TRAVERSE !== "undefined"){
      var t = RP_TRAVERSE.get(CHAT.travId);
      if(t) return {mode: "traverse", runId: String(t.worldId || ""), name: String(t.charName || "")};
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
function cmdOpenChat(args){
  args = args || {};
  var name = String(args.name || "").trim();
  if(!name) return "要给角色名。";
  var explicitRun = String(args.runId || "").trim();
  var runId = explicitRun;
  if(!runId) runId = resolveRunForName(name) || "";
  if(!runId) return "找不到角色「" + name + "」在哪本书里。可以带 runId 直接指定。";
  /* 2026-12-12 真机 bug：用户正在聊天，小助手为发消息调 open_chat，把当前会话
   * 重开成空新会话（穿越会话更直接丢掉 nd_travchat_ 里的历史与计划）。
   * 目标就是当前聊天 → 直接 no-op，绝不重开、不关助手面板。 */
  var cur = currentChatView();
  if(cur && cur.name === name){
    if(!cur.runId || cur.runId === runId)
      return "已在该聊天中（「" + name + "」，runId=" + (cur.runId || runId) +
        "），没有重开；历史、存档与剧情计划都还在。要发消息直接用 chat_send 即可。";
    /* 同名角色在别的书/卡里另有一份（如自创卡 vs 蒸馏卡）：助手只给了名字时
     * 按当前聊天算，绝不因自动解析的 runId 把用户切走；明确指定 runId 才放行。 */
    if(!explicitRun)
      return "已在该聊天中（「" + name + "」，runId=" + cur.runId +
        "），没有重开；同名角色在 " + runId + " 另有一份，如确实要切换请明确 runId。要发消息直接用 chat_send 即可。";
  }
  if(typeof startChat !== "function" && typeof chatWith !== "function") return "开聊入口不可用。";
  try{ if(typeof closeAssistant === "function") closeAssistant(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(typeof startChat === "function") startChat(runId, name);
  else chatWith(runId, name);
  return "已打开与「" + name + "」的聊天（runId=" + runId + "）。";
}

/* ================= 平行存档 ================= */
function savesCtx(){
  if(!inChat()) return {err: "当前不在聊天里，存档是按聊天分的。"};
  if(typeof chatHistKey !== "function" || typeof getSaves !== "function" ||
     typeof savesKey !== "function" || typeof savesStoreSet !== "function")
    return {err: "平行存档接口不可用。"};
  var k = null;
  try{ k = chatHistKey(); }catch(e){ k = null; }
  if(!k) return {err: "当前不在聊天里，存档是按聊天分的。"};
  return {k: k, list: getSaves()};
}
function fmtTime(ts){
  try{ return new Date(ts).toLocaleString("zh-CN", {month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit"}); }
  catch(e){ return String(ts || ""); }
}
function findSave(c, args){
  args = args || {};
  var list = c.list, id = (args.id != null && String(args.id) !== "") ? String(args.id) : "";
  var name = String(args.name || "").trim();
  if(id){
    for(var i = 0; i < list.length; i++) if(String(list[i].id) === id) return list[i];
  }
  if(name){
    for(var j = 0; j < list.length; j++) if((list[j].name || "").indexOf(name) >= 0) return list[j];
  }
  if(args.index != null && String(args.index) !== ""){
    var n = parseInt(args.index, 10);
    if(isFinite(n) && n >= 1 && n <= list.length) return list[n - 1];
  }
  return null;
}
function cmdListSaves(){
  var c = savesCtx(); if(c.err) return c.err;
  if(!c.list.length) return "当前聊天还没有平行存档。";
  return "当前聊天共 " + c.list.length + " 个存档：\n" + c.list.map(function(s, i){
    return (i + 1) + ". id=" + s.id + "「" + (s.name || "未命名") + "」" +
      (s.history || []).length + " 条" + (s.parentId ? "（分支）" : "") + " · " + fmtTime(s.ts);
  }).join("\n");
}
function cmdCreateSave(args){
  args = args || {};
  var c = savesCtx(); if(c.err) return c.err;
  var name = String(args.name || "").trim();
  if(!name) name = "存档 " + fmtTime(Date.now());
  var h = null;
  try{ h = getHist(c.k); }catch(e){ return "聊天记录读取失败，存档已中止。"; }
  var slot = {id: Date.now(), name: name, ts: Date.now(), parentId: null,
    history: h, mem: null, plot: null};
  try{ if(typeof getBranchSrc === "function") slot.parentId = getBranchSrc()[c.k] || null; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof CHAT !== "undefined" && CHAT && CHAT.mode === "single" && typeof RP_MEM !== "undefined")
      slot.mem = RP_MEM.get(CHAT.runId, CHAT.name);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(typeof getPlot === "function") slot.plot = getPlot(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  c.list.push(slot);
  try{ savesStoreSet(savesKey(), JSON.stringify(c.list)); }
  catch(e){ return "存档失败：" + (e && e.message || e); }
  try{ if(typeof setBranchSrc === "function") setBranchSrc(c.k, slot.id); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(typeof achvUnlock === "function") achvUnlock("save_1"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "已新建存档「" + name + "」（id=" + slot.id + "，" + (h || []).length + " 条消息）。";
}
function cmdLoadSave(args){
  var c = savesCtx(); if(c.err) return c.err;
  var s = findSave(c, args);
  if(!s) return "找不到这个存档（给 id、name 或 index（从 1 数））。";
  if(typeof saveHist !== "function") return "历史写入接口不可用。";
  saveHist(c.k, s.history || []);
  try{
    if(typeof CHAT !== "undefined" && CHAT && Object.prototype.hasOwnProperty.call(s, "mem") && typeof RP_MEM !== "undefined"){
      var mc = typeof saveMemCtx === "function" ? saveMemCtx() :
        (CHAT.mode === "single" ? {runId: CHAT.runId, name: CHAT.name} : null);
      if(mc){
        if(s.mem === null && RP_MEM.clear) RP_MEM.clear(mc.runId, mc.name);
        else if(s.mem) RP_MEM.save(mc.runId, mc.name, s.mem);
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(typeof savePlot === "function") savePlot(s.plot === undefined ? null : s.plot); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(typeof setBranchSrc === "function") setBranchSrc(c.k, s.id); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(typeof showChat === "function") showChat(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "已加载存档「" + (s.name || s.id) + "」（" + (s.history || []).length + " 条消息）。";
}
function cmdDeleteSave(args){
  var c = savesCtx(); if(c.err) return c.err;
  var s = findSave(c, args);
  if(!s) return "找不到这个存档（给 id、name 或 index（从 1 数））。";
  var left = c.list.filter(function(x){ return String(x.id) !== String(s.id); });
  try{ savesStoreSet(savesKey(), JSON.stringify(left)); }
  catch(e){ return "存档删除失败：" + (e && e.message || e); }
  try{ if(typeof setBranchSrc === "function") setBranchSrc(c.k, null); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "已删除存档「" + (s.name || s.id) + "」，剩 " + left.length + " 个。";
}

/* ================= 蒸馏域（二期） =================
 * 状态事实源（与蒸馏界面同一套）：
 *   剧本包索引/元数据  nd_package_index / nd_package_<pkgId>_meta
 *   逐人分级           pkg.distillModes（distill_ui.js:590-615）
 *   发现/勾选/档位准备  nd_distill_prep_<书指纹>（distill_ui.js:688-721）
 *   未完成会话          nd_distill_sessions（distill_ui.js:141-177）
 * 本段只读这些存储、只调 DISTILL_PACKAGE / DISTILL_DISCOVER 的公开入口；
 * 不碰 distill_*.js 内部状态（S / RUNS 都是 IIFE 私有）。
 */
var DISTILL_PREP_PREFIX = "nd_distill_prep_";
var DISTILL_PICK_N_KEY = "nd_distill_pick_n";
var DISTILL_SESSIONS_KEY = "nd_distill_sessions";
var DISTILL_SESSION_KEY = "nd_distill_session";
var DISTILL_FULL_MIN_IMPORTANCE = 7;   // 与 distill_ui.js:570 同一口径

function lsJSON(k, dft){
  try{ var s = lsGet(k); return s ? JSON.parse(s) : dft; }catch(e){ return dft; }
}
/* nd_package_* 兜底读：优先 RP_STORE.getSync（真搬家后 LS 副本已删，读 LS 会空），
 * 无值再回落 localStorage（范式同 distill_package.js _storeGet）。 */
function pkgStoreGet(k){
  var s = null;
  try{
    if(typeof RP_STORE !== "undefined" && RP_STORE){
      s = (RP_STORE.getSync || RP_STORE.cacheGet).call(RP_STORE, k);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(s == null){
    try{ s = localStorage.getItem(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  return s;
}
function pkgJSON(k, dft){
  try{ var s = pkgStoreGet(k); return s ? JSON.parse(s) : dft; }catch(e){ return dft; }
}
function lsSetJSON(k, v){
  try{ localStorage.setItem(k, JSON.stringify(v)); return true; }catch(e){ return false; }
}
function distillHash(s){
  s = String(s == null ? "" : s);
  var h = 5381;
  for(var i = 0; i < s.length; i++){ h = ((h << 5) + h + s.charCodeAt(i)) | 0; }
  return (h >>> 0).toString(36);
}
function distillPrepKey(fileName){ return DISTILL_PREP_PREFIX + distillHash(fileName); }
function distillPickKey(fileName){ return "nd_distill_pick_" + distillHash(fileName); }
function distillPkgReady(){
  try{ return typeof DISTILL_PACKAGE !== "undefined" && DISTILL_PACKAGE &&
    typeof DISTILL_PACKAGE.listPackages === "function"; }catch(e){ return false; }
}
function ensureDistillPkg(){
  if(distillPkgReady()) return Promise.resolve(true);
  try{
    if(typeof RP_LAZY !== "undefined" && RP_LAZY && typeof RP_LAZY.ensureGroup === "function")
      return RP_LAZY.ensureGroup("distill").then(function(){ return distillPkgReady(); }, function(){ return false; });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return Promise.resolve(distillPkgReady());
}
function ensureDistillDiscover(){
  if(distillPkgReady() && typeof DISTILL_DISCOVER !== "undefined" && DISTILL_DISCOVER &&
     typeof DISTILL_DISCOVER.discover === "function") return Promise.resolve(true);
  return ensureDistillPkg().then(function(){
    return typeof DISTILL_DISCOVER !== "undefined" && DISTILL_DISCOVER &&
      typeof DISTILL_DISCOVER.discover === "function";
  });
}

/* ---- 剧本包读取：优先公开模块，模块未加载时回落 localStorage ---- */
function distillPkgList(){
  try{ if(distillPkgReady()) return DISTILL_PACKAGE.listPackages() || []; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var a = pkgJSON("nd_package_index", []);
  return Array.isArray(a) ? a : [];
}
function distillPkgGet(id){
  if(!id) return null;
  try{ if(distillPkgReady()){ var p = DISTILL_PACKAGE.getPackage(id); if(p) return p; } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return pkgJSON("nd_package_" + id + "_meta", null);
}
function distillPkgSave(pkg){
  if(!pkg || !pkg.id) return false;
  try{ if(distillPkgReady()){ DISTILL_PACKAGE.updatePackage(pkg); return true; } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return lsSetJSON("nd_package_" + pkg.id + "_meta", pkg);
}
function distillCardStats(pkgId, pkg){
  try{
    if(distillPkgReady()){
      var cards = DISTILL_PACKAGE.listCharacterCards(pkgId) || [];
      return {done: cards.filter(function(c){ return c.hasCard; }).length, total: cards.length};
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var chars = (pkg && pkg.characters) || [], done = 0;
  chars.forEach(function(c){
    try{ if(pkgStoreGet("nd_package_" + pkgId + "_char_" + c.name)) done++; }catch(e){}
  });
  return {done: done, total: chars.length};
}

/* ---- 准备状态 / 会话读取 ---- */
function distillPrepList(){
  var out = [];
  try{
    for(var i = 0; i < localStorage.length; i++){
      var k = localStorage.key(i);
      if(!k || k.indexOf(DISTILL_PREP_PREFIX) !== 0) continue;
      var p = lsJSON(k, null);
      if(p && p.fileName && p.discovered && p.discovered.length){ p._key = k; out.push(p); }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return out.sort(function(a, b){ return (b.ts || 0) - (a.ts || 0); });
}
function distillSessionList(){
  var all = lsJSON(DISTILL_SESSIONS_KEY, {});
  if(!all || typeof all !== "object" || Array.isArray(all)) all = {};
  var legacy = lsJSON(DISTILL_SESSION_KEY, null);
  if(legacy && legacy.pkgId && !all[legacy.pkgId]) all[legacy.pkgId] = legacy;
  var out = [];
  Object.keys(all).forEach(function(k){ if(all[k]) out.push(all[k]); });
  return out.sort(function(a, b){ return (b.ts || 0) - (a.ts || 0); });
}
function distillSessionCtx(pkgId){
  if(!pkgId) return null;
  var all = lsJSON(DISTILL_SESSIONS_KEY, {});
  if(!all || typeof all !== "object" || Array.isArray(all)) all = {};
  if(all[pkgId] && typeof all[pkgId] === "object") return {all: all, sess: all[pkgId], storeKey: DISTILL_SESSIONS_KEY};
  var legacy = lsJSON(DISTILL_SESSION_KEY, null);
  if(legacy && typeof legacy === "object" && legacy.pkgId === pkgId) return {all: null, sess: legacy, storeKey: DISTILL_SESSION_KEY};
  return null;
}
function distillPrepForPkg(pkgId){
  if(!pkgId) return null;
  var ps = distillPrepList();
  for(var i = 0; i < ps.length; i++) if(ps[i].pkgId === pkgId) return ps[i];
  return null;
}
function distillPrepForNovel(novel){
  if(!novel) return null;
  var ps = distillPrepList();
  for(var i = 0; i < ps.length; i++){
    if(ps[i].fileName === novel || String(ps[i].fileName || "").indexOf(novel) >= 0) return ps[i];
  }
  return null;
}
function distillLatestPkg(){
  var list = distillPkgList().slice().sort(function(a, b){
    return (b.updated || b.created || 0) - (a.updated || a.created || 0);
  });
  for(var i = 0; i < list.length; i++){
    var p = distillPkgGet(list[i].id);
    if(p) return p;
  }
  return null;
}
function distillResolvePkg(args){
  args = args || {};
  var id = String(args.pkgId || args.runId || "").trim();
  if(id) return distillPkgGet(id);
  var novel = String(args.novel || args.book || "").trim();
  if(novel){
    var list = distillPkgList();
    for(var i = 0; i < list.length; i++){
      if(String(list[i].novel || "").indexOf(novel) >= 0) return distillPkgGet(list[i].id);
    }
    return null;
  }
  var preps = distillPrepList();
  if(preps.length){
    /* 最新准备状态是权威：它没挂包就返回 null，不去翻旧 prep 的包。 */
    return preps[0].pkgId ? distillPkgGet(preps[0].pkgId) : null;
  }
  /* 没有准备状态时，未完成会话的包是次权威 */
  var sessions = distillSessionList();
  for(var si = 0; si < sessions.length; si++){
    if(sessions[si].pkgId){ var sp = distillPkgGet(sessions[si].pkgId); if(sp) return sp; }
  }
  return distillLatestPkg();
}
function distillResolveCtx(args){
  args = args || {};
  var pkg = distillResolvePkg(args);
  var prep = pkg ? distillPrepForPkg(pkg.id) : null;
  if(!prep && args.novel) prep = distillPrepForNovel(args.novel);
  if(!prep){
    var ps = distillPrepList();
    if(ps.length){
      prep = ps[0];
      /* 没点名目标时，准备状态才是权威：它没挂包就不要再拿“最近包”硬凑，
       * 否则同名角色可能把档位写进另一本书的包。 */
      if(!args.pkgId && !args.runId && !args.novel){
        pkg = prep.pkgId ? distillPkgGet(prep.pkgId) : null;
      }
    }
  }
  if(!pkg && prep && prep.pkgId) pkg = distillPkgGet(prep.pkgId);
  return {pkg: pkg, prep: prep};
}

/* ---- 分级 ---- */
function distillNormGrade(v){
  var s = String(v == null ? "" : v).trim().toLowerCase();
  if(s === "skeleton" || s === "骨架") return "skeleton";
  if(s === "full" || s === "精蒸" || s === "精") return "full";
  if(s === "sketch" || s === "batch" || s === "粗蒸" || s === "粗") return "batch";
  return null;
}
function distillGradeText(m){
  if(m === "batch") return "粗蒸（sketch）";
  if(m === "skeleton") return "骨架（skeleton）";
  return "精蒸（full）";
}
function distillPkgMode(pkg, name){
  var m = pkg && pkg.distillModes && pkg.distillModes[name];
  return (m === "batch" || m === "skeleton") ? m : "full";
}
function distillPrepMode(prep, name){
  var m = prep && prep.charModes && prep.charModes[name];
  return (m === "batch" || m === "skeleton") ? m : "full";
}
function distillDefaultMode(c){
  return (c && (c.importance || 0) >= DISTILL_FULL_MIN_IMPORTANCE) ? "full" : "batch";
}

/* ================= distill_status ================= */
async function cmdDistillStatus(){
  await ensureDistillPkg();   /* 尽力拉起剧本包模块；失败则下面走 localStorage 回落 */
  var sessions = distillSessionList();
  if(sessions.length){
    var s = sessions[0];
    var chars = Array.isArray(s.chars) ? s.chars : [];
    var done = Array.isArray(s.done) ? s.done : [];
    var modes = (s.charModes && typeof s.charModes === "object") ? s.charModes : {};
    var full = 0, batch = 0, skeleton = 0;
    chars.forEach(function(n){ if(modes[n] === "batch") batch++; else if(modes[n] === "skeleton") skeleton++; else full++; });
    var L = ["【当前/最近蒸馏任务】",
      "- 书名：《" + (s.fileName || s.novel || "未命名") + "》",
      "- runId/包ID：" + (s.pkgId || "（无）"),
      "- 阶段：未完成（断点保留，可续蒸）",
      "- 已选角色：" + chars.length + " 人（精蒸 " + full + " · 粗蒸 " + batch + " · 骨架 " + skeleton + "）",
      "- 进度：" + done.length + "/" + chars.length + " 个角色已保存",
      "- 续蒸断点：" + (s.ckptKey ? "已记录" : "无")];
    if(sessions.length > 1) L.push("- 另有 " + (sessions.length - 1) + " 个未完成任务");
    return L.join("\n");
  }
  var preps = distillPrepList();
  if(preps.length){
    var p = preps[0];
    var sel = (p.selected && typeof p.selected === "object") ? p.selected : {};
    var picked = Object.keys(sel).filter(function(k){ return sel[k]; }).length;
    var pDisc = Array.isArray(p.discovered) ? p.discovered : [];
    var f1 = 0, b1 = 0, sk1 = 0;
    pDisc.forEach(function(c){
      if(p.charModes && p.charModes[c.name] === "batch") b1++; else if(p.charModes && p.charModes[c.name] === "skeleton") sk1++; else f1++;
    });
    return ["【当前蒸馏准备】",
      "- 书名：《" + (p.fileName || "未命名") + "》",
      "- runId/包ID：" + (p.pkgId || "（尚未建包）"),
      "- 阶段：待开始（已发现 " + pDisc.length + " 人，已选 " + picked + " 人）",
      "- 分级：精蒸 " + f1 + " · 粗蒸 " + b1 + " · 骨架 " + sk1,
      "- 进度：0/" + pDisc.length + "（尚未开始蒸馏）"].join("\n");
  }
  var pkgs = distillPkgList();
  if(pkgs.length){
    var lp = distillLatestPkg();
    if(lp){
      var st = distillCardStats(lp.id, lp);
      var lpChars = Array.isArray(lp.characters) ? lp.characters : [];
      var f2 = 0, b2 = 0, sk2 = 0;
      lpChars.forEach(function(c){ var m = distillPkgMode(lp, c.name); if(m === "batch") b2++; else if(m === "skeleton") sk2++; else f2++; });
      var stage = (st.total > 0 && st.done >= st.total) ? "已完成" : "未完成（已蒸 " + st.done + "/" + st.total + "）";
      return ["【最近蒸馏剧本包】",
        "- 书名：《" + (lp.novel || "未命名") + "》",
        "- runId/包ID：" + lp.id,
        "- 阶段：" + stage,
        "- 角色：" + lpChars.length + " 人（精蒸 " + f2 + " · 粗蒸 " + b2 + " · 骨架 " + sk2 + "）",
        "- 进度：" + st.done + "/" + st.total + " 张角色卡"].join("\n");
    }
  }
  return "当前没有蒸馏任务：既没有未完成会话，也没有发现准备或剧本包。先在蒸馏页上传小说并跑一次角色发现。";
}

/* ================= distill_candidates ================= */
async function cmdDistillCandidates(args){
  await ensureDistillPkg();
  var ctx = distillResolveCtx(args);
  var pkg = ctx.pkg, prep = ctx.prep;
  var discovered = (prep && prep.discovered && prep.discovered.length) ? prep.discovered : ((pkg && pkg.characters) || []);
  if(!Array.isArray(discovered)) discovered = [];
  if(!discovered.length) return "还没有可列的候选角色：先在蒸馏页上传小说并跑一次角色发现。";
  var novel = (prep && prep.fileName) || (pkg && pkg.novel) || "当前书目";
  var selected = (prep && prep.selected && typeof prep.selected === "object") ? prep.selected : null;
  var modes = (prep && prep.charModes && typeof prep.charModes === "object") ? prep.charModes : null;
  /* 没有准备状态时，用最近会话的 chars/charModes 补“已选/分级” */
  if(!selected || !modes){
    var ss = distillSessionList(), sess = null;
    for(var si = 0; si < ss.length; si++){
      if(!pkg || !ss[si].pkgId || ss[si].pkgId === pkg.id){ sess = ss[si]; break; }
    }
    if(sess){
      if(!selected){
        selected = {};
        var chosen = Array.isArray(sess.chars) ? sess.chars : [];
        discovered.forEach(function(c){ selected[c.name] = chosen.indexOf(c.name) >= 0; });
      }
      if(!modes) modes = (sess.charModes && typeof sess.charModes === "object") ? sess.charModes : {};
    }
  }
  var arr = discovered.slice().sort(function(a, b){
    return (b.importance || 0) - (a.importance || 0) || (b.count || 0) - (a.count || 0);
  });
  var lines = ["《" + novel + "》候选 " + arr.length + " 人（按戏份排序）："];
  arr.forEach(function(c, i){
    var m = modes ? ((modes[c.name] === "batch" || modes[c.name] === "skeleton") ? modes[c.name] : "full") : distillPkgMode(pkg, c.name);
    var sel = selected ? (selected[c.name] === true ? "已选" : "未选") : "（未记录）";
    lines.push((i + 1) + ". " + c.name + " · 提及 " + (c.count || 0) + " 次 · 戏份 ★" +
      (c.importance == null ? 5 : c.importance) + " · " + distillGradeText(m) + " · " + sel);
  });
  return lines.join("\n");
}

/* ================= distill_set_grade ================= */
function distillSyncPrepPlan(prep, name, grade){
  if(!prep || !prep.plan || typeof prep.plan !== "object") return;
  if(typeof DISTILL_UI !== "undefined" && DISTILL_UI && typeof DISTILL_UI.pyramidQuota === "function" &&
     Array.isArray(prep.discovered) && prep.discovered.length){
    var q = DISTILL_UI.pyramidQuota(prep.discovered, prep.selected || {}, prep.charModes || {}, prep.manualFine || {});
    var oldByName = Object.create(null);
    (Array.isArray(prep.plan.chars) ? prep.plan.chars : []).forEach(function(ci){
      if(ci && ci.name) oldByName[ci.name] = ci;
    });
    var discByName = Object.create(null);
    prep.discovered.forEach(function(d){ if(d && d.name) discByName[d.name] = d; });
    prep.plan.chars = q.run.map(function(n){
      var prev = oldByName[n];
      var d = discByName[n] || prev || {};
      return {
        name: n,
        importance: d.importance || 5,
        count: d.count || 0,
        aliases: d.aliases || [],
        mode: q.modes[n] || "full",
        reason: (prev && prev.reason) || ("出现 " + (d.count || 0) + " 次，重要性 ★" + (d.importance || 5))
      };
    });
    var modesCopy = {};
    Object.keys(q.modes).forEach(function(k){ modesCopy[k] = q.modes[k]; });
    prep.plan.modes = modesCopy;
    prep.plan.manualFine = q.manualFine.slice();
    prep.plan.quota = {
      lead: q.lead.length,
      supporting: q.supporting.length,
      omitted: q.omitted.length,
      manualFine: q.manualFine.length
    };
    return;
  }
  prep.plan.modes = (prep.plan.modes && typeof prep.plan.modes === "object") ? prep.plan.modes : {};
  prep.plan.modes[name] = grade;
  if(Array.isArray(prep.plan.chars)){
    prep.plan.chars.forEach(function(ci){
      if(ci && ci.name === name) ci.mode = grade;
    });
  }
  var pmf = Array.isArray(prep.plan.manualFine) ? prep.plan.manualFine.filter(function(n){ return n !== name; }) : [];
  if(grade === "full") pmf.push(name);
  prep.plan.manualFine = pmf;
}
function distillPrepEffectiveMode(prep, name){
  if(!prep) return null;
  if(typeof DISTILL_UI !== "undefined" && DISTILL_UI && typeof DISTILL_UI.pyramidQuota === "function" &&
     Array.isArray(prep.discovered) && prep.discovered.length){
    var sel = Object.assign({}, prep.selected || {});
    if(sel[name] !== true) sel[name] = true;
    var q = DISTILL_UI.pyramidQuota(prep.discovered, sel, prep.charModes || {}, prep.manualFine || {});
    if(q && q.modes && q.modes[name]) return q.modes[name];
  }
  return distillPrepMode(prep, name);
}
async function cmdDistillSetGrade(args){
  args = args || {};
  var name = String(args.name || "").trim();
  if(!name) return "要给角色名 name。";
  var grade = distillNormGrade(args.grade);
  if(!grade) return "grade 只能是 full（精蒸）、sketch（粗蒸）或 skeleton（骨架）。";
  await ensureDistillPkg();   /* 写前确保走 DISTILL_PACKAGE，避免只写 LS 被 RP_STORE 缓存盖住 */
  var ctx = distillResolveCtx(args), pkg = ctx.pkg, prep = ctx.prep;
  if(!pkg && !prep) return "没有可设置的蒸馏任务：先跑一次角色发现。";
  var pkgChars = (pkg && Array.isArray(pkg.characters)) ? pkg.characters : [];
  var prepDisc = (prep && Array.isArray(prep.discovered)) ? prep.discovered : [];
  var inPkg = pkgChars.some(function(c){ return c.name === name; });
  var inPrep = prepDisc.some(function(c){ return c.name === name; });
  if(!inPkg && !inPrep) return "找不到角色「" + name + "」：它不在当前蒸馏候选名单里。";
  var old = inPrep ? distillPrepMode(prep, name) : distillPkgMode(pkg, name);
  var wrote = [];
  if(inPkg){
    pkg.distillModes = (pkg.distillModes && typeof pkg.distillModes === "object") ? pkg.distillModes : {};
    pkg.distillModes[name] = grade;
    pkg.manualFine = (pkg.manualFine && typeof pkg.manualFine === "object") ? pkg.manualFine : {};
    if(grade === "full") pkg.manualFine[name] = true;
    else delete pkg.manualFine[name];
    pkgChars.forEach(function(c){
      if(c && c.name === name){
        if(grade === "full") c.manualFine = true;
        else delete c.manualFine;
      }
    });
    if(!distillPkgSave(pkg)) return "分级写入失败：剧本包存储不可写。";
    wrote.push("剧本包 " + pkg.id + " 的 distillModes/manualFine");
  }
  var prepKey = null;
  if(inPrep){
    prepKey = prep._key || distillPrepKey(prep.fileName);
    prep.charModes = (prep.charModes && typeof prep.charModes === "object") ? prep.charModes : {};
    prep.charModes[name] = grade;
    prep.manualFine = (prep.manualFine && typeof prep.manualFine === "object") ? prep.manualFine : {};
    if(grade === "full") prep.manualFine[name] = true;
    else delete prep.manualFine[name];
    distillSyncPrepPlan(prep, name, grade);
    prep.ts = Date.now();
    delete prep._key;
    if(!lsSetJSON(prepKey, prep)) return "分级写入失败：准备状态存储不可写。";
    wrote.push("准备状态 " + prepKey);
  }
  /* 未完成会话的续蒸用的是 session.charModes 与 session.manualFine，
   * 改档必须双写，否则下次续蒸第 4+ full 仍被 3 人上限截回。 */
  var sessCtx = distillSessionCtx(pkg ? pkg.id : (prep && prep.pkgId));
  if(sessCtx){
    sessCtx.sess.charModes = (sessCtx.sess.charModes && typeof sessCtx.sess.charModes === "object") ? sessCtx.sess.charModes : {};
    sessCtx.sess.charModes[name] = grade;
    sessCtx.sess.manualFine = (sessCtx.sess.manualFine && typeof sessCtx.sess.manualFine === "object") ? sessCtx.sess.manualFine : {};
    if(grade === "full") sessCtx.sess.manualFine[name] = true;
    else delete sessCtx.sess.manualFine[name];
    var sessOk = sessCtx.storeKey === DISTILL_SESSIONS_KEY
      ? lsSetJSON(sessCtx.storeKey, sessCtx.all)
      : lsSetJSON(sessCtx.storeKey, sessCtx.sess);
    if(sessOk) wrote.push("未完成会话 charModes/manualFine");
    else wrote.push("未完成会话 charModes（写入失败）");
  }
  /* 同步内存向导状态 S（distill_start 直读内存 S，不同步会导致立即开跑仍取旧档位） */
  var uiTarget = { pkgId: pkg ? pkg.id : (prep && prep.pkgId) || null, fileName: (prep && prep.fileName) || (pkg && pkg.novel) || null };
  if(typeof DISTILL_UI !== "undefined" && DISTILL_UI && typeof DISTILL_UI.syncGrade === "function"){
    var synced = DISTILL_UI.syncGrade(name, grade, uiTarget);
    if(synced && synced.matched) wrote.push("界面内存状态 S");
  }
  /* 读回验真：校验持久化（含配额生效档位、manualFine、plan.modes）与内存 S 一致 */
  var rb = null, mismatches = [];
  if(inPkg){
    var p2 = distillPkgGet(pkg.id);
    var pkgMode = p2 ? distillPkgMode(p2, name) : null;
    rb = pkgMode;
    if(pkgMode !== grade) mismatches.push("剧本包档位=" + pkgMode);
    var pkgMf = !!(p2 && p2.manualFine && p2.manualFine[name] === true);
    if((grade === "full") !== pkgMf) mismatches.push("剧本包 manualFine=" + pkgMf);
  }
  if(prepKey){
    var p3 = lsJSON(prepKey, null);
    var prepEff = p3 ? distillPrepEffectiveMode(p3, name) : null;
    rb = prepEff;
    if(prepEff !== grade) mismatches.push("准备态配额生效档位=" + prepEff);
    var prepMf = !!(p3 && p3.manualFine && p3.manualFine[name] === true);
    if((grade === "full") !== prepMf) mismatches.push("准备态 manualFine=" + prepMf);
    if(p3 && p3.plan && p3.plan.modes && p3.selected && p3.selected[name] === true && p3.plan.modes[name] !== grade)
      mismatches.push("计划书 plan.modes=" + p3.plan.modes[name]);
  }
  if(typeof DISTILL_UI !== "undefined" && DISTILL_UI && typeof DISTILL_UI.readGrade === "function"){
    var memRb = DISTILL_UI.readGrade(name, uiTarget);
    if(memRb && memRb.matched){
      rb = memRb.effectiveMode;
      if(memRb.effectiveMode !== grade) mismatches.push("内存 S 生效档位=" + memRb.effectiveMode);
      if((grade === "full") !== !!memRb.manualFine) mismatches.push("内存 S manualFine=" + !!memRb.manualFine);
      if(memRb.planMode != null && memRb.selected && memRb.planMode !== grade)
        mismatches.push("内存 S plan.modes=" + memRb.planMode);
    }
  }
  if(mismatches.length){
    return {err: "分级写入后读回验真未生效（期望 " + distillGradeText(grade) + "）：" + mismatches.join("；")};
  }
  return "已把「" + name + "」从 " + distillGradeText(old) + " 改为 " + distillGradeText(grade) +
    "；写回 " + wrote.join("、") + "。读回：" + distillGradeText(rb) + "。";
}

/* ================= distill_discover ================= */
function distillTextFromOrig(title){
  if(typeof RP_ORIG === "undefined" || !RP_ORIG || typeof RP_ORIG.ensure !== "function")
    return Promise.resolve(null);
  var bookId = null;
  try{
    var reg = (typeof RP_ORIG.registry === "function") ? RP_ORIG.registry() : [];
    for(var i = reg.length - 1; i >= 0; i--){
      var t = String(reg[i].title || "");
      if(!title || t === title || t.indexOf(title) >= 0 || title.indexOf(t) >= 0){ bookId = reg[i].id; break; }
    }
    if(!bookId && reg.length) bookId = reg[reg.length - 1].id;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!bookId) return Promise.resolve(null);
  return RP_ORIG.ensure(bookId).then(function(d){
    if(!d || !d.chapters || !d.chapters.length) return null;
    /* 章节还原的文本长度与原始 .txt 不等（切章会 trim），textLen 置 0
     * 让 maybeRestorePrep 跳过长度校验；书名仍是主键。 */
    return {title: d.title || title || bookId, text: d.chapters.map(function(c){ return c.x || ""; }).join("\n"), textLen: 0};
  }).catch(function(e){ console.warn('[fusheng]', e && e.message || e); return null; });
}
async function distillResolveText(args){
  args = args || {};
  try{
    var pu = window.__PENDING_UPLOAD__;
    if(pu && pu.text && String(pu.text).trim())
      return {title: pu.title || "待蒸文本", text: String(pu.text), textLen: String(pu.text).length};
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var prep = null;
  if(args.pkgId || args.runId){
    var pkg = distillPkgGet(args.pkgId || args.runId);
    prep = pkg ? distillPrepForPkg(pkg.id) : null;
  }
  if(!prep && args.novel) prep = distillPrepForNovel(args.novel);
  /* 只有没点名任何目标时才回落到“最近准备状态”，否则会读错书 */
  if(!prep && !args.novel && !args.bookId && !args.pkgId && !args.runId){
    var ps = distillPrepList();
    if(ps.length) prep = ps[0];
  }
  var title = (prep && prep.fileName) || String(args.novel || args.book || "").trim();
  if(!title && (args.pkgId || args.runId)){
    var tp = distillPkgGet(args.pkgId || args.runId);
    if(tp) title = tp.novel || "";
  }
  /* 显式 bookId 优先，避免空 title 时误取“最近上传”的另一本书 */
  if(args.bookId && typeof RP_ORIG !== "undefined" && RP_ORIG && typeof RP_ORIG.ensure === "function"){
    try{
      var d = await RP_ORIG.ensure(args.bookId);
      if(d && d.chapters && d.chapters.length)
        return {title: d.title || args.bookId, text: d.chapters.map(function(c){ return c.x || ""; }).join("\n"), textLen: 0};
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  var got = await distillTextFromOrig(title);
  if(got && got.text) return got;
  return {err: "没有已载入的待蒸文本：请先在蒸馏页上传小说（或从书架点「蒸馏它」），再运行角色发现。"};
}
function distillPersistDiscovered(fileName, chars, textLen){
  var key = distillPrepKey(fileName);
  var old = lsJSON(key, null) || {};
  if(!Array.isArray(chars)) chars = [];
  var discovered = chars.map(function(c){
    return {name: c.name, aliases: c.aliases || [], importance: c.importance == null ? 5 : c.importance,
      count: c.count || 0, reason: c.reason || ""};
  });
  var selected = {}, modes = {};
  if(typeof DISTILL_UI !== "undefined" && DISTILL_UI &&
     typeof DISTILL_UI.selectionRestore === "function" && typeof DISTILL_UI.defaultCharModes === "function"){
    var savedSel = lsJSON(distillPickKey(fileName), null);
    var savedN = parseInt(lsGet(DISTILL_PICK_N_KEY), 10) || 0;
    var defN = (typeof DISTILL_UI.defaultPickCount === "function") ?
      DISTILL_UI.defaultPickCount(discovered.length, savedN, 12) : Math.min(12, discovered.length);
    selected = DISTILL_UI.selectionRestore(discovered, savedSel, defN);
    modes = DISTILL_UI.defaultCharModes(discovered);
  }else{
    discovered.forEach(function(c, i){
      selected[c.name] = i < 12;
      modes[c.name] = distillDefaultMode(c);
    });
  }
  var prep = {fileName: fileName, textLen: textLen || 0, step: 2, depth: old.depth || "full",
    discovered: discovered, selected: selected, charModes: modes, plan: null,
    /* 与 UI 的 runDiscover 同语义：一次新发现 = 一份新准备；pkgId 留空，
     * 回到蒸馏页恢复时再建新包（distill_ui.js:1349-1352），不覆盖旧包。 */
    pkgId: null, ts: Date.now()};
  lsSetJSON(key, prep);
  if(typeof DISTILL_UI !== "undefined" && DISTILL_UI && typeof DISTILL_UI.syncDiscovered === "function") DISTILL_UI.syncDiscovered(prep);
  var selectedCount = Object.keys(selected).filter(function(k){ return selected[k]; }).length;
  var full = 0, batch = 0, skeleton = 0;
  discovered.forEach(function(c){ if(modes[c.name] === "batch") batch++; else if(modes[c.name] === "skeleton") skeleton++; else full++; });
  return {selectedCount: selectedCount, full: full, batch: batch, skeleton: skeleton, prepKey: key};
}
async function cmdDistillDiscover(args){
  var src = await distillResolveText(args);
  if(src.err) return src.err;
  var ok = await ensureDistillDiscover();
  if(!ok) return "角色发现入口 DISTILL_DISCOVER.discover 不可用（蒸馏模块未加载）。请先打开蒸馏页再试。";
  var chars;
  try{ chars = await DISTILL_DISCOVER.discover(src.text, {onProgress: function(){}}); }
  catch(e){ return "角色发现失败：" + ((e && e.message) || e); }
  if(!Array.isArray(chars)) chars = [];
  if(!chars.length) return "发现结束，但没有识别出角色（《" + src.title + "》）。";
  var saved = distillPersistDiscovered(src.title, chars, src.textLen);
  var top = chars.slice(0, 10).map(function(c){ return c.name; });
  return "已对《" + src.title + "》跑完角色发现：发现 " + chars.length + " 人；默认选中 " +
    saved.selectedCount + " 人（精蒸 " + saved.full + " · 粗蒸 " + saved.batch + " · 骨架 " + saved.skeleton + "）。前 10：" +
    top.join("、") + (chars.length > 10 ? " 等" : "") + "。结果已写回准备状态；回蒸馏页重新载入同一本书会自动恢复。";
}

/* ================= distill_start / distill_upgrade ================= */
/* 助手停止信号 → 中止本轮新起的蒸馏 run：工具 run 里 await 的是整条蒸馏链，
 * 只掐助手自己的 LLM AbortController 停不了它；这里把停止事件接到
 * DISTILL_UI.abortRunning。开跑前记下已有 run，只中止新增的，后台原有
 * 蒸馏不受影响。宿主没有 onStop（旧调用/单测）时保持原样。 */
function distillStopWatch(ctx){
  try{
    if(!ctx || typeof ctx.onStop !== "function") return;
    if(typeof DISTILL_UI === "undefined" || !DISTILL_UI) return;
    var before = (typeof DISTILL_UI.runningIds === "function") ? DISTILL_UI.runningIds() : null;
    ctx.onStop(function(){
      try{
        if(typeof DISTILL_UI.abortRunning !== "function") return;
        if(before && typeof DISTILL_UI.runningIds === "function"){
          var now = DISTILL_UI.runningIds() || [];
          var fresh = now.filter(function(id){ return before.indexOf(id) < 0; });
          if(fresh.length) DISTILL_UI.abortRunning(fresh);
          return;
        }
        DISTILL_UI.abortRunning();
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
async function cmdDistillStart(args, ctx){
  if(typeof DISTILL_UI === "undefined" || !DISTILL_UI || typeof DISTILL_UI.startDistill !== "function")
    return {err: "蒸馏启动入口 DISTILL_UI.startDistill 不可用（蒸馏界面模块未加载）。请先打开蒸馏页再试。"};
  distillStopWatch(ctx);
  var res = null;
  try{
    res = await DISTILL_UI.startDistill();
  }catch(e){
    return {err: "启动蒸馏失败：" + ((e && e.message) || e)};
  }
  if(ctx && typeof ctx.isStopped === "function" && ctx.isStopped())
    return "蒸馏已中止（已完成的块已保存，回蒸馏页可从断点续蒸）。";
  /* 入口返回结构化结果时消费它：ok:false 表示本次被界面拒绝/前置不足，
   * 必须把原因回传给调用方，不能泛化成“已调用入口”。旧入口/桩无返回值时
   * 保持原回执兼容。 */
  if(res && res.err) return {err: "蒸馏没有启动：" + String(res.err)};
  if(res && res.ok === false)
    return {err: "蒸馏没有启动：" + String(res.reason || "界面入口拒绝了本次启动") + "。"};
  if(res && res.ok === true && res.running)
    return "该剧本包已在蒸馏中（" + (res.runId || "") + "），进度用 distill_status 查看。";
  return "已调用蒸馏启动入口（与蒸馏页第 4 步「确认，开始蒸馏」是同一个函数）。进度用 distill_status 查看；" +
    "若界面提示缺少选中角色或剧本包，说明准备流程没走完，请先跑 distill_discover 或回蒸馏页完成前 3 步。";
}
async function cmdDistillUpgrade(args, ctx){
  args = args || {};
  var name = String(args.name || "").trim();
  if(!name) return {err: "要给角色名 name。"};
  if(typeof DISTILL_UI === "undefined" || !DISTILL_UI || typeof DISTILL_UI.startUpgrade !== "function")
    return {err: "单人补蒸入口 DISTILL_UI.startUpgrade 不可用（蒸馏界面模块未加载）。请先打开蒸馏页再试。"};
  await ensureDistillPkg();
  var pkg = distillResolveCtx(args).pkg;
  var pkgHasChar = !!pkg && Array.isArray(pkg.characters) &&
    pkg.characters.some(function(c){ return c.name === name; });
  if(!pkg || !pkgHasChar){
    /* 兜底定位：没点名目标时 resolveCtx 按「准备状态权威」口径可能给不出包
     * （如刚跑过一次新发现、prep 已与旧包脱钩）。补蒸是按人找包的命令：
     * 全架扫描含该角色的包，粗蒸档唯一命中才用；多命中报歧义请点名。 */
    var cands = distillPkgList().map(function(e){ return distillPkgGet(e && e.id); })
      .filter(function(p){
        return p && Array.isArray(p.characters) &&
          p.characters.some(function(c){ return c.name === name; });
      });
    var batchCands = cands.filter(function(p){ return distillPkgMode(p, name) === "batch"; });
    if(batchCands.length === 1) pkg = batchCands[0];
    else if(batchCands.length > 1)
      return {err: "有 " + batchCands.length + " 个剧本包都把「" + name + "」列为粗蒸待补蒸，请用 pkgId 或 novel 指定是哪一本。"};
    else if(cands.length) pkg = cands[0];   /* 含其名但非粗蒸：落回下面的档位错误 */
    else if(!pkg)
      return {err: "找不到角色「" + name + "」：没有任何剧本包收录这个角色（可用 pkgId 或 novel 指定，或先在蒸馏页完成角色发现）。"};
  }
  var pkgChars = Array.isArray(pkg.characters) ? pkg.characters : [];
  if(!pkgChars.some(function(c){ return c.name === name; }))
    return {err: "找不到角色「" + name + "」：它不在剧本包 " + pkg.id + "（《" + (pkg.novel || "未命名") + "》）的名单里。"};
  if(distillPkgMode(pkg, name) !== "batch")
    return {err: "「" + name + "」已经是精蒸档了，不用补蒸（要改内容请用角色页的修订/重蒸）。"};
  distillStopWatch(ctx);
  var res = null;
  try{
    res = await DISTILL_UI.startUpgrade(pkg.id, name);
  }catch(e){
    return {err: "补蒸失败：" + ((e && e.message) || e)};
  }
  if(ctx && typeof ctx.isStopped === "function" && ctx.isStopped())
    return "补蒸已中止（原档未动，仍为粗蒸档；回角色页可重新补蒸）。";
  if(res && res.err) return {err: "补蒸没有启动：" + String(res.err)};
  if(res && res.ok === false)
    return {err: "补蒸没有启动：" + String(res.reason || "界面入口拒绝了本次补蒸") + "。"};
  return "已对「" + name + "」调用精蒸补蒸入口（剧本包 " + pkg.id + "，与角色页「⬆ 精蒸补蒸」是同一个函数）。" +
    "注意：补蒸要读原文，若蒸馏页当前没载入《" + (pkg.novel || "该书") + "》的 .txt，界面会提示先上传，不会真的开跑。";
}

/* ================= 注册表 ================= */
var COMMANDS = [
  {id: "get_config", ro: 1,
    desc: "查看当前生效配置概览：聊天端点 host、当前模型、备用模型、RP 参数全量、模型用途分配；API Key 只回掩码，绝不回明文",
    args: "{}", run: cmdGetConfig},
  {id: "set_config",
    desc: "修改一项配置并写回事实源。scope=api 写旧表单（key=model 时按 getCfg 解析顺序切聊天模型：对话用途有分配改分配、没有才写旧表单）；scope=rp 写 RP 配置；scope=role 走 LLM_ROLES.setRole 分配。未知 key 直接拒绝",
    args: "{scope: api|rp|role, key: 配置项, value: 新值}",
    run: cmdSetConfig, summary: summarySetConfig},
  {id: "chat_send",
    desc: "把一条用户消息发进当前聊天，走现有发送管线 sendChatText（会触发 AI 回复）。已在某个聊天里就发消息时直接用它，不要先 open_chat",
    args: "{text}", run: cmdChatSend,
    summary: function(a){ return "在当前聊天发送：「" + cut(a && a.text, 60) + "」"; }},
  {id: "chat_regen",
    desc: "重新生成当前会话（单聊/群聊/穿越）最后一条 AI 回复；用户要求按其思路改写时，必须把具体思路完整放入 instruction（不是发一条新用户消息，也不是只改助手汇报）",
    args: "{instruction?: 用户要求的改写思路}", run: cmdChatRegen,
    summary: function(a){ return "重生最后一条 AI 回复" + (a && a.instruction ? "，按思路：「" + cut(a.instruction, 200) + "」" : ""); }},
  {id: "chat_edit_message",
    desc: "编辑一条聊天消息的文本并写回历史。index 从 0 数；或用 which=last_user|last_ai。只改文本，不触发重生成",
    args: "{index? | which: last_user|last_ai, text}", run: cmdChatEdit,
    summary: function(a){
      var pos = (a && a.index != null) ? ("第 " + (+a.index + 1) + " 条") : ("最后一条 " + (a && a.which === "last_user" ? "用户" : "AI") + " 消息");
      return "编辑" + pos + "为：「" + cut(a && a.text, 50) + "」";
    }},
  {id: "chat_delete_message",
    desc: "删除一条聊天消息。index 从 0 数；或用 which=last_user|last_ai",
    args: "{index? | which: last_user|last_ai}", run: cmdChatDelete,
    summary: function(a){
      return (a && a.index != null) ? ("删除第 " + (+a.index + 1) + " 条消息")
        : ("删除最后一条 " + (a && a.which === "last_user" ? "用户" : "AI") + " 消息");
    }},
  {id: "open_chat",
    desc: "按角色名打开/切换到该角色的聊天（真开聊）。若目标角色和 runId 就是当前聊天，直接 no-op、不重开会话（历史、存档与剧情计划保留）；已在聊天中要发消息请直接用 chat_send，不要先调本命令。name 同名时可用 runId 指定",
    args: "{name, runId?}", run: cmdOpenChat,
    summary: function(a){ return "打开与「" + (a && a.name) + "」的聊天"; }},
  {id: "list_saves", ro: 1,
    desc: "列出当前聊天的平行存档（id/名称/消息数/分支/时间）",
    args: "{}", run: cmdListSaves},
  {id: "create_save",
    desc: "为当前聊天新建一个平行存档（可带名称），写入现有存档存储",
    args: "{name?}", run: cmdCreateSave,
    summary: function(a){ return "新建存档「" + (a && a.name || "自动命名") + "」"; }},
  {id: "load_save",
    desc: "加载当前聊天的一个平行存档（id / name / index 从 1 数），会替换当前聊天记录",
    args: "{id? | name? | index?}", run: cmdLoadSave,
    summary: function(a){ return "加载存档 " + (a && (a.name || a.id || a.index) || "?"); }},
  {id: "delete_save",
    desc: "删除当前聊天的一个平行存档（id / name / index 从 1 数）",
    args: "{id? | name? | index?}", run: cmdDeleteSave,
    summary: function(a){ return "删除存档 " + (a && (a.name || a.id || a.index) || "?"); }},
];

/* 二期：蒸馏域。命令本身始终注册；list() 在宿主没有 RP_LAZY 时把二期命令
 * 过滤掉（真实 App 恒有；一期单测桩环境没有，保持一期工具数不变）。 */
var DISTILL_COMMANDS = [
  {id: "distill_status", ro: 1,
    desc: "查看当前/最近一次蒸馏任务：书名、runId/包ID、阶段、已选人数与精蒸/粗蒸分级、已完成/总数；没有任务时明确说没有",
    args: "{}", run: cmdDistillStatus},
  {id: "distill_candidates", ro: 1,
    desc: "列出角色发现结果里的候选角色：名字、提及次数、戏份分、当前分级（精蒸/粗蒸）、是否已选；可选 pkgId/novel 指定书目",
    args: "{pkgId? | novel?}", run: cmdDistillCandidates},
  {id: "distill_discover",
    desc: "对当前已载入的待蒸文本/书目跑一次角色发现，调 DISTILL_DISCOVER.discover；没有已载入文本时明确报错。会调用模型",
    args: "{bookId? | novel? | pkgId?}", run: cmdDistillDiscover,
    summary: function(a){ return "对《" + (a && (a.bookId || a.novel) || "当前待蒸文本") + "》跑角色发现（会调用模型）"; }},
  {id: "distill_set_grade",
    desc: "设置某角色的蒸馏档位：full=精蒸，sketch=粗蒸。写回剧本包 distillModes 与准备状态 charModes（与蒸馏界面同一事实源）",
    args: "{name, grade: full|sketch|skeleton, pkgId? | novel?}", run: cmdDistillSetGrade,
    summary: function(a){
      var g = distillNormGrade(a && a.grade);
      var label = g === "batch" ? "粗蒸（sketch）" : (g === "full" ? "精蒸（full）" : "未知档位");
      return "把角色「" + (a && a.name || "?") + "」设为" + label;
    }},
  {id: "distill_start",
    desc: "按当前选择与分级启动蒸馏，调 DISTILL_UI.startDistill（与蒸馏页第 4 步「确认，开始蒸馏」同一入口，会调用模型）。前提是准备流程已走完（已发现角色、已勾选、已建包），否则界面入口会拒绝",
    args: "{}", run: cmdDistillStart,
    summary: function(){ return "启动蒸馏（会调用模型，走全套蒸馏链）"; }},
  {id: "distill_upgrade",
    desc: "对单个粗蒸角色补蒸/升级为精蒸，调 DISTILL_UI.startUpgrade(pkgId, name)（与角色页「⬆ 精蒸补蒸」同一入口，会调用模型）。只对粗蒸档角色有效；可用 pkgId 或 novel 指定书目",
    args: "{name, pkgId? | novel?}", run: cmdDistillUpgrade,
    summary: function(a){ return "把「" + (a && a.name || "?") + "」从粗蒸补蒸为精蒸（会调用模型）"; }},
];
DISTILL_COMMANDS.forEach(function(c){ c._distill = 1; });

/* ================= 三期 A：外观域 =================
 * 事实源与设置页完全一致：主题 RP_THEME（nd_theme_v1）、壁纸来源
 * RP_THEME.getBgMode/setBgMode（nd_bg_src_v1）、字体组 RP_FONT（nd_fontset_v1）、
 * 字号 nd_font_scale（只认设置页四档 0.9/1/1.15/1.3，应用 = 写 --fs 变量）、
 * 消息样式 RP_MSGSTYLE（nd_msgstyle_v1）、文字阴影 RP_TSHADOW（nd_tshadow_v1）。 */
var FONT_SCALES = [0.9, 1, 1.15, 1.3];
var FONT_SCALE_NAMES = {"0.9": "小", "1": "标准", "1.15": "大", "1.3": "特大"};

function themeReady(){ return typeof RP_THEME !== "undefined" && RP_THEME && typeof RP_THEME.apply === "function"; }
function fontScaleNow(){
  var v = parseFloat(lsGet("nd_font_scale"));
  return FONT_SCALES.indexOf(v) >= 0 ? v : 1;
}
function applyFontScaleVar(){
  try{
    if(typeof document !== "undefined" && document.documentElement && document.documentElement.style)
      document.documentElement.style.setProperty("--fs", String(fontScaleNow()));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
async function cmdGetAppearance(){
  var L = ["【当前外观】"];
  if(themeReady()){
    var cur = RP_THEME.def(RP_THEME.get());
    L.push("- 主题：" + (cur ? cur.name + "（" + cur.id + "）" : RP_THEME.get()));
    var bgm = RP_THEME.getBgMode();
    var wp = null; try{ wp = RP_THEME.effectiveWp(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    L.push("- 壁纸来源：" + (bgm === "custom" ? "自定义壁纸" : "跟随主题") +
      (wp && wp.kind ? "（当前生效：" + wp.kind + "）" : ""));
  } else L.push("- 主题：（主题模块未加载）");
  if(typeof RP_FONT !== "undefined" && RP_FONT){
    var f = RP_FONT.def(RP_FONT.get());
    L.push("- 字体组：" + (f ? f.name + "（" + f.id + "）" : RP_FONT.get()));
  }
  L.push("- 字号：" + FONT_SCALE_NAMES[String(fontScaleNow())] + "（×" + fontScaleNow() + "）");
  if(typeof RP_MSGSTYLE !== "undefined" && RP_MSGSTYLE){
    var ms = RP_MSGSTYLE.def(RP_MSGSTYLE.get());
    L.push("- 消息样式：" + (ms ? ms.name + "（" + ms.id + "）" : RP_MSGSTYLE.get()));
  }
  if(typeof RP_TSHADOW !== "undefined" && RP_TSHADOW){
    var ts = RP_TSHADOW.def(RP_TSHADOW.get());
    L.push("- 文字阴影：" + (ts ? ts.name + "（" + ts.id + "）" : RP_TSHADOW.get()));
  }
  if(typeof RP_MOTION !== "undefined" && RP_MOTION && typeof RP_MOTION.get === "function"){
    try{ var mo = RP_MOTION.get(); if(mo) L.push("- 动效：" + mo.preset + " / 速度 " + mo.speed); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  if(themeReady()){
    L.push("- 可选主题：" + RP_THEME.THEMES.map(function(t){ return t.name; }).join("、"));
  }
  return L.join("\n");
}
/* 注：切主题不另设命令——assistant 旧工具 set_theme（wSetTheme，带撤销快照）
 * 已覆盖且同走 RP_THEME 事实源，命令层不重复注册（合并规则同名不覆盖）。 */
async function cmdSetWallpaper(args){
  args = args || {};
  var q = String(args.source || args.mode || args.wallpaper || "").trim().toLowerCase();
  var mode = null;
  if(q === "theme" || q === "follow" || q === "跟随主题" || q === "主题") mode = "theme";
  if(q === "custom" || q === "upload" || q === "自定义" || q === "自定义壁纸") mode = "custom";
  if(!mode) return {err: "source 只能是 theme（跟随主题）或 custom（用我上传的自定义壁纸）。"};
  if(!themeReady()) return {err: "主题模块 RP_THEME 未加载，改不了壁纸来源。"};
  RP_THEME.setBgMode(mode);
  try{ if(typeof paintChatBg === "function") paintChatBg(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var back = RP_THEME.getBgMode();
  if(back !== mode) return {err: "壁纸来源写入后读回不一致（期望 " + mode + "，实际 " + back + "）。"};
  var wp = null; try{ wp = RP_THEME.effectiveWp(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(mode === "custom" && wp && wp.kind !== "upload")
    return "已把壁纸来源切到「自定义」，但当前还没有可用的上传壁纸（生效类型 " + (wp ? wp.kind : "?") + "）——先在设置页上传一张自定义壁纸才会显示。";
  return "已把壁纸来源切到「" + (mode === "custom" ? "自定义壁纸" : "跟随主题") + "」（与设置页同一事实源）。";
}
async function cmdSetFontScale(args){
  args = args || {};
  var raw = args.scale != null ? args.scale : (args.size != null ? args.size : args.value);
  var v = null;
  if(typeof raw === "number") v = raw;
  else {
    var s = String(raw == null ? "" : raw).trim();
    var byName = {"小": 0.9, "标准": 1, "大": 1.15, "特大": 1.3};
    if(byName[s] != null) v = byName[s]; else v = parseFloat(s);
  }
  if(FONT_SCALES.indexOf(v) < 0)
    return {err: "字号只认四档：0.9（小）/ 1（标准）/ 1.15（大）/ 1.3（特大），与设置页一致。"};
  try{ localStorage.setItem("nd_font_scale", String(v)); }catch(e){ return {err: "字号写入失败：" + ((e && e.message) || e)}; }
  applyFontScaleVar();
  var back = fontScaleNow();
  if(back !== v) return {err: "字号写入后读回不一致（期望 " + v + "，实际 " + back + "）。"};
  return "已把字号设为「" + FONT_SCALE_NAMES[String(v)] + "」（×" + v + "，与设置页同一事实源）。";
}
async function cmdSetFontset(args){
  args = args || {};
  var q = String(args.font || args.fontset || args.name || args.id || "").trim();
  if(!q) return {err: "要给字体组名或 id（如 文楷 / wenkai）。"};
  if(typeof RP_FONT === "undefined" || !RP_FONT) return {err: "字体模块 RP_FONT 未加载。"};
  var hit = null;
  RP_FONT.SETS.forEach(function(f){ if(f.id === q || f.name === q) hit = f; });
  if(!hit) return {err: "没有叫「" + q + "」的字体组。可选：" +
    RP_FONT.SETS.map(function(f){ return f.name; }).join("、") + "。"};
  RP_FONT.apply(hit.id);
  var now = RP_FONT.def(RP_FONT.get());
  return "已切换字体组为「" + (now ? now.name : hit.name) + "」（与设置页同一事实源）。";
}
async function cmdSetMsgStyle(args){
  args = args || {};
  var q = String(args.style || args.msgstyle || args.name || args.id || "").trim().toLowerCase();
  var byKey = {frameless: "frameless", glass: "glass", bubble: "bubble",
    "无框": "frameless", "毛玻璃": "glass", "气泡": "bubble"};
  var id = byKey[q];
  if(!id) return {err: "消息样式只认三式：无框（frameless）/ 毛玻璃（glass）/ 气泡（bubble）。"};
  if(typeof RP_MSGSTYLE === "undefined" || !RP_MSGSTYLE) return {err: "消息样式模块 RP_MSGSTYLE 未加载。"};
  RP_MSGSTYLE.apply(id, true);
  var now = RP_MSGSTYLE.def(RP_MSGSTYLE.get());
  return "已把消息样式设为「" + (now ? now.name : id) + "」（与设置页同一事实源）。";
}

/* ================= 三期 A：经典收录域 =================
 * 事实源 ND_CLASSICS（www/rp/classics.js）：收录表 nd_classics、
 * 助手人设 nd_classics_persona。设人设流程与 distill_ui.js 的
 * setAssistantFlow 同一条路：buildPersonaText 组装 → setPersona 存快照。 */
function classicsReady(){ return typeof ND_CLASSICS !== "undefined" && ND_CLASSICS && typeof ND_CLASSICS.list === "function"; }
function classicResolve(args, name){
  /* 返回 {pkg} 或 {err}：pkgId 直达 > novel 匹配 > 按角色名全架唯一命中 */
  var id = String((args && (args.pkgId || args.runId)) || "").trim();
  if(id){ var p0 = distillPkgGet(id); return p0 ? {pkg: p0} : {err: "找不到 pkgId=" + id + " 的剧本包。"}; }
  var novel = String((args && args.novel) || "").trim();
  var all = distillPkgList().map(function(e){ return distillPkgGet(e && e.id); }).filter(Boolean);
  if(novel){
    var hits = all.filter(function(p){ return String(p.novel || "").indexOf(novel) >= 0; });
    if(hits.length === 1) return {pkg: hits[0]};
    if(hits.length > 1) return {err: "有 " + hits.length + " 本书名含「" + novel + "」，请用 pkgId 指定。"};
    return {err: "找不到书名含「" + novel + "」的剧本包。"};
  }
  var withChar = all.filter(function(p){
    return Array.isArray(p.characters) && p.characters.some(function(c){ return c.name === name; });
  });
  if(withChar.length === 1) return {pkg: withChar[0]};
  if(withChar.length > 1) return {err: "有 " + withChar.length + " 个剧本包都收录了「" + name + "」，请用 pkgId 或 novel 指定是哪一本。"};
  return {err: "找不到角色「" + name + "」：没有任何剧本包收录这个角色。"};
}
async function cmdListClassics(){
  if(!classicsReady()) return {err: "经典收录模块 ND_CLASSICS 未加载。"};
  var arr = ND_CLASSICS.list();
  var persona = null; try{ persona = ND_CLASSICS.persona(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!arr.length) return "收录架还是空的：还没有任何角色被 ☆ 经典收录。在角色页点 ☆，或用 add_classic 命令收录。";
  var L = ["【经典收录架】共 " + arr.length + " 位："];
  arr.forEach(function(r, i){
    var cur = persona && persona.pkgId === r.pkgId && persona.name === r.name;
    L.push((i + 1) + ". 《" + (r.novel || "未命名") + "》" + r.name + (cur ? "（当前小助手人设）" : ""));
  });
  return L.join("\n");
}
async function cmdAddClassic(args){
  args = args || {};
  var name = String(args.name || "").trim();
  if(!name) return {err: "要给角色名 name。"};
  if(!classicsReady()) return {err: "经典收录模块 ND_CLASSICS 未加载。"};
  await ensureDistillPkg();
  var r = classicResolve(args, name);
  if(r.err) return {err: r.err};
  var pkg = r.pkg;
  if(!Array.isArray(pkg.characters) || !pkg.characters.some(function(c){ return c.name === name; }))
    return {err: "找不到角色「" + name + "」：它不在剧本包 " + pkg.id + "（《" + (pkg.novel || "未命名") + "》）的名单里。"};
  if(ND_CLASSICS.isClassic(pkg.id, name))
    return "「" + name + "」（《" + (pkg.novel || "未命名") + "》）已经在收录架上了，不用重复收录。";
  ND_CLASSICS.toggle(pkg.id, name, pkg.novel || "");
  if(!ND_CLASSICS.isClassic(pkg.id, name)) return {err: "收录写入后读回不一致，请重试。"};
  return "已把「" + name + "」（《" + (pkg.novel || "未命名") + "》）☆ 收录进经典收录架（与角色页 ☆ 同一事实源）。";
}
async function cmdRemoveClassic(args){
  args = args || {};
  var name = String(args.name || "").trim();
  if(!name) return {err: "要给角色名 name。"};
  if(!classicsReady()) return {err: "经典收录模块 ND_CLASSICS 未加载。"};
  var arr = ND_CLASSICS.list().filter(function(r){ return r.name === name; });
  var novel = String(args.novel || "").trim(), pkgId = String(args.pkgId || "").trim();
  if(pkgId) arr = arr.filter(function(r){ return r.pkgId === pkgId; });
  if(novel) arr = arr.filter(function(r){ return String(r.novel || "").indexOf(novel) >= 0; });
  if(!arr.length) return {err: "收录架上没有「" + name + "」，取消不了。"};
  if(arr.length > 1) return {err: "收录架上有 " + arr.length + " 位「" + name + "」（不同书），请用 pkgId 或 novel 指定。"};
  var rec = arr[0];
  ND_CLASSICS.toggle(rec.pkgId, rec.name, rec.novel || "");
  if(ND_CLASSICS.isClassic(rec.pkgId, rec.name)) return {err: "取消收录后读回不一致，请重试。"};
  return "已把「" + name + "」（《" + (rec.novel || "未命名") + "》）移出经典收录架。";
}
async function cmdSetAssistantPersona(args){
  args = args || {};
  if(!classicsReady()) return {err: "经典收录模块 ND_CLASSICS 未加载。"};
  if(args.clear){
    ND_CLASSICS.clearPersona();
    try{ if(typeof refreshAsstIdentity === "function") refreshAsstIdentity(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return ND_CLASSICS.persona() ? {err: "清除人设后读回不一致，请重试。"}
      : "已清除小助手人设，恢复默认浮生小助手。";
  }
  var name = String(args.name || "").trim();
  if(!name) return {err: "要给角色名 name（或传 clear:true 恢复默认小助手）。"};
  var arr = ND_CLASSICS.list().filter(function(r){ return r.name === name; });
  var novel = String(args.novel || "").trim(), pkgId = String(args.pkgId || "").trim();
  if(pkgId) arr = arr.filter(function(r){ return r.pkgId === pkgId; });
  if(novel) arr = arr.filter(function(r){ return String(r.novel || "").indexOf(novel) >= 0; });
  if(!arr.length) return {err: "「" + name + "」还不在经典收录架上——先用 add_classic 收录，再设为小助手人设。"};
  if(arr.length > 1) return {err: "收录架上有 " + arr.length + " 位「" + name + "」（不同书），请用 pkgId 或 novel 指定。"};
  var rec = arr[0];
  var text = "";
  try{ text = ND_CLASSICS.buildPersonaText(rec.pkgId, rec.name); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!text) return {err: "读不到「" + name + "」的角色卡，组装不出人设文本，设不了（卡可能已被删或未蒸出）。"};
  ND_CLASSICS.setPersona({pkgId: rec.pkgId, name: rec.name, novel: rec.novel || "", text: text, ts: Date.now()});
  var back = ND_CLASSICS.persona();
  try{ if(typeof refreshAsstIdentity === "function") refreshAsstIdentity(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!back || back.name !== rec.name) return {err: "人设写入后读回不一致，请重试。"};
  return "已把小助手人设换成「" + rec.name + "」（《" + (rec.novel || "未命名") + "》）：去小助手聊天就是 TA 在跟你说话，能力与工具照旧（与收录架「设为小助手」同一路径）。";
}

/* ================= 三期 B1：备份域 ================= */
async function cmdBackupOverview(){
  await ensureDistillPkg();
  var list = distillPkgList();
  var L = ["【备份盘点】"];
  L.push("- 剧本包：" + list.length + " 个");
  list.forEach(function(e){
    var p = distillPkgGet(e && e.id);
    var n = p && Array.isArray(p.characters) ? p.characters.length : 0;
    L.push("  · 《" + ((p && p.novel) || (e && e.novel) || "未命名") + "》" + n + " 位角色（" + (e && e.id) + "）");
  });
  var nc = classicsReady() ? ND_CLASSICS.list().length : 0;
  L.push("- 经典收录：" + nc + " 位");
  var cfg = readRawCfg();
  L.push("- API 配置：" + (cfg && cfg.key ? "已配 Key（内容不回显）" : "未配 Key") +
    "；端点 " + hostOf(cfg && cfg.base) + "；模型 " + ((cfg && cfg.model) || "（未设）"));
  if(themeReady()) L.push("- 当前主题：" + RP_THEME.def(RP_THEME.get()).name);
  L.push("整包备份用 export_package 组装（与包页导出同一份 JSON）；换机恢复在包页导入。");
  return L.join("\n");
}
async function cmdExportPackage(args){
  args = args || {};
  await ensureDistillPkg();
  if(!(typeof DISTILL_PACKAGE !== "undefined" && DISTILL_PACKAGE && typeof DISTILL_PACKAGE.exportPackage === "function"))
    return {err: "剧本包导出入口 DISTILL_PACKAGE.exportPackage 不可用（包模块未加载）。"};
  var pkg = null;
  var id = String(args.pkgId || args.runId || "").trim();
  if(id) pkg = distillPkgGet(id);
  else if(args.novel){
    var r = classicResolve({novel: args.novel}, "");
    if(r.err) return {err: r.err};
    pkg = r.pkg;
  } else {
    var list = distillPkgList();
    if(list.length) pkg = distillPkgGet(list[list.length - 1].id);
  }
  if(!pkg) return {err: "找不到要导出的剧本包（可用 pkgId 或 novel 指定）。"};
  var data = null;
  try{ data = DISTILL_PACKAGE.exportPackage(pkg.id); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!data) return {err: "导出组装失败：exportPackage 没有返回数据。"};
  var text = "";
  try{ text = JSON.stringify(data); }catch(e){ return {err: "导出组装失败：JSON 序列化出错。"}; }
  var charNames = data.characters ? Object.keys(data.characters) : [];
  var cardN = charNames.filter(function(n){ return !!data.characters[n]; }).length;
  return "已组装《" + (pkg.novel || "未命名") + "》的完整备份 JSON（与包页导出同一组装）：" +
    "共 " + text.length + " 字符，含 " + charNames.length + " 位角色（" + cardN + " 位有完整卡）。" +
    "JSON 全文不贴进聊天（太长）；要文件请在包页点导出下载。换机后在包页导入即可恢复。";
}

/* ================= 三期 B2：行囊/任务域 =================
 * 事实源 RP_BAGQ（www/rp/bagquest.js），纯本地 nd_bagq_v1，按会话键（chatHistKey）分桶。
 * UI 侧同源：js/app_bagquest.js 任务/行囊页所有读写都传 chatHistKey()。
 * key 拿不到（不在聊天里）时如实 {err}，不落到别的键上编数据。
 */
function bagqReady(){
  try{ return typeof RP_BAGQ !== "undefined" && RP_BAGQ &&
    typeof RP_BAGQ.addQuest === "function" && typeof RP_BAGQ.delItem === "function"; }catch(e){ return false; }
}
function bagqKey(){
  if(!inChat()) return {err: "当前不在聊天里，行囊和任务是按会话存的。"};
  var k = histKeyNow();
  if(!k) return {err: "拿不到当前聊天的会话键（chatHistKey），读写不了行囊/任务。"};
  return {k: k};
}
function bagItems(k){
  if(CHAT.mode === "traverse" && typeof RP_TRAVERSE !== "undefined"){
    var st = RP_TRAVERSE.getState(CHAT.travId) || {};
    return (st.items || []).map(function(n, i){ return {id: String(i + 1), name: String(n), n: 1}; });
  }
  return RP_BAGQ.bag(k);
}
function refreshBagPage(){
  try{ if(typeof showBagQuest === "function") showBagQuest(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function cmdListBagQuests(){
  var c = bagqKey(); if(c.err) return {err: c.err};
  if(!bagqReady()) return {err: "行囊/任务模块 RP_BAGQ 未加载。"};
  var bag = bagItems(c.k), qs = RP_BAGQ.quests(c.k);
  if(!bag.length && !qs.length) return "当前聊天的行囊和任务都是空的。在行囊页可添加物品与任务；未完成任务会注入对话提示。";
  var L = ["【行囊】" + (bag.length ? "" : "（空）")];
  bag.forEach(function(it, i){
    L.push((i + 1) + ". " + it.name + (it.n > 1 ? "×" + it.n : "") + (it.note ? "（" + it.note + "）" : "") +
      "（id=" + it.id + "）");
  });
  var act = qs.filter(function(q){ return !q.done; }), done = qs.filter(function(q){ return q.done; });
  L.push("【任务】" + (qs.length ? "未完成 " + act.length + " / 已完成 " + done.length : "（空）"));
  act.forEach(function(q, i){
    L.push((i + 1) + ". [未完成] " + q.title + "（id=" + q.id + "）");
  });
  done.forEach(function(q, i){
    L.push("　" + (i + 1) + ". [已完成] " + q.title + "（id=" + q.id + "）");
  });
  return L.join("\n");
}
function cmdAddQuest(args){
  args = args || {};
  var text = String(args.text == null ? "" : args.text).trim();
  if(!text) return {err: "要给任务内容 text（做什么，60 字内）。"};
  var c = bagqKey(); if(c.err) return {err: c.err};
  if(!bagqReady()) return {err: "行囊/任务模块 RP_BAGQ 未加载。"};
  var q = RP_BAGQ.addQuest(c.k, text);
  if(!q) return {err: "任务没写进去（addQuest 拒绝，可能为空或超 60 字）。"};
  var back = RP_BAGQ.quests(c.k).filter(function(x){ return x.id === q.id; })[0];
  if(!back) return {err: "任务写入后读回不一致，请重试。"};
  refreshBagPage();
  return "已给当前聊天记下任务：" + back.title + "（id=" + back.id + "，未完成）。未完成任务会注入对话提示。";
}
function cmdCompleteQuest(args){
  args = args || {};
  var c = bagqKey(); if(c.err) return {err: c.err};
  if(!bagqReady()) return {err: "行囊/任务模块 RP_BAGQ 未加载。"};
  var qs = RP_BAGQ.quests(c.k);
  if(!qs.length) return {err: "当前聊天还没有任务，先用 add_quest 记一条。"};
  var id = String(args.id == null ? "" : args.id).trim();
  var text = String(args.text == null ? "" : args.text).trim();
  var q = null;
  if(id){
    q = qs.filter(function(x){ return x.id === id; })[0];
    if(!q) return {err: "找不到 id 为「" + id + "」的任务。用 list_bag_quests 看 id。"};
  } else if(text){
    var hits = qs.filter(function(x){ return x.title.indexOf(text) >= 0; });
    if(!hits.length) return {err: "找不到文本含「" + text + "」的任务。"};
    if(hits.length > 1) return {err: "有 " + hits.length + " 条任务都含「" + text + "」，请用 id 指定是哪条：" +
      hits.map(function(x){ return x.id + "「" + x.title + "」"; }).join("、") + "。"};
    q = hits[0];
  } else {
    return {err: "要给任务 id 或文本片段 text（用 list_bag_quests 查）。"};
  }
  if(q.done) return {err: "任务「" + q.title + "」（id=" + q.id + "）已经是完成状态，不用再标。"};
  if(!RP_BAGQ.setQuestDone(c.k, q.id, true)) return {err: "任务标记失败（setQuestDone 返回 false）。"};
  var back = RP_BAGQ.quests(c.k).filter(function(x){ return x.id === q.id; })[0];
  if(!back || !back.done) return {err: "任务标记后读回不一致，请重试。"};
  refreshBagPage();
  return "已把任务「" + back.title + "」（id=" + back.id + "）标为完成。";
}
function cmdDropBagItem(args){
  args = args || {};
  var c = bagqKey(); if(c.err) return {err: c.err};
  if(!bagqReady()) return {err: "行囊/任务模块 RP_BAGQ 未加载。"};
  var bag = bagItems(c.k);
  if(!bag.length) return {err: "当前聊天的行囊是空的，没东西可移除。"};
  var id = String(args.id == null ? "" : args.id).trim();
  var name = String(args.name == null ? "" : args.name).trim();
  var it = null;
  if(id){
    it = bag.filter(function(x){ return x.id === id; })[0];
    if(!it) return {err: "找不到 id 为「" + id + "」的物品。用 list_bag_quests 看 id。"};
  } else if(name){
    var exact = bag.filter(function(x){ return x.name === name; });
    var hits = exact.length ? exact : bag.filter(function(x){ return x.name.indexOf(name) >= 0; });
    if(!hits.length) return {err: "行囊里没有名字含「" + name + "」的物品。"};
    if(hits.length > 1) return {err: "有 " + hits.length + " 件物品都叫/含「" + name + "」，请用 id 指定是哪件：" +
      hits.map(function(x){ return x.id + "「" + x.name + "」"; }).join("、") + "。"};
    it = hits[0];
  } else {
    return {err: "要给物品 id 或名字 name（用 list_bag_quests 查）。"};
  }
  if(CHAT.mode === "traverse" && typeof RP_TRAVERSE !== "undefined"){
    var st = RP_TRAVERSE.getState(CHAT.travId) || {};
    st.items = (st.items || []).filter(function(n, i){ return String(i + 1) !== it.id; });
    RP_TRAVERSE.saveState(CHAT.travId, st);
    if(bagItems(c.k).length !== bag.length - 1) return {err: "物品移除后读回不一致，请重试。"};
    refreshBagPage();
    return "已从行囊移除「" + it.name + "」，剩 " + st.items.length + " 件。";
  }
  /* 移除真入口：RP_BAGQ.delItem（只按 id）；按名字时先读回定位 id，再走同一入口 */
  if(!RP_BAGQ.delItem(c.k, it.id)) return {err: "物品移除失败（delItem 返回 false）。"};
  var back = RP_BAGQ.bag(c.k).filter(function(x){ return x.id === it.id; })[0];
  if(back) return {err: "物品移除后读回仍在，请重试。"};
  refreshBagPage();
  return "已从行囊移除「" + it.name + "」（id=" + it.id + "），剩 " + RP_BAGQ.bag(c.k).length + " 件。";
}

/* ================= 三期 B3：世界数值域 =================
 * 事实源 RP_WORLDSIM（www/rp/worldsim.js），纯本地 nd_worldsim_<chatId>。
 * chatId 口径与 UI 同源：app_chat_hud.js simChatKey() 就是 chatHistKey()，
 * 单聊=chatKey(runId,name)（chat.js:1125 同口径）、群聊=groupKey(runId,members)、
 * 穿越=nd_travchat_<travId>（chat.js:1823）。这里统一走 histKeyNow() 拿同一个键。
 * 拿不到（不在聊天里）时如实 {err}，不落到别的键上编数据。
 * adjust_world_time 选 adjustTime（chatId, minutes, hint）而不是 setDateTime：
 * setDateTime 需要给全 y/m/d/min 四参（0/缺省会被当"不改"），对"推/回拨 N 分钟"
 * 这个需求多算一步还容易把日期写坏；adjustTime 是同文件对 UI 暴露的同一入口
 * （app_chat_hud.js:213、app_chat_settings.js:909 都走它），加法语义直接。
 */
function worldsimReady(){
  try{ return typeof RP_WORLDSIM !== "undefined" && RP_WORLDSIM &&
    typeof RP_WORLDSIM.get === "function" && typeof RP_WORLDSIM.setWeather === "function" &&
    typeof RP_WORLDSIM.adjustTime === "function"; }catch(e){ return false; }
}
function wsKey(){
  if(!inChat()) return {err: "当前不在聊天里，世界状态是按会话存的。"};
  var k = histKeyNow();
  if(!k) return {err: "拿不到当前聊天的会话键（chatHistKey），读写不了世界状态。"};
  return {k: k};
}
function wsWeatherName(id){
  try{
    var list = RP_WORLDSIM.WEATHER || [];
    for(var i = 0; i < list.length; i++) if(list[i].id === id) return list[i].name;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
function cmdWorldState(){
  var c = wsKey(); if(c.err) return {err: c.err};
  if(!worldsimReady()) return {err: "世界模拟模块 RP_WORLDSIM 未加载。"};
  var st = RP_WORLDSIM.get(c.k);
  if(!st) return "当前聊天还没有世界状态（世界模拟会在角色聊天进行中自动生成；也可以在聊天设置页手动开启/初始化）。";
  var L = ["【世界状态】"];
  try{ L.push("时间：" + RP_WORLDSIM.fmtTime(st)); }catch(e){ L.push("时间：" + st.y + "年" + st.m + "月" + st.d + "日 " + st.min + "分"); }
  try{ L.push("天气：" + RP_WORLDSIM.weatherName(st.wx)); }catch(e){ L.push("天气：" + st.wx); }
  try{ L.push("地点：" + RP_WORLDSIM.curPlace(st).name); }catch(e){ L.push("地点id：" + st.cur); }
  if(st.era) L.push("年号：" + st.era);
  if(st.present && st.present.length) L.push("在场：" + st.present.join("、"));
  if(st.places && st.places.length) L.push("已登记地点：" + st.places.length + " 处");
  if(st.msgCount != null) L.push("累计消息：" + st.msgCount + " 条");
  return L.join("\n");
}
function cmdSetWeather(args){
  args = args || {};
  var c = wsKey(); if(c.err) return {err: c.err};
  if(!worldsimReady()) return {err: "世界模拟模块 RP_WORLDSIM 未加载。"};
  var raw = args.weather == null ? "" : String(args.weather).trim();
  if(!raw) return {err: "要给 weather（" + (RP_WORLDSIM.WEATHER || []).map(function(w){ return w.name; }).join("/") + "）。"};
  var wid = null;
  if(/^\d+$/.test(raw)) wid = parseInt(raw, 10);
  else {
    var list = RP_WORLDSIM.WEATHER || [];
    for(var i = 0; i < list.length; i++) if(list[i].name === raw) wid = list[i].id;
  }
  if(wid == null) return {err: "不认识的天气「" + raw + "」。可选：" + (RP_WORLDSIM.WEATHER || []).map(function(w){ return w.name; }).join("/") + "。"};
  RP_WORLDSIM.setWeather(c.k, wid, {});
  try{ if(typeof renderSimBar === "function") renderSimBar(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var back = RP_WORLDSIM.get(c.k);
  if(!back || back.wx !== wid) return {err: "天气写入后读回不一致，请重试。"};
  return "当前聊天天气已改为「" + wsWeatherName(back.wx) + "」。" +
    "时间 " + (function(){ try{ return RP_WORLDSIM.fmtTime(back); }catch(e){ return back.min + "分"; } })() +
    "、地点 " + (function(){ try{ return RP_WORLDSIM.curPlace(back).name; }catch(e){ return back.cur; } })();
}
function cmdAdjustWorldTime(args){
  args = args || {};
  var c = wsKey(); if(c.err) return {err: c.err};
  if(!worldsimReady()) return {err: "世界模拟模块 RP_WORLDSIM 未加载。"};
  if(args.minutes == null || args.minutes === "") return {err: "要给 minutes：推进用正数、回拨用负数（单位分钟，如 30 或 -120）。"};
  var n = parseInt(args.minutes, 10);
  if(!isFinite(n)) return {err: "minutes 必须是数字（分钟，正推进/负回拨）。"};
  if(!n) return {err: "minutes 是 0，时间不会变。要推进给正数，要回拨给负数。"};
  // Capture the baseline before mutating, including the default for new chats.
  var before = RP_WORLDSIM.get(c.k) || RP_WORLDSIM.ensure(c.k, {});
  var want = Object.assign({}, before);
  RP_WORLDSIM.addMinutes(want, n);
  RP_WORLDSIM.adjustTime(c.k, n, {});
  try{ if(typeof renderSimBar === "function") renderSimBar(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var back = RP_WORLDSIM.get(c.k);
  if(!back) return {err: "时间调整后读回不到状态，请重试。"};
  if(want.min !== back.min || want.d !== back.d || want.m !== back.m || want.y !== back.y)
    return {err: "时间写入后读回不一致，请重试。"};
  return "已把当前聊天时间" + (n > 0 ? "推进" : "回拨") + " " + Math.abs(n) + " 分钟。" +
    "现在：" + (function(){ try{ return RP_WORLDSIM.fmtTime(back); }catch(e){ return back.y + "年" + back.m + "月" + back.d + "日 " + back.min + "分"; } })();
}

var PHASE3_COMMANDS = [
  {id: "get_appearance", ro: 1,
    desc: "查看当前外观：主题、壁纸来源、字体组、字号档、消息样式、文字阴影、动效",
    args: "{}", run: cmdGetAppearance},
  {id: "set_wallpaper",
    desc: "切换聊天壁纸来源：theme=跟随当前主题壁纸，custom=用用户上传的自定义壁纸（nd_bg_src_v1，与设置页同一事实源）。只能切来源，生成不了新图",
    args: "{source: theme|custom}", run: cmdSetWallpaper,
    summary: function(a){
      var q = String(a && (a.source || a.mode) || "");
      return "把壁纸来源切到「" + (q === "custom" ? "自定义壁纸" : "跟随主题") + "」";
    }},
  {id: "set_font_scale",
    desc: "设置全局字号档：0.9 小 / 1 标准 / 1.15 大 / 1.3 特大（nd_font_scale，与设置页四档一致，写后立即应用）",
    args: "{scale: 0.9|1|1.15|1.3 或 小|标准|大|特大}", run: cmdSetFontScale,
    summary: function(a){ return "把字号设为 " + (a && a.scale != null ? a.scale : "?") + " 档"; }},
  {id: "set_fontset",
    desc: "切换字体组：默认/文楷/宋体/毛笔/得意（RP_FONT，nd_fontset_v1，与设置页同一事实源）",
    args: "{font: 字体组名或id}", run: cmdSetFontset,
    summary: function(a){ return "切换字体组为「" + (a && (a.font || a.name || a.id) || "?") + "」"; }},
  {id: "set_msg_style",
    desc: "切换消息样式三式：无框 frameless（默认）/ 毛玻璃 glass / 气泡 bubble（RP_MSGSTYLE，nd_msgstyle_v1，与设置页同一事实源）",
    args: "{style: frameless|glass|bubble 或 无框|毛玻璃|气泡}", run: cmdSetMsgStyle,
    summary: function(a){ return "把消息样式设为「" + (a && (a.style || a.name) || "?") + "」"; }},
  {id: "list_classics", ro: 1,
    desc: "列出经典收录架：跨书 ☆ 收录的角色（书名/角色名），并标出当前小助手人设是谁",
    args: "{}", run: cmdListClassics},
  {id: "add_classic",
    desc: "把一个角色 ☆ 收录进经典收录架（ND_CLASSICS，与角色页 ☆ 同一事实源）；可用 pkgId 或 novel 指定书目",
    args: "{name, pkgId? | novel?}", run: cmdAddClassic,
    summary: function(a){ return "把「" + (a && a.name || "?") + "」☆ 收录进经典收录架"; }},
  {id: "remove_classic",
    desc: "把一个角色移出经典收录架（ND_CLASSICS.toggle，与角色页 ☆ 同一事实源）；同名多本时用 pkgId 或 novel 指定",
    args: "{name, pkgId? | novel?}", run: cmdRemoveClassic,
    summary: function(a){ return "把「" + (a && a.name || "?") + "」移出经典收录架"; }},
  {id: "backup_overview", ro: 1,
    desc: "盘点可备份内容：剧本包数量与名单（附每包角色数）、经典收录数、API 是否已配置（只报有无、绝不回 Key 明文）、当前主题",
    args: "{}", run: cmdBackupOverview},
  {id: "export_package",
    desc: "组装一个剧本包的完整备份 JSON（DISTILL_PACKAGE.exportPackage，与包页导出同一组装）：回执给体量与内容计数，JSON 全文不贴进聊天（太长），下载文件在包页导出。导入/恢复走 UI 文件选择器，命令层做不了",
    args: "{pkgId? | novel?}", run: cmdExportPackage,
    summary: function(a){ return "组装剧本包备份 JSON（" + (a && (a.novel || a.pkgId) || "最近的包") + "）"; }},
  {id: "set_assistant_persona",
    desc: "把某个已收录角色设为小助手人设（从卡组装人设文本存 nd_classics_persona，与收录架「设为小助手」同一路径，助手能力工具照旧）；clear:true 恢复默认小助手",
    args: "{name, pkgId? | novel?} 或 {clear: true}", run: cmdSetAssistantPersona,
    summary: function(a){
      if(a && a.clear) return "清除小助手人设，恢复默认浮生小助手";
      return "把小助手人设换成「" + (a && a.name || "?") + "」";
    }},
  {id: "list_bag_quests", ro: 1,
    desc: "查看当前聊天的行囊物品与任务列表：未完成任务在前（带状态与 id），任务/物品都按会话存（与行囊页同一事实源）",
    args: "{}", run: cmdListBagQuests},
  {id: "add_quest",
    desc: "给当前聊天记一条任务（RP_BAGQ.addQuest，与行囊页「任务日志」同一事实源，60 字内）；未完成任务会注入对话提示",
    args: "{text}", run: cmdAddQuest,
    summary: function(a){ return "记下任务「" + (a && a.text || "?") + "」"; }},
  {id: "complete_quest",
    desc: "把当前聊天的一条任务标为完成（RP_BAGQ.setQuestDone，与行囊页 ✔ 同一事实源）；给任务 id 或文本片段，多命中报歧义",
    args: "{id | text}", run: cmdCompleteQuest,
    summary: function(a){ return "完成任务" + (a && a.id ? "（id=" + a.id + "）" : "「" + (a && a.text || "?") + "」"); }},
  {id: "drop_bag_item",
    desc: "从当前聊天的行囊移除一件物品（RP_BAGQ.delItem，与行囊页删除同一事实源）；给物品 id 或名字 name，按名多命中报歧义",
    args: "{id | name}", run: cmdDropBagItem,
    summary: function(a){ return "从行囊移除" + (a && a.id ? "物品（id=" + a.id + "）" : "「" + (a && a.name || "?") + "」"); }},
  {id: "world_state", ro: 1,
    desc: "查看当前聊天的世界状态摘要：时间（含时辰）、天气、当前地点、在场人物等（RP_WORLDSIM，与世界状态条同一事实源，按会话存）",
    args: "{}", run: cmdWorldState},
  {id: "set_weather",
    desc: "设置当前聊天的世界天气（RP_WORLDSIM.setWeather，与世界状态条天气同一事实源）；可选：晴/多云/阴/雨/雪/雾/雷阵雨，写后读回核对",
    args: "{weather: 晴|多云|阴|雨|雪|雾|雷阵雨 或 0-6}", run: cmdSetWeather,
    summary: function(a){ return "把天气改为「" + (a && a.weather != null ? a.weather : "?") + "」"; }},
  {id: "adjust_world_time",
    desc: "推进或回拨当前聊天的世界时间（RP_WORLDSIM.adjustTime，与聊天设置页「调整时间」同一入口）：minutes 正数推进、负数回拨，单位分钟；跨天自动换日",
    args: "{minutes: 正推进 | 负回拨}", run: cmdAdjustWorldTime,
    summary: function(a){
      var n = parseInt(a && a.minutes, 10);
      return "把世界时间" + (n > 0 ? "推进" : "回拨") + " " + (isFinite(n) ? Math.abs(n) : "?") + " 分钟";
    }},
];
PHASE3_COMMANDS.forEach(function(c){ c._p3 = 1; });

function register(cmd){
  if(!cmd || !cmd.id) throw new Error("命令必须有 id");
  if(typeof cmd.run !== "function") throw new Error("命令 " + cmd.id + " 缺少 run");
  if(!cmd.ro && typeof cmd.summary !== "function")
    throw new Error("写命令 " + cmd.id + " 必须有 summary（改动单展示）");
  REG[cmd.id] = cmd;
  /* 运行期追加的命令：若 assistant 已在，立即并入 TOOLS（二期/三期扩展位） */
  try{
    if(typeof ASSISTANT !== "undefined" && ASSISTANT && typeof ASSISTANT._mergeCommands === "function")
      ASSISTANT._mergeCommands();
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return cmd;
}
function list(){
  /* 没有 RP_LAZY 的宿主（一期单测桩）不把二期命令交给 assistant：
   * 命令仍在 REG 里可用 get()/ids() 访问，只是不并入 TOOLS，保持一期 57 个工具。 */
  var noLazy = !(typeof RP_LAZY !== "undefined" && RP_LAZY && typeof RP_LAZY.ensureGroup === "function");
  return Object.keys(REG).map(function(k){ return REG[k]; }).filter(function(c){
    return !(noLazy && (c._distill || c._p3 || c._ext));
  });
}
function get(id){ return REG[id] || null; }
function has(id){ return !!REG[id]; }
function ids(){ return Object.keys(REG); }

COMMANDS.forEach(register);
/* 二期命令始终进注册表；list() 会在无 RP_LAZY 的桩环境过滤，避免改变一期工具数。 */
DISTILL_COMMANDS.forEach(register);
/* 三期 A 同理（_p3 标记，桩环境过滤）。 */
PHASE3_COMMANDS.forEach(register);

return {
  register: register,
  list: list,
  get: get,
  has: has,
  ids: ids,
  _REG: REG
};
})();
