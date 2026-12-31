/* RP_SMALLPHONE — 小手机彩蛋纯模块（语音/转账/心声气泡）。
 * UMD/CommonJS，同时挂 globalThis.RP_SMALLPHONE；无 DOM、无本地存储、无 LLM、无网络。
 *
 * 隐藏块协议（与现有 <fsbgm-data>/<rppc-data> 一致的 HTML 注释包裹风格）：
 *   <!-- <fsphone-data>{"version":1,"items":[...]}</fsphone-data> -->
 * 也接受完整闭合的裸标签 <fsphone-data>...</fsphone-data>；只认完整闭合且通过
 * 白名单/字段类型/长度与条数上限/原型键校验的合法 JSON；坏 JSON、未知字段、未闭合块
 * 一律保留正文不抛异常。
 *
 * 归一化模型：
 *   data = {version:1, items:[...]}
 *   voice:    {type:"voice", from, duration, text, transcript}
 *   transfer: {type:"transfer", from, amount, note}
 *   inner:    {type:"inner", from, text}
 *
 * 上限口径：字符串字段超长截断到上限，items 超过 LIMITS.items 截断到上限；
 * 未知键/原型键/缺必填/字段类型错/数值越界整块拒绝（parse.ok=false，strip 保留原文）。
 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(typeof globalThis !== "undefined") globalThis.RP_SMALLPHONE = api;
  else if(root) root.RP_SMALLPHONE = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";

  var PROTOCOL_VERSION = 1;
  var TAG = "fsphone-data";
  var LIMITS = {
    raw: 100000,
    blocks: 8,
    items: 12,
    from: 40,
    text: 600,
    transcript: 600,
    note: 120,
    duration: 3600,
    amount: 1000000
  };
  var TYPE_KEYS = {
    voice: { type: 1, from: 1, duration: 1, text: 1, transcript: 1 },
    transfer: { type: 1, from: 1, amount: 1, note: 1 },
    inner: { type: 1, from: 1, text: 1 }
  };
  var ROOT_KEYS = { version: 1, items: 1 };

  function _str(v){ return v == null ? "" : String(v); }
  function _has(o, k){
    try{ return Object.prototype.hasOwnProperty.call(o, k); }catch(e){ return false; }
  }
  function _isObj(v){ return !!v && typeof v === "object" && !Array.isArray(v); }
  function _badKey(k){
    return k === "__proto__" || k === "constructor" || k === "prototype";
  }
  function _hasBadKey(v, depth){
    if(!v || typeof v !== "object") return false;
    if(depth > 16) return true;
    if(Array.isArray(v)){
      for(var i = 0; i < v.length; i++){
        if(_hasBadKey(v[i], depth + 1)) return true;
      }
      return false;
    }
    var keys;
    try{ keys = Object.keys(v); }catch(e){ return true; }
    for(var j = 0; j < keys.length; j++){
      if(_badKey(keys[j])) return true;
      if(_hasBadKey(v[keys[j]], depth + 1)) return true;
    }
    return false;
  }
  function _checkKeys(obj, allowed){
    var keys;
    try{ keys = Object.keys(obj); }catch(e){ return "bad-object"; }
    for(var i = 0; i < keys.length; i++){
      var k = keys[i];
      if(_badKey(k)) return "forbidden-key:" + k;
      if(!_has(allowed, k)) return "unknown-field:" + k;
    }
    return "";
  }
  function _clean(v, max){
    if(typeof v !== "string") return "";
    var s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200b-\u200f\ufeff]/g, "");
    s = s.replace(/\r\n?/g, "\n").trim();
    if(max > 0 && s.length > max) s = s.slice(0, max);
    return s;
  }
  function _cleanLine(v, max){
    return _clean(v, 0).replace(/\s+/g, " ").trim().slice(0, max);
  }

  function _normItem(raw, idx){
    var at = "items[" + idx + "] ";
    if(!_isObj(raw)) return {err: at + "必须是对象"};
    var type = _has(raw, "type") ? raw.type : undefined;
    if(typeof type !== "string" || !_has(TYPE_KEYS, type)) return {err: at + "type 非法"};
    var kerr = _checkKeys(raw, TYPE_KEYS[type]);
    if(kerr) return {err: at + kerr};
    if(!_has(raw, "from") || typeof raw.from !== "string") return {err: at + "from 必须是字符串"};
    var from = _cleanLine(raw.from, LIMITS.from);
    if(!from) return {err: at + "from 不能为空"};

    if(type === "voice"){
      var rawText = _has(raw, "text") ? raw.text : undefined;
      var rawTrans = _has(raw, "transcript") ? raw.transcript : undefined;
      if(rawText !== undefined && typeof rawText !== "string") return {err: at + "text 必须是字符串"};
      if(rawTrans !== undefined && typeof rawTrans !== "string") return {err: at + "transcript 必须是字符串"};
      var text = rawText !== undefined ? _clean(rawText, LIMITS.text) : "";
      var transcript = rawTrans !== undefined ? _clean(rawTrans, LIMITS.transcript) : "";
      if(!text && !transcript) return {err: at + "voice 需要 text 或 transcript"};
      var duration = 0;
      if(_has(raw, "duration")){
        var d = raw.duration;
        if(typeof d !== "number" || !isFinite(d) || d < 0 || d > LIMITS.duration){
          return {err: at + "duration 必须是 0~" + LIMITS.duration + " 的数字"};
        }
        duration = Math.round(d * 10) / 10;
      }
      return {item: {
        type: "voice", from: from, duration: duration,
        text: text || transcript, transcript: transcript || text
      }};
    }

    if(type === "transfer"){
      if(!_has(raw, "amount") || typeof raw.amount !== "number" ||
         !isFinite(raw.amount) || raw.amount <= 0 || raw.amount > LIMITS.amount){
        return {err: at + "amount 必须是 0~" + LIMITS.amount + " 的正数"};
      }
      var amount = Math.round(raw.amount * 100) / 100;
      var note = "";
      if(_has(raw, "note")){
        if(typeof raw.note !== "string") return {err: at + "note 必须是字符串"};
        note = _cleanLine(raw.note, LIMITS.note);
      }
      return {item: {type: "transfer", from: from, amount: amount, note: note}};
    }

    if(!_has(raw, "text") || typeof raw.text !== "string") return {err: at + "text 必须是字符串"};
    var innerText = _clean(raw.text, LIMITS.text);
    if(!innerText) return {err: at + "text 不能为空"};
    return {item: {type: "inner", from: from, text: innerText}};
  }

  function _normalizeRoot(obj){
    if(!_isObj(obj)) return {data: null, errors: ["invalid-data"]};
    if(_hasBadKey(obj, 0)) return {data: null, errors: ["forbidden-key"]};
    var kerr = _checkKeys(obj, ROOT_KEYS);
    if(kerr) return {data: null, errors: [kerr]};
    if(_has(obj, "version") && obj.version !== PROTOCOL_VERSION){
      return {data: null, errors: ["bad-version"]};
    }
    if(!_has(obj, "items") || !Array.isArray(obj.items)){
      return {data: null, errors: ["items 必须是数组"]};
    }
    var arr = obj.items;
    var lim = Math.min(arr.length, LIMITS.items);
    var items = [];
    var errors = [];
    for(var i = 0; i < lim; i++){
      var res = _normItem(arr[i], i);
      if(res.err){ errors.push(res.err); continue; }
      items.push(res.item);
    }
    if(errors.length) return {data: null, errors: errors};
    return {data: {version: PROTOCOL_VERSION, items: items}, errors: []};
  }

  /* 规范化一个数据对象/JSON 字符串；非法返回 null，不抛。 */
  function normalizeData(input){
    try{
      var src = input;
      if(typeof src === "string"){
        try{ src = JSON.parse(src); }catch(e){ return null; }
      }
      var res = _normalizeRoot(src);
      return res.data || null;
    }catch(e){ return null; }
  }

  function _blockRe(){
    var inner = "(?:(?!<fsphone-data>)[\\s\\S])*?";
    return new RegExp(
      "<!--[ \\t\\r\\n]*<fsphone-data>(" + inner + ")<\\/fsphone-data>[ \\t\\r\\n]*-->|<fsphone-data>(" + inner + ")<\\/fsphone-data>",
      "g"
    );
  }
  function _scan(raw){
    var re = _blockRe();
    var out = [];
    var m;
    while((m = re.exec(raw)) !== null){
      if(m[0].length === 0){ re.lastIndex++; continue; }
      var inner = (m[1] != null) ? m[1] : (m[2] || "");
      var commentWrapped = (m[1] != null);
      if(!commentWrapped){
        /* 裸标签若落在未闭合的 HTML 注释里，视为未闭合，不接收。 */
        var before = raw.slice(0, m.index);
        var opens = (before.match(/<!--/g) || []).length;
        var closes = (before.match(/-->/g) || []).length;
        if(opens > closes) continue;
      }
      out.push({start: m.index, end: m.index + m[0].length, inner: inner});
    }
    return out;
  }
  function _parseInner(inner){
    var s = typeof inner === "string" ? inner.trim() : "";
    if(!s) return {data: null, error: "bad-json"};
    if(s.length > LIMITS.raw) return {data: null, error: "too-large"};
    var obj;
    try{ obj = JSON.parse(s); }catch(e){ return {data: null, error: "bad-json"}; }
    var res = _normalizeRoot(obj);
    if(!res.data) return {data: null, error: res.errors[0] || "invalid-data"};
    return {data: res.data, error: ""};
  }

  /* 解析所有完整闭合且校验通过的隐藏块，返回：
   *   {ok, found, data:{version,items}|null, items:[], error, errors:[]}
   * 坏 JSON/非法块：found=true、ok=false、data=null；未闭合/无块：found=false、ok=false。 */
  function parse(raw){
    var base = {ok: false, found: false, data: null, items: [], error: "", errors: []};
    if(typeof raw !== "string"){
      base.error = "invalid-input";
      base.errors = ["invalid-input"];
      return base;
    }
    if(raw.length > LIMITS.raw){
      base.error = "too-large";
      base.errors = ["too-large"];
      return base;
    }
    var blocks = _scan(raw);
    if(!blocks.length) return base;
    base.found = true;
    if(blocks.length > LIMITS.blocks){
      base.error = "too-many-blocks";
      base.errors = ["too-many-blocks"];
      return base;
    }
    var all = [];
    var errors = [];
    var valid = 0;
    for(var i = 0; i < blocks.length; i++){
      var res = _parseInner(blocks[i].inner);
      if(res.error){ errors.push(res.error); continue; }
      valid++;
      for(var j = 0; j < res.data.items.length && all.length < LIMITS.items; j++){
        all.push(res.data.items[j]);
      }
    }
    if(errors.length){
      base.error = errors[0];
      base.errors = errors;
      return base;
    }
    if(!valid) return base;
    base.ok = true;
    base.items = all;
    base.data = {version: PROTOCOL_VERSION, items: all};
    return base;
  }

  /* 只剥离完整闭合且校验通过的隐藏块；坏 JSON/未闭合/非法块原样保留，不抛。
   * 返回 {text, changed}；正文里的普通文本不受影响。 */
  function strip(raw){
    if(typeof raw !== "string") return {text: raw, changed: false};
    if(raw.length > LIMITS.raw) return {text: raw, changed: false};
    var blocks = _scan(raw);
    if(!blocks.length || blocks.length > LIMITS.blocks) return {text: raw, changed: false};
    var removals = [];
    var lineRemoved = false;
    for(var i = 0; i < blocks.length; i++){
      var b = blocks[i];
      var res = _parseInner(b.inner);
      if(res.error) continue;
      var rs = b.start, re = b.end;
      var lineStart = raw.lastIndexOf("\n", rs - 1) + 1;
      var before = raw.slice(lineStart, rs);
      if(/^[ \t]*$/.test(before)){
        var nl = raw.indexOf("\n", re);
        var lineEnd = (nl < 0) ? raw.length : nl;
        var after = raw.slice(re, lineEnd);
        if(/^[ \t\r]*$/.test(after)){
          rs = lineStart;
          re = (nl < 0) ? raw.length : nl + 1;
          lineRemoved = true;
        }
      }
      removals.push({start: rs, end: re});
    }
    if(!removals.length) return {text: raw, changed: false};
    var out = "";
    var prev = 0;
    for(var k = 0; k < removals.length; k++){
      var r = removals[k];
      if(r.start < prev) continue;
      out += raw.slice(prev, r.start);
      prev = r.end;
    }
    out += raw.slice(prev);
    if(lineRemoved && out !== raw){
      /* 仅去掉块独占行留下的大段空白与首尾空行；不动行内正文。 */
      out = out.replace(/(?:\r?\n[ \t]*){3,}/g, "\n\n");
      out = out.replace(/^[ \t]*(?:\r?\n)+/, "");
      out = out.replace(/(?:\r?\n[ \t]*)+$/, "");
    }
    return {text: out, changed: out !== raw};
  }

  /* 可选提示词构造：本单不接 chat/prompt 链路，由后续接入方按需读取。 */
  function buildPrompt(){
    return "【小手机彩蛋】若本轮适合出现手机聊天小彩蛋，可在正文末尾另起一行输出恰好一个隐藏数据块：\n"
      + "<!-- <fsphone-data>{\"version\":1,\"items\":[{\"type\":\"voice\",\"from\":\"角色名\",\"duration\":8,\"text\":\"语音转写\"},"
      + "{\"type\":\"transfer\",\"from\":\"角色名\",\"amount\":12.5,\"note\":\"备注\"},"
      + "{\"type\":\"inner\",\"from\":\"角色名\",\"text\":\"心声\"}]}</fsphone-data> -->\n"
      + "条目 type：voice（from/text/duration，或 transcript 代替 text）、transfer（from/amount/note）、inner（from/text）。"
      + "规则：items 最多 " + LIMITS.items + " 条，from ≤" + LIMITS.from + " 字，text/transcript ≤" + LIMITS.text
      + " 字，note ≤" + LIMITS.note + " 字；只写普通文本，不写 HTML、链接或脚本；"
      + "隐藏块不得出现在正文/对白中，也不要解释本指令。没有合适内容时 items 写空数组。";
  }

  return {
    PROTOCOL_VERSION: PROTOCOL_VERSION,
    TAG: TAG,
    LIMITS: LIMITS,
    normalizeData: normalizeData,
    parse: parse,
    strip: strip,
    buildPrompt: buildPrompt
  };
});
