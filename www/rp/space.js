/* RP_SPACE — 「间 · 局外聊天」只读讨论台（UMD/CommonJS，globalThis.RP_SPACE）。
 * 纯函数，无 DOM、无网络、无定时器；仅通过 localStorage 按聊存取对话记录。
 * 只做讨论、查询、分析、建议：不写正文、不改设定/世界书/历史，不生成可应用卡片。
 * 存储键：nd_rp_space_v1::<runId>::<name>，形状 {version:1,messages:[],updatedAt:""}。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(typeof globalThis !== "undefined") globalThis.RP_SPACE = api;
  else if(root) root.RP_SPACE = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";
  var PREFIX = "nd_rp_space_v1::";
  var ROLES = ["user", "assistant", "system"];
  var MAX_DESC = 800;
  var MAX_WB_ENTRIES = 12;
  var MAX_WB_CHARS = 4000;
  var MAX_EXTRA = 1000;
  var HISTORY_LIMIT = 12;
  var MAX_MESSAGES = 40;

  function _str(v){ return v == null ? "" : String(v); }
  function _trim(v){ return _str(v).trim(); }

  function _truncate(s, max){
    s = _str(s);
    if(max <= 0) return "";
    if(s.length <= max) return s;
    if(max === 1) return "…";
    return s.slice(0, max - 1) + "…";
  }

  /* ---------- 存储 ---------- */
  function scopeKey(runId, name){
    return PREFIX + _str(runId) + "::" + _str(name);
  }
  function _ls(){
    try{ return (root && root.localStorage) || null; }catch(e){ return null; }
  }
  function emptyState(){
    return {version: 1, messages: [], updatedAt: ""};
  }
  function normalizeState(raw){
    var src = (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
    var rawMsgs = Array.isArray(src.messages) ? src.messages : [];
    var msgs = [];
    for(var i = 0; i < rawMsgs.length; i++){
      var m = rawMsgs[i];
      if(!m || typeof m !== "object" || Array.isArray(m)) continue;
      var role = _trim(m.role);
      if(ROLES.indexOf(role) < 0) continue;
      var content = _trim(m.content);
      if(!content) continue;
      var item = {role: role, content: content};
      if(m.at != null && _trim(m.at)) item.at = _str(m.at);
      msgs.push(item);
    }
    if(msgs.length > MAX_MESSAGES) msgs = msgs.slice(msgs.length - MAX_MESSAGES);
    return {
      version: 1,
      messages: msgs,
      updatedAt: _str(src.updatedAt)
    };
  }
  function load(scope){
    try{
      var ls = _ls();
      var raw = ls ? ls.getItem(scope) : null;
      if(!raw) return emptyState();
      var v = JSON.parse(raw);
      if(!v || typeof v !== "object" || Array.isArray(v)) return emptyState();
      if(!Array.isArray(v.messages)) return emptyState();
      return normalizeState(v);
    }catch(e){ return emptyState(); }
  }
  function save(scope, state){
    var out = normalizeState(state);
    try{
      var ls = _ls();
      if(ls) ls.setItem(scope, JSON.stringify(out));
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
    return out;
  }
  function clear(scope){
    try{
      var ls = _ls();
      if(ls) ls.removeItem(scope);
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  }

  /* ---------- 上下文 ---------- */
  function _wbEntries(card){
    var wb = (card && Array.isArray(card.worldbook)) ? card.worldbook : [];
    return wb.slice(0, MAX_WB_ENTRIES);
  }
  function _wbBlock(card){
    var entries = _wbEntries(card);
    if(!entries.length) return "";
    var lines = [];
    for(var i = 0; i < entries.length; i++){
      var e = entries[i];
      if(!e || typeof e !== "object") continue;
      var title = _trim(e.title || e.name || e.comment || "");
      var content = _trim(e.content || e.rules || e.text || "");
      if(!title && !content) continue;
      lines.push("- " + (title || "条目") + "：" + content);
    }
    if(!lines.length) return "";
    return _truncate(lines.join("\n"), MAX_WB_CHARS);
  }
  function buildContext(card, opts){
    var c = (card && typeof card === "object") ? card : {};
    var parts = [];
    var name = _trim(c.name);
    if(name) parts.push("角色：" + name);
    var desc = _truncate(_trim(c.description), MAX_DESC);
    if(desc) parts.push("简介：" + desc);
    var wb = _wbBlock(c);
    if(wb) parts.push("世界书：\n" + wb);
    var extra = (opts && typeof opts === "object")
      ? _truncate(_trim(opts.extra), MAX_EXTRA) : "";
    if(extra) parts.push("补充资料：\n" + extra);
    return parts.join("\n");
  }

  /* ---------- 提示词 ---------- */
  function _systemPrompt(){
    return "你是「间」的局外顾问，只做讨论、查询、分析、建议。"
      + "你不写角色扮演正文，不改写设定，不生成可应用卡片，不声称已保存任何改动。"
      + "你只依据给定资料作答；资料里没有或你不知道的，就直说不知道，不编造。"
      + "这是只读工作台：回答不会应用到正文、设定、世界书或聊天历史。";
  }
  function _contextText(contextText){
    if(contextText == null) return "";
    if(typeof contextText === "string") return contextText.trim();
    if(typeof contextText === "object"){
      if(typeof contextText.text === "string") return contextText.text.trim();
      if(typeof contextText.context === "string") return contextText.context.trim();
      return "";
    }
    return _trim(contextText);
  }
  function buildMessages(state, userInput, contextText){
    var input = _trim(userInput);
    if(!input) return [];
    var st = normalizeState(state);
    var system = _systemPrompt();
    var ctx = _contextText(contextText);
    if(ctx) system += "\n\n【当前资料】\n" + ctx;
    var messages = [{role: "system", content: system}];
    var history = st.messages.filter(function(m){
      return m && (m.role === "user" || m.role === "assistant");
    }).slice(-HISTORY_LIMIT);
    for(var i = 0; i < history.length; i++){
      messages.push({role: history[i].role, content: history[i].content});
    }
    messages.push({role: "user", content: input});
    return messages;
  }

  /* ---------- 对话状态 ---------- */
  function appendMessage(state, role, content, at){
    var st = normalizeState(state);
    var r = _trim(role);
    if(ROLES.indexOf(r) < 0) return st;
    var c = _trim(content);
    if(!c) return st;
    var atStr = at == null ? "" : _trim(at);
    if(!atStr){
      try{ atStr = new Date().toISOString(); }catch(e){ atStr = ""; }
    }
    var msgs = st.messages.slice();
    var item = {role: r, content: c};
    if(atStr) item.at = atStr;
    msgs.push(item);
    if(msgs.length > MAX_MESSAGES) msgs = msgs.slice(msgs.length - MAX_MESSAGES);
    return {
      version: 1,
      messages: msgs,
      updatedAt: atStr || st.updatedAt
    };
  }

  return {
    PREFIX: PREFIX,
    ROLES: ROLES,
    MAX_DESC: MAX_DESC,
    MAX_WB_ENTRIES: MAX_WB_ENTRIES,
    MAX_WB_CHARS: MAX_WB_CHARS,
    MAX_EXTRA: MAX_EXTRA,
    HISTORY_LIMIT: HISTORY_LIMIT,
    MAX_MESSAGES: MAX_MESSAGES,
    scopeKey: scopeKey,
    emptyState: emptyState,
    normalizeState: normalizeState,
    load: load,
    save: save,
    clear: clear,
    buildContext: buildContext,
    buildMessages: buildMessages,
    appendMessage: appendMessage
  };
});
