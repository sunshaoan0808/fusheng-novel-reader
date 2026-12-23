/* RP_EVENTS — GM 事件池 / 权重抽签 / 落地四档 / 余韵（纯函数，无依赖、无 DOM、无网络、无定时器）。
 * 存储：localStorage nd_rp_events_v1::<runId>::<name>（每聊一份）。
 * state 形状：{version:1, pools:[], active:null, history:[], usedOnce:[], cooldowns:{}, updatedAt:""}
 * active：{key, poolId, eventId, title, text, stage:"落地中", drawnAt, window:2}
 * key = "<poolId>::<eventId>"；cooldown 按 eventId 记录剩余轮数；once 事件抽到即消耗。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(typeof globalThis !== "undefined") globalThis.RP_EVENTS = api;
  else if(root) root.RP_EVENTS = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";
  var PREFIX = "nd_rp_events_v1::";
  var LAND_STAGES = ["无事件", "落地中", "已落地", "受阻未落"];
  var MAX_TEXT = 200;
  var MAX_TITLE = 60;
  var MAX_WEIGHT = 100;
  var MIN_WEIGHT = 0.1;
  var MAX_HISTORY = 100;

  var DEFAULT_POOLS = [
    {
      id: "daily", name: "日常", weight: 1, enabled: true, events: [
        {id: "daily-letter", title: "迟到的信", text: "门房递来一封迟到了三天的信，信封上的字迹被雨水晕开。", tags: ["日常", "悬念"], weight: 1, once: false, cooldown: 2},
        {id: "daily-market", title: "集市偶遇", text: "早市收摊前，摊主多送了一把带露水的青菜，顺口提起街角的传闻。", tags: ["日常", "人际"], weight: 1, once: false, cooldown: 3},
        {id: "daily-rain", title: "骤雨借伞", text: "午后骤雨，屋檐下有人递来一把旧伞，伞柄刻着模糊的名字。", tags: ["日常", "邂逅"], weight: 1, once: false, cooldown: 1}
      ]
    },
    {
      id: "relation", name: "关系", weight: 1, enabled: true, events: [
        {id: "relation-unspoken", title: "一句未说出口的话", text: "对方把到嘴边的话咽了回去，转而问起一件无关紧要的小事。", tags: ["关系", "情绪"], weight: 1, once: false, cooldown: 3},
        {id: "relation-return", title: "旧物归还", text: "一件借走很久的旧物被郑重归还，里面夹着一张小纸条。", tags: ["关系", "回响"], weight: 1, once: false, cooldown: 4},
        {id: "relation-promise", title: "重新约定", text: "因为一次误会，两人决定把没说清的约定重新写下来。", tags: ["关系", "承诺"], weight: 1, once: true, cooldown: 0}
      ]
    },
    {
      id: "explore", name: "探索", weight: 1, enabled: true, events: [
        {id: "explore-path", title: "岔路微光", text: "地图上没有标出的岔路尽头，亮着一盏忽明忽暗的灯。", tags: ["探索", "场所"], weight: 1, once: false, cooldown: 2},
        {id: "explore-steps", title: "回声石阶", text: "踏上古石阶时，脚步声比预想多回了一次，像有人在身后停步。", tags: ["探索", "悬念"], weight: 1, once: false, cooldown: 3},
        {id: "explore-note", title: "墙上的便签", text: "避雨处的墙缝里塞着一张折好的便签，落款日期是明天。", tags: ["探索", "线索"], weight: 1, once: true, cooldown: 0}
      ]
    }
  ];

  function _str(v){ return v == null ? "" : String(v); }
  function _trim(v){ return _str(v).trim(); }
  function _hasOwn(o, k){ return Object.prototype.hasOwnProperty.call(o, k); }
  function _clone(v){
    try{ return v == null ? v : JSON.parse(JSON.stringify(v)); }
    catch(e){ return v; }
  }
  function _clip(s, max){
    s = _str(s);
    if(max <= 0) return "";
    if(s.length <= max) return s;
    if(max === 1) return "…";
    return s.slice(0, max - 1) + "…";
  }
  function _normWeight(v){
    if(v == null || v === "" || typeof v === "boolean") return 1;
    var n = Number(v);
    if(!isFinite(n)) return 1;
    if(n < MIN_WEIGHT) n = MIN_WEIGHT;
    if(n > MAX_WEIGHT) n = MAX_WEIGHT;
    return n;
  }
  function _normBool(v){
    if(typeof v === "boolean") return v;
    if(v == null) return false;
    if(typeof v === "number") return v !== 0;
    var s = _trim(v).toLowerCase();
    return s === "true" || s === "1" || s === "yes" || s === "是" || s === "on";
  }
  function _normEnabled(v, def){
    if(typeof v === "boolean") return v;
    if(v == null || v === "") return def;
    if(typeof v === "number") return v !== 0;
    var s = _trim(v).toLowerCase();
    if(s === "false" || s === "0" || s === "no" || s === "否" || s === "off") return false;
    if(s === "true" || s === "1" || s === "yes" || s === "是" || s === "on") return true;
    return def;
  }
  function _normCooldown(v){
    if(v == null || v === "" || typeof v === "boolean") return 0;
    var n = Number(v);
    if(!isFinite(n) || n <= 0) return 0;
    n = Math.floor(n);
    return n > 9999 ? 9999 : n;
  }
  function _normInt(v, def){
    var n = Number(v);
    if(!isFinite(n)) return def;
    n = Math.floor(n);
    return n < 0 ? 0 : n;
  }
  function _nowIso(){
    try{ return new Date().toISOString(); }catch(e){ return ""; }
  }

  /* ---------- 存储 ---------- */
  function scopeKey(runId, name){
    return PREFIX + _str(runId) + "::" + _str(name);
  }
  function _ls(){
    try{ return (root && root.localStorage) || null; }catch(e){ return null; }
  }
  function emptyState(){
    return {version: 1, pools: [], active: null, history: [], usedOnce: [], cooldowns: {}, updatedAt: ""};
  }
  function resetState(){
    return {
      version: 1,
      pools: _clone(DEFAULT_POOLS),
      active: null,
      history: [],
      usedOnce: [],
      cooldowns: {},
      updatedAt: ""
    };
  }
  function load(scope){
    try{
      var ls = _ls();
      var raw = ls ? ls.getItem(scope) : null;
      if(!raw) return resetState();
      var v = JSON.parse(raw);
      if(!v || typeof v !== "object" || Array.isArray(v)) return resetState();
      if(!Array.isArray(v.pools) && !v.active && !Array.isArray(v.history)) return resetState();
      return normalizeState(v);
    }catch(e){ return resetState(); }
  }
  function save(scope, state){
    var out = normalizeState(state == null ? resetState() : state);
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

  /* ---------- 归一化 ---------- */
  function normalizeEvent(ev){
    var src = (ev && typeof ev === "object" && !Array.isArray(ev)) ? ev : {};
    var id = _trim(src.id) || "event";
    var title = _clip(_trim(src.title) || "未命名事件", MAX_TITLE);
    var text = _clip(_trim(src.text), MAX_TEXT);
    var tags = [];
    var rawTags = src.tags;
    if(typeof rawTags === "string") rawTags = rawTags.split(/[,，、\s]+/);
    if(Array.isArray(rawTags)){
      for(var i = 0; i < rawTags.length; i++){
        var tg = _trim(rawTags[i]);
        if(tg && tags.indexOf(tg) < 0) tags.push(tg);
      }
    }
    var out = {
      id: id,
      title: title,
      text: text,
      tags: tags,
      weight: _normWeight(src.weight),
      once: _normBool(src.once),
      cooldown: _normCooldown(src.cooldown)
    };
    if(_hasOwn(src, "enabled")) out.enabled = _normEnabled(src.enabled, true);
    return out;
  }
  function normalizePool(pool, index){
    var src = (pool && typeof pool === "object" && !Array.isArray(pool)) ? pool : {};
    var fallbackId = "pool-" + ((typeof index === "number" ? index : 0) + 1);
    var id = _trim(src.id) || fallbackId;
    var name = _clip(_trim(src.name) || id || "未命名池", 40);
    var events = [];
    if(Array.isArray(src.events)){
      for(var i = 0; i < src.events.length; i++){
        var raw = src.events[i];
        if(!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        var e = normalizeEvent(raw);
        if(!_trim(raw.id)) e.id = "event-" + (i + 1);
        events.push(e);
      }
    }
    return {
      id: id,
      name: name,
      weight: _normWeight(src.weight),
      enabled: _normEnabled(src.enabled, true),
      events: events
    };
  }
  function _normActive(a){
    if(!a || typeof a !== "object" || Array.isArray(a)) return null;
    var key = _trim(a.key);
    var poolId = _trim(a.poolId);
    var eventId = _trim(a.eventId);
    var title = _clip(_trim(a.title), MAX_TITLE);
    if(!key && !poolId && !eventId && !title) return null;
    if(!key) key = poolId + "::" + eventId;
    var stage = _trim(a.stage);
    if(LAND_STAGES.indexOf(stage) < 0) stage = "落地中";
    var win = (a.window == null || a.window === "") ? 2 : _normInt(a.window, 2);
    var out = {
      key: key,
      poolId: poolId,
      eventId: eventId,
      title: title || "未命名事件",
      text: _clip(_trim(a.text), MAX_TEXT),
      stage: stage,
      drawnAt: _str(a.drawnAt),
      window: win
    };
    if(a.note != null && _trim(a.note)) out.note = _clip(_trim(a.note), 300);
    return out;
  }
  function _normRecord(r){
    if(!r || typeof r !== "object" || Array.isArray(r)) return null;
    var poolId = _trim(r.poolId);
    var eventId = _trim(r.eventId);
    var key = _trim(r.key) || (poolId + "::" + eventId);
    var title = _clip(_trim(r.title), MAX_TITLE);
    if(!key && !title) return null;
    var stage = _trim(r.stage);
    if(LAND_STAGES.indexOf(stage) < 0) stage = "已落地";
    return {
      key: key,
      poolId: poolId,
      eventId: eventId,
      title: title || "未命名事件",
      text: _clip(_trim(r.text), MAX_TEXT),
      stage: stage,
      drawnAt: _str(r.drawnAt),
      resolvedAt: _str(r.resolvedAt),
      note: _clip(_trim(r.note), 300),
      window: _normInt(r.window, 0)
    };
  }
  function normalizeState(raw){
    if(!raw || typeof raw !== "object" || Array.isArray(raw)) return resetState();
    var out = {
      version: 1,
      pools: Array.isArray(raw.pools)
        ? raw.pools.map(function(p, i){ return normalizePool(p, i); })
        : _clone(DEFAULT_POOLS),
      active: _normActive(raw.active),
      history: [],
      usedOnce: [],
      cooldowns: {},
      updatedAt: _str(raw.updatedAt)
    };
    if(Array.isArray(raw.history)){
      for(var i = 0; i < raw.history.length; i++){
        var rec = _normRecord(raw.history[i]);
        if(rec) out.history.push(rec);
      }
      if(out.history.length > MAX_HISTORY) out.history = out.history.slice(out.history.length - MAX_HISTORY);
    }
    if(Array.isArray(raw.usedOnce)){
      for(var j = 0; j < raw.usedOnce.length; j++){
        var once = _trim(raw.usedOnce[j]);
        if(once && out.usedOnce.indexOf(once) < 0) out.usedOnce.push(once);
      }
    }
    if(raw.cooldowns && typeof raw.cooldowns === "object" && !Array.isArray(raw.cooldowns)){
      for(var k in raw.cooldowns){
        if(!_hasOwn(raw.cooldowns, k)) continue;
        var cd = Number(raw.cooldowns[k]);
        if(!isFinite(cd) || cd <= 0){ out.cooldowns[k] = 0; continue; }
        out.cooldowns[k] = Math.min(9999, Math.floor(cd));
      }
    }
    if(raw.last && typeof raw.last === "object"){
      var last = _normRecord(raw.last);
      if(last) out.last = last;
    }
    return out;
  }

  /* ---------- 抽签 ---------- */
  function _tagsOf(ev){
    var raw = ev && ev.tags;
    if(typeof raw === "string") raw = raw.split(/[,，、\s]+/);
    if(!Array.isArray(raw)) return [];
    var out = [];
    for(var i = 0; i < raw.length; i++){
      var t = _trim(raw[i]).toLowerCase();
      if(t && out.indexOf(t) < 0) out.push(t);
    }
    return out;
  }
  function drawEvent(state, opts){
    if(typeof opts === "function") opts = {random: opts};
    if(!opts || typeof opts !== "object") opts = {};
    var rnd = (typeof opts.random === "function") ? opts.random : Math.random;
    var pools = (state && Array.isArray(state.pools)) ? state.pools : [];
    var used = (state && Array.isArray(state.usedOnce)) ? state.usedOnce : [];
    var cds = (state && state.cooldowns && typeof state.cooldowns === "object") ? state.cooldowns : {};
    var poolFilter = null;
    if(Array.isArray(opts.poolIds)) poolFilter = opts.poolIds.map(_trim).filter(Boolean);
    else if(typeof opts.poolIds === "string" && _trim(opts.poolIds)) poolFilter = opts.poolIds.split(/[,，\s]+/).map(_trim).filter(Boolean);
    if(poolFilter && !poolFilter.length) poolFilter = null;
    var tagFilter = null;
    if(Array.isArray(opts.tags)) tagFilter = opts.tags.map(function(x){ return _trim(x).toLowerCase(); }).filter(Boolean);
    else if(typeof opts.tags === "string" && _trim(opts.tags)) tagFilter = opts.tags.split(/[,，\s]+/).map(function(x){ return _trim(x).toLowerCase(); }).filter(Boolean);
    if(tagFilter && !tagFilter.length) tagFilter = null;

    var cands = [];
    for(var i = 0; i < pools.length; i++){
      var p = pools[i];
      if(!p || typeof p !== "object") continue;
      if(p.enabled === false) continue;
      var pid = _trim(p.id);
      if(!pid) continue;
      if(poolFilter && poolFilter.indexOf(pid) < 0) continue;
      var pw = _normWeight(p.weight);
      var evs = Array.isArray(p.events) ? p.events : [];
      for(var j = 0; j < evs.length; j++){
        var e = evs[j];
        if(!e || typeof e !== "object") continue;
        if(e.enabled === false) continue;
        var eid = _trim(e.id);
        if(!eid) continue;
        var key = pid + "::" + eid;
        if(used.indexOf(key) >= 0 || used.indexOf(eid) >= 0) continue;
        if(Number(cds[eid]) > 0 || Number(cds[key]) > 0) continue;
        if(tagFilter){
          var etags = _tagsOf(e);
          var matched = false;
          for(var t = 0; t < etags.length; t++){
            if(tagFilter.indexOf(etags[t]) >= 0){ matched = true; break; }
          }
          if(!matched) continue;
        }
        cands.push({event: e, pool: p, key: key, weight: pw * _normWeight(e.weight)});
      }
    }
    if(!cands.length) return null;
    var total = 0;
    for(var c = 0; c < cands.length; c++) total += cands[c].weight;
    if(!(total > 0)) return null;
    var r = Number(rnd());
    if(!isFinite(r) || r < 0) r = 0;
    if(r >= 1) r = 0.9999999999999999;
    var target = r * total;
    var acc = 0;
    for(var k = 0; k < cands.length; k++){
      acc += cands[k].weight;
      if(target < acc){
        return {event: cands[k].event, pool: cands[k].pool, key: cands[k].key};
      }
    }
    var last = cands[cands.length - 1];
    return {event: last.event, pool: last.pool, key: last.key};
  }

  function _ensureShape(out){
    if(!Array.isArray(out.pools)) out.pools = [];
    if(!Array.isArray(out.history)) out.history = [];
    if(!Array.isArray(out.usedOnce)) out.usedOnce = [];
    if(!out.cooldowns || typeof out.cooldowns !== "object" || Array.isArray(out.cooldowns)) out.cooldowns = {};
    if(!_hasOwn(out, "active")) out.active = null;
    if(!_hasOwn(out, "updatedAt")) out.updatedAt = "";
    return out;
  }
  function _cloneState(state){
    var out = _clone((state && typeof state === "object" && !Array.isArray(state)) ? state : resetState());
    if(!out || typeof out !== "object") out = resetState();
    return _ensureShape(out);
  }

  function lockEvent(state, draw){
    var out = _cloneState(state);
    if(out.active) return out;
    if(!draw || typeof draw !== "object" || !draw.event || typeof draw.event !== "object") return out;
    var ev = normalizeEvent(draw.event);
    var pool = (draw.pool && typeof draw.pool === "object") ? draw.pool : {};
    var key = _trim(draw.key);
    var poolId = _trim(pool.id);
    if(!poolId && key && key.indexOf("::") >= 0) poolId = key.slice(0, key.indexOf("::"));
    if(!key) key = poolId + "::" + ev.id;
    if(!poolId && key.indexOf("::") >= 0) poolId = key.slice(0, key.indexOf("::"));
    var now = _nowIso();
    out.active = {
      key: key,
      poolId: poolId,
      eventId: ev.id,
      title: ev.title,
      text: ev.text,
      stage: "落地中",
      drawnAt: now,
      window: 2
    };
    if(ev.once && out.usedOnce.indexOf(key) < 0) out.usedOnce.push(key);
    if(ev.cooldown > 0) out.cooldowns[ev.id] = ev.cooldown;
    else if(_hasOwn(out.cooldowns, ev.id)) out.cooldowns[ev.id] = 0;
    out.updatedAt = now;
    return out;
  }

  function _resolveActive(out, stage, note, now){
    var active = out.active;
    if(!active) return;
    var rec = _clone(active);
    rec.stage = stage;
    rec.note = _clip(_trim(note), 300);
    rec.resolvedAt = now;
    rec.window = 0;
    out.history.push(rec);
    if(out.history.length > MAX_HISTORY) out.history = out.history.slice(out.history.length - MAX_HISTORY);
    out.last = _clone(rec);
    out.active = null;
  }

  function setLandStage(state, stage, note){
    var out = _cloneState(state);
    var st = _trim(stage);
    if(LAND_STAGES.indexOf(st) < 0) return out;
    if(!out.active) return out;
    var now = _nowIso();
    if(st === "无事件"){
      out.active = null;
      out.updatedAt = now;
      return out;
    }
    if(st === "落地中"){
      out.active.stage = "落地中";
      if(note != null && _trim(note)) out.active.note = _clip(_trim(note), 300);
      out.updatedAt = now;
      return out;
    }
    _resolveActive(out, st, note, now);
    out.updatedAt = now;
    return out;
  }

  function tickTurn(state){
    var out = _cloneState(state);
    var now = _nowIso();
    if(out.active && typeof out.active === "object"){
      var w = _normInt(out.active.window, 0);
      w = Math.max(0, w - 1);
      out.active.window = w;
      var stage = _trim(out.active.stage) || "落地中";
      if(w <= 0 && stage === "落地中"){
        _resolveActive(out, "受阻未落", "窗口耗尽，事件未能落地", now);
      }
    }
    var src = out.cooldowns;
    var next = {};
    for(var k in src){
      if(!_hasOwn(src, k)) continue;
      var n = Number(src[k]);
      if(!isFinite(n) || n < 0) n = 0;
      next[k] = Math.max(0, Math.floor(n) - 1);
    }
    out.cooldowns = next;
    out.updatedAt = now;
    return out;
  }

  function activeEvent(state){
    if(!state || typeof state !== "object") return null;
    var a = state.active;
    return (a && typeof a === "object" && !Array.isArray(a)) ? a : null;
  }

  function poolStats(state){
    var pools = (state && Array.isArray(state.pools)) ? state.pools : [];
    var out = [];
    for(var i = 0; i < pools.length; i++){
      var p = pools[i];
      if(!p || typeof p !== "object") continue;
      var id = _trim(p.id);
      var enabled = p.enabled !== false;
      var evs = Array.isArray(p.events) ? p.events : [];
      var count = 0, sum = 0;
      if(enabled){
        for(var j = 0; j < evs.length; j++){
          var e = evs[j];
          if(!e || typeof e !== "object" || e.enabled === false) continue;
          count += 1;
          sum += _normWeight(e.weight);
        }
      }
      var pw = _normWeight(p.weight);
      var item = {
        id: id,
        name: _trim(p.name) || id,
        enabled: enabled,
        weight: pw,
        eventCount: count,
        enabledEventCount: count,
        totalEvents: evs.length,
        eventWeight: sum,
        totalWeight: enabled ? pw * sum : 0
      };
      out.push(item);
      if(id){
        try{ Object.defineProperty(out, id, {value: item, enumerable: false, configurable: true}); }catch(e){}
      }
    }
    return out;
  }

  function _fmtRecord(rec){
    if(!rec) return "";
    var title = _trim(rec.title) || _trim(rec.eventId) || "未命名事件";
    var stage = _trim(rec.stage) || "未知";
    var s = "《" + title + "》｜阶段：" + stage;
    if(_trim(rec.note)) s += "｜余韵：" + _clip(_trim(rec.note), 80);
    else s += "｜余韵：暂无文字记录";
    return s;
  }

  function schedulerSummary(state, opts){
    if(!opts || typeof opts !== "object") opts = {};
    var max = 500;
    if(_hasOwn(opts, "maxChars") && opts.maxChars != null){
      var m = Number(opts.maxChars);
      if(isFinite(m)) max = Math.floor(m);
    }
    if(max <= 0) return "";
    var st = (state && typeof state === "object") ? state : {};
    var date = _trim(opts.date);
    if(!date && opts.now != null){
      if(typeof opts.now === "string") date = _trim(opts.now).slice(0, 10);
      else {
        try{ date = new Date(opts.now).toISOString().slice(0, 10); }catch(e){ date = ""; }
      }
    }
    if(!date){
      try{ date = new Date().toISOString().slice(0, 10); }catch(e){ date = ""; }
    }
    var lines = ["【GM 事件调度】日期：" + (date || "未知")];
    var active = activeEvent(st);
    if(active){
      lines.push("当前抽中事件：" + _fmtRecord(active) + "｜窗口：" + _normInt(active.window, 0) + "轮");
    } else {
      lines.push("当前无抽中事件（无事件）");
    }
    var lastRec = (st.last && typeof st.last === "object" && !Array.isArray(st.last))
      ? st.last
      : (Array.isArray(st.history) && st.history.length ? st.history[st.history.length - 1] : null);
    lines.push("最近一次余韵/last 事件：" + (lastRec ? _fmtRecord(lastRec) : "暂无"));
    if(opts.includeHistory && Array.isArray(st.history) && st.history.length){
      lines.push("历史记录（最近 " + Math.min(5, st.history.length) + " 条）：");
      var start = Math.max(0, st.history.length - 5);
      for(var i = start; i < st.history.length; i++){
        lines.push("- " + _fmtRecord(st.history[i]));
      }
    }
    return _clip(lines.join("\n"), max);
  }

  function buildLandingGuide(event, context){
    var ev = (event && typeof event === "object") ? event : {};
    var title = _clip(_trim(ev.title) || _trim(ev.id) || "当前事件", 24);
    var seed = _clip(_trim(ev.text) || "（事件种子待补充）", 60);
    var ctx = "";
    if(typeof context === "string") ctx = _trim(context);
    else if(context && typeof context === "object"){
      ctx = _trim(context.currentPlot || context.plot || context.summary || context.context || "");
    }
    ctx = _clip(ctx || "（未提供）", 60);
    var lines = [
      "事件《" + title + "》｜种子：" + seed,
      "当前剧情：" + ctx,
      "先比差值（事件种子 vs 当前剧情）：差值小→直落；差值中→变形，顺势改写冲突；差值大→铺垫，先埋线索再自然相融。",
      "事件可换载体或场所，不可换核心动作；不能硬塞，也不能无意义拖延。",
      "落地状态四档：无事件 / 落地中 / 已落地 / 受阻未落（受阻未落同样消耗窗口轮数）。"
    ];
    return _clip(lines.join("\n"), 400);
  }

  var api = {
    PREFIX: PREFIX,
    STORAGE_PREFIX: PREFIX,
    DEFAULT_POOLS: DEFAULT_POOLS,
    LAND_STAGES: LAND_STAGES,
    MAX_TEXT: MAX_TEXT,
    scopeKey: scopeKey,
    load: load,
    save: save,
    clear: clear,
    emptyState: emptyState,
    resetState: resetState,
    normalizeEvent: normalizeEvent,
    normalizePool: normalizePool,
    normalizeState: normalizeState,
    drawEvent: drawEvent,
    lockEvent: lockEvent,
    setLandStage: setLandStage,
    tickTurn: tickTurn,
    activeEvent: activeEvent,
    poolStats: poolStats,
    schedulerSummary: schedulerSummary,
    buildLandingGuide: buildLandingGuide
  };
  return api;
});
