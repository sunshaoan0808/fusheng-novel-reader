/* RP_DARKLINES — 暗线蓄水池 / 每轮回执（纯函数，无依赖、无 DOM、无网络、无定时器）。
 * 最多 3 条暗线；四档状态：潜伏 → 留痕 → 裂缝 → 临界。
 * 每条暗线带表象（surface，玩家可见）与真相（truth，仅 GM 侧）。
 * 存储键：nd_rp_darklines_v1::<runId>::<name>，形状 {version:1,items:[],updatedAt:""}。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(typeof globalThis !== "undefined") globalThis.RP_DARKLINES = api;
  else if(root) root.RP_DARKLINES = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";
  var PREFIX = "nd_rp_darklines_v1::";
  var STAGES = ["潜伏", "留痕", "裂缝", "临界"];
  var MAX_ITEMS = 3;
  var NAME_MAX = 6;
  var DEFAULT_SUMMARY_CHARS = 400;
  var GUIDE_MAX_CHARS = 300;

  function _str(v){ return v == null ? "" : String(v); }
  function _trim(v){ return _str(v).trim(); }
  function _hasOwn(o, k){ return Object.prototype.hasOwnProperty.call(o, k); }
  function _chars(s){
    s = _str(s);
    return Array.from ? Array.from(s) : s.split("");
  }
  function _truncate(s, max){
    s = _str(s);
    if(!isFinite(max) || max < 0) return s;
    if(max <= 0) return "";
    var cs = _chars(s);
    if(cs.length <= max) return s;
    if(max === 1) return "…";
    return cs.slice(0, max - 1).join("") + "…";
  }
  function _clipName(s){
    return _chars(_trim(s)).slice(0, NAME_MAX).join("");
  }
  function _stamp(opts){
    if(opts && typeof opts === "object"){
      var v = opts.now || opts.at || opts.updatedAt || opts.today || opts.date || opts.createdAt;
      if(v) return _str(v);
    } else if(typeof opts === "string" && opts){
      return opts;
    }
    try{ return new Date().toISOString(); }catch(e){ return ""; }
  }

  /* ---------- 存储 ---------- */
  function scopeKey(runId, name){
    if(arguments.length === 1) return PREFIX + _str(runId);
    return PREFIX + _str(runId) + "::" + _str(name);
  }
  function _ls(){
    try{ return (root && root.localStorage) || null; }catch(e){ return null; }
  }
  function emptyState(){
    return {version: 1, items: [], updatedAt: ""};
  }
  function _cloneItem(it){
    if(!it || typeof it !== "object" || Array.isArray(it)) return null;
    var out = {};
    for(var k in it) if(_hasOwn(it, k)) out[k] = it[k];
    return out;
  }
  function _cloneState(state){
    var src = (state && typeof state === "object" && !Array.isArray(state)) ? state : {};
    var items = Array.isArray(src.items) ? src.items.map(function(it){
      return _cloneItem(it) || {};
    }) : [];
    return {version: 1, items: items, updatedAt: _str(src.updatedAt)};
  }
  function normalizeState(raw){
    var src = (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
    var rawItems = Array.isArray(src.items) ? src.items : [];
    var items = [];
    for(var i = 0; i < rawItems.length && items.length < MAX_ITEMS; i++){
      var it = rawItems[i];
      if(!it || typeof it !== "object" || Array.isArray(it)) continue;
      var n = normalizeItem(it);
      if(!n.name) continue;
      items.push(n);
    }
    var max = 0;
    for(var j = 0; j < items.length; j++){
      var mm = _str(items[j].id).match(/^D(\d+)$/i);
      if(mm){
        var num = parseInt(mm[1], 10);
        if(isFinite(num) && num > max) max = num;
      }
    }
    var seen = {};
    for(var k = 0; k < items.length; k++){
      var id = items[k].id;
      if(!/^D\d+$/i.test(id) || seen[id]) id = "D" + (++max);
      items[k].id = id;
      seen[id] = true;
    }
    return {version: 1, items: items, updatedAt: _str(src.updatedAt)};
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

  /* ---------- 归一化与校验 ---------- */
  function normalizeItem(item){
    var src = (item && typeof item === "object" && !Array.isArray(item)) ? item : {};
    var stage = _trim(src.stage);
    if(STAGES.indexOf(stage) < 0) stage = STAGES[0];
    return {
      id: _trim(src.id),
      name: _clipName(src.name),
      stage: stage,
      surface: _trim(src.surface),
      thread: _trim(src.thread),
      trigger: _trim(src.trigger),
      truth: _trim(src.truth),
      createdAt: _trim(src.createdAt),
      updatedAt: _trim(src.updatedAt)
    };
  }
  function validateItem(item){
    var src = (item && typeof item === "object" && !Array.isArray(item)) ? item : {};
    var errors = [];
    var name = _trim(src.name);
    if(!name || _chars(name).length > NAME_MAX) errors.push("name");
    if(STAGES.indexOf(_trim(src.stage)) < 0) errors.push("stage");
    if(!_trim(src.truth)) errors.push("truth");
    if(!_trim(src.surface)) errors.push("surface");
    return {ok: errors.length === 0, errors: errors};
  }
  function _itemsOf(state){
    if(Array.isArray(state)) return state;
    if(state && typeof state === "object" && Array.isArray(state.items)) return state.items;
    return [];
  }
  function _findIndexByName(items, name){
    var target = _trim(name);
    if(!target) return -1;
    for(var i = 0; i < items.length; i++){
      var it = items[i];
      if(it && typeof it === "object" && _trim(it.name) === target) return i;
    }
    return -1;
  }
  function _nextIdNum(items){
    var max = 0;
    for(var i = 0; i < items.length; i++){
      var m = _str(items[i] && items[i].id).match(/^D(\d+)$/i);
      if(m && +m[1] > max) max = +m[1];
    }
    return max;
  }
  function _wrap(result, state){
    if(result && result.state === undefined) result.state = state;
    try{
      if(result && state && typeof state === "object"){
        Object.defineProperties(result, {
          version: {value: state.version, enumerable: false, configurable: true},
          items: {value: state.items, enumerable: false, configurable: true},
          updatedAt: {value: state.updatedAt, enumerable: false, configurable: true}
        });
      }
    }catch(e){}
    return result;
  }

  /* ---------- 增删改与阶段推进（全部返回新 state，不原地改） ---------- */
  function addItem(state, item, opts){
    var src = (item && typeof item === "object" && !Array.isArray(item)) ? item : {};
    var n = normalizeItem(src);
    if(!n.name) return _wrap({state: state, error: "missing-name"}, state);
    if(!n.truth) return _wrap({state: state, error: "missing-truth"}, state);
    if(!n.surface) return _wrap({state: state, error: "missing-surface"}, state);
    var st = _cloneState(state);
    if(st.items.length >= MAX_ITEMS) return _wrap({state: state, error: "max-items"}, state);
    if(_findIndexByName(st.items, n.name) >= 0) return _wrap({state: state, error: "duplicate"}, state);
    var max = _nextIdNum(st.items);
    var stamp = _stamp(opts);
    n.id = "D" + (max + 1);
    n.createdAt = n.createdAt || stamp;
    n.updatedAt = stamp || n.updatedAt;
    st.items.push(n);
    st.updatedAt = stamp || st.updatedAt;
    return _wrap({state: st, added: n}, st);
  }
  function updateItem(state, name, patch, opts){
    var st = _cloneState(state);
    var idx = _findIndexByName(st.items, name);
    if(idx < 0) return _wrap({state: state, error: "not-found"}, state);
    var p = (patch && typeof patch === "object" && !Array.isArray(patch)) ? patch : {};
    if(_hasOwn(p, "name") && !_trim(p.name)) return _wrap({state: state, error: "missing-name"}, state);
    var old = st.items[idx];
    var merged = _cloneItem(old) || {};
    var allowed = ["surface", "thread", "trigger", "truth", "stage", "name"];
    var touched = false;
    for(var i = 0; i < allowed.length; i++){
      var key = allowed[i];
      if(_hasOwn(p, key)){
        merged[key] = p[key];
        touched = true;
      }
    }
    var n = normalizeItem(merged);
    n.id = _trim(old.id) || n.id;
    n.createdAt = _trim(old.createdAt) || n.createdAt;
    if(_findIndexByName(st.items, n.name) >= 0 &&
       _findIndexByName(st.items, n.name) !== idx){
      return _wrap({state: state, error: "duplicate"}, state);
    }
    if(touched){
      var stamp = _stamp(opts);
      n.updatedAt = stamp || n.updatedAt;
      st.updatedAt = n.updatedAt || st.updatedAt;
    }
    st.items[idx] = n;
    return _wrap({state: st, item: n}, st);
  }
  function removeItem(state, name, opts){
    var target = _trim(name);
    var st = _cloneState(state);
    var idx = _findIndexByName(st.items, target);
    if(idx < 0) return _wrap({state: state, error: "not-found"}, state);
    var removed = st.items[idx];
    st.items.splice(idx, 1);
    var stamp = _stamp(opts);
    st.updatedAt = stamp || st.updatedAt;
    return _wrap({state: st, removed: removed}, st);
  }
  function advanceStage(state, name, opts){
    var st = _cloneState(state);
    var idx = _findIndexByName(st.items, name);
    if(idx < 0) return _wrap({state: state, error: "not-found"}, state);
    var old = st.items[idx];
    var cur = _trim(old.stage);
    var si = STAGES.indexOf(cur);
    if(si < 0) return _wrap({state: state, error: "invalid-stage"}, state);
    if(si >= STAGES.length - 1){
      return _wrap({state: state, error: "max-stage", item: _cloneItem(old)}, state);
    }
    var n = _cloneItem(old);
    n.stage = STAGES[si + 1];
    var stamp = _stamp(opts);
    n.updatedAt = stamp || n.updatedAt;
    st.items[idx] = n;
    st.updatedAt = n.updatedAt || st.updatedAt;
    return _wrap({state: st, item: n}, st);
  }

  /* ---------- 每轮回执：只更新在册项的 stage，其他字段与未知新名忽略 ---------- */
  function receipt(state, updates, opts){
    var st = _cloneState(state);
    var list = Array.isArray(updates)
      ? updates
      : ((updates && typeof updates === "object" && Array.isArray(updates.items)) ? updates.items : []);
    var applied = [];
    var ignored = [];
    var changed = false;
    var stamp = _stamp(opts);
    for(var i = 0; i < list.length; i++){
      var u = list[i];
      if(!u || typeof u !== "object" || Array.isArray(u)){ ignored.push(""); continue; }
      var name = _trim(u.name);
      if(!name){ ignored.push(""); continue; }
      var idx = _findIndexByName(st.items, name);
      if(idx < 0){ ignored.push(name); continue; }
      var stage = _trim(u.stage);
      if(STAGES.indexOf(stage) < 0){ ignored.push(name); continue; }
      var old = st.items[idx];
      var n = _cloneItem(old);
      n.stage = stage;
      if(stamp) n.updatedAt = stamp;
      st.items[idx] = n;
      applied.push(name);
      changed = true;
    }
    if(changed){
      st.updatedAt = stamp || st.updatedAt;
      return _wrap({state: st, applied: applied, ignored: ignored}, st);
    }
    return _wrap({state: st, applied: applied, ignored: ignored}, st);
  }

  /* ---------- 查询与摘要 ---------- */
  function activeItems(state){
    var list = _itemsOf(state);
    var out = [];
    for(var i = 0; i < list.length && out.length < MAX_ITEMS; i++){
      var it = list[i];
      if(!it || typeof it !== "object" || Array.isArray(it)) continue;
      if(!_trim(it.name)) continue;
      out.push(normalizeItem(it));
    }
    return out;
  }
  function byStage(state){
    var out = {};
    for(var i = 0; i < STAGES.length; i++) out[STAGES[i]] = [];
    var items = activeItems(state);
    for(var j = 0; j < items.length; j++){
      var st = _trim(items[j].stage);
      if(!out[st]) out[st] = [];
      out[st].push(items[j]);
    }
    return out;
  }
  function _summaryOpts(opts){
    var o = {includeTruth: false, maxChars: DEFAULT_SUMMARY_CHARS};
    if(typeof opts === "number"){
      o.maxChars = opts;
    } else if(opts && typeof opts === "object"){
      o.includeTruth = opts.includeTruth === true;
      var raw = null;
      if(opts.maxChars != null) raw = opts.maxChars;
      else if(opts.max != null) raw = opts.max;
      else if(opts.maxLength != null) raw = opts.maxLength;
      else if(opts.chars != null) raw = opts.chars;
      else if(opts.limit != null) raw = opts.limit;
      if(raw != null && raw !== "") o.maxChars = Number(raw);
    }
    return o;
  }
  function summary(state, opts){
    var o = _summaryOpts(opts);
    var items = activeItems(state);
    if(!items.length) return "";
    var lines = [];
    for(var i = 0; i < items.length; i++){
      var it = items[i];
      var line = "- [" + (it.id || "") + "] " + it.name + "（" + it.stage + "）";
      if(it.thread) line += " 线头：" + it.thread;
      if(it.trigger) line += "；引爆：" + it.trigger;
      if(o.includeTruth && it.truth) line += "；真相：" + it.truth;
      lines.push(line);
    }
    var text = lines.join("\n");
    if(!isFinite(o.maxChars) || o.maxChars < 0) return text;
    if(o.maxChars <= 0) return "";
    return _truncate(text, o.maxChars);
  }
  function buildReceiptGuide(stages){
    var allowed = [];
    var names = [];
    var src = stages;
    if(src && typeof src === "object" && !Array.isArray(src) && Array.isArray(src.items)) src = src.items;
    if(Array.isArray(src)){
      for(var i = 0; i < src.length; i++){
        var x = src[i];
        if(typeof x === "string"){
          var s = _trim(x);
          if(s && STAGES.indexOf(s) >= 0 && allowed.indexOf(s) < 0) allowed.push(s);
        } else if(x && typeof x === "object"){
          var nm = _trim(x.name);
          if(nm && names.indexOf(nm) < 0) names.push(_clipName(nm));
        }
      }
    }
    if(!allowed.length) allowed = STAGES.slice();
    var guide = "暗线回执：对在册每条暗线，对照其 trigger 和本轮剧情，写出核对后的当前状态；"
      + "只写变化状态，无变化可沿用；按名称回执，不得捏造新线，不建空线。"
      + "状态仅限：" + allowed.join("/") + "。";
    if(names.length) guide += "在册：" + names.join("、") + "。";
    return _truncate(guide, GUIDE_MAX_CHARS);
  }

  return {
    PREFIX: PREFIX,
    STAGES: STAGES,
    MAX_ITEMS: MAX_ITEMS,
    NAME_MAX: NAME_MAX,
    DEFAULT_SUMMARY_CHARS: DEFAULT_SUMMARY_CHARS,
    GUIDE_MAX_CHARS: GUIDE_MAX_CHARS,
    scopeKey: scopeKey,
    emptyState: emptyState,
    normalizeState: normalizeState,
    load: load,
    save: save,
    clear: clear,
    normalizeItem: normalizeItem,
    normalize: normalizeItem,
    validateItem: validateItem,
    validate: validateItem,
    addItem: addItem,
    updateItem: updateItem,
    removeItem: removeItem,
    advanceStage: advanceStage,
    receipt: receipt,
    activeItems: activeItems,
    byStage: byStage,
    summary: summary,
    buildReceiptGuide: buildReceiptGuide
  };
});
