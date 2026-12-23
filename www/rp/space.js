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
  /* 候选卡草稿（P2 语义路由 + 草稿→应用校验纯模块，不写存储） */
  var MAX_DRAFT_NAME = 60;
  var MAX_DRAFT_DESC = 1200;
  var MAX_DRAFT_PERSONALITY = 800;
  var MAX_DRAFT_SCENARIO = 800;
  var MAX_DRAFT_FIRST_MES = 1200;
  var MAX_DRAFT_GREETING = 600;
  var MAX_ALT_GREETINGS = 8;
  var MAX_DRAFT_TAGS = 20;
  var MAX_DRAFT_TAG = 40;
  var MAX_EXT_DEPTH = 4;
  var DRAFT_STRING_LIMITS = {
    name: MAX_DRAFT_NAME,
    description: MAX_DRAFT_DESC,
    personality: MAX_DRAFT_PERSONALITY,
    scenario: MAX_DRAFT_SCENARIO,
    first_mes: MAX_DRAFT_FIRST_MES
  };
  var DRAFT_STRING_FIELDS = ["name", "description", "personality", "scenario", "first_mes"];
  var DRAFT_FIELDS = ["name", "description", "personality", "scenario", "first_mes",
    "alternate_greetings", "tags", "extensions"];
  var BAD_KEYS = ["__proto__", "constructor", "prototype"];

  function _str(v){ return v == null ? "" : String(v); }
  function _trim(v){ return _str(v).trim(); }
  function _hasOwn(o, k){ return Object.prototype.hasOwnProperty.call(o, k); }
  function _isPlainObj(v){
    return !!v && typeof v === "object" && !Array.isArray(v);
  }
  function _badKey(k){ return BAD_KEYS.indexOf(k) >= 0; }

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

  /* ---------- P2 语义路由 ---------- */
  function classifyIntent(text){
    var s = _trim(text);
    if(!s) return "answer";
    var draftVerb = /(生成|新建|创建|写一张|写张|写个|做个|做一张|草拟|草稿)/.test(s);
    var cardNoun = /(卡|角色)/.test(s);
    if(draftVerb && cardNoun) return "draft_card";
    if(/(为什么|分析|对比|查询|解释|是什么)/.test(s)) return "query";
    return "answer";
  }

  /* ---------- P2 候选卡草稿 prompt ---------- */
  function _cardSummary(card){
    var c = _isPlainObj(card) ? card : {};
    var parts = [];
    var name = _truncate(_trim(c.name), MAX_DRAFT_NAME);
    if(name) parts.push("名称：" + name);
    var desc = _truncate(_trim(c.description), 300);
    if(desc) parts.push("简介：" + desc);
    var pers = _truncate(_trim(c.personality), 200);
    if(pers) parts.push("性格：" + pers);
    var scen = _truncate(_trim(c.scenario), 200);
    if(scen) parts.push("场景：" + scen);
    var tags = Array.isArray(c.tags) ? c.tags.slice(0, 8) : [];
    var tagOut = [];
    for(var i = 0; i < tags.length; i++){
      if(typeof tags[i] !== "string") continue;
      var tg = _truncate(tags[i].trim(), 20);
      if(tg) tagOut.push(tg);
    }
    if(tagOut.length) parts.push("标签：" + tagOut.join("、"));
    return parts.join("\n");
  }
  function _draftSystemPrompt(card){
    var schema = [
      "{",
      '  "name": "角色名",',
      '  "description": "角色简介",',
      '  "personality": "性格要点",',
      '  "scenario": "所处场景与世界氛围",',
      '  "first_mes": "一句开场白",',
      '  "alternate_greetings": ["备选开场白"],',
      '  "tags": ["标签"],',
      '  "extensions": {}',
      "}"
    ].join("\n");
    var lines = [
      "你是「间」的角色卡草稿助手。只生成一份角色卡草稿，不写角色扮演正文，不改写现有设定或世界书。",
      "输出要求：只输出一个合法的 JSON 对象，不要解释，不要输出 JSON 以外的任何文字，不要使用 Markdown 代码块。",
      "JSON 字段固定为 name/description/personality/scenario/first_mes/alternate_greetings/tags/extensions（extensions 可选），不要添加白名单以外的字段。",
      schema,
      "长度限制：name 非空且不超过 " + MAX_DRAFT_NAME + " 字；description 不超过 " + MAX_DRAFT_DESC
        + " 字；personality 不超过 " + MAX_DRAFT_PERSONALITY + " 字；scenario 不超过 " + MAX_DRAFT_SCENARIO
        + " 字；first_mes 不超过 " + MAX_DRAFT_FIRST_MES + " 字；alternate_greetings 最多 " + MAX_ALT_GREETINGS
        + " 条且每条不超过 " + MAX_DRAFT_GREETING + " 字；tags 最多 " + MAX_DRAFT_TAGS
        + " 个字符串且每个不超过 " + MAX_DRAFT_TAG + " 字。",
      "草稿只是候选：不会自动保存，也不得声称已写入世界书或主线；内容不得包含露骨成人描写，不编造主线事实。"
    ];
    var summary = _cardSummary(card);
    if(summary) lines.push("【当前卡摘要（仅用于避免与其冲突，不要照抄）】\n" + summary);
    return lines.join("\n\n");
  }
  function buildDraftPrompt(card, request){
    var req = _truncate(_trim(request), MAX_EXTRA);
    return _draftSystemPrompt(card) + "\n\n【用户请求】\n" + (req || "（未指定，按当前卡风格补全候选卡草稿）");
  }
  function buildDraftMessages(card, request, contextText){
    var input = _trim(request);
    if(!input) return [];
    var system = _draftSystemPrompt(card);
    var ctx = _contextText(contextText);
    if(ctx) system += "\n\n【补充资料】\n" + _truncate(ctx, MAX_WB_CHARS);
    return [
      {role: "system", content: system},
      {role: "user", content: input}
    ];
  }

  /* ---------- P2 草稿解析与校验 ---------- */
  function _extractJsonObject(raw){
    if(typeof raw !== "string") return null;
    var s = raw.trim();
    if(!s) return null;
    var probe = s.replace(/^```[a-zA-Z]*\s*/, "");
    if(probe.charAt(0) === "[") return null;
    try{
      var direct = JSON.parse(s);
      if(_isPlainObj(direct)) return direct;
      return null;
    }catch(e){}
    for(var i = 0; i < s.length; i++){
      if(s.charAt(i) !== "{") continue;
      var depth = 0, inStr = false, esc = false;
      for(var j = i; j < s.length; j++){
        var ch = s.charAt(j);
        if(inStr){
          if(esc) esc = false;
          else if(ch === "\\") esc = true;
          else if(ch === '"') inStr = false;
          continue;
        }
        if(ch === '"'){ inStr = true; continue; }
        if(ch === "{"){ depth++; continue; }
        if(ch === "}"){
          depth--;
          if(depth === 0){
            try{
              var obj = JSON.parse(s.slice(i, j + 1));
              if(_isPlainObj(obj)) return obj;
            }catch(e2){}
            break;
          }
        }
      }
    }
    return null;
  }
  function _draftString(obj, key, warnings){
    if(!_hasOwn(obj, key) || obj[key] == null) return "";
    var v = obj[key];
    if(typeof v !== "string"){
      warnings.push(key + " 不是字符串，已忽略");
      return "";
    }
    var max = DRAFT_STRING_LIMITS[key];
    var s = v.trim();
    if(s.length > max){
      warnings.push(key + " 超长，已截断");
      s = _truncate(s, max);
    }
    return s;
  }
  function _draftStringList(obj, key, maxItems, maxLen, warnings){
    if(!_hasOwn(obj, key) || obj[key] == null) return [];
    var v = obj[key];
    if(!Array.isArray(v)){
      warnings.push(key + " 不是数组，已忽略");
      return [];
    }
    var out = [];
    for(var i = 0; i < v.length; i++){
      if(out.length >= maxItems){
        warnings.push(key + " 超过上限 " + maxItems + " 条，已截断");
        break;
      }
      if(typeof v[i] !== "string"){
        warnings.push(key + " 含非字符串条目，已忽略");
        continue;
      }
      var item = v[i].trim();
      if(!item) continue;
      if(item.length > maxLen){
        warnings.push(key + " 条目超长，已截断");
        item = _truncate(item, maxLen);
      }
      var dup = false;
      for(var k = 0; k < out.length; k++){ if(out[k] === item){ dup = true; break; } }
      if(!dup) out.push(item);
    }
    return out;
  }
  function _sanitizeExt(v, depth, warnings){
    if(depth > MAX_EXT_DEPTH){
      if(warnings) warnings.push("extensions 嵌套过深，已截断");
      return undefined;
    }
    if(v == null || typeof v === "boolean") return v;
    if(typeof v === "number") return isFinite(v) ? v : undefined;
    if(typeof v === "string"){
      var s = v.trim();
      return s.length > 400 ? _truncate(s, 400) : s;
    }
    if(Array.isArray(v)){
      var arr = [];
      for(var i = 0; i < v.length && i < 20; i++){
        var sv = _sanitizeExt(v[i], depth + 1, warnings);
        if(sv !== undefined) arr.push(sv);
      }
      return arr;
    }
    if(_isPlainObj(v)){
      var out = {};
      var keys = Object.keys(v);
      for(var j = 0; j < keys.length && j < 50; j++){
        var k = keys[j];
        if(_badKey(k)) continue;
        var cv = _sanitizeExt(v[k], depth + 1, warnings);
        if(cv !== undefined) out[k] = cv;
      }
      return out;
    }
    return undefined;
  }
  function parseDraftReply(raw){
    try{
      var warnings = [];
      var obj = _extractJsonObject(raw);
      if(!obj) return null;
      if(_hasOwn(obj, "card") && _isPlainObj(obj.card)){
        if(Array.isArray(obj.warnings)){
          for(var w = 0; w < obj.warnings.length && w < 20; w++){
            if(typeof obj.warnings[w] === "string"){
              var wm = _truncate(obj.warnings[w].trim(), 200);
              if(wm) warnings.push(wm);
            }
          }
        }
        obj = obj.card;
      }
      var card = {};
      for(var f = 0; f < DRAFT_STRING_FIELDS.length; f++){
        var field = DRAFT_STRING_FIELDS[f];
        card[field] = _draftString(obj, field, warnings);
      }
      card.alternate_greetings = _draftStringList(obj, "alternate_greetings", MAX_ALT_GREETINGS, MAX_DRAFT_GREETING, warnings);
      card.tags = _draftStringList(obj, "tags", MAX_DRAFT_TAGS, MAX_DRAFT_TAG, warnings);
      if(!card.name) return null;
      if(_hasOwn(obj, "extensions") && obj.extensions != null){
        if(_isPlainObj(obj.extensions)){
          var ext = _sanitizeExt(obj.extensions, 0, warnings);
          if(ext !== undefined) card.extensions = ext;
        }else{
          warnings.push("extensions 不是对象，已忽略");
        }
      }
      var keys = Object.keys(obj);
      for(var i = 0; i < keys.length; i++){
        var k = keys[i];
        if(DRAFT_FIELDS.indexOf(k) < 0 && !_badKey(k)){
          warnings.push("忽略未知字段：" + _truncate(k, 40));
        }
      }
      return {card: card, warnings: warnings};
    }catch(e){ return null; }
  }
  function _draftCardOf(draft){
    if(!_isPlainObj(draft)) return null;
    if(_hasOwn(draft, "card") && _isPlainObj(draft.card)) return draft.card;
    if(_hasOwn(draft, "name") || _hasOwn(draft, "description")) return draft;
    return null;
  }
  function validateDraft(draft){
    var errors = [];
    var warnings = [];
    var card = _draftCardOf(draft);
    if(!_isPlainObj(draft) || !card){
      return {ok: false, errors: ["草稿为空或格式错误"], warnings: [], draft: null};
    }
    if(Array.isArray(draft.warnings)){
      for(var wi = 0; wi < draft.warnings.length && wi < 20; wi++){
        if(typeof draft.warnings[wi] === "string"){
          var wm = _truncate(draft.warnings[wi].trim(), 200);
          if(wm) warnings.push(wm);
        }
      }
    }
    var outCard = {};
    for(var f = 0; f < DRAFT_STRING_FIELDS.length; f++){
      var field = DRAFT_STRING_FIELDS[f];
      if(!_hasOwn(card, field) || card[field] == null){
        if(field === "name") errors.push("name 不能为空");
        else warnings.push(field + " 为空");
        continue;
      }
      if(typeof card[field] !== "string"){
        errors.push(field + " 必须是字符串");
        continue;
      }
      var s = card[field].trim();
      outCard[field] = s;
      if(field === "name"){
        if(!s) errors.push("name 不能为空");
      }else if(!s){
        warnings.push(field + " 为空");
      }
      if(s.length > DRAFT_STRING_LIMITS[field]){
        errors.push(field + " 超过长度上限 " + DRAFT_STRING_LIMITS[field]);
      }
    }
    if(!outCard.name && !errors.some(function(e){ return e.indexOf("name") === 0; })){
      errors.push("name 不能为空");
    }
    if(_hasOwn(card, "alternate_greetings") && card.alternate_greetings != null){
      if(!Array.isArray(card.alternate_greetings)){
        errors.push("alternate_greetings 必须是数组");
      }else{
        if(card.alternate_greetings.length > MAX_ALT_GREETINGS){
          errors.push("alternate_greetings 超过上限 " + MAX_ALT_GREETINGS + " 条");
        }
        var altOut = [];
        for(var ai = 0; ai < card.alternate_greetings.length; ai++){
          var av = card.alternate_greetings[ai];
          if(typeof av !== "string"){
            errors.push("alternate_greetings 含非字符串条目");
            continue;
          }
          var as = av.trim();
          if(!as){
            warnings.push("alternate_greetings 含空条目");
            continue;
          }
          if(as.length > MAX_DRAFT_GREETING){
            errors.push("alternate_greetings 条目超过长度上限 " + MAX_DRAFT_GREETING);
          }
          altOut.push(as);
        }
        outCard.alternate_greetings = altOut;
      }
    }
    if(_hasOwn(card, "tags") && card.tags != null){
      if(!Array.isArray(card.tags)){
        errors.push("tags 必须是字符串数组");
      }else{
        if(card.tags.length > MAX_DRAFT_TAGS){
          errors.push("tags 超过上限 " + MAX_DRAFT_TAGS + " 个");
        }
        var tagOut = [];
        for(var ti = 0; ti < card.tags.length; ti++){
          var tv = card.tags[ti];
          if(typeof tv !== "string"){
            errors.push("tags 含非字符串条目");
            continue;
          }
          var ts = tv.trim();
          if(!ts) continue;
          if(ts.length > MAX_DRAFT_TAG){
            errors.push("tags 条目超过长度上限 " + MAX_DRAFT_TAG);
          }
          if(tagOut.indexOf(ts) < 0) tagOut.push(ts);
        }
        outCard.tags = tagOut;
      }
    }
    if(_hasOwn(card, "extensions") && card.extensions != null){
      if(!_isPlainObj(card.extensions)){
        errors.push("extensions 必须是对象");
      }else{
        var extOut = _sanitizeExt(card.extensions, 0, warnings);
        if(extOut !== undefined) outCard.extensions = extOut;
      }
    }
    if(!outCard.tags || !outCard.tags.length) warnings.push("没有 tags");
    if(!outCard.alternate_greetings || !outCard.alternate_greetings.length){
      warnings.push("没有 alternate_greetings");
    }
    return {
      ok: errors.length === 0,
      errors: errors,
      warnings: warnings,
      draft: {card: outCard, warnings: warnings.slice()}
    };
  }
  function buildApplyPatch(draft, base){
    var v = validateDraft(draft);
    if(!v.ok || !v.draft || !_isPlainObj(v.draft.card)){
      return {ok: false, patch: null, errors: v.errors.slice()};
    }
    var card = v.draft.card;
    var patch = {};
    if(_isPlainObj(base)){
      var baseKeys = Object.keys(base);
      for(var i = 0; i < baseKeys.length; i++){
        var bk = baseKeys[i];
        if(_badKey(bk)) continue;
        patch[bk] = base[bk];
      }
    }
    for(var f = 0; f < DRAFT_STRING_FIELDS.length; f++){
      var field = DRAFT_STRING_FIELDS[f];
      if(_hasOwn(card, field)) patch[field] = card[field];
    }
    if(_hasOwn(card, "alternate_greetings")) patch.alternate_greetings = card.alternate_greetings.slice();
    if(_hasOwn(card, "tags")) patch.tags = card.tags.slice();
    if(_hasOwn(card, "extensions")) patch.extensions = _sanitizeExt(card.extensions, 0, []);
    return {ok: true, patch: patch, errors: []};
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
    MAX_DRAFT_NAME: MAX_DRAFT_NAME,
    MAX_DRAFT_DESC: MAX_DRAFT_DESC,
    MAX_DRAFT_PERSONALITY: MAX_DRAFT_PERSONALITY,
    MAX_DRAFT_SCENARIO: MAX_DRAFT_SCENARIO,
    MAX_DRAFT_FIRST_MES: MAX_DRAFT_FIRST_MES,
    MAX_DRAFT_GREETING: MAX_DRAFT_GREETING,
    MAX_ALT_GREETINGS: MAX_ALT_GREETINGS,
    MAX_DRAFT_TAGS: MAX_DRAFT_TAGS,
    MAX_DRAFT_TAG: MAX_DRAFT_TAG,
    scopeKey: scopeKey,
    emptyState: emptyState,
    normalizeState: normalizeState,
    load: load,
    save: save,
    clear: clear,
    buildContext: buildContext,
    buildMessages: buildMessages,
    appendMessage: appendMessage,
    classifyIntent: classifyIntent,
    buildDraftPrompt: buildDraftPrompt,
    buildDraftMessages: buildDraftMessages,
    parseDraftReply: parseDraftReply,
    validateDraft: validateDraft,
    buildApplyPatch: buildApplyPatch
  };
});
