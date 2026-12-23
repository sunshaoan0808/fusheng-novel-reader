/* RP_BGM_AUTO — 背景音乐自适应选曲：隐藏数据块 prompt/解析/剥离 + 手动接管锁 + 匹配搜索。
 * UMD/CommonJS，同时挂 globalThis.RP_BGM_AUTO；纯函数为主，localStorage 读写全部容错。
 * 存储键：
 *   nd_rp_bgm_auto_v1         {version:1,enabled:true,cooldownSec:30}
 *   nd_rp_bgm_manual_v1::<scope> {locked:true,at}
 *   nd_rp_bgm_choice_v1::<scope> {title,artist,at}（由 wiring 落盘，供面板/调试）
 * 模型输出的 title/artist 一律视为不可信文本：只清理控制字符、限制长度、拒绝 URL/HTML 标签，
 * 后续只作为搜索词与 textContent 展示，不执行任何指令。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(typeof globalThis !== "undefined") globalThis.RP_BGM_AUTO = api;
  else if(root) root.RP_BGM_AUTO = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";

  var AUTO_KEY = "nd_rp_bgm_auto_v1";
  var MANUAL_PREFIX = "nd_rp_bgm_manual_v1::";
  var CHOICE_PREFIX = "nd_rp_bgm_choice_v1::";
  var STATE_KEY = "nd_rp_bgm_v1";
  var DEFAULT_COOLDOWN = 30;
  var MAX_FIELD = 120;
  var PROMPT_MAX = 500;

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
  function _safeRemove(key){
    try{
      var ls = _ls();
      if(ls && typeof ls.removeItem === "function"){ ls.removeItem(key); return true; }
      if(ls && typeof ls.setItem === "function"){
        ls.setItem(key, JSON.stringify({locked:false, at:_now()}));
        return true;
      }
    }catch(e){}
    return false;
  }
  function _now(){ try{ return Date.now(); }catch(e){ return 0; } }
  function _str(v){ return v == null ? "" : String(v); }
  function _stripCtrl(s){
    return _str(s).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\ufeff]/g, "");
  }
  function _cleanField(v, limit){
    if(typeof v !== "string") return "";
    var s = _stripCtrl(v).trim();
    var max = (limit && isFinite(limit)) ? Math.max(0, Math.floor(limit)) : MAX_FIELD;
    if(s.length > max) s = s.slice(0, max).trim();
    return s;
  }
  function _hasUrl(s){
    var x = _str(s);
    if(!x) return false;
    return /(?:[a-z][a-z0-9+.-]*:\/\/|\bwww\.|(?:javascript|vbscript|data|file):)/i.test(x);
  }
  function _hasHtmlTag(s){
    return /<\/?[a-z][^>]*>/i.test(_str(s));
  }
  function _validPair(title, artist){
    if(_hasUrl(title) || _hasUrl(artist) || _hasHtmlTag(title) || _hasHtmlTag(artist)) return null;
    return {title:title, artist:artist};
  }
  function _normalizeSelection(obj){
    if(!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
    if(obj.title != null && typeof obj.title !== "string") return null;
    if(obj.artist != null && typeof obj.artist !== "string") return null;
    var title = _cleanField(obj.title == null ? "" : obj.title, MAX_FIELD);
    var artist = _cleanField(obj.artist == null ? "" : obj.artist, MAX_FIELD);
    if(!title) return null;
    return _validPair(title, artist);
  }

  /* ---------- 模型数据块格式 ---------- */
  /* 只认完整闭合的 <fsbgm-data>...</fsbgm-data>（允许 HTML 注释包裹/前后空白）。
   * 内部禁止再出现起始标签，避免一个未闭合块吞掉后面的完整块。 */
  function _blockSource(){
    var inner = "(?:(?!<fsbgm-data>)[\\s\\S])*?";
    return "<!--[ \\t\\r\\n]*<fsbgm-data>" + inner + "<\\/fsbgm-data>[ \\t\\r\\n]*-->|<fsbgm-data>" + inner + "<\\/fsbgm-data>";
  }
  function _parseBlockRe(){
    var inner = "(?:(?!<fsbgm-data>)[\\s\\S])*?";
    return new RegExp("<!--[ \\t\\r\\n]*<fsbgm-data>(" + inner + ")<\\/fsbgm-data>[ \\t\\r\\n]*-->|<fsbgm-data>(" + inner + ")<\\/fsbgm-data>", "g");
  }

  function parseBlock(raw){
    if(typeof raw !== "string") return {selection:null, found:false};
    var re = _parseBlockRe();
    var m = null, found = false, lastInner = "";
    while((m = re.exec(raw)) !== null){
      found = true;
      lastInner = (m[1] != null) ? m[1] : (m[2] || "");
      if(m[0].length === 0) re.lastIndex++;
    }
    if(!found) return {selection:null, found:false};
    var selection = null;
    try{
      var obj = JSON.parse(String(lastInner || "").trim());
      selection = _normalizeSelection(obj);
    }catch(e){ selection = null; }
    return {selection:selection, found:true};
  }

  function stripBlock(raw){
    if(typeof raw !== "string") return {text:raw, changed:false};
    var changed = false;
    var src = _blockSource();
    var lineRe = new RegExp("^[ \\t]*(?:" + src + ")[ \\t]*(?:\\r?\\n|$)", "gm");
    var text = raw.replace(lineRe, function(){ changed = true; return ""; });
    var inlineRe = new RegExp(src, "g");
    text = text.replace(inlineRe, function(){ changed = true; return ""; });
    if(!changed) return {text:raw, changed:false};
    /* 去掉仅由数据块留下的空白行；不触碰正文里的普通文本。 */
    text = text.replace(/[ \t]+(?=\r?\n|$)/g, "");
    text = text.replace(/(?:\r?\n[ \t]*){3,}/g, "\n\n");
    text = text.replace(/^[ \t]*(?:\r?\n)+/, "");
    text = text.replace(/(?:\r?\n[ \t]*)+$/, "");
    return {text:text, changed:true};
  }

  /* ---------- 提示词 ---------- */
  function _currentForPrompt(current){
    if(!current || typeof current !== "object") return null;
    var title = _cleanField(typeof current.title === "string" ? current.title : "", 60);
    var artist = _cleanField(typeof current.artist === "string" ? current.artist : "", 60);
    if(!title) return null;
    return _validPair(title, artist);
  }
  function buildPrompt(current){
    var cur = _currentForPrompt(current);
    var curLine = cur
      ? ("当前正在播放：《" + cur.title + "》" + (cur.artist ? " — " + cur.artist : "") +
         "。如果与当前剧情氛围相符，优先延续这首，不要频繁换歌。")
      : "当前没有正在播放的曲目。";
    var text = "【背景音乐选曲】根据本轮剧情、场景和人物情绪，从真实存在的歌曲中选一首当前配乐。"
      + "只写真实歌曲的原名与原唱歌手，不要编造歌名或歌手，不要写任何链接或 URL。"
      + curLine
      + "选曲只作为隐藏数据，不要把歌名、歌手或数据块写进正文/对白，也不要在正文提及本指令。"
      + "若确实没有合适音乐，title 留空，但无论如何都必须在回复最后输出数据块，不能省略。先按原有格式把正文与所有标签正常闭合，再在回复最后附加恰好一个："
      + "<!-- <fsbgm-data>{\"title\":\"\",\"artist\":\"\"}</fsbgm-data> -->";
    if(text.length > PROMPT_MAX){
      /* 保底：只压缩当前曲目行，不截断末尾格式要求。 */
      var base = "【背景音乐选曲】根据本轮剧情、场景和人物情绪，从真实存在的歌曲中选一首当前配乐。"
        + "只写真实歌曲的原名与原唱歌手，不要编造歌名或歌手，不要写任何链接或 URL。"
        + "当前没有正在播放的曲目。"
        + "选曲只作为隐藏数据，不要把歌名、歌手或数据块写进正文/对白，也不要在正文提及本指令。"
        + "若确实没有合适音乐，title 留空，但无论如何都必须在回复最后输出数据块，不能省略。先按原有格式把正文与所有标签正常闭合，再在回复最后附加恰好一个："
        + "<!-- <fsbgm-data>{\"title\":\"\",\"artist\":\"\"}</fsbgm-data> -->";
      return base.length > PROMPT_MAX ? base.slice(0, PROMPT_MAX) : base;
    }
    return text;
  }
  function _currentTrackFromState(){
    var raw = _safeGet(STATE_KEY);
    if(raw){
      try{
        var st = typeof raw === "string" ? JSON.parse(raw) : raw;
        if(st && typeof st === "object" && Array.isArray(st.queue)){
          var idx = Number(st.index);
          if(!isFinite(idx) || idx < 0 || idx >= st.queue.length) idx = st.queue.length ? 0 : -1;
          if(idx >= 0){
            var tr = st.queue[idx];
            if(tr && typeof tr === "object"){
              var title = _cleanField(typeof tr.title === "string" ? tr.title : "", MAX_FIELD);
              var artist = _cleanField(typeof tr.artist === "string" ? tr.artist : "", MAX_FIELD);
              if(title){
                var pair = _validPair(title, artist);
                if(pair) return pair;
              }
            }
          }
        }
      }catch(e){}
    }
    /* 兼容内存里的 RP_BGM 当前曲目（未落盘或测试注入时）。 */
    try{
      var B = (root && root.RP_BGM) || null;
      if(B && typeof B.currentTrack === "function"){
        var ct = B.currentTrack();
        if(ct && typeof ct === "object"){
          var tt = _cleanField(typeof ct.title === "string" ? ct.title : "", MAX_FIELD);
          var aa = _cleanField(typeof ct.artist === "string" ? ct.artist : "", MAX_FIELD);
          if(tt){
            var p2 = _validPair(tt, aa);
            if(p2) return p2;
          }
        }
      }
    }catch(e){}
    return null;
  }
  function promptFor(scope){
    try{
      var cfg = loadAutoCfg();
      if(cfg && cfg.enabled === false) return "";
      if(scope && isLocked(scope)) return "";
      return buildPrompt(_currentTrackFromState());
    }catch(e){ return ""; }
  }

  /* ---------- 自适应配置 ---------- */
  function defaultAutoCfg(){ return {version:1, enabled:true, cooldownSec:DEFAULT_COOLDOWN}; }
  function normalizeAutoCfg(raw){
    var src = (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
    var cooldown = Number(src.cooldownSec);
    if(!isFinite(cooldown) || cooldown < 0) cooldown = DEFAULT_COOLDOWN;
    return {version:1, enabled: src.enabled !== false, cooldownSec: cooldown};
  }
  function loadAutoCfg(){
    var raw = _safeGet(AUTO_KEY);
    if(!raw) return defaultAutoCfg();
    try{ return normalizeAutoCfg(typeof raw === "string" ? JSON.parse(raw) : raw); }
    catch(e){ return defaultAutoCfg(); }
  }
  function saveAutoCfg(cfg){
    var out = normalizeAutoCfg(cfg);
    _safeSet(AUTO_KEY, JSON.stringify(out));
    return out;
  }
  function setEnabled(on){
    var cfg = loadAutoCfg();
    cfg.enabled = !!on;
    return saveAutoCfg(cfg);
  }

  /* ---------- 手动接管锁（按 chat scope 隔离） ---------- */
  function _manualKey(scope){ return MANUAL_PREFIX + _str(scope); }
  function isLocked(scope){
    if(!scope) return false;
    var raw = _safeGet(_manualKey(scope));
    if(!raw) return false;
    try{
      var v = typeof raw === "string" ? JSON.parse(raw) : raw;
      return !!(v && typeof v === "object" && v.locked === true);
    }catch(e){ return false; }
  }
  function lock(scope){
    if(!scope) return false;
    return _safeSet(_manualKey(scope), JSON.stringify({locked:true, at:_now()}));
  }
  function unlock(scope){
    if(!scope) return false;
    return _safeRemove(_manualKey(scope));
  }

  /* ---------- 规范化 / 匹配 / 切换判定 ---------- */
  function normalizeKey(s){
    var x = _str(s);
    try{ if(typeof x.normalize === "function") x = x.normalize("NFKC"); }catch(e){}
    return x.trim().toLowerCase().replace(/[\s\u200b-\u200f\ufeff]+/g, "");
  }
  function _splitArtists(s){
    return _str(s).split(/[\/、,&，,]/).map(normalizeKey).filter(Boolean).sort();
  }
  function _artistOf(item){
    var a = item && (item.artist != null ? item.artist : item.artists);
    if(Array.isArray(a)) return a.map(function(x){ return _str(x); }).join(" / ");
    return _str(a);
  }
  function _artistRank(itemArtist, selArtist, selKey){
    var itemKey = normalizeKey(itemArtist);
    var si = _splitArtists(itemArtist);
    var ss = _splitArtists(selArtist);
    if(!itemKey && !si.length) return 1; /* 候选空歌手：可降级 */
    if(!ss.length) return 0;
    if(itemKey === selKey) return 3;
    if(si.length === ss.length && si.join("|") === ss.join("|")) return 3;
    var allIn = function(a, b){
      for(var i = 0; i < a.length; i++) if(b.indexOf(a[i]) < 0) return false;
      return true;
    };
    if(allIn(ss, si) || allIn(si, ss)) return 2;
    if(itemKey && selKey && (itemKey.indexOf(selKey) >= 0 || selKey.indexOf(itemKey) >= 0)) return 2;
    return 0;
  }
  function matchSelection(items, selection){
    if(!Array.isArray(items) || !selection || typeof selection !== "object") return null;
    var selTitle = normalizeKey(selection.title);
    if(!selTitle) return null;
    var selArtist = _str(selection.artist).trim();
    var selKey = normalizeKey(selArtist);
    var matches = [];
    for(var i = 0; i < items.length; i++){
      var it = items[i];
      if(!it || typeof it !== "object") continue;
      var t = it.title != null ? it.title : it.name;
      if(normalizeKey(t) !== selTitle) continue;
      matches.push(it);
    }
    if(!matches.length) return null;
    if(!selKey){
      /* 无歌手时只接受唯一标题命中；多条同标题不随机挑冷门 */
      return matches.length === 1 ? matches[0] : null;
    }
    var best = null, bestRank = 0;
    for(var j = 0; j < matches.length; j++){
      var rank = _artistRank(_artistOf(matches[j]), selArtist, selKey);
      if(rank > bestRank){ best = matches[j]; bestRank = rank; }
      if(bestRank === 3) break;
    }
    return bestRank > 0 ? best : null;
  }
  function _trackKey(t){
    if(!t || typeof t !== "object") return "";
    var title = normalizeKey(t.title != null ? t.title : t.name);
    if(!title) return "";
    var artist = _artistOf(t);
    var parts = _splitArtists(artist);
    var akey = parts.length ? parts.join("|") : normalizeKey(artist);
    return title + "\u0001" + akey;
  }
  function shouldSwitch(prev, next, opts){
    opts = opts || {};
    if(!next || typeof next !== "object") return false;
    var nextKey = _trackKey(next);
    if(!nextKey) return false;
    var cfg = opts.cfg || loadAutoCfg();
    var enabled = (opts.enabled != null) ? !!opts.enabled : !(cfg && cfg.enabled === false);
    if(!enabled) return false;
    var locked = !!opts.locked || (opts.scope ? isLocked(opts.scope) : false);
    if(locked) return false;
    var prevKey = _trackKey(prev);
    if(!prevKey) return true;
    if(prevKey === nextKey) return false;
    var cooldownSec = (opts.cooldownSec != null) ? Number(opts.cooldownSec)
      : Number(cfg && cfg.cooldownSec);
    if(!isFinite(cooldownSec) || cooldownSec < 0) cooldownSec = DEFAULT_COOLDOWN;
    var now = (opts.now != null) ? Number(opts.now) : _now();
    if(!isFinite(now)) now = _now();
    var lastAt = Number(opts.lastAt);
    if(!isFinite(lastAt) || lastAt < 0) lastAt = 0;
    if(lastAt > 0 && (now - lastAt) < cooldownSec * 1000) return false;
    return true;
  }

  /* ---------- 搜索解析 ---------- */
  function _extractItems(res){
    if(Array.isArray(res)) return res;
    if(res && Array.isArray(res.items)) return res.items;
    if(res && Array.isArray(res.songs)) return res.songs;
    if(res && Array.isArray(res.data)) return res.data;
    if(res && res.data && Array.isArray(res.data.items)) return res.data.items;
    return [];
  }
  function _searchFnOf(opts){
    if(opts && typeof opts.searchFn === "function") return opts.searchFn;
    try{
      var B = (root && root.RP_BGM) || (typeof globalThis !== "undefined" && globalThis.RP_BGM) || null;
      if(B && typeof B.search === "function") return B.search.bind(B);
    }catch(e){}
    try{
      if(typeof RP_BGM !== "undefined" && RP_BGM && typeof RP_BGM.search === "function") return RP_BGM.search;
    }catch(e){}
    return null;
  }
  function _errMsg(e){
    if(!e) return "";
    if(typeof e === "string") return e;
    return _str(e.message || e.error || e.reason || e);
  }
  /* 宽松候选（仅在启用可播性探测/曲名回退时使用）：精确同名优先，其次标题包含关系。
   * 排序：精确 title+artist > 精确 title > 宽松 title（短标题/钢琴纯音乐等版本优先）。 */
  function _rankedCandidates(items, selection){
    if(!Array.isArray(items) || !selection) return [];
    var selTitle = normalizeKey(selection.title);
    if(!selTitle) return [];
    var selArtist = _str(selection.artist).trim();
    var selKey = normalizeKey(selArtist);
    var out = [];
    for(var i = 0; i < items.length; i++){
      var it = items[i];
      if(!it || typeof it !== "object") continue;
      var rawTitle = it.title != null ? it.title : it.name;
      var t = normalizeKey(rawTitle);
      if(!t) continue;
      var exact = (t === selTitle);
      if(!exact){
        /* 只在标题至少 2 字时做包含匹配，避免单字命中无关歌曲；排除明显无关的整句标题 */
        if(selTitle.length < 2) continue;
        if(t.indexOf(selTitle) < 0 && selTitle.indexOf(t) < 0) continue;
        if(t.length > selTitle.length * 3 + 12) continue;
      }
      var rank = 0;
      if(exact){
        if(!selKey) rank = 1;
        else rank = _artistRank(_artistOf(it), selArtist, selKey);
        if(rank > 0) rank += 10; /* 精确标题优先于宽松 */
      } else {
        /* 宽松：标题更短（更接近翻奏/钢琴版）优先，带钢琴/纯音乐/伴奏关键词优先 */
        rank = 1;
        if(/钢琴|纯音乐|伴奏|instrumental|piano/i.test(_str(rawTitle))) rank += 2;
        if(selKey && _artistRank(_artistOf(it), selArtist, selKey) > 0) rank += 1;
      }
      out.push({track:it, exact:exact, rank:rank, order:i});
    }
    out.sort(function(a, b){
      if(b.exact !== a.exact) return a.exact ? -1 : 1;
      if(b.rank !== a.rank) return b.rank - a.rank;
      return a.order - b.order;
    });
    return out;
  }

  async function resolveSelection(selection, opts){
    opts = opts || {};
    var title = selection && typeof selection.title === "string"
      ? _stripCtrl(selection.title).trim().slice(0, MAX_FIELD) : "";
    var artist = selection && typeof selection.artist === "string"
      ? _stripCtrl(selection.artist).trim().slice(0, MAX_FIELD) : "";
    if(!title) return {error:"not-found"};
    if(_hasUrl(title) || _hasUrl(artist) || _hasHtmlTag(title) || _hasHtmlTag(artist))
      return {error:"not-found"};
    var searchFn = _searchFnOf(opts);
    if(!searchFn) return {error:"search-failed", message:"搜索接口不可用"};
    var probeFn = (typeof opts.probeFn === "function") ? opts.probeFn : null;
    var queries = [];
    if(artist) queries.push((title + " " + artist).trim());
    queries.push(title);
    if(opts.allowFallback !== false){
      /* 原曲常因版权/VIP 不可播：用钢琴/纯音乐翻奏兜底；无 probe 时保持旧行为不扩展 */
      if(probeFn){
        queries.push((title + " 钢琴").trim());
        queries.push((title + " 纯音乐").trim());
      }
    }
    var seen = {}, tried = [];
    var maxProbe = 6;
    for(var i = 0; i < queries.length; i++){
      var q = queries[i];
      if(!q || seen[q]) continue;
      seen[q] = 1;
      tried.push(q);
      var raw;
      try{
        raw = await searchFn(q, "song", {limit:30});
      }catch(e){
        return {error:"search-failed", message:_errMsg(e) || "搜索失败"};
      }
      var items = _extractItems(raw);
      if(!probeFn){
        var strict = matchSelection(items, {title:title, artist:artist});
        if(strict) return {track:strict, query:q, tried:tried};
        continue;
      }
      var cands = _rankedCandidates(items, {title:title, artist:artist});
      for(var j = 0; j < cands.length && j < maxProbe; j++){
        var c = cands[j];
        var playable = false;
        try{ playable = !!(await probeFn(c.track)); }catch(e){ playable = false; }
        if(playable) return {track:c.track, query:q, tried:tried, fallback:!c.exact || (artist && _artistRank(_artistOf(c.track), artist, normalizeKey(artist)) === 0)};
      }
    }
    return {error:"not-found", tried:tried};
  }

  /* 场景/正文 → 兜底搜索词（模型漏输出隐藏块、或还没有任何音乐时使用；不是每轮都切歌）。 */
  function inferMoodQuery(text){
    var s = _str(text);
    if(/(雨|下雨|细雨|雨夜|雨声)/i.test(s)) return "雨夜 钢琴 纯音乐";
    if(/(早餐|清晨|早晨|豆浆|油条|阳光|天亮|晨光)/i.test(s)) return "清晨 轻音乐 吉他";
    if(/(照片|回忆|从前|过去|旧事|小时候|泛黄)/i.test(s)) return "回忆 钢琴 纯音乐";
    if(/(紧张|危险|追|逃|血|刀|枪|警报)/i.test(s)) return "悬疑 氛围 配乐";
    if(/(哭|难过|低落|沉下|孤独|委屈|悲伤)/i.test(s)) return "治愈 钢琴 纯音乐";
    if(/(夜晚|深夜|月光|路灯|星空|天台)/i.test(s)) return "夜晚 钢琴 纯音乐";
    if(/(喜|笑|开心|轻松|甜|温暖|日光)/i.test(s)) return "温馨 轻音乐 吉他";
    return "轻音乐 纯音乐 舒缓";
  }

  async function resolveMood(text, opts){
    opts = opts || {};
    var q = opts.query ? _str(opts.query) : inferMoodQuery(text);
    var searchFn = _searchFnOf(opts);
    if(!searchFn) return {error:"search-failed", message:"搜索接口不可用"};
    var probeFn = (typeof opts.probeFn === "function") ? opts.probeFn : null;
    var raw;
    try{ raw = await searchFn(q, "song", {limit:20}); }
    catch(e){ return {error:"search-failed", message:_errMsg(e) || "搜索失败"}; }
    var items = _extractItems(raw);
    if(!probeFn) return items.length ? {track:items[0], query:q, mode:"mood"} : {error:"not-found", query:q};
    for(var i = 0; i < items.length && i < 8; i++){
      var it = items[i];
      if(!it || typeof it !== "object") continue;
      var ok = false;
      try{ ok = !!(await probeFn(it)); }catch(e){ ok = false; }
      if(ok) return {track:it, query:q, mode:"mood"};
    }
    return {error:"not-found", query:q};
  }

  return {
    AUTO_KEY: AUTO_KEY,
    MANUAL_PREFIX: MANUAL_PREFIX,
    CHOICE_PREFIX: CHOICE_PREFIX,
    STATE_KEY: STATE_KEY,
    DEFAULT_COOLDOWN: DEFAULT_COOLDOWN,
    MAX_FIELD: MAX_FIELD,
    PROMPT_MAX: PROMPT_MAX,
    normalizeKey: normalizeKey,
    buildPrompt: buildPrompt,
    promptFor: promptFor,
    parseBlock: parseBlock,
    stripBlock: stripBlock,
    defaultAutoCfg: defaultAutoCfg,
    normalizeAutoCfg: normalizeAutoCfg,
    loadAutoCfg: loadAutoCfg,
    saveAutoCfg: saveAutoCfg,
    setEnabled: setEnabled,
    lock: lock,
    unlock: unlock,
    isLocked: isLocked,
    shouldSwitch: shouldSwitch,
    matchSelection: matchSelection,
    resolveSelection: resolveSelection,
    inferMoodQuery: inferMoodQuery,
    resolveMood: resolveMood
  };
});
