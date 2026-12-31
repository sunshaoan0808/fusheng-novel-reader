/* RP_OPENINGS5 — 角色卡「五幕开场」生成与本地自创开场存储（UMD/CommonJS）。
 * 纯函数模块：无 DOM、无网络、无定时器；仅按角色读写本地自创开场与配置键。
 * 五幕一次生成：一次回复产出 5 个不同切入的开场白，逐篇独立校验、保留原篇号；
 * 采用后仅保存为本地自创开场，不写聊天历史/主线事实。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(typeof globalThis !== "undefined") globalThis.RP_OPENINGS5 = api;
  else if(root) root.RP_OPENINGS5 = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";
  var PREFIX = "nd_rp_openings5_v1::";
  var CFG_KEY = "nd_rp_openings5_cfg_v1";
  var FIVE_COUNT = 5;
  var MIN_CHARS = 60;
  var MAX_CHARS = 3000;
  var MAX_CTX = 3000;
  var MAX_EXTRA = 400;
  var MAX_ITEMS = 12;
  var MAX_NOTE = 400;
  var MAX_TITLE = 40;
  var MAX_CARD_TEXT = 1600;
  var MAX_DIRECTION = 200;
  var SOURCE_SEPARATORS = ["=== 开场1 ===", "=== 开场2 ===", "=== 开场3 ===", "=== 开场4 ===", "=== 开场5 ==="];
  var DEFAULT_WB_SOURCE = "card";
  var WB_SOURCES = [
    {id: "card", label: "卡片世界书", hint: "仅使用角色卡自带世界书（默认）"},
    {id: "run", label: "当前 run / 剧本世界书", hint: "仅使用当前 run 或剧本世界书（取不到时回退卡片）"},
    {id: "both", label: "两者合并", hint: "卡片世界书与 run 世界书合并去重，卡片优先"},
    {id: "none", label: "不注入世界书", hint: "不向五幕开场上下文注入世界书"}
  ];

  /* 内置方向：只给短标签与一句短提示，不写长提示词。 */
  var DIRECTIONS = [
    {id: "daily", label: "日常", hint: "从生活细节切入，让关系在平常对话里慢慢升温。"},
    {id: "mystery", label: "悬疑", hint: "先摆出一个反常细节或未解线索，让开场自带悬念。"},
    {id: "sweet", label: "甜向", hint: "把重心放在靠近、心动和温柔的照应上。"},
    {id: "angst", label: "虐向", hint: "用克制、误会或遗憾制造情绪张力，但给后续留出口。"},
    {id: "twist", label: "反转", hint: "先建立看似合理的印象，再用一个细节掀翻预期。"},
    {id: "free", label: "自由", hint: "不拘题材与情绪，按角色设定自由选择一个新鲜切口。"}
  ];

  function _str(v){ return v == null ? "" : String(v); }
  function _trim(v){ return _str(v).trim(); }
  function _truncate(s, max){
    s = _str(s);
    if(max <= 0) return "";
    if(s.length <= max) return s;
    if(max === 1) return "…";
    return s.slice(0, max - 1) + "…";
  }
  function normalizeWbSource(v){
    var s = _trim(v);
    if(s === "card" || s === "run" || s === "both" || s === "none") return s;
    return DEFAULT_WB_SOURCE;
  }
  function _charLen(s){
    try{
      if(typeof Array.from === "function") return Array.from(_str(s)).length;
    }catch(e){}
    return _str(s).length;
  }
  function _charSlice(s, max){
    s = _str(s);
    if(max <= 0) return "";
    try{
      if(typeof Array.from === "function") return Array.from(s).slice(0, max).join("");
    }catch(e){}
    return s.slice(0, max);
  }
  /* ---------- 段评（RP_PCOMMENTS）接线：默认关闭时全部跳过，旧输出/旧数据零变化 ---------- */
  function _pcApi(){
    try{
      if(typeof RP_PCOMMENTS !== "undefined" && RP_PCOMMENTS) return RP_PCOMMENTS;
      if(typeof globalThis !== "undefined" && globalThis && globalThis.RP_PCOMMENTS)
        return globalThis.RP_PCOMMENTS;
      if(root && root.RP_PCOMMENTS) return root.RP_PCOMMENTS;
    }catch(e){}
    return null;
  }
  function _pcEnabled(){
    var api = _pcApi();
    if(!api || typeof api.loadCfg !== "function") return false;
    try{
      var cfg = api.loadCfg();
      return !!(cfg && cfg.enabled === true);
    }catch(e){ return false; }
  }
  function _pcPrompt(){
    if(!_pcEnabled()) return "";
    var api = _pcApi();
    if(!api || typeof api.buildPrompt !== "function") return "";
    try{ return _trim(api.buildPrompt()); }catch(e){ return ""; }
  }
  function _selfcheckText(card, opts){
    var o = (opts && typeof opts === "object" && !Array.isArray(opts)) ? opts : {};
    var t = _trim(o.selfcheckText);
    if(!t && typeof RP_PROMPT !== "undefined" && RP_PROMPT && typeof RP_PROMPT._selfcheckTextFor === "function"){
      try{ t = _trim(RP_PROMPT._selfcheckTextFor(card || o.card || null, {runId: o.runId || "", name: o.name || ""})); }catch(e){ t = ""; }
    }
    return t;
  }
  function _normPcomments(v){
    if(v == null) return null;
    var api = _pcApi();
    if(!api || typeof api.normalizeData !== "function") return null;
    try{
      var data = api.normalizeData(v);
      if(!data || !Array.isArray(data.items)) return null;
      if(JSON.stringify(data).length > 12000) return null;
      return data;
    }catch(e){ return null; }
  }
  function _hasPcomments(data){
    return !!(data && Array.isArray(data.items) && data.items.length);
  }
  /* 解析并剥离开场正文里的段评隐藏块：开启时 text 为剥离后正文、pcomments=data|null；
   * 关闭/缺模块时原样返回副本，不解析不剥离不加字段。 */
  function applyCommentsToCandidate(c, raw){
    var src = (c && typeof c === "object" && !Array.isArray(c)) ? c : {};
    var out = {};
    for(var k in src){
      if(Object.prototype.hasOwnProperty.call(src, k)) out[k] = src[k];
    }
    if(!_pcEnabled()) return out;
    var input = (typeof raw === "string")
      ? raw
      : (typeof out.text === "string" ? out.text : (typeof out.content === "string" ? out.content : ""));
    var api = _pcApi();
    var data = null;
    var text = input;
    if(api){
      try{
        if(typeof api.parse === "function"){
          var parsed = api.parse(input);
          if(parsed && parsed.found && parsed.data) data = _normPcomments(parsed.data);
        }
      }catch(e){ data = null; }
      try{
        if(typeof api.strip === "function"){
          var stripped = api.strip(input);
          if(stripped && typeof stripped.text === "string") text = stripped.text;
        }
      }catch(e){}
    }
    if(Object.prototype.hasOwnProperty.call(out, "text")) out.text = _trim(text);
    if(Object.prototype.hasOwnProperty.call(out, "content")) out.content = _trim(text);
    out.pcomments = data;
    return out;
  }

  /* ---------- 存储（本地自创开场） ---------- */
  function scopeKey(runId, name){
    return PREFIX + _str(runId) + "::" + _str(name);
  }
  function _ls(){
    try{ return (root && root.localStorage) || null; }catch(e){ return null; }
  }
  function emptyState(){
    return {version: 1, items: [], updatedAt: ""};
  }
  function _idNum(v){
    if(typeof v === "number" && isFinite(v)) return Math.floor(v);
    var m = _trim(v).match(/^(?:[A-Za-z_-]*)?(\d+)$/);
    if(m){
      var n = parseInt(m[1], 10);
      if(isFinite(n)) return n;
    }
    return 0;
  }
  function normalizeState(raw){
    var src = (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
    var rawItems = Array.isArray(src.items) ? src.items : [];
    var items = [];
    for(var i = 0; i < rawItems.length; i++){
      var m = rawItems[i];
      if(!m || typeof m !== "object" || Array.isArray(m)) continue;
      var text = _trim(m.text);
      var title = _trim(m.title);
      if(!text && !title) continue;
      if(!text) text = title;
      if(!title) title = text.replace(/\s+/g, " ").slice(0, 20);
      var label = _trim(m.label) || title || "自创开场";
      var itemOut = {
        id: _idNum(m.id),
        label: label,
        title: title,
        text: text,
        at: _trim(m.at)
      };
      var itemPc = _normPcomments(m.pcomments);
      if(_hasPcomments(itemPc)) itemOut.pcomments = itemPc;
      items.push(itemOut);
    }
    if(items.length > MAX_ITEMS) items = items.slice(items.length - MAX_ITEMS);
    var maxId = 0;
    for(var a = 0; a < items.length; a++){
      if(items[a].id > maxId) maxId = items[a].id;
    }
    var seen = {};
    for(var b = 0; b < items.length; b++){
      var id = items[b].id;
      if(!id || seen[String(id)]) id = ++maxId;
      if(id > maxId) maxId = id;
      seen[String(id)] = true;
      items[b].id = id;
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
      if(!ls || typeof ls.getItem !== "function" || !scope) return emptyState();
      var raw = ls.getItem(scope);
      if(!raw) return emptyState();
      var v = JSON.parse(raw);
      if(!v || typeof v !== "object" || Array.isArray(v) || !Array.isArray(v.items))
        return emptyState();
      return normalizeState(v);
    }catch(e){ return emptyState(); }
  }
  function save(scope, state){
    var out = normalizeState(state);
    try{
      var ls = _ls();
      if(ls && typeof ls.setItem === "function" && scope)
        ls.setItem(scope, JSON.stringify(out));
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
    return out;
  }
  function addItem(state, item){
    var st = normalizeState(state);
    var src = (item && typeof item === "object" && !Array.isArray(item)) ? item : {};
    var text = _trim(src.text);
    if(!text) return st;
    var title = _trim(src.title) || text.replace(/\s+/g, " ").slice(0, 20);
    var label = _trim(src.label) || title || "自创开场";
    var at = _trim(src.at);
    if(!at){
      try{ at = new Date().toISOString(); }catch(e){ at = ""; }
    }
    var maxId = 0;
    for(var i = 0; i < st.items.length; i++){
      var n = _idNum(st.items[i].id);
      if(n > maxId) maxId = n;
    }
    var next = {
      id: maxId + 1,
      label: label,
      title: title,
      text: text,
      at: at
    };
    var pcData = _normPcomments(src.pcomments);
    if(_hasPcomments(pcData)) next.pcomments = pcData;
    var items = st.items.slice();
    items.push(next);
    if(items.length > MAX_ITEMS) items = items.slice(items.length - MAX_ITEMS);
    return {
      version: 1,
      items: items,
      updatedAt: at || st.updatedAt
    };
  }
  function removeItem(state, id){
    var st = normalizeState(state);
    var target = _str(id);
    var items = [];
    for(var i = 0; i < st.items.length; i++){
      if(_str(st.items[i].id) !== target) items.push(st.items[i]);
    }
    return {
      version: 1,
      items: items,
      updatedAt: st.updatedAt
    };
  }
  function mergeOpenings(base, state){
    var st = normalizeState(state);
    var local = st.items;
    if(!local.length) return base;
    var baseArr = Array.isArray(base) ? base : [];
    var out = [];
    var seen = {};
    for(var i = 0; i < baseArr.length; i++){
      var b = baseArr[i];
      out.push(b);
      var bt = "";
      if(typeof b === "string") bt = _trim(b);
      else if(b && typeof b === "object") bt = _trim(b.text);
      if(bt && !Object.prototype.hasOwnProperty.call(seen, bt)) seen[bt] = true;
    }
    for(var j = 0; j < local.length; j++){
      var it = local[j];
      var txt = _trim(it.text);
      if(!txt || Object.prototype.hasOwnProperty.call(seen, txt)) continue;
      seen[txt] = true;
      out.push({
        text: txt,
        label: _trim(it.label) || _trim(it.title) || "自创开场",
        pcomments: _hasPcomments(it.pcomments) ? it.pcomments : null
      });
      if(!out[out.length - 1].pcomments) delete out[out.length - 1].pcomments;
    }
    return out;
  }

  /* ---------- 配置（方向 / 自定义方向）容错读写 ---------- */
  function loadCfg(){
    var direction = "";
    var custom = "";
    var wbSource = DEFAULT_WB_SOURCE;
    try{
      var ls = _ls();
      var raw = (ls && typeof ls.getItem === "function") ? ls.getItem(CFG_KEY) : null;
      if(raw){
        var parsed = JSON.parse(raw);
        if(parsed && typeof parsed === "object" && !Array.isArray(parsed)){
          if(typeof parsed.direction === "string")
            direction = _truncate(_trim(parsed.direction), 120);
          if(typeof parsed.custom === "string")
            custom = _truncate(_trim(parsed.custom), 120);
          wbSource = normalizeWbSource(parsed.wbSource);
        }
      }
    }catch(e){ direction = ""; custom = ""; wbSource = DEFAULT_WB_SOURCE; }
    return {direction: direction, custom: custom, wbSource: normalizeWbSource(wbSource)};
  }
  function saveCfg(cfg){
    var prev = loadCfg();
    var hasDir = !!(cfg && typeof cfg === "object" && Object.prototype.hasOwnProperty.call(cfg, "direction"));
    var hasCustom = !!(cfg && typeof cfg === "object" && Object.prototype.hasOwnProperty.call(cfg, "custom"));
    var hasWbSource = !!(cfg && typeof cfg === "object" && Object.prototype.hasOwnProperty.call(cfg, "wbSource"));
    var direction = hasDir ? _truncate(_trim(cfg.direction), 120) : prev.direction;
    var custom = hasCustom ? _truncate(_trim(cfg.custom), 120) : prev.custom;
    var wbSource = hasWbSource ? normalizeWbSource(cfg.wbSource) : prev.wbSource;
    try{
      var ls = _ls();
      if(ls && typeof ls.setItem === "function")
        ls.setItem(CFG_KEY, JSON.stringify({direction: direction, custom: custom, wbSource: wbSource}));
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
    return {direction: direction, custom: custom, wbSource: wbSource};
  }

  /* ---------- 角色资料与方向 ---------- */
  function _cardText(card){
    if(typeof card === "string") return _truncate(_trim(card), MAX_CARD_TEXT);
    if(!card || typeof card !== "object") return "";
    var parts = [];
    var name = _trim(card.name);
    if(name) parts.push("角色名：" + name);
    var novel = _trim(card.novel);
    if(novel) parts.push("出处：" + novel);
    var desc = _trim(card.description || card.desc || card.persona || card.personality);
    if(desc) parts.push("角色描述：" + desc);
    var scenario = _trim(card.scenario || card.systemPrompt);
    if(scenario) parts.push("场景/系统提示：" + scenario);
    var fields = (card.fields && typeof card.fields === "object" && !Array.isArray(card.fields)) ? card.fields : {};
    var labels = {
      core_identity: "核心身份",
      identity: "身份",
      personality: "性格",
      speech_style: "说话方式",
      background: "背景",
      appearance: "外貌与举止",
      motivation: "动机",
      relationships: "人物关系"
    };
    var keys = Object.keys(fields);
    for(var i = 0; i < keys.length; i++){
      var k = keys[i];
      var v = fields[k];
      var val = "";
      if(typeof v === "string") val = _trim(v);
      else if(Array.isArray(v)){
        var vs = [];
        for(var j = 0; j < v.length; j++){
          if(typeof v[j] === "string" && _trim(v[j])) vs.push(_trim(v[j]));
        }
        val = vs.join("；");
      }
      if(!val) continue;
      parts.push("- " + (labels[k] || k) + "：" + val);
    }
    return _truncate(parts.join("\n"), MAX_CARD_TEXT);
  }
  function _ctxText(ctxText){
    if(ctxText == null) return "";
    if(typeof ctxText === "string") return _truncate(ctxText.trim(), MAX_CTX);
    if(typeof ctxText === "object"){
      if(typeof ctxText.text === "string") return _truncate(ctxText.text.trim(), MAX_CTX);
      if(typeof ctxText.context === "string") return _truncate(ctxText.context.trim(), MAX_CTX);
      return "";
    }
    return _truncate(_trim(ctxText), MAX_CTX);
  }
  function _directionText(direction){
    if(direction && typeof direction === "object"){
      var oid = _trim(direction.id);
      var olabel = _trim(direction.label);
      var ohint = _trim(direction.hint);
      for(var oi = 0; oi < DIRECTIONS.length; oi++){
        var od = DIRECTIONS[oi];
        if((oid && oid === od.id) || (olabel && olabel === od.label))
          return od.label + "（" + od.id + "）：" + od.hint;
      }
      if(ohint) return _truncate((olabel || oid || "自定义") + "：" + ohint, MAX_DIRECTION);
      direction = olabel || oid || "";
    }
    var raw = _trim(direction);
    if(!raw) return "";
    for(var i = 0; i < DIRECTIONS.length; i++){
      var d = DIRECTIONS[i];
      if(raw === d.id || raw === d.label)
        return d.label + "（" + d.id + "）：" + d.hint;
    }
    return _truncate(raw, MAX_DIRECTION);
  }

  /* ---------- 五幕开场提示词（独立设计） ---------- */
  function _fiveSystemPrompt(){
    return "你在为角色卡设计开场白。请紧扣角色设定与说话口吻，一次写出恰好 5 个可直接开聊的开场白。"
      + "\n\n【输出格式】\n"
      + "严格按 === 开场1 ===、=== 开场2 ===、=== 开场3 ===、=== 开场4 ===、=== 开场5 === 的固定分隔依次输出 5 篇，缺一不可，不要改分隔或改编号。"
      + "每篇第一行写「标题：短标题」，其后另起正文；每篇正文控制在 180~320 字。"
      + "只输出这 5 篇正文，不要输出解释、提纲、分析、前言、后记或代码围栏。"
      + "\n\n【五篇差异】\n"
      + "5 篇必须在切入事件、场景、情绪基调和关系阶段上彼此不同，不要只换措辞重写同一篇。"
      + "\n\n【角色贴合】\n"
      + "贴合角色原本的性格、语气与设定，不要 OOC，也不要复述设定原文；"
      + "不替用户固定未给出的身份属性（不要默认 {{user}} 的性别、年龄、职业或立场），给用户留出自然代入空间；"
      + "如原设定要求状态栏或特定正文格式，请保留原有的正文格式与状态栏结构。";
  }
  function buildFiveMessages(card, ctxText, opts){
    var o = (opts && typeof opts === "object" && !Array.isArray(opts)) ? opts : {};
    var system = _fiveSystemPrompt();
    var cardText = _cardText(card);
    if(cardText) system += "\n\n【角色卡资料】\n" + cardText;
    var ctx = _trim(o.wbSource) === "none" ? "" : _ctxText(ctxText);
    if(ctx) system += "\n\n【世界书与背景摘要】\n" + ctx;
    var dir = _directionText(o.direction);
    if(dir) system += "\n\n【开场方向】\n" + dir;
    var extra = _truncate(_trim(o.extra), MAX_EXTRA);
    if(extra) system += "\n\n【用户补充要求】\n" + extra;
    var pcPrompt = _pcPrompt();
    if(pcPrompt) system += "\n\n" + pcPrompt;
    var scPrompt5 = _selfcheckText(card, o);
    if(scPrompt5) system += "\n\n" + scPrompt5;
    var userText = extra || "请按角色卡设定写出 5 个不同切入的开场白。";
    return [
      {role: "system", content: system},
      {role: "user", content: userText}
    ];
  }

  /* ---------- 五幕解析（保留原篇号，坏篇不影响其余） ---------- */
  function _stripFenceText(s){
    var t = _str(s);
    t = t.replace(/```[a-zA-Z0-9_-]*[ \t]*\r?\n?/g, "").replace(/```/g, "");
    return t;
  }
  function _extractTitle(chunk){
    var text = _stripFenceText(chunk).replace(/^\s+|\s+$/g, "");
    var title = "";
    var lines = text.split(/\r?\n/);
    var first = -1;
    for(var i = 0; i < lines.length; i++){
      if(_trim(lines[i])){ first = i; break; }
    }
    if(first >= 0){
      var line = _trim(lines[first]);
      var m = line.match(/^标题\s*[：:]\s*(.+)$/);
      if(m){
        title = _truncate(_trim(m[1]), MAX_TITLE);
        lines.splice(first, 1);
      }else{
        var hm = line.match(/^#{1,3}\s*(?:标题\s*[：:]\s*)?(.+)$/);
        if(hm && !/^#+$/.test(hm[1])){
          title = _truncate(_trim(hm[1]), MAX_TITLE);
          lines.splice(first, 1);
        }
      }
    }
    return {title: title, body: lines.join("\n").replace(/^\s+|\s+$/g, "")};
  }
  function parseFive(raw){
    try{
      if(typeof RP_SELFCHECK !== "undefined" && RP_SELFCHECK && typeof RP_SELFCHECK.stripCheckBlock === "function"){
        var __sc = RP_SELFCHECK.stripCheckBlock(String(raw == null ? "" : raw));
        if(__sc && typeof __sc.text === "string") raw = __sc.text;
      }
    }catch(e){}
    var out = [];
    try{
      var src = _str(raw).replace(/^\s+|\s+$/g, "");
      var re = /={2,}[ \t]*开场[ \t]*([1-5])[ \t]*={2,}/g;
      var map = {};
      var last = null;
      var m = null;
      while((m = re.exec(src))){
        if(last){
          var prevIdx = last.idx;
          if(!Object.prototype.hasOwnProperty.call(map, prevIdx))
            map[prevIdx] = src.slice(last.end, m.index);
        }
        last = {idx: parseInt(m[1], 10), end: re.lastIndex};
      }
      if(last && !Object.prototype.hasOwnProperty.call(map, last.idx))
        map[last.idx] = src.slice(last.end);
      var seen = {};
      for(var i = 1; i <= FIVE_COUNT; i++){
        var item = {idx: i, title: "", text: "", valid: false, error: ""};
        if(!Object.prototype.hasOwnProperty.call(map, i)){
          item.error = "缺少第 " + i + " 篇";
          out.push(item);
          continue;
        }
        var chunk = map[i];
        var pcData = null;
        if(_pcEnabled()){
          var pcRes = applyCommentsToCandidate({text: chunk}, chunk);
          chunk = pcRes.text;
          pcData = pcRes.pcomments;
          item.pcomments = pcData;
        }
        var ex = _extractTitle(chunk);
        var body = ex.body;
        item.title = ex.title;
        if(!_trim(body)){
          item.error = "内容为空";
          out.push(item);
          continue;
        }
        item.text = body;
        var norm = body.replace(/\s+/g, "");
        if(Object.prototype.hasOwnProperty.call(seen, norm)){
          item.error = "与第 " + seen[norm] + " 篇内容重复（duplicate）";
          out.push(item);
          continue;
        }
        seen[norm] = i;
        var len = _charLen(body);
        if(len < MIN_CHARS){
          item.error = "正文过短（少于 " + MIN_CHARS + " 字）";
          out.push(item);
          continue;
        }
        if(len > MAX_CHARS){
          item.text = _charSlice(body, MAX_CHARS);
          item.error = "正文过长（超过 " + MAX_CHARS + " 字）";
          out.push(item);
          continue;
        }
        if(!item.title)
          item.title = body.replace(/\s+/g, " ").trim().slice(0, 20);
        item.valid = true;
        item.error = "";
        out.push(item);
      }
      return out;
    }catch(e){
      out = [];
      for(var j = 1; j <= FIVE_COUNT; j++)
        out.push({idx: j, title: "", text: "", valid: false, error: "解析失败"});
      return out;
    }
  }
  function validFive(candidates){
    if(!Array.isArray(candidates)) return [];
    var out = [];
    for(var i = 0; i < candidates.length; i++){
      var c = candidates[i];
      if(c && typeof c === "object" && c.valid === true) out.push(c);
    }
    return out;
  }

  /* ---------- 单篇细化 ---------- */
  function buildRefineMessages(text, note){
    var src = _trim(text);
    if(!src) return [];
    var ask = _truncate(_trim(note), MAX_NOTE);
    var system = "你在细化角色卡的一个开场白。只改写给定的这一篇，"
      + "保留核心事件、人物关系、视角、人称、原有正文格式与状态栏结构；"
      + "不改写成另一篇，不添加新的主线事实，不改动其它开场，不写聊天历史；"
      + "只输出细化后的开场正文，不加标题、解释、提纲、自检、分析或代码围栏。";
    if(_pcEnabled()){
      system += "\n\n段评隐藏块（<!-- <rppc-data> -->）不要修改、不要输出；只保留细化后的开场正文。";
    }
    if(ask) system += "\n\n【细化要求】\n" + ask;
    return [
      {role: "system", content: system},
      {role: "user", content: src}
    ];
  }
  function parseRefined(raw){
    var original = raw == null ? "" : String(raw);
    if(!_trim(original)) return original;
    try{
      var s = _trim(original);
      if(s.indexOf("```") >= 0){
        var fence = s.match(/```[a-zA-Z0-9_-]*[ \t]*\r?\n?([\s\S]*?)```/);
        if(fence && _trim(fence[1])) s = _trim(fence[1]);
        else{
          s = s.replace(/^```[a-zA-Z0-9_-]*[ \t]*\r?\n?/, "")
            .replace(/\r?\n?```$/, "");
          s = s.replace(/^[ \t]*```[^\n]*$/gm, "").trim();
        }
      }
      for(var i = 0; i < 4; i++){
        var before = s;
        s = s.replace(/^(?:好的|可以|没问题)[，,。！!\s]*/, "");
        s = s.replace(/^(?:以下是|下面是|这是|给你)[^\n：:]{0,30}[：:]\s*\n?/, "");
        s = s.replace(/^(?:细化后的正文|细化正文|细化结果|细化后的版本|正文|输出)[：:]\s*\n?/, "");
        s = s.trim();
        if(s === before) break;
      }
      if(_pcEnabled()){
        var api = _pcApi();
        if(api && typeof api.strip === "function"){
          var stripped = api.strip(s);
          if(stripped && typeof stripped.text === "string") s = _trim(stripped.text);
        }
      }
      if(!s) return original;
      return s;
    }catch(e){
      return original;
    }
  }
  function refineCandidate(candidates, idx, raw){
    var list = Array.isArray(candidates) ? candidates : [];
    var target = Number(idx);
    var body = _trim(raw);
    var out = [];
    for(var i = 0; i < list.length; i++){
      var c = list[i];
      if(!c || typeof c !== "object" || Array.isArray(c)){
        out.push(c);
        continue;
      }
      var copy = {};
      for(var k in c){
        if(Object.prototype.hasOwnProperty.call(c, k)) copy[k] = c[k];
      }
      if(isFinite(target) && Number(c.idx) === target && body){
        copy.text = body;
        if(Object.prototype.hasOwnProperty.call(c, "content")) copy.content = body;
        copy.valid = true;
        copy.error = "";
        if(_pcEnabled() || Object.prototype.hasOwnProperty.call(copy, "pcomments"))
          copy.pcomments = null;
      }
      out.push(copy);
    }
    return out;
  }

  return {
    PREFIX: PREFIX,
    CFG_KEY: CFG_KEY,
    FIVE_COUNT: FIVE_COUNT,
    MIN_CHARS: MIN_CHARS,
    MAX_CHARS: MAX_CHARS,
    MAX_CTX: MAX_CTX,
    MAX_EXTRA: MAX_EXTRA,
    MAX_ITEMS: MAX_ITEMS,
    MAX_NOTE: MAX_NOTE,
    MAX_TITLE: MAX_TITLE,
    DEFAULT_WB_SOURCE: DEFAULT_WB_SOURCE,
    WB_SOURCES: WB_SOURCES,
    DIRECTIONS: DIRECTIONS,
    SOURCE_SEPARATORS: SOURCE_SEPARATORS,
    scopeKey: scopeKey,
    emptyState: emptyState,
    normalizeState: normalizeState,
    load: load,
    save: save,
    addItem: addItem,
    removeItem: removeItem,
    mergeOpenings: mergeOpenings,
    applyCommentsToCandidate: applyCommentsToCandidate,
    loadCfg: loadCfg,
    saveCfg: saveCfg,
    normalizeWbSource: normalizeWbSource,
    buildFiveMessages: buildFiveMessages,
    parseFive: parseFive,
    validFive: validFive,
    buildRefineMessages: buildRefineMessages,
    parseRefined: parseRefined,
    refineCandidate: refineCandidate
  };
});
