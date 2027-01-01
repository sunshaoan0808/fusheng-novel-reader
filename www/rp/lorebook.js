/* RP_LOREBOOK: Janitor 式世界书完整 schema
 * 对标 Janitor AI webroot PLe(默认条目构造)/TLe(四值逻辑)/NLe(ST 导入归一化)。
 * 条目匹配 + 互斥组过滤 + probability 掷骰 + minMessages 门限 + placement 插入锚定 + ST JSON 导入。
 * 注意: 条目级无 token budget 字段 (Janitor 包内未找到; 控制靠 priority+probability+constant+minMessages+depth)。
 * 纯函数模块, 无 DOM 依赖, 可在 node vm 里单测。
 */
var RP_LOREBOOK = (function(){
"use strict";

/* 次级关键词四值逻辑 (Janitor TLe 枚举, 注意 NOT_ALL=1 / NOT_ANY=2 的非常规编号) */
var SELECTIVE = {AND_ANY: 0, NOT_ALL: 1, NOT_ANY: 2, AND_ALL: 3};
var SELECTIVE_NAMES = ["AND ANY", "AND ALL", "NOT ANY", "NOT ALL"];

/* placement -> prompt 段锚定 (Janitor: personality/scenario/exampleDialogs 之后; before/after 可选) */
var PLACEMENTS = ["default", "personality", "scenario", "exampleDialogs"];
var PLACEMENT_ANCHOR = {personality: "core", scenario: "background", exampleDialogs: "examples"};

/* event3 结构化字段 (Talkie memory_profile_*, 任务第 3 项) 的渲染标签, 集中一处 */
var EVENT_FIELD_LABELS = {
  location: "地点", participants: "参与者", agreements: "约定与任务", type: "类型",
  status: "状态", emotionalTone: "情感基调", attitudeToUser: "对用户的态度",
  relationshipImpact: "关系影响"
};

var LORE_MAX_HITS = 8; /* 单次注入上限: 按 priority 取前 N, 避免触发泛滥 */
var LORE_CONSTANT_MAX = 4; /* 常驻条目独立数量闸，防止常驻吞掉所有触发预算 */
function capConstantEntries(list, diagMap){
  var count = 0;
  return list.filter(function(e){
    if(!e.constant) return true;
    count++;
    if(count <= LORE_CONSTANT_MAX) return true;
    var d = diagMap && diagMap[e.id];
    if(d){ d.selected = false; d.reason = "constant-limit"; }
    return false;
  });
}

function num(v, d){ v = parseFloat(v); return isFinite(v) ? v : d; }
function str(v){ return v == null ? "" : String(v); }
function arrOf(v){ return Array.isArray(v) ? v : (v == null ? [] : [v]); }
function trimStr(x){ return String(x == null ? "" : x).trim(); }
function uid(p){ return (p || "lore") + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36); }

/* token 估算: 与 RP_PROMPT.estTokens 同公式 (lorebook.js 独立可用) */
function estTokens(s){
  s = String(s || "");
  var zh = (s.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  var en = (s.match(/[A-Za-z]+/g) || []).length;
  var rest = Math.max(0, s.length - zh - en * 4);
  return Math.ceil(zh * 1.6 + en * 1.3 + rest * 0.5);
}

/* 归一化单条目。
 * 老字段映射: title->name, trigger_keywords/keys->key, rules->content。
 * 缺字段给 Janitor 默认值 (见规格 1.1 PLe)。priority 由列表位置派生 (priority=index+1)。
 * 老式 priority(越大越先, 数字) 记在 _legacyPriority, 由 normalizeAll 做一次性语义迁移。 */
function loreAnchor(e){
  if(e.stPosition === 4 || e.stPosition === '4') return 'depth:' + (e.depth ?? 4);
  if(e.stPosition === 2 || e.stPosition === 'before_an') return 'authorBefore';
  if(e.stPosition === 3 || e.stPosition === 'after_an') return 'authorAfter';
  if(e.placement === 'personality' && e.placementPosition === 'before') return 'coreBefore';
  return PLACEMENT_ANCHOR[e.placement];
}
function normalize(e, index){
  e = e || {};
  var isLegacyShape = (e.title != null || e.trigger_keywords != null || e.rules != null) &&
                      e.key === undefined && e.name === undefined;
  var keys = e.key !== undefined ? arrOf(e.key)
           : (e.keys !== undefined ? arrOf(e.keys) : arrOf(e.trigger_keywords));
  var keysec = e.keysecondary !== undefined ? arrOf(e.keysecondary) : arrOf(e.secondaryKeys);
  var grp = e.inclusionGroup;
  if(typeof grp === "string") grp = grp.split(/[,，、]/).map(trimStr).filter(Boolean);
  else grp = arrOf(grp).map(trimStr).filter(Boolean);
  var logic = Math.floor(num(e.selectiveLogic, 0));
  if([0, 1, 2, 3].indexOf(logic) < 0) logic = 0;
  var place = PLACEMENTS.indexOf(e.placement) >= 0 ? e.placement : "default";
  var depth = (e.depth === undefined || e.depth === null || e.depth === "") ? null
            : Math.min(10, Math.max(1, Math.floor(num(e.depth, 0))));
  if(depth === 0 || !isFinite(depth)) depth = null;
  var _content = e.content != null ? e.content : e.rules;
  if(Array.isArray(_content)) _content = _content.join("\n"); /* 蒸馏世界书 rules 为数组 */
  return {
    id: e.id || uid("lore"),
    stExtensionKeys: e.stExtensionKeys,
    stId: e.stId, stPosition: e.stPosition,
    name: trimStr(e.name != null ? e.name : e.title),
    enabled: e.enabled !== false && e.disable !== true,
    content: trimStr(_content),
    comment: trimStr(e.comment),
    key: keys.map(trimStr).filter(Boolean),
    selective: e.selective,
    useProbability: e.useProbability,
    disabledProbability: e.disabledProbability,
    keysecondary: keysec.map(trimStr).filter(Boolean),
    selectiveLogic: logic,
    case_sensitive: !!e.case_sensitive,
    matchWholeWords: e.matchWholeWords !== undefined ? !!e.matchWholeWords : true,
    minMessages: Math.max(0, Math.floor(num(e.minMessages, 0))),
    probability: Math.min(100, Math.max(0, num(e.probability, 100))),
    priority: (index || 0) + 1,
    _legacyPriority: (isLegacyShape && typeof e.priority === "number") ? e.priority : null,
    constant: !!e.constant,
    /* 条件门诊断（EJS 渲染后为空 / 显式条件失败 / minMessages 未达），供 build 逐条诊断 */
    _conditionFailed: !!(e._conditionFailed || e.conditionFailed || e.condition === false || e.conditionMet === false || e.disabledByCondition),
    inclusionGroup: grp,
    knowers: arrOf(e.knowers).map(trimStr).filter(Boolean),
    groupWeight: (e.groupWeight === undefined || e.groupWeight === "" || e.groupWeight === null)
                 ? 100 : Math.max(1, num(e.groupWeight, 100)),
    prioritizeInclusion: !!e.prioritizeInclusion,
    keyMatchPriority: !!e.keyMatchPriority,
    placement: place,
    placementPosition: e.placementPosition === "before" ? "before" : "after",
    depth: depth,
    activationMode: e.activationMode || "standard",
    activationScript: str(e.activationScript),
    category: trimStr(e.category) || "other",
    tags: arrOf(e.tags),
    extensions: (e.extensions && typeof e.extensions === "object") ? e.extensions : {}
  };
}

/* 归一化整表: 老式 priority(越大越先) 仅对含老条目的表做一次稳定重排, 然后重算 priority=index+1。
 * 纯新式表 (priority 已由位置派生) 直接按原序重算, 幂等。 */
function normalizeAll(entries){
  var list = (Array.isArray(entries) ? entries : [entries]).filter(Boolean)
    .map(function(e, i){ return normalize(e, i); });
  var hasLegacy = list.some(function(e){ return e._legacyPriority != null; });
  if(hasLegacy){
    list = list.map(function(e, i){ return {e: e, i: i}; }).sort(function(a, b){
      var pa = a.e._legacyPriority == null ? 50 : a.e._legacyPriority; /* 老缺省 50 */
      var pb = b.e._legacyPriority == null ? 50 : b.e._legacyPriority;
      if(pb !== pa) return pb - pa; /* 老语义: 越大越先 */
      return a.i - b.i;
    }).map(function(x, ni){ x.e.priority = ni + 1; return x.e; });
  } else {
    list.forEach(function(e, ni){ e.priority = ni + 1; });
  }
  return list;
}

/* 关键词匹配: /pattern/flags 视为 RegEx (case_sensitive 对正则无效, Janitor ignoredOnRegexKeys);
 * 纯 CJK key 无词边界概念, 子串命中即算 whole word。 */
/* v37 安全: 用户正则来自导入的 ST 卡, 属于不可信输入。JS 无正则超时机制,
 * 灾难性回溯会永久卡死 UI 线程, 故导入/执行前做静态检查。
 * 2026-12-13 审计 P0: 旧三道正则只认分组/分支/相邻量词, 无分组无分支的连续可选
 * 原子重复(40 个 a?)全部放行, 4000 字输入实测 12s 不返回。现统一走下面的
 * rxUnsafe() 小解析器; rp/chat.js applyRegex 内有逐字同源的副本, 两处必须同步
 * 修改(tests/test_redos.js 比对该两处源码并交叉验证判定)。 */
var SAFE_RX_MAX_LEN = 200;
var _rxSafeCache = (typeof Map !== "undefined") ? new Map() : null;
/* ===== ReDoS 静态闸 rxUnsafe: 与 rp/chat.js 内副本逐字一致 ===== */
function rxUnsafe(p){
  p = String(p == null ? "" : p);
  if(!p || p.length > 200) return true;
  var LB = String.fromCharCode(123), RB = String.fromCharCode(125);
  var PROBE = "09azAZ_ -.!\t\r\n中文「」，。";
  var mc = {};
  function mkre(src){
    if(Object.prototype.hasOwnProperty.call(mc, src)) return mc[src];
    var r = null;
    try{ r = new RegExp("^(?:" + src + ")$"); }catch(e){ r = null; }
    return (mc[src] = r);
  }
  function ov(a, b){
    if(a === "." || b === ".") return true;
    var A = mkre(a), B = mkre(b);
    if(!A || !B) return true;
    for(var k = 0; k < PROBE.length; k++){
      var ch = PROBE.charAt(k);
      if(A.test(ch) && B.test(ch)) return true;
    }
    return false;
  }
  function splitAlts(s){
    var out = [], st = 0, depth = 0, i = 0, cls = false;
    for(; i < s.length; i++){
      var c = s.charAt(i);
      if(c === "\\"){ i++; continue; }
      if(cls){ if(c === "]") cls = false; continue; }
      if(c === "["){ cls = true; continue; }
      if(c === "("){ depth++; continue; }
      if(c === ")"){ depth--; continue; }
      if(c === "|" && depth === 0){ out.push(s.slice(st, i)); st = i + 1; }
    }
    out.push(s.slice(st));
    return out;
  }
  function matchParen(s, i){
    var d = 0, cls = false;
    for(; i < s.length; i++){
      var c = s.charAt(i);
      if(c === "\\"){ i++; continue; }
      if(cls){ if(c === "]") cls = false; continue; }
      if(c === "["){ cls = true; continue; }
      if(c === "(") d++;
      else if(c === ")"){ d--; if(!d) return i; }
    }
    return -1;
  }
  function lit(c){
    return "^$.*+?()[]|\\".indexOf(c) >= 0 ? "\\" + c : c;
  }
  function readQ(s, i){
    var c = s.charAt(i);
    if(c === "*") return {min: 0, max: Infinity, len: 1, lazy: false};
    if(c === "+") return {min: 1, max: Infinity, len: 1, lazy: false};
    if(c === "?") return {min: 0, max: 1, len: 1, lazy: false};
    if(c === LB){
      var e = s.indexOf(RB, i);
      if(e < 0) return null;
      var m = /^(\d+)(,(\d*))?$/.exec(s.slice(i + 1, e));
      if(!m) return null;
      return {min: +m[1], max: m[2] ? (m[3] === "" ? Infinity : +m[3]) : +m[1], len: e - i + 1, lazy: false};
    }
    return null;
  }
  function wild(a){ return a === "." || a === "[\\s\\S]" || a === "[\\w\\W]" || a === "[\\d\\D]"; }
  function lax(atom, q){ return !!(q && q.lazy && wild(atom)); }
  function feed(st, atom, q){
    if(q && q.max <= 1 && q.min === 0){
      if(st.optAtom !== null && ov(st.optAtom, atom)) st.opt++;
      else { st.opt = 1; st.optAtom = atom; }
      return st.opt < 6;
    }
    st.opt = 0; st.optAtom = null;
    if(q && q.max > 8){
      if(st.prev !== null && ov(st.prev, atom)){
        if(st.adj){
          /* 相邻无界量词：两段都能吃掉同一批字符 => 回溯爆炸。唯一放行的是
           * ST 极常见的"惰性通配"写法 \s*([\s\S]*?)\s*（至少一侧是惰性通配）。 */
          if(!(lax(st.prev, st.prevQ) || lax(atom, q))) return false;
        } else {
          st.chain++;
          if(st.chain >= 2) return false;
        }
      } else st.chain = 0;
      st.prev = atom; st.prevQ = q; st.adj = true;
      return true;
    }
    if(st.prev !== null){
      if(ov(st.prev, atom)) st.adj = false;
      else { st.prev = null; st.prevQ = null; st.chain = 0; st.adj = false; }
    }
    return true;
  }
  function parseAlt(s, st){
    var i = 0, first = null, hasQ = false, maxQ = 0;
    while(i < s.length){
      var c = s.charAt(i), atom = null, zero = false, q = null;
      if(c === "("){
        var close = matchParen(s, i);
        if(close < 0) return null;
        var j = i + 1, look = false;
        if(s.charAt(j) === "?"){
          var c2 = s.charAt(j + 1);
          if(c2 === ":") j += 2;
          else if(c2 === "=" || c2 === "!"){ look = true; j += 2; }
          else if(c2 === "<"){
            var c3 = s.charAt(j + 2);
            if(c3 === "=" || c3 === "!"){ look = true; j += 3; }
            else {
              var gt = s.indexOf(">", j);
              if(gt < 0 || gt > close) return null;
              look = true; j = gt + 1;
            }
          } else return null;
        }
        var inner = s.slice(j, close);
        var info = parseSeq(inner);
        if(!info) return null;
        if(info.hasQ){ hasQ = true; if(info.maxQ > maxQ) maxQ = info.maxQ; }
        var atomSrc = (info.alt || info.first === null) ? "." : info.first;
        var gq = readQ(s, close + 1);
        i = close + 1;
        if(gq){
          i += gq.len;
          if(s.charAt(i) === "?"){ gq.lazy = true; i++; if(readQ(s, i)) return null; }
          else if(readQ(s, i)) return null;
        }
        if(gq && gq.max > 1 && !look){
          if(info.hasQ && (gq.max > 8 || info.maxQ > 8)) return null;
          if(info.alt && gq.max > 8) return null;
        }
        if(gq){ hasQ = true; if(gq.max > maxQ) maxQ = gq.max; }
        if(look || info.first === null) continue;
        if(gq){ if(!feed(st, atomSrc, gq)) return null; }
        else if(!info.alt){
          var sub = parseAlt(inner, st);
          if(!sub) return null;
        } else {
          if(!feed(st, atomSrc, null)) return null;
        }
        if(first === null) first = atomSrc;
        continue;
      }
      if(c === ")" || c === "|") return null;
      if(c === "\\"){
        var d = s.charAt(i + 1);
        if(!d) return null;
        if(d === "b" || d === "B"){ zero = true; i += 2; }
        else if("dDwWsS".indexOf(d) >= 0){ atom = "\\" + d; i += 2; }
        else if(d >= "1" && d <= "9"){ atom = "."; i += 2; while(/[0-9]/.test(s.charAt(i))) i++; }
        else if(d === "k"){ atom = "."; var e1 = s.indexOf(">", i); i = e1 < 0 ? i + 2 : e1 + 1; }
        else if(d === "p" || d === "P"){ atom = "."; var e2 = s.indexOf(RB, i); i = e2 < 0 ? i + 2 : e2 + 1; }
        else if(d === "u"){ atom = s.slice(i, i + 6); i += 6; }
        else if(d === "x"){ atom = s.slice(i, i + 4); i += 4; }
        else if(d === "c"){ atom = s.slice(i, i + 3); i += 3; }
        else { atom = "\\" + d; i += 2; }
      } else if(c === "["){
        var j2 = i + 1;
        if(s.charAt(j2) === "^") j2++;
        while(j2 < s.length && s.charAt(j2) !== "]"){
          j2 += (s.charAt(j2) === "\\") ? 2 : 1;
        }
        if(j2 >= s.length) return null;
        atom = s.slice(i, j2 + 1); i = j2 + 1;
      } else if(c === "."){ atom = "."; i++; }
      else if(c === "^" || c === "$"){ zero = true; i++; }
      else { atom = lit(c); i++; }
      var q2 = readQ(s, i);
      if(q2){
        i += q2.len;
        if(s.charAt(i) === "?"){ q2.lazy = true; i++; }
        if(readQ(s, i)) return null;
        hasQ = true; if(q2.max > maxQ) maxQ = q2.max;
        if(!zero && !feed(st, atom, q2)) return null;
      } else if(!zero){
        if(!feed(st, atom, null)) return null;
      }
      if(!zero && first === null) first = atom;
    }
    return {first: first, hasQ: hasQ, maxQ: maxQ};
  }
  function parseSeq(seq){
    var alts = splitAlts(seq), alt = alts.length > 1, first = null, hasQ = false, maxQ = 0;
    for(var k = 0; k < alts.length; k++){
      var st = {prev: null, prevQ: null, adj: false, chain: 0, opt: 0, optAtom: null};
      var r = parseAlt(alts[k], st);
      if(!r) return null;
      if(first === null && r.first !== null && r.first !== undefined) first = r.first;
      if(r.hasQ) hasQ = true;
      if(r.maxQ > maxQ) maxQ = r.maxQ;
    }
    return {first: first, alt: alt, hasQ: hasQ, maxQ: maxQ};
  }
  if(!parseSeq(p)) return true;
  return false;
}
/* ===== ReDoS 静态闸 rxUnsafe 结束 ===== */
function safeRegexCheck(pattern){
  var p = String(pattern == null ? "" : pattern);
  if(!p || p.length > SAFE_RX_MAX_LEN) return false;
  if(_rxSafeCache && _rxSafeCache.has(p)) return _rxSafeCache.get(p);
  var ok = !rxUnsafe(p);
  if(_rxSafeCache){
    if(_rxSafeCache.size > 500) _rxSafeCache.clear();
    _rxSafeCache.set(p, ok);
  }
  return ok;
}
var _rxCompileCache = (typeof Map !== "undefined") ? new Map() : null;
/* 匹配用文本截断: 世界书只看近期上下文, 正则路径只喂末 4000 字符,
 * 把最坏回溯成本从"全文长度"压到常量级。 */
var RX_TEXT_MAX = 4000;
/* 同一次匹配中 text 会被每个词条反复 toLowerCase, 这里只算一次 */
var _lcSrc = null, _lcOut = null;
function lowerCached(t){
  t = str(t);
  if(t === _lcSrc) return _lcOut;
  _lcSrc = t; _lcOut = t.toLowerCase();
  return _lcOut;
}
function parseRegexKey(k){
  k = trimStr(k);
  if(k.length < 2 || k.charAt(0) !== "/") return null;
  var last = k.lastIndexOf("/");
  if(last <= 0) return null;
  var body = k.slice(1, last);
  if(!body) return null;                       /* "//" 会编译成恒真空正则, 拒绝 */
  if(!safeRegexCheck(body)) return null;       /* ReDoS 形态直接不生效 */
  var flags = k.slice(last + 1);
  if(!/^[gimsuy]*$/.test(flags)) return null;
  var sig = body + "\u0000" + flags;
  if(_rxCompileCache && _rxCompileCache.has(sig)) return _rxCompileCache.get(sig);
  var rx = null;
  try { rx = new RegExp(body, flags); }
  catch(e){ rx = null; }
  if(_rxCompileCache){
    if(_rxCompileCache.size > 500) _rxCompileCache.clear();
    _rxCompileCache.set(sig, rx);
  }
  return rx;
}
function escRe(s){ return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function keyMatches(k, text, opts){
  opts = opts || {};
  k = trimStr(k); text = str(text);
  if(!k) return false;
  var rx = parseRegexKey(k);
  if(rx){
    var scan = text.length > RX_TEXT_MAX ? text.slice(-RX_TEXT_MAX) : text;
    return rx.test(scan);
  }
  var key = k, t = text;
  if(!opts.case_sensitive){ key = key.toLowerCase(); t = lowerCached(text); }
  if(t.indexOf(key) < 0) return false;
  if(!opts.matchWholeWords) return true;
  if(!/[A-Za-z0-9_]/.test(key)) return true; /* CJK 等无词边界: 子串即整词 */
  var re = new RegExp("\\b" + escRe(key) + "\\b", opts.case_sensitive ? "" : "i");
  return re.test(text);
}

/* 单条目求值: 返回 -1=未命中; 否则返回命中的主关键词数 (constant 返回 0)。 */
function evalEntry(e, text){
  if(e.constant) return 0;
  var pHits = e.key.filter(function(k){ return keyMatches(k, text, e); }).length;
  if(!pHits) return -1;
  var sec = e.selective === false ? [] : e.keysecondary;
  if(sec.length){
    var sHits = sec.filter(function(k){ return keyMatches(k, text, e); }).length;
    var L = e.selectiveLogic;
    if(L === SELECTIVE.AND_ANY && !sHits) return -1;                    /* 任一次级命中才纳入 */
    if(L === SELECTIVE.AND_ALL && sHits !== sec.length) return -1;     /* 全部命中才纳入 */
    if(L === SELECTIVE.NOT_ANY && sHits > 0) return -1;                /* 任一命中即排除 */
    if(L === SELECTIVE.NOT_ALL && sHits === sec.length) return -1;     /* 全命中才排除 */
  }
  return pHits;
}

/* 带原因码的单条目求值（A1 诊断）: 区分主词未命中 vs 辅词不符 */
function evalEntryDiag(e, text){
  if(e.constant) return {ok: true, m: 0, primaryHits: [], secondaryHits: [], reason: "matched"};
  var pHitsArr = e.key.filter(function(k){ return keyMatches(k, text, e); });
  if(!pHitsArr.length) return {ok: false, reason: "no-primary-hit", primaryHits: [], secondaryHits: []};
  var sec = e.selective === false ? [] : e.keysecondary, sHitsArr = [];
  if(sec.length){
    sHitsArr = sec.filter(function(k){ return keyMatches(k, text, e); });
    var L = e.selectiveLogic;
    var fail = (L === SELECTIVE.AND_ANY && !sHitsArr.length) ||
      (L === SELECTIVE.AND_ALL && sHitsArr.length !== sec.length) ||
      (L === SELECTIVE.NOT_ANY && sHitsArr.length > 0) ||
      (L === SELECTIVE.NOT_ALL && sHitsArr.length === sec.length);
    if(fail) return {ok: false, reason: "secondary-failed", primaryHits: pHitsArr, secondaryHits: sHitsArr};
  }
  return {ok: true, m: pHitsArr.length, primaryHits: pHitsArr, secondaryHits: sHitsArr, reason: "matched"};
}

/* 互斥组过滤: 每组只激活一条 (groupWeight 加权随机; prioritizeInclusion 时按 priority 取首)。 */
function filterGroups(list){
  var groups = {}, nogroup = [];
  list.forEach(function(e){
    if(e.constant || !e.inclusionGroup.length){ nogroup.push(e); return; }
    e.inclusionGroup.forEach(function(g){ (groups[g] = groups[g] || []).push(e); });
  });
  var picked = {}, pickedList = [];
  Object.keys(groups).forEach(function(g){
    var cands = groups[g].filter(function(e){ return !picked[e.id]; });
    if(!cands.length) return;
    var win;
    if(cands[0].prioritizeInclusion){
      win = cands.slice().sort(function(a, b){ return a.priority - b.priority; })[0];
    } else {
      var total = 0;
      cands.forEach(function(e){ total += (e.groupWeight || 100); });
      var r = Math.random() * total, acc = 0;
      win = cands[cands.length - 1];
      for(var i = 0; i < cands.length; i++){
        acc += (cands[i].groupWeight || 100);
        if(r < acc){ win = cands[i]; break; }
      }
    }
    picked[win.id] = true;
    pickedList.push(win);
  });
  var fin = nogroup.concat(pickedList);
  fin.sort(function(a, b){ return a.priority - b.priority; });
  return fin;
}

function postFilter(list){
  /* keyMatchPriority: 按命中关键词数优先, 再按 priority (小的强)。 */
  list.sort(function(a, b){
    var ka = a.keyMatchPriority ? -(a._m || 0) : 0;
    var kb = b.keyMatchPriority ? -(b._m || 0) : 0;
    if(ka !== kb) return ka - kb;
    return a.priority - b.priority;
  });
  /* probability 掷骰 (百分制; constant 恒中) */
  list = list.filter(function(e){
    if(e.constant) return true;
    if(e.probability >= 100) return true;
    if(e.probability <= 0) return false;
    return Math.random() * 100 < e.probability;
  });
  return filterGroups(list);
}

/* 匹配内核（保留逐条诊断）: isMessages=true 时每条目用 depth 扫描最近 N 条消息。 */
function matchDiag(entries, textOrMessages, msgCount, isMessages){
  var list = normalizeAll(entries);
  var msgs = isMessages ? (textOrMessages || []).map(function(m){
    return typeof m === "string" ? m : str(m && m.content);
  }) : null;
  var plainText = isMessages ? "" : str(textOrMessages);
  var textByDepth = {};
  var pre = [], diagMap = {};
  list.forEach(function(e){
    var d = {
      id: e.id, name: e.name, title: e.name, enabled: e.enabled,
      constant: e.constant, priority: e.priority, placement: e.placement,
      sourcePath: "lorebook#" + e.id,
      reason: "", reasonDetail: "", primaryHits: [], secondaryHits: [], hits: [],
      tokens: 0, selected: false
    };
    d.tokens = estTokens("- 《" + (e.name || "无标题") + "》：" + e.content);
    diagMap[e.id] = d;
    if(!e.enabled){ d.reason = "disabled"; return; }
    if(e._conditionFailed){ d.reason = "condition-failed"; return; }
    if(!e.constant && e.minMessages > 0 && msgCount != null && msgCount < e.minMessages){
      d.reason = "condition-failed"; d.reasonDetail = "min-messages"; return;
    }
    var text = plainText;
    if(isMessages && !e.constant){
      var dep = e.depth || 4;
      if(!Object.prototype.hasOwnProperty.call(textByDepth, dep)){
        textByDepth[dep] = msgs.slice(-dep).join("\n");
      }
      text = textByDepth[dep];
    }
    var r = evalEntryDiag(e, text);
    d.primaryHits = r.primaryHits || [];
    d.secondaryHits = r.secondaryHits || [];
    if(!r.ok){ d.reason = r.reason; return; }
    e._m = r.m;
    pre.push(e);
  });
  var finalList = postFilter(pre);
  var finalSet = {};
  finalList.forEach(function(e){ finalSet[e.id] = 1; });
  pre.forEach(function(e){
    var d = diagMap[e.id];
    if(finalSet[e.id]){
      d.reason = "matched"; d.selected = true;
      d.hits = (d.primaryHits || []).concat(d.secondaryHits || []);
    } else {
      d.reason = (e.probability < 100) ? "probability-rejected" : "group-filtered";
    }
  });
  return {list: list, matched: finalList, diags: list.map(function(e){ return diagMap[e.id]; })};
}

/* 匹配: entries 原始条目数组; text 文本(或消息数组, 见 matchMessages); msgCount 聊天消息数(供 minMessages)。 */
function match(entries, text, msgCount){
  return matchDiag(entries, text, msgCount, false).matched;
}

/* 按消息数组匹配: 每条目用 depth (默认 4) 决定扫描最近 N 条消息。 */
function matchMessages(entries, messages, msgCount){
  return matchDiag(entries, messages, msgCount, true).matched;
}

/* 组装注入文本: textOrMessages 可为字符串或消息数组。
 * 返回 {text, placed:{anchor->文本}, hits:[{title, probability, priority}]}。
 * placement != default 的条目进 placed, 由调用方拼到对应 prompt 段 (personality->core 等)。 */
function build(entries, textOrMessages, budgetTokens, msgCount, estFn, opts){
  estFn = estFn || estTokens;
  budgetTokens = Math.max(0, num(budgetTokens, 0));
  var isMessages = Array.isArray(textOrMessages);
  var res = matchDiag(entries, textOrMessages, msgCount, isMessages);
  var __maxHits = (opts && opts.maxHits != null && isFinite(+opts.maxHits)) ? Math.max(1, Math.min(60, Math.floor(+opts.maxHits))) : LORE_MAX_HITS;
  var matched = res.matched;
  var diagMap = {};
  res.diags.forEach(function(d){ diagMap[d.id] = d; });
  var lines = [], lineDiags = [], placed = {}, hits = [], placedHits = [], used = 0;
  /* 可选有界递归扫描：初始命中条目的 content 里若命中另一条世界书关键词，
   * 再带入下一层；默认 maxDepth=2 / maxExtra=4，防止条目链无限膨胀。
   * 未传 opts.recursive 或关闭时行为与旧版完全一致。 */
  try{
    var __rcOpt = (opts && opts.recursive != null) ? opts.recursive : null;
    if(__rcOpt){
      var __rc = normalizeRecursiveCfg(__rcOpt === true ? loadRecursiveCfg() : __rcOpt);
      if(__rc.enabled){
        var __list = normalizeAll(entries);
        var __seen = {};
        function __loreKey(e){ return String((e && (e.name || e.title)) || "") + "|" + String((e && e.content) || "").slice(0, 60); }
        matched.forEach(function(e){ __seen[__loreKey(e)] = 1; });
        var __frontier = matched.slice(), __added = [];
        for(var __depth = 0; __depth < __rc.maxDepth && __added.length < __rc.maxExtra && __frontier.length; __depth++){
          var __next = [];
          for(var __pi = 0; __pi < __frontier.length && __added.length < __rc.maxExtra; __pi++){
            var __seed = String((__frontier[__pi] && __frontier[__pi].content) || "");
            if(!__seed) continue;
            for(var __li = 0; __li < __list.length && __added.length < __rc.maxExtra; __li++){
              var __e = __list[__li];
              if(!__e || !__e.enabled || __e.constant) continue;
              var __k = __loreKey(__e);
              if(__seen[__k]) continue;
              if(__e.minMessages > 0 && msgCount != null && msgCount < __e.minMessages) continue;
              if(evalEntry(__e, __seed) < 0) continue;
              __seen[__k] = 1;
              __added.push(__e); __next.push(__e);
            }
          }
          __frontier = __next;
        }
        if(__added.length) matched = matched.concat(__added);
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  matched = capConstantEntries(matched, diagMap);
  matched.forEach(function(e){
    var d = diagMap[e.id];
    var line = "- 《" + (e.name || "无标题") + "》：" + e.content;
    var tok = estFn(line);
    if(d) d.tokens = tok;
    if(hits.length + placedHits.length >= __maxHits){
      if(d && d.selected){ d.selected = false; d.reason = "hit-limit"; }
      return;
    }
    if(used + tok > budgetTokens){
      if(d){ d.selected = false; d.reason = "budget-exceeded"; d.tokens = tok; }
      return;
    }
    used += tok;
    var anchor = loreAnchor(e);
    if(anchor){
      var cur = placed[anchor] || "";
      placed[anchor] = e.placementPosition === "before"
        ? line + (cur ? "\n" + cur : "")
        : (cur ? cur + "\n" : "") + line;
      placedHits.push({title: e.name || "无标题", probability: e.probability, priority: e.priority});
    } else {
      lines.push(line); lineDiags.push(d);
    }
    hits.push({title: e.name || "无标题", probability: e.probability, priority: e.priority});
  });
  var keptHits = hits.slice();
  /* 预算覆盖默认段与锚定段，used 只统计最终接受的每条正文一次，避免 placed 重复计数 */
  return {text: lines.join("\n"), placed: placed, hits: keptHits, diagnostics: res.diags,
    used: used, budget: budgetTokens, hitLimit: LORE_MAX_HITS, constantLimit: LORE_CONSTANT_MAX};
}

/* ===== 试跑 (dry run): 同一匹配内核, 但确定性 + 逐条原因, 不写任何状态 =====
 * 与真跑的差异仅三处, 均为“预览可见性”服务:
 *   1) probability 不掷骰 —— 掷骰会让预览每次不同, 用户无法据此排查;
 *      所以概率 >0 的条目照常入选并暴露 probability 供 UI 提示“真跑会掷骰”。
 *   2) 互斥组按 prioritizeInclusion/priority 确定性选一条 (与 filterGroups 优先分支同口径)。
 *   3) 知情人隔离 (knowers) 在预览里显式给出 knower-filtered 原因;
 *      真跑时该过滤发生在 prompt.js 的 loreForKnower (进内核之前), 试跑需要自己算。
 * 预算/单轮上限/placement 与 build 同一段算法, 保证“预览=真注入”。 */
function dryRun(entries, textOrMessages, opts){
  opts = opts || {};
  var budgetTokens = Math.max(0, num(opts.budget, 900));
  var knower = trimStr(opts.knower);
  var isMessages = Array.isArray(textOrMessages);
  var msgCount = opts.msgCount != null ? opts.msgCount : (isMessages ? textOrMessages.length : null);
  var list = normalizeAll(entries);
  var msgs = isMessages ? textOrMessages.map(function(m){
    return typeof m === "string" ? m : str(m && m.content);
  }) : null;
  var plainText = isMessages ? msgs.join("\n") : str(textOrMessages);
  var textByDepth = {};
  var diags = [], pre = [], diagMap = {};
  list.forEach(function(e){
    var scan = plainText;
    if(isMessages && !e.constant){
      var dep = e.depth || 4;
      if(!Object.prototype.hasOwnProperty.call(textByDepth, dep))
        textByDepth[dep] = msgs.slice(-dep).join("\n");
      scan = textByDepth[dep];
    }
    var d = {
      id: e.id, name: e.name, title: e.name, enabled: e.enabled,
      constant: e.constant, priority: e.priority, placement: e.placement,
      placementPosition: e.placementPosition, depth: e.depth,
      sourcePath: "lorebook#" + e.id,
      reason: "", reasonDetail: "", primaryHits: [], secondaryHits: [], hits: [],
      tokens: estTokens("- 《" + (e.name || "无标题") + "》：" + e.content),
      selected: false, probability: e.probability,
      knowers: e.knowers.slice(), inclusionGroup: e.inclusionGroup.slice()
    };
    diags.push(d); diagMap[e.id] = d;
    if(!e.enabled){ d.reason = "disabled"; return; }
    if(e._conditionFailed){ d.reason = "condition-failed"; return; }
    if(e.minMessages > 0 && msgCount != null && msgCount < e.minMessages){
      d.reason = "condition-failed"; d.reasonDetail = "min-messages"; return;
    }
    /* 知情人隔离: 与 prompt.js loreForKnower 同口径 (名单空=人人可知) */
    if(e.knowers.length && (!knower || e.knowers.indexOf(knower) < 0)){
      d.reason = "knower-filtered"; return;
    }
    var r = evalEntryDiag(e, scan);
    d.primaryHits = r.primaryHits || [];
    d.secondaryHits = r.secondaryHits || [];
    if(!r.ok){ d.reason = r.reason; return; }
    if(e.probability <= 0){ d.reason = "probability-rejected"; return; }
    e._m = r.m;
    pre.push(e);
  });
  /* 排序同 postFilter (keyMatchPriority → priority), 但无 probability 掷骰 */
  pre.sort(function(a, b){
    var ka = a.keyMatchPriority ? -(a._m || 0) : 0;
    var kb = b.keyMatchPriority ? -(b._m || 0) : 0;
    if(ka !== kb) return ka - kb;
    return a.priority - b.priority;
  });
  /* 互斥组: 确定性 (prioritizeInclusion 或 priority 最小者胜, 平局取靠前) */
  var groupWinner = {};
  pre.forEach(function(e){
    e.inclusionGroup.forEach(function(g){
      var w = groupWinner[g];
      if(w == null){ groupWinner[g] = e; return; }
      var better = (e.prioritizeInclusion && !w.prioritizeInclusion) ||
        (e.prioritizeInclusion === w.prioritizeInclusion && e.priority < w.priority);
      if(better) groupWinner[g] = e;
    });
  });
  var kept = pre.filter(function(e){
    if(!e.inclusionGroup.length) return true;
    return e.inclusionGroup.every(function(g){ return groupWinner[g] === e; });
  });
  kept = capConstantEntries(kept, diagMap);
  var keptSet = {};
  kept.forEach(function(e){ keptSet[e.id] = 1; });
  pre.forEach(function(e){
    var d = diagMap[e.id];
    if(!d) return;
    if(keptSet[e.id]){
      d.reason = "matched"; d.selected = true;
      d.hits = (d.primaryHits || []).concat(d.secondaryHits || []);
    } else if(d.reason !== "constant-limit") d.reason = "group-filtered";
  });
  /* 单轮上限 + 总预算裁剪: 默认段与锚定段共用同一计数 */
  var lines = [], placed = {}, slotCount = 0, used = 0, out = [];
  kept.forEach(function(e){
    var d = diagMap[e.id];
    var line = "- 《" + (e.name || "无标题") + "》：" + e.content;
    var tk = estTokens(line);
    if(slotCount >= LORE_MAX_HITS){
      if(d){ d.selected = false; d.reason = "hit-limit"; }
      return;
    }
    if(used + tk > budgetTokens){
      if(d){ d.selected = false; d.reason = "budget-exceeded"; d.tokens = tk; }
      return;
    }
    used += tk; slotCount++;
    var anchor = loreAnchor(e);
    if(anchor){
      var cur = placed[anchor] || "";
      placed[anchor] = e.placementPosition === "before"
        ? line + (cur ? "\n" + cur : "")
        : (cur ? cur + "\n" : "") + line;
    }else{ lines.push(line); }
  });
  return {
    sample: plainText, isMessages: !!isMessages, knower: knower, msgCount: msgCount,
    budget: budgetTokens, used: used, hitLimit: LORE_MAX_HITS, constantLimit: LORE_CONSTANT_MAX, hitCount: slotCount,
    text: lines.join("\n"), placed: placed, diagnostics: diags,
    selected: diags.filter(function(d){ return d.selected; }).map(function(d){
      return {id: d.id, name: d.name, title: d.title, tokens: d.tokens,
        sourcePath: d.sourcePath, hits: d.hits, placement: d.placement};
    })
  };
}

/* ST 世界书 JSON -> 本机条目 (别名映射见规格 1.5 NLe; 缺字段走 Janitor 默认)。
 * 接受 {entries: {...}|[...]}; priority 一律由列表位置派生。 */
/* ST position 语义映射到本机 placement/placementPosition。
 * ST 经典: 0=角色定义前 1=角色定义后 2=作者注前 3=作者注后 4=按depth;
 * RisuAI 系变体(真实卡实证): "before_char"/"after_char" 字符串。 */
function mapStPosition(p){
  if(typeof p === "string"){
    var s = p.toLowerCase();
    if(s === "before_char") return {placement: "personality", placementPosition: "before"};
    if(s === "after_char") return {placement: "personality", placementPosition: "after"};
    if(s === "before_an") return {placement: "default", placementPosition: "before"};
    if(s === "after_an") return {placement: "default", placementPosition: "after"};
    return null;
  }
  if(typeof p === "number" && isFinite(p)){
    if(p === 0) return {placement: "personality", placementPosition: "before"};
    if(p === 1) return {placement: "personality", placementPosition: "after"};
    if(p === 2) return {placement: "default", placementPosition: "before"};
    if(p === 3) return {placement: "default", placementPosition: "after"};
    if(p === 4) return {placement: "default", placementPosition: "after"};
  }
  return null;
}
function importST(d){
  var raw = d && d.entries;
  if(!raw) return null;
  var list = Array.isArray(raw) ? raw.slice() : Object.keys(raw).map(function(k){ return raw[k]; });
  /* 真实卡的经典 ST 字段常藏在 extensions 里(如 selectiveLogic/group/depth), 顶层用变体名;
   * insertion_order/order/display_index 决定条目顺序(越小越靠前), 缺省保持原序(稳定排序)。 */
  list = list.map(function(e, i){ return {e: e, i: i}; }).sort(function(a, b){
    var ka = firstVal(a.e && a.e.insertion_order, a.e && a.e.order,
                       a.e && a.e.extensions && a.e.extensions.display_index);
    var kb = firstVal(b.e && b.e.insertion_order, b.e && b.e.order,
                       b.e && b.e.extensions && b.e.extensions.display_index);
    var na = (ka === undefined || ka === null || ka === "") ? Infinity : +ka;
    var nb = (kb === undefined || kb === null || kb === "") ? Infinity : +kb;
    if(na !== nb) return na - nb;
    return a.i - b.i;
  }).map(function(x){ return x.e; });
  var out = [];
  list.forEach(function(e){
    if(!e) return;
    var ext = (e.extensions && typeof e.extensions === "object") ? e.extensions : {};
    var content = firstStr(e.content, e.entry, e.text);
    if(!content) return;
    var keys = splitKeys(firstVal(e.key, e.keys, e.keywords));
    var secs = splitKeys(firstVal(e.keysecondary, e.secondaryKeys, e.secondary_keys));
    var grpRaw = firstVal(e.inclusionGroup, e.group, ext.group);
    var mw = firstVal(e.matchWholeWords, e.match_whole_word, e.matchWholeWord, ext.match_whole_words);
    var pos = mapStPosition(firstVal(e.position, ext.position));
    /* 顶层布尔开关优先，与独立书导出一致；缺失时兼容卡内扩展。 */
    var useProb = typeof e.useProbability === "boolean" ? e.useProbability : ext.useProbability;
    var prob = useProb === false ? 100 : firstVal(e.probability, ext.probability);
    var mergedExt = {};
    /* 安全审计 F-P1: 扩展来自导入卡(不可信), JSON 里的 __proto__ 自有键会在
     * 赋值时改掉目标对象原型(读缺失字段拿到伪造值); constructor/prototype 同理
     * 属于不该从卡片带到本地对象的键。只拷自有键并跳过这三个保留名。 */
    Object.keys(ext).forEach(function(k){
      if(k === "__proto__" || k === "constructor" || k === "prototype") return;
      mergedExt[k] = ext[k];
    });
    /* use_regex=true 但 key 不是 /re/flags 写法时, 本机仍按字面匹配(限制, 已注明) */
    if(e.use_regex !== undefined) mergedExt.use_regex = e.use_regex;
    /* NLe 的 matchWholeWords 缺省为 false (PLe 为 true), 此处忠实还原 */
    out.push(normalize({
      id: uid("st"),
      stId: firstVal(e.id, e.uid), stPosition: firstVal(e.position, ext.position),
      name: firstStr(e.name, e.title),
      content: content,
      comment: firstStr(e.comment, e.notes),
      key: keys,
      selective: e.selective,
      useProbability: useProb,
      disabledProbability: useProb === false ? firstVal(e.probability, ext.probability) : undefined,
      keysecondary: secs,
      enabled: e.enabled !== undefined ? !!e.enabled
             : (e.active !== undefined ? !!e.active
             : (e.disable !== undefined ? !e.disable : true)),
      case_sensitive: !!(firstVal(e.case_sensitive, e.caseSensitive, ext.case_sensitive)),
      matchWholeWords: mw === undefined ? false : !!mw,
      inclusionGroup: grpRaw,
      constant: !!e.constant,
      probability: prob,
      minMessages: e.minMessages,
      selectiveLogic: firstVal(e.selectiveLogic, ext.selectiveLogic),
      groupWeight: firstVal(e.groupWeight, ext.groupWeight, ext.group_weight),
      /* 内部字段 > 经典字段 > 扩展；null/空串为缺失，显式 false 不可吞。 */
      prioritizeInclusion: [e.prioritizeInclusion, e.groupOverride, ext.prioritizeInclusion, ext.groupOverride, ext.group_override]
        .filter(function(v){ return v != null && v !== ""; })[0],
      keyMatchPriority: e.keyMatchPriority,
      placement: e.placement || pos?.placement,
      placementPosition: e.placementPosition || pos?.placementPosition,
      depth: firstVal(e.depth, ext.depth),
      category: e.category,
      stExtensionKeys: Object.keys(mergedExt),
      extensions: mergedExt
    }, out.length));
  });
  return out.length ? out : null;
}
function firstVal(){
  for(var i = 0; i < arguments.length; i++){
    if(arguments[i] !== undefined) return arguments[i];
  }
  return undefined;
}
function firstStr(){
  for(var i = 0; i < arguments.length; i++){
    var v = arguments[i];
    if(v != null && String(v).trim() !== "") return String(v).trim();
  }
  return "";
}
function splitKeys(v){
  var a = Array.isArray(v) ? v : (typeof v === "string" ? v.split(/[,，、]/)
                : (v == null ? [] : [v]));
  return a.map(trimStr).filter(Boolean);
}

  /* ST 经典位置使用数字；本机专有锚点另存，外部降级到角色前后。 */
function placementToStPosition(e){
  var aliases = ['before_char','after_char','before_an','after_an'];
  var index = aliases.indexOf(e.stPosition);
  if(index >= 0) return index;
  if(Number.isInteger(e.stPosition)) return e.stPosition;
  if(e.placement === 'default' && e.depth != null) return 4;
  return e.placementPosition === 'before' ? 0 : 1;
}

/* 本机条目 -> SillyTavern 世界书 JSON (importST 的逆操作)。
 * 写 ST 经典 schema: {entries: {uid: {uid,key,keysecondary,comment,content,
 * constant,selective,selectiveLogic,order,position,disable,probability,
 * useProbability,depth,group,groupOverride,groupWeight,caseSensitive,
 * matchWholeWords,extensions}}}。
 * placement/placementPosition/depth 同时原样写出, 供本机重导入还原
 * (ST 会忽略它不认识的顶层字段)。 */
function exportST(list){
  var entries = {};
  (list || []).forEach(function(raw, i){
    var e = normalize(raw, i);
    var uid = str(e.id) || ("lore" + i);
    var prob = (e.probability == null ? 100 : +e.probability);
    var grp = (e.inclusionGroup || []).join(",");
    entries[uid] = {
      uid: e.stId ?? uid,
      key: e.key || [],
      keysecondary: e.keysecondary || [],
      comment: e.comment || "",
      content: e.content || "",
      constant: !!e.constant,
      selective: typeof e.selective === 'boolean' ? e.selective : (e.keysecondary || []).length > 0,
      selectiveLogic: (e.selectiveLogic == null ? 0 : +e.selectiveLogic),
      order: (e.priority == null ? (i + 1) : +e.priority),
      position: placementToStPosition(e),
      disable: e.enabled === false,
      probability: e.useProbability === false && e.disabledProbability != null ? e.disabledProbability : prob,
      useProbability: typeof e.useProbability === 'boolean' ? e.useProbability : prob < 100,
      depth: (e.depth == null ? null : +e.depth),
      group: grp,
      groupOverride: !!e.prioritizeInclusion,
      groupWeight: (e.groupWeight == null ? 100 : +e.groupWeight),
      caseSensitive: !!e.case_sensitive,
      matchWholeWords: !!e.matchWholeWords,
      placement: e.placement || "default",
      placementPosition: e.placementPosition || "after",
      extensions: {...e.extensions}
    };
    var item = entries[uid];
    Object.assign(item.extensions, {
      position:item.position, depth:item.depth, probability:item.probability,
      useProbability:item.useProbability, selectiveLogic:item.selectiveLogic,
      group:item.group, group_weight:item.groupWeight, group_override:item.groupOverride,
      case_sensitive:item.caseSensitive, match_whole_words:item.matchWholeWords
    });
  });
  return {entries: entries};
}

var RECURSIVE_KEY = "nd_rp_lore_recursive_v1";
function normalizeRecursiveCfg(c){
  c = (c && typeof c === "object") ? c : {};
  var d = Math.max(0, Math.min(4, parseInt(c.maxDepth, 10)));
  if(!isFinite(d)) d = 2;
  var x = Math.max(0, Math.min(12, parseInt(c.maxExtra, 10)));
  if(!isFinite(x)) x = 4;
  return { enabled: c.enabled !== false, maxDepth: d, maxExtra: x };
}
function loadRecursiveCfg(){
  try{
    if(typeof localStorage === "undefined") return normalizeRecursiveCfg({});
    var raw = localStorage.getItem(RECURSIVE_KEY);
    return normalizeRecursiveCfg(raw ? JSON.parse(raw) : {});
  }catch(e){ return normalizeRecursiveCfg({}); }
}
return {
  SELECTIVE: SELECTIVE,
  SELECTIVE_NAMES: SELECTIVE_NAMES,
  PLACEMENTS: PLACEMENTS,
  PLACEMENT_ANCHOR: PLACEMENT_ANCHOR,
  EVENT_FIELD_LABELS: EVENT_FIELD_LABELS,
  LORE_MAX_HITS: LORE_MAX_HITS,
  LORE_CONSTANT_MAX: LORE_CONSTANT_MAX,
  RECURSIVE_KEY: RECURSIVE_KEY,
  normalizeRecursiveCfg: normalizeRecursiveCfg,
  loadRecursiveCfg: loadRecursiveCfg,
  normalize: normalize,
  normalizeAll: normalizeAll,
  keyMatches: keyMatches,
  match: match,
  matchMessages: matchMessages,
  build: build,
  matchDiag: matchDiag,
  dryRun: dryRun,
  importST: importST,
  exportST: exportST,
  estTokens: estTokens
};
})();
