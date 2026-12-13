/* 正则 ReDoS 形态静态检查（共用）：按括号嵌套深度解析，不再用单层 [^()]* 启发式。
 * 与 rp/chat.js applyRegex 内的检查同源（F-R1），这里抽成独立文件供 lorebook 等
 * 单文件使用（F-R2：lorebook.safeRegexCheck 原有同型嵌套括号盲区，
 *  如 ((a+))+$ 能绕过旧检查，26 字符输入实测约 1s，长度每加 1 耗时约翻倍）。
 *
 * 拦截的形态：
 *  1) 嵌套量词：分组内含量词、分组本身又被大次数量词修饰 (a+)+ / ((a+))+ / (a?){20}；
 *     含分支的分组被无界量词修饰 (a|aa)+ / ((a|aa))+。
 *  2) 相邻同类量词 X*X*：两个大次数量词原子之间只隔可空原子，且字符集有交集，
 *     如 \d*\d*、.*.*、[a]*[a]*、\d+\s?\d+；字符集交集用探针字符实测，不靠字面比较。
 *  3) 链式重叠：同一序列里第三个与前者有交集的大次数量词（中间只隔有交集的必选原子），
 *     如 .*a.*b.*，多项式次数过高；两个（如 <a>(.*?)</a>\s*<b>）放行，靠执行侧截断兜底。
 *  4) 连续量词、量词前无原子、括号不配对：直接拒绝。
 * 普通（无量词无分支）分组展平参与相邻判定，防 (\d*)(\d*)x 这种套括号绕过。
 * 返回值：true = 形态危险，调用方应拒绝执行；false = 通过静态检查（仍需执行侧兜底）。
 */
var RP_SAFERE = (function(){
"use strict";
var QSTART = /^\{(\d+)(,(\d*))?\}/;
var SPECIAL = "\\^$.*+?()[]|/{}";
var ANY = "[\\s\\S]";
var PROBE = "09az AZ_-.,!?*+()[]<>/\\\"':;=#@&%~`|^$\t\r\n中文「」，。！？…—{}";

function readQ(p, i){
  var c = p.charAt(i);
  if(c === "*") return {min: 0, max: Infinity, len: 1};
  if(c === "+") return {min: 1, max: Infinity, len: 1};
  if(c === "?") return {min: 0, max: 1, len: 1};
  if(c === "{"){
    var m = QSTART.exec(p.slice(i));
    if(m) return {min: +m[1], max: m[2] ? (m[3] === "" ? Infinity : +m[3]) : +m[1], len: m[0].length};
  }
  return null;
}

var cache = Object.create(null);
function unsafe(p){
  p = String(p == null ? "" : p);
  if(!p || p.length > 200) return true;
  if(p in cache) return cache[p];
  return (cache[p] = parseUnsafe(p));
}

function parseUnsafe(p){
  var probe = PROBE + p, mcache = Object.create(null), bad = false;
  function mt(src){
    if(src in mcache) return mcache[src];
    var r = null;
    try{ r = new RegExp("^(?:" + src + ")$", "i"); }catch(e){ r = null; }
    return (mcache[src] = r);
  }
  function overlap(a, b){
    var A = mt(a), B = mt(b);
    if(!A || !B) return true;          /* 看不懂的原子按有交集处理（保守） */
    for(var k = 0; k < probe.length; k++){
      var ch = probe.charAt(k);
      if(A.test(ch) && B.test(ch)) return true;
    }
    return false;
  }
  function cp(s){ return {prev: s.prev, adj: s.adj, chain: s.chain}; }
  function frame(inh){ return {s: cp(inh), inh: cp(inh), first: null, alt: false, innerQ: false, innerMax: 0, look: false}; }
  function feed(fr, src, q, zw){
    if(fr.first === null && !zw) fr.first = src;
    if(q){ fr.innerQ = true; if(q.max > fr.innerMax) fr.innerMax = q.max; }
    if(zw) return;
    var s = fr.s;
    if(q && q.max > 8){
      if(s.prev !== null && overlap(s.prev, src)){
        if(s.adj){ bad = true; return; }      /* X*X* */
        s.chain++;
        if(s.chain >= 2){ bad = true; return; } /* 三连重叠 */
      } else s.chain = 0;
      s.prev = src; s.adj = true;
    } else if(q && q.min === 0){
      /* 可空原子：不打断相邻关系 */
    } else if(s.prev !== null){
      if(overlap(s.prev, src)) s.adj = false;
      else { s.prev = null; s.chain = 0; s.adj = false; }
    }
  }
  var stack = [frame({prev: null, adj: false, chain: 0})], i = 0, n = p.length;
  while(i < n && !bad){
    var fr = stack[stack.length - 1], c = p.charAt(i), src = null, zw = false, grp = null;
    if(c === "("){
      var look = /^\(\?(?:[=!]|<[=!])/.test(p.slice(i, i + 4)), hdr = 1;
      if(p.charAt(i + 1) === "?"){
        var c2 = p.charAt(i + 2);
        if(look) hdr = c2 === "<" ? 4 : 3;
        else if(c2 === ":") hdr = 3;
        else if(c2 === "<"){ var e1 = p.indexOf(">", i); hdr = e1 < 0 ? 3 : e1 - i + 1; }
        else return true;
      }
      var nf = frame(fr.s); nf.look = look;
      stack.push(nf); i += hdr; continue;
    }
    if(c === "|"){ fr.alt = true; fr.s = cp(fr.inh); i++; continue; }
    if(c === ")"){
      if(stack.length < 2) return true;
      grp = stack.pop(); fr = stack[stack.length - 1]; i++;
      zw = grp.look;
      src = (grp.alt || grp.first === null) ? ANY : grp.first;
    } else if(c === "^" || c === "$"){ zw = true; src = ""; i++; }
    else if(c === "\\"){
      var d = p.charAt(i + 1);
      if(!d) return true;
      if("dwsDWS".indexOf(d) >= 0){ src = "\\" + d; i += 2; }
      else if(d === "b" || d === "B"){ zw = true; src = ""; i += 2; }
      else if(/[1-9]/.test(d)){ src = ANY; i += 2; while(/[0-9]/.test(p.charAt(i))) i++; }
      else if(d === "k"){ src = ANY; var e2 = p.indexOf(">", i); i = e2 < 0 ? i + 2 : e2 + 1; }
      else if(d === "p" || d === "P"){
        src = ANY; i += 2;
        if(p.charAt(i) === "{"){ var e3 = p.indexOf("}", i); i = e3 < 0 ? i + 1 : e3 + 1; }
      }
      else if(d === "u"){ src = p.slice(i, i + 6); i += 6; }
      else if(d === "x"){ src = p.slice(i, i + 4); i += 4; }
      else if(d === "c"){ src = p.slice(i, i + 3); i += 3; }
      else { src = "\\" + d; i += 2; }
    } else if(c === "["){
      var j = i + 1;
      if(p.charAt(j) === "^") j++;
      while(j < n && p.charAt(j) !== "]") j += (p.charAt(j) === "\\") ? 2 : 1;
      if(j >= n) return true;
      src = p.slice(i, j + 1); i = j + 1;
    } else if(c === "."){ src = "."; i++; }
    else if(readQ(p, i)) return true;      /* 量词前无原子 / 连续量词 */
    else { src = SPECIAL.indexOf(c) >= 0 ? "\\" + c : c; i++; }
    var q = readQ(p, i);
    if(q){
      i += q.len;
      if(p.charAt(i) === "?") i++;          /* 惰性：回溯代价不变，照常判 */
      if(readQ(p, i)) return true;           /* 连续量词 */
    }
    if(grp){
      if(q && q.max > 1 && !grp.look){
        if(grp.innerQ && (q.max > 8 || grp.innerMax > 8)) return true;  /* 嵌套量词 */
        if(grp.alt && q.max > 8) return true;                           /* 分支 + 无界量词 */
      }
      if(grp.innerQ){ fr.innerQ = true; if(grp.innerMax > fr.innerMax) fr.innerMax = grp.innerMax; }
      if(grp.look) continue;                 /* 零宽断言不参与相邻判定 */
      if(!q && !grp.alt){                    /* 普通分组展平：外层接续组内相邻状态 */
        if(fr.first === null) fr.first = src;
        fr.s = grp.s; continue;
      }
    }
    feed(fr, src, q, zw);
  }
  if(bad) return true;
  return stack.length !== 1;
}

return {unsafe: unsafe};
})();
if(typeof window !== "undefined"){ window.RP_SAFERE = RP_SAFERE; }
