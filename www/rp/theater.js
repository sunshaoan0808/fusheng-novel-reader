/* RP_THEATER — 「小剧场 · 棱」独立番外工作台（UMD/CommonJS，globalThis.RP_THEATER）。
 * 纯函数模块：无 DOM、无网络、无定时器；仅通过 localStorage 按聊存取小剧场。
 * 独立小剧场（if 线 / 番外）：不当作主线事实、不写聊天历史/记忆/世界书/大纲/账本。
 * 存储键：nd_rp_theater_v1::<runId>::<name>，形状 {version:1,items:[],updatedAt:""}。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(typeof globalThis !== "undefined") globalThis.RP_THEATER = api;
  else if(root) root.RP_THEATER = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";
  var PREFIX = "nd_rp_theater_v1::";
  var MAX_DESC = 800;
  var MAX_WB_ENTRIES = 10;
  var MAX_WB_CHARS = 3000;
  var MAX_RECENT = 1500;
  var MAX_STYLE = 200;
  var MAX_PIECES = 60;
  var MAX_EXTRA = 1000;
  var TITLE_FROM_PROMPT = 20;
  var CANDIDATE_COUNT = [1, 2, 3];
  var VARIANT_HINT = "换一种展开方式，避免与其它候选雷同。";

  function _str(v){ return v == null ? "" : String(v); }
  function _trim(v){ return _str(v).trim(); }

  function _truncate(s, max){
    s = _str(s);
    if(max <= 0) return "";
    if(s.length <= max) return s;
    if(max === 1) return "…";
    return s.slice(0, max - 1) + "…";
  }
  function _truncateTail(s, max){
    s = _str(s);
    if(max <= 0) return "";
    if(s.length <= max) return s;
    if(max === 1) return "…";
    return "…" + s.slice(s.length - (max - 1));
  }
  function _faceApi(){
    try{
      if(typeof RP_THEATER_FACE !== "undefined" && RP_THEATER_FACE) return RP_THEATER_FACE;
      if(typeof globalThis !== "undefined" && globalThis && globalThis.RP_THEATER_FACE)
        return globalThis.RP_THEATER_FACE;
      if(root && root.RP_THEATER_FACE) return root.RP_THEATER_FACE;
    }catch(e){}
    return null;
  }
  function _normFace(face){
    var api = _faceApi();
    if(!api || !face || typeof face !== "object" || Array.isArray(face)) return null;
    try{
      if(typeof api.validateFace === "function"){
        var v = api.validateFace(face);
        if(!v || !v.ok) return null;
      }
      if(typeof api.normalizeFace !== "function") return null;
      var out = api.normalizeFace(face);
      if(!out || typeof out !== "object") return null;
      if(JSON.stringify(out).length > 12000) return null;
      return out;
    }catch(e){ return null; }
  }

  /* ---------- 存储 ---------- */
  function scopeKey(runId, name){
    return PREFIX + _str(runId) + "::" + _str(name);
  }
  function _ls(){
    try{ return (root && root.localStorage) || null; }catch(e){ return null; }
  }
  function emptyState(){
    return {version: 1, items: [], updatedAt: ""};
  }
  function normalizeState(raw){
    var src = (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
    var rawItems = Array.isArray(src.items) ? src.items : [];
    var items = [];
    for(var i = 0; i < rawItems.length; i++){
      var m = rawItems[i];
      if(!m || typeof m !== "object" || Array.isArray(m)) continue;
      var title = _trim(m.title);
      var prompt = _trim(m.prompt);
      var content = _trim(m.content);
      if(!title && !prompt && !content) continue;
      if(!title) title = prompt.slice(0, TITLE_FROM_PROMPT);
      var itemOut = {
        id: _trim(m.id),
        title: title,
        prompt: prompt,
        content: content,
        at: _trim(m.at)
      };
      var itemFace = _normFace(m.face);
      if(itemFace) itemOut.face = itemFace;
      items.push(itemOut);
    }
    if(items.length > MAX_PIECES) items = items.slice(items.length - MAX_PIECES);
    var max = 0;
    for(var j = 0; j < items.length; j++){
      var mm = items[j].id.match(/^T(\d+)$/);
      if(mm){
        var n = parseInt(mm[1], 10);
        if(isFinite(n) && n > max) max = n;
      }
    }
    var seen = {};
    for(var k = 0; k < items.length; k++){
      var id = items[k].id;
      if(!/^T\d+$/.test(id) || seen[id]) id = "T" + (++max);
      seen[id] = true;
      items[k].id = id;
    }
    return {
      version: 1,
      items: items,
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
      if(!Array.isArray(v.items)) return emptyState();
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
  function buildContext(card, recentText, opts){
    var c = (card && typeof card === "object") ? card : {};
    var parts = [];
    var name = _truncate(_trim(c.name), MAX_DESC);
    if(name) parts.push("角色：" + name);
    var desc = _truncate(_trim(c.description), MAX_DESC);
    if(desc) parts.push("简介：" + desc);
    var wb = _wbBlock(c);
    if(wb) parts.push("世界书：\n" + wb);
    var recent = _truncateTail(_trim(recentText), MAX_RECENT);
    if(recent) parts.push("最近正文：\n" + recent);
    var extra = (opts && typeof opts === "object")
      ? _truncate(_trim(opts.extra), MAX_EXTRA) : "";
    if(extra) parts.push("补充资料：\n" + extra);
    return parts.join("\n");
  }

  /* ---------- 提示词 ---------- */
  function _systemPrompt(){
    return "这是独立小剧场 / if 线 / 番外：不当作主线事实、不写入主聊天记忆、不改现有剧情。"
      + "遵照用户需求与设定合理创作；直接给正文，不加解释、标题或代码围栏；"
      + "用动作、感官和对话呈现变化；篇幅按需求，未指定自然收束；不要复述设定原文。";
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
  function buildMessages(userInput, contextText, opts){
    var input = _trim(userInput);
    if(!input) return [];
    var system = _systemPrompt();
    var ctx = _contextText(contextText);
    if(ctx) system += "\n\n【当前设定与上下文】\n" + ctx;
    var style = (opts && typeof opts === "object")
      ? _truncate(_trim(opts.style), MAX_STYLE) : "";
    if(style) system += "\n\n【风格要求】\n" + style;
    var hasVariant = !!(opts && typeof opts === "object" && opts.variant);
    if(hasVariant) system += "\n\n【候选差异化】\n" + VARIANT_HINT;
    if(opts && typeof opts === "object" && opts.face && typeof RP_THEATER_FACE !== "undefined"){
      var faceApi = _faceApi();
      if(faceApi && typeof faceApi.buildFacePrompt === "function"){
        var facePrompt = _trim(faceApi.buildFacePrompt());
        if(facePrompt) system += "\n\n【交互面（实验）】\n" + facePrompt;
      }
    }
    return [
      {role: "system", content: system},
      {role: "user", content: input}
    ];
  }

  /* ---------- 候选 ---------- */
  function normalizeCandidateCount(v){
    var n = Number(v);
    if(!isFinite(n)) return 1;
    n = Math.floor(n);
    if(n < 1) n = 1;
    if(n > 3) n = 3;
    return n;
  }
  function makeCandidates(results, input, at){
    var list = Array.isArray(results) ? results : [];
    var fallbackPrompt = _trim(input);
    var fallbackAt = _trim(at);
    var out = [];
    for(var i = 0; i < list.length; i++){
      var item = list[i];
      var raw = null;
      if(typeof item === "string") raw = {content: item};
      else if(item && typeof item === "object" && !Array.isArray(item)) raw = item;
      if(!raw) continue;
      var error = _trim(raw.error);
      if(error || raw.ok === false) continue;
      var content = _trim(raw.content);
      if(!content || content === "(空回复)") continue;
      var prompt = _trim(raw.prompt) || fallbackPrompt;
      var title = _trim(raw.title);
      if(!title) title = prompt.slice(0, TITLE_FROM_PROMPT);
      var cand = {
        idx: out.length + 1,
        title: title,
        prompt: prompt,
        content: content,
        at: _trim(raw.at) || fallbackAt,
        ok: true,
        error: ""
      };
      var candFace = _normFace(raw.face);
      if(candFace) cand.face = candFace;
      out.push(cand);
    }
    return out;
  }
  function pickCandidate(candidates, idx){
    if(!Array.isArray(candidates)) return null;
    if(idx === null || typeof idx === "undefined" || idx === "") return null;
    var n = Number(idx);
    if(!isFinite(n)) return null;
    var hit = null;
    for(var i = 0; i < candidates.length; i++){
      var c = candidates[i];
      if(!c || typeof c !== "object") continue;
      if(Number(c.idx) === n){ hit = c; break; }
    }
    if(!hit && n === 0 && candidates.length){
      var first = candidates[0];
      if(first && typeof first === "object") hit = first;
    }
    if(!hit) return null;
    if(hit.ok === false || _trim(hit.error)) return null;
    var content = _trim(hit.content);
    if(!content) return null;
    var picked = {
      title: _trim(hit.title),
      prompt: _trim(hit.prompt),
      content: content
    };
    var pickedFace = _normFace(hit.face);
    if(pickedFace) picked.face = pickedFace;
    return picked;
  }

  /* ---------- 小剧场条目 ---------- */
  function makePiece(piece){
    var src = (piece && typeof piece === "object" && !Array.isArray(piece)) ? piece : {};
    var prompt = _trim(src.prompt);
    var content = _trim(src.content);
    var title = _trim(src.title);
    if(!title) title = prompt.slice(0, TITLE_FROM_PROMPT);
    var at = _trim(src.at);
    if(!at){
      try{ at = new Date().toISOString(); }catch(e){ at = ""; }
    }
    var out = {
      id: _trim(src.id),
      title: title,
      prompt: prompt,
      content: content,
      at: at
    };
    var face = _normFace(src.face);
    if(face) out.face = face;
    return out;
  }
  function addPiece(state, piece){
    var st = normalizeState(state);
    var p = makePiece(piece);
    if(!p.content && !p.prompt && !p.title) return st;
    var max = 0;
    for(var i = 0; i < st.items.length; i++){
      var mm = st.items[i].id.match(/^T(\d+)$/);
      if(mm){
        var n = parseInt(mm[1], 10);
        if(isFinite(n) && n > max) max = n;
      }
    }
    p.id = "T" + (max + 1);
    var items = st.items.slice();
    items.push(p);
    if(items.length > MAX_PIECES) items = items.slice(items.length - MAX_PIECES);
    return {
      version: 1,
      items: items,
      updatedAt: p.at || st.updatedAt
    };
  }
  function removePiece(state, id){
    var st = normalizeState(state);
    var target = _trim(id);
    var items = st.items.filter(function(m){ return m.id !== target; });
    return {
      version: 1,
      items: items,
      updatedAt: st.updatedAt
    };
  }

  return {
    PREFIX: PREFIX,
    MAX_DESC: MAX_DESC,
    MAX_WB_ENTRIES: MAX_WB_ENTRIES,
    MAX_WB_CHARS: MAX_WB_CHARS,
    MAX_RECENT: MAX_RECENT,
    MAX_STYLE: MAX_STYLE,
    MAX_PIECES: MAX_PIECES,
    MAX_EXTRA: MAX_EXTRA,
    TITLE_FROM_PROMPT: TITLE_FROM_PROMPT,
    CANDIDATE_COUNT: CANDIDATE_COUNT,
    scopeKey: scopeKey,
    emptyState: emptyState,
    normalizeState: normalizeState,
    load: load,
    save: save,
    clear: clear,
    buildContext: buildContext,
    buildMessages: buildMessages,
    normalizeCandidateCount: normalizeCandidateCount,
    makeCandidates: makeCandidates,
    pickCandidate: pickCandidate,
    makePiece: makePiece,
    addPiece: addPiece,
    removePiece: removePiece
  };
});
