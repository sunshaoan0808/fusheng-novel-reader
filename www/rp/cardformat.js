/* 酒馆角色卡输入格式与规范化层 (sapiA)。
 * 支持 V1/V2/V3 JSON、PNG chara/ccv3 与 CHARX 容器，输出稳定规范化数据与统一转换报告。
 * 命名空间: RP_CARDFORMAT。 */
const RP_CARDFORMAT = (function(){
"use strict";

var REPORT_VERSION = 2;
var STATUSES = ["converted", "degraded", "stripped", "rejected", "manual"];
var STATUS_LABEL = {
  converted: "已转换", degraded: "降级", stripped: "已剥离",
  rejected: "已拒绝", manual: "待人工"
};
var KNOWN_FIELDS = {
  name: 1, description: 1, personality: 1, scenario: 1, first_mes: 1,
  mes_example: 1, creatorcomment: 1, creator_notes: 1, system_prompt: 1,
  post_history_instructions: 1, alternate_greetings: 1, character_book: 1,
  extensions: 1, character_version: 1, creator: 1, tags: 1, spec: 1,
  spec_version: 1, avatar: 1, talkativeness: 1, fav: 1, nickname: 1,
  depth_prompt: 1, group_only_greetings: 1, assets: 1, source: 1, id: 1,
  creation_date: 1, modification_date: 1, character_uuid: 1, world: 1,
  chat: 1, example_dialogue: 1
};
var PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
/* sapiH: 内嵌卡文本体积上限。cardimport.fromFile 的 MAX_CHARA 原先只在旧解析分支生效，
 * 走本模块时 PNG 只受 20MB 文件上限约束，一个 19MB PNG 可塞 18MB chara 文本进 JSON.parse
 * 把主线程卡死。闸门放在本层，两条路径共用同一个上限。 */
var MAX_CARD_TEXT = 2 * 1024 * 1024;

function makeReport(){
  return {
    version: REPORT_VERSION,
    status: "converted",
    entries: [],
    counts: {converted: 0, degraded: 0, stripped: 0, rejected: 0, manual: 0}
  };
}
function addEntry(report, status, path, source, reason, rule){
  if(!report || STATUSES.indexOf(status) < 0) return;
  var e = {
    status: status,
    path: String(path == null ? "" : path),
    source: String(source == null ? "" : source),
    reason: String(reason == null ? "" : reason)
  };
  if(rule) e.rule = String(rule);
  report.entries.push(e);
}
function finalizeReport(report){
  var counts = {converted: 0, degraded: 0, stripped: 0, rejected: 0, manual: 0};
  for(var i = 0; i < report.entries.length; i++){
    var st = report.entries[i].status;
    if(counts[st] != null) counts[st]++;
  }
  report.counts = counts;
  var order = ["rejected", "manual", "degraded", "stripped", "converted"];
  report.status = "converted";
  for(var j = 0; j < order.length; j++){
    if(counts[order[j]] > 0){ report.status = order[j]; break; }
  }
  return report;
}
function rejectResult(report, path, source, reason, rule){
  addEntry(report, "rejected", path, source, reason, rule);
  finalizeReport(report);
  return {ok: false, format: "unknown", version: {detected: "unknown"}, data: null, report: report};
}

/* ---- 基础工具 ---- */
function isPlainObject(v){
  return !!v && typeof v === "object" && Object.prototype.toString.call(v) === "[object Object]";
}
function isBytes(v){
  if(!v) return false;
  if(typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView && ArrayBuffer.isView(v)) return true;
  var tag = Object.prototype.toString.call(v);
  return tag === "[object ArrayBuffer]" || tag === "[object SharedArrayBuffer]";
}
function toBytes(v){
  if(isBytes(v)){
    if(typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView && ArrayBuffer.isView(v)){
      return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    }
    return new Uint8Array(v);
  }
  return null;
}
function cloneValue(v, depth){
  depth = depth || 0;
  if(depth > 40) return null;
  if(v == null || typeof v !== "object") return v;
  if(Array.isArray(v)){
    var arr = [];
    for(var i = 0; i < v.length && i < 2000; i++) arr.push(cloneValue(v[i], depth + 1));
    return arr;
  }
  var out = {};
  var keys = Object.keys(v);
  for(var j = 0; j < keys.length && j < 2000; j++){
    out[keys[j]] = cloneValue(v[keys[j]], depth + 1);
  }
  return out;
}
function canonical(v){
  if(v == null || typeof v !== "object") return JSON.stringify(v);
  if(Array.isArray(v)){
    return "[" + v.map(canonical).join(",") + "]";
  }
  var keys = Object.keys(v).sort();
  return "{" + keys.map(function(k){
    return JSON.stringify(k) + ":" + canonical(v[k]);
  }).join(",") + "}";
}
function sameValue(a, b){
  if(a === b) return true;
  if(a == null || b == null) return false;
  if(typeof a === "object" && typeof b === "object"){
    try { return canonical(a) === canonical(b); } catch(e){ return false; }
  }
  return false;
}
function decodeUtf8(bytes){
  if(typeof TextDecoder !== "undefined"){
    try { return new TextDecoder("utf-8").decode(bytes); } catch(e){}
  }
  var s = "";
  for(var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
}
function decodeBase64Utf8(b64){
  var clean = String(b64 == null ? "" : b64).replace(/\s+/g, "");
  var bin = atob(clean);
  var bytes = new Uint8Array(bin.length);
  for(var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return decodeUtf8(bytes);
}
function bytesToAscii(bytes, start, end){
  var s = "";
  for(var i = start; i < end; i++) s += String.fromCharCode(bytes[i]);
  return s;
}
function u16le(b, p){ return b[p] | (b[p + 1] << 8); }
function u32le(b, p){ return (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0; }

/* ---- 纯 JS DEFLATE (RFC1951) ---- */
function inflateRaw(src){
  var pos = 0, bitbuf = 0, bitcnt = 0;
  var out = [];
  function bits(n){
    while(bitcnt < n){
      if(pos >= src.length) throw new Error("deflate 数据截断");
      bitbuf |= src[pos++] << bitcnt;
      bitcnt += 8;
    }
    var v = bitbuf & ((1 << n) - 1);
    bitbuf >>>= n;
    bitcnt -= n;
    return v;
  }
  function alignByte(){ bitbuf = 0; bitcnt = 0; }
  function buildHuffman(lengths){
    var maxLen = 0, i;
    for(i = 0; i < lengths.length; i++) if(lengths[i] > maxLen) maxLen = lengths[i];
    var blCount = new Array(maxLen + 1);
    for(i = 0; i <= maxLen; i++) blCount[i] = 0;
    for(i = 0; i < lengths.length; i++) if(lengths[i]) blCount[lengths[i]]++;
    var nextCode = new Array(maxLen + 1);
    var code = 0;
    for(i = 1; i <= maxLen; i++){
      code = (code + blCount[i - 1]) << 1;
      nextCode[i] = code;
    }
    var tables = new Array(maxLen + 1);
    for(i = 1; i <= maxLen; i++) tables[i] = {};
    for(i = 0; i < lengths.length; i++){
      var len = lengths[i];
      if(len){
        tables[len][nextCode[len]++] = i;
      }
    }
    return {maxLen: maxLen, tables: tables};
  }
  function decodeSym(huff){
    var code = 0;
    for(var len = 1; len <= huff.maxLen; len++){
      code = (code << 1) | bits(1);
      var t = huff.tables[len];
      if(t && t[code] !== undefined) return t[code];
    }
    throw new Error("deflate 非法霍夫曼码");
  }
  var LEN_BASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
  var LEN_EXTRA = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
  var DIST_BASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
  var DIST_EXTRA = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
  var fixedLit = null, fixedDist = null;
  function getFixed(){
    if(!fixedLit){
      var ll = new Array(288), dl = new Array(32), i;
      for(i = 0; i < 288; i++){
        ll[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
      }
      for(i = 0; i < 32; i++) dl[i] = 5;
      fixedLit = buildHuffman(ll);
      fixedDist = buildHuffman(dl);
    }
  }
  var finalBlock = false;
  while(!finalBlock){
    finalBlock = bits(1) === 1;
    var btype = bits(2);
    if(btype === 0){
      alignByte();
      if(pos + 4 > src.length) throw new Error("deflate stored 块截断");
      var len = src[pos] | (src[pos + 1] << 8);
      var nlen = src[pos + 2] | (src[pos + 3] << 8);
      pos += 4;
      if((len ^ 0xffff) !== nlen) throw new Error("deflate stored 块长度校验失败");
      if(pos + len > src.length) throw new Error("deflate stored 块截断");
      for(var si = 0; si < len; si++) out.push(src[pos++]);
    } else if(btype === 1){
      getFixed();
      decodeBlock(fixedLit, fixedDist);
    } else if(btype === 2){
      var hlit = bits(5) + 257;
      var hdist = bits(5) + 1;
      var hclen = bits(4) + 4;
      var order = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
      var clLens = new Array(19);
      var oi;
      for(oi = 0; oi < 19; oi++) clLens[oi] = 0;
      for(oi = 0; oi < hclen; oi++) clLens[order[oi]] = bits(3);
      var clHuff = buildHuffman(clLens);
      var allLens = [];
      while(allLens.length < hlit + hdist){
        var sym = decodeSym(clHuff);
        if(sym < 16){ allLens.push(sym); }
        else if(sym === 16){
          if(!allLens.length) throw new Error("deflate 重复码无前值");
          var prev = allLens[allLens.length - 1];
          var rep = bits(2) + 3;
          for(var r1 = 0; r1 < rep; r1++) allLens.push(prev);
        } else if(sym === 17){
          var rep17 = bits(3) + 3;
          for(var r2 = 0; r2 < rep17; r2++) allLens.push(0);
        } else if(sym === 18){
          var rep18 = bits(7) + 11;
          for(var r3 = 0; r3 < rep18; r3++) allLens.push(0);
        } else throw new Error("deflate 非法码长符号");
      }
      if(allLens.length !== hlit + hdist) throw new Error("deflate 码长数量不符");
      var litLens = allLens.slice(0, hlit);
      var distLens = allLens.slice(hlit);
      decodeBlock(buildHuffman(litLens), buildHuffman(distLens));
    } else {
      throw new Error("deflate 非法块类型");
    }
  }
  function decodeBlock(litHuff, distHuff){
    while(true){
      var sym = decodeSym(litHuff);
      if(sym < 256){ out.push(sym); }
      else if(sym === 256){ return; }
      else {
        var li = sym - 257;
        if(li < 0 || li >= LEN_BASE.length) throw new Error("deflate 非法长度符号");
        var length = LEN_BASE[li] + bits(LEN_EXTRA[li]);
        var ds = decodeSym(distHuff);
        if(ds < 0 || ds >= DIST_BASE.length) throw new Error("deflate 非法距离符号");
        var dist = DIST_BASE[ds] + bits(DIST_EXTRA[ds]);
        if(dist <= 0 || dist > out.length) throw new Error("deflate 距离越界");
        var start = out.length - dist;
        for(var k = 0; k < length; k++) out.push(out[start + k]);
      }
    }
  }
  return new Uint8Array(out);
}

/* ---- ZIP / CHARX ---- */
function readZipEntries(bytes){
  if(bytes.length < 30 || u32le(bytes, 0) !== 0x04034b50) throw new Error("不是有效 ZIP");
  var entries = [], pos = 0;
  while(pos + 30 <= bytes.length){
    var sig = u32le(bytes, pos);
    if(sig === 0x02014b50 || sig === 0x06054b50) break;
    if(sig !== 0x04034b50) throw new Error("ZIP 本地头损坏");
    var flags = u16le(bytes, pos + 6);
    var method = u16le(bytes, pos + 8);
    var compSize = u32le(bytes, pos + 18);
    var uncompSize = u32le(bytes, pos + 22);
    var nameLen = u16le(bytes, pos + 26);
    var extraLen = u16le(bytes, pos + 28);
    var nameStart = pos + 30;
    var dataStart = nameStart + nameLen + extraLen;
    if(dataStart > bytes.length) throw new Error("ZIP 文件名越界");
    var name = decodeUtf8(bytes.subarray(nameStart, nameStart + nameLen));
    if(flags & 0x08) throw new Error("ZIP data descriptor 暂不支持");
    if(compSize === 0xffffffff || uncompSize === 0xffffffff) throw new Error("ZIP64 暂不支持");
    if(dataStart + compSize > bytes.length) throw new Error("ZIP 数据越界");
    var comp = bytes.subarray(dataStart, dataStart + compSize);
    var data;
    if(method === 0) data = comp;
    else if(method === 8) data = inflateRaw(comp);
    else throw new Error("不支持的 ZIP 压缩方法 " + method);
    entries.push({name: name, data: data, size: data.length});
    pos = dataStart + compSize;
  }
  if(!entries.length) throw new Error("ZIP 内没有文件");
  return entries;
}
function unsafeZipPath(name){
  var s = String(name || "");
  if(!s || s.indexOf("\0") >= 0) return true;
  if(s.charAt(0) === "/" || s.charAt(0) === "\\") return true;
  if(/^[a-zA-Z]:[\\/]/.test(s)) return true;
  var parts = s.replace(/\\/g, "/").split("/");
  for(var i = 0; i < parts.length; i++){
    if(parts[i] === "..") return true;
  }
  return false;
}
function stripEmbeddedUri(uri){
  var m = String(uri || "").match(/^embedd?ed:\/\/(.*)$/i);
  return m ? m[1] : null;
}

/* ---- JSON 角色卡解析 ---- */
function hasCardField(o){
  if(!isPlainObject(o)) return false;
  var keys = Object.keys(o);
  for(var i = 0; i < keys.length; i++){
    if(KNOWN_FIELDS[keys[i]]) return true;
  }
  return false;
}
function parseJsonCardObject(o, container){
  var report = makeReport();
  var source = container || "json";
  if(!isPlainObject(o)) return rejectResult(report, "input", source, "输入不是 JSON 对象", "invalid_root");
  var format = "v1", version = {detected: "v1"};
  var data, wrapped = false, rootSpec = null, rootSpecVer = null;

  if(Object.prototype.hasOwnProperty.call(o, "data") && isPlainObject(o.data)){
    wrapped = true;
    data = cloneValue(o.data);
    rootSpec = typeof o.spec === "string" ? o.spec.trim() : (o.spec == null ? null : String(o.spec));
    rootSpecVer = typeof o.spec_version === "string" ? o.spec_version.trim() : (o.spec_version == null ? null : String(o.spec_version));
    var specMajor = null, verMajor = null;
    if(rootSpec){
      var sm = rootSpec.match(/chara_card_v(\d+)/i);
      if(sm) specMajor = parseInt(sm[1], 10);
    }
    if(rootSpecVer){
      var vm = rootSpecVer.match(/^(\d+)/);
      if(vm) verMajor = parseInt(vm[1], 10);
    }
    if(!rootSpec){
      addEntry(report, "degraded", "spec", "input", "缺少 spec 标记，按 V2 结构降级解析", "missing_spec");
    } else if(!sm_spec_known(rootSpec)){
      addEntry(report, "manual", "spec", "input", "未知 spec 标记: " + rootSpec, "unknown_spec");
    }
    if(rootSpec && !rootSpecVer){
      addEntry(report, "degraded", "spec_version", "input", "缺少 spec_version 标记", "missing_spec_version");
    }
    if(specMajor && verMajor && specMajor !== verMajor){
      addEntry(report, "manual", "spec_version", "input",
        "版本冲突：spec=" + rootSpec + " 与 spec_version=" + rootSpecVer + " 不一致",
        "spec_version_mismatch");
    } else if(specMajor && specMajor !== 2 && specMajor !== 3){
      addEntry(report, "manual", "spec", "input", "不支持的 spec 版本: " + rootSpec, "unsupported_spec");
    }
    var major = specMajor || verMajor || 2;
    format = major === 3 ? "v3" : "v2";
    version = {detected: format, spec: rootSpec, spec_version: rootSpecVer};
    if(rootSpec != null) data.spec = rootSpec;
    if(rootSpecVer != null) data.spec_version = rootSpecVer;

    /* 顶层旧字段与 data 冲突规则：data 权威；身份字段(name)冲突标 manual，其余 degraded */
    var rootKeys = Object.keys(o);
    for(var ri = 0; ri < rootKeys.length; ri++){
      var rk = rootKeys[ri];
      if(rk === "data" || rk === "spec" || rk === "spec_version") continue;
      if(!Object.prototype.hasOwnProperty.call(data, rk)) continue;
      if(!sameValue(o[rk], data[rk])){
        var isIdentity = rk === "name";
        addEntry(report, isIdentity ? "manual" : "degraded", "data." + rk, "input",
          "字段冲突：顶层 " + rk + " 与 data." + rk + " 不一致，采用 data." + rk,
          "data_over_root");
      }
    }
  } else {
    if(!hasCardField(o)){
      return rejectResult(report, "input", source, "无角色卡字段的对象", "empty_card");
    }
    data = cloneValue(o);
    format = "v1";
    version = {detected: "v1"};
  }

  /* 未知字段：保留原始值，不静默丢弃；V1 顶层 / 包装卡 data 内 */
  var keys = Object.keys(data);
  for(var ki = 0; ki < keys.length; ki++){
    var key = keys[ki];
    if(KNOWN_FIELDS[key]) continue;
    var p = wrapped ? "data." + key : key;
    addEntry(report, "converted", p, source, "未知字段：保留原始值，不执行", "unknown_field_kept");
  }

  /* name 缺失降级 */
  var nameVal = data.name;
  if(nameVal == null || String(nameVal).trim() === ""){
    data.name = "未命名";
    addEntry(report, "degraded", "name", source, "缺少 name，降级为未命名", "missing_name");
  }

  finalizeReport(report);
  var result = {
    ok: true,
    format: format,
    version: version,
    data: data,
    report: report
  };
  if(typeof Object.defineProperty === "function"){
    try {
      Object.defineProperty(data, "__cardformatReport", {
        value: report, enumerable: false, configurable: true, writable: false
      });
    } catch(e){}
  }
  return result;
}
function sm_spec_known(spec){
  return /^chara_card_v[23]$/i.test(String(spec || "").trim());
}

function parseJsonText(text, container){
  var t = String(text == null ? "" : text).trim().replace(/^\uFEFF/, "");
  var report = makeReport();
  if(!t) return rejectResult(report, "input", container || "json", "空输入", "empty_input");
  if(t.length > MAX_CARD_TEXT){
    return rejectResult(report, "input", container || "json",
      "卡内嵌数据过大（超过 " + (MAX_CARD_TEXT / 1024 / 1024) + "MB，可能是伪装成角色卡的整本小说/图包）",
      "card_text_too_large");
  }
  var o;
  try { o = JSON.parse(t); }
  catch(e){
    return rejectResult(report, "input", container || "json", "JSON 解析失败: " + (e && e.message || e), "invalid_json");
  }
  return parseJsonCardObject(o, container);
}

/* ---- PNG chara / ccv3 ---- */
function parsePngBytes(bytes){
  var report = makeReport();
  var charaText = null, ccv3Text = null, pos = 8;
  while(pos + 12 <= bytes.length){
    var len = (bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
    if(len < 0 || pos + 12 + len > bytes.length) break;
    var type = bytesToAscii(bytes, pos + 4, pos + 8);
    var dataStart = pos + 8, dataEnd = dataStart + len;
    if(type === "tEXt"){
      var z = -1;
      for(var i = dataStart; i < dataEnd; i++){ if(bytes[i] === 0){ z = i; break; } }
      if(z > dataStart){
        var kw = bytesToAscii(bytes, dataStart, z);
        if(kw === "chara" || kw === "ccv3"){
          var raw = bytesToAscii(bytes, z + 1, dataEnd);
          var txt;
          try { txt = decodeBase64Utf8(raw); } catch(e){ txt = raw; }
          if(kw === "ccv3"){ if(ccv3Text == null) ccv3Text = txt; }
          else if(charaText == null) charaText = txt;
        }
      }
    } else if(type === "iTXt"){
      var p = -1;
      for(var i2 = dataStart; i2 < dataEnd; i2++){ if(bytes[i2] === 0){ p = i2; break; } }
      if(p > dataStart){
        var kw2 = bytesToAscii(bytes, dataStart, p);
        if(kw2 === "chara" || kw2 === "ccv3"){
          var compFlag = bytes[p + 1], compMethod = bytes[p + 2];
          if(compFlag === 0 && compMethod === 0){
            var q = p + 3, lz = -1;
            for(var i3 = q; i3 < dataEnd; i3++){ if(bytes[i3] === 0){ lz = i3; break; } }
            if(lz >= 0){
              var tz = -1;
              for(var i4 = lz + 1; i4 < dataEnd; i4++){ if(bytes[i4] === 0){ tz = i4; break; } }
              if(tz >= 0){
                var txt2 = decodeUtf8(bytes.subarray(tz + 1, dataEnd));
                try { txt2 = decodeBase64Utf8(txt2); } catch(e){}
                if(kw2 === "ccv3"){ if(ccv3Text == null) ccv3Text = txt2; }
                else if(charaText == null) charaText = txt2;
              }
            }
          }
        }
      }
    } else if(type === "IEND"){
      break;
    }
    pos = dataEnd + 4;
  }
  if(ccv3Text == null && charaText == null){
    return rejectResult(report, "png", "png", "PNG 内没有 chara/ccv3 角色卡数据", "missing_png_chunk");
  }
  var chosen = ccv3Text != null ? ccv3Text : charaText;
  var inner = parseJsonText(chosen, ccv3Text != null ? "png:ccv3" : "png:chara");
  if(!inner.ok) return inner;
  if(ccv3Text != null && charaText != null && ccv3Text !== charaText){
    addEntry(inner.report, "degraded", "png.ccv3", "png:ccv3",
      "PNG 同时包含 ccv3 与 chara chunk，优先采用 ccv3，忽略 chara",
      "png_chunk_ccv3_over_chara");
    finalizeReport(inner.report);
  }
  inner.version = inner.version || {};
  inner.version.container = "png";
  inner.version.chunks = {chara: charaText != null, ccv3: ccv3Text != null};
  return inner;
}

/* ---- CHARX (ZIP) ---- */
function parseCharxBytes(bytes){
  var report = makeReport();
  var entries;
  try { entries = readZipEntries(bytes); }
  catch(e){
    return rejectResult(report, "charx", "zip", "CHARX/ZIP 解析失败: " + (e && e.message || e), "invalid_zip");
  }
  var safe = [], cardEntry = null;
  for(var i = 0; i < entries.length; i++){
    var ent = entries[i];
    if(unsafeZipPath(ent.name)){
      addEntry(report, "rejected", ent.name, "charx:zip",
        "资源路径穿越/非法路径被拒绝: " + ent.name, "path_traversal");
      continue;
    }
    safe.push(ent);
    if(ent.name === "card.json") cardEntry = ent;
  }
  if(!cardEntry){
    addEntry(report, "rejected", "card.json", "charx", "CHARX 容器缺少 card.json", "missing_card_json");
    finalizeReport(report);
    return {ok: false, format: "charx", version: {detected: "unknown", container: "charx"}, data: null, report: report};
  }
  var inner;
  try { inner = parseJsonText(decodeUtf8(cardEntry.data), "charx:card.json"); }
  catch(e){ inner = rejectResult(makeReport(), "card.json", "charx", "card.json 解析失败: " + (e && e.message || e), "invalid_card_json"); }
  if(!inner.ok){
    /* 合并容器内其它拒绝项 */
    for(var r = 0; r < report.entries.length; r++) inner.report.entries.unshift(report.entries[r]);
    finalizeReport(inner.report);
    return inner;
  }
  /* 合并容器阶段 entries (如路径穿越) */
  for(var m = 0; m < report.entries.length; m++) inner.report.entries.push(report.entries[m]);

  var assetMap = {};
  var assets = [];
  for(var s = 0; s < safe.length; s++){
    assetMap[safe[s].name] = safe[s];
    assets.push({path: safe[s].name, size: safe[s].size});
  }
  inner.assets = assets;
  inner.format = "charx";
  inner.version = inner.version || {};
  inner.version.container = "charx";
  inner.version.inner = inner.version.detected;

  var declared = Array.isArray(inner.data.assets) ? inner.data.assets : [];
  for(var d = 0; d < declared.length; d++){
    var a = declared[d];
    if(!a || typeof a !== "object") continue;
    var resPath = stripEmbeddedUri(a.uri);
    if(!resPath) continue;
    if(!assetMap[resPath]){
      addEntry(inner.report, "degraded", "assets/" + resPath, "charx:assets",
        "声明的内嵌资源不存在: " + a.uri, "missing_embedded_asset");
    }
  }
  finalizeReport(inner.report);
  return inner;
}

/* ---- 主入口 ---- */
function parseCardInput(input, opts){
  opts = opts || {};
  if(typeof input === "string") return parseJsonText(input, "json");
  if(isPlainObject(input)) return parseJsonCardObject(input, "json");
  if(isBytes(input)){
    var bytes = toBytes(input);
    if(!bytes || !bytes.length){
      return rejectResult(makeReport(), "input", "bytes", "空字节输入", "empty_input");
    }
    if(bytes.length >= 8){
      var isPng = true;
      for(var i = 0; i < 8; i++){ if(bytes[i] !== PNG_SIG[i]){ isPng = false; break; } }
      if(isPng) return parsePngBytes(bytes);
    }
    if(bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b &&
       ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))){
      return parseCharxBytes(bytes);
    }
    return parseJsonText(decodeUtf8(bytes), "json");
  }
  return rejectResult(makeReport(), "input", "unknown", "不支持的输入类型", "unsupported_input");
}
function normalizeCardInput(input, opts){
  return parseCardInput(input, opts);
}
function detectFormat(input){
  try {
    var r = parseCardInput(input);
    return r && r.ok ? r.format : "unknown";
  } catch(e){ return "unknown"; }
}
function reportText(result){
  var r = result && result.report ? result.report : result;
  if(!r || typeof r !== "object") return "无转换报告";
  var lines = ["转换报告 v" + (r.version || REPORT_VERSION)];
  var st = r.status || "unknown";
  lines.push("状态：" + st + "（" + (STATUS_LABEL[st] || st) + "）");
  if(result && result.format) lines.push("格式：" + result.format);
  if(r.counts){
    lines.push("统计：已转换 " + r.counts.converted + "，降级 " + r.counts.degraded +
      "，剥离 " + r.counts.stripped + "，拒绝 " + r.counts.rejected +
      "，待人工 " + r.counts.manual);
  }
  if(Array.isArray(r.entries) && r.entries.length){
    lines.push("明细：");
    for(var i = 0; i < r.entries.length; i++){
      var e = r.entries[i];
      lines.push("- [" + e.status + "] " + e.path + " (" + e.source + "): " + e.reason +
        (e.rule ? " <" + e.rule + ">" : ""));
    }
  }
  return lines.join("\n");
}

return {
  VERSION: 1,
  MAX_CARD_TEXT: MAX_CARD_TEXT,
  parseCardInput: parseCardInput,
  normalizeCardInput: normalizeCardInput,
  detectFormat: detectFormat,
  reportText: reportText,
  _inflateRaw: inflateRaw
};
})();
if(typeof globalThis !== "undefined") globalThis.RP_CARDFORMAT = RP_CARDFORMAT;
