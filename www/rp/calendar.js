/* RP_CALENDAR — 轴/历法/日期锚（纯函数模块，无 DOM/网络/定时器依赖）。
 * 默认公历式 12 个月 / 365 天；历法不处理闰年（二月固定 28 天，可被自定义月长覆盖）。
 * 日期统一为 {year, month, day}，month 从 1 开始，对应 months[month-1]。
 * 存储：localStorage nd_rp_calendar_v1::<runId>::<name>。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(root) root.RP_CALENDAR = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";
  var PREFIX = "nd_rp_calendar_v1::";
  var DEFAULT_MONTHS = [
    {name: "一月", days: 31}, {name: "二月", days: 28}, {name: "三月", days: 31},
    {name: "四月", days: 30}, {name: "五月", days: 31}, {name: "六月", days: 30},
    {name: "七月", days: 31}, {name: "八月", days: 31}, {name: "九月", days: 30},
    {name: "十月", days: 31}, {name: "十一月", days: 30}, {name: "十二月", days: 31}
  ];
  var ALMANAC_TYPES = {festival: true, birthday: true, anniversary: true, custom: true};
  var WEEKDAY_NAMES = ["日", "一", "二", "三", "四", "五", "六"];
  var CN_DIGITS = "零一二三四五六七八九";

  function _cloneMonths(){
    var out = [];
    for(var i = 0; i < DEFAULT_MONTHS.length; i++) out.push({name: DEFAULT_MONTHS[i].name, days: DEFAULT_MONTHS[i].days});
    return out;
  }
  function defaultCalendar(){
    return {era: "", style: "numeric", months: _cloneMonths(), yearStart: 1};
  }
  function _strictInt(v){
    if(typeof v === "number"){
      if(isFinite(v) && Math.floor(v) === v) return v;
      return null;
    }
    if(typeof v === "string"){
      var s = v.trim();
      if(/^-?\d+$/.test(s)) return parseInt(s, 10);
    }
    return null;
  }
  function normalizeCalendar(c){
    var src = (c && typeof c === "object" && !Array.isArray(c)) ? c : {};
    var base = defaultCalendar();
    var era = src.era == null ? "" : String(src.era);
    var style = src.style === "classical" ? "classical" : "numeric";
    var yearStart = _strictInt(src.yearStart);
    if(!(yearStart >= 1)) yearStart = 1;
    var months = [];
    if(Array.isArray(src.months) && src.months.length){
      for(var i = 0; i < src.months.length; i++){
        var m = src.months[i], name = "", days = null;
        if(m && typeof m === "object"){
          if(typeof m.name === "string" && m.name.trim()) name = m.name.trim();
          days = _strictInt(m.days);
        } else if(typeof m === "string" && m.trim()){
          name = m.trim();
        }
        if(!name) name = i < base.months.length ? base.months[i].name : (i + 1) + "月";
        if(!(days > 0)) days = i < base.months.length ? base.months[i].days : 30;
        months.push({name: name, days: days});
      }
    } else {
      months = base.months;
    }
    return {era: era, style: style, months: months, yearStart: yearStart};
  }
  function _daysInYear(cal){
    var total = 0;
    for(var i = 0; i < cal.months.length; i++) total += cal.months[i].days;
    return total;
  }
  function isValidDate(cal, date){
    var c = normalizeCalendar(cal);
    if(!date || typeof date !== "object") return false;
    var y = _strictInt(date.year), m = _strictInt(date.month), d = _strictInt(date.day);
    if(!(y >= 1) || !(m >= 1) || m > c.months.length || !(d >= 1)) return false;
    return d <= c.months[m - 1].days;
  }
  function _cnNumber(n){
    n = _strictInt(n);
    if(n == null || n < 0) return "";
    if(n === 0) return "零";
    if(n > 9999) return String(n);
    var str = String(n), out = "", zero = false, len = str.length;
    for(var i = 0; i < len; i++){
      var digit = parseInt(str.charAt(i), 10);
      var pos = len - 1 - i;
      var unit = ["", "十", "百", "千"][pos];
      if(digit === 0){
        zero = true;
      } else {
        if(zero && out) out += "零";
        zero = false;
        if(digit === 1 && pos === 1 && !out) out += "十";
        else out += CN_DIGITS.charAt(digit) + unit;
      }
    }
    return out;
  }
  function formatDate(cal, date, opts){
    var c = normalizeCalendar(cal);
    if(!isValidDate(c, date)) return "";
    var o = (typeof opts === "string") ? {style: opts} : (opts || {});
    var style = o.style || c.style || "numeric";
    var y = _strictInt(date.year), m = _strictInt(date.month), d = _strictInt(date.day);
    var monthName = c.months[m - 1].name;
    if(style === "classical"){
      var useCn = o.chinese !== false && o.numerals !== "arabic";
      var yTxt = useCn ? _cnNumber(y) : String(y);
      var dTxt = useCn ? _cnNumber(d) : String(d);
      var era = "";
      if(o.era !== false){
        if(typeof o.era === "string") era = o.era;
        else if(o.eraLabel != null) era = String(o.eraLabel);
        else era = c.era || "";
      }
      return era + yTxt + "年" + monthName + dTxt + "日";
    }
    return String(y) + "年" + m + "月" + d + "日";
  }
  function parseDateString(cal, str, fallbackYear){
    var c = normalizeCalendar(cal);
    var s = String(str == null ? "" : str).trim();
    if(!s) return null;
    var m = s.match(/^(\d{1,4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if(!m) m = s.match(/^(\d{1,4})年(\d{1,2})月(\d{1,2})日$/);
    if(m){
      var d1 = {year: parseInt(m[1], 10), month: parseInt(m[2], 10), day: parseInt(m[3], 10)};
      return isValidDate(c, d1) ? d1 : null;
    }
    var md = s.match(/^(\d{1,2})月(\d{1,2})日$/);
    if(!md) return null;
    var fy = (fallbackYear == null) ? new Date().getUTCFullYear() : _strictInt(fallbackYear);
    if(!(fy >= 1)) return null;
    var d2 = {year: fy, month: parseInt(md[1], 10), day: parseInt(md[2], 10)};
    return isValidDate(c, d2) ? d2 : null;
  }
  function _serialDay(cal, date){
    var y = _strictInt(date.year), m = _strictInt(date.month), d = _strictInt(date.day);
    var total = 0;
    for(var i = 0; i < m - 1; i++) total += cal.months[i].days;
    return (y - 1) * _daysInYear(cal) + total + (d - 1);
  }
  function addDays(cal, date, n){
    var c = normalizeCalendar(cal);
    if(!isValidDate(c, date)) return null;
    var step = Number(n);
    if(!isFinite(step)) step = 0;
    step = step < 0 ? Math.ceil(step) : Math.floor(step);
    var yearDays = _daysInYear(c);
    var total = _serialDay(c, date) + step;
    var yIndex = Math.floor(total / yearDays);
    var rem = total - yIndex * yearDays;
    var month = 1;
    while(month < c.months.length && rem >= c.months[month - 1].days){
      rem -= c.months[month - 1].days;
      month++;
    }
    return {year: yIndex + 1, month: month, day: rem + 1};
  }
  function diffDays(cal, a, b){
    var c = normalizeCalendar(cal);
    if(!isValidDate(c, a) || !isValidDate(c, b)) return 0;
    return _serialDay(c, b) - _serialDay(c, a);
  }
  function compareDays(a, b){
    if(!a || !b) return 0;
    var ay = _strictInt(a.year), by = _strictInt(b.year);
    if(ay !== by) return ay < by ? -1 : 1;
    var am = _strictInt(a.month), bm = _strictInt(b.month);
    if(am !== bm) return am < bm ? -1 : 1;
    var ad = _strictInt(a.day), bd = _strictInt(b.day);
    if(ad !== bd) return ad < bd ? -1 : 1;
    return 0;
  }
  function weekday(date){
    if(!date || typeof date !== "object") return -1;
    var y = _strictInt(date.year), m = _strictInt(date.month), d = _strictInt(date.day);
    if(!(y >= 1) || !(m >= 1) || !(d >= 1)) return -1;
    var dt = new Date(0);
    dt.setUTCHours(0, 0, 0, 0);
    dt.setUTCFullYear(y, m - 1, d);
    return dt.getUTCDay();
  }

  /* ---------- 卡片解析 ---------- */
  function _cleanLine(line){
    var s = String(line == null ? "" : line).replace(/\r/g, "").trim();
    if(!s) return "";
    if(/^```/.test(s)) return "";
    s = s.replace(/^>\s?/, "");
    s = s.replace(/^#{1,6}\s*/, "");
    s = s.replace(/^(?:[-*+•]\s+|\d+[.、)]\s+)/, "");
    s = s.replace(/\*\*|__|`/g, "");
    s = s.replace(/｜/g, "|").trim();
    return s;
  }
  function _extractWidget(raw, name){
    var text = String(raw == null ? "" : raw);
    var closed = new RegExp("<" + name + "[^>]*>([\\s\\S]*?)<\\/" + name + ">", "i");
    var m = text.match(closed);
    if(m) return m[1];
    var open = new RegExp("<" + name + "[^>]*>", "i");
    var om = text.match(open);
    if(om){
      var idx = text.search(open);
      return text.slice(idx + om[0].length).replace(new RegExp("<\\/" + name + ">[\\s\\S]*$", "i"), "");
    }
    return null;
  }
  function parseEraWidget(raw){
    var inner = _extractWidget(raw, "era_widget");
    if(inner == null){
      var whole = String(raw == null ? "" : raw);
      if(!/(?:^|\n)\s*(?:Era|Style|Month)\s*[:：]/i.test(whole)) return null;
      inner = whole;
    }
    inner = inner.replace(/[ \t]+(?=(?:Era|Style|Month)\s*[:：])/gi, "\n");
    var lines = inner.split(/\r?\n/);
    var ca = {era: "", style: "numeric", months: [], yearStart: 1};
    var sawMonth = false;
    for(var i = 0; i < lines.length; i++){
      var line = _cleanLine(lines[i]);
      if(!line) continue;
      if(/^Era\s*[:：]/i.test(line)){
        var me = line.match(/^Era\s*[:：]\s*(.*)$/i);
        ca.era = me ? me[1].trim() : "";
      } else if(/^Style\s*[:：]/i.test(line)){
        var ms = line.match(/^Style\s*[:：]\s*(.*)$/i);
        var st = ms ? ms[1].trim().toLowerCase() : "";
        ca.style = st === "classical" ? "classical" : "numeric";
      } else if(/^Month\s*[:：]/i.test(line)){
        var mm = line.match(/^Month\s*[:：]\s*(.+?)\s*\|\s*(.+?)\s*$/i);
        if(!mm) return null;
        var monthName = mm[1].trim(), daysStr = mm[2].trim();
        if(!monthName || !/^[1-9]\d*$/.test(daysStr)) return null;
        var days = parseInt(daysStr, 10);
        if(!(days > 0)) return null;
        ca.months.push({name: monthName, days: days});
        sawMonth = true;
      }
    }
    if(!sawMonth) return null;
    return normalizeCalendar(ca);
  }
  function _almanacResult(items, invalid){
    try{
      Object.defineProperty(items, "items", {value: items, enumerable: false, configurable: true, writable: true});
      Object.defineProperty(items, "almanacs", {value: items, enumerable: false, configurable: true, writable: true});
      Object.defineProperty(items, "invalid", {value: invalid, enumerable: false, configurable: true, writable: true});
    }catch(e){
      items.items = items;
      items.almanacs = items;
      items.invalid = invalid;
    }
    return items;
  }
  function parseAlmanacWidget(raw){
    var inner = _extractWidget(raw, "almanac_widget");
    if(inner == null){
      var whole = String(raw == null ? "" : raw);
      if(/(?:^|\n)\s*(?:[-*+•]\s*)?Item\s*[:：]/i.test(whole)) inner = whole;
      else return _almanacResult([], 0);
    }
    inner = inner.replace(/[ \t]+(?=(?:Item)\s*[:：])/gi, "\n");
    var lines = inner.split(/\r?\n/);
    var items = [], invalid = 0;
    for(var i = 0; i < lines.length; i++){
      var line = _cleanLine(lines[i]);
      if(!line) continue;
      if(!/^Item\b/i.test(line)) continue;
      var m = line.match(/^Item\s*[:：]\s*(.*)$/i);
      if(!m){ invalid++; continue; }
      var parts = m[1].split("|");
      for(var p = 0; p < parts.length; p++) parts[p] = parts[p].trim();
      if(parts.length < 7){
        invalid++;
        continue;
      }
      var name = parts[0], type = parts[1].toLowerCase();
      if(!name || !ALMANAC_TYPES[type]){
        invalid++;
        continue;
      }
      var month = _strictInt(parts[2]), day = _strictInt(parts[3]);
      if(!(month >= 1 && month <= 12) || !(day >= 1 && day <= 31)){
        invalid++;
        continue;
      }
      var days = 0;
      if(parts[4] !== ""){
        var di = _strictInt(parts[4]);
        if(!(di >= 0)){
          invalid++;
          continue;
        }
        days = di;
      }
      var displayDate = parts[5] || "";
      var note = parts.slice(6).join("|").trim();
      items.push({name: name, type: type, month: month, day: day, days: days, displayDate: displayDate, note: note});
    }
    return _almanacResult(items, invalid);
  }
  function parseCalendarResponse(raw){
    var text = String(raw == null ? "" : raw);
    var hasEra = /<era_widget\b/i.test(text);
    var hasAlmanac = /<almanac_widget\b/i.test(text);
    var cal = hasEra ? parseEraWidget(text) : null;
    var almanacs = hasAlmanac ? parseAlmanacWidget(text) : null;
    if(!cal && !almanacs) return null;
    return {calendar: cal, almanacs: almanacs};
  }

  /* ---------- 存储 / 日期锚 ---------- */
  function scopeKey(runId, name){
    return PREFIX + String(runId == null ? "" : runId) + "::" + String(name == null ? "" : name);
  }
  function _ls(){
    try{ return (root && root.localStorage) || null; }catch(e){ return null; }
  }
  function _warn(e){
    try{
      if(typeof console !== "undefined" && console && console.warn) console.warn("[fusheng]", e && e.message || e);
    }catch(e2){ return; }
  }
  function _nowIso(){
    try{ return new Date().toISOString(); }catch(e){ return ""; }
  }
  function _dateOrNull(d){
    if(!d || typeof d !== "object") return null;
    var y = _strictInt(d.year), m = _strictInt(d.month), dd = _strictInt(d.day);
    if(!(y >= 1) || !(m >= 1) || !(dd >= 1)) return null;
    return {year: y, month: m, day: dd};
  }
  function _almanacArray(v){
    if(Array.isArray(v)) return v.slice();
    if(v && Array.isArray(v.items)) return v.items.slice();
    return [];
  }
  function _defaultState(){
    return {calendar: defaultCalendar(), anchor: null, almanacs: [], updatedAt: ""};
  }
  function _keyOf(scope){
    return String(scope == null ? "" : scope);
  }
  function load(scope){
    try{
      var ls = _ls();
      var raw = ls ? ls.getItem(_keyOf(scope)) : null;
      if(!raw) return _defaultState();
      var v = JSON.parse(raw);
      if(!v || typeof v !== "object" || Array.isArray(v)) return _defaultState();
      return {
        calendar: normalizeCalendar(v.calendar),
        anchor: _dateOrNull(v.anchor),
        almanacs: _almanacArray(v.almanacs),
        updatedAt: typeof v.updatedAt === "string" ? v.updatedAt : ""
      };
    }catch(e){
      return _defaultState();
    }
  }
  function save(scope, state){
    var src = (state && typeof state === "object" && !Array.isArray(state)) ? state : {};
    var out = {
      calendar: normalizeCalendar(src.calendar),
      anchor: _dateOrNull(src.anchor),
      almanacs: _almanacArray(src.almanacs),
      updatedAt: (typeof src.updatedAt === "string" && src.updatedAt) ? src.updatedAt : _nowIso()
    };
    try{
      var ls = _ls();
      if(ls) ls.setItem(_keyOf(scope), JSON.stringify(out));
    }catch(e){ _warn(e); }
    return out;
  }
  function clear(scope){
    try{
      var ls = _ls();
      if(ls) ls.removeItem(_keyOf(scope));
    }catch(e){ _warn(e); }
    return true;
  }
  function setAnchor(scope, date){
    var st = load(scope);
    st.anchor = _dateOrNull(date);
    save(scope, st);
    return st.anchor;
  }
  function getAnchor(scope){
    return load(scope).anchor;
  }
  function advanceAnchor(scope, n){
    var st = load(scope);
    if(!st.anchor) return null;
    var step = (n == null) ? 1 : n;
    var next = addDays(st.calendar, st.anchor, step);
    if(!next) return null;
    st.anchor = next;
    save(scope, st);
    return next;
  }

  /* ---------- 节日查询 ---------- */
  function _def(obj, key, value){
    try{
      Object.defineProperty(obj, key, {value: value, enumerable: false, configurable: true, writable: true});
    }catch(e){
      obj[key] = value;
    }
  }
  function _almanacList(almanacs){
    if(Array.isArray(almanacs)) return almanacs;
    if(almanacs && Array.isArray(almanacs.items)) return almanacs.items;
    return [];
  }
  function upcomingAlmanacs(cal, almanacs, anchor, withinDays){
    var c = normalizeCalendar(cal);
    var list = _almanacList(almanacs);
    if(!isValidDate(c, anchor)) return [];
    var limit = Number(withinDays);
    if(withinDays == null || !isFinite(limit)) limit = 7;
    limit = Math.floor(limit);
    if(limit < 0) return [];
    var found = [];
    for(var i = 0; i < list.length; i++){
      var it = list[i];
      if(!it || typeof it !== "object") continue;
      var m = _strictInt(it.month), d = _strictInt(it.day);
      if(!(m >= 1) || !(d >= 1)) continue;
      var cand = {year: _strictInt(anchor.year), month: m, day: d};
      if(!isValidDate(c, cand)) continue;
      if(compareDays(cand, anchor) < 0){
        cand.year = _strictInt(anchor.year) + 1;
        if(!isValidDate(c, cand)) continue;
      }
      var diff = diffDays(c, anchor, cand);
      if(diff < 0 || diff > limit) continue;
      var entry = {};
      for(var k in it){
        if(Object.prototype.hasOwnProperty.call(it, k)) entry[k] = it[k];
      }
      _def(entry, "itemDays", it.days);
      entry.days = diff;
      _def(entry, "diff", diff);
      _def(entry, "daysLeft", diff);
      _def(entry, "daysUntil", diff);
      _def(entry, "inDays", diff);
      _def(entry, "date", {year: cand.year, month: cand.month, day: cand.day});
      if(!entry.displayDate) entry.displayDate = formatDate(c, cand);
      found.push({entry: entry, diff: diff, order: i});
    }
    found.sort(function(a, b){ return a.diff - b.diff || a.order - b.order; });
    var out = [];
    for(var j = 0; j < found.length; j++) out.push(found[j].entry);
    return out;
  }
  function almanacOn(cal, almanacs, date){
    var c = normalizeCalendar(cal);
    var list = _almanacList(almanacs);
    if(!isValidDate(c, date)) return [];
    var out = [];
    var m = _strictInt(date.month), d = _strictInt(date.day), y = _strictInt(date.year);
    for(var i = 0; i < list.length; i++){
      var it = list[i];
      if(!it || typeof it !== "object") continue;
      if(_strictInt(it.month) !== m || _strictInt(it.day) !== d) continue;
      if(!isValidDate(c, {year: y, month: m, day: d})) continue;
      out.push(it);
    }
    return out;
  }
  function injectionText(cal, anchor, almanacs, withinDays){
    if(!anchor) return "";
    var c = normalizeCalendar(cal);
    if(!isValidDate(c, anchor)) return "";
    var limit = Number(withinDays);
    if(withinDays == null || !isFinite(limit)) limit = 7;
    limit = Math.floor(limit);
    var wd = weekday(anchor);
    var wdTxt = (wd >= 0 && wd < 7) ? "星期" + WEEKDAY_NAMES[wd] : "";
    var y = _strictInt(anchor.year);
    var yTxt = c.style === "classical" ? _cnNumber(y) : String(y);
    var eraTxt = (c.era || "") + yTxt + "年";
    var lines = ["【当前日期】" + formatDate(c, anchor) + "（" + (wdTxt ? wdTxt + "，" : "") + eraTxt + "）"];
    var up = upcomingAlmanacs(c, almanacs, anchor, limit);
    if(!up.length){
      lines.push("【临近节日】（暂无）");
      return lines.join("\n");
    }
    lines.push("【临近节日】");
    for(var i = 0; i < up.length && i < 5; i++){
      var it = up[i];
      var dtxt = it.displayDate || formatDate(c, it.date);
      var when = it.days === 0 ? "今天" : it.days + "天后";
      var row = "- " + (it.name || "未命名") + "（" + dtxt + "，" + when + "）";
      if(it.note) row += "：" + it.note;
      lines.push(row);
    }
    return lines.join("\n");
  }

  return {
    scopeKey: scopeKey, defaultCalendar: defaultCalendar, normalizeCalendar: normalizeCalendar,
    isValidDate: isValidDate, formatDate: formatDate, parseDateString: parseDateString,
    addDays: addDays, diffDays: diffDays, weekday: weekday, compareDays: compareDays,
    parseEraWidget: parseEraWidget, parseAlmanacWidget: parseAlmanacWidget,
    parseCalendarResponse: parseCalendarResponse,
    load: load, save: save, clear: clear,
    setAnchor: setAnchor, getAnchor: getAnchor, advanceAnchor: advanceAnchor,
    upcomingAlmanacs: upcomingAlmanacs, almanacOn: almanacOn, injectionText: injectionText
  };
});
