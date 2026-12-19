/* RP_LINES — 事件线生命周期账本（纯函数，无依赖、无 DOM、无网络、无定时器）。
 * 阶段：起线 / 延展 / 成形 / 收束 / 淡出；agency=player 表示下一步必须等用户选择，
 * agency=world 表示其他角色/环境可自行推进；stall=true 时 next 为恢复条件；
 * pin 保持线不被收束清理；adult 仅作标记。
 * 存储：localStorage nd_rp_lines_v1::<runId>::<name>（每聊一份）；
 * 历史版本独立存于 nd_rp_lines_history_v1::<scope>（最多 10 条，最新在前，
 * 每条为 {label, at, ledger}，与当前账本键互不污染）。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(typeof globalThis !== "undefined") globalThis.RP_LINES = api;
  else if(root) root.RP_LINES = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";
  var PREFIX = "nd_rp_lines_v1::";
  var HISTORY_PREFIX = "nd_rp_lines_history_v1::";
  var MAX_HISTORY = 10;
  var STAGES = ["起线", "延展", "成形", "收束", "淡出"];
  var AGENCIES = ["player", "world"];
  var STAGE_WEIGHTS = {"起线": 1, "延展": 2, "成形": 3, "收束": 4, "淡出": 5};
  var DEFAULT_INJECT_LIMIT = 8;
  var DEFAULT_SUMMARIZE_CHARS = 400;

  function _str(v){ return v == null ? "" : String(v); }
  function _trim(v){ return _str(v).trim(); }
  function _hasOwn(o, k){ return Object.prototype.hasOwnProperty.call(o, k); }

  /* ---------- 存储 ---------- */
  function scopeKey(runId, name){
    return PREFIX + _str(runId) + "::" + _str(name);
  }
  function _ls(){
    try{ return (root && root.localStorage) || null; }catch(e){ return null; }
  }
  function emptyLedger(){
    return {version: 1, items: [], updatedAt: ""};
  }
  function load(scope){
    try{
      var ls = _ls();
      var raw = ls ? ls.getItem(scope) : null;
      if(!raw) return emptyLedger();
      var v = JSON.parse(raw);
      if(!v || typeof v !== "object" || Array.isArray(v)) return emptyLedger();
      if(!Array.isArray(v.items)) return emptyLedger();
      return {
        version: 1,
        items: v.items.map(function(it){ return (it && typeof it === "object") ? it : {}; }),
        updatedAt: _str(v.updatedAt)
      };
    }catch(e){ return emptyLedger(); }
  }
  function save(scope, ledger){
    try{
      var ls = _ls();
      if(ls) ls.setItem(scope, JSON.stringify(ledger || emptyLedger()));
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  }
  function clear(scope){
    try{
      var ls = _ls();
      if(ls) ls.removeItem(scope);
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  }

  /* ---------- 历史版本与回退 ----------
   * 独立历史 key：HISTORY_PREFIX + scope。
   * 数组顺序：最新在前（push 时 unshift，超过 MAX_HISTORY 截断尾部旧记录）。
   * 条目不合法（坏 JSON / 非数组 / 非对象）时按空历史处理，不写当前账本键。 */
  function historyKey(scope){
    return HISTORY_PREFIX + _str(scope);
  }
  function _cloneLedgerDeep(ledger){
    var base = _cloneLedger(ledger);
    try{ return JSON.parse(JSON.stringify(base)); }catch(e){ return base; }
  }
  function _readHistory(scope){
    try{
      var ls = _ls();
      var raw = ls ? ls.getItem(historyKey(scope)) : null;
      if(!raw) return [];
      var v = JSON.parse(raw);
      if(!Array.isArray(v)) return [];
      return v;
    }catch(e){ return []; }
  }
  function pushHistory(scope, label){
    try{
      var ls = _ls();
      if(!ls) return false;
      var hist = _readHistory(scope);
      var entry = {
        label: _str(label),
        at: new Date().toISOString(),
        ledger: _cloneLedgerDeep(load(scope))
      };
      hist.unshift(entry);
      if(hist.length > MAX_HISTORY) hist = hist.slice(0, MAX_HISTORY);
      ls.setItem(historyKey(scope), JSON.stringify(hist));
      return true;
    }catch(e){ return false; }
  }
  function listHistory(scope){
    var raw = _readHistory(scope);
    var out = [];
    for(var i = 0; i < raw.length; i++){
      var e = raw[i];
      if(!e || typeof e !== "object" || Array.isArray(e)) continue;
      out.push({
        label: _str(e.label),
        at: _str(e.at),
        ledger: _cloneLedger(e.ledger)
      });
    }
    return out;
  }
  function restoreHistory(scope, index){
    if(typeof index !== "number" || !isFinite(index) || Math.floor(index) !== index || index < 0) return null;
    var hist = _readHistory(scope);
    if(index >= hist.length) return null;
    var entry = hist[index];
    if(!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    if(!entry.ledger || typeof entry.ledger !== "object" || Array.isArray(entry.ledger) || !Array.isArray(entry.ledger.items)) return null;
    var restored = _cloneLedgerDeep(entry.ledger);
    save(scope, restored);
    return restored;
  }
  function clearHistory(scope){
    try{
      var ls = _ls();
      if(!ls) return false;
      ls.removeItem(historyKey(scope));
      return true;
    }catch(e){ return false; }
  }

  /* ---------- 归一化与校验 ---------- */
  function _normBool(v){
    if(typeof v === "boolean") return v;
    if(v == null) return false;
    var s = _str(v).trim().toLowerCase();
    return s === "true" || s === "1" || s === "是";
  }
  function _parseBoolStrict(v){
    if(typeof v === "boolean") return v;
    var s = _str(v).trim().toLowerCase();
    if(s === "true") return true;
    if(s === "false") return false;
    return null;
  }
  function normalizeLine(item){
    var src = (item && typeof item === "object") ? item : {};
    var out = {};
    for(var k in src) if(_hasOwn(src, k)) out[k] = src[k];
    out.id = _trim(src.id);
    out.name = _trim(src.name);
    out.stage = _trim(src.stage) || "起线";
    out.desc = _trim(src.desc);
    out.next = _trim(src.next);
    out.when = _trim(src.when);
    out.agency = _trim(src.agency) || "world";
    out.stall = _normBool(src.stall);
    out.restore = _trim(src.restore);
    out.pin = _normBool(src.pin);
    out.adult = _normBool(src.adult);
    out.ticketId = _trim(src.ticketId);
    out.sourceLineId = _trim(src.sourceLineId);
    out.createdAt = _trim(src.createdAt);
    out.updatedAt = _trim(src.updatedAt);
    return out;
  }
  function validateLine(item){
    var src = (item && typeof item === "object") ? item : {};
    var errors = [];
    var name = _trim(src.name);
    if(!name || name.length > 30) errors.push("name");
    var stage = _trim(src.stage);
    if(STAGES.indexOf(stage) < 0) errors.push("stage");
    var agency = _trim(src.agency);
    if(AGENCIES.indexOf(agency) < 0) errors.push("agency");
    if(src.stall !== undefined && src.stall !== null && typeof src.stall !== "boolean") errors.push("stall");
    if(src.stall === true && !_trim(src.restore)) errors.push("restore");
    if(!isTerminal(stage) && !_trim(src.next)) errors.push("next");
    if(src.pin !== undefined && src.pin !== null && typeof src.pin !== "boolean") errors.push("pin");
    if(src.adult !== undefined && src.adult !== null && typeof src.adult !== "boolean") errors.push("adult");
    return {ok: errors.length === 0, errors: errors};
  }

  /* ---------- 文本解析 / 序列化 ---------- */
  function _cleanLine(line){
    var s = _trim(line);
    if(/^[|｜].*[|｜]$/.test(s)) s = s.slice(1, -1).trim();
    s = s.replace(/^>\s?/, "");
    s = s.replace(/^(?:[-*+•]\s+|\d+[.、)]\s+)/, "");
    s = s.replace(/\*\*|__/g, "");
    s = s.replace(/^`+|`+$/g, "");
    return s.trim();
  }
  function _splitLineCells(v){
    var t = _trim(v);
    if(/^[|｜].*[|｜]$/.test(t)) t = t.slice(1, -1).trim();
    var cells = t.split(/[|｜]/).map(function(x){ return x.trim(); });
    while(cells.length > 2 && cells[cells.length - 1] === "") cells.pop();
    return cells;
  }
  function parseLineWidget(raw){
    var src = _str(raw).replace(/\r/g, "").replace(/```[a-zA-Z0-9_-]*\s*\n?/g, "");
    var items = [], rejected = [], seen = {};
    if(!src.trim()) return {items: items, rejected: rejected};
    var widgets = [], re = /<line_widget\b[^>]*>([\s\S]*?)<\/line_widget\s*>/gi, m;
    while((m = re.exec(src))) widgets.push(m[1]);
    var bodies = widgets.length ? widgets : [src];
    bodies.forEach(function(body){
      var cur = null, field = "";
      function flush(){
        if(!cur) return;
        var c = cur;
        cur = null; field = "";
        if(c.err){
          rejected.push({line: c.rawLine, reason: c.err});
          return;
        }
        if(seen[c.name]){
          rejected.push({line: c.rawLine, reason: "duplicate name: " + c.name});
          return;
        }
        seen[c.name] = true;
        items.push(normalizeLine({
          name: c.name,
          stage: c.stage,
          desc: c.desc,
          next: c.next,
          when: c.when,
          agency: c.agency,
          stall: c.stall,
          pin: c.pin
        }));
      }
      String(body).split("\n").forEach(function(rawLine){
        var t = _cleanLine(rawLine);
        if(!t) return;
        var ml = t.match(/^Line\s*[:：]\s*(.*)$/i);
        if(ml){
          flush();
          cur = {
            rawLine: _trim(rawLine), name: "", stage: "", desc: "", next: "",
            when: "", agency: "world", stall: false, pin: false, err: ""
          };
          field = "";
          var cells = _splitLineCells(ml[1]);
          if(!cells.length || !cells[0]){
            cur.err = "missing name";
            return;
          }
          cur.name = cells[0];
          if(cells.length > 6){ cur.err = "too many fields"; return; }
          if(cells.length < 2 || !cells[1]){ cur.err = "missing stage"; return; }
          cur.stage = cells[1];
          if(STAGES.indexOf(cur.stage) < 0){ cur.err = "invalid stage: " + cur.stage; return; }
          cur.when = cells.length > 2 ? cells[2] : "";
          var agency = cells.length > 3 ? cells[3] : "";
          if(!agency) agency = "world";
          if(AGENCIES.indexOf(agency) < 0){ cur.err = "invalid agency: " + agency; return; }
          cur.agency = agency;
          var stallRaw = cells.length > 4 ? cells[4] : "";
          if(stallRaw === "") cur.stall = false;
          else {
            var sv = _parseBoolStrict(stallRaw);
            if(sv === null){ cur.err = "invalid stall: " + stallRaw; return; }
            cur.stall = sv;
          }
          var pinRaw = cells.length > 5 ? cells[5] : "";
          if(pinRaw === "") cur.pin = false;
          else {
            var pv = _parseBoolStrict(pinRaw);
            if(pv === null){ cur.err = "invalid pin: " + pinRaw; return; }
            cur.pin = pv;
          }
          return;
        }
        if(!cur) return;
        var md = t.match(/^Desc\s*[:：]\s*(.*)$/i);
        if(md){ cur.desc = md[1].trim(); field = "desc"; return; }
        var mn = t.match(/^Next\s*[:：]\s*(.*)$/i);
        if(mn){ cur.next = mn[1].trim(); field = "next"; return; }
        var mw = t.match(/^When\s*[:：]\s*(.*)$/i);
        if(mw){ cur.when = mw[1].trim(); field = "when"; return; }
        if(field === "desc" || field === "next" || field === "when"){
          cur[field] = [cur[field], t].filter(Boolean).join("\n");
        }
      });
      flush();
    });
    return {items: items, rejected: rejected};
  }
  function parseLines(raw){
    return parseLineWidget(raw).items;
  }
  function serializeLines(items){
    var list = Array.isArray(items) ? items : ((items && Array.isArray(items.items)) ? items.items : []);
    var safe = list.filter(function(it){
      return it && _trim(it.name) && STAGES.indexOf(_trim(it.stage)) >= 0;
    });
    if(!safe.length) return "";
    var body = safe.map(function(it){
      var n = normalizeLine(it);
      var line = [n.name, n.stage, n.when, n.agency, n.stall ? "true" : "false", n.pin ? "true" : "false"]
        .map(function(x){ return _str(x).replace(/[|\r\n]/g, " ").trim(); }).join("|");
      return "Line: " + line + "\nDesc: " + _str(n.desc).replace(/\r/g, "") + "\nNext: " + _str(n.next).replace(/\r/g, "");
    }).join("\n");
    return "<line_widget>\n" + body + "\n</line_widget>";
  }

  /* ---------- 生命周期 ---------- */
  function nextStage(stage){
    var i = STAGES.indexOf(_trim(stage));
    if(i < 0 || i >= STAGES.length - 1) return null;
    return STAGES[i + 1];
  }
  function isTerminal(stage){
    var s = _trim(stage);
    return s === "收束" || s === "淡出";
  }
  function _hasEvidence(ev){
    return ev === true || (typeof ev === "string" && ev.trim().length > 0);
  }
  function _stamp(opts){
    if(opts && typeof opts === "object"){
      var v = opts.now || opts.at || opts.updatedAt || opts.today || opts.date || opts.createdAt;
      if(v) return _str(v);
    }
    return new Date().toISOString();
  }
  /* 无证据、terminal 或非法阶段时返回原对象（不复制、不修改）；
   * 有证据且非 terminal 时返回推进一级的新对象，不改原对象。 */
  function advanceStage(item, opts){
    if(!item || typeof item !== "object") return item;
    var evidence = (opts && typeof opts === "object") ? opts.evidence : opts;
    if(!_hasEvidence(evidence)) return item;
    var stage = _trim(item.stage);
    if(isTerminal(stage)) return item;
    var ns = nextStage(stage);
    if(!ns) return item;
    var out = {};
    for(var k in item) if(_hasOwn(item, k)) out[k] = item[k];
    out.stage = ns;
    out.updatedAt = _stamp(opts);
    return out;
  }

  /* ---------- 演化审计 ---------- */
  function _itemsOf(x){
    if(Array.isArray(x)) return x;
    if(x && typeof x === "object" && Array.isArray(x.items)) return x.items;
    return [];
  }
  function auditEvolution(previous, generated){
    var prevList = _itemsOf(previous).map(normalizeLine);
    var genListRaw = _itemsOf(generated);
    var prevByName = {};
    prevList.forEach(function(p){
      if(p.name && !_hasOwn(prevByName, p.name)) prevByName[p.name] = p;
    });
    var seen = {};
    var outItems = [];
    for(var i = 0; i < genListRaw.length; i++){
      var g = normalizeLine(genListRaw[i]);
      if(!g.name) return {ok: false, reason: "name 不能为空"};
      if(seen[g.name]) return {ok: false, reason: "重复 name: " + g.name};
      seen[g.name] = true;
      if(STAGES.indexOf(g.stage) < 0) return {ok: false, reason: "非法 stage: " + g.stage};
      if(AGENCIES.indexOf(g.agency) < 0) return {ok: false, reason: "非法 agency: " + g.agency};
      if(g.stall === true && !g.restore) return {ok: false, reason: "stall 缺少 restore: " + g.name};
      var old = _hasOwn(prevByName, g.name) ? prevByName[g.name] : null;
      if(old){
        if(old.ticketId && g.ticketId && g.ticketId !== old.ticketId){
          return {ok: false, reason: "ticketId 变化: " + g.name};
        }
        if(!old.ticketId && g.ticketId){
          return {ok: false, reason: "凭空设置 ticketId: " + g.name};
        }
        if(!g.ticketId && old.ticketId) g.ticketId = old.ticketId;
        var oi = STAGES.indexOf(old.stage), gi = STAGES.indexOf(g.stage);
        if(oi >= 0 && gi >= 0 && gi < oi){
          return {ok: false, reason: "stage 降级: " + g.name};
        }
        if(!g.id && old.id) g.id = old.id;
        if(!g.createdAt && old.createdAt) g.createdAt = old.createdAt;
        if(!g.sourceLineId && old.sourceLineId) g.sourceLineId = old.sourceLineId;
        if(old.pin) g.pin = true;
        if(old.adult) g.adult = true;
      }
      outItems.push(g);
    }
    for(var j = 0; j < prevList.length; j++){
      var p = prevList[j];
      if(!p.name || isTerminal(p.stage)) continue;
      if(!seen[p.name]) return {ok: false, reason: "旧 active 线消失: " + p.name};
    }
    return {ok: true, items: outItems};
  }

  /* ---------- 应用解析结果（不原地改输入） ---------- */
  function _cloneLedger(ledger){
    var src = (ledger && typeof ledger === "object") ? ledger : emptyLedger();
    var items = Array.isArray(src.items) ? src.items.map(function(it){
      var c = {};
      if(it && typeof it === "object"){
        for(var k in it) if(_hasOwn(it, k)) c[k] = it[k];
      }
      return c;
    }) : [];
    return {version: 1, items: items, updatedAt: _str(src.updatedAt)};
  }
  function _nextIdNum(items){
    var max = 0;
    for(var i = 0; i < items.length; i++){
      var m = _str(items[i] && items[i].id).match(/^E(\d+)$/i);
      if(m && +m[1] > max) max = +m[1];
    }
    return max;
  }
  function applyLines(ledger, parsed, opts){
    opts = opts || {};
    var out = _cloneLedger(ledger);
    var list = Array.isArray(parsed) ? parsed : ((parsed && Array.isArray(parsed.items)) ? parsed.items : []);
    var stamp = _stamp(opts);
    var next = _nextIdNum(out.items);
    var changed = false;
    for(var i = 0; i < list.length; i++){
      var raw = list[i];
      if(!raw || typeof raw !== "object") continue;
      var p = normalizeLine(raw);
      if(!p.name || STAGES.indexOf(p.stage) < 0 || AGENCIES.indexOf(p.agency) < 0) continue;
      var hit = -1;
      for(var j = 0; j < out.items.length; j++){
        var it = out.items[j];
        if(!it) continue;
        if(_trim(it.name) === p.name && !isTerminal(_trim(it.stage))){ hit = j; break; }
      }
      if(hit >= 0){
        var old = out.items[hit];
        var merged = {};
        for(var k in old) if(_hasOwn(old, k)) merged[k] = old[k];
        for(var k2 in p) if(_hasOwn(p, k2)){
          if(k2 === "id" || k2 === "createdAt" || k2 === "pin" || k2 === "ticketId" || k2 === "sourceLineId") continue;
          merged[k2] = p[k2];
        }
        merged.id = _trim(old.id) || _trim(p.id) || ("E" + (++next));
        merged.createdAt = _trim(old.createdAt) || p.createdAt || stamp;
        merged.updatedAt = stamp || p.updatedAt || _trim(old.updatedAt);
        merged.pin = old.pin === true ? true : (p.pin === true);
        merged.adult = old.adult === true ? true : (p.adult === true);
        merged.ticketId = _trim(old.ticketId) || p.ticketId;
        merged.sourceLineId = _trim(old.sourceLineId) || p.sourceLineId;
        out.items[hit] = normalizeLine(merged);
        changed = true;
      } else {
        var created = {};
        for(var k3 in p) if(_hasOwn(p, k3)) created[k3] = p[k3];
        next++;
        created.id = "E" + next;
        created.createdAt = p.createdAt || stamp;
        created.updatedAt = stamp || p.updatedAt;
        out.items.push(normalizeLine(created));
        changed = true;
      }
    }
    if(changed) out.updatedAt = stamp || new Date().toISOString();
    return out;
  }

  /* ---------- 查询与摘要 ---------- */
  function activeLines(ledger){
    return _itemsOf(ledger).filter(function(it){
      return it && typeof it === "object" && !isTerminal(_trim(it.stage));
    });
  }
  function pinnedLines(ledger){
    return _itemsOf(ledger).filter(function(it){
      return it && typeof it === "object" && it.pin === true;
    });
  }
  function stalledLines(ledger){
    return _itemsOf(ledger).filter(function(it){
      return it && typeof it === "object" && it.stall === true;
    });
  }
  function _sortActive(ledger){
    var rows = activeLines(ledger).map(function(it, idx){ return {it: it, idx: idx}; });
    rows.sort(function(a, b){
      var wa = STAGE_WEIGHTS[_trim(a.it.stage)] || 0;
      var wb = STAGE_WEIGHTS[_trim(b.it.stage)] || 0;
      if(wb !== wa) return wb - wa;
      var ua = _str(a.it.updatedAt || a.it.createdAt || "");
      var ub = _str(b.it.updatedAt || b.it.createdAt || "");
      if(ua !== ub) return ub < ua ? -1 : 1;
      return a.idx - b.idx;
    });
    return rows.map(function(x){ return x.it; });
  }
  function _limitOf(opts){
    if(typeof opts === "number") return opts;
    if(opts && typeof opts === "object"){
      if(opts.limit != null) return Number(opts.limit);
      if(opts.max != null) return Number(opts.max);
      if(opts.maxItems != null) return Number(opts.maxItems);
    }
    return DEFAULT_INJECT_LIMIT;
  }
  function sortedForInjection(ledger, opts){
    var all = _sortActive(ledger);
    var limit = _limitOf(opts);
    if(!isFinite(limit)) return all;
    if(limit <= 0) return [];
    return all.slice(0, Math.floor(limit));
  }
  function _sumLine(it){
    var stallText = it.stall === true
      ? ("stall:true" + (_trim(it.restore) ? "/" + _trim(it.restore) : ""))
      : "stall:false";
    return "[" + _str(it.id) + "] " + _str(it.name) + "（" +
      _str(it.stage) + "；" + _str(it.agency) + "；" + stallText + "；" +
      _str(it.desc) + "；" + _str(it.next) + "）";
  }
  function summarize(ledger, maxChars){
    var all = _sortActive(ledger);
    if(!all.length) return "";
    var text = all.map(_sumLine).join("\n");
    var limit = (maxChars == null) ? DEFAULT_SUMMARIZE_CHARS : Number(maxChars);
    if(!isFinite(limit) || limit < 0) return text;
    if(text.length > limit){
      if(limit <= 1) return text.slice(0, limit);
      return text.slice(0, limit - 1) + "…";
    }
    return text;
  }

  return {
    PREFIX: PREFIX,
    HISTORY_PREFIX: HISTORY_PREFIX,
    MAX_HISTORY: MAX_HISTORY,
    STAGES: STAGES,
    AGENCIES: AGENCIES,
    STAGE_WEIGHTS: STAGE_WEIGHTS,
    DEFAULT_INJECT_LIMIT: DEFAULT_INJECT_LIMIT,
    DEFAULT_SUMMARIZE_CHARS: DEFAULT_SUMMARIZE_CHARS,
    scopeKey: scopeKey,
    emptyLedger: emptyLedger,
    load: load,
    save: save,
    clear: clear,
    historyKey: historyKey,
    pushHistory: pushHistory,
    listHistory: listHistory,
    restoreHistory: restoreHistory,
    clearHistory: clearHistory,
    normalizeLine: normalizeLine,
    normalize: normalizeLine,
    validateLine: validateLine,
    parseLineWidget: parseLineWidget,
    parseLines: parseLines,
    serializeLines: serializeLines,
    nextStage: nextStage,
    isTerminal: isTerminal,
    advanceStage: advanceStage,
    auditEvolution: auditEvolution,
    applyLines: applyLines,
    activeLines: activeLines,
    pinnedLines: pinnedLines,
    stalledLines: stalledLines,
    sortedForInjection: sortedForInjection,
    summarize: summarize
  };
});
