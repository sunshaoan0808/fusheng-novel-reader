/* RP_PCOMMENTS — 晋江段评式段落评论：隐藏数据块 prompt/解析/剥离/锚点定位。
 * UMD/CommonJS，同时挂 globalThis.RP_PCOMMENTS；纯函数为主，localStorage 读写全部容错。
 * 存储键：nd_rp_pcomments_cfg_v1
 *   {enabled:false,density:"normal",theme:"jj",markSize:"md"}
 *   可选扩展（缺省时输出保持旧 4 字段字节不变）：emoji/panelScale/customBg/customAccent
 * 模型输出一律视为不可信文本：只做清洗/截断/校验，不执行任何 HTML/脚本，不写聊天历史正文。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(typeof globalThis !== "undefined") globalThis.RP_PCOMMENTS = api;
  else if(root) root.RP_PCOMMENTS = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";

  var CFG_KEY = "nd_rp_pcomments_cfg_v1";
  var DENSITIES = ["sparse", "normal", "dense"];
  var THEMES = ["jj", "auto", "blue", "pink", "green", "day", "night", "glass"];
  var THEMES_ALL = THEMES.concat(["custom"]);
  var MARK_SIZES = ["sm", "md", "lg"];
  var EMOJIS = ["😀", "😂", "😅", "😏", "😤", "😭", "👍", "👎", "🫠", "🙃"];
  var SCALE_MIN = 0.8;
  var SCALE_MAX = 1.4;
  var DEFAULT_CUSTOM_BG = "#fff8fa";
  var DEFAULT_CUSTOM_ACCENT = "#b24162";
  var DEFAULT_CFG = {
    enabled: false, density: "normal", theme: "jj", markSize: "md",
    emoji: false, panelScale: 1,
    customBg: DEFAULT_CUSTOM_BG, customAccent: DEFAULT_CUSTOM_ACCENT
  };
  var COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
  var DENSITY = {
    sparse: [2, 4],
    normal: [3, 6],
    dense: [5, 8]
  };
  var LABELS = {
    density: { sparse: "稀疏（2–4 段）", normal: "标准（3–6 段）", dense: "密集（5–8 段）" },
    theme: { jj: "晋江", auto: "跟随主题", blue: "海盐蓝", pink: "樱粉", green: "竹青",
      day: "日间", night: "夜间", glass: "玻璃", custom: "自定义" },
    markSize: { sm: "小", md: "中", lg: "大" }
  };
  var LIMITS = {
    items: 8,
    quoteMin: 4,
    quoteMax: 80,
    occurrenceMin: 1,
    occurrenceMax: 20,
    heatMin: 0,
    heatMax: 100,
    comments: 6,
    replies: 8,
    name: 24,
    text: 180,
    replyText: 120,
    total: 12000
  };
  var BAD_KEYS = { "__proto__": 1, "constructor": 1, "prototype": 1 };

  function _ls(){
    try{
      if(typeof localStorage !== "undefined" && localStorage) return localStorage;
    }catch(e){}
    try{ return (root && root.localStorage) || null; }catch(e){ return null; }
  }
  function _safeGet(key){
    try{ var ls = _ls(); return ls ? ls.getItem(key) : null; }catch(e){ return null; }
  }
  function _safeSet(key, val){
    try{
      var ls = _ls();
      if(ls && typeof ls.setItem === "function"){ ls.setItem(key, String(val)); return true; }
    }catch(e){}
    return false;
  }
  function _str(v){ return v == null ? "" : String(v); }
  function _stripCtrl(s){
    return _str(s).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\ufeff]/g, "");
  }
  function _cleanStr(v, limit){
    if(typeof v !== "string") return "";
    var s = _stripCtrl(v).trim();
    var max = (typeof limit === "number" && isFinite(limit)) ? Math.max(0, Math.floor(limit)) : 0;
    if(max && s.length > max) s = s.slice(0, max).trim();
    return s;
  }
  function _int(v, min, max, dflt){
    var n = (typeof v === "number") ? v : parseInt(v, 10);
    if(!isFinite(n)) n = dflt;
    n = Math.floor(n);
    if(n < min) n = min;
    if(n > max) n = max;
    return n;
  }
  function _count(v){
    var n = (typeof v === "number") ? v : parseInt(v, 10);
    if(!isFinite(n) || n < 0) n = 0;
    n = Math.floor(n);
    if(n > 999999) n = 999999;
    return n;
  }
  function _validColor(v){
    return (typeof v === "string" && COLOR_RE.test(v)) ? v : "";
  }
  function _scale(v){
    var n;
    if(typeof v === "number") n = v;
    else if(typeof v === "string" && v.trim() !== "") n = Number(v);
    else n = NaN;
    if(!isFinite(n)) return 1;
    if(n < SCALE_MIN) n = SCALE_MIN;
    if(n > SCALE_MAX) n = SCALE_MAX;
    return Math.round(n * 100) / 100;
  }
  function _emoji(v){
    return (typeof v === "string" && EMOJIS.indexOf(v) >= 0) ? v : "";
  }
  function _hiddenDefault(obj, key, val){
    try{ Object.defineProperty(obj, key, { value: val, enumerable: false, configurable: true, writable: true }); }
    catch(e){ obj[key] = val; }
    return obj;
  }
  function _hasBadKey(v, depth){
    if(!v || typeof v !== "object") return false;
    if(depth > 16) return true;
    if(Array.isArray(v)){
      for(var i = 0; i < v.length; i++) if(_hasBadKey(v[i], depth + 1)) return true;
      return false;
    }
    var keys;
    try{ keys = Object.keys(v); }catch(e){ return true; }
    for(var k = 0; k < keys.length; k++){
      if(BAD_KEYS[keys[k]]) return true;
      if(_hasBadKey(v[keys[k]], depth + 1)) return true;
    }
    return false;
  }

  function normalizeCfg(raw){
    var src = raw;
    if(typeof src === "string"){
      try{ src = JSON.parse(src); }catch(e){ src = null; }
    }
    if(!src || typeof src !== "object" || Array.isArray(src)) src = {};
    var out = {
      enabled: src.enabled === true,
      density: (typeof src.density === "string" && DENSITIES.indexOf(src.density) >= 0) ? src.density : DEFAULT_CFG.density,
      theme: (typeof src.theme === "string" && THEMES_ALL.indexOf(src.theme) >= 0) ? src.theme : DEFAULT_CFG.theme,
      markSize: (typeof src.markSize === "string" && MARK_SIZES.indexOf(src.markSize) >= 0) ? src.markSize : DEFAULT_CFG.markSize
    };
    /* 新增字段：缺省/默认值用不可枚举属性暴露，保证旧配置 JSON 与 deepStrictEqual 字节不变。 */
    var emoji = src.emoji === true;
    if(emoji) out.emoji = true; else _hiddenDefault(out, "emoji", false);
    var scale = _scale(src.panelScale);
    if(scale !== 1) out.panelScale = scale; else _hiddenDefault(out, "panelScale", 1);
    var bgRaw = _validColor(src.customBg);
    var accentRaw = _validColor(src.customAccent);
    if(out.theme === "custom" || (bgRaw && bgRaw !== DEFAULT_CUSTOM_BG)){
      out.customBg = bgRaw || DEFAULT_CUSTOM_BG;
    }else{
      _hiddenDefault(out, "customBg", DEFAULT_CUSTOM_BG);
    }
    if(out.theme === "custom" || (accentRaw && accentRaw !== DEFAULT_CUSTOM_ACCENT)){
      out.customAccent = accentRaw || DEFAULT_CUSTOM_ACCENT;
    }else{
      _hiddenDefault(out, "customAccent", DEFAULT_CUSTOM_ACCENT);
    }
    return out;
  }
  function loadCfg(){
    var raw = _safeGet(CFG_KEY);
    if(!raw) return normalizeCfg(null);
    return normalizeCfg(raw);
  }
  function saveCfg(cfg){
    var next = normalizeCfg(cfg);
    _safeSet(CFG_KEY, JSON.stringify(next));
    return next;
  }

  /* ---------- 提示词（≤900 字；仅在配置开启时由 prompt.js 注入） ---------- */
  function buildPrompt(){
    var cfg = loadCfg();
    var range = DENSITY[cfg.density] || DENSITY.normal;
    var lines = [
      "【段评附加（仅本轮，必须执行）】",
      "硬性输出格式：正文全部写完后，必须另起一行输出恰好一个隐藏数据块；漏输出视为本轮不合格。格式：",
      "<!-- <rppc-data>{\"items\":[...]}</rppc-data> -->",
      "items 每项 schema：{\"quote\":\"12~40字原文锚点\",\"occurrence\":1,\"heat\":0-100,\"comments\":[{\"name\":\"读者昵称\",\"text\":\"评论\",\"likes\":0,\"downvotes\":0,\"replies\":[{\"name\":\"读者昵称\",\"text\":\"回复\",\"likes\":0}]}]}。",
      "规则：",
      "1. quote 必须取自正文里真实、连续的一段原文：不改字、不加省略号、不跨段，长度 12~40 字；occurrence 是该句在本条正文中第几次出现（从 1 起，默认 1）；heat 为 0-100 的整数热度。",
      "2. 本轮选 " + range[0] + "~" + range[1] + " 处做段评；每个 items 项写 2~5 条主评，每条主评下可写 0~7 条楼中楼回复。",
      "3. 评论者只拥有「读到该自然段末尾」的认知，不得剧透后文、未发生剧情或角色内心秘密。",
      "4. 用读者口吻接龙，可吐槽、共情、磕 CP、催更；不评价模型、AI 或写作质量；不写 HTML、链接、脚本。",
      "5. 除这一个隐藏块外不要输出任何解释、前后缀或代码围栏；没有合适段落时 items 可为空数组。"
    ];
    if(cfg.emoji === true){
      lines.push("6. 每条主评可选带一个 emoji（可省略）；若带只能从固定白名单选一个：" +
        EMOJIS.join(" ") + "；主评对象可增加可选字段 \"emoji\":\"" + EMOJIS[0] + "\"，不要使用其它表情。");
    }
    return lines.join("\n");
  }

  /* ---------- 隐藏数据块解析与剥离 ---------- */
  function _blockRe(){
    /* 只认完整闭合的注释包裹块；内部不许再出现起始标签，避免未闭合块吞掉后面的完整块。 */
    return /<!--[ \t\r\n]*<rppc-data>((?:(?!<rppc-data>)[\s\S])*?)<\/rppc-data>[ \t\r\n]*-->/g;
  }
  function _lastBlock(raw){
    if(typeof raw !== "string" || !raw) return null;
    var re = _blockRe();
    var m, last = null;
    while((m = re.exec(raw)) !== null){
      last = { inner: m[1], start: m.index, end: m.index + m[0].length };
    }
    return last;
  }
  function _cleanReplies(arr){
    var out = [];
    if(!Array.isArray(arr)) return out;
    var max = Math.min(arr.length, LIMITS.replies);
    for(var i = 0; i < max; i++){
      var r = arr[i];
      if(!r || typeof r !== "object" || Array.isArray(r)) continue;
      var text = _cleanStr(r.text, LIMITS.replyText);
      if(!text) continue;
      out.push({
        name: _cleanStr(r.name, LIMITS.name),
        text: text,
        likes: _count(r.likes)
      });
    }
    return out;
  }
  function _cleanComments(arr){
    var out = [];
    if(!Array.isArray(arr)) return out;
    var max = Math.min(arr.length, LIMITS.comments);
    for(var i = 0; i < max; i++){
      var c = arr[i];
      if(!c || typeof c !== "object" || Array.isArray(c)) continue;
      var text = _cleanStr(c.text, LIMITS.text);
      if(!text) continue;
      var comment = {
        name: _cleanStr(c.name, LIMITS.name),
        text: text,
        likes: _count(c.likes),
        downvotes: _count(c.downvotes),
        replies: _cleanReplies(c.replies)
      };
      var em = _emoji(c.emoji);
      if(em) comment.emoji = em;
      out.push(comment);
    }
    return out;
  }
  function normalizeData(obj){
    try{
      var src = obj;
      if(typeof src === "string"){
        try{ src = JSON.parse(src); }catch(e){ return null; }
      }
      if(!src || typeof src !== "object" || Array.isArray(src)) return null;
      if(_hasBadKey(src, 0)) return null;
      if(!Array.isArray(src.items)) return null;
      var items = [];
      var maxItems = Math.min(src.items.length, LIMITS.items);
      for(var i = 0; i < maxItems; i++){
        var it = src.items[i];
        if(!it || typeof it !== "object" || Array.isArray(it)) continue;
        var quote = _cleanStr(it.quote, LIMITS.quoteMax);
        if(quote.length < LIMITS.quoteMin) continue;
        items.push({
          quote: quote,
          occurrence: _int(it.occurrence, LIMITS.occurrenceMin, LIMITS.occurrenceMax, 1),
          heat: _int(it.heat, LIMITS.heatMin, LIMITS.heatMax, 0),
          comments: _cleanComments(it.comments)
        });
      }
      var data = { items: items };
      /* 总序列化上限：从尾部丢弃 items，直到不超过 12000 字符；单个 item 受字段上限约束必然更小。 */
      var guard = 0;
      while(guard++ < 64 && JSON.stringify(data).length > LIMITS.total && data.items.length > 1){
        data.items.pop();
      }
      if(JSON.stringify(data).length > LIMITS.total) return null;
      return data;
    }catch(e){
      return null;
    }
  }
  function parse(raw){
    if(typeof raw !== "string") return { data: null, found: false, error: "" };
    var blk = _lastBlock(raw);
    if(!blk) return { data: null, found: false, error: "" };
    var inner = blk.inner.trim();
    if(!inner) return { data: null, found: true, error: "bad-json" };
    var parsed;
    try{ parsed = JSON.parse(inner); }
    catch(e){ return { data: null, found: true, error: "bad-json" }; }
    var data = normalizeData(parsed);
    if(!data) return { data: null, found: true, error: "invalid-data" };
    return { data: data, found: true, error: "" };
  }
  function strip(raw){
    if(typeof raw !== "string") return { text: raw, changed: false };
    var res = parse(raw);
    if(!res.found || !res.data) return { text: raw, changed: false };
    var blk = _lastBlock(raw);
    if(!blk) return { text: raw, changed: false };
    var before = raw.slice(0, blk.start);
    var after = raw.slice(blk.end);
    /* 块前多余空行/行首缩进：块独占一行时一并去掉块前换行，避免正文末尾多出空行。 */
    if(/(?:\r?\n[ \t]*)+$/.test(before)){
      before = before.replace(/(?:\r?\n[ \t]*)+$/, "");
    }
    if(/^[ \t]*(?:\r?\n[ \t]*)*$/.test(after)) after = "";
    var text = before + after;
    return { text: text, changed: text !== raw };
  }

  /* ---------- 锚点定位（不猜、不改写；quote 原文查找，occurrence 从 1 起） ---------- */
  function _copyItemSafe(item){
    var out = {};
    if(!item || typeof item !== "object") return out;
    var keys;
    try{ keys = Object.keys(item); }catch(e){ return out; }
    for(var i = 0; i < keys.length; i++){
      if(BAD_KEYS[keys[i]]) continue;
      out[keys[i]] = item[keys[i]];
    }
    return out;
  }
  function anchor(items, text){
    var src = (typeof text === "string") ? text : _str(text);
    var list = Array.isArray(items) ? items : [];
    var out = [];
    for(var i = 0; i < list.length; i++){
      var it = list[i];
      var item = _copyItemSafe(it);
      if(!it || typeof it !== "object" || typeof it.quote !== "string" || !it.quote){
        item.ok = false;
        out.push(item);
        continue;
      }
      var occ = (typeof it.occurrence === "number") ? it.occurrence : parseInt(it.occurrence, 10);
      if(!isFinite(occ) || occ < 1) occ = 1;
      occ = Math.floor(occ);
      var quote = it.quote;
      var idx = -1, from = 0;
      for(var n = 0; n < occ; n++){
        idx = src.indexOf(quote, from);
        if(idx < 0) break;
        from = idx + 1;
      }
      if(idx < 0){
        item.ok = false;
        out.push(item);
        continue;
      }
      item.ok = true;
      item.start = idx;
      item.end = idx + quote.length;
      item.para = src.slice(0, idx).split(/\r?\n+/).length - 1;
      out.push(item);
    }
    return { items: out };
  }

  function configLabels(){
    var density = {
      sparse: LABELS.density.sparse,
      normal: LABELS.density.normal,
      dense: LABELS.density.dense
    };
    var theme = {
      jj: LABELS.theme.jj, auto: LABELS.theme.auto, blue: LABELS.theme.blue,
      pink: LABELS.theme.pink, green: LABELS.theme.green, day: LABELS.theme.day,
      night: LABELS.theme.night, glass: LABELS.theme.glass, custom: LABELS.theme.custom
    };
    var markSize = {
      sm: LABELS.markSize.sm, md: LABELS.markSize.md, lg: LABELS.markSize.lg
    };
    /* 兼容 theme/themes、density/densities、markSize/markSizes 两种索引名。 */
    return {
      density: density, densities: density,
      theme: theme, themes: theme,
      markSize: markSize, markSizes: markSize
    };
  }
  function summary(data){
    var out = { items: 0, comments: 0, replies: 0, likes: 0, downvotes: 0, total: 0 };
    if(!data || !Array.isArray(data.items)) return out;
    for(var i = 0; i < data.items.length; i++){
      var it = data.items[i];
      if(!it || typeof it !== "object") continue;
      out.items++;
      var cs = Array.isArray(it.comments) ? it.comments : [];
      for(var c = 0; c < cs.length; c++){
        var cm = cs[c];
        if(!cm || typeof cm !== "object") continue;
        out.comments++;
        out.likes += _count(cm.likes);
        out.downvotes += _count(cm.downvotes);
        var rs = Array.isArray(cm.replies) ? cm.replies : [];
        for(var r = 0; r < rs.length; r++){
          var rp = rs[r];
          if(!rp || typeof rp !== "object") continue;
          out.replies++;
          out.likes += _count(rp.likes);
        }
      }
    }
    out.total = out.comments + out.replies;
    return out;
  }

  return {
    CFG_KEY: CFG_KEY,
    DEFAULT_CFG: DEFAULT_CFG,
    DENSITIES: DENSITIES,
    THEMES: THEMES,
    THEMES_ALL: THEMES_ALL,
    MARK_SIZES: MARK_SIZES,
    EMOJIS: EMOJIS,
    EMOJI_WHITELIST: EMOJIS,
    SCALE_MIN: SCALE_MIN,
    SCALE_MAX: SCALE_MAX,
    DEFAULT_CUSTOM_BG: DEFAULT_CUSTOM_BG,
    DEFAULT_CUSTOM_ACCENT: DEFAULT_CUSTOM_ACCENT,
    DENSITY: DENSITY,
    LIMITS: LIMITS,
    normalizeCfg: normalizeCfg,
    loadCfg: loadCfg,
    saveCfg: saveCfg,
    buildPrompt: buildPrompt,
    normalizeData: normalizeData,
    parse: parse,
    strip: strip,
    anchor: anchor,
    configLabels: configLabels,
    summary: summary
  };
});
