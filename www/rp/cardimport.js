/* 穿越 P0: 酒馆角色卡导入器
 * 支持 SillyTavern 角色卡 PNG（tEXt/iTXt chunk，keyword='chara'，base64 JSON）
 * 与纯 JSON（chara_card_v2 / v1 扁平格式）。
 * 解析后归一化为内部卡片 {name, fields, scenario, worldbook, raw}，
 * 存入 nd_imported_cards，可作为魂穿目标与卡片世界来源。
 */
const RP_CARDIMPORT = (function(){
"use strict";
var STORE = "nd_imported_cards";
/* ReDoS 静态闸（与 rp/lorebook.js、rp/chat.js 同源；角色卡 findRegex 上限 4000）。
 * rxUnsafe(p) === true 表示模式不安全（空/超长/灾难性回溯形态）。 */
var RX_UNSAFE = (function(){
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

function ascii(bytes){
  var s = "";
  for(var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
}
function b64ToUtf8(b64){
  var bin = atob(String(b64).replace(/\s+/g, ""));
  var bytes = new Uint8Array(bin.length);
  for(var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/* 从 PNG ArrayBuffer 里提取 chara JSON 字符串；失败抛错。
 * v3 双 chunk 卡: 同时收集 chara/ccv3, 优先返回 ccv3(v3 reader 优先读取,
 * 2026-10-07 接入 novel-distill chara_card_v3)。返回类型保持字符串。 */
function extractChara(pngBuf){
  var png = new Uint8Array(pngBuf);
  var sig = [137, 80, 78, 71, 13, 10, 26, 10], i;
  if(png.length < 20) throw new Error("不是 PNG 文件");
  for(i = 0; i < 8; i++) if(png[i] !== sig[i]) throw new Error("不是 PNG 文件");
  var pos = 8, charaText = null, ccv3Text = null;
  function grab(keyword, text){
    if(keyword === "ccv3"){ if(ccv3Text == null) ccv3Text = text; }
    else if(charaText == null) charaText = text;
  }
  while(pos + 12 <= png.length){
    var len = (png[pos] << 24) | (png[pos + 1] << 16) | (png[pos + 2] << 8) | png[pos + 3];
    if(len < 0 || pos + 12 + len > png.length) break;
    var type = String.fromCharCode(png[pos + 4], png[pos + 5], png[pos + 6], png[pos + 7]);
    var data = png.subarray(pos + 8, pos + 8 + len);
    if(type === "tEXt"){
      var z = data.indexOf(0);
      var kw = z > 0 ? ascii(data.subarray(0, z)) : "";
      if(kw === "chara" || kw === "ccv3"){
        grab(kw, b64ToUtf8(ascii(data.subarray(z + 1))));
      }
    } else if(type === "iTXt"){
      var p = data.indexOf(0);
      var kw2 = p > 0 ? ascii(data.subarray(0, p)) : "";
      if(kw2 === "chara" || kw2 === "ccv3"){
        var compFlag = data[p + 1], compMethod = data[p + 2];
        if(compFlag === 0 && compMethod === 0){
          var q = p + 3, lz = data.indexOf(0, q);
          if(lz < 0){ pos += 12 + len; continue; }
          q = lz + 1;
          var tz = data.indexOf(0, q);
          if(tz < 0){ pos += 12 + len; continue; }
          q = tz + 1;
          // iTXt 文本段为 UTF-8；酒馆卡此处仍常放 base64 JSON
          var txt = new TextDecoder().decode(data.subarray(q));
          try { grab(kw2, b64ToUtf8(txt)); } catch(e){ grab(kw2, txt); }
        }
        // 压缩过的 iTXt 罕见，跳过
      }
    } else if(type === "IEND"){
      break;
    }
    pos += 12 + len;
  }
  if(ccv3Text != null) return ccv3Text;
  if(charaText != null) return charaText;
  throw new Error("这张 PNG 里没有找到角色卡数据（需要酒馆导出的卡片图）");
}

function parseCardJson(text){
  var t = String(text || "").trim().replace(/^\uFEFF/, "");
  var o = JSON.parse(t);
  if(o && o.data){                     // chara_card_v2 / chara_card_v3
    if(o.spec) o.data.spec = o.spec;   // v3 标记透传, normalizeTavern 可用
    return o.data;
  }
  if(o && (o.name || o.description)) return o;  // v1 扁平
  throw new Error("JSON 里没有角色卡字段");
}

/* sapiA: 输入格式与规范化层接入。优先委托 RP_CARDFORMAT（V1/V2/V3/PNG/CHARX + 统一报告）；
 * 独立加载（旧测试只加载 cardimport.js）时保留最小 JSON/PNG 兜底，不改变旧 normalizeTavern。 */
function _cfEmptyReport(){
  return {version: 2, status: "converted", entries: [],
    counts: {converted: 0, degraded: 0, stripped: 0, rejected: 0, manual: 0}};
}
function parseCardInput(input, opts){
  if(typeof RP_CARDFORMAT !== "undefined" && RP_CARDFORMAT && typeof RP_CARDFORMAT.parseCardInput === "function"){
    return RP_CARDFORMAT.parseCardInput(input, opts);
  }
  var report = _cfEmptyReport();
  try{
    var o;
    if(typeof input === "string") o = JSON.parse(input.trim().replace(/^\uFEFF/, ""));
    else if(input && typeof input === "object" && Object.prototype.toString.call(input) === "[object Object]") o = input;
    else if(input && (ArrayBuffer.isView(input) || Object.prototype.toString.call(input) === "[object ArrayBuffer]")){
      var bytes = ArrayBuffer.isView(input) ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength) : new Uint8Array(input);
      o = JSON.parse(extractChara(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
    } else throw new Error("不支持的输入类型");
    var wrapped = !!(o && o.data && typeof o.data === "object");
    var data = wrapped ? o.data : o;
    var spec = wrapped && o.spec ? String(o.spec) : "";
    var fmt = spec === "chara_card_v3" ? "v3" : (wrapped ? "v2" : "v1");
    if(wrapped && spec) data.spec = o.spec;
    return {ok: true, format: fmt, version: {detected: fmt}, data: data, report: report};
  }catch(e){
    report.status = "rejected";
    report.entries.push({status: "rejected", path: "input", source: "json", reason: "解析失败: " + (e && e.message || e)});
    report.counts.rejected = 1;
    return {ok: false, format: "unknown", version: {detected: "unknown"}, data: null, report: report};
  }
}
function normalizeCardInput(input, opts){
  if(typeof RP_CARDFORMAT !== "undefined" && RP_CARDFORMAT && typeof RP_CARDFORMAT.normalizeCardInput === "function"){
    return RP_CARDFORMAT.normalizeCardInput(input, opts);
  }
  return parseCardInput(input, opts);
}

/* 从 mes_example 提取 {{char}}: 台词行 (短引用, 供【说话方式】用) */
function exampleLines(mesExample, charName){
  var out = [];
  String(mesExample || "").split(/<START>/i).forEach(function(blk){
    blk.split("\n").forEach(function(line){
      /* P2-11: 角色名进正则前统一走 escRe 防正则注入（此前与 escRe 重复的内联转义已删） */
      var m = line.match(/^\s*\{\{\s*char\s*\}\}\s*:\s*(.+)$/i) ||
              (charName && line.match(new RegExp("^\\s*" + escRe(charName) + "\\s*[:：]\\s*(.+)$")));
      if(m && m[1].trim()) out.push(m[1].trim());
    });
  });
  return out;
}

function escRe(s){ return String(s == null ? "" : s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

/* mes_example 多轮结构保留: 每个 <START> 块 -> {turns:[{who, text}]}, few-shot 用真实对话, 不再配假 opener。
 *
 * 必须保留原始发言顺序: ST 卡里 {{char}} 常在 {{user}} 之前开口(承接上一轮的补充、抢话,
 * 或角色先调侃一句), 2026-10-15 之前按说话人分桶成 {user, char} 且 user 恒在前, 那类块会被
 * 重排成"角色在回答自己还没听到的话"——few-shot 一旦这样, 模型学到的问答配对就是错位的,
 * 回复里我/你的指代随之翻转(回归: tests/test_imported_pronoun.js)。 */
function exampleBlocks(mesExample, charName){
  var blocks = [];
  String(mesExample || "").split(/<START>/i).forEach(function(blk){
    var turns = [];
    /* 一条发言 = 一个说话人标签行 + 其后所有无标签续行。
     * ST 卡(实测 /home/hatch/workspace/rp-test/misaka_card.json)的角色回复常是多段:
     * 只有第一行带 {{char}}: 标签, 后面的台词段与动作段全是裸行。此前解析只收标签行,
     * 于是 few-shot 里角色只剩一个动作描写, 真正的台词全丢了。 */
    function append(who, s){
      s = String(s == null ? "" : s).replace(/\s+$/, "");
      if(!s.trim()){
        /* 空行 = 段间距, 挂在当前发言末尾 */
        if(turns.length && !/\n$/.test(turns[turns.length - 1].text)) turns[turns.length - 1].text += "\n";
        return;
      }
      if(!who) return;               /* 首个说话人标签之前的裸行(前言/空行), 丢弃 */
      if(turns.length && turns[turns.length - 1].who === who){
        var cur = turns[turns.length - 1];
        cur.text = cur.text.replace(/\n+$/, "") + "\n" + s.trim();
        return;
      }
      turns.push({who: who, text: s.trim()});
    }
    blk.split("\n").forEach(function(line){
      var um = line.match(/^\s*\{\{\s*user\s*\}\}\s*:\s*(.+)$/i);
      if(um){ append("user", um[1]); return; }
      var cm = line.match(/^\s*\{\{\s*char\s*\}\}\s*:\s*(.+)$/i) ||
               (charName && line.match(new RegExp("^\\s*" + escRe(charName) + "\\s*[:：]\\s*(.+)$", "i")));
      if(cm){ append("char", cm[1]); return; }
      append(turns.length ? turns[turns.length - 1].who : null, line);
    });
    turns.forEach(function(t){ t.text = t.text.replace(/\n+$/, ""); });
    /* 只有用户说话的块不成对(角色没接话), 丢掉, 否则 few-shot 教出"玩家说了没人应" */
    if(turns.some(function(t){ return t.who === "char"; })) blocks.push({turns: turns});
  });
  return blocks;
}

/* 块形状判定: 有序 turns。旧卡(2026-10-15 前入库)只有 {user, char} 分桶, 顺序已在导入时丢失。 */
function hasTurns(b){ return !!(b && Array.isArray(b.turns) && b.turns.length); }

/* 无 raw.mes_example 可重解析时的兜底: 旧形状本就只记录了 user->char 的先后, 按原样补 turns。 */
function upgradeBlocks(blocks){
  return (blocks || []).map(function(b){
    if(hasTurns(b)) return b;
    b = b || {};
    var turns = [];
    if(b.user) turns.push({who:"user", text:String(b.user)});
    if(b.char) turns.push({who:"char", text:String(b.char)});
    return {turns: turns};
  });
}

/* ST 角色卡局部正则(regex_scripts) 清洗: 卡是网上拿来的不可信 JSON。
 * 只保留 ST 正则所需字段; 字符串/数组/深度有上限; 非法条目直接丢弃, 不抛错。 */
var CARD_REGEX_MAX = 100;
var CR_NAME_MAX = 120, CR_FIND_MAX = 4000, CR_REPL_MAX = 4000;
var CR_TRIM_MAX = 200, CR_TRIM_LIST_MAX = 50, CR_PLACE_MAX = 10;
var CARD_NATIVE_PLACEMENTS = {1: "user", 2: "assistant"};
var CARD_TEMPLATE_RE = /<%[\s\S]*?(?:%>|$)|<\?[\s\S]*?(?:\?>|$)|\{\{\s*[#\/][\s\S]*?(?:\}\}|$)/g;
function _crCap(v, max){ var s = String(v == null ? "" : v); return s.length > max ? s.slice(0, max) : s; }
function makeCardConversionReport(){
  return {version: 1, converted: [], discarded: [], warnings: [], templateStrips: [], missing: []};
}
function _ccReport(list, item){ if(list && item) list.push(item); }
function stripCardTemplate(value, path, report){
  var s = String(value == null ? "" : value), hits = 0;
  var clean = s.replace(CARD_TEMPLATE_RE, function(m){ hits++; return ""; });
  if(hits && report){
    report.templateStrips.push({path: path, count: hits, reason: "移除不支持的 EJS/模板标记，避免进入 prompt"});
    report.converted.push({source: path, target: path, reason: "剥离模板标记", detail: hits + " 处"});
  }
  return clean;
}
function sanitizeCardRegexReplacement(value, path, report){
  var original = String(value == null ? "" : value);
  var templated = stripCardTemplate(original, path, report);
  var clean = templated;
  try{
    if(typeof RP_ST_REGEX !== "undefined" && RP_ST_REGEX && typeof RP_ST_REGEX._sanitize === "function"){
      clean = RP_ST_REGEX._sanitize(templated);
    }else{
      /* Defensive standalone fallback: discard active containers and all remaining markup. */
      clean = templated.replace(/<(script|style|iframe|object|embed|svg|math)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, "")
        .replace(/<[^>]*>/g, "");
    }
    var unsafeImage = false;
    clean = clean.replace(/<img\b[^>]*>/gi, function(tag){
      var srcMatch = tag.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      if(!srcMatch) return tag;
      var src = srcMatch[1] != null ? srcMatch[1] : (srcMatch[2] != null ? srcMatch[2] : srcMatch[3]);
      if(/^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(String(src || "").trim())) return tag;
      unsafeImage = true;
      return "";
    });
    if(clean !== templated){
      _ccReport(report && report.discarded, {source: path, reason: "不安全或不支持的状态栏 HTML 已清洗"});
    }
    if(unsafeImage){
      _ccReport(report && report.discarded, {source: path, reason: "外部或非白名单图片资源 URL 已移除"});
    }
  }catch(e){
    clean = "";
    _ccReport(report && report.discarded, {source: path, reason: "HTML 清洗失败，替换内容已剥离"});
  }
  return clean;
}
function _ccScalar(v){
  var s = String(v == null ? "" : v).trim();
  if(/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s);
  if(s === "true") return true;
  if(s === "false") return false;
  if((s.charAt(0) === "'" && s.charAt(s.length - 1) === "'") || (s.charAt(0) === '"' && s.charAt(s.length - 1) === '"')) return s.slice(1, -1);
  return s;
}
function _ccParseInitYaml(text){
  var root = {}, stack = [{indent: -1, obj: root}];
  String(text == null ? "" : text).split(/\r?\n/).forEach(function(line){
    if(!line.trim() || /^\s*#/.test(line)) return;
    var m = line.match(/^(\s*)([^:：\n]+?)\s*[:：]\s*(.*)$/);
    if(!m) return;
    var indent = m[1].length, key = m[2].trim(), val = m[3].trim();
    if(!key) return;
    while(stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
    var parent = stack[stack.length - 1].obj;
    if(val === ""){ parent[key] = {}; stack.push({indent: indent, obj: parent[key]}); }
    else parent[key] = _ccScalar(val);
  });
  return root;
}
function _ccFlattenVars(value, prefix, out){
  if(value == null) return;
  if(typeof value !== "object" || Array.isArray(value)){
    if(prefix) out[prefix] = value;
    return;
  }
  Object.keys(value).forEach(function(key){
    var path = prefix ? prefix + "." + key : key;
    _ccFlattenVars(value[key], path, out);
  });
}
function extractCardVars(worldbook, report){
  var initial = {}, updateRules = [], wb = Array.isArray(worldbook) ? worldbook : [];
  wb.forEach(function(e){
    var title = String((e && (e.title || e.name || e.comment)) || ""), content = String((e && e.content) || "");
    if(/(^|[\[【])InitVar|初始化/i.test(title) || /^\s*角色状态\s*[:：]/.test(content)){
      var parsed = _ccParseInitYaml(content);
      if(parsed && Object.keys(parsed).length && !Object.keys(initial).length){
        _ccFlattenVars(parsed, "", initial);
        _ccReport(report && report.converted, {source: title || "InitVar", target: "vars.initial", reason: "提取 MVU 初始值"});
      }
    }
    if(/变量(?:更新)?规则|<变量更新规则>/i.test(title + " " + content)){
      var clean = content.replace(/<\/?变量更新规则>/g, "").trim();
      updateRules.push({source: title || "变量更新规则", text: clean, parsed: _ccParseInitYaml(clean)});
      _ccReport(report && report.converted, {source: title || "变量更新规则", target: "vars.updateRules", reason: "提取 MVU 更新规则"});
    }
  });
  var hasVarHint = wb.some(function(e){
    var title = String((e && (e.title || e.name || e.comment)) || ""), content = String((e && e.content) || "");
    return /InitVar|初始化|变量(?:更新)?规则|<变量更新规则>/i.test(title + " " + content);
  });
  if(hasVarHint && !Object.keys(initial).length) _ccReport(report && report.missing, {field: "vars.initial", reason: "未找到 InitVar/初始化条目"});
  if(hasVarHint && !updateRules.length) _ccReport(report && report.missing, {field: "vars.updateRules", reason: "未找到变量更新规则"});
  return {initial: initial, updateRules: updateRules};
}
function _crFiniteNum(v){
  if(v == null || v === "") return null;
  var n = Number(v);
  return isFinite(n) ? n : null;
}
function _crValidFind(s){
  try{
    var pat = s, flags = "";
    var m = s.match(/^\/([\s\S]*)\/([a-z]*)$/);
    if(m){ pat = m[1]; flags = m[2] || ""; }
    flags = flags.replace(/[^gimsuy]/g, "");
    if(!pat) return false;
    if(pat.length > 4000 || RX_UNSAFE(pat)) return false;
    new RegExp(pat, flags);
    return true;
  }catch(e){ return false; }
}
function sanitizeCardRegexScripts(raw, report){
  var out = [];
  try{
    if(!Array.isArray(raw)) return out;
    var lim = Math.min(raw.length, CARD_REGEX_MAX);
    for(var i = 0; i < lim; i++){
      try{
        var r = raw[i];
        if(!r || typeof r !== "object" || Array.isArray(r)) continue;
        if(typeof r.findRegex !== "string") continue;
        var findRegex = _crCap(r.findRegex, CR_FIND_MAX);
        if(!findRegex.trim()) continue;
        if(!_crValidFind(findRegex)) continue;
        var trimStrings = [];
        if(Array.isArray(r.trimStrings)){
          for(var t = 0; t < r.trimStrings.length && t < CR_TRIM_LIST_MAX; t++){
            var ts = _crCap(r.trimStrings[t], CR_TRIM_MAX);
            if(ts) trimStrings.push(ts);
          }
        }
        var placement = [], unsupportedPlacement = [];
        var plSrc = (r.placement == null) ? [2] : (Array.isArray(r.placement) ? r.placement : [r.placement]);
        for(var p = 0; p < plSrc.length && p < CR_PLACE_MAX; p++){
          var n = Number(plSrc[p]);
          if(!isFinite(n)) continue;
          if(CARD_NATIVE_PLACEMENTS[n]){
            if(placement.indexOf(n) < 0) placement.push(n);
          }else if(unsupportedPlacement.indexOf(n) < 0) unsupportedPlacement.push(n);
        }
        if(unsupportedPlacement.length) _ccReport(report && report.discarded, {source: "regex_scripts[" + i + "]", reason: "不支持的 placement，原生正则只支持 1(user)/2(assistant)", detail: unsupportedPlacement});
        if(!placement.length){
          _ccReport(report && report.discarded, {source: "regex_scripts[" + i + "]", reason: "没有可用的原生 placement，脚本未启用", detail: unsupportedPlacement});
          continue;
        }
        if(r.minDepth != null || r.maxDepth != null){
          var lo = _crFiniteNum(r.minDepth), hi = _crFiniteNum(r.maxDepth);
          if(lo != null && hi != null && lo > hi) _ccReport(report && report.warnings, {source: "regex_scripts[" + i + "]", reason: "minDepth 大于 maxDepth，保留原值但不会命中"});
          else _ccReport(report && report.converted, {source: "regex_scripts[" + i + "]", target: "native regex depth", reason: "按 0=最新消息的原生 depth 语义保留范围"});
        }
        out.push({
          id: _crCap(r.id == null ? "" : r.id, CR_NAME_MAX),
          scriptName: _crCap(r.scriptName == null ? (r.name == null ? "" : r.name) : r.scriptName, CR_NAME_MAX),
          findRegex: findRegex,
          replaceString: sanitizeCardRegexReplacement(_crCap(r.replaceString == null ? "" : r.replaceString, CR_REPL_MAX), "regex_scripts[" + i + "].replaceString", report),
          trimStrings: trimStrings,
          placement: placement,
          disabled: r.disabled === true,
          markdownOnly: r.markdownOnly === true,
          promptOnly: r.promptOnly === true,
          minDepth: _crFiniteNum(r.minDepth),
          maxDepth: _crFiniteNum(r.maxDepth),
          runOnEdit: r.runOnEdit === true
        });
        _ccReport(report && report.converted, {source: "regex_scripts[" + i + "]", target: "regexScripts", reason: "清洗为原生正则脚本"});
      }catch(e){
        _ccReport(report && report.discarded, {source: "regex_scripts[" + i + "]", reason: "坏正则脚本条目已丢弃"});
      }
    }
  }catch(e){ /* 非数组/异常输入按空处理 */ }
  return out;
}

/* Tavern 卡 -> 内部卡片 */
/* 2026-12-17 酒馆卡世界书结构化: 只读卡自带 worldbook, 不调模型、不编造。
 * 解析 character_list / character_information / supporting_character -> profiles + relations,
 * 地点/世界观条目 -> places, 故事基调 -> tone。存 card.tavernStructure 供档案页/人物锚点用。 */
/* 2026-12-17 MVU Zod schema: tavern_helper 脚本里的 clamp 范围与 enum 校验。
 * 只提取数值 bounds 与 enum 名, 不执行远程脚本; 用来修正"变量规则写 0-200
 * 但 schema 实际 clamp 到 0-100"的作者不一致, 并限制模型写入越界值。 */
function collectTavernHelperText(tavernHelper){
  var out = [], seen = [];
  function walk(v, depth){
    if(depth > 8 || v == null) return;
    if(typeof v === "string"){
      if(v.trim()) out.push(v);
      return;
    }
    if(typeof v !== "object") return;
    if(seen.indexOf(v) >= 0) return;
    seen.push(v);
    if(Array.isArray(v)){
      v.slice(0, 500).forEach(function(x){ walk(x, depth + 1); });
    }else{
      Object.keys(v).slice(0, 500).forEach(function(k){ walk(v[k], depth + 1); });
    }
  }
  walk(tavernHelper, 0);
  return out;
}
function extractMvuRuntime(tavernHelper){
  var out = {initial: {}, updateRules: []};
  var content = collectTavernHelperText(tavernHelper).join("\n");
  var initRe = /\binitvar\s*\(\s*["'`]([^"'`]+)["'`]\s*,\s*([^,)]+)\s*\)/gi, m;
  while((m = initRe.exec(content))){
    var raw = String(m[2]).trim();
    try{ out.initial[m[1].trim()] = JSON.parse(raw); }catch(e){ out.initial[m[1].trim()] = _ccScalar(raw); }
  }
  var ruleRe = /(?:^|[\n;])\s*[^\n;]*(?:setvar|incvar|decvar|updateVariable|setVariable|modifyVariable)\s*\([^\n;]*\)/gi;
  while((m = ruleRe.exec(content))){
    var line = m[0].replace(/^\s*/, "").trim();
    if(line && out.updateRules.indexOf(line) < 0) out.updateRules.push(line.slice(0, 500));
  }
  return out;
}
function extractMvuSchema(tavernHelper){
  var out = {bounds: {}, enums: {}};
  try{
    var scripts = [];
    if(Array.isArray(tavernHelper)){
      for(var i = 0; i < tavernHelper.length; i++){
        var it = tavernHelper[i];
        if(Array.isArray(it) && it[0] === "scripts" && Array.isArray(it[1])) { scripts = it[1]; break; }
      }
    } else if(tavernHelper && Array.isArray(tavernHelper.scripts)) scripts = tavernHelper.scripts;
    var content = collectTavernHelperText(tavernHelper).join("\n");
    if(!/registerMvuSchema|z\.object/i.test(content)) return out;
    var path = [], lines = content.split(/\r?\n/);
    for(var li = 0; li < lines.length; li++){
      var ln = lines[li];
      var mObj = ln.match(/^\s*([A-Za-z_\u4e00-\u9fa5][\w\u4e00-\u9fa5]*)\s*:\s*z\.object\(\s*\{/);
      if(mObj){ path.push(mObj[1]); continue; }
      var mClamp = ln.match(/^\s*([A-Za-z_\u4e00-\u9fa5][\w\u4e00-\u9fa5]*)\s*:\s*z\.coerce\.number\(\)[\s\S]*?clamp\(v,\s*(-?\d+),\s*(-?\d+)\)/);
      if(mClamp){
        var p1 = path.concat([mClamp[1]]).join(".");
        out.bounds[p1] = {min: Number(mClamp[2]), max: Number(mClamp[3])};
        continue;
      }
      var mEnum = ln.match(/^\s*([A-Za-z_\u4e00-\u9fa5][\w\u4e00-\u9fa5]*)\s*:\s*z\.enum\(\[([^\]]+)\]\)/);
      if(mEnum){
        var vals = [], vr = /['"]([^'"]+)['"]/g, vm;
        while((vm = vr.exec(mEnum[2]))) vals.push(vm[1]);
        out.enums[path.concat([mEnum[1]]).join(".")] = vals;
        continue;
      }
      if(/^\s*\}\)\s*,?\s*$/.test(ln) && path.length) path.pop();
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return out;
}
function mergeCardVars(worldVars, runtime, report){
  var vars = worldVars || {initial: {}, updateRules: []}, rt = runtime || {initial: {}, updateRules: []};
  if(!Object.keys(vars.initial || {}).length && Object.keys(rt.initial || {}).length){
    vars.initial = rt.initial;
    _ccReport(report && report.converted, {source: "extensions.tavern_helper", target: "vars.initial", reason: "提取 initvar 初始值"});
    (report.missing || []).forEach(function(item){ if(item.field === "vars.initial") item.resolved = true; });
  }else if(Object.keys(rt.initial || {}).length){
    vars.initial = Object.assign({}, rt.initial, vars.initial || {});
    _ccReport(report && report.converted, {source: "extensions.tavern_helper", target: "vars.initial", reason: "合并 initvar 初始值"});
    (report.missing || []).forEach(function(item){ if(item.field === "vars.initial") item.resolved = true; });
  }
  if((vars.updateRules || []).length === 0 && (rt.updateRules || []).length){
    vars.updateRules = rt.updateRules.map(function(text){ return {source: "extensions.tavern_helper", text: text, parsed: {}}; });
    _ccReport(report && report.converted, {source: "extensions.tavern_helper", target: "vars.updateRules", reason: "提取变量更新调用"});
    (report.missing || []).forEach(function(item){ if(item.field === "vars.updateRules") item.resolved = true; });
  }else if((rt.updateRules || []).length){
    vars.updateRules = (vars.updateRules || []).concat(rt.updateRules.map(function(text){ return {source: "extensions.tavern_helper", text: text, parsed: {}}; }));
    _ccReport(report && report.converted, {source: "extensions.tavern_helper", target: "vars.updateRules", reason: "追加变量更新调用"});
    (report.missing || []).forEach(function(item){ if(item.field === "vars.updateRules") item.resolved = true; });
  }
  return vars;
}
function conversionReportText(card){
  var r = card && card.conversionReport;
  if(!r) return "未生成转换报告（旧卡或非酒馆卡）。";
  var lines = ["转换报告 v" + r.version, "已转换：" + r.converted.length, "已丢弃：" + r.discarded.length, "警告：" + r.warnings.length, "模板标记剥离：" + r.templateStrips.length, "缺失项：" + r.missing.filter(function(x){ return !x.resolved; }).length];
  function add(title, list){
    if(!list.length) return;
    lines.push(title + "：");
    list.slice(0, 20).forEach(function(x){ lines.push("- " + (x.source || x.path || x.field || "项") + "：" + (x.reason || "") + (x.detail ? "（" + JSON.stringify(x.detail) + "）" : "")); });
    if(list.length > 20) lines.push("- …另有 " + (list.length - 20) + " 项");
  }
  add("丢弃", r.discarded); add("警告", r.warnings); add("缺失", r.missing.filter(function(x){ return !x.resolved; }));
  return lines.join("\n");
}

/* sapiB: 内容转换层接入。只读消费 RP_CARDCONVERT 的结果:
 * 世界书/提示槽位/多开场/宏/QuickReply 的映射与报告统一挂到导入卡上,
 * 供 UI 与回放读, 不改动 normalizeTavern 既有字段映射。
 * 独立加载 (未加载 cardconvert.js) 时返回空结果, 不影响旧路径。 */
function hasContentConverter(){
  return typeof RP_CARDCONVERT !== "undefined" && RP_CARDCONVERT &&
         typeof RP_CARDCONVERT.convert === "function";
}
function convertCardContent(input){
  if(hasContentConverter()){
    try{ return RP_CARDCONVERT.convert(input); }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  return {worldbook: [], promptSlots: [], openings: [], macros: [], quickReplies: [],
    report: {version: 1, status: "converted", entries: [],
      counts: {converted: 0, degraded: 0, stripped: 0, rejected: 0, manual: 0}}};
}
/* 内容转换报告 -> 人读文本。报告条目统一带 status/path/reason/rule, 未知项在 manual。 */
function contentReportText(cardOrResult){
  var r = cardOrResult && cardOrResult.contentReport ? cardOrResult.contentReport
        : (cardOrResult && cardOrResult.report ? cardOrResult.report : null);
  if(!r) return "未生成内容转换报告（旧卡或非酒馆卡）。";
  var c = r.counts || {};
  var lines = ["内容转换报告 v" + (r.version || 1),
    "状态：" + (r.status || "unknown"),
    "统计：已转换 " + (c.converted || 0) + "，降级 " + (c.degraded || 0) +
      "，剥离 " + (c.stripped || 0) + "，拒绝 " + (c.rejected || 0) +
      "，待人工 " + (c.manual || 0)];
  var entries = Array.isArray(r.entries) ? r.entries : [];
  if(!entries.length) return lines.join("\n");
  lines.push("明细：");
  entries.slice(0, 40).forEach(function(e){
    lines.push("- [" + e.status + "] " + e.path + "：" + e.reason +
      (e.raw ? " [" + e.raw + "]" : "") + (e.rule ? " <" + e.rule + ">" : ""));
  });
  if(entries.length > 40) lines.push("- …另有 " + (entries.length - 40) + " 项");
  return lines.join("\n");
}

function extractTavernStructure(worldbook){
  var out = {profiles: [], relations: [], places: [], tone: ""};
  try{
    var wb = Array.isArray(worldbook) ? worldbook : [];
    var pmap = {}, order = [];
    function addP(name, patch){
      name = String(name || "").trim();
      if(!name || name.length > 40) return;
      var p = pmap[name];
      if(!p){ p = pmap[name] = {name: name, gender: "", age: "", basic: "", status: "", presence: "", appear: ""}; order.push(name); }
      Object.keys(patch || {}).forEach(function(k){ if(patch[k] && !p[k]) p[k] = String(patch[k]).trim(); });
    }
    wb.forEach(function(e){
      var title = String((e && (e.title || e.name || e.comment)) || "");
      var c = String((e && e.content) || "");
      if(!c.trim()) return;
      if(/故事基调|story_tone/i.test(title) || /<story_tone>/i.test(c)){
        var tm = c.match(/核心主题\s*[:：]\s*([^\n]+)/);
        if(tm) out.tone = tm[1].trim().slice(0, 80);
      }
      if(/角色列表|character_list/i.test(title) || /<character_list>/i.test(c)){
        var lines = c.split(/\r?\n/), cur = "";
        for(var i = 0; i < lines.length; i++){
          var ln = lines[i];
          var m = ln.match(/^\s{2}([^\s].{1,23}?)[：:]\s*$/);
          if(m){ cur = m[1].trim(); addP(cur, {}); continue; }
          if(!cur) continue;
          var f = ln.match(/^\s{4,}(基本信息|当前状况|出场|外貌描写|外貌)[：:]\s*(.+)$/);
          if(f){
            var key = f[1] === "基本信息" ? "basic" : f[1] === "当前状况" ? "status" : (f[1] === "出场" ? "presence" : "appear");
            addP(cur, {}); pmap[cur][key] = pmap[cur][key] || f[2].trim();
          }
        }
      }
    });
    wb.forEach(function(e){
      var c = String((e && e.content) || "");
      var title = String((e && (e.title || e.name || e.comment)) || "");
      var m = c.match(/<(character_information|supporting_character)\b[^>]*character\s*=\s*["']([^"']+)["']/i);
      if(!m && !/<(?:character_information|supporting_character)\b/i.test(c)) return;
      var name = (m && m[2] || title || "").trim();
      if(!name) return;
      var p = {};
      var gm = c.match(/(?:^|\n)\s*性别\s*[:：]\s*([^\n]+)/); if(gm) p.gender = gm[1].trim().slice(0, 12);
      var am = c.match(/(?:^|\n)\s*年龄\s*[:：]\s*([^\n]+)/); if(am) p.age = am[1].trim().slice(0, 24);
      var bm = c.match(/核心身份\s*[:：]([\s\S]*?)(?=\n\s*(?:背景|外貌描写|性格|<\/character_information>|$))/); if(bm) p.basic = bm[1].replace(/\s+/g, " ").trim().slice(0, 260);
      var lm = c.match(/外貌描写\s*[:：]([\s\S]*?)(?=\n\s*(?:穿着风格|性格|背景|核心身份|<\/character_information>|$))/); if(lm) p.appear = lm[1].replace(/\s+/g, " ").trim().slice(0, 360);
      addP(name, p);
    });
    var names = order.map(function(k){ return pmap[k]; }).filter(function(p){ return p.basic || p.status || p.appear || p.age || p.gender; }).slice(0, 30);
    out.profiles = names;
    /* 人物关系: 用已知人物名/短名匹配文本里的「X的Y」「{{user}}...的Y」 */
    var rel = {}, relOut = [];
    var known = names.map(function(p){ return p.name; });
    known.push("{{user}}");
    function shortName(n){ var parts = String(n).split(/[·.]/); return parts.length > 1 ? parts[0] : ""; }
    function addRel(a, b, kind){
      if(!a || !b || a === b || !kind) return;
      var line = a + "是" + b + "的" + kind;
      if(!rel[line]){ rel[line] = 1; relOut.push(line); }
    }
    names.forEach(function(p){
      var text = [p.basic, p.status, p.presence, p.appear].filter(Boolean).join("。");
      known.forEach(function(q){
        var qs = [q];
        var sn = shortName(q); if(sn) qs.push(sn);
        for(var qi = 0; qi < qs.length; qi++){
          var qq = qs[qi];
          if(!qq || qq.length < 2) continue;
          var re = new RegExp(qq.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "的(?:现任|失散\\S{0,4}的|亲生|前|已故)?(妻子|丈夫|母亲|父亲|儿子|女儿|继子|继女|继父|继母|朋友|邻居|同事|学生|老师|导师|室友)", "g");
          var mm; while((mm = re.exec(text))) addRel(p.name, q, mm[1]);
        }
      });
      var ure = /\{\{user\}\}[^。，；\n]{0,12}(母亲|父亲|妈妈|爸爸|儿子|女儿)/g, um;
      while((um = ure.exec(text))) addRel(p.name, "{{user}}", um[1]);
      var ure2 = /的(?:亲生|失散\S{0,4}的)?(母亲|父亲|儿子|女儿)(?:是)?\{\{user\}\}/g, um2;
      if(ure2.test(text)) addRel(p.name, "{{user}}", "亲属");
    });
    out.relations = relOut.slice(0, 40);
    var places = [];
    wb.forEach(function(e){
      var title = String((e && (e.title || e.name || e.comment)) || "").trim();
      var c = String((e && e.content) || "");
      if(!title || !c.trim() || /角色列表|character_list|character_information|supporting_character|变量|规则|文风|性癖|系统|快速回复|可选开始|可选结束|故事基调|InitVar|状态栏/.test(title + " " + c.slice(0, 60))) return;
      if(!/(镇|家宅|医院|社区|风光|大学|地点|日常|细节|节日|概况|公寓|别墅|学校)/.test(title)) return;
      var brief = c.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 90);
      places.push({title: title, brief: brief});
    });
    out.places = places.slice(0, 12);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return out;
}

function normalizeTavern(d){
  d = d || {};
  var inputReport = (d && d.__cardformatReport) || (d && d.inputReport) || null;
  /* sapiB: 内容转换先跑一遍, 报告随卡入库 (只读消费, 不影响下面的字段映射)。 */
  var contentResult = convertCardContent(d);
  var contentReport = contentResult && contentResult.report ? contentResult.report : null;
  /* v37 安全: 导入卡是不可信 JSON（用户从网上拿的 PNG/JSON），字段必须有上限，
   * 否则超长 description/mes_example 会打爆内存与 localStorage 配额。
   * raw 也做浅层截断，避免原始超大对象整包入库。 */
  var FIELD_MAX = 60000, RAW_MAX = 20000, MES_MAX = 120000, NAME_MAX = 200, LIST_MAX = 400, WB_MAX = 800;
  var conversionReport = makeCardConversionReport();
  function capStr(v, max){ var s = String(v == null ? "" : v); return s.length > max ? s.slice(0, max) : s; }
  function cleanText(v, path){ return capStr(stripCardTemplate(v, path, conversionReport), FIELD_MAX).trim(); }
  function sanitizeRaw(src){
    var out = {};
    try{
      Object.keys(src).forEach(function(k){
        var v = src[k];
        if(typeof v === "string") out[k] = capStr(v, RAW_MAX);
        else if(Array.isArray(v)) out[k] = v.slice(0, LIST_MAX);
        else if(v && typeof v === "object"){
          try{ out[k] = JSON.stringify(v).length <= RAW_MAX ? v : null; }catch(e){ out[k] = null; }
        }else out[k] = v;
      });
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return out;
  }
  var name = capStr(d.name || "未命名", NAME_MAX).trim() || "未命名";
  var fields = {};
  if(d.description) fields.core_identity = cleanText(d.description, "description");
  if(d.personality) fields.core_traits = cleanText(d.personality, "personality");
  var lines = [];
  /* first_mes 不再塞进 typical_lines: 它是开场场景原文(常数千字), 不是"典型台词",
     进了 typical_lines 会污染【说话方式】并被 buildExamples 配上假 opener 生成误导性 few-shot。
     开场白走独立 greeting 字段。 */
  /* v37: O(n²) indexOf 去重改为哈希表（mes_example 可能很长） */
  var __seenLine = {};
  exampleLines(stripCardTemplate(capStr(d.mes_example, MES_MAX), "mes_example", conversionReport), name).forEach(function(l){
    if(l && !__seenLine[l]){ __seenLine[l] = 1; lines.push(l); }
  });
  if(lines.length) fields.typical_lines = lines.slice(0, 5);
  var sysNote = [];
  if(d.system_prompt) sysNote.push(cleanText(d.system_prompt, "system_prompt"));
  if(d.creator_notes) sysNote.push("作者注：" + cleanText(d.creator_notes, "creator_notes"));
  /* P0 卡兼容: system_prompt / post_history_instructions / creator_notes 升为一等字段,
   * 进 prompt 组装 (以前只进 sysNote, 全仓库无人渲染, 被静默丢弃) */
  var systemPrompt = cleanText(d.system_prompt, "system_prompt");
  var postHistoryInstructions = cleanText(d.post_history_instructions, "post_history_instructions");
  var creatorNotes = cleanText(d.creator_notes, "creator_notes");
  /* v3: depth_prompt / group_only_greetings */
  var dp = (d.depth_prompt && typeof d.depth_prompt === "object") ? d.depth_prompt : null;
  var depthPrompt = dp && cleanText(dp.prompt, "depth_prompt.prompt")
    ? {prompt: cleanText(dp.prompt, "depth_prompt.prompt"), role: dp.role === "user" || dp.role === "assistant" ? dp.role : "system",
       depth: Math.max(0, parseInt(dp.depth, 10) || 0)} : null;
  var groupOnlyGreetings = Array.isArray(d.group_only_greetings)
    ? d.group_only_greetings.map(function(g, i){ return cleanText(g, "group_only_greetings[" + i + "]"); }).filter(function(g){ return g; }).slice(0, 8) : [];
  var worldbook = [];
  var book = d.character_book || {};
  /* sapiB: ST 经典世界书是 {entries:{uid:entry}} 对象容器 (V2 character_book 两种写法都有),
   * 旧实现只认数组, 对象容器整本世界书静默丢失。这里按自有键展开成数组, 仍走后续同一映射。 */
  var rawEntryList;
  if(Array.isArray(book.entries)) rawEntryList = book.entries;
  else if(book.entries && typeof book.entries === "object"){
    rawEntryList = Object.keys(book.entries).map(function(k){ return book.entries[k]; });
  } else rawEntryList = [];
  var rawEntries = rawEntryList.slice(0, WB_MAX).map(function(e, i){
    if(!e || typeof e !== "object") return e;
    var copy = {};
    Object.keys(e).forEach(function(k){ copy[k] = e[k]; });
    var contentKey = (typeof copy.content === "string" && copy.content) ? "content"
      : (typeof copy.entry === "string" && copy.entry) ? "entry"
      : (typeof copy.text === "string" && copy.text) ? "text"
      : (typeof copy.content === "string" ? "content" : null);
    var before = contentKey ? copy[contentKey] : "";
    if(contentKey) copy[contentKey] = stripCardTemplate(copy[contentKey], "character_book.entries[" + i + "]." + contentKey, conversionReport);
    if(typeof copy.name === "string") copy.name = stripCardTemplate(copy.name, "character_book.entries[" + i + "].name", conversionReport);
    /* sapiH: 剥离模板后变成空正文的条目会被 RP_LOREBOOK.importST 静默丢弃
     * （它 `if(!content) return;`）。以前真实卡（迟归人 第 13 条多阶段控制器）
     * 44 条进、43 条入库，报告里只有“移除模板标记（32 处）”，没有任何“条目未入库”的记录。
     * 这里先把“将因剥离而丢失”的事实记进报告，让用户能定位。 */
    if(contentKey && before.trim() && !String(copy[contentKey] || "").trim()){
      _ccReport(conversionReport.discarded, {
        source: "character_book.entries[" + i + "]." + contentKey,
        reason: "模板/EJS 剥离后条目正文为空，该世界书条目不入库（原卡依赖酒馆模板运行语义）",
        detail: String(copy.name || copy.comment || "条目 " + i).slice(0, 60)
      });
    }
    return copy;
  });
  /* P0 卡兼容: 卡片世界书走 RP_LOREBOOK.importST, secondary_keys/selectiveLogic/
   * constant/position/probability/depth 等 ST 字段完整透传 (以前只留了 4 个字段) */
  var importOk = false;
  if(rawEntries.length && typeof RP_LOREBOOK !== "undefined" && RP_LOREBOOK.importST){
    try {
      var wb = RP_LOREBOOK.importST({entries: rawEntries});
      if(wb && wb.length){ worldbook = wb; importOk = true; }
    } catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  if(!importOk){
    rawEntries.forEach(function(e, i){
      if(!e || !e.content) return;
      worldbook.push({
        title: e.name || ("卡片世界书 " + (i + 1)),
        trigger_keywords: e.keys || e.keywords || [],
        content: String(e.content),
        priority: 55, enabled: e.enabled !== false,
      });
    });
  }
  /* v37: 世界书条目/正文上限（导入卡不可信） */
  if(worldbook.length > WB_MAX) worldbook = worldbook.slice(0, WB_MAX);
  worldbook.forEach(function(e, i){
    if(!e) return;
    if(typeof e.content === "string") e.content = cleanText(e.content, "worldbook[" + i + "].content");
    if(typeof e.title === "string") e.title = cleanText(e.title, "worldbook[" + i + "].title");
  });
  var bookMeta = {
    name: capStr(book.name, NAME_MAX).trim(),
    scan_depth: book.scan_depth != null ? +book.scan_depth : null,
    token_budget: book.token_budget != null ? +book.token_budget : null,
    recursive_scanning: !!book.recursive_scanning,
  };
  var tags = d.tags || [];
  /* 开场白 first_mes 单独保留: 聊天/穿越开场优先用卡片原开场白, 不再只塞进 typical_lines */
  var greeting = cleanText(d.first_mes, "first_mes");
  /* P1-2: 保留多开场白与示例对话(之前归一化会丢, 导出也写空) */
  var altGreetings = Array.isArray(d.alternate_greetings) ? d.alternate_greetings
    .map(function(g, i){ return cleanText(g, "alternate_greetings[" + i + "]"); })
    .filter(function(g){ return g; }).slice(0, 8) : [];
  var ext = (d.extensions && typeof d.extensions === "object") ? d.extensions : {};
  var knownExt = {regex_scripts: 1, tavern_helper: 1, example_dialogue: 1};
  Object.keys(ext).forEach(function(k){
    if(!knownExt[k]) _ccReport(conversionReport.discarded, {source: "extensions." + k, reason: "未知 extension 未接入原生转换"});
  });
  if(ext.tavern_helper){
    _ccReport(conversionReport.converted, {source: "extensions.tavern_helper", target: "vars/schema", reason: "仅提取静态变量信息，不执行酒馆 JS"});
    var helperText = collectTavernHelperText(ext.tavern_helper).join("\n");
    if(/<script\b|\b(?:function|const|let|var|initvar|setvar|incvar|decvar|updateVariable|setVariable|modifyVariable)\s*\b|=>/.test(helperText)) _ccReport(conversionReport.discarded, {source: "extensions.tavern_helper", reason: "tavern_helper JavaScript 不在原生运行时执行"});
  }
  var exampleDialogue = cleanText(ext.example_dialogue, "extensions.example_dialogue");
  var regexScripts = sanitizeCardRegexScripts(ext.regex_scripts, conversionReport);
  var vars = extractCardVars(worldbook, conversionReport);
  if(ext.tavern_helper){
    var runtimeVars = extractMvuRuntime(ext.tavern_helper);
    vars = mergeCardVars(vars, runtimeVars, conversionReport);
    if(!Object.keys(vars.initial || {}).length) _ccReport(conversionReport.missing, {field: "vars.initial", reason: "tavern_helper 未找到可静态提取的 initvar 初始值"});
    if(!(vars.updateRules || []).length) _ccReport(conversionReport.missing, {field: "vars.updateRules", reason: "tavern_helper 未找到可静态提取的变量更新规则"});
  }
  var tavernStructure = extractTavernStructure(worldbook);
  try{
    var vs = ext && ext.tavern_helper ? extractMvuSchema(ext.tavern_helper) : null;
    if(vs && ((vs.bounds && Object.keys(vs.bounds).length) || (vs.enums && Object.keys(vs.enums).length))) tavernStructure.varSchema = vs;
  }catch(_e){}
  return {
    id: "imp" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36),
    name: name,
    novel: tags[0] || "导入角色卡",
    fields: fields,
    greeting: greeting,
    altGreetings: altGreetings,
    exampleDialogue: exampleDialogue,
    exampleBlocks: exampleBlocks(stripCardTemplate(capStr(d.mes_example, MES_MAX), "mes_example", conversionReport), name).slice(0, LIST_MAX),
    scenario: cleanText(d.scenario, "scenario"),
    systemPrompt: systemPrompt,
    postHistoryInstructions: postHistoryInstructions,
    creatorNotes: creatorNotes,
    depthPrompt: depthPrompt,
    groupOnlyGreetings: groupOnlyGreetings,
    characterVersion: String(d.character_version == null ? "" : d.character_version).trim(),
    creator: capStr(d.creator, NAME_MAX).trim(),
    /* v3 新字段 (2026-10-07): nickname / assets, ccv3 优先读取后透传 */
    cardSpec: String(d.spec == null ? "" : d.spec).trim(),
    nickname: capStr(d.nickname, NAME_MAX).trim(),
    assets: Array.isArray(d.assets) ? d.assets.filter(function(a){ return a != null; }).slice(0, 100) : [],
    bookMeta: bookMeta,
    sysNote: sysNote.join("\n"),
    worldbook: worldbook,
    tavernStructure: tavernStructure,
    vars: vars,
    conversionReport: conversionReport,
    contentReport: contentReport,
    inputReport: inputReport,
    regexScripts: regexScripts,
    raw: sanitizeRaw(d),
    createdAt: Date.now(),
  };
}

/* ---- 本地库 ---- */
var CORRUPT_BAK = STORE + "___corrupt_backup";
function list(){
  try {
    var s = localStorage.getItem(STORE);
    /* P2: localStorage 副本被清理后，回退 IDB 内存镜像；v36: getSync 在文件层同步补读，冷启动也安全 */
    if(s == null && typeof RP_STORE!=="undefined") s = (RP_STORE.getSync || RP_STORE.cacheGet).call(RP_STORE, STORE);
    if(s == null) return [];
    var v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch(e){
    /* v37: 解析失败先备份原始内容。否则后续任何 add/update 都会把空数组写回，
     * 用户的全部导入卡被静默清空且不可恢复。 */
    try{
      var raw = null;
      try{ raw = localStorage.getItem(STORE); }catch(_e){ console.warn('[fusheng]', _e && _e.message || _e); }
      if(raw && !localStorage.getItem(CORRUPT_BAK)){
        localStorage.setItem(CORRUPT_BAK, raw);
        if(typeof RP_WARN !== "undefined") RP_WARN.saveFail("角色卡库数据损坏，已保留原始备份", e);
      }
    }catch(_e){ console.warn('[fusheng]', _e && _e.message || _e); }
    return [];
  }
}
function readForWrite(){
  /* 不重试为空、不用展示 list 的容错结果；文件/IDB 尚未可读同样阻止修改。 */
  var s = localStorage.getItem(STORE);
  if(s == null && typeof RP_STORE !== "undefined"){
    if(typeof RP_STORE.getSyncStrict !== "function") throw new Error("角色卡库尚未就绪，请稍后重试");
    s = RP_STORE.getSyncStrict(STORE);
  }
  if(s == null) return [];
  var value = JSON.parse(s);
  if(!Array.isArray(value)) throw new Error("角色卡库格式错误，已停止修改");
  return value;
}
function save(list){
  var s = JSON.stringify(list);
  try { localStorage.setItem(STORE, s); } catch(e){
    typeof RP_WARN!=="undefined"&&RP_WARN.saveFail("角色卡库保存失败", e);
    /* syncBig 的异步投递不等于确认提交；拒写时保留旧库与旧镜像。 */
    throw new Error("角色卡库保存失败，请释放存储空间后重试");
  }
  /* 主存提交后仍保留大卡搬迁能力；搬迁自身负责落盘验证。 */
  try{ if(typeof RP_STORE!=="undefined"){ RP_STORE.cacheSet(STORE, s); RP_STORE.syncBig(STORE, s); } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return true;
}
function find(name){
  var l = list();
  for(var i = 0; i < l.length; i++) if(l[i].name === name){ ensureCompat(l[i]); return l[i]; }
  return null;
}
function findById(id){
  var l = list();
  for(var i = 0; i < l.length; i++) if(l[i].id === id){ ensureCompat(l[i]); return l[i]; }
  return null;
}
/* 旧卡兼容(v36): 56797f7 之前导入的卡没有独立 greeting 字段, first_mes 只进了
   typical_lines 纯数组(或只留在 raw 里)。读时回填, 不写回存储, 避免存储抖动。
   回退链: greeting -> raw.first_mes -> typical_lines 首个超长条目 */
function greetingOf(card){
  if(!card) return "";
  var g = String(card.greeting == null ? "" : card.greeting).trim();
  if(g) return g;
  var raw = (card.raw && typeof card.raw === "object") ? card.raw : {};
  var fm = String(raw.first_mes == null ? "" : raw.first_mes).trim();
  if(fm) return fm;
  var tl = card.fields && card.fields.typical_lines;
  if(Array.isArray(tl) && tl.length){
    var t0 = String(tl[0] == null ? "" : tl[0]).trim();
    /* 新卡 typical_lines 是 mes_example 短句; 超长首条基本可判定为旧卡的 first_mes */
    if(t0.length > 200) return t0;
  }
  return "";
}
function ensureGreeting(card){
  if(card && !String(card.greeting == null ? "" : card.greeting).trim()){
    var g = greetingOf(card);
    if(g) card.greeting = g;
  }
  return card;
}
/* 旧卡兼容: 本次升级前导入的卡没有 exampleBlocks/systemPrompt 等一等字段,
 * 读时从 raw 回填, 不写回存储 */
function ensureCompat(card){
  if(!card) return card;
  ensureGreeting(card);
  /* 示例块轮次顺序: 旧卡(2026-10-15 前入库)的 exampleBlocks 是 {user, char} 分桶, 顺序已丢。
     raw.mes_example 是原始文本, 重解析可得真序(这是修复对已导入卡生效的唯一途径);
     没有原文可解析时才按旧形状的 user->char 兜底。 */
  if(!Array.isArray(card.exampleBlocks) || !card.exampleBlocks.every(hasTurns)){
    var raw = (card.raw && typeof card.raw === "object") ? card.raw : {};
    var reparsed = exampleBlocks(raw.mes_example, card.name);
    card.exampleBlocks = reparsed.length ? reparsed : upgradeBlocks(card.exampleBlocks);
  }
  if(card.systemPrompt == null){
    var raw2 = (card.raw && typeof card.raw === "object") ? card.raw : {};
    card.systemPrompt = String(raw2.system_prompt == null ? "" : raw2.system_prompt).trim();
    card.postHistoryInstructions = String(raw2.post_history_instructions == null ? "" : raw2.post_history_instructions).trim();
    card.creatorNotes = String(raw2.creator_notes == null ? "" : raw2.creator_notes).trim();
  }
  if(!Array.isArray(card.regexScripts) || !card.regexScripts.length){
    var raw3 = (card.raw && typeof card.raw === "object") ? card.raw : {};
    var ext3 = (raw3.extensions && typeof raw3.extensions === "object") ? raw3.extensions : null;
    var fixedRe = sanitizeCardRegexScripts(ext3 ? ext3.regex_scripts : null);
    if(fixedRe && fixedRe.length) card.regexScripts = fixedRe;
    else if(card.regexScripts == null) card.regexScripts = fixedRe;
  }
  /* 旧卡兼容: 早期入库只保存了 raw.character_book 或干脆丢了世界书，
     读时按同样口径从 raw 回填（世界书是酒馆卡剧情的主骨架，缺了会自由发挥）。 */
  if(!Array.isArray(card.worldbook) || !card.worldbook.length){
    var raw5 = (card.raw && typeof card.raw === "object") ? card.raw : {};
    var rawBook = raw5.character_book || (raw5.data && raw5.data.character_book) || null;
    var rawEntries = rawBook && Array.isArray(rawBook.entries) ? rawBook.entries.slice(0, WB_MAX) : [];
    var fixedWb = [];
    if(rawEntries.length && typeof RP_LOREBOOK !== "undefined" && RP_LOREBOOK.importST){
      try{ fixedWb = RP_LOREBOOK.importST({entries: rawEntries}) || []; }catch(e){ fixedWb = []; }
    }
    if(!fixedWb.length && rawEntries.length){
      rawEntries.forEach(function(e, i){
        if(!e || !e.content) return;
        fixedWb.push({
          title: e.name || ("卡片世界书 " + (i + 1)),
          trigger_keywords: e.keys || e.keywords || [],
          content: String(e.content),
          priority: 55, enabled: e.enabled !== false,
        });
      });
    }
    if(fixedWb.length){
      fixedWb.forEach(function(e){
        if(e && typeof e.content === "string" && e.content.length > FIELD_MAX) e.content = e.content.slice(0, FIELD_MAX);
      });
      card.worldbook = fixedWb;
      if(!card.bookMeta && rawBook){
        card.bookMeta = {
          name: capStr(rawBook.name, NAME_MAX).trim(),
          scan_depth: rawBook.scan_depth != null ? +rawBook.scan_depth : null,
          token_budget: rawBook.token_budget != null ? +rawBook.token_budget : null,
          recursive_scanning: !!rawBook.recursive_scanning,
        };
      }
    }
  }
  if(card.depthPrompt == null){
    var rawDp = (card.raw && typeof card.raw === "object" && card.raw.depth_prompt && typeof card.raw.depth_prompt === "object") ? card.raw.depth_prompt : null;
    if(rawDp && rawDp.prompt){
      card.depthPrompt = {prompt: capStr(rawDp.prompt, FIELD_MAX).trim(),
        role: rawDp.role === "user" || rawDp.role === "assistant" ? rawDp.role : "system",
        depth: Math.max(0, parseInt(rawDp.depth, 10) || 0)};
    }
  }
  if(card.tavernStructure == null) card.tavernStructure = extractTavernStructure(card.worldbook);
  /* 旧卡兼容: 早期入库未保留 alternate_greetings（只存了 raw），导致开场选择器只剩【主页】/0 个开场。
   * 读时从 raw 回填，不写回存储。 */
  if(!Array.isArray(card.altGreetings) || !card.altGreetings.length){
    var raw4 = (card.raw && typeof card.raw === "object") ? card.raw : {};
    var rawAlt = Array.isArray(raw4.alternate_greetings) ? raw4.alternate_greetings
      : (raw4.data && Array.isArray(raw4.data.alternate_greetings) ? raw4.data.alternate_greetings : []);
    var fixedAlt = rawAlt.map(function(g){ return String(g == null ? "" : g).trim(); }).filter(Boolean).slice(0, 8);
    if(fixedAlt.length) card.altGreetings = fixedAlt;
  }
  return card;
}
function add(card){
  var l = readForWrite();
  l.unshift(card);
  save(l);
  return card;
}
function del(id){
  save(readForWrite().filter(function(c){ return c.id !== id; }));
}
/* P1-2: 原位更新(保留顺序), 供卡片编辑页使用 */
function update(card){
  save(readForWrite().map(function(c){ return c.id === card.id ? card : c; }));
  return card;
}

/* 文件 -> 归一化卡片（不入库，供预览确认） */
async function fromFile(file){
  /* v37 安全: 导入文件大小预检，防止超大文件直接 OOM（原生桥的单次上限管不到这里）。
   * F-I1: 原 64MB 对 WebView 偏宽 —— PNG 卡要做 tEXt/base64 解码 + JSON.parse，
   * 低端机容易渲染进程崩溃。按类型分开卡：JSON 卡 ≤5MB，PNG 卡 ≤20MB，
   * PNG 里解出的 chara 文本再单独卡 ≤2MB（防伪装成卡片的整本小说/图包）。 */
  var MAX_JSON = 5 * 1024 * 1024;
  var MAX_PNG = 20 * 1024 * 1024;
  var MAX_CHARA = 2 * 1024 * 1024;
  var name = (file && file.name || "").toLowerCase();
  var isPng = name.slice(-4) === ".png";
  var cap = isPng ? MAX_PNG : MAX_JSON;
  if(file && typeof file.size === "number" && file.size > cap){
    throw new Error("文件过大（上限 " + (isPng ? "PNG 卡 20MB" : "JSON 卡 5MB")
      + "），请确认导入的是角色卡而不是整本小说/图包");
  }
  var buf = await file.arrayBuffer();
  var hasFormat = typeof RP_CARDFORMAT !== "undefined" && RP_CARDFORMAT &&
    typeof RP_CARDFORMAT.parseCardInput === "function";
  /* sapiH: PNG 只解一次。有 RP_CARDFORMAT 时整包直接交给它做 chunk 解析；
   * 旧实现先 extractChara 解出 JSON 文本、再让 cardformat 重扫一遍 PNG chunk，
   * 2MB 卡实测白烧约 590ms 主线程（两次 base64 + 两次 JSON.parse ~490KB）。
   * 解出的 jsonText 只在旧兼底路径用，因此按需解，不预先算。 */
  if(hasFormat){
    var bytes = new Uint8Array(buf);
    /* 内嵌体积闸由 RP_CARDFORMAT.MAX_CARD_TEXT 统一把关（PNG/JSON 共用），
     * 这里不再预解一遍 PNG 拿长度，否则又回到“解两次”的老路。 */
    var parsed = RP_CARDFORMAT.parseCardInput(bytes);
    if(!parsed || !parsed.ok || !parsed.data){
      var rej = parsed && parsed.report && parsed.report.entries && parsed.report.entries[0];
      throw new Error("角色卡解析失败" + (rej && rej.reason ? "：" + rej.reason : ""));
    }
    var cardData = parsed.data;
    try{ cardData.__cardformatReport = parsed.report; }catch(_e){}
    return normalizeTavern(cardData);
  }
  var jsonText = isPng ? extractChara(buf) : new TextDecoder().decode(new Uint8Array(buf));
  if(typeof jsonText === "string" && jsonText.length > MAX_CHARA){
    throw new Error("卡内嵌数据过大（chara 文本超过 2MB，可能是伪装成角色卡的整本小说/图包）");
  }
  return normalizeTavern(parseCardJson(jsonText));
}

/* ---- AI 补完缺失层 ----
 * 只做"缺啥补啥": 检测关键层缺失 -> 用户确认 -> 模型推断 -> 可编辑预览 -> 写回。
 * 原卡一字不动; 补进的字段记到 card.aiFilled, 编辑页打"AI 补完"标注。 */
var GAPFILL_KEYS = ["ooc_redline", "soul_goal", "hidden_desire", "inner_need",
  /* B17: 弧光四键纳入补完。ST 卡本身没有弧光字段(normalizeTavern 不产生这些键),
     但这是现成的、最便宜的补数通道 —— 走同一套"缺啥补啥"流程, 结果标 AI 生成,
     用户可在卡片编辑器里改。arc_type 必须落在 RP_ARC.TYPE_LABEL 的四个键上
     (fall/awakening/rise/flat), 否则详情页显示不出类型名。
     timeline_stage 故意不补: 它的候选表 RP_ARC.STAGES 是红楼梦专属的九项,
     让模型猜一个阶段等于凭空造时间坐标 —— 该字段由用户自己填。 */ "arc_type", "arc_start", "arc_mid", "arc_end"];
function missingGapfillKeys(card){
  var f = (card && card.fields) || {}, out = [];
  GAPFILL_KEYS.forEach(function(k){
    var v = f[k];
    if(v == null || String(v).trim() === "") out.push(k);
  });
  return out;
}
/* 补完 prompt: 只让模型填缺失键, 基于原卡 description/personality/scenario 推断 */
function gapfillPrompt(card, keys){
  var f = (card && card.fields) || {};
  var src = [
    "【身份】" + (f.core_identity || "（未写）"),
    "【性格】" + (f.core_traits || "（未写）"),
    "【世界设定】" + ((card && card.scenario) || "（未写）"),
    (card && card.greeting) ? "【开场白】" + String(card.greeting).slice(0, 400) : "",
    card && card.systemPrompt ? "【系统提示词】" + card.systemPrompt : "",
    f.appearance_feature ? "【外貌】" + f.appearance_feature : "",
    f.values ? "【价值观】" + f.values : "",
    f.moral_bottom_line ? "【道德底线】" + f.moral_bottom_line : "",
  ].filter(Boolean).join("\n");
  return "你是角色卡补完员。根据下面这张角色卡的原文, 推断并补全缺失的关键层, 只输出一个 JSON 对象。\n" +
    "规则:\n" +
    "1. 只填这几个键: " + keys.join(", ") + "。其他键一律不要输出。\n" +
    "2. 每个值 1-2 句话, 简洁具体, 贴合角色的说话风格, 禁止八股词(非常/极其/深深地)。\n" +
    "3. 必须能从原文推断出来; 原文没依据的就写贴合人设的合理推断, 但绝不能与原文矛盾。\n" +
    "4. ooc_redline 写 2-3 条这个角色绝不会做的事(结合性格与底线)。\n" +
    /* B17: arc_* 的约束和别的不一样 —— arc_type 是封闭枚举(RP_ARC.TYPE_LABEL),
       模型随手写"成长型"渲染不出类型名, 所以把四个键名原样列给它。 */
    (keys.indexOf("arc_type") >= 0 ? ("5. arc_type 只能取这四个值之一: "
      + (typeof RP_ARC !== "undefined" ? Object.keys(RP_ARC.TYPE_LABEL).join(" / ") : "fall / awakening / rise / flat")
      + "(不要翻译, 原样输出英文)。arc_start/arc_end 各 1 句写清弧光的起点与落点; "
        + "arc_mid 写 1-3 个转折点, 多个之间用「；」分隔。\n") : "")
    + "只输出 JSON, 不要解释。\n\n" + src;
}
function parseGapfillJson(text, keys){
  var t = String(text || "").replace(/```json|```/g, "");
  var a = t.indexOf("{"), b = t.lastIndexOf("}");
  if(a < 0 || b <= a) return null;
  try{
    var o = JSON.parse(t.slice(a, b + 1)), out = {};
    (keys || []).forEach(function(k){
      var v = o[k];
      if(v != null && String(v).trim() !== "") out[k] = String(v).trim().slice(0, 300);
    });
    return out;
  }catch(e){ return null; }
}

/* ---- 看图写卡 ----
 * 纯图片(无内嵌 chara 数据) -> vision 模型识别 -> 一人一张卡。
 * 模型是否支持 vision 由调用方按 RP_MODELTAGS 能力标签判断, 这里只组装 prompt/解析。 */
function visionCardPrompt(){
  return "你是角色卡画师。请看这张图, 识别图中所有主要人物, 为每人写一张 SillyTavern 风格角色卡, 只输出一个 JSON 对象, 格式如下:\n" +
    '{"characters": [{"name": "人物名(能看出名字就写, 看不出就按特征起名如\'蓝发少女\')", ' +
    '"appearance": "外貌特征", "description": "身份/气质描述", "personality": "性格推断", ' +
    '"scenario": "所处场景与世界氛围", "first_mes": "一句符合人设的开场白", ' +
    '"mes_example": "一段简短对话示例", ' +
    '"worldbook": [{"title": "条目名", "content": "从画面能看出的世界信息"}]}]}\n' +
    "规则:\n" +
    "1. 只输出 JSON, 不要解释; 图中有几个人就写几张, 每人独立。\n" +
    "2. personality/scenario 允许从画面合理推断, 但不要编造图中没有的剧情。\n" +
    "3. worldbook 写 2-4 条, 只写画面能直接看出的世界信息。\n" +
    "4. first_mes 用角色口吻, 20-60 字。";
}
function parseVisionCards(text){
  var t = String(text || "").replace(/```json|```/g, "");
  var a = t.indexOf("{"), b = t.lastIndexOf("}");
  if(a < 0 || b <= a) return null;
  try{
    var o = JSON.parse(t.slice(a, b + 1));
    var arr = o && o.characters;
    if(!Array.isArray(arr) || !arr.length) return null;
    return arr.filter(function(c){ return c && (c.name || c.description); });
  }catch(e){ return null; }
}
/* vision 识别出的人物 -> 内部卡片(与 normalizeTavern 同形状) */
function fromVisionChar(ch){
  ch = ch || {};
  var name = String(ch.name || "未命名").trim() || "未命名";
  var wb = [];
  (Array.isArray(ch.worldbook) ? ch.worldbook : []).forEach(function(e, i){
    if(!e || !e.content) return;
    wb.push({title: String(e.title || ("画面世界书 " + (i + 1))).slice(0, 40),
      trigger_keywords: [], content: String(e.content).slice(0, 500),
      priority: 55, enabled: true});
  });
  return {
    id: "vis" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36),
    name: name,
    novel: "看图写卡",
    fields: {
      core_identity: String(ch.description || "").trim(),
      core_traits: String(ch.personality || "").trim(),
      appearance_feature: String(ch.appearance || "").trim(),
    },
    greeting: String(ch.first_mes || "").trim(),
    altGreetings: [],
    exampleDialogue: String(ch.mes_example || "").trim(),
    exampleBlocks: [],
    scenario: String(ch.scenario || "").trim(),
    systemPrompt: "", postHistoryInstructions: "", creatorNotes: "",
    depthPrompt: null, groupOnlyGreetings: [],
    characterVersion: "", creator: "看图写卡",
    bookMeta: {name: "", scan_depth: null, token_budget: null, recursive_scanning: false},
    sysNote: "", worldbook: wb, raw: {vision: true, source: ch},
    aiFilled: {},
    createdAt: Date.now(),
  };
}

return {
  extractChara: extractChara, parseCardJson: parseCardJson,
  parseCardInput: parseCardInput, normalizeCardInput: normalizeCardInput,
  normalizeTavern: normalizeTavern, extractTavernStructure: extractTavernStructure, extractMvuSchema: extractMvuSchema, extractCardVars: extractCardVars, extractMvuRuntime: extractMvuRuntime, exampleLines: exampleLines, exampleBlocks: exampleBlocks,
  sanitizeRegexScripts: sanitizeCardRegexScripts, conversionReportText: conversionReportText,
  convertCardContent: convertCardContent, contentReportText: contentReportText,
  greetingOf: greetingOf, ensureCompat: ensureCompat,
  GAPFILL_KEYS: GAPFILL_KEYS, missingGapfillKeys: missingGapfillKeys,
  gapfillPrompt: gapfillPrompt, parseGapfillJson: parseGapfillJson,
  visionCardPrompt: visionCardPrompt, parseVisionCards: parseVisionCards,
  fromVisionChar: fromVisionChar,
  list: list, find: find, findById: findById, add: add, del: del, update: update,
  fromFile: fromFile,
};
})();
if(typeof globalThis !== "undefined") globalThis.RP_CARDIMPORT = RP_CARDIMPORT;
