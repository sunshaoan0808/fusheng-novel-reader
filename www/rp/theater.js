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
  var FIVE_COUNT = 5;
  var FIVE_MIN_CHARS = 60;
  var FIVE_MAX_CHARS = 4000;
  var MAX_REFINE_NOTE = 500;
  /* 内置剧情方向：只给短标签与一句短提示，不写长提示词。 */
  var DIRECTIONS = [
    {id: "daily", label: "日常", hint: "生活流片段，在日常细节里推进关系与情绪。"},
    {id: "mystery", label: "悬疑", hint: "埋下疑点或线索，结尾留一点未解的余味。"},
    {id: "sweet", label: "甜向", hint: "温柔亲近，侧重陪伴、心动与暖意。"},
    {id: "angst", label: "虐向", hint: "克制或带遗憾的张力，情绪更重一些。"},
    {id: "twist", label: "反转", hint: "先给出顺理成章的误会，再翻转认知。"},
    {id: "free", label: "自由", hint: "不限定题材走向，按当下灵感自由发挥。"}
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
  /* 解析并剥离候选正文里的段评隐藏块：开启时 content 为剥离后正文、pcomments=data|null；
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
      : (typeof out.content === "string" ? out.content : "");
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
    out.content = _trim(text);
    out.pcomments = data;
    return out;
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
      var itemPc = _normPcomments(m.pcomments);
      if(_hasPcomments(itemPc)) itemOut.pcomments = itemPc;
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
    var pcPrompt = _pcPrompt();
    if(pcPrompt) system += "\n\n" + pcPrompt;
    var scPrompt = _selfcheckText(opts && opts.card, opts || {});
    if(scPrompt) system += "\n\n" + scPrompt;
    return [
      {role: "system", content: system},
      {role: "user", content: input}
    ];
  }

  /* ---------- 五幕一次生成：纯函数 ---------- */
  function _directionText(direction){
    if(direction && typeof direction === "object"){
      var oid = _trim(direction.id), olabel = _trim(direction.label), ohint = _trim(direction.hint);
      for(var oi = 0; oi < DIRECTIONS.length; oi++){
        var od = DIRECTIONS[oi];
        if((oid && oid === od.id) || (olabel && olabel === od.label))
          return od.label + "（" + od.id + "）：" + od.hint;
      }
      if(ohint) return (olabel || oid || "自定义") + "：" + _truncate(ohint, 160);
      direction = olabel || oid || "";
    }
    var raw = _trim(direction);
    if(!raw) return "";
    for(var i = 0; i < DIRECTIONS.length; i++){
      var d = DIRECTIONS[i];
      if(raw === d.id || raw === d.label)
        return d.label + "（" + d.id + "）：" + d.hint;
    }
    return _truncate(raw, 200);
  }
  function buildFiveMessages(userInput, contextText, opts){
    var input = _trim(userInput);
    if(!input) return [];
    var system = _systemPrompt();
    var ctx = _contextText(contextText);
    if(ctx) system += "\n\n【当前设定与上下文】\n" + ctx;
    var style = (opts && typeof opts === "object")
      ? _truncate(_trim(opts.style), MAX_STYLE) : "";
    if(style) system += "\n\n【风格要求】\n" + style;
    var dir = (opts && typeof opts === "object") ? _directionText(opts.direction) : "";
    if(dir) system += "\n\n【剧情方向】\n" + dir;
    system += "\n\n【五幕一次生成】\n"
      + "请一次性给出恰好 5 篇互不重复的小剧场，按 === 篇1 === 到 === 篇5 === 的固定分篇标记输出，不要漏篇或改编号。"
      + "每篇 120~220 字，分别采用不同的切入、走向与张力，不要雷同。"
      + "每篇第一行写「标题：短标题」，其后是正文；正文格式沿用：用动作、感官和对话呈现，不要复述设定原文。"
      + "只输出这 5 篇，不输出解释、提纲、分析或代码围栏。"
      + "不要固定在 {{user}} 身份，也不要默认 {{user}} 的性别或立场，按设定与需求自然选择视角。";
    var pcPrompt = _pcPrompt();
    if(pcPrompt) system += "\n\n" + pcPrompt;
    var scPrompt5 = _selfcheckText(opts && opts.card, opts || {});
    if(scPrompt5) system += "\n\n" + scPrompt5;
    return [
      {role: "system", content: system},
      {role: "user", content: input}
    ];
  }
  function _stripFenceText(s){
    var t = _str(s);
    t = t.replace(/```[a-zA-Z0-9_-]*[ \t]*\r?\n?/g, "").replace(/```/g, "");
    return t;
  }
  function _charLen(s){
    try{
      if(typeof Array.from === "function") return Array.from(_str(s)).length;
    }catch(e){}
    return _str(s).length;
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
        title = _trim(m[1]).slice(0, 40);
        lines.splice(first, 1);
      }else{
        var bm = line.match(/^《([^》]{1,40})》$/);
        if(bm){
          title = _trim(bm[1]);
          lines.splice(first, 1);
        }else{
          var hm = line.match(/^#{1,3}\s+(.+)$/);
          if(hm){
            title = _trim(hm[1]).slice(0, 40);
            lines.splice(first, 1);
          }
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
    var map = {};
    try{
      var src = _str(raw);
      var re = /={2,}[ \t]*篇[ \t]*([1-5])[ \t]*={2,}/g;
      var m = null;
      var last = null;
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
        var item = {idx: i, title: "", content: "", valid: false, error: ""};
        if(!Object.prototype.hasOwnProperty.call(map, i)){
          item.error = "缺少第 " + i + " 篇";
          out.push(item);
          continue;
        }
        var chunk = map[i];
        var pcData = null;
        if(_pcEnabled()){
          var pcRes = applyCommentsToCandidate({content: chunk}, chunk);
          chunk = pcRes.content;
          pcData = pcRes.pcomments;
          item.pcomments = pcData;
        }
        var ex = _extractTitle(chunk);
        var body = ex.body;
        item.title = ex.title;
        if(!body){
          item.error = "内容为空";
          out.push(item);
          continue;
        }
        item.content = body;
        var norm = body.replace(/\s+/g, "");
        if(!norm){
          item.content = "";
          item.error = "内容为空";
          out.push(item);
          continue;
        }
        if(Object.prototype.hasOwnProperty.call(seen, norm)){
          item.error = "与第 " + seen[norm] + " 篇内容重复（duplicate）";
          out.push(item);
          continue;
        }
        seen[norm] = i;
        if(_charLen(body) < FIVE_MIN_CHARS){
          item.error = "正文过短（少于 " + FIVE_MIN_CHARS + " 字）";
          out.push(item);
          continue;
        }
        if(_charLen(body) > FIVE_MAX_CHARS){
          body = _truncate(body, FIVE_MAX_CHARS);
          item.content = body;
        }
        if(!item.title)
          item.title = body.replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "").slice(0, TITLE_FROM_PROMPT);
        item.valid = true;
        item.error = "";
        out.push(item);
      }
      return out;
    }catch(e){
      out = [];
      for(var j = 1; j <= FIVE_COUNT; j++)
        out.push({idx: j, title: "", content: "", valid: false, error: "解析失败"});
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
  function buildRefineMessages(text, note){
    var src = _trim(text);
    if(!src) return [];
    var ask = _truncate(_trim(note), MAX_REFINE_NOTE);
    var system = "这是独立小剧场 / if 线 / 番外的单篇细化：只细化给定的这一篇，"
      + "保留核心事件、人物关系、视角、人称与正文格式，不改写成另一篇；"
      + "不添加新的主线事实，不写聊天历史，不改动其它候选；"
      + "只输出细化后的正文，不加解释、提纲、自检、分析、标题或代码围栏。";
    if(_pcEnabled()){
      system += "\n\n段评隐藏块（<!-- <rppc-data> -->）不要修改、不要输出；只保留细化后的正文。";
    }
    if(ask){
      var prefix = "\n\n【细化要求】\n";
      var room = MAX_REFINE_NOTE - _charLen(system) - _charLen(prefix);
      if(room > 0) system += prefix + _truncate(ask, room);
    }
    return [
      {role: "system", content: system},
      {role: "user", content: src}
    ];
  }
  function parseRefined(raw){
    var original = _str(raw);
    if(!_trim(original)) return _trim(original);
    var s = _trim(original);
    try{
      var fence = s.match(/```[a-zA-Z0-9_-]*[ \t]*\r?\n?([\s\S]*?)```/);
      if(fence && _trim(fence[1])){
        s = _trim(fence[1]);
      }else{
        s = s.replace(/^```[a-zA-Z0-9_-]*[ \t]*\r?\n?/, "")
          .replace(/\r?\n?```$/, "");
        s = s.replace(/^[ \t]*```[^\n]*$/gm, "").trim();
      }
      for(var i = 0; i < 4; i++){
        var before = s;
        s = s.replace(/^(?:好的[，,。！!\s]*)?(?:以下是|下面是|这是)[^\n：:]{0,30}[：:]\s*/, "");
        s = s.replace(/^(?:细化后的正文|细化正文|细化结果|正文|输出)[：:]\s*/, "");
        s = _trim(s);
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
        copy.content = body;
        copy.valid = true;
        copy.error = "";
        if(_pcEnabled() || Object.prototype.hasOwnProperty.call(copy, "pcomments"))
          copy.pcomments = null;
      }
      out.push(copy);
    }
    return out;
  }

  /* ---------- 候选 ---------- */
  function normalizeCandidateCount(v){
    var n = Number(v);
    if(!isFinite(n)) return 1;
    n = Math.floor(n);
    if(n < 1) n = 1;
    if(n === FIVE_COUNT) return FIVE_COUNT;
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
      var pcEnabled = _pcEnabled();
      var candPc = null;
      if(pcEnabled){
        var pcCand = applyCommentsToCandidate({content: content}, content);
        content = _trim(pcCand.content);
        candPc = pcCand.pcomments;
        if(!content || content === "(空回复)") continue;
      }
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
      if(pcEnabled){
        if(!candPc && raw.pcomments != null){
          var rawPc = _normPcomments(raw.pcomments);
          if(rawPc) candPc = rawPc;
        }
        cand.pcomments = candPc || null;
      }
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
    var pickedPc = _normPcomments(hit.pcomments);
    if(_hasPcomments(pickedPc)) picked.pcomments = pickedPc;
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
    var pcData = _normPcomments(src.pcomments);
    if(_hasPcomments(pcData)) out.pcomments = pcData;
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
    FIVE_COUNT: FIVE_COUNT,
    FIVE_MIN_CHARS: FIVE_MIN_CHARS,
    FIVE_MAX_CHARS: FIVE_MAX_CHARS,
    MAX_REFINE_NOTE: MAX_REFINE_NOTE,
    DIRECTIONS: DIRECTIONS,
    scopeKey: scopeKey,
    emptyState: emptyState,
    normalizeState: normalizeState,
    load: load,
    save: save,
    clear: clear,
    buildContext: buildContext,
    buildMessages: buildMessages,
    applyCommentsToCandidate: applyCommentsToCandidate,
    buildFiveMessages: buildFiveMessages,
    parseFive: parseFive,
    validFive: validFive,
    buildRefineMessages: buildRefineMessages,
    parseRefined: parseRefined,
    refineCandidate: refineCandidate,
    normalizeCandidateCount: normalizeCandidateCount,
    makeCandidates: makeCandidates,
    pickCandidate: pickCandidate,
    makePiece: makePiece,
    addPiece: addPiece,
    removePiece: removePiece
  };
});
