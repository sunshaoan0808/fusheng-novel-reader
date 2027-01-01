/* RP_POINTS — 「点 · 每日日程」纯模块（无依赖、无 DOM、无网络、无定时器）。
 * 数据模型（每聊一份，存储键 nd_rp_points_v1::<runId>::<name>）：
 *   {version:1, currentIndex:0..7, days:[{id,label,offset,weather,temp,locked,
 *      points:[{slot:"morning"|"afternoon"|"evening",title,text,
 *               kind:"main"|"hidden"|"bond",adult:boolean,ticketId:string}]}], updatedAt}
 * Day1–3 + Future 5 = 8 天：offset 0..7，label 依次为
 *   今天 / 明天 / 后天 / 4天后 / 5天后 / 6天后 / 7天后 / 8天后。
 * 可解析文本格式（<point_widget> 伪 XML）：
 *   <point_widget version="1" updatedAt="...">
 *     <day id="d1" offset="0" label="今天" weather="晴" temp="22℃" locked="false">
 *       <point slot="morning" kind="main" adult="false" ticketId="">
 *         <title>标题</title><text>正文</text>
 *       </point>
 *       ... afternoon / evening ...
 *     </day>
 *     ... 共 8 天 ...
 *   </point_widget>
 * 文本内的 & < > " ' 会做 XML 转义；解析时对坏行、缺段、未知字段容错，
 * 缺失的槽位保留空占位，不抛异常。
 * 成人票联动仅做 adult/ticketId 布尔与票号标记（只读 RP_ADULT），不保存或生成任何露骨内容；
 * 仅限成年人且双方自愿，以暗示/留白为主。
 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(typeof window !== "undefined") window.RP_POINTS = api;
  if(root) root.RP_POINTS = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function(root){
  "use strict";
  var PREFIX = "nd_rp_points_v1::";
  var VERSION = 1;
  var DAY_COUNT = 8;
  var SLOTS = ["morning", "afternoon", "evening"];
  var KINDS = ["main", "hidden", "bond"];
  var LABELS = ["今天", "明天", "后天", "4天后", "5天后", "6天后", "7天后", "8天后"];
  var SLOT_LABELS = { morning: "上午", afternoon: "下午", evening: "晚上" };
  var KIND_LABELS = { main: "主线", hidden: "暗线", bond: "羁绊" };
  var MAX_TITLE = 80;
  var MAX_TEXT = 500;
  var MAX_INJECT_POINTS = 5;

  function _str(v){ return v == null ? "" : String(v); }
  function _trim(v){ return _str(v).trim(); }
  function _hasOwn(o, k){ return Object.prototype.hasOwnProperty.call(o, k); }
  function _chars(s){
    s = _str(s);
    return Array.from ? Array.from(s) : s.split("");
  }
  function _clip(s, max){
    s = _str(s);
    if(!isFinite(max) || max <= 0) return "";
    var cs = _chars(s);
    if(cs.length <= max) return s;
    if(max === 1) return "…";
    return cs.slice(0, max - 1).join("") + "…";
  }
  function _clone(v){
    try{ return v == null ? v : JSON.parse(JSON.stringify(v)); }
    catch(e){ return v; }
  }
  function _nowIso(){
    try{ return new Date().toISOString(); }catch(e){ return ""; }
  }
  function _bool(v){
    if(typeof v === "boolean") return v;
    if(v == null) return false;
    if(typeof v === "number") return v !== 0;
    var s = _trim(v).toLowerCase();
    return s === "true" || s === "1" || s === "yes" || s === "是" || s === "on";
  }
  function _esc(s){
    return _str(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function _unesc(s){
    return _str(s)
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, "\"")
      .replace(/&gt;/g, ">")
      .replace(/&lt;/g, "<")
      .replace(/&amp;/g, "&");
  }
  function _labelForOffset(offset){
    offset = parseInt(offset, 10);
    if(!isFinite(offset) || offset < 0) offset = 0;
    if(offset >= DAY_COUNT) offset = DAY_COUNT - 1;
    return LABELS[offset];
  }
  function _idForOffset(offset){
    return "d" + (offset + 1);
  }
  function _clampIndex(v){
    var n = parseInt(v, 10);
    if(!isFinite(n)) return 0;
    if(n < 0) return 0;
    if(n >= DAY_COUNT) return DAY_COUNT - 1;
    return n;
  }
  function _slotIndex(slot){
    slot = _trim(slot).toLowerCase();
    for(var i = 0; i < SLOTS.length; i++) if(SLOTS[i] === slot) return i;
    return -1;
  }
  function _normKind(kind){
    kind = _trim(kind).toLowerCase();
    return KINDS.indexOf(kind) >= 0 ? kind : "main";
  }

  /* ---------- 存储 ---------- */
  function scopeKey(runId, name){
    return PREFIX + _str(runId) + "::" + _str(name);
  }
  function _ls(){
    try{ return (root && root.localStorage) || (typeof localStorage !== "undefined" ? localStorage : null); }
    catch(e){ return null; }
  }
  function emptyState(){
    return { version: VERSION, currentIndex: 0, days: [], updatedAt: "" };
  }

  /* ---------- 基础构造与归一化 ---------- */
  function blankPoint(slot){
    return {
      slot: slot,
      title: "",
      text: "",
      kind: "main",
      adult: false,
      ticketId: ""
    };
  }
  function blankDay(offset){
    offset = parseInt(offset, 10);
    if(!isFinite(offset) || offset < 0) offset = 0;
    if(offset >= DAY_COUNT) offset = DAY_COUNT - 1;
    var points = [];
    for(var i = 0; i < SLOTS.length; i++) points.push(blankPoint(SLOTS[i]));
    return {
      id: _idForOffset(offset),
      label: _labelForOffset(offset),
      offset: offset,
      weather: "",
      temp: "",
      locked: false,
      points: points
    };
  }
  function createEmptySchedule(){
    var days = [];
    for(var i = 0; i < DAY_COUNT; i++) days.push(blankDay(i));
    return { version: VERSION, currentIndex: 0, days: days, updatedAt: "" };
  }
  function normalizePoint(raw, fallbackSlot){
    var src = (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
    var slot = _trim(src.slot).toLowerCase();
    if(_slotIndex(slot) < 0) slot = _slotIndex(fallbackSlot) >= 0 ? _trim(fallbackSlot).toLowerCase() : "morning";
    return {
      slot: slot,
      title: _clip(_trim(src.title), MAX_TITLE),
      text: _clip(_trim(src.text), MAX_TEXT),
      kind: _normKind(src.kind),
      adult: _bool(src.adult),
      ticketId: _trim(src.ticketId)
    };
  }
  function normalizeDay(raw, index){
    var src = (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
    var offset = parseInt(src.offset, 10);
    if(!isFinite(offset) || offset < 0 || offset >= DAY_COUNT){
      offset = (typeof index === "number" && isFinite(index)) ? Math.floor(index) : 0;
    }
    if(offset < 0) offset = 0;
    if(offset >= DAY_COUNT) offset = DAY_COUNT - 1;
    var day = blankDay(offset);
    day.weather = _clip(_trim(src.weather), 40);
    day.temp = _clip(_trim(src.temp), 40);
    day.locked = _bool(src.locked);
    var rawPoints = Array.isArray(src.points) ? src.points : [];
    for(var i = 0; i < rawPoints.length; i++){
      var rp = rawPoints[i];
      if(!rp || typeof rp !== "object" || Array.isArray(rp)) continue;
      var fallback = SLOTS[i % SLOTS.length];
      var p = normalizePoint(rp, fallback);
      var si = _slotIndex(p.slot);
      if(si >= 0) day.points[si] = p;
    }
    return day;
  }
  function normalizeSchedule(raw){
    var out = createEmptySchedule();
    var src = (raw && typeof raw === "object") ? raw : null;
    var rawDays = null;
    if(Array.isArray(raw)) rawDays = raw;
    else if(src && Array.isArray(src.days)) rawDays = src.days;
    if(rawDays){
      for(var i = 0; i < rawDays.length; i++){
        var rd = rawDays[i];
        if(!rd || typeof rd !== "object" || Array.isArray(rd)) continue;
        var offset = parseInt(rd.offset, 10);
        if(!isFinite(offset) || offset < 0 || offset >= DAY_COUNT){
          offset = i < DAY_COUNT ? i : -1;
        }
        if(offset < 0) continue;
        var nd = normalizeDay(rd, offset);
        // 显式 offset 优先；保留为空白占位时仍以偏移定位
        nd.offset = offset;
        nd.id = _idForOffset(offset);
        nd.label = _labelForOffset(offset);
        out.days[offset] = nd;
      }
    }
    out.updatedAt = (src && typeof src.updatedAt === "string") ? src.updatedAt : "";
    if(src && !Array.isArray(src) && _hasOwn(src, "currentIndex")){
      out.currentIndex = _clampIndex(src.currentIndex);
    }
    return out;
  }
  function normalizeState(raw){
    if(!raw || typeof raw !== "object" || Array.isArray(raw)) return emptyState();
    if(!Array.isArray(raw.days) || raw.days.length === 0){
      var em = emptyState();
      if(_hasOwn(raw, "currentIndex")) em.currentIndex = _clampIndex(raw.currentIndex);
      return em;
    }
    var out = normalizeSchedule(raw);
    out.updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : "";
    out.currentIndex = _clampIndex(out.currentIndex);
    return out;
  }
  function load(scope){
    try{
      var ls = _ls();
      var raw = ls ? ls.getItem(scope) : null;
      if(!raw) return emptyState();
      var v = JSON.parse(raw);
      return normalizeState(v);
    }catch(e){ return emptyState(); }
  }
  function save(scope, state){
    var out;
    if(state && typeof state === "object" && !Array.isArray(state) &&
       Array.isArray(state.days) && state.days.length === 0){
      out = emptyState();
      if(_hasOwn(state, "currentIndex")) out.currentIndex = _clampIndex(state.currentIndex);
    }else{
      out = normalizeState(state);
      if(out.days.length) out.updatedAt = _nowIso();
    }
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

  /* ---------- 生成 prompt ---------- */
  function _cardBrief(card){
    if(card == null) return "";
    if(typeof card === "string") return _clip(_trim(card), 800);
    if(typeof card !== "object") return _clip(_trim(card), 800);
    var keys = ["name", "charName", "title", "identity", "persona", "description",
      "setting", "background", "world", "traits", "scenario"];
    var parts = [];
    for(var i = 0; i < keys.length; i++){
      var k = keys[i];
      if(!_hasOwn(card, k)) continue;
      var v = card[k];
      if(v == null || v === "") continue;
      var s;
      if(typeof v === "string" || typeof v === "number" || typeof v === "boolean") s = _str(v);
      else {
        try{ s = JSON.stringify(v); }catch(e){ s = ""; }
      }
      s = _trim(s);
      if(s) parts.push(s);
    }
    if(!parts.length){
      try{ parts.push(JSON.stringify(card)); }catch(e){}
    }
    return _clip(parts.join("\n"), 800);
  }
  function buildGenerationPrompt(card, recentText, opts){
    var o = (opts && typeof opts === "object") ? opts : {};
    var todayLabel = _trim(o.todayLabel);
    if(!todayLabel) todayLabel = "今天";
    var recent = "";
    if(Array.isArray(recentText)) recent = recentText.map(_str).join("\n");
    else recent = _str(recentText);
    recent = _clip(_trim(recent), 1200);
    var cardBrief = _cardBrief(card);
    var lines = [
      "你是角色扮演的日程策划。请依据角色设定、最近剧情与当前日期，为这段对话生成 8 天的「点 · 每日日程」。",
      "",
      "【角色设定】",
      cardBrief || "（未提供角色卡，请按最近剧情中的人物关系与场景保持一致性）",
      "",
      "【最近剧情】",
      recent || "（暂无最近正文，请按角色设定安排自然、有生活感的日常）",
      "",
      "【输出格式】只输出一个 <point_widget> 块，不要输出解释、Markdown 代码块或其它内容。伪 XML 格式如下（属性用双引号；文本中的 & < > \" ' 请做 XML 转义）：",
      "<point_widget version=\"1\" updatedAt=\"\">",
      "  <day id=\"d1\" offset=\"0\" label=\"" + todayLabel + "\" weather=\"晴\" temp=\"22℃\" locked=\"false\">",
      "    <point slot=\"morning\" kind=\"main\" adult=\"false\" ticketId=\"\">",
      "      <title>简短标题</title>",
      "      <text>一到两句具体安排，有生活感与画面感</text>",
      "    </point>",
      "    <point slot=\"afternoon\" kind=\"hidden\" adult=\"false\" ticketId=\"\">",
      "      <title>简短标题</title>",
      "      <text>可埋下暗线或伏笔，但不点破</text>",
      "    </point>",
      "    <point slot=\"evening\" kind=\"bond\" adult=\"false\" ticketId=\"\">",
      "      <title>简短标题</title>",
      "      <text>偏向关系与羁绊的小安排</text>",
      "    </point>",
      "  </day>",
      "  <!-- 共 8 天，offset 0..7 -->",
      "</point_widget>",
      "",
      "【硬性要求】",
      "1. 共 8 天，offset 从 0 到 7；label 依次固定为：今天、明天、后天、4天后、5天后、6天后、7天后、8天后（Day1–3 + Future 5）。",
      "2. 每天必须包含 morning、afternoon、evening 三个点，每个点都有 title 与 text。",
      "3. 每个点的 kind 只能是 main、hidden、bond 之一：main=主线/日常，hidden=暗线/伏笔，bond=羁绊/关系。",
      "4. 每天给出 weather（天气，如 晴/多云/小雨）与 temp（温度，如 22℃）。",
      "5. 内容克制、具体、可落地；不替玩家决定行动，不抢主线，不写系统说明。",
      "6. 不写露骨或直白的成人内容；涉及亲密仅限成年人且双方明确自愿，以暗示、情绪张力与留白为主。成人标记只写 adult:true（XML 属性写 adult=\"true\"），ticketId 留空，不写任何露骨内容。"
    ];
    var gate = (o.gate && typeof o.gate === "object") ? o.gate : null;
    if(gate && gate.ok === false){
      lines.push("7. 年龄门控：当前角色未确认已满 18 岁（" + (gate.reason || gate.status || "年龄不明") + "），本轮所有点 adult 必须写 \"false\"、ticketId 留空；不要生成任何成人向标记或内容。");
    }
    if(_trim(o.hint)) lines.push((gate && gate.ok === false ? "8" : "7") + ". 补充偏好：" + _clip(_trim(o.hint), 300));
    return lines.join("\n");
  }

  /* ---------- 解析与序列化 ---------- */
  function _parseAttrs(s){
    var out = {};
    var re = /([A-Za-z_][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
    var m;
    while((m = re.exec(_str(s)))){
      var v = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]);
      out[m[1].toLowerCase()] = _unesc(v);
    }
    return out;
  }
  function _childTag(inner, tag){
    var re = new RegExp("<" + tag + "\\b[^>]*>([\\s\\S]*?)<\\/" + tag + ">", "i");
    var m = re.exec(_str(inner));
    if(!m) return null;
    return _unesc(m[1]).trim();
  }
  function parseSchedule(raw, baseState){
    var out = createEmptySchedule();
    if(raw && typeof raw === "object" && !Array.isArray(raw)){
      if(Array.isArray(raw.days)){
        var norm = normalizeSchedule(raw);
        if(!_hasOwn(raw, "currentIndex") && baseState && typeof baseState === "object" &&
           _hasOwn(baseState, "currentIndex")){
          norm.currentIndex = _clampIndex(baseState.currentIndex);
        }
        return mergeSchedule(baseState, norm);
      }
      return out;
    }
    var text = _str(raw);
    if(!text.trim()) return out;
    var currentFromText = null;
    try{
      var widgetMatch = /<point_widget\b([^>]*)>/i.exec(text);
      if(widgetMatch){
        var wAttrs = _parseAttrs(widgetMatch[1]);
        if(wAttrs.updatedat) out.updatedAt = wAttrs.updatedat;
        if(wAttrs.currentindex !== undefined) currentFromText = _clampIndex(wAttrs.currentindex);
      }
      var dayRe = /<day\b([^>]*?)(\/?)>/gi;
      var dayMatches = [];
      var dm;
      while((dm = dayRe.exec(text))){
        dayMatches.push({
          attrs: _parseAttrs(dm[1]),
          start: dm.index,
          openEnd: dayRe.lastIndex,
          selfClose: !!dm[2]
        });
      }
      var seenOffsets = {};
      var order = 0;
      for(var i = 0; i < dayMatches.length; i++){
        var dayInfo = dayMatches[i];
        var chunkEnd = dayInfo.selfClose ? dayInfo.openEnd :
          (i + 1 < dayMatches.length ? dayMatches[i + 1].start : text.length);
        var chunk = dayInfo.selfClose ? "" : text.slice(dayInfo.openEnd, chunkEnd);
        var offset = parseInt(dayInfo.attrs.offset, 10);
        if(!isFinite(offset) || offset < 0 || offset >= DAY_COUNT){
          offset = order < DAY_COUNT ? order : -1;
        }
        order++;
        if(offset < 0) continue;
        var day = out.days[offset];
        if(!day) continue;
        // 同偏移重复出现时保留首次已解析内容，只补充空字段
        var w = dayInfo.attrs.weather;
        if(w === undefined) w = _childTag(chunk, "weather");
        if(w != null && (w !== "" || !day.weather)) day.weather = _clip(_trim(w), 40);
        var t = dayInfo.attrs.temp;
        if(t === undefined) t = _childTag(chunk, "temp");
        if(t != null && (t !== "" || !day.temp)) day.temp = _clip(_trim(t), 40);
        if(dayInfo.attrs.locked !== undefined) day.locked = _bool(dayInfo.attrs.locked);
        else if(!seenOffsets[offset]){
          var lk = _childTag(chunk, "locked");
          if(lk !== null) day.locked = _bool(lk);
        }
        seenOffsets[offset] = true;

        var pointRe = /<point\b([^>]*?)(\/?)>/gi;
        var pointMatches = [];
        var pm;
        while((pm = pointRe.exec(chunk))){
          pointMatches.push({
            attrs: _parseAttrs(pm[1]),
            start: pm.index,
            openEnd: pointRe.lastIndex,
            selfClose: !!pm[2]
          });
        }
        for(var j = 0; j < pointMatches.length; j++){
          var pi = pointMatches[j];
          var pAttrs = pi.attrs;
          var slot = _trim(pAttrs.slot).toLowerCase();
          var si = _slotIndex(slot);
          if(si < 0) continue; // 坏行：跳过该点，保留其它好段
          var pEnd = pi.selfClose ? pi.openEnd :
            (j + 1 < pointMatches.length ? pointMatches[j + 1].start : chunk.length);
          var inner = pi.selfClose ? "" : chunk.slice(pi.openEnd, pEnd);
          var title = _childTag(inner, "title");
          if(title == null) title = pAttrs.title != null ? pAttrs.title : "";
          var body = _childTag(inner, "text");
          if(body == null) body = pAttrs.text != null ? pAttrs.text : "";
          var kind = pAttrs.kind != null ? pAttrs.kind : pAttrs.type;
          var p = normalizePoint({
            slot: slot,
            title: title,
            text: body,
            kind: kind,
            adult: pAttrs.adult,
            ticketId: pAttrs.ticketid != null ? pAttrs.ticketid : pAttrs.ticket_id
          }, slot);
          if(si >= 0){
            // 已有同槽内容时不覆盖非空内容
            var old = day.points[si];
            if(!old || (!old.title && !old.text) || p.title || p.text) day.points[si] = p;
          }
        }
      }
    }catch(e){
      // 容错：保留已解析的好段
    }
    if(!out.updatedAt) out.updatedAt = _nowIso();
    if(currentFromText !== null) out.currentIndex = currentFromText;
    else if(baseState && typeof baseState === "object" && _hasOwn(baseState, "currentIndex")){
      out.currentIndex = _clampIndex(baseState.currentIndex);
    }
    return mergeSchedule(baseState, out);
  }

  function serializeSchedule(state){
    var s = normalizeSchedule(state);
    var lines = [];
    lines.push("<point_widget version=\"" + VERSION + "\" currentIndex=\"" + s.currentIndex +
      "\" updatedAt=\"" + _esc(s.updatedAt) + "\">");
    for(var i = 0; i < s.days.length; i++){
      var d = s.days[i];
      lines.push("  <day id=\"" + _esc(d.id) + "\" offset=\"" + d.offset +
        "\" label=\"" + _esc(d.label) + "\" weather=\"" + _esc(d.weather) +
        "\" temp=\"" + _esc(d.temp) + "\" locked=\"" + (d.locked ? "true" : "false") + "\">");
      for(var j = 0; j < d.points.length; j++){
        var p = d.points[j];
        lines.push("    <point slot=\"" + _esc(p.slot) + "\" kind=\"" + _esc(p.kind) +
          "\" adult=\"" + (p.adult ? "true" : "false") + "\" ticketId=\"" + _esc(p.ticketId) + "\">");
        lines.push("      <title>" + _esc(p.title) + "</title>");
        lines.push("      <text>" + _esc(p.text) + "</text>");
        lines.push("    </point>");
      }
      lines.push("  </day>");
    }
    lines.push("</point_widget>");
    return lines.join("\n");
  }

  /* ---------- 锁点 / 合并（纯函数，不写 localStorage） ---------- */
  function _cloneStateForEdit(state){
    if(!state || typeof state !== "object" || Array.isArray(state)) return emptyState();
    var out = _clone(state);
    if(!Array.isArray(out.days)) out.days = [];
    if(!out.version) out.version = VERSION;
    if(typeof out.updatedAt !== "string") out.updatedAt = "";
    return out;
  }
  function _findDayIndex(days, dayId){
    if(!Array.isArray(days)) return -1;
    var key = _str(dayId);
    for(var i = 0; i < days.length; i++){
      var d = days[i];
      if(!d || typeof d !== "object") continue;
      if(_str(d.id) === key || _str(d.label) === key) return i;
      if(/^\d+$/.test(key) && parseInt(key, 10) === d.offset) return i;
    }
    return -1;
  }
  function lockDay(state, dayId){
    var out = _cloneStateForEdit(state);
    var idx = _findDayIndex(out.days, dayId);
    if(idx >= 0){
      out.days[idx].locked = true;
      out.updatedAt = _nowIso();
    }
    return out;
  }
  function unlockDay(state, dayId){
    var out = _cloneStateForEdit(state);
    var idx = _findDayIndex(out.days, dayId);
    if(idx >= 0){
      out.days[idx].locked = false;
      out.updatedAt = _nowIso();
    }
    return out;
  }
  /* ---------- 手动编辑 / 当前天 / 跨天推进（全部纯函数，输入 state 不被修改） ----------
   * 约定：非法参数、找不到 dayId、锁定天拒绝修改均返回 null（不抛异常，不修改输入）。
   * editPoint 只接受 patch 里的 title/text/kind；adult/ticketId 永远不读不写，
   * 防止手动编辑绕过 markAdultTicket 的成人标记控制。
   */
  function _findPointIndex(day, slotKey){
    if(!day || !Array.isArray(day.points)) return -1;
    for(var i = 0; i < day.points.length; i++){
      var pt = day.points[i];
      if(!pt || typeof pt !== "object") continue;
      if(_trim(pt.slot).toLowerCase() === slotKey) return i;
    }
    return -1;
  }
  function editPoint(state, dayId, slot, patch){
    if(!state || typeof state !== "object" || Array.isArray(state) || !Array.isArray(state.days)) return null;
    if(!patch || typeof patch !== "object" || Array.isArray(patch)) return null;
    var slotKey = _trim(slot).toLowerCase();
    if(_slotIndex(slotKey) < 0) return null;
    var nextPatch = {};
    if(_hasOwn(patch, "title")) nextPatch.title = _clip(_trim(patch.title), MAX_TITLE);
    if(_hasOwn(patch, "text")) nextPatch.text = _clip(_trim(patch.text), MAX_TEXT);
    if(_hasOwn(patch, "kind")){
      var k = _trim(patch.kind).toLowerCase();
      if(KINDS.indexOf(k) < 0) return null;
      nextPatch.kind = k;
    }
    var out = _cloneStateForEdit(state);
    var idx = _findDayIndex(out.days, dayId);
    if(idx < 0) return null;
    var day = out.days[idx];
    if(!day || typeof day !== "object" || day.locked) return null;
    if(!Array.isArray(day.points)) day.points = [];
    var pi = _findPointIndex(day, slotKey);
    if(pi < 0){
      var si = _slotIndex(slotKey);
      while(day.points.length <= si){
        day.points.push(blankPoint(SLOTS[day.points.length] || "morning"));
      }
      if(!day.points[si] || typeof day.points[si] !== "object") day.points[si] = blankPoint(slotKey);
      day.points[si].slot = slotKey;
      pi = si;
    }
    var pt = day.points[pi];
    if(!pt || typeof pt !== "object"){
      pt = blankPoint(slotKey);
      day.points[pi] = pt;
    }
    if(_hasOwn(nextPatch, "title")) pt.title = nextPatch.title;
    if(_hasOwn(nextPatch, "text")) pt.text = nextPatch.text;
    if(_hasOwn(nextPatch, "kind")) pt.kind = nextPatch.kind;
    out.updatedAt = _nowIso();
    return out;
  }
  function editDay(state, dayId, patch){
    if(!state || typeof state !== "object" || Array.isArray(state) || !Array.isArray(state.days)) return null;
    if(!patch || typeof patch !== "object" || Array.isArray(patch)) return null;
    var out = _cloneStateForEdit(state);
    var idx = _findDayIndex(out.days, dayId);
    if(idx < 0) return null;
    var day = out.days[idx];
    if(!day || typeof day !== "object" || day.locked) return null;
    if(_hasOwn(patch, "weather")) day.weather = _clip(_trim(patch.weather), 40);
    if(_hasOwn(patch, "temp")) day.temp = _clip(_trim(patch.temp), 40);
    out.updatedAt = _nowIso();
    return out;
  }
  function currentDay(state){
    if(!state || typeof state !== "object" || Array.isArray(state)) return 0;
    return _clampIndex(state.currentIndex);
  }
  function setCurrentDay(state, index){
    var out = _cloneStateForEdit(state);
    out.currentIndex = _clampIndex(index);
    out.updatedAt = _nowIso();
    return out;
  }
  /* 跨天推进策略：
   * - 推进 n 天（默认 1，负数/非数字按 0，超过 8 截到 8）：
   *   原有 offset >= n 的天整体前移 n 位（新 offset = 旧 offset - n），标签/ID 重排为今天..8天后；
   *   前 n 天中未锁定的天被移除，空出的尾部补新的空白天；
   *   前 n 天中已锁定的天不丢弃，按原顺序顺延到尾部空位（offset 8-n..7），
   *   因此 8 天窗口始终满 8 天；极端情况下（前 n 天全锁定）没有空白新天，
   *   它们会占满尾部空位、整体相当于轮转而非丢天（这是 8 天固定窗口的容量上限）。
   * - currentIndex 同步前移：max(0, 旧 currentIndex - n)。updatedAt 更新。
   */
  function advanceDays(state, n){
    if(!state || typeof state !== "object" || Array.isArray(state) || !Array.isArray(state.days)) return null;
    var step;
    if(n == null) step = 1;
    else {
      step = parseInt(n, 10);
      if(!isFinite(step) || step < 0) step = 0;
      if(step > DAY_COUNT) step = DAY_COUNT;
    }
    var old = normalizeSchedule(state).days;
    var days = [];
    for(var i = 0; i < DAY_COUNT; i++) days.push(blankDay(i));
    for(i = step; i < DAY_COUNT; i++){
      var d = old[i];
      if(!d || typeof d !== "object") continue;
      var copy = _clone(d);
      var target = i - step;
      copy.offset = target;
      copy.id = _idForOffset(target);
      copy.label = _labelForOffset(target);
      copy.locked = !!d.locked;
      days[target] = copy;
    }
    var tail = DAY_COUNT - step;
    for(i = 0; i < step; i++){
      var pd = old[i];
      if(!pd || typeof pd !== "object" || !pd.locked) continue;
      if(tail >= DAY_COUNT) break;
      var rescued = _clone(pd);
      rescued.offset = tail;
      rescued.id = _idForOffset(tail);
      rescued.label = _labelForOffset(tail);
      rescued.locked = true;
      days[tail] = rescued;
      tail++;
    }
    return {
      version: VERSION,
      currentIndex: _clampIndex(currentDay(state) - step),
      days: days,
      updatedAt: _nowIso()
    };
  }
  function mergeSchedule(current, next){
    var out = normalizeSchedule(next);
    out.updatedAt = (next && typeof next === "object" && typeof next.updatedAt === "string" && next.updatedAt)
      ? next.updatedAt : _nowIso();
    if(next && typeof next === "object" && !Array.isArray(next) && _hasOwn(next, "currentIndex")){
      out.currentIndex = _clampIndex(next.currentIndex);
    }else if(current && typeof current === "object" && !Array.isArray(current) && _hasOwn(current, "currentIndex")){
      out.currentIndex = _clampIndex(current.currentIndex);
    }
    var base = (current && typeof current === "object" && Array.isArray(current.days)) ? current : null;
    if(base){
      for(var i = 0; i < base.days.length; i++){
        var bd = base.days[i];
        if(!bd || typeof bd !== "object" || !bd.locked) continue;
        var off = parseInt(bd.offset, 10);
        if(!isFinite(off) || off < 0 || off >= DAY_COUNT) continue;
        var kept = normalizeDay(bd, off);
        kept.locked = true;
        out.days[off] = kept;
      }
    }
    return out;
  }

  /* ---------- 成人票联动（只读 RP_ADULT，仅改 adult/ticketId） ---------- */
  function _adult(){
    try{
      if(root && root.RP_ADULT) return root.RP_ADULT;
      if(typeof window !== "undefined" && window && window.RP_ADULT) return window.RP_ADULT;
      if(typeof globalThis !== "undefined" && globalThis.RP_ADULT) return globalThis.RP_ADULT;
    }catch(e){}
    return null;
  }
  function markAdultTicket(state, mode, gate){
    var out = _cloneStateForEdit(state);
    if(!Array.isArray(out.days)) return out;
    var m = _trim(mode).toLowerCase();
    var plan = null;
    var A = _adult();
    var gated = !!(gate && gate.ok === false);
    if(!gated && m && m !== "off" && A && typeof A.ticketPlan === "function"){
      try{
        /* 真票序取票：按天索引取 RP_ADULT.ticketAt 的同一票；gate 不通过则一律不签发成人票 */
        var p = [];
        for(var ti = 0; ti < DAY_COUNT; ti++){
          var tk = (typeof A.ticketAt === "function") ? A.ticketAt(m, ti, 14) : null;
          if(tk) p.push(tk);
        }
        if(!p.length){ p = A.ticketPlan(m, 14); }
        if(Array.isArray(p) && p.length) plan = p;
      }catch(e){ plan = null; }
    }
    for(var i = 0; i < out.days.length; i++){
      var day = out.days[i];
      if(!day || typeof day !== "object" || !Array.isArray(day.points)) continue;
      for(var j = 0; j < day.points.length; j++){
        var pt = day.points[j];
        if(!pt || typeof pt !== "object") continue;
        pt.adult = false;
        pt.ticketId = "";
      }
      if(plan && i < DAY_COUNT && plan[i] && plan[i].adult){
        var targetSlot = SLOTS[i % SLOTS.length];
        var target = null;
        var fallback = null;
        for(var k = 0; k < day.points.length; k++){
          var cand = day.points[k];
          if(!cand || typeof cand !== "object") continue;
          if(!fallback) fallback = cand;
          if(cand.slot === targetSlot){ target = cand; break; }
        }
        if(!target) target = fallback;
        if(target){
          target.adult = true;
          target.ticketId = _str(plan[i].id) ||
            ("ADULT-TICKET-" + (i < 9 ? "0" : "") + (i + 1));
        }
      }
    }
    return out;
  }

  /* ---------- Prompt 注入摘要 / 统计 ---------- */
  function _resolveStartIndex(days, todayLabel){
    if(todayLabel == null || todayLabel === "") return 0;
    if(typeof todayLabel === "number" && isFinite(todayLabel)){
      var n = Math.floor(todayLabel);
      return (n >= 0 && n < days.length) ? n : 0;
    }
    var key = _trim(todayLabel);
    if(!key) return 0;
    if(/^\d+$/.test(key)){
      var off = parseInt(key, 10);
      if(off >= 0 && off < days.length) return off;
    }
    for(var i = 0; i < days.length; i++){
      var d = days[i];
      if(!d) continue;
      if(d.label === key || d.id === key) return i;
    }
    for(var j = 0; j < LABELS.length; j++){
      if(LABELS[j] === key) return Math.min(j, days.length - 1);
    }
    return 0;
  }
  function _pointHasContent(p){
    return !!(p && ( _trim(p.title) || _trim(p.text) ));
  }
  function promptInjection(state, currentIndex){
    if(!state || typeof state !== "object" || Array.isArray(state) || !Array.isArray(state.days)) return "";
    var days = state.days;
    if(!days.length) return "";
    // 兼容旧签名：传 label/数字时按旧规则解析；不传（或空串）时用 state.currentIndex。
    var start;
    if(currentIndex == null || currentIndex === "") start = currentDay(state);
    else if(typeof currentIndex === "number" ||
            (typeof currentIndex === "string" && /^-?\d+$/.test(_trim(currentIndex)))){
      start = _clampIndex(currentIndex);
    }
    else start = _resolveStartIndex(days, currentIndex);
    if(start < 0) start = 0;
    if(start >= days.length) start = days.length - 1;
    var end = Math.min(days.length - 1, start + 5); // 当前天 + 未来 5 天
    var lines = [];
    var count = 0;
    for(var i = start; i <= end && count < MAX_INJECT_POINTS; i++){
      var d = days[i];
      if(!d || typeof d !== "object") continue;
      var pts = Array.isArray(d.points) ? d.points : [];
      var picked = [];
      for(var j = 0; j < pts.length && count < MAX_INJECT_POINTS; j++){
        var p = pts[j];
        if(!_pointHasContent(p)) continue;
        picked.push(p);
        count++;
      }
      if(!picked.length) continue;
      var wt = [];
      if(_trim(d.weather)) wt.push(_trim(d.weather));
      if(_trim(d.temp)) wt.push(_trim(d.temp));
      var dayTag = _str(d.label || _labelForOffset(d.offset)) +
        (wt.length ? " " + wt.join(" ") : "") +
        (d.locked ? " 锁定" : "");
      for(var q = 0; q < picked.length; q++){
        var pp = picked[q];
        var slotLabel = SLOT_LABELS[pp.slot] || _str(pp.slot);
        var kindLabel = KIND_LABELS[pp.kind] || "主线";
        var title = _trim(pp.title);
        var body = _clip(_trim(pp.text), 90);
        var textLine = title && body ? (title + "：" + body) : (title || body);
        var adultTag = (pp.adult === true) ? (" · 成人票" + (_trim(pp.ticketId) ? " " + _trim(pp.ticketId) : "")) : "";
        lines.push("- [" + dayTag + "·" + slotLabel + "·" + kindLabel + adultTag + "] " + textLine);
      }
    }
    if(!lines.length) return "";
    return ["【点 · 每日日程】"].concat(lines).join("\n");
  }
  function summary(state){
    var days = 0, points = 0, adultPoints = 0, locked = 0;
    if(state && typeof state === "object" && Array.isArray(state.days)){
      days = state.days.length;
      for(var i = 0; i < state.days.length; i++){
        var d = state.days[i];
        if(!d || typeof d !== "object") continue;
        if(d.locked) locked++;
        var pts = Array.isArray(d.points) ? d.points : [];
        for(var j = 0; j < pts.length; j++){
          var p = pts[j];
          if(!_pointHasContent(p)) continue;
          points++;
          if(p.adult) adultPoints++;
        }
      }
    }
    var text = "";
    if(days > 0){
      text = "每日日程：" + days + " 天 · " + points + " 点 · 成人票 " +
        adultPoints + " · 锁定 " + locked;
    }
    return {
      days: days,
      points: points,
      adultPoints: adultPoints,
      locked: locked,
      currentIndex: currentDay(state),
      text: text
    };
  }

  var api = {
    PREFIX: PREFIX,
    VERSION: VERSION,
    DAY_COUNT: DAY_COUNT,
    SLOTS: SLOTS,
    KINDS: KINDS,
    LABELS: LABELS,
    scopeKey: scopeKey,
    emptyState: emptyState,
    createEmptySchedule: createEmptySchedule,
    blankDay: blankDay,
    blankPoint: blankPoint,
    normalizePoint: normalizePoint,
    normalizeDay: normalizeDay,
    normalizeSchedule: normalizeSchedule,
    normalizeState: normalizeState,
    load: load,
    save: save,
    clear: clear,
    buildGenerationPrompt: buildGenerationPrompt,
    parseSchedule: parseSchedule,
    serializeSchedule: serializeSchedule,
    lockDay: lockDay,
    unlockDay: unlockDay,
    editPoint: editPoint,
    editDay: editDay,
    setCurrentDay: setCurrentDay,
    currentDay: currentDay,
    advanceDays: advanceDays,
    mergeSchedule: mergeSchedule,
    markAdultTicket: markAdultTicket,
    promptInjection: promptInjection,
    summary: summary
  };
  return api;
});
