/* ST 预设(酒馆 preset)导入与组装。
 * 覆盖: SillyTavern 文本预设 JSON(含 prompts 数组)。导入后按条目顺序组装 prompt,
 * marker 条目( personaDescription / charDescription / charPersonality / scenario /
 * dialogueExamples / worldInfoBefore / worldInfoAfter / chatHistory )替换为 App 侧
 * 对应内容, 其余 enabled 条目按 role 注入。
 *
 * v2 (2026-10-01):
 * - 保留全部条目(含 disabled)及其 enabled 状态, 设置页可逐条开关并持久化。
 * - 变量宏按条目顺序在单次组装内求值: setvar/getvar/addvar/incvar/decvar
 *   (局部) + setglobalvar/getglobalvar (全局, localStorage 持久化)。
 *   另支持 MoM 实测出现的全部宏: trim/newline/pick/random/user/char/
 *   time/date/weekday/lastUserMessage/注释。未知宏剥离。
 * - v2 范围保留: injection_position=chat 的深度注入暂不支持(实测 MoM 预设中没有)。
 * - v3 (2026-10-03): ST 任意组合。assemble() 支持 injection_position=chat 按
 *   injection_depth 注入历史(0=紧贴末尾); 新增条目增删改排 API
 *   (addEntry/updateEntry/moveEntry/deleteEntry), 自定义条目走同一套组装与宏求值。
 */
/* ReDoS 静态闸（与 rp/lorebook.js、rp/chat.js 同源；ST 预设/角色卡正则长度上限 4000）。
 * rxUnsafe(p) === true 表示模式不安全（空/超长/灾难性回溯形态）。 */
var ND_RX_UNSAFE = (function(){
"use strict";
function rxUnsafe(p){
  p = String(p == null ? "" : p);
  if(!p || p.length > 4000) return true;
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
return rxUnsafe;
})();
function ND_PARSE_REGEX(r){
  var s = String((r && r.findRegex != null) ? r.findRegex : "");
  var flags = "";
  var m = s.match(/^\/([\s\S]*)\/([a-z]*)$/);
  if(m){ s = m[1]; flags = m[2] || ""; }
  flags = flags.replace(/[^gimsuy]/g, "");
  if(!s) return null;
  if(s.length > 4000 || ND_RX_UNSAFE(s)) return null;
  try{ new RegExp(s, flags); }catch(e){ return null; }
  return {pattern: s, flags: flags};
}

(function(){
"use strict";

var LS_KEY = "nd_stpresets";
var GLOBALS_KEY = "nd_stglobalvars";

/* identifier -> parts 键 */
var MARKER_PARTS = {
  personaDescription: "persona",
  charDescription: "charDesc",
  charPersonality: "charPers",
  scenario: "scenario",
  dialogueExamples: "examples",
  worldInfoBefore: "loreBefore",
  worldInfoAfter: "lore",
  chatHistory: "history",
  /* 2026-12-06 第一步: 卡 systemPrompt/creatorNotes 与文风档的槽位。
   * 标准 ST 预设没有这两个 marker, prompt.js 的 ST 分支会按经典序的相对位置
   * 合成对应 marker 条目; 这里登记是为了让手写/第三方预设也能用同名 marker 显式定位。 */
  sysprompt: "sysprompt",
  flair: "flair",
  /* 2026-12-12 P0: 经典路径已有、ST 分支此前缺失的三段。标准 ST 预设没有
   * 对应标识符，prompt.js 会按经典序合成 marker；登记后手写预设也可显式定位。 */
  scene: "scene",
  ooc: "ooc",
  tags: "tags",
  /* P0-1: 穿越 ST 路径的三个合成槽位。标准 ST 预设没有世界状态/长期记忆/
   * 在场人物 marker，traverse.js 会按经典序位置合成条目；这里登记键位，
   * 手写/第三方预设也可用同名 marker 显式定位。 */
  travState: "travState",
  travMemory: "travMemory",
  travCast: "travCast"
};

function _loadStrict(){
  try{
    var raw = localStorage.getItem(LS_KEY);
    if(raw == null || raw === "") return {ok:true, value:[]};
    var a = JSON.parse(raw);
    if(!Array.isArray(a)) return {ok:false, error:new Error("预设列表格式损坏")};
    return {ok:true, value:a};
  }catch(e){ return {ok:false, error:e}; }
}
function _load(){
  var r = _loadStrict();
  return r.ok ? r.value : [];
}
function _saveAll(a){
  try{
    var data = JSON.stringify(a);
    localStorage.setItem(LS_KEY, data);
    return localStorage.getItem(LS_KEY) === data;
  }catch(e){
    if(typeof RP_WARN!=="undefined") RP_WARN.saveFail("预设保存失败", e);
    return false;
  }
}

/* ---- 内置预设（preset_builtin.js 注册到 window.RP_PRESET_BUILTINS）----
 * 独立脚本按需加载：未加载内置包时 list() 仍只返回用户预设，旧用例/旧页面
 * 行为不变；加载后合并到列表最前。内置对象一律返回深拷贝，用户操作改不到
 * 注册表本体。 */
function _builtins(){
  try{
    var b = (typeof window !== "undefined") ? window.RP_PRESET_BUILTINS : null;
    return Array.isArray(b) ? b : [];
  }catch(e){ return []; }
}
function _isBuiltinId(id){
  if(!id) return false;
  var b = _builtins();
  for(var i = 0; i < b.length; i++) if(b[i] && b[i].id === id) return true;
  return false;
}
function _clone(x){
  try{ return JSON.parse(JSON.stringify(x)); }catch(e){ return x; }
}

/* 2026-12-16: 预设正则开关 overrides — 每预设 localStorage 存 {idx: disabled};
 * get() 返回前套上, 内置预设只读但正则开关是用户级覆盖(不写回内置源)。 */
function _reKey(pid){ return "nd_stregex_off_" + String(pid || ""); }
function _reLoad(pid){
  try{ var o = JSON.parse(localStorage.getItem(_reKey(pid)) || "{}"); return (o && typeof o === "object") ? o : {}; }
  catch(e){ return {}; }
}
function _reSave(pid, o){
  try{ localStorage.setItem(_reKey(pid), JSON.stringify(o || {})); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function _reApply(pid, p){
  try{
    if(p && Array.isArray(p.regexScripts)){
      var ov = _reLoad(pid);
      p.regexScripts = p.regexScripts.map(function(r, i){
        var x = _clone(r);
        if(Object.prototype.hasOwnProperty.call(ov, String(i))) x.disabled = !!ov[String(i)];
        return x;
      });
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return p;
}
/* 名称标签自动启停（【标签】/【A&B】/【A|B】）:
 * 仅作用于带标签条件的条目；无标签条目保持原 enabled/disabled；
 * nd_stregex_off_<pid> 用户覆盖仍优先于自动结果，且自动结果绝不写回存储。 */
function _tagApi(){
  try{
    if(typeof RP_TAGS !== "undefined" && RP_TAGS) return RP_TAGS;
    if(typeof window !== "undefined" && window.RP_TAGS) return window.RP_TAGS;
  }catch(e){ /* ignore */ }
  return null;
}
function _activeTagsSafe(){
  var T = _tagApi();
  if(!T || T._tagResolving || typeof T.resolveActiveTags !== "function") return null;
  try{ return T.resolveActiveTags(); }catch(e){ return null; }
}
function _applyPresetTagAuto(pid, p){
  try{
    if(!p || typeof p !== "object") return p;
    var T = _tagApi();
    if(!T || T._tagResolving || typeof T.matchName !== "function") return p;
    var active = _activeTagsSafe();
    if(active === null) return p;
    if(Array.isArray(p.prompts)){
      p.prompts = p.prompts.map(function(e){
        if(!e || typeof e !== "object") return e;
        var m = T.matchName(e.name, active);
        if(m === null) return e;
        var x = _clone(e);
        var base = x.enabled !== false;
        x.enabled = !!m;
        try{ Object.defineProperty(x, "__tagBaseEnabled", {value: base, enumerable: false, configurable: true}); }catch(_e){}
        return x;
      });
    }
    if(Array.isArray(p.regexScripts)){
      var ov = (pid != null && pid !== "") ? _reLoad(pid) : {};
      p.regexScripts = p.regexScripts.map(function(r, i){
        if(!r || typeof r !== "object") return r;
        var x = _clone(r);
        if(Object.prototype.hasOwnProperty.call(ov, String(i))){
          x.disabled = !!ov[String(i)];
          return x;
        }
        var nm = (x.scriptName != null && x.scriptName !== "") ? x.scriptName : x.name;
        var m = T.matchName(nm, active);
        if(m !== null){
          var base = x.disabled === true;
          x.disabled = !m;
          try{ Object.defineProperty(x, "__tagBaseDisabled", {value: base, enumerable: false, configurable: true}); }catch(_e2){}
        }
        return x;
      });
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return p;
}
function _storageCopy(p){
  var c = _clone(p);
  try{
    if(p && Array.isArray(p.prompts) && c && Array.isArray(c.prompts)){
      for(var i = 0; i < p.prompts.length && i < c.prompts.length; i++){
        var o = p.prompts[i], d = c.prompts[i];
        if(o && d && Object.prototype.hasOwnProperty.call(o, "__tagBaseEnabled")) d.enabled = !!o.__tagBaseEnabled;
      }
    }
    if(p && Array.isArray(p.regexScripts) && c && Array.isArray(c.regexScripts)){
      for(var j = 0; j < p.regexScripts.length && j < c.regexScripts.length; j++){
        var o2 = p.regexScripts[j], d2 = c.regexScripts[j];
        if(o2 && d2 && Object.prototype.hasOwnProperty.call(o2, "__tagBaseDisabled")) d2.disabled = !!o2.__tagBaseDisabled;
      }
    }
  }catch(e){ /* ignore */ }
  return c;
}
function _effectivePromptsForAuto(preset){
  var list = (preset && Array.isArray(preset.prompts)) ? preset.prompts : [];
  var T = _tagApi();
  if(!T || T._tagResolving || typeof T.matchName !== "function") return list;
  var active = _activeTagsSafe();
  if(active === null) return list;
  return list.map(function(e){
    if(!e || typeof e !== "object") return e;
    var m = T.matchName(e.name, active);
    if(m === null) return e;
    var x = _clone(e);
    x.enabled = !!m;
    return x;
  });
}
function _rawSourceGet(id){
  if(!id || _isBuiltinId(id)) return null;
  var loaded = _loadStrict();
  if(!loaded.ok) return null;
  var a = loaded.value;
  for(var i = 0; i < a.length; i++) if(a[i] && a[i].id === id) return _clone(a[i]);
  return null;
}
function regexSetDisabled(pid, idx, disabled){
  if(!pid) return false;
  var ov = _reLoad(pid);
  /* 2026-12-17 样式组互斥: 预设里（A选一）..（F选一）同组脚本互斥。启用其中一条时,
   * 先关掉同组当前启用的其他脚本, 否则靠前的默认样式会先匹配占位, 后面的样式静默不生效。
   * 只写用户覆盖, 不改预设源数据; 用户显式启用哪条, 哪条生效。 */
  if(disabled === false){
    try{
      var p = get(pid), scripts = (p && p.regexScripts) || [];
      var g = String((scripts[idx] && scripts[idx].scriptName) || "").match(/^（([A-F])选一）/);
      if(g){
        var prefix = "（" + g[1] + "选一）";
        for(var i = 0; i < scripts.length; i++){
          if(i === idx) continue;
          var nm = String((scripts[i] && scripts[i].scriptName) || "");
          if(nm.indexOf(prefix) === 0 && scripts[i].disabled !== true){
            ov[String(i)] = true;
          }
        }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  ov[String(idx)] = !!disabled;
  _reSave(pid, ov);
  return true;
}
function regexResetDisabled(pid){
  try{ localStorage.removeItem(_reKey(pid)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return true;
}
function list(){
  var b = _builtins().map(function(p){
    var x = _reApply(p.id, _clone(p));
    return _applyPresetTagAuto(p.id, x);
  });
  var u = _load().map(function(p){
    var x = _reApply(p.id, _clone(p));
    return _applyPresetTagAuto(p.id, x);
  });
  return b.concat(u);
}
/* 轻量元信息列表（仅返回 id/name/builtin 与启用条目计数，避免对 584KB 内置预设做整包深拷贝）。 */
function _metaOf(p, T, active){
  var prompts = (p && Array.isArray(p.prompts)) ? p.prompts : [];
  var n = prompts.length, on = 0;
  for(var i = 0; i < n; i++){
    var e = prompts[i];
    if(!e) continue;
    var en = e.enabled !== false;
    if(T && active !== null && typeof T.matchName === "function"){
      var m = T.matchName(e.name, active);
      if(m !== null) en = !!m;
    }
    if(en) on++;
  }
  return { id: p.id, name: p.name, builtin: !!p.builtin, promptCount: n, enabledCount: on };
}
function listMeta(){
  var T = _tagApi();
  var active = (T && !T._tagResolving && typeof T.matchName === "function") ? _activeTagsSafe() : null;
  var out = [];
  var b = _builtins();
  for(var i = 0; i < b.length; i++) if(b[i]) out.push(_metaOf(b[i], T, active));
  var u = _load();
  for(var j = 0; j < u.length; j++) if(u[j]) out.push(_metaOf(u[j], T, active));
  return out;
}
function getParams(id){
  if(!id) return null;
  var b = _builtins();
  for(var i = 0; i < b.length; i++) if(b[i] && b[i].id === id) return b[i].params ? _clone(b[i].params) : null;
  var a = _load();
  for(var j = 0; j < a.length; j++) if(a[j] && a[j].id === id) return a[j].params ? _clone(a[j].params) : null;
  return null;
}
function get(id){
  if(!id) return null;
  var b = _builtins();
  for(var i = 0; i < b.length; i++) if(b[i] && b[i].id === id) return _applyPresetTagAuto(id, _reApply(id, _clone(b[i])));
  var a = _load();
  for(var j = 0; j < a.length; j++) if(a[j] && a[j].id === id) return _applyPresetTagAuto(id, _reApply(id, _clone(a[j])));
  return null;
}
function save(p){
  if(!p || _isBuiltinId(p.id)) return false; /* 内置预设只读, 拒绝覆盖 */
  var loaded = _loadStrict();
  if(!loaded.ok) return false;
  var stored = _storageCopy(p), a = loaded.value, found = false;
  for(var i = 0; i < a.length; i++) if(a[i] && a[i].id === p.id){ a[i] = stored; found = true; break; }
  if(!found) a.push(stored);
  return _saveAll(a);
}
function remove(id){
  if(_isBuiltinId(id)) return false; /* 内置预设不可删除 */
  _saveAll(_load().filter(function(p){ return !p || p.id !== id; }));
  try{ localStorage.removeItem(_reKey(id)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return true;
}

/* 全局变量存取(ST setglobalvar/getglobalvar, 跨会话持久化) */
function _getGlobals(){
  try{ var g = JSON.parse(localStorage.getItem(GLOBALS_KEY) || "{}"); return (g && typeof g === "object") ? g : {}; }
  catch(e){ return {}; }
}
function _setGlobals(g){ try{ localStorage.setItem(GLOBALS_KEY, JSON.stringify(g)); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }

/* 解析 ST 预设文件 JSON。保留全部条目(含 disabled)与 enabled 状态, 供逐条开关。
 * 成功返回 {ok:true, preset}; 失败 {ok:false, err} */
function parseFile(json, fallbackName){
  var d;
  try{ d = (typeof json === "string") ? JSON.parse(json) : json; }
  catch(e){ return {ok: false, err: "json"}; }
  if(!d || !Array.isArray(d.prompts)) return {ok: false, err: "noprompts"};
  var prompts = [];
  d.prompts.forEach(function(p, idx){
    if(!p) return;
    var content = String(p.content == null ? "" : p.content);
    var isMarker = !!p.marker;
    var role = (p.role === "user" || p.role === "assistant") ? p.role : "system";
    var ext = p.extension || {};
    prompts.push({
      name: String(p.name || ("条目" + (idx + 1))),
      role: role,
      content: content,
      marker: isMarker,
      identifier: String(p.identifier || ""),
      enabled: p.enabled !== false,
      group: String(ext.entryGrouping || p.entryGrouping || ""),
      injection_position: p.injection_position || "",
      injection_depth: (p.injection_depth == null ? null : +p.injection_depth),
      pos: idx
    });
  });
  if(!prompts.length) return {ok: false, err: "empty"};
  /* ST 的 prompt_order 才是实际生效的配置（按角色覆盖启用状态和排序）。
   * 忽略它会导致多启用几十条、prompt 体积失控。导出文件可含多组 order
   * （每角色一组），取覆盖条目最多的一组（并列时优先 character_id
   * 100001，即 ST 的默认模板组），按它的 enabled 和顺序重排。
   * 采用门槛分两档：
   * - 覆盖 >= 80%：按组内 enabled 覆盖，未入组条目保留原始启用状态。
   * - 覆盖 < 80% 但组内条目 >= 30：这是作者的主配置组（组外条目是
   *   备选库存，ST 里不进该角色的提示管理器），未入组条目一律禁用。
   *   实测样本：天琴座 V2（144 条，双组 11/59）主组仅覆盖 41%，旧逻辑
   *   两组都不采用、按原始 flags 只启用 12 条，丢掉四分之三配置。
   * - 其余（只有十几条的残缺组）：视为导出残留，不采用。 */
  try{
    var po = d.prompt_order;
    if(Array.isArray(po) && po.length){
      var best = null;
      po.forEach(function(g){
        if(!g || !Array.isArray(g.order) || !g.order.length) return;
        var om = {}, oi = {};
        g.order.forEach(function(o, i){
          if(!o || !o.identifier) return;
          om[o.identifier] = (o.enabled !== false);
          oi[o.identifier] = i;
        });
        var cc = prompts.filter(function(p){ return p.identifier in om; }).length;
        if(!cc) return;
        var cand = {map: om, idx: oi, cover: cc, len: g.order.length,
                    isDefault: (g.character_id === 100001)};
        if(!best || cand.cover > best.cover ||
           (cand.cover === best.cover && cand.isDefault && !best.isDefault)){
          best = cand;
        }
      });
      if(best){
        var legacy = best.cover >= prompts.length * 0.8;
        var mainGroup = !legacy && best.len >= 30;
        if(legacy || mainGroup){
          var orderMap = best.map, orderIdx = best.idx;
          prompts.forEach(function(p){
            if(p.identifier in orderMap) p.enabled = orderMap[p.identifier];
            else if(mainGroup) p.enabled = false;
          });
          prompts.sort(function(a, b){
            var ia = (a.identifier in orderIdx) ? orderIdx[a.identifier] : 1e9;
            var ib = (b.identifier in orderIdx) ? orderIdx[b.identifier] : 1e9;
            return ia - ib;
          });
          prompts.forEach(function(p, i){ p.pos = i; });
        }
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var params = {};
  if(d.temperature != null && isFinite(+d.temperature)) params.temperature = +d.temperature;
  if(d.top_p != null && isFinite(+d.top_p)) params.top_p = +d.top_p;
  /* 2026-12-16: ST 预设的上下文/回复 token 上限也带入(选预设时应用，见 saveRpCfgUI) */
  if(d.openai_max_tokens != null && isFinite(+d.openai_max_tokens)) params.maxTokens = Math.max(128, +d.openai_max_tokens);
  if(d.openai_max_context != null && isFinite(+d.openai_max_context)) params.maxContext = Math.max(2048, +d.openai_max_context);
  var regexScripts = [];
  try{
    var _rs = (d.extensions && d.extensions.regex_scripts) || d.regex_scripts;
    if(Array.isArray(_rs)){
      regexScripts = _rs.filter(function(r){ return r && typeof r === "object"; }).map(function(r){
        return {
          scriptName: String(r.scriptName || ""),
          findRegex: String(r.findRegex || ""),
          replaceString: String(r.replaceString == null ? "" : r.replaceString),
          trimStrings: Array.isArray(r.trimStrings) ? r.trimStrings : [],
          placement: Array.isArray(r.placement) ? r.placement : (r.placement == null ? [2] : [r.placement]),
          disabled: r.disabled === true,
          markdownOnly: r.markdownOnly === true,
          promptOnly: r.promptOnly === true,
          minDepth: (r.minDepth == null ? null : +r.minDepth),
          maxDepth: (r.maxDepth == null ? null : +r.maxDepth),
          runOnEdit: r.runOnEdit === true
        };
      }).filter(function(r){ return !!ND_PARSE_REGEX(r); });
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 2026-12-18: ST 预设仍可能带 tavern_helper 扩展脚本（如 MoM 的「蛾摩拉-音乐播放器」）。
   * 本应用没有酒馆助手脚本运行沙箱，parseFile 只导入 prompts/regexScripts；这里统计被忽略的
   * 脚本数量与名称回传给导入入口，导入 toast 明示，避免用户以为悬浮播放器等脚本已生效。 */
  var ignoredExtScripts = 0, ignoredExtNames = [];
  try{
    var _th = d.extensions && d.extensions.tavern_helper;
    var _ths = [];
    if(Array.isArray(_th)){
      if(_th.length && _th[0] === "scripts" && Array.isArray(_th[1])) _ths = _th[1];
      else _th.forEach(function(g){
        if(!g) return;
        if(Array.isArray(g.scripts)) _ths = _ths.concat(g.scripts);
        else if(g !== "scripts") _ths.push(g);
      });
    } else if(_th && Array.isArray(_th.scripts)){
      _th.scripts.forEach(function(g){
        if(!g) return;
        if(Array.isArray(g.scripts)) _ths = _ths.concat(g.scripts);
        else _ths.push(g);
      });
    }
    _ths.forEach(function(sc){
      if(!sc || typeof sc !== "object") return;
      ignoredExtScripts++;
      var nm = String(sc.name || "").trim();
      if(nm && ignoredExtNames.length < 5 && ignoredExtNames.indexOf(nm) < 0) ignoredExtNames.push(nm);
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var preset = {
    id: "st" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36),
    name: String(d.name || fallbackName || "未命名预设").slice(0, 60),
    at: Date.now(),
    params: params,
    prompts: prompts,
    regexScripts: regexScripts
  };
  return {ok: true, preset: preset, ignoredExtScripts: ignoredExtScripts, ignoredExtNames: ignoredExtNames};
}

/* 新变量作用域(单次组装内有效) */
function newScope(){ return {vars: {}}; }

function _num(x){ var n = Number(String(x).trim()); return isNaN(n) ? null : n; }

/* ST 宏求值: 按文本顺序单遍扫描, 变量宏在 ctx.scope 内即时生效。
 * ctx: {charName, userName, lastUserMessage, scope} */
function evalMacros(text, ctx){
  var t = String(text == null ? "" : text);
  ctx = ctx || {};
  var scope = ctx.scope || newScope();
  var cn = ctx.charName || "角色", un = ctx.userName || "你";
  var now = new Date();
  function pad(n){ return (n < 10 ? "0" : "") + n; }
  t = t.replace(/\{\{([\s\S]*?)\}\}/g, function(m, inner){
    var parts = String(inner).split("::");
    var name = parts[0].trim().toLowerCase();
    var args = parts.slice(1);
    var rest = args.join("::");
    switch(name){
      case "char": return cn;
      case "user": return un;
      case "time": return pad(now.getHours()) + ":" + pad(now.getMinutes());
      case "date": return now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
      case "weekday": return "周" + "日一二三四五六".charAt(now.getDay());
      case "trim": case "trimtokens": return "";
      case "newline": return "\n";
      case "pick": case "random": {
        var opts = rest.split(",").map(function(s){ return s.trim(); }).filter(Boolean);
        return opts.length ? opts[Math.floor(Math.random() * opts.length)] : "";
      }
      case "setvar": {
        var vn = (args[0] || "").trim();
        if(vn) scope.vars[vn] = args.slice(1).join("::");
        return "";
      }
      case "getvar": {
        var gv = scope.vars[rest.trim()];
        return gv == null ? "" : String(gv);
      }
      case "addvar": {
        var an = (args[0] || "").trim();
        var av = args.slice(1).join("::");
        if(an){
          var cur = scope.vars[an]; if(cur == null) cur = "";
          var n1 = _num(cur), n2 = _num(av);
          scope.vars[an] = (n1 !== null && n2 !== null && String(cur).trim() !== "") ? String(n1 + n2) : String(cur) + av;
        }
        return "";
      }
      case "incvar": case "decvar": {
        var kn = rest.trim();
        if(kn){
          var cv = _num(scope.vars[kn]); if(cv === null) cv = 0;
          scope.vars[kn] = String(cv + (name === "incvar" ? 1 : -1));
        }
        return "";
      }
      case "setglobalvar": {
        var sgn = (args[0] || "").trim();
        if(sgn){ var g = _getGlobals(); g[sgn] = args.slice(1).join("::"); _setGlobals(g); }
        return "";
      }
      case "getglobalvar": {
        var ggv = _getGlobals()[rest.trim()];
        return ggv == null ? "" : String(ggv);
      }
      case "lastusermessage": {
        var lum = ctx.lastUserMessage;
        return lum == null ? "" : String(lum);
      }
      default:
        /* {{// 注释}} 与未知宏: 剥离, 不让字面宏污染 prompt */
        return "";
    }
  });
  return t.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/* 单文本宏展开(无跨条目变量, 兼容旧调用) */
function expandMacros(text, charName, userName){
  return evalMacros(text, {charName: charName, userName: userName, scope: newScope()});
}

function _markerKey(p){
  if(p.identifier && MARKER_PARTS[p.identifier]) return MARKER_PARTS[p.identifier];
  var n = String(p.name || "").toLowerCase();
  if(n === "chat history") return "history";
  return null;
}

function _lastUserMessage(parts){
  if(parts.lastUserMessage != null) return parts.lastUserMessage;
  var h = parts.history || [];
  for(var i = h.length - 1; i >= 0; i--)
    if(h[i] && h[i].role !== "assistant" && h[i].content) return h[i].content;
  return "";
}

/* marker 内容也走系统同款宏替换（2026-12-06 第一步）。
 * 经典路径对卡字段统一用 RP_PROMPT.subMacros, ST 的 marker 分支此前直接把
 * parts[key] 原样塞进 prompt, 导入卡 description 里的 {{char}}/{{user}} 会以
 * 字面量泄漏给模型。优先复用 RP_PROMPT.subMacros（不另造宏引擎）；极端情况下
 * 未加载 prompt.js 时退回本文件的 evalMacros。 */
function _markerText(text, ctx){
  var s = String(text == null ? "" : text);
  if(!s) return "";
  if(typeof RP_PROMPT !== "undefined" && typeof RP_PROMPT.subMacros === "function")
    return RP_PROMPT.subMacros(s, ctx.charName, ctx.userName);
  return evalMacros(s, ctx);
}

/* 按预设顺序组装 messages。disabled 条目跳过; 变量宏在单次组装内按顺序求值。
 * parts: {persona, charDesc, charPers, scenario, examples, loreBefore, lore,
 *         history:[{role,content}], charName, userName, lastUserMessage?}
 * 返回 [{role, content}]，history 在 chatHistory marker 处展开。
 * ST 任意组合: injection_position==="chat" 的条目按 injection_depth 注入历史中
 * (depth=N 表示插在历史末尾 N 条消息之前, 0=紧贴末尾)。
 */
function assemble(preset, parts){
  var msgs = [];
  var scope = newScope();
  var ctx = {charName: parts.charName, userName: parts.userName,
             lastUserMessage: _lastUserMessage(parts), scope: scope};
  var chatInj = [];   // 聊天深度注入条目, 按预设顺序稍后处理
  var histStart = -1, histMsgIdx = []; // 历史块起点 + 纯聊天消息在 msgs 中的下标
  _effectivePromptsForAuto(preset).forEach(function(p){
    if(!p || p.enabled === false) return;
    if(!p.marker && p.injection_position === "chat"){ chatInj.push(p); return; }
    if(p.marker){
      var key = _markerKey(p);
      if(key === "history"){
        histStart = msgs.length;
        (parts.history || []).forEach(function(m){
          if(m && m.content){ histMsgIdx.push(msgs.length); msgs.push({role: m.role === "assistant" ? "assistant" : "user", content: m.content}); }
        });
        return;
      }
      var text = key ? _markerText(parts[key], ctx) : "";
      if(text) msgs.push({role: "system", content: text});
      return;
    }
    var c = evalMacros(p.content, ctx);
    if(c) msgs.push({role: p.role, content: c});
  });
  /* 聊天深度注入: depth 按纯聊天消息计数(已注入的条目不计入), 按预设顺序逐个插入 */
  chatInj.forEach(function(p){
    var c = evalMacros(p.content, ctx);
    if(!c) return;
    var depth = (p.injection_depth == null || !isFinite(+p.injection_depth)) ? 0
      : Math.max(0, Math.floor(+p.injection_depth));
    if(histStart < 0){ msgs.push({role: p.role, content: c}); return; }
    var n = histMsgIdx.length, at;
    if(depth <= 0) at = n ? histMsgIdx[n - 1] + 1 : histStart; // 0=紧贴历史末尾
    else if(depth >= n) at = histStart;
    else at = histMsgIdx[n - depth];
    msgs.splice(at, 0, {role: p.role, content: c});
    for(var i = 0; i < histMsgIdx.length; i++) if(histMsgIdx[i] >= at) histMsgIdx[i]++;
  });
  return msgs;
}

/* 预设的非 history 消息 token 估算(供 budget): 复用 RP_PROMPT.estTokens(若可用) */
function sysTokens(preset, parts){
  var est = (typeof RP_PROMPT !== "undefined" && RP_PROMPT.estTokens) ? RP_PROMPT.estTokens
    : function(s){ return Math.ceil(String(s || "").length / 2); };
  var scope = newScope();
  var ctx = {charName: parts.charName, userName: parts.userName,
             lastUserMessage: _lastUserMessage(parts), scope: scope};
  var t = 0;
  _effectivePromptsForAuto(preset).forEach(function(p){
    if(!p || p.enabled === false) return;
    if(p.marker){
      var key = _markerKey(p);
      if(!key || key === "history") return;
      t += est(String(parts[key] || ""));
    }else{
      t += est(evalMacros(p.content, ctx));
    }
  });
  return t;
}

/* ---- ST 任意组合: 条目增删改排 (Prompt Manager) ---- */
/* 规范化一条自定义/导入条目 */
function normEntry(e, idx){
  e = e || {};
  var role = (e.role === "user" || e.role === "assistant") ? e.role : "system";
  var ip = (e.injection_position === "chat") ? "chat" : "";
  var idp = (e.injection_depth == null || !isFinite(+e.injection_depth)) ? 0
    : Math.max(0, Math.floor(+e.injection_depth));
  return {
    name: String(e.name || ("条目" + (idx + 1))).slice(0, 60),
    role: role,
    content: String(e.content == null ? "" : e.content),
    marker: !!e.marker,
    identifier: String(e.identifier || ""),
    enabled: e.enabled !== false,
    group: String(e.group || e.entryGrouping || "自定义"),
    injection_position: ip,
    injection_depth: ip === "chat" ? idp : null,
    pos: idx
  };
}
function _rePos(p){
  (p.prompts || []).forEach(function(e, k){ if(e) e.pos = k; });
}
function addEntry(pid, entry){
  if(_isBuiltinId(pid)) return null;
  var p = _rawSourceGet(pid); if(!p) return null;
  p.prompts = p.prompts || [];
  p.prompts.push(normEntry(entry, p.prompts.length));
  save(p); return p;
}
function updateEntry(pid, i, fields){
  if(_isBuiltinId(pid)) return null;
  var p = _rawSourceGet(pid), e = p && p.prompts[i]; if(!e) return null;
  fields = fields || {};
  if(fields.name != null) e.name = String(fields.name).slice(0, 60) || e.name;
  if(fields.role === "user" || fields.role === "assistant" || fields.role === "system") e.role = fields.role;
  if(fields.content != null) e.content = String(fields.content);
  if(fields.enabled != null) e.enabled = !!fields.enabled;
  if(fields.injection_position === "chat" || fields.injection_position === ""){
    e.injection_position = fields.injection_position;
    e.injection_depth = fields.injection_position === "chat"
      ? Math.max(0, Math.floor(+fields.injection_depth || 0)) : null;
  }
  if(!save(p)) return null;
  return e;
}
function moveEntry(pid, i, delta){
  if(_isBuiltinId(pid)) return null;
  var p = _rawSourceGet(pid); if(!p || !p.prompts) return null;
  var j = i + delta;
  if(j < 0 || j >= p.prompts.length) return p;
  var t = p.prompts[i]; p.prompts[i] = p.prompts[j]; p.prompts[j] = t;
  _rePos(p); save(p); return p;
}
function deleteEntry(pid, i){
  if(_isBuiltinId(pid)) return null;
  var p = _rawSourceGet(pid); if(!p || !p.prompts || !p.prompts[i]) return null;
  p.prompts.splice(i, 1); _rePos(p); save(p); return p;
}

function effectiveRegexScripts(preset){
  try{
    if(!preset || !Array.isArray(preset.regexScripts)) return [];
    var p = _clone(preset);
    p = _reApply(p.id || "", p);
    p = _applyPresetTagAuto(p.id || "", p);
    return Array.isArray(p.regexScripts) ? p.regexScripts : [];
  }catch(e){
    return (preset && Array.isArray(preset.regexScripts)) ? preset.regexScripts.slice() : [];
  }
}
function effectivePrompts(preset){
  try{
    if(!preset || !Array.isArray(preset.prompts)) return [];
    return _effectivePromptsForAuto(preset);
  }catch(e){
    return (preset && Array.isArray(preset.prompts)) ? preset.prompts.slice() : [];
  }
}

window.RP_PRESET = {
  list: list, listMeta: listMeta, get: get, getParams: getParams, save: save, remove: remove,
  parseFile: parseFile, expandMacros: expandMacros, evalMacros: evalMacros,
  newScope: newScope, assemble: assemble, sysTokens: sysTokens,
  addEntry: addEntry, updateEntry: updateEntry, moveEntry: moveEntry,
  deleteEntry: deleteEntry, normEntry: normEntry,
  regexSetDisabled: regexSetDisabled, regexResetDisabled: regexResetDisabled,
  regexOverrides: function(pid){ return _reLoad(pid); },
  effectiveRegexScripts: effectiveRegexScripts,
  effectivePrompts: effectivePrompts,
  LS_KEY: LS_KEY, GLOBALS_KEY: GLOBALS_KEY
};
})();

/* ST 正则脚本兼容层（2026-12-16 分支 feat/st-regex-compat）
 * 兼容 SillyTavern extension.regex_scripts：
 *  - placement: 1=用户输入, 2=AI 输出
 *  - promptOnly: 仅作用于发给模型的消息（不改存储）
 *  - markdownOnly: 仅作用于显示渲染（本模块返回占位 token + HTML blocks）
 *  - minDepth/maxDepth: 按会话消息 depth（0=最新）过滤；depth 只数 user/assistant 消息
 *  - findRegex: /pattern/flags 或纯 pattern；replaceString 支持 $1..$n / $& / $$
 *  - disabled: 跳过
 * 注：本模块只做兼容层；不执行 ST 的 slash command / world info placement(3/5/6)。
 */
(function(){
"use strict";

function compile(r){
  var p = ND_PARSE_REGEX(r);
  if(!p) throw new Error("unsafe or empty regex");
  var flags = p.flags;
  if(flags.indexOf("g") < 0) flags += "g";
  return new RegExp(p.pattern, flags);
}

function placementOk(r, role){
  var want = role === "user" ? 1 : role === "assistant" ? 2 : 0;
  if(!want) return false;
  var pl = (r && r.placement != null) ? r.placement : [2];
  if(!Array.isArray(pl)) pl = [pl];
  for(var i = 0; i < pl.length; i++) if(+pl[i] === want) return true;
  return false;
}

function depthOk(r, depth){
  if(r && r.minDepth != null && depth < (+r.minDepth)) return false;
  if(r && r.maxDepth != null && depth > (+r.maxDepth)) return false;
  return true;
}

function expandRep(rep, args){
  var a = Array.prototype.slice.call(args);
  var groups = a.slice(1);
  /* 去掉 offset / string / groups 尾部参数 */
  if(groups.length >= 2) groups = groups.slice(0, groups.length - 2);
  if(groups.length && typeof groups[groups.length - 1] === "object") groups.pop();
  var whole = a[0];
  return String(rep == null ? "" : rep).replace(/\$(\$|&|\d{1,2}|<[^>]+>)/g, function(_, k){
    if(k === "$") return "$";
    if(k === "&") return whole;
    if(k.charAt(0) === "<"){ return ""; }
    var n = parseInt(k, 10);
    var v = groups[n - 1];
    return v == null ? "" : v;
  });
}

/* 2026-12-16: 预设标签闭合兜底(不清正文): 自定义 XML-like 标签用单向栈配对,
 * 未闭合的开标签在消息末尾补闭标签; 同层嵌套里上层漏闭时在闭合处补闭;
 * 所有非 void/非自闭合标签(含 p/span/details/small 等)都入栈配对; 只跳过 void 标签与自闭合
 * (预设用它包小剧场, 未闭合会让 promptOnly 的 section block 删不掉)。 */
/* 2026-12-16: 预设 :::newspaper / :::unresolved 头卡没有闭合 ::: 时在行尾补;
 * 只补这两个已知单行头卡(含字段), 其它 ::: 块不动。 */
function balanceFences(t){
  return String(t).split("\n").map(function(line){
    var m = line.match(/^(\s*:::)(newspaper|unresolved)(?=\s)/i);
    if(m){
      var cnt = (line.match(/:::/g) || []).length;
      if(cnt === 1) return line + " :::";
    }
    return line;
  }).join("\n");
}
/* 2026-12-17 状态栏兜底: 模型偶发把 :::newspaper 的 | ✦ 分隔符写丢或改成多个 #，
 * 严格正则不命中时原串会裸奔成普通文字。识别到这类行后按宽松规则拆字段,
 * 输出彩色状态栏卡片(所有文本 HTML 转义), 不修改历史原文。 */
var NP_CANON_RE = /^\s*:::\s*newspaper\s+[^|｜#\/\n]+\s*[|｜]\s*[^|｜#\/\n]+\s*[|｜]\s*[^#\/\n]+\s*\/\s*[^#\n]+\s*#[^#\n]+#[^#\n]+#[^#✦✧\n]+[✦✧][\s\S]*?:::\s*$/i;
function _fbEsc(v){
  return String(v == null ? "" : v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}
function _fbTrim(v){ return String(v == null ? "" : v).replace(/^[\s:：]+|[\s:：]+$/g,"").trim(); }
/* 摘要卡（newspaper 状态栏）默认不显示；用户在「聊天与剧情」设置里打开后再渲染。 */
function _npSummaryShow(){
  try{
    var raw = (typeof localStorage !== "undefined" && localStorage) ? localStorage.getItem("nd_rp_cfg_v1") : null;
    if(!raw) return false;
    var c = JSON.parse(raw);
    return !!(c && c.summaryCardShow === true);
  }catch(e){ return false; }
}
var _NP_START_RE = /^\s*:{0,3}\s*newspaper(?=[\s\d|｜#\/：:]|$)/i;
function _fbParse(line){
  var raw = String(line || "").trim();
  var s = raw.replace(/^\s*[:：]+\s*/,"").replace(/^\s*newspaper(?=[\s\d|｜#\/：:]|$)/i,"").replace(/[\s:：]+$/,"").trim();
  if(!s) return null;
  var slash = s.indexOf("/"); if(slash < 0) slash = s.indexOf("／");
  if(slash < 0) return null;
  var left = s.slice(0, slash), right = s.slice(slash + 1);
  var date = "", week = "", time = "";
  var dm = left.match(/(?:\d{1,4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*日?/);
  if(dm){ date = dm[0].trim(); left = left.replace(dm[0], " "); }
  var wm = left.match(/(?:星期|周)[一二三四五六日天]/);
  if(wm){ week = wm[0]; left = left.replace(wm[0], " "); }
  var tm = left.match(/(\d{1,2})\s*[:：]\s*(\d{2})/);
  if(tm){ time = tm[1] + ":" + tm[2]; left = left.replace(tm[0], " "); }
  var lp = left.split(/[|｜\s]+/).filter(Boolean);
  if(!date && lp.length) date = lp.shift();
  if(!week && lp.length) week = lp.shift();
  if(!time && lp.length) time = lp.shift();
  var parts = right.split(/[#＃]+/).map(_fbTrim).filter(Boolean);
  if(parts.length < 2) return null;
  var role = parts.shift(), title = parts.shift();
  var rest = parts, last = rest.length ? rest.pop() : "", quote = rest.join("；");
  var place = last, weather = "";
  var sm = last.split(/[✦✧]/);
  if(sm.length >= 2){ place = sm.shift().trim(); weather = sm.join("✦").trim(); }
  else {
    /* 末尾“云”很多是地点/画面的一部分（天边挂着半截橘红的云），不要硬拆成天气。
     * 只认明确的天气词：晴/雨/雪/风… 或 多云/少云/无云/云转。 */
    var wm2 = last.match(/^(.*?)((?:(?:今|令|转)?(?:晴|阴|雨|雪|风|雾|暖|凉|寒|热|湿)|(?:多|少|无|阴)云|云(?:转|散))[^。]*)$/);
    if(wm2 && wm2[1].trim()){ place = wm2[1].trim(); weather = wm2[2].trim(); }
  }
  if(!title || !role) return null;
  return {date:date, week:week, time:time, role:role, title:title, quote:quote, place:place, weather:weather};
}
function _fbHTML(o){
  return '<div class="np-fb-status">'
    + '<div class="np-fb-strip"><i></i><i></i><i></i><i></i><i></i><i></i></div>'
    + '<div class="np-fb-head"><span class="np-fb-date">' + _fbEsc([o.date, o.week].filter(Boolean).join(" · ")) + '</span>'
    + '<span class="np-fb-time">' + _fbEsc(o.time) + '</span></div>'
    + '<div class="np-fb-title">' + _fbEsc(o.title) + '</div>'
    + '<div class="np-fb-role">' + _fbEsc(o.role) + '</div>'
    + (o.quote ? '<div class="np-fb-quote">“' + _fbEsc(o.quote) + '”</div>' : '')
    + '<div class="np-fb-foot">' + (o.place ? '<span>' + _fbEsc(o.place) + '</span>' : '')
    + (o.weather ? '<span>' + _fbEsc(o.weather) + '</span>' : '') + '</div></div>';
}
function applyNewspaperFallback(text, out){
  var s = String(text == null ? "" : text);
  if(!/newspaper/i.test(s)) return s;
  var show = _npSummaryShow();
  var lines = s.split("\n"), changed = false;
  for(var i = 0; i < lines.length; i++){
    var ln = lines[i];
    if(!_NP_START_RE.test(ln)) continue;
    var canon = NP_CANON_RE.test(ln);
    /* 单行畸形（含 :newspaper2024… 这种标签和日期粘连）；若缺少闭合 ::: 且跨行，
     * 向后收连续行（到空行/下一 newspaper/最多 8 行），按整块解析。 */
    var combined = ln, end = i + 1;
    if(!canon && !/:::\s*$/.test(ln) && ln.indexOf(":::") < 0){
      while(end < lines.length && end - i < 8){
        var nx = lines[end];
        if(!String(nx || "").trim() || _NP_START_RE.test(nx)) break;
        combined += nx;
        end++;
        if(nx.indexOf(":::") >= 0) break;
      }
    }
    var o = show ? _fbParse(combined) : null;
    if(!show){
      /* 开关关闭：摘要只留在原始记录里，不渲染卡片也不裸露协议文字 */
      lines[i] = "";
      for(var k0 = i + 1; k0 < end; k0++) lines[k0] = "";
      changed = true;
      i = end - 1;
      continue;
    }
    if(canon || !o) continue;
    var idx = out.blocks.length;
    out.blocks.push(_fbHTML(o));
    lines[i] = "@@STREG" + idx + "@@";
    for(var k = i + 1; k < end; k++) lines[k] = "";
    changed = true;
    i = end - 1;
  }
  return changed ? lines.join("\n") : s;
}
function balanceTags(text){
  var s = balanceFences(String(text == null ? "" : text));
  if(s.indexOf("<") < 0) return s;
  var tcut = s.match(/<\s*(\/?)\s*([A-Za-z\u4e00-\u9fff][\w:\-\u4e00-\u9fff]*)[^<>]*$/);
  if(tcut) s = s.slice(0, tcut.index);
  var IGN = {area:1,base:1,br:1,col:1,embed:1,hr:1,img:1,input:1,link:1,meta:1,param:1,source:1,track:1,wbr:1};
  var re = /<\s*(\/?)\s*([A-Za-z\u4e00-\u9fff][\w:\-\u4e00-\u9fff]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  var stack = [], inserts = [], m;
  while((m = re.exec(s))){
    var closing = m[1] === "/";
    var name = m[2].toLowerCase();
    var attrs = m[3] || "";
    if(IGN[name]) continue;
    if(/(?:^|\s)\/\s*$/.test(attrs)) continue;
    if(!closing){ stack.push(name); continue; }
    var idx = -1;
    for(var i = stack.length - 1; i >= 0; i--){ if(stack[i] === name){ idx = i; break; } }
    if(idx < 0) continue;
    if(idx < stack.length - 1){
      var closes = "";
      for(var k = stack.length - 1; k > idx; k--) closes += "</" + stack[k] + ">";
      inserts.push({pos: m.index, text: closes});
    }
    stack.splice(idx);
  }
  var out = s;
  inserts.sort(function(a, b){ return b.pos - a.pos; });
  for(var j = 0; j < inserts.length; j++){
    out = out.slice(0, inserts[j].pos) + inserts[j].text + out.slice(inserts[j].pos);
  }
  if(stack.length){
    for(var q = stack.length - 1; q >= 0; q--) out += "</" + stack[q] + ">";
  }
  return out;
}

function _sanDecodeUrlEntities(s){
  return String(s == null ? "" : s)
    .replace(/&#x([0-9a-f]+);?/gi, function(m, h){ var n = parseInt(h, 16); return isFinite(n) ? String.fromCharCode(n) : m; })
    .replace(/&#(\d+);?/g, function(m, d){ var n = parseInt(d, 10); return isFinite(n) ? String.fromCharCode(n) : m; })
    .replace(/&colon;?/gi, ":").replace(/&tab;?/gi, "\t").replace(/&newline;?/gi, "\n");
}
function _sanSafeUrl(v, isImg){
  var raw = String(v == null ? "" : v).trim();
  var dec = _sanDecodeUrlEntities(raw).replace(/[\u0000-\u0020\u007f]+/g, "");
  if(isImg && /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(dec)) return raw;
  var m = /^([a-z][a-z0-9+.-]*):/i.exec(dec);
  if(m){
    var scheme = m[1].toLowerCase();
    if(scheme === "http" || scheme === "https" || (!isImg && scheme === "mailto")) return raw;
    return "";
  }
  return raw;
}
function sanitize(html){
  var s = String(html == null ? "" : html);
  /* 注释与危险容器整体剥离（含未闭合到文末的形态，避免解析器容错复活） */
  s = s.replace(/<!--[\s\S]*?(?:-->|$)/g, "");
  s = s.replace(/<(script|style|iframe|frame|frameset|object|embed|applet|svg|math|template|noscript|textarea|title|xmp|noembed|plaintext)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, "");
  var ALLOW = {p:1,span:1,details:1,summary:1,section:1,div:1,small:1,b:1,i:1,em:1,strong:1,u:1,br:1,hr:1,
    ul:1,ol:1,li:1,h1:1,h2:1,h3:1,h4:1,h5:1,h6:1,a:1,img:1,code:1,pre:1,blockquote:1,sup:1,sub:1,
    table:1,thead:1,tbody:1,tr:1,td:1,th:1};
  var OK_ATTR = {class:1,style:1,open:1,role:1,"aria-hidden":1,title:1,href:1,src:1,alt:1,target:1,rel:1,
    width:1,height:1,colspan:1,rowspan:1,align:1};
  function escAttr(v){
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/"/g, "&quot;")
      .replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  s = s.replace(/<\/?([A-Za-z][A-Za-z0-9:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)(?:>|$)/g, function(all, rawName, rest){
    var name = String(rawName || "").toLowerCase();
    if(!ALLOW[name]) return "";
    if(all.charAt(1) === "/") return (name === "br" || name === "hr" || name === "img") ? "" : "</" + name + ">";
    var attrs = String(rest || "").replace(/\/\s*$/, "");
    var keep = [], hasOpen = false, hasBlank = false;
    attrs.replace(/([^\s"'=<>`\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g, function(am, an, dq, sq, bare){
      var an2 = String(an || "").toLowerCase();
      var val = dq != null ? dq : (sq != null ? sq : (bare != null ? bare : ""));
      if(/^on/i.test(an2) || an2 === "srcdoc" || an2 === "srcset" || an2 === "formaction" ||
         an2 === "action" || an2 === "xlink:href" || an2 === "xmlns" || an2 === "ping" ||
         an2 === "background" || an2 === "dynsrc" || an2 === "lowsrc") return "";
      if(!OK_ATTR[an2]) return "";
      if(an2 === "href"){
        if(name !== "a") return "";
        val = _sanSafeUrl(val, false);
        if(!val) return "";
      }
      if(an2 === "src"){
        if(name !== "img") return "";
        val = _sanSafeUrl(val, true);
        if(!val) return "";
      }
      if(an2 === "style"){
        if(/url\s*\(|expression\s*\(|@import|behavior\s*:|-moz-binding|javascript\s*:/i.test(val)) return "";
      }
      if(an2 === "target"){
        if(String(val).toLowerCase() !== "_blank") return "";
        hasBlank = true;
      }
      if(an2 === "open"){ hasOpen = true; keep.push("open"); return ""; }
      keep.push(an2 + '="' + escAttr(val) + '"');
      return "";
    });
    if(name === "details" && !hasOpen) keep.unshift("open");
    if(name === "a" && hasBlank && keep.join(" ").indexOf("rel=") < 0) keep.push('rel="noopener noreferrer"');
    return "<" + name + (keep.length ? " " + keep.join(" ") : "") + ">";
  });
  return s;
}

function runOne(r, text){
  var re = compile(r);
  return text.replace(re, function(){
    return expandRep(r.replaceString, arguments);
  });
}

function convDepths(messages){
  /* 只数 user/assistant 对话消息；depth=0 是最新一条对话消息 */
  var conv = [];
  for(var i = 0; i < messages.length; i++){
    var m = messages[i];
    if(m && (m.role === "user" || m.role === "assistant")) conv.push(i);
  }
  return conv;
}

function applyPrompt(messages, scripts, opts){
  if(!Array.isArray(messages) || !Array.isArray(scripts)) return messages;
  var list = [];
  for(var i = 0; i < scripts.length; i++){
    var r = scripts[i];
    if(!r || r.disabled) continue;
    if(r.promptOnly === true) list.push(r);
  }
  if(!list.length) return messages;
  var conv = convDepths(messages);
  var out = messages.slice();
  for(var ci = 0; ci < conv.length; ci++){
    var idx = conv[ci];
    var m = out[idx];
    var depth = conv.length - 1 - ci;
    var text = balanceTags(String(m.content == null ? "" : m.content));
    var changed = (text !== String(m.content == null ? "" : m.content));
    for(var j = 0; j < list.length; j++){
      var r = list[j];
      if(!placementOk(r, m.role) || !depthOk(r, depth)) continue;
      try{
        var t = runOne(r, text);
        if(t !== text){ text = t; changed = true; }
      }catch(e){
        try{ console.warn("[fusheng] st_regex prompt:", (r && r.scriptName) || "", e && e.message || e); }catch(_e){}
      }
    }
    if(changed) out[idx] = {role: m.role, content: text};
  }
  return out;
}

/* 2026-12-16: ST 显示兼容 — 模型原生 HTML(如预设 footer 的 <p><span> / section>details)
 * 在酒馆里按 HTML 渲染; 我们的 md 会转义全部标签导致源码裸奔。这里把配对的已知 HTML 块
 * 提取成白名单净化后的富文本占位块(占位符随 md 后回填), 并隐藏 ST 包裹标签(不删正文)。 */
function safeRawHtml(html){
  var s = sanitize(html);
  var allow = {p:1,span:1,details:1,summary:1,section:1,div:1,small:1,b:1,i:1,em:1,strong:1,u:1,br:1,ul:1,ol:1,li:1,h3:1,h4:1};
  return s.replace(/<\s*(\/?)\s*([A-Za-z][A-Za-z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g, function(all, slash, tag, attrs){
    tag = tag.toLowerCase();
    if(!allow[tag]) return "";
    if(slash) return "</" + tag + ">";
    attrs = attrs || "";
    var keep = [];
    attrs.replace(/([A-Za-z][\w:-]*)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g, function(am, name, eq, dq, sq, bare2){
      name = String(name || "").toLowerCase();
      var val = dq != null ? dq : (sq != null ? sq : (bare2 != null ? bare2 : ""));
      if(name === "open"){ keep.push("open"); return ""; }
      if(name === "role" || name === "aria-hidden" || name === "class" || name === "style"){
        keep.push(name + '="' + String(val).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;") + '"');
      }
      return "";
    });
    return "<" + tag + (keep.length ? " " + keep.join(" ") : "") + ">";
  });
}
function extractRawBlocks(text, out){
  var t = String(text);
  var re = /<(section|details|p|div|small|span)\b[^>]*>[\s\S]*?<\/\1>/gi;
  return t.replace(re, function(m){
    var idx = out.blocks.length;
    out.blocks.push(safeRawHtml(m));
    return "@@STREG" + idx + "@@";
  });
}

function stripLeftoverHTMLTags(t){
  return String(t).replace(/<\s*(\/?)\s*([A-Za-z][A-Za-z0-9-]*(?::[A-Za-z0-9-]+)?)(?=[\s\/>])[^>]*>/g, function(all, sl, name){
    return String(name || "").toLowerCase() === "br" ? "\n" : "";
  });
}

/* 2026-12-17 酒馆外链脚本占位: 卡常把界面写成 ```html <body><script>$('body').load(url)</script></body>```。
 * 我们按安全策略剥 script；若直接 sanitize 会只剩空白代码块。识别这种"仅外部载入"的替换,
 * 改成可见说明卡片(URL 仅 http/https 可点), 避免开场/状态栏/快速回复位置出现空框。 */
function _extLoadUrl(rep){
  var m = String(rep == null ? "" : rep).match(/\$\((?:["']?)body(?:["']?)\)\.load\(\s*["']([^"']+)["']\s*\)/i);
  if(!m) return "";
  var rest = String(rep).replace(/```[a-z]*/gi, "").replace(/<\/?body[^>]*>/gi, "").replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\s+/g, "");
  return rest ? "" : m[1];
}
function _extNoteHTML(url){
  /* 外链扩展页（$('body').load(...)）按安全策略不执行；不再在聊天里弹「酒馆扩展页面」说明卡，
   * 直接静默跳过，避免每条回复都顶一块红色提示。 */
  return "";
}
/* 2026-12-18 脚本驱动 HTML 面板（如 ST 状态栏里的音乐播放器）：
 * 预设正则替换常是整页 HTML，界面/播放逻辑全在内联或外链 <script> 里（React+Babel+Music.js）。
 * 安全策略下 script/on* 必须剥掉；直接 sanitize 会只剩空 #root + ```html 围栏 + 全局 <style>
 * （样式还会漏进整个 App），用户既看不到面板也没法播。识别这种"剥完无可见静态内容"的脚本壳，
 * 改渲染说明占位（只列外部脚本域名，均经转义），绝不执行任何脚本。 */
function _extScriptHosts(rep){
  var hosts = [];
  String(rep == null ? "" : rep).replace(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi, function(_all, u){
    var m = String(u || "").match(/^https?:\/\/([^\/?#]+)/i);
    if(m && m[1] && hosts.indexOf(m[1]) < 0) hosts.push(m[1]);
    return "";
  });
  return hosts;
}
function _scriptOnlyHtml(rep){
  var raw = String(rep == null ? "" : rep);
  if(!/<script\b/i.test(raw)) return null;
  var stripped = sanitize(raw)
    .replace(/```[a-z]*/gi, "")
    .replace(/<!DOCTYPE[^>]*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<title\b[\s\S]*?<\/title>/gi, "")
    .replace(/<\/?(?:html|head|body|meta|link)\b[^>]*>/gi, "");
  /* 2026-12-23 R1（收窄口径，对齐 sanitize 白名单）：
   * 现行 sanitize 白名单仅放行 img，audio/video/source/picture/canvas/svg 均被剥离。
   * 仅块内含 img 时不算脚本壳（保留图片）；其余媒体标签同块带 script 时仍走占位说明，不静默消失。 */
  if(/<img(?=[\s\/>])/i.test(stripped)) return null;
  var s = stripped
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, "")
    .replace(/\s+/g, "");
  if(s) return null;
  return { hosts: _extScriptHosts(raw) };
}
function _extScriptNoteHTML(info){
  var hosts = (info && info.hosts) || [];
  return '<div class="st-ext-note"><div class="st-ext-k">酒馆脚本面板</div>'
    + '<div class="st-ext-t">这块内容由预设脚本绘制（播放器/交互按钮等），当前版本不执行外部或内联脚本，已跳过该面板；可在「预设正则管理」里关闭对应脚本。</div>'
    + (hosts.length ? '<div class="st-ext-u">外部脚本：' + _fbEsc(hosts.join("、")) + '</div>' : '')
    + '</div>';
}
function applyDisplay(text, role, scripts, opts){
  var out = {text: balanceTags(String(text == null ? "" : text)), blocks: []};
  /* 摘要卡隐藏时，连标准 :::newspaper ... ::: 也先摘掉，避免被商店预设正则再渲染出来。 */
  try{
    if(role === "assistant" && !_npSummaryShow()){
      out.text = out.text.replace(/^[ \t]*:{1,3}\s*newspaper\b[\s\S]*?:::[ \t]*$/gim, "");
    }
  }catch(e){}
  if(!Array.isArray(scripts)){
    if(role === "assistant") out.text = applyNewspaperFallback(out.text, out);
    return out;
  }
  var depth = (opts && typeof opts.depth === "number") ? opts.depth : 0;
  var list = [];
  for(var i = 0; i < scripts.length; i++){
    var r = scripts[i];
    if(!r || r.disabled) continue;
    if(r.markdownOnly === true) list.push(r);
  }
  var t = out.text;
  if(!list.length){
    if(role === "assistant"){
      t = t.replace(/<\s*\/?\s*(?:content|摘要|我的续写|片尾)(?=[\s\/>])[^>]*>/gi, "");
      out.text = stripLeftoverHTMLTags(extractRawBlocks(t, out));
      out.text = applyNewspaperFallback(out.text, out);
    }
    return out;
  }
  for(var j = 0; j < list.length; j++){
    var r = list[j];
    if(!placementOk(r, role) || !depthOk(r, depth)) continue;
    try{
      var re = compile(r);
      var changed = false;
      t = t.replace(re, function(){
        var _rep = expandRep(r.replaceString, arguments);
        var rep = String(_rep == null ? "" : _rep);
        if(rep === ""){ changed = true; return ""; }
        var idx = out.blocks.length;
        var ext = _extLoadUrl(rep);
        var shell = ext ? null : _scriptOnlyHtml(rep);
        out.blocks.push(ext ? _extNoteHTML(ext) : (shell ? _extScriptNoteHTML(shell) : sanitize(rep)));
        changed = true;
        return "@@STREG" + idx + "@@";
      });
      if(changed) out.text = t;
    }catch(e){
      try{ console.warn("[fusheng] st_regex display:", (r && r.scriptName) || "", e && e.message || e); }catch(_e){}
    }
  }
  if(role === "assistant"){
    t = t.replace(/<\s*\/?\s*(?:content|摘要|我的续写|片尾)(?=[\s\/>])[^>]*>/gi, "");
    out.text = stripLeftoverHTMLTags(extractRawBlocks(t, out));
    out.text = applyNewspaperFallback(out.text, out);
  }
  return out;
}

if(typeof window !== "undefined"){
  window.RP_ST_REGEX = {
    applyPrompt: applyPrompt,
    applyDisplay: applyDisplay,
    balanceTags: balanceTags,
    compile: compile,
    _sanitize: sanitize
  };
}
})();

/* ST 角色卡局部正则（card.extensions.regex_scripts）运行期兼容层：
 *  - 脚本清洗与 cardimport.sanitizeRegexScripts 同口径（上限/字段/非法条目）；
 *  - 用户级开关单独存 nd_cardregex_off_<cardId>，与预设 nd_stregex_off_<presetId> 隔离；
 *  - 只按当前聊天绑定的角色卡解析脚本，切换/离开后自然失效，不写历史存储。 */
(function(){
"use strict";

var CARD_REGEX_MAX = 100;
var CR_NAME_MAX = 120, CR_FIND_MAX = 4000, CR_REPL_MAX = 4000;
var CR_TRIM_MAX = 200, CR_TRIM_LIST_MAX = 50, CR_PLACE_MAX = 10;
function _cap(v, max){ var s = String(v == null ? "" : v); return s.length > max ? s.slice(0, max) : s; }
function _finiteNum(v){
  if(v == null || v === "") return null;
  var n = Number(v);
  return isFinite(n) ? n : null;
}
function _validFind(s){
  return !!ND_PARSE_REGEX({findRegex: s});
}
function sanitizeScripts(raw){
  var out = [];
  try{
    if(!Array.isArray(raw)) return out;
    var lim = Math.min(raw.length, CARD_REGEX_MAX);
    for(var i = 0; i < lim; i++){
      try{
        var r = raw[i];
        if(!r || typeof r !== "object" || Array.isArray(r)) continue;
        if(typeof r.findRegex !== "string") continue;
        var findRegex = _cap(r.findRegex, CR_FIND_MAX);
        if(!findRegex.trim()) continue;
        if(!_validFind(findRegex)) continue;
        var trimStrings = [];
        if(Array.isArray(r.trimStrings)){
          for(var t = 0; t < r.trimStrings.length && t < CR_TRIM_LIST_MAX; t++){
            var ts = _cap(r.trimStrings[t], CR_TRIM_MAX);
            if(ts) trimStrings.push(ts);
          }
        }
        var placement = [];
        var plSrc = (r.placement == null) ? [2] : (Array.isArray(r.placement) ? r.placement : [r.placement]);
        for(var p = 0; p < plSrc.length && p < CR_PLACE_MAX; p++){
          var n = Number(plSrc[p]);
          if(isFinite(n) && placement.indexOf(n) < 0) placement.push(n);
        }
        if(!placement.length) placement = [2];
        out.push({
          id: _cap(r.id == null ? "" : r.id, CR_NAME_MAX),
          scriptName: _cap(r.scriptName == null ? (r.name == null ? "" : r.name) : r.scriptName, CR_NAME_MAX),
          findRegex: findRegex,
          replaceString: _cap(r.replaceString == null ? "" : r.replaceString, CR_REPL_MAX),
          trimStrings: trimStrings,
          placement: placement,
          disabled: r.disabled === true,
          markdownOnly: r.markdownOnly === true,
          promptOnly: r.promptOnly === true,
          minDepth: _finiteNum(r.minDepth),
          maxDepth: _finiteNum(r.maxDepth),
          runOnEdit: r.runOnEdit === true
        });
      }catch(e){}
    }
  }catch(e){}
  return out;
}

function _clone(x){
  try{ return JSON.parse(JSON.stringify(x)); }catch(e){ return x; }
}
function _offKey(cardId){ return "nd_cardregex_off_" + String(cardId || ""); }
function _loadOff(cardId){
  try{
    var o = JSON.parse(localStorage.getItem(_offKey(cardId)) || "{}");
    return (o && typeof o === "object") ? o : {};
  }catch(e){ return {}; }
}
function _saveOff(cardId, o){
  try{ localStorage.setItem(_offKey(cardId), JSON.stringify(o || {})); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function _applyOverrides(cardId, scripts){
  try{
    var ov = _loadOff(cardId);
    var T = (typeof RP_TAGS !== "undefined" && RP_TAGS) ||
      (typeof window !== "undefined" && window.RP_TAGS) || null;
    var active = null;
    if(T && !T._tagResolving && typeof T.resolveActiveTags === "function"){
      try{ active = T.resolveActiveTags(); }catch(e){ active = null; }
    }
    return scripts.map(function(r, i){
      var x = _clone(r);
      if(Object.prototype.hasOwnProperty.call(ov, String(i))){
        x.disabled = !!ov[String(i)];
      }else if(T && active && typeof T.matchName === "function"){
        var nm = (x.scriptName != null && x.scriptName !== "") ? x.scriptName : x.name;
        var m = T.matchName(nm, active);
        if(m !== null) x.disabled = !m;
      }
      return x;
    });
  }catch(e){ return scripts; }
}
function regexSetDisabled(cardId, idx, disabled){
  if(cardId == null || cardId === "") return false;
  var ov = _loadOff(cardId);
  ov[String(idx)] = !!disabled;
  _saveOff(cardId, ov);
  return true;
}
function regexResetDisabled(cardId){
  try{ localStorage.removeItem(_offKey(cardId)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return true;
}
function _cardIdOf(card){
  if(typeof card === "string") return card;
  return String((card && (card.id || card.cardId)) || "");
}
function _resolveCardData(card){
  if(!card) return null;
  if(typeof card === "string"){
    try{
      if(typeof RP_CARDIMPORT !== "undefined" && RP_CARDIMPORT.findById)
        return RP_CARDIMPORT.findById(card);
    }catch(e){}
    return null;
  }
  if(typeof card !== "object") return null;
  if(card.regexScripts != null) return card;
  if(card.id && typeof RP_CARDIMPORT !== "undefined" && RP_CARDIMPORT.findById){
    try{
      var full = RP_CARDIMPORT.findById(card.id);
      if(full) return full;
    }catch(e){}
  }
  return card;
}
/* 卡对象（或导入卡 id）-> 清洗 + 套用用户级覆盖后的脚本数组。 */
function scriptsForCard(card){
  try{
    var c = _resolveCardData(card);
    if(!c) return [];
    var raw = c.regexScripts;
    if(raw == null){
      var ext = (c.raw && typeof c.raw === "object") ? c.raw.extensions : null;
      raw = (ext && typeof ext === "object") ? ext.regex_scripts : null;
    }
    return _applyOverrides(_cardIdOf(c), sanitizeScripts(raw));
  }catch(e){ return []; }
}
function _enabledOnly(list){
  return (Array.isArray(list) ? list : []).filter(function(r){ return r && !r.disabled; });
}
function cardForTrav(trav){
  try{
    if(!trav || typeof trav !== "object") return null;
    if(trav.worldKind === "card" || (trav.worldKind !== "book" && trav.worldId)){
      if(trav.worldId && typeof RP_CARDIMPORT !== "undefined" && RP_CARDIMPORT.findById){
        var c = RP_CARDIMPORT.findById(trav.worldId);
        if(c) return c;
      }
    }
    if(trav.worldKind === "book" && trav.worldId && trav.charName &&
       typeof RP !== "undefined" && RP.findCard){
      return RP.findCard(trav.worldId, trav.charName);
    }
    if(trav.worldId && typeof RP_CARDIMPORT !== "undefined" && RP_CARDIMPORT.findById){
      var c2 = RP_CARDIMPORT.findById(trav.worldId);
      if(c2) return c2;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
/* 根据 CHAT 当前绑定解析角色卡；单聊(imported/custom)与穿越(card 世界)均可。 */
function cardForChat(chat){
  try{
    if(!chat || typeof chat !== "object") return null;
    if(chat.mode === "traverse" && chat.travId){
      var trav = (typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE.get)
        ? RP_TRAVERSE.get(chat.travId) : null;
      return cardForTrav(trav);
    }
    if(chat.mode === "single" || chat.mode == null || chat.mode === ""){
      if(!chat.runId || !chat.name) return null;
      if(chat.runId === "imported" && typeof RP_CARDIMPORT !== "undefined" && RP_CARDIMPORT.find){
        return RP_CARDIMPORT.find(chat.name);
      }
      if(typeof RP !== "undefined" && RP.findCard){
        var c = RP.findCard(chat.runId, chat.name);
        if(c){
          if(c.id && typeof RP_CARDIMPORT !== "undefined" && RP_CARDIMPORT.findById){
            try{
              var imp = RP_CARDIMPORT.findById(c.id);
              if(imp) return imp;
            }catch(e){ console.warn('[fusheng]', e && e.message || e); }
          }
          return c;
        }
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
function currentCard(){
  try{
    if(typeof CHAT === "undefined") return null;
    return cardForChat(CHAT);
  }catch(e){ return null; }
}
/* 当前聊天绑定角色卡的启用局部脚本；未在聊天中/拿不到卡 -> []。 */
function currentScripts(){
  try{
    var c = currentCard();
    return c ? _enabledOnly(scriptsForCard(c)) : [];
  }catch(e){ return []; }
}
function activeScripts(cardOrOpts, chat){
  try{
    var card = null, chatObj = chat || null;
    if(cardOrOpts && typeof cardOrOpts === "object" && !Array.isArray(cardOrOpts)){
      var isOpts = Object.prototype.hasOwnProperty.call(cardOrOpts, "card") ||
        Object.prototype.hasOwnProperty.call(cardOrOpts, "chat") ||
        Object.prototype.hasOwnProperty.call(cardOrOpts, "trav") ||
        Object.prototype.hasOwnProperty.call(cardOrOpts, "travId") ||
        Object.prototype.hasOwnProperty.call(cardOrOpts, "worldId");
      if(isOpts){
        if(cardOrOpts.card) card = cardOrOpts.card;
        if(cardOrOpts.chat) chatObj = cardOrOpts.chat;
        if(cardOrOpts.trav && !chatObj){
          var tr = cardOrOpts.trav;
          return _enabledOnly(scriptsForCard(cardForTrav(tr)));
        }
        if(cardOrOpts.travId && !chatObj)
          chatObj = {mode: "traverse", travId: cardOrOpts.travId};
        if(cardOrOpts.worldId && !chatObj && !card)
          return _enabledOnly(scriptsForCard(cardForTrav(cardOrOpts)));
      }else if(cardOrOpts.worldKind && cardOrOpts.worldId){
        return _enabledOnly(scriptsForCard(cardForTrav(cardOrOpts)));
      }else{
        card = cardOrOpts;
      }
    }else if(typeof cardOrOpts === "string"){
      card = cardOrOpts;
    }
    if(!card){
      if(!chatObj && typeof CHAT !== "undefined") chatObj = CHAT;
      card = cardForChat(chatObj);
    }
    return card ? _enabledOnly(scriptsForCard(card)) : [];
  }catch(e){ return []; }
}

if(typeof window !== "undefined"){
  window.RP_CARD_REGEX = {
    sanitizeScripts: sanitizeScripts,
    parseScripts: sanitizeScripts,
    normalizeScripts: sanitizeScripts,
    scriptsForCard: scriptsForCard,
    getScriptsForCard: scriptsForCard,
    cardForChat: cardForChat,
    cardForTrav: cardForTrav,
    currentCard: currentCard,
    currentScripts: currentScripts,
    activeScripts: activeScripts,
    regexSetDisabled: regexSetDisabled,
    regexResetDisabled: regexResetDisabled,
    _offKey: _offKey,
    _loadOff: _loadOff
  };
}
})();

/* 名称标签自动启停公共层（预设/正则/提示词/世界书共用）。
 * 语法：名称中的 【A】 / 【A&B】 / 【A|B】；多个 【...】 条件组任一命中即匹配。
 * 无标签 = 无约束（调用方保持原行为）；解析结果不写回任何源数据或 localStorage。 */
var RP_TAGS = (function(){
"use strict";

var TAG_RE = /【([^【】]*)】/g;
var API = { _tagResolving: false };

function str(v){ return v == null ? "" : String(v); }
function trim(v){ return str(v).trim(); }
function uniqPush(arr, seen, v){
  v = trim(v);
  if(v && !Object.prototype.hasOwnProperty.call(seen, v)){
    seen[v] = 1;
    arr.push(v);
  }
}
function dataRoot(){
  try{
    if(typeof window !== "undefined" && window && window.__DATA__) return window.__DATA__;
  }catch(e){ /* ignore */ }
  try{
    if(typeof __DATA__ !== "undefined" && __DATA__) return __DATA__;
  }catch(e){ /* ignore */ }
  return null;
}
function currentChat(){
  try{
    if(typeof CHAT !== "undefined" && CHAT) return CHAT;
  }catch(e){ /* ignore */ }
  return null;
}
function currentRun(){
  try{
    if(typeof RUN !== "undefined" && RUN) return RUN;
  }catch(e){ /* ignore */ }
  return null;
}
function parseGroup(inner){
  var raw = trim(inner);
  if(!raw) return null;
  var alts = [];
  raw.split(/[|｜]/).forEach(function(part){
    var req = [];
    part.split(/[&＆]/).forEach(function(t){
      t = trim(t);
      if(t) req.push(t);
    });
    if(req.length) alts.push(req);
  });
  if(!alts.length) return null;
  var tags = [], seen = {};
  alts.forEach(function(req){
    req.forEach(function(t){ uniqPush(tags, seen, t); });
  });
  return {raw: raw, alts: alts, tags: tags};
}
function parseName(name){
  var raw = str(name);
  var groups = [], tags = [], seen = {};
  var clean = raw.replace(TAG_RE, function(m, inner){
    var g = parseGroup(inner);
    if(g){
      groups.push(g);
      g.tags.forEach(function(t){ uniqPush(tags, seen, t); });
    }
    return "";
  }).replace(/[ \t]{2,}/g, " ").trim();
  return {raw: raw, clean: clean, groups: groups, tags: tags, hasTags: groups.length > 0};
}
function parseTags(name){ return parseName(name).tags; }
function parseGroups(name){ return parseName(name).groups; }
function stripTags(name){ return parseName(name).clean; }
function cleanName(name){ return parseName(name).clean; }
function isTagged(name){ return parseName(name).groups.length > 0; }
function toTagSet(activeTags){
  var set = {};
  if(activeTags == null) return set;
  if(typeof activeTags === "string") activeTags = [activeTags];
  if(Array.isArray(activeTags)){
    for(var i = 0; i < activeTags.length; i++){
      var t = trim(activeTags[i]);
      if(t) set[t] = 1;
    }
  }else if(typeof activeTags === "object"){
    try{
      if(typeof activeTags.forEach === "function"){
        activeTags.forEach(function(v){
          var t = trim(v);
          if(t) set[t] = 1;
        });
      }else{
        Object.keys(activeTags).forEach(function(k){
          if(activeTags[k]) set[trim(k)] = 1;
        });
      }
    }catch(e){ /* ignore */ }
  }else{
    var one = trim(activeTags);
    if(one) set[one] = 1;
  }
  return set;
}
function matchName(name, activeTags){
  var parsed = parseName(name);
  if(!parsed.groups.length) return null;
  var set = toTagSet(activeTags);
  for(var i = 0; i < parsed.groups.length; i++){
    var g = parsed.groups[i];
    for(var j = 0; j < g.alts.length; j++){
      var req = g.alts[j], ok = true;
      for(var k = 0; k < req.length; k++){
        if(!set[req[k]]){ ok = false; break; }
      }
      if(ok) return true;
    }
  }
  return false;
}
function entryEnabled(name, baseEnabled, optsOrTags){
  var active = Array.isArray(optsOrTags) ? optsOrTags
    : (optsOrTags && optsOrTags.activeTags ? optsOrTags.activeTags : resolveActiveTags(optsOrTags));
  var m = matchName(name, active);
  return m === null ? (baseEnabled !== false) : m;
}
function entryDisabled(name, baseDisabled, optsOrTags){
  var active = Array.isArray(optsOrTags) ? optsOrTags
    : (optsOrTags && optsOrTags.activeTags ? optsOrTags.activeTags : resolveActiveTags(optsOrTags));
  var m = matchName(name, active);
  return m === null ? !!baseDisabled : !m;
}
function _withGuard(fn){
  var old = API._tagResolving;
  API._tagResolving = true;
  try{ return fn(); }
  finally{ API._tagResolving = old; }
}
function _chatIdForPreset(chat){
  try{
    if(typeof stPresetChatId === "function") return stPresetChatId();
  }catch(e){ /* ignore */ }
  chat = chat || currentChat();
  if(!chat || typeof chat !== "object") return null;
  if(chat.mode === "traverse" && chat.travId) return "trav_" + chat.travId;
  var nm = (chat.mode === "group" && chat.members && chat.members.length)
    ? chat.members.join(",") : chat.name;
  if(!chat.runId || !nm) return null;
  try{
    if(typeof chatKey === "function") return chatKey(chat.runId, nm);
  }catch(e){ /* ignore */ }
  return "nd_chat_" + chat.runId + "_" + nm;
}
function _fallbackPresetName(){
  try{
    var id = null;
    var cid = _chatIdForPreset();
    if(cid){
      try{ id = localStorage.getItem("nd_stpreset_" + cid) || null; }catch(e){ /* ignore */ }
    }
    if(!id){
      try{
        if(typeof getRpCfg === "function"){
          var cfg = getRpCfg();
          if(cfg && cfg.stPreset) id = cfg.stPreset;
        }
      }catch(e){ /* ignore */ }
    }
    if(!id){
      try{
        var raw = JSON.parse(localStorage.getItem("nd_rp_cfg_v1") || "null");
        if(raw && raw.stPreset) id = raw.stPreset;
      }catch(e){ /* ignore */ }
    }
    if(!id) return "";
    var p = _withGuard(function(){
      if(typeof RP_PRESET !== "undefined" && RP_PRESET && typeof RP_PRESET.get === "function"){
        return RP_PRESET.get(id);
      }
      return null;
    });
    return p && p.name ? String(p.name) : "";
  }catch(e){ return ""; }
}
function _presetNameForTags(){
  if(typeof resolveStPreset === "function"){
    try{
      var p = _withGuard(function(){ return resolveStPreset(); });
      return p && p.name ? String(p.name) : "";
    }catch(e){ return ""; }
  }
  return _fallbackPresetName();
}
function _addTitle(out, v){
  if(v == null) return;
  v = String(v);
  if(v.trim()) out.push(v);
}
function _runTitles(opts){
  opts = opts || {};
  var out = [];
  if(Array.isArray(opts.titles)) opts.titles.forEach(function(v){ _addTitle(out, v); });
  if(opts.run || opts.runId){
    var onlyRun = opts.run || null;
    var onlyRunId = opts.runId || null;
    var D0 = dataRoot();
    if(!onlyRun && onlyRunId && D0 && D0.runs && D0.runs[onlyRunId]) onlyRun = D0.runs[onlyRunId];
    if(onlyRun && typeof onlyRun === "object"){
      _addTitle(out, onlyRun.title);
      _addTitle(out, onlyRun.name);
      _addTitle(out, onlyRun.novel);
    }
    return out;
  }
  var chat = opts.chat !== undefined ? opts.chat : currentChat();
  var trav = opts.trav || null;
  if(!trav && chat && typeof chat === "object" && chat.mode === "traverse"){
    if(chat.trav && typeof chat.trav === "object"){
      trav = chat.trav;
    }else if(chat.travId){
      try{
        if(typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE && typeof RP_TRAVERSE.get === "function"){
          trav = RP_TRAVERSE.get(chat.travId);
        }
      }catch(e){ /* ignore */ }
    }
  }
  if(trav && typeof trav === "object"){
    _addTitle(out, trav.worldName);
    _addTitle(out, trav.worldTitle);
    if(trav.worldKind === "card" && trav.worldId){
      try{
        if(typeof RP_CARDIMPORT !== "undefined" && RP_CARDIMPORT && typeof RP_CARDIMPORT.findById === "function"){
          var c = RP_CARDIMPORT.findById(trav.worldId);
          if(c) _addTitle(out, c.name);
        }
      }catch(e){ /* ignore */ }
    }
  }
  var runId = null;
  if(trav && trav.worldKind === "book" && trav.worldId) runId = trav.worldId;
  if(!runId && chat && typeof chat === "object"){
    if(chat.runId) runId = chat.runId;
    else if(chat.trav && chat.trav.worldId) runId = chat.trav.worldId;
    else if(chat.travId && trav && trav.worldId) runId = trav.worldId;
  }
  if(!runId){
    try{
      var cur = currentRun();
      if(cur && typeof cur === "object") runId = cur.run_id || cur.id || null;
    }catch(e){ /* ignore */ }
  }
  var run = opts.run || null;
  var D = dataRoot();
  if(!run && runId && D && D.runs && D.runs[runId]) run = D.runs[runId];
  if(run && typeof run === "object"){
    _addTitle(out, run.title);
    _addTitle(out, run.name);
    _addTitle(out, run.novel);
  }
  return out;
}
function resolveActiveTags(opts){
  opts = opts || {};
  var names = [];
  if(opts.presetName != null) _addTitle(names, opts.presetName);
  else _addTitle(names, _presetNameForTags());
  _runTitles(opts).forEach(function(v){ _addTitle(names, v); });
  var active = [], seen = {};
  names.forEach(function(n){
    parseName(n).tags.forEach(function(t){ uniqPush(active, seen, t); });
  });
  if(Array.isArray(opts.activeTags)) opts.activeTags.forEach(function(t){ uniqPush(active, seen, t); });
  return active;
}
function _optsActiveTags(opts){
  if(Array.isArray(opts)) return opts;
  if(opts && Array.isArray(opts.activeTags)) return opts.activeTags;
  return resolveActiveTags(opts);
}
function regexOverrides(pid){
  try{
    var o = JSON.parse(localStorage.getItem("nd_stregex_off_" + String(pid || "")) || "{}");
    return (o && typeof o === "object") ? o : {};
  }catch(e){ return {}; }
}
function effectiveRegexScripts(scripts, pid, opts){
  var active = _optsActiveTags(opts);
  var ov = (pid != null && pid !== "") ? regexOverrides(pid) : {};
  return (Array.isArray(scripts) ? scripts : []).map(function(r, i){
    if(!r || typeof r !== "object") return r;
    var x;
    try{ x = JSON.parse(JSON.stringify(r)); }catch(e){ x = {}; Object.keys(r).forEach(function(k){ x[k] = r[k]; }); }
    if(Object.prototype.hasOwnProperty.call(ov, String(i))){
      x.disabled = !!ov[String(i)];
      return x;
    }
    var nm = (x.scriptName != null && x.scriptName !== "") ? x.scriptName : x.name;
    var m = matchName(nm, active);
    if(m !== null) x.disabled = !m;
    return x;
  });
}
function filterRegexScripts(scripts, pid, opts){
  return effectiveRegexScripts(scripts, pid, opts).filter(function(r){ return r && !r.disabled; });
}
function _entryName(e){
  if(!e || typeof e !== "object") return "";
  var a = (e.title != null && String(e.title) !== "") ? String(e.title) : "";
  var b = (e.name != null && String(e.name) !== "") ? String(e.name) : "";
  if(a && isTagged(a)) return a;
  if(b && isTagged(b)) return b;
  return a || b || "";
}
function filterWorldbook(entries, opts){
  if(!Array.isArray(entries)) return entries;
  var active = _optsActiveTags(opts);
  return entries.map(function(e){
    if(!e || typeof e !== "object") return e;
    var m = matchName(_entryName(e), active);
    if(m === null) return e;
    if(!m) return null;
    var c;
    try{ c = JSON.parse(JSON.stringify(e)); }catch(_e){ c = {}; Object.keys(e).forEach(function(k){ c[k] = e[k]; }); }
    c.enabled = true;
    if(Object.prototype.hasOwnProperty.call(c, "disable")) c.disable = false;
    return c;
  }).filter(Boolean);
}
function autoState(name, opts){
  var active = _optsActiveTags(opts);
  var parsed = parseName(name);
  var m = matchName(name, active);
  return {tagged: m !== null, matched: m === true, tags: parsed.tags,
    clean: parsed.clean, activeTags: active};
}

API.parse = parseName;
API.parseName = parseName;
API.parseTags = parseTags;
API.parseGroups = parseGroups;
API.extractTags = parseTags;
API.stripTags = stripTags;
API.cleanName = cleanName;
API.isTagged = isTagged;
API.matchName = matchName;
API.matches = matchName;
API.entryEnabled = entryEnabled;
API.entryDisabled = entryDisabled;
API.resolveActiveTags = resolveActiveTags;
API.activeTags = resolveActiveTags;
API.regexOverrides = regexOverrides;
API.effectiveRegexScripts = effectiveRegexScripts;
API.filterRegexScripts = filterRegexScripts;
API.filterWorldbook = filterWorldbook;
API.autoState = autoState;
return API;
})();
if(typeof window !== "undefined") window.RP_TAGS = RP_TAGS;
