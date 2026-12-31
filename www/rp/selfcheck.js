/* RP_SELFCHECK — 可选写作前自检的纯函数模块（无依赖、无 I/O）。
 * 只负责：题目/预设模型、标签解析与剥离、正文提取、提示词构造、复盘解析。
 * 默认不启用；由调用方决定是否把提示词拼入请求，本模块自身不发请求、不落盘。 */
(function(root, factory){
  var api = factory();
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(root) root.RP_SELFCHECK = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(){
  "use strict";

  var QUESTION_TYPES = ["open", "boolean"];
  var QUESTION_LENGTHS = ["brief", "standard", "detailed"];
  var CHECK_OPEN = "<rp_check>";
  var CHECK_CLOSE = "</rp_check>";
  var STRONG_CHECK_RULE = "强规范：自检中判定为 fail/restricted 的项，必须在现有 <answer> 字段中给出可执行的修正方向；若上一轮存在相关修复方向，必须在下一轮修复方向中显式体现，不得只写问题描述或空泛表态，也不得新增无关字段。";
  var STRONG_REVIEW_RULE = "强规范：上一轮复盘中判定为 fail/restricted 的问题，必须在现有 <suggestion> 字段中给出可执行的修正方向，并在下一轮修复方向中显式体现，不得只写问题描述或空泛表态，也不得新增无关字段。";
  var STRONG_INJECT_RULE = "【强规范】自检中判定为 fail/restricted 的项必须给出可执行的修正方向，并在下一轮修复方向中显式体现；不得只写问题描述或空泛表态，沿用现有题号/答案/依据字段，不新增无关字段。";

  function _str(v){
    return v == null ? "" : String(v);
  }

  function _oneOf(v, allowed, dflt){
    var s = _str(v).trim().toLowerCase();
    return allowed.indexOf(s) >= 0 ? s : dflt;
  }

  function _truthyDefault(v, dflt){
    if(v === undefined || v === null) return dflt;
    return !!v;
  }

  function _decodeEntities(s){
    return _str(s)
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, "\"")
      .replace(/&#0*39;|&apos;/gi, "'")
      .replace(/&amp;/gi, "&");
  }

  function _escapeEntities(s){
    return _str(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ---------- 题目与预设模型 ---------- */
  function createQuestion(text, type, length, requireEvidence){
    return {
      id: "",
      text: _str(text).trim(),
      type: _oneOf(type === undefined ? "open" : type, QUESTION_TYPES, "open"),
      length: _oneOf(length === undefined ? "standard" : length, QUESTION_LENGTHS, "standard"),
      requireEvidence: _truthyDefault(requireEvidence, true),
      enabled: true
    };
  }

  function normalizeQuestion(q){
    if(typeof q === "string") return createQuestion(q);
    if(!q || typeof q !== "object") return createQuestion("");
    var out = createQuestion(
      q.text,
      q.type,
      q.length,
      q.requireEvidence === undefined || q.requireEvidence === null ? true : q.requireEvidence
    );
    out.id = q.id == null ? "" : _str(q.id).trim();
    out.enabled = q.enabled === undefined || q.enabled === null ? true : !!q.enabled;
    return out;
  }

  function normalizePreset(p){
    if(!p || typeof p !== "object") p = {};
    var questions = Array.isArray(p.questions) ? p.questions.map(normalizeQuestion) : [];
    var out = {
      name: _str(p.name).trim() || "未命名自检",
      kind: _str(p.kind).trim().toLowerCase() === "character" ? "character" : "general",
      characterKey: _str(p.characterKey).trim(),
      enabled: p.enabled === undefined || p.enabled === null ? true : !!p.enabled,
      questions: questions
    };
    if(p.id !== undefined && p.id !== null && _str(p.id) !== "") out.id = _str(p.id);
    if(typeof p.strong === "boolean") out.strong = p.strong;
    return out;
  }

  function createPreset(name, kind, questions, opts){
    if(name && typeof name === "object") return normalizePreset(name);
    if(Array.isArray(kind) && questions === undefined){ questions = kind; kind = "general"; }
    if(typeof opts === "string") opts = {characterKey: opts};
    opts = opts || {};
    return normalizePreset({
      id: opts.id,
      name: name,
      kind: kind,
      characterKey: opts.characterKey,
      enabled: opts.enabled === undefined ? true : opts.enabled,
      questions: questions
    });
  }

  function defaultGeneralPreset(){
    function q(id, text){
      return {
        id: id,
        text: text,
        type: "open",
        length: "standard",
        requireEvidence: true,
        enabled: true
      };
    }
    return {
      name: "默认通用自检",
      kind: "general",
      enabled: true,
      questions: [
        q("q1", "本轮输出是否完整遵守角色卡、世界书与规则要求的固定格式（标签、字段、先后顺序）？若缺失或错位，具体是哪一项？"),
        q("q2", "角色的行动是否只依据其已知信息与合理可感的线索，没有读心、偷听场外对话或提前知晓尚未发生的事？请给出依据或指出越界处。"),
        q("q3", "角色此刻的情绪强度与占有欲是否有前文积累和当下触发作为依据，没有无铺垫的暴怒或偏执，并保留玩家拒绝与退出的余地？"),
        q("q4", "角色当前的关系阶段是否与表白、深爱或亲密行为相称，没有突然跳过相处阶段？请结合已有进展说明。"),
        q("q5", "角色的言行是否守住核心性格与立场，同时在情境变化中保留合理的犹豫、动摇或成长，而非机械复读设定？"),
        q("q6", "角色是否用贴合其身份与当下情绪的自然语气表达，避免报告式罗列、术语堆砌、机械总结或过度解释？")
      ]
    };
  }

  function resolveQuestions(presets, characterKey){
    var list = Array.isArray(presets) ? presets : [];
    var key = _str(characterKey).trim();
    var out = [];
    var seenText = {};
    var seenId = {};
    var strongFlag = false;
    for(var i = 0; i < list.length; i++){
      var p = normalizePreset(list[i]);
      if(!p.enabled) continue;
      var eligible = p.kind === "general" || (p.kind === "character" && key !== "" && p.characterKey === key);
      if(!eligible) continue;
      if(p.strong === true) strongFlag = true;
      for(var j = 0; j < p.questions.length; j++){
        var q = p.questions[j];
        if(!q || !q.enabled) continue;
        var textKey = _str(q.text).trim();
        if(!textKey) continue;
        if(seenText[textKey]) continue;
        if(q.id && seenId[q.id]) continue;
        var copy = normalizeQuestion(q);
        copy.text = textKey;
        seenText[textKey] = true;
        if(copy.id) seenId[copy.id] = true;
        out.push(copy);
      }
    }
    var usedIds = {};
    for(var k = 0; k < out.length; k++){ if(out[k].id) usedIds[out[k].id] = true; }
    for(var n = 0; n < out.length; n++){
      if(out[n].id) continue;
      var base = "q" + (n + 1);
      var cand = base;
      var suffix = 1;
      while(usedIds[cand]){ cand = base + "_" + suffix; suffix++; }
      out[n].id = cand;
      usedIds[cand] = true;
    }
    if(strongFlag){
      try{
        Object.defineProperty(out, "__selfcheckStrong", {
          value: true, enumerable: false, configurable: true, writable: true
        });
      }catch(e){ out.__selfcheckStrong = true; }
    }
    return out;
  }

  /* ---------- 自检块解析 ---------- */
  function parseCheckBlock(raw){
    var s = _str(raw);
    var blockRe = /<rp_check\b[^>]*>([\s\S]*?)<\/rp_check\s*>/i;
    var bm = blockRe.exec(s);
    if(!bm) return null;
    var inner = bm[1];
    var itemRe = /<item\b([^>]*)>([\s\S]*?)<\/item\s*>/gi;
    var items = [];
    var missingEvidence = [];
    var duplicateIds = [];
    var missingAnswers = [];
    var errors = [];
    var seen = {};
    var m;
    while((m = itemRe.exec(inner))){
      var attrs = m[1] || "";
      var body = m[2] || "";
      var idMatch = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
      var id = idMatch ? _decodeEntities(idMatch[1] !== undefined ? idMatch[1] : (idMatch[2] !== undefined ? idMatch[2] : idMatch[3])).trim() : "";
      var ansMatch = /<answer\b[^>]*>([\s\S]*?)<\/answer\s*>/i.exec(body);
      var answer = ansMatch ? _decodeEntities(ansMatch[1]).trim() : "";
      if(!ansMatch || answer === ""){
        missingAnswers.push(id);
        errors.push("missing-answer" + (id ? ":" + id : ""));
        continue;
      }
      if(id && seen[id]){
        if(duplicateIds.indexOf(id) < 0) duplicateIds.push(id);
        errors.push("duplicate-id:" + id);
        continue;
      }
      var evMatch = /<evidence\b[^>]*>([\s\S]*?)<\/evidence\s*>/i.exec(body);
      var evidence = evMatch ? _decodeEntities(evMatch[1]).trim() : "";
      if(id) seen[id] = true;
      if(evidence === "" && id) missingEvidence.push(id);
      items.push({id: id, answer: answer, evidence: evidence});
    }
    return {
      items: items,
      missingEvidence: missingEvidence,
      duplicateIds: duplicateIds,
      missingAnswers: missingAnswers,
      errors: errors
    };
  }

  /* ---------- 代码围栏与自检块剥离 ---------- */
  function _fencedRanges(s){
    var ranges = [];
    var len = s.length;
    var pos = 0;
    var openAt = -1;
    while(pos < len){
      var nl = s.indexOf("\n", pos);
      var lineEnd = nl < 0 ? len : nl;
      var next = nl < 0 ? len : nl + 1;
      var line = s.slice(pos, lineEnd);
      if(/^\s*(?:```|~~~)/.test(line)){
        if(openAt < 0) openAt = pos;
        else { ranges.push([openAt, next]); openAt = -1; }
      }
      pos = next;
      if(nl < 0) break;
    }
    if(openAt >= 0) ranges.push([openAt, len]);
    return ranges;
  }

  function _inRanges(ranges, start, end){
    for(var i = 0; i < ranges.length; i++){
      if(start < ranges[i][1] && end > ranges[i][0]) return true;
    }
    return false;
  }

  function stripCheckBlock(raw){
    var s = _str(raw);
    var tagRe = /<\/?rp_check\b[^>]*>/gi;
    var fenced = _fencedRanges(s);
    var tokens = [];
    var m;
    while((m = tagRe.exec(s))){
      tokens.push({start: m.index, end: m.index + m[0].length, close: /^<\//.test(m[0])});
    }
    if(!tokens.length){
      return {text: s, removed: 0, error: "missing-rp-check"};
    }
    for(var t = 0; t < tokens.length; t++){
      if(_inRanges(fenced, tokens[t].start, tokens[t].end)){
        return {text: s, removed: 0, error: "rp-check-inside-code-fence"};
      }
    }
    var ranges = [];
    var openPos = -1;
    for(var i = 0; i < tokens.length; i++){
      var tk = tokens[i];
      if(!tk.close){
        if(openPos >= 0) return {text: s, removed: 0, error: "unclosed-rp-check"};
        openPos = tk.start;
      } else {
        if(openPos < 0) return {text: s, removed: 0, error: "unbalanced-rp-check"};
        ranges.push([openPos, tk.end]);
        openPos = -1;
      }
    }
    if(openPos >= 0) return {text: s, removed: 0, error: "unclosed-rp-check"};
    if(!ranges.length) return {text: s, removed: 0, error: "missing-rp-check"};
    /* 多个完整闭合块：全部删除；只切掉块本身，块外正文与空白原样保留。 */
    var out = "";
    var last = 0;
    for(var r = 0; r < ranges.length; r++){
      out += s.slice(last, ranges[r][0]);
      last = ranges[r][1];
    }
    out += s.slice(last);
    return {text: out, removed: ranges.length, error: ""};
  }

  /* ---------- 正文提取 ---------- */
  function extractContent(raw){
    var s = _str(raw);
    var re = /<content\b[^>]*>([\s\S]*?)<\/content\s*>/gi;
    var parts = [];
    var m;
    while((m = re.exec(s))){
      var txt = _str(m[1]).trim();
      if(txt) parts.push(txt);
    }
    return parts.length ? parts.join("\n") : "";
  }

  /* ---------- 提示词构造 ---------- */
  function _questionList(questions){
    var list = Array.isArray(questions) ? questions.map(normalizeQuestion) : [];
    if(!list.length) return {list: [], lines: []};
    var out = [];
    for(var i = 0; i < list.length; i++){
      var q = list[i];
      if(!q.enabled || !q.text) continue;
      if(!q.id) q.id = "q" + (i + 1);
      out.push(q);
    }
    var lines = [];
    for(var j = 0; j < out.length; j++){
      var item = out[j];
      var meta = [];
      meta.push(item.type === "boolean" ? "是/否题" : "开放题");
      meta.push(item.length === "brief" ? "简短" : item.length === "detailed" ? "详尽" : "标准");
      if(item.requireEvidence) meta.push("必须给出依据");
      else meta.push("依据可选");
      lines.push("- " + item.id + "：" + item.text + "（" + meta.join("，") + "）");
    }
    return {list: out, lines: lines};
  }

  function _templateItems(questions){
    if(!questions.length) return "  <item id=\"q1\"><answer>...</answer><evidence>...</evidence></item>";
    var lines = [];
    for(var i = 0; i < questions.length; i++){
      var q = questions[i];
      if(q.requireEvidence){
        lines.push("  <item id=\"" + _escapeEntities(q.id) + "\"><answer>...</answer><evidence>...</evidence></item>");
      } else {
        lines.push("  <item id=\"" + _escapeEntities(q.id) + "\"><answer>...</answer></item>");
      }
    }
    return lines.join("\n");
  }

  function buildInlinePrompt(questions){
    var qs = _questionList(questions);
    var lines = [];
    lines.push("【写作前自检】在写正文之前先完成以下自检。");
    lines.push("如果前面已有 <thinking>、<think> 或 <reasoning> 区块，请先正常闭合它们，再输出自检块；自检块必须位于正文之前，且使用完整闭合的标签。");
    lines.push("请逐题回答下列问题，不要增删或改动题号；每题用 1-3 句自包含的中文回答，若题目要求依据则必须给出正文中或设定中的具体依据；不要输出正文、解释或额外前后缀。");
    lines.push("");
    lines.push("题目：");
    if(qs.lines.length) lines.push(qs.lines.join("\n"));
    else lines.push("（无题目，仍按下方格式输出一个空的自检块）");
    lines.push("");
    lines.push("严格格式模板（只用这些标签，answer 与 evidence 内不要出现未转义的标签）：");
    lines.push(CHECK_OPEN);
    lines.push(_templateItems(qs.list));
    lines.push(CHECK_CLOSE);
    lines.push("");
    lines.push("完成自检块后，再输出本轮正常正文；自检块结束后不要重复解释自检内容。");
    return lines.join("\n");
  }

  function _formatAnswers(answers){
    if(answers === undefined || answers === null) return "（无）";
    if(typeof answers === "string") return answers;
    if(Array.isArray(answers)){
      var arr = [];
      for(var i = 0; i < answers.length; i++){
        var a = answers[i];
        if(a && typeof a === "object"){
          arr.push("- " + (a.id ? a.id + "：" : "") + _str(a.answer) + (a.evidence ? "（依据：" + _str(a.evidence) + "）" : ""));
        } else {
          arr.push("- " + _str(a));
        }
      }
      return arr.join("\n");
    }
    if(typeof answers === "object"){
      var objLines = [];
      var keys = Object.keys(answers);
      for(var k = 0; k < keys.length; k++){
        var v = answers[keys[k]];
        objLines.push("- " + keys[k] + "：" + (v && typeof v === "object" ? JSON.stringify(v) : _str(v)));
      }
      return objLines.join("\n");
    }
    return _str(answers);
  }

  function buildReviewRequest(prevAnswers, prevOutput, opts){
    opts = opts || {};
    var strong = opts.strong === true;
    var body;
    if(opts.contentOnly){
      body = extractContent(prevOutput);
      if(!body) return "";
    } else {
      body = _str(prevOutput);
      if(!body.trim()) return "";
    }
    if(body.length > 20000) body = body.slice(0, 20000);
    var lines = [];
    lines.push("【上一轮复盘】请对照上一轮的自检答案与正文，只报告正文中有明确文本依据的问题；没有把握或只属风格偏好的一律不报，最多 3 条。");
    lines.push("输出使用 <rp_previous_review> 块：status 只能为 ok 或 warning；有问题时逐条写 <issue>，包含 type、description、evidence、suggestion 四个字段，evidence 必须引用上一轮正文中的明确字句。");
    lines.push("");
    lines.push("严格格式模板：");
    lines.push("<rp_previous_review><status>ok|warning</status>");
    lines.push("<issue><type>问题类型</type><description>具体问题</description><evidence>正文依据</evidence><suggestion>修改建议</suggestion></issue>");
    lines.push("</rp_previous_review>");
    lines.push("");
    lines.push("上一轮自检答案：");
    lines.push(_formatAnswers(prevAnswers));
    lines.push("");
    lines.push("上一轮正文（最多 20000 字）：");
    lines.push(body);
    if(strong) lines.push(STRONG_REVIEW_RULE);
    return lines.join("\n");
  }

  /* ---------- 复盘块解析 ---------- */
  function _tagText(body, name){
    var re = new RegExp("<" + name + "\\b[^>]*>([\\s\\S]*?)<\\/" + name + "\\s*>", "i");
    var m = re.exec(body);
    return m ? _decodeEntities(m[1]).trim() : "";
  }

  function parseReviewBlock(raw){
    var s = _str(raw);
    var blockRe = /<rp_previous_review\b[^>]*>([\s\S]*?)<\/rp_previous_review\s*>/i;
    var bm = blockRe.exec(s);
    if(!bm) return null;
    var inner = bm[1];
    var status = _tagText(inner, "status").toLowerCase();
    if(status !== "ok" && status !== "warning") status = "ok";
    var issueRe = /<issue\b[^>]*>([\s\S]*?)<\/issue\s*>/gi;
    var issues = [];
    var m;
    while((m = issueRe.exec(inner)) && issues.length < 3){
      var body = m[1] || "";
      var description = _tagText(body, "description");
      if(!description) continue;
      issues.push({
        type: _tagText(body, "type") || "other",
        description: description,
        evidence: _tagText(body, "evidence"),
        suggestion: _tagText(body, "suggestion")
      });
    }
    if(issues.length > 0) status = "warning";
    return {status: status, issues: issues};
  }

  /* 修复方向整理：去重 / trim / 过滤空 / 最多 5 条。
   * 接受字符串数组，兼容 {suggestion, description} 形态；不修改输入。 */
  function formatRepairDirectives(input){
    if(!Array.isArray(input)) return [];
    var out = [];
    var seen = {};
    for(var i = 0; i < input.length && out.length < 5; i++){
      var v = input[i];
      var text = "";
      if(typeof v === "string") text = v;
      else if(v && typeof v === "object")
        text = _str(v.suggestion !== undefined && v.suggestion !== null && _str(v.suggestion).trim() !== ""
          ? v.suggestion : v.description);
      text = _str(text).trim();
      if(!text) continue;
      if(seen[text]) continue;
      seen[text] = true;
      out.push(text);
    }
    return out;
  }

  /* ---------- 独立调用消息（仅构造，不发送） ---------- */
  function buildSeparateMessages(questions, context, opts){
    var strong = !!(opts && opts.strong === true);
    if(questions && questions.__selfcheckStrong === true) strong = true;
    if(context && typeof context === "object" && !Array.isArray(context) &&
       context.strong === true) strong = true;
    var qs = _questionList(questions);
    var ctxText;
    var reviewReq = "";
    var directives = [];
    if(context === undefined || context === null) ctxText = "";
    else if(typeof context === "string") ctxText = context;
    else {
      var baseCtx = context;
      if(typeof context === "object" && !Array.isArray(context)){
        reviewReq = _str(context.reviewRequest).trim();
        directives = formatRepairDirectives(context.repairDirectives);
        var hasStrongKey = Object.prototype.hasOwnProperty.call(context, "strong");
        if(reviewReq || directives.length || hasStrongKey){
          baseCtx = {};
          for(var ck in context){
            if(Object.prototype.hasOwnProperty.call(context, ck) &&
               ck !== "reviewRequest" && ck !== "repairDirectives" && ck !== "strong")
              baseCtx[ck] = context[ck];
          }
          if(!Object.keys(baseCtx).length) baseCtx = "";
        }
      }
      if(typeof baseCtx === "string") ctxText = baseCtx;
      else {
        try{ ctxText = JSON.stringify(baseCtx, null, 2); }
        catch(e){ ctxText = _str(baseCtx); }
      }
    }
    var systemLines = ["你是写作前自检助手，只检查与回答，不续写剧情。"];
    if(reviewReq){
      systemLines.push("本次请求包含上一轮复盘与本次自检两步，必须一次输出两个完整闭合的块：先完整输出 <rp_previous_review>...</rp_previous_review>，再输出 <rp_check>...</rp_check>；顺序不可颠倒，不得省略任一块，不输出正文或额外解释。");
      systemLines.push("上一轮复盘严格模板（status 只能为 ok 或 warning；最多 3 条 issue；无明确文本依据或只属风格偏好时 status=ok 且不要写 issue；有问题时每条 issue 必须包含 type、description、evidence、suggestion 四个字段，evidence 引用上一轮正文明确字句）：");
      systemLines.push("<rp_previous_review><status>ok|warning</status>");
      systemLines.push("<issue><type>问题类型</type><description>具体问题</description><evidence>正文依据</evidence><suggestion>修改建议</suggestion></issue>");
      systemLines.push("</rp_previous_review>");
      systemLines.push("本次自检严格模板（必须紧接在 <rp_previous_review> 块之后输出完整闭合的 <rp_check> 块）：");
    } else {
      systemLines.push("请严格按以下格式输出自检结果：先输出完整闭合的 <rp_check> 块，每个 <item id=\"题号\"> 内包含 <answer>，题目要求依据时再包含 <evidence>；每题 1-3 句、自包含，不改题号，不输出正文或额外解释。");
    }
    systemLines.push(CHECK_OPEN);
    systemLines.push(_templateItems(qs.list));
    systemLines.push(CHECK_CLOSE);
    if(reviewReq){
      systemLines.push("每个 <item id=\"题号\"> 内包含 <answer>，题目要求依据时再包含 <evidence>；每题 1-3 句、自包含，不改题号。");
    }
    if(strong){
      systemLines.push(STRONG_CHECK_RULE);
      if(reviewReq) systemLines.push(STRONG_REVIEW_RULE);
    }
    var system = systemLines.join("\n");
    var userLines = [];
    userLines.push("上下文：");
    userLines.push(ctxText || "（未提供额外上下文）");
    userLines.push("");
    if(reviewReq){
      userLines.push("上一轮复盘请求：");
      userLines.push(reviewReq);
      userLines.push("");
    }
    if(directives.length){
      userLines.push("上一轮用户确认的修复方向（共 " + directives.length + " 条，请在本轮自检答案与写作中落实，但不得生硬重置剧情或推翻既有设定；若某条与本轮情境无关可忽略）：");
      for(var di = 0; di < directives.length; di++)
        userLines.push((di + 1) + ". " + directives[di]);
      userLines.push("");
    }
    userLines.push("请逐题自检：");
    userLines.push(qs.lines.length ? qs.lines.join("\n") : "（无题目，输出空的自检块）");
    if(reviewReq){
      userLines.push("");
      userLines.push("输出顺序：先完整输出 <rp_previous_review> 复盘块，再输出 <rp_check> 自检块。");
    }
    return [
      {role: "system", content: system},
      {role: "user", content: userLines.join("\n")}
    ];
  }

  /* 独立调用结论注入文本（仅构造，不发送）：默认输出与既有注入格式逐字一致；
   * opts.strong===true 时在末尾追加强规范要求，不新增条目字段。 */
  function buildSeparateInjection(items, opts){
    try{
      var strong = !!(opts && opts.strong === true);
      if(!Array.isArray(items) || !items.length) return "";
      var head = "【本轮写作前自检结论（必须落实，不得回显本区）】";
      var maxLen = 1200;
      var lines = [head];
      var total = head.length;
      var tagRe = /<\/?rp_check\b[^>]*>/gi;
      for(var i = 0; i < items.length; i++){
        var it = items[i];
        if(!it || typeof it !== "object") continue;
        var id = String(it.id == null ? "" : it.id).trim() || ("q" + (i + 1));
        var ans = String(it.answer == null ? "" : it.answer).replace(tagRe, "").trim();
        if(!ans) continue;
        var ev = String(it.evidence == null ? "" : it.evidence).replace(tagRe, "").trim();
        var line = "[" + id + "] " + ans;
        if(ev) line += "\n依据：" + ev;
        var remain = maxLen - total - 1;
        if(remain <= 0) break;
        if(line.length > remain) line = line.slice(0, Math.max(0, remain - 1)) + "…";
        lines.push(line);
        total += line.length + 1;
      }
      if(lines.length <= 1) return "";
      var out = lines.join("\n");
      if(out.length > maxLen) out = out.slice(0, maxLen);
      if(strong) out += "\n" + STRONG_INJECT_RULE;
      return out;
    }catch(e){ return ""; }
  }

  return {
    createQuestion: createQuestion,
    normalizeQuestion: normalizeQuestion,
    defaultGeneralPreset: defaultGeneralPreset,
    createPreset: createPreset,
    normalizePreset: normalizePreset,
    resolveQuestions: resolveQuestions,
    parseCheckBlock: parseCheckBlock,
    stripCheckBlock: stripCheckBlock,
    extractContent: extractContent,
    buildInlinePrompt: buildInlinePrompt,
    buildReviewRequest: buildReviewRequest,
    parseReviewBlock: parseReviewBlock,
    formatRepairDirectives: formatRepairDirectives,
    buildSeparateMessages: buildSeparateMessages,
    buildSeparateInjection: buildSeparateInjection
  };
});
