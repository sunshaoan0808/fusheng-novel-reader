/* RP_LEDGER — 事件账本（纯函数，无依赖、无 DOM、无网络）。
 * 记录事件，按日期经过天数维护持续状态 / 约定待办 / 周期。
 * 存储：localStorage nd_rp_ledger_v1::<runId>::<name>。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(root) root.RP_LEDGER = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";
  var PREFIX = "nd_rp_ledger_v1::";
  var TYPES = ["持续状态", "约定待办", "周期"];
  var ACTIONS = ["维持", "了结", "滚周期"];
  var DAY_MS = 86400000;

  /* ---------- 存储 ---------- */
  function scopeKey(runId, name){
    return PREFIX + String(runId == null ? "" : runId) + "::" + String(name == null ? "" : name);
  }
  function _ls(){
    try{ return (root && root.localStorage) || null; }catch(e){ return null; }
  }
  function emptyLedger(){
    return { version: 1, items: [], updatedAt: "" };
  }
  function load(scope){
    try{
      var ls = _ls();
      var raw = ls ? ls.getItem(scope) : null;
      if(!raw) return emptyLedger();
      var v = JSON.parse(raw);
      if(!v || typeof v !== "object" || Array.isArray(v)) return emptyLedger();
      if(!Array.isArray(v.items)) return emptyLedger();
      return { version: 1, items: v.items.slice(), updatedAt: v.updatedAt || "" };
    }catch(e){ return emptyLedger(); }
  }
  function save(scope, led){
    try{
      var ls = _ls();
      if(ls) ls.setItem(scope, JSON.stringify(led || emptyLedger()));
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  }
  function clear(scope){
    try{
      var ls = _ls();
      if(ls) ls.removeItem(scope);
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  }

  /* ---------- 日期（全部用 UTC，避免时区偏移） ---------- */
  function _pad2(n){ return n < 10 ? "0" + n : String(n); }
  function _fmt(y, m, d){ return y + "-" + _pad2(m) + "-" + _pad2(d); }
  function _validYMD(y, m, d){
    if(!(y >= 1 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
    var dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }
  /* 解析 YYYY-MM-DD / YYYY/M/D / M月D日，返回 YYYY-MM-DD，非法返回 null */
  function parseDate(str, fallbackYear){
    if(str == null) return null;
    var s = String(str).trim();
    if(!s) return null;
    var m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if(m){
      var y = +m[1], mo = +m[2], d = +m[3];
      return _validYMD(y, mo, d) ? _fmt(y, mo, d) : null;
    }
    m = s.match(/^(\d{1,2})月(\d{1,2})日$/);
    if(m){
      var fy = (fallbackYear == null) ? new Date().getUTCFullYear() : +fallbackYear;
      if(!(fy >= 1)) return null;
      var mm = +m[1], dd = +m[2];
      return _validYMD(fy, mm, dd) ? _fmt(fy, mm, dd) : null;
    }
    return null;
  }
  function _ms(iso){
    var m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  }
  /* 从 a 到 b 经过的天数（b 晚于 a 为正） */
  function diffDays(a, b){
    var ia = parseDate(a), ib = parseDate(b);
    if(!ia || !ib) return 0;
    return Math.round((_ms(ib) - _ms(ia)) / DAY_MS);
  }
  function addDays(iso, n){
    var p = parseDate(iso);
    if(!p) return null;
    var dt = new Date(_ms(p) + Number(n || 0) * DAY_MS);
    return _fmt(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  function _todayIso(){
    var d = new Date();
    return _fmt(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }

  /* ---------- 文本清洗 ---------- */
  function _cleanLine(line){
    var s = String(line == null ? "" : line).replace(/\r/g, "").trim();
    s = s.replace(/^>\s?/, "");
    s = s.replace(/^(?:[-*+•]\s+|\d+[.、)]\s+)/, "");
    s = s.replace(/\*\*|__/g, "");
    s = s.replace(/｜/g, "|").trim();
    return s;
  }
  function _cells(s){
    var t = s.trim();
    if(t.charAt(0) === "|") t = t.slice(1);
    if(t.charAt(t.length - 1) === "|") t = t.slice(0, -1);
    return t.split("|").map(function(c){ return c.trim(); });
  }
  function _isSep(s){
    return /^[\s|:\-]+$/.test(s) && /-/.test(s);
  }
  function _splitList(v){
    if(Array.isArray(v)){
      return v.map(function(x){ return String(x == null ? "" : x).trim(); }).filter(Boolean);
    }
    var s = String(v == null ? "" : v).trim();
    if(!s || s === "无" || s === "无。") return [];
    return s.split(/[、,，;；]/).map(function(x){ return x.trim(); }).filter(Boolean);
  }
  function _num(v){
    if(v == null || v === "") return null;
    var m = String(v).trim().match(/^(\d+(?:\.\d+)?)/);
    if(!m) return null;
    var n = Number(m[1]);
    return (isFinite(n) && n > 0) ? n : null;
  }
  function _normDate(v){
    if(v == null || v === "") return "";
    var p = parseDate(v);
    return p || "";
  }

  /* ---------- 捕获解析：事由|类型|牵扯|标签|现状 ---------- */
  function parseCaptureDetailed(raw){
    var records = [], rejected = [];
    var lines = String(raw == null ? "" : raw).split(/\r?\n/);
    var whole = _cleanLine(raw);
    if(whole === "无" || whole === "无需更新") return { records: [], rejected: [] };
    for(var i = 0; i < lines.length; i++){
      var line = _cleanLine(lines[i]);
      if(!line) continue;
      if(_isSep(line)) continue;
      var cells = _cells(line);
      if(cells.length === 5 && /^(事由|事由\*?)$/.test(cells[0]) && /^类型/.test(cells[1])) continue;
      if(cells.length !== 5 || !cells[0] || TYPES.indexOf(cells[1]) < 0){
        rejected.push(String(lines[i]).trim());
        continue;
      }
      records.push({
        事由: cells[0],
        类型: cells[1],
        牵扯: _splitList(cells[2]),
        标签: _splitList(cells[3]),
        现状: cells[4]
      });
    }
    return { records: records, rejected: rejected };
  }
  function parseCapture(raw){
    return parseCaptureDetailed(raw).records;
  }

  /* ---------- 判定解析：Lx|现状|动作|到期(可选) ---------- */
  function parseJudge(raw){
    var changes = [], rejected = [];
    var text = String(raw == null ? "" : raw);
    var whole = text.replace(/\*\*|__/g, "").trim();
    if(whole === "无" || whole === "无需更新" || whole === "无。") return { status: "none", changes: [], rejected: [] };
    var lines = text.split(/\r?\n/);
    var sawNone = false;
    for(var i = 0; i < lines.length; i++){
      var line = _cleanLine(lines[i]);
      if(!line) continue;
      if(line === "无" || line === "无需更新" || line === "无。"){ sawNone = true; continue; }
      if(_isSep(line)) continue;
      var cells = _cells(line);
      if(cells.length >= 2 && /^(现状|动作)$/.test(cells[0]) && cells.some(function(c){ return /^动作/.test(c); })) continue;
      if(cells.length >= 2 && cells[0] === "编号" && cells.some(function(c){ return /^动作/.test(c); })) continue;
      if(/^Lx$/i.test(cells[0]) && cells.some(function(c){ return /^动作/.test(c); })) continue;
      if(cells.length !== 3 && cells.length !== 4){
        rejected.push(String(lines[i]).trim());
        continue;
      }
      var idm = cells[0].match(/^[Ll](\d+)$/);
      if(!idm){ rejected.push(String(lines[i]).trim()); continue; }
      var action = cells[2];
      if(ACTIONS.indexOf(action) < 0){ rejected.push(String(lines[i]).trim()); continue; }
      var dueRaw = cells.length === 4 ? cells[3] : "";
      var due = "";
      if(dueRaw){
        due = parseDate(dueRaw);
        if(!due){ rejected.push(String(lines[i]).trim()); continue; }
      }
      changes.push({ id: "L" + (+idm[1]), 现状: cells[1], 动作: action, 到期: due });
    }
    var status;
    if(changes.length > 0) status = "ok";
    else if(rejected.length > 0) status = "invalid";
    else if(sawNone) status = "none";
    else status = "none";
    return { status: status, changes: changes, rejected: rejected };
  }

  /* ---------- 应用捕获 / 判定（不原地改输入） ---------- */
  function _cloneLedger(led){
    var src = (led && typeof led === "object") ? led : emptyLedger();
    var items = Array.isArray(src.items) ? src.items.map(function(it){
      var c = Object.assign({}, it || {});
      c.牵扯 = Array.isArray(c.牵扯) ? c.牵扯.slice() : _splitList(c.牵扯);
      c.标签 = Array.isArray(c.标签) ? c.标签.slice() : _splitList(c.标签);
      return c;
    }) : [];
    return { version: 1, items: items, updatedAt: src.updatedAt || "" };
  }
  function _nextIdNum(items){
    var max = 0;
    for(var i = 0; i < items.length; i++){
      var m = String((items[i] && items[i].id) || "").match(/^L(\d+)$/);
      if(m && +m[1] > max) max = +m[1];
    }
    return max;
  }
  function applyCapture(ledger, records, opts){
    opts = opts || {};
    var out = _cloneLedger(ledger);
    var today = _normDate(opts.today || opts.date) || _todayIso();
    var recs = Array.isArray(records) ? records : [];
    var next = _nextIdNum(out.items);
    var changed = false;
    for(var i = 0; i < recs.length; i++){
      var r = recs[i] || {};
      var cause = String(r.事由 == null ? "" : r.事由).trim();
      var type = String(r.类型 == null ? "" : r.类型).trim();
      if(!cause || TYPES.indexOf(type) < 0) continue;
      var dup = out.items.some(function(it){
        return it && it.状态 !== "closed" && String(it.事由 || "").trim() === cause && it.类型 === type;
      });
      if(dup) continue;
      next++;
      var cycle = _num(r.周期长度 != null ? r.周期长度 : opts.周期长度);
      var anchor = _normDate(r.到期锚 != null ? r.到期锚 : opts.到期锚);
      out.items.push({
        id: "L" + next,
        事由: cause,
        类型: type,
        牵扯: _splitList(r.牵扯),
        标签: _splitList(r.标签),
        现状: String(r.现状 == null ? "" : r.现状).trim(),
        周期长度: cycle,
        到期锚: anchor,
        状态: "active",
        createdAt: today,
        updatedAt: today
      });
      changed = true;
    }
    if(changed) out.updatedAt = new Date().toISOString();
    return out;
  }
  function applyJudge(ledger, result, today){
    var out = _cloneLedger(ledger);
    var day = _normDate(today) || _todayIso();
    if(!result || result.status === "none" || !Array.isArray(result.changes) || !result.changes.length) return out;
    var changed = false;
    for(var i = 0; i < result.changes.length; i++){
      var ch = result.changes[i] || {};
      var id = String(ch.id || "").toUpperCase();
      var item = null;
      for(var j = 0; j < out.items.length; j++){
        if(String(out.items[j] && out.items[j].id || "").toUpperCase() === id){ item = out.items[j]; break; }
      }
      if(!item) continue;
      var action = ch.动作 || ch.action;
      var did = false;
      if(action === "维持"){
        var st = ch.现状 != null ? String(ch.现状).trim() : (ch.status != null ? String(ch.status).trim() : "");
        if(st && item.现状 !== st){ item.现状 = st; did = true; }
      } else if(action === "了结"){
        if(item.状态 !== "closed"){ item.状态 = "closed"; did = true; }
      } else if(action === "滚周期"){
        var n = _num(item.周期长度);
        if(n && item.到期锚 && parseDate(item.到期锚)){
          var nextAnchor = addDays(item.到期锚, n);
          if(nextAnchor){ item.到期锚 = nextAnchor; did = true; }
        }
      }
      if(did){ item.updatedAt = day; changed = true; }
    }
    if(changed) out.updatedAt = new Date().toISOString();
    return out;
  }

  /* ---------- 查询与摘要 ---------- */
  function _items(ledger){
    return (ledger && Array.isArray(ledger.items)) ? ledger.items : [];
  }
  function activeItems(ledger){
    return _items(ledger).filter(function(it){ return it && it.状态 !== "closed"; });
  }
  /* 有到期锚的 active 条目：含已逾期，按到期锚升序；withinDays 省略则不设上限 */
  function dueItems(ledger, today, withinDays){
    var day = _normDate(today) || _todayIso();
    var limit = (withinDays == null) ? Infinity : Number(withinDays);
    var list = activeItems(ledger).filter(function(it){
      if(!it.到期锚) return false;
      var anchor = parseDate(it.到期锚);
      if(!anchor) return false;
      if(!isFinite(limit)) return true;
      return diffDays(day, anchor) <= limit;
    });
    list.sort(function(a, b){
      var da = parseDate(a.到期锚), db = parseDate(b.到期锚);
      return String(da || "").localeCompare(String(db || ""));
    });
    return list;
  }
  /* 统一按 createdAt 算已过天数（到期前也用 createdAt，口径简单） */
  function ageDays(item, today){
    if(!item) return 0;
    var day = _normDate(today) || _todayIso();
    var created = parseDate(item.createdAt);
    if(!created) return 0;
    var d = diffDays(created, day);
    return d > 0 ? d : 0;
  }
  function summarize(ledger, today, maxChars){
    var active = activeItems(ledger);
    if(!active.length) return "";
    var lines = active.map(function(it){
      var age = ageDays(it, today);
      var due = it.到期锚 ? "；到期" + it.到期锚 : "";
      return "[" + it.id + "] " + (it.事由 || "") + "（" + (it.类型 || "") + "；已过" + age + "天" + due + "）：" + (it.现状 || "");
    });
    var text = lines.join("\n");
    var limit = (maxChars == null) ? 400 : Number(maxChars);
    if(isFinite(limit) && limit >= 0 && text.length > limit){
      if(limit <= 1) return text.slice(0, limit);
      return text.slice(0, limit - 1) + "…";
    }
    return text;
  }

  return {
    scopeKey: scopeKey,
    load: load,
    save: save,
    clear: clear,
    parseDate: parseDate,
    diffDays: diffDays,
    addDays: addDays,
    parseCaptureDetailed: parseCaptureDetailed,
    parseCapture: parseCapture,
    parseJudge: parseJudge,
    applyCapture: applyCapture,
    applyJudge: applyJudge,
    activeItems: activeItems,
    dueItems: dueItems,
    ageDays: ageDays,
    summarize: summarize
  };
});
