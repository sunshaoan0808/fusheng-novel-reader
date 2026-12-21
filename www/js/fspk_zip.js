/* fspk_zip.js — 剧本包轻量 zip 读写（零依赖；剧本包传播 MVP · M1）
 * 依据：opus-scriptpack-share-20261213.md §3.1 容器结构 / §6.2.3 zip 炸弹防线
 * 双环境：浏览器挂 window.FSPK_ZIP；Node 下 module.exports（typeof 守卫，加载时不碰 DOM）。
 *
 * 写端 writeZip(entries, opts)：
 *   - entries: [{path, data(Uint8Array|string), store?}]；第一个条目必须是 manifest.json，且强制 store（不压缩）。
 *   - 其余条目默认 deflate，压缩后不变小则退回 store；general flag bit11=UTF-8 文件名。
 *   - DOS 时间固定 1980-01-01 00:00（同输入 → 同字节，便于复现哈希）。
 *   - deflate 适配层：opts.deflateRaw(bytes)→Promise<Uint8Array> 可注入；默认 Node zlib / 浏览器 CompressionStream('deflate-raw')。
 * 读端 openZip(bytes, opts)：
 *   - 解压前按中央目录检查：整包 ≤20MB、条目 ≤2000、单文件声明 ≤8MB、声明总量 ≤60MB、
 *     只收 store/deflate、拒加密/zip64/多盘、条目名走 FSPK_MANIFEST.pathError 白名单、重名（不分大小写）视为损坏。
 *   - opts.requireManifestFirst（默认 true）：第一个条目必须是 manifest.json 且 store。
 *   - extract(name)：逐条解压，实时累计字节，超声明大小 / 超单文件限额 / 超全局累计总量即中止；CRC32 校验。
 *   - inflate 适配层：opts.inflateRaw(bytes, maxOut)→Promise<Uint8Array> 可注入（须遵守 maxOut）；结果仍二次核对。
 * 错误一律抛 FspkZipError{code}，code 见下方 E_*。
 */
(function(){
"use strict";

var M = (typeof window !== "undefined" && window.FSPK_MANIFEST) ? window.FSPK_MANIFEST
  : ((typeof require === "function") ? require("./fspk_manifest.js") : null);
if(!M) throw new Error("fspk_zip.js 需先加载 fspk_manifest.js");
var LIMITS = M.LIMITS;
var IS_NODE = (typeof window === "undefined" && typeof require === "function");

function FspkZipError(code, msg){
  var e = new Error(msg || code); e.name = "FspkZipError"; e.code = code; return e;
}

/* ── CRC32（IEEE 802.3，与 zip 一致） ── */
var CRC_T = (function(){
  var t = new Uint32Array(256);
  for(var n = 0; n < 256; n++){
    var c = n;
    for(var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b){
  var c = 0xFFFFFFFF;
  for(var i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function toBytes(x){
  if(typeof x === "string"){
    if(typeof TextEncoder === "undefined") throw FspkZipError("E_NO_TEXTENCODER", "当前环境缺少 TextEncoder");
    return new TextEncoder().encode(x);
  }
  if(x instanceof Uint8Array) return x;
  if(x instanceof ArrayBuffer) return new Uint8Array(x);
  if(ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  throw FspkZipError("bad_input", "不支持的数据类型");
}
function concat(chunks, total){
  if(total === undefined){ total = 0; chunks.forEach(function(c){ total += c.length; }); }
  var out = new Uint8Array(total), p = 0;
  chunks.forEach(function(c){ out.set(c, p); p += c.length; });
  return out;
}

/* ── 压缩适配层 ── */
async function streamAll(stream, bytes, maxOut){
  if(maxOut !== undefined && maxOut < 0) throw FspkZipError("E_SIZE_EXCEEDED", "解压字节超过声明大小");
  var w = stream.writable.getWriter();
  var writeDone = Promise.resolve().then(function(){ return w.write(bytes); }).then(function(){ return w.close(); });
  writeDone.catch(function(){});   /* 避免读端先中止/抛错时产生未处理拒绝 */
  var r = stream.readable.getReader(), chunks = [], total = 0;
  for(;;){
    var x = await r.read();
    if(x.done) break;
    total += x.value.length;
    if(maxOut !== undefined && total > maxOut){
      try{ var cp = r.cancel(); if(cp && cp.catch) cp.catch(function(){}); }catch(e){ /* ignore */ }
      try{ if(typeof w.abort === "function"){ var ap = w.abort(); if(ap && ap.catch) ap.catch(function(){}); } }catch(e){ /* ignore */ }
      throw FspkZipError("E_SIZE_EXCEEDED", "解压字节超过声明大小");
    }
    chunks.push(x.value);
  }
  await writeDone;
  return concat(chunks, total);
}
function defaultDeflateRaw(bytes){
  if(IS_NODE) return Promise.resolve(new Uint8Array(require("zlib").deflateRawSync(bytes, {level: 9})));
  if(typeof CompressionStream !== "undefined"){
    var cs;
    try{ cs = new CompressionStream("deflate-raw"); }catch(e){ return Promise.resolve(null); }
    return streamAll(cs, bytes);
  }
  return Promise.resolve(null);   /* 无压缩能力 → 调用方退回 store */
}
function defaultInflateRaw(bytes, maxOut){
  if(maxOut !== undefined && maxOut < 0)
    return Promise.reject(FspkZipError("E_SIZE_EXCEEDED", "解压字节超过声明大小"));
  if(IS_NODE){
    try{
      var zopts = (typeof maxOut === "number" && isFinite(maxOut)) ? {maxOutputLength: Math.max(1, maxOut + 1)} : undefined;
      var out = require("zlib").inflateRawSync(bytes, zopts);
      if(maxOut !== undefined && out.length > maxOut)
        return Promise.reject(FspkZipError("E_SIZE_EXCEEDED", "解压字节超过声明大小"));
      return Promise.resolve(new Uint8Array(out.buffer, out.byteOffset, out.byteLength));
    }catch(e){
      if(e && (e.code === "ERR_BUFFER_TOO_LARGE" || e instanceof RangeError))
        return Promise.reject(FspkZipError("E_SIZE_EXCEEDED", "解压字节超过声明大小"));
      return Promise.reject(FspkZipError("E_INFLATE", "解压失败：" + (e && e.message)));
    }
  }
  if(typeof DecompressionStream !== "undefined"){
    var ds;
    try{ ds = new DecompressionStream("deflate-raw"); }
    catch(e){ return Promise.reject(FspkZipError("E_NO_INFLATE", "当前环境不支持 deflate-raw 解压")); }
    return streamAll(ds, bytes, maxOut).catch(function(e){
      throw (e && e.name === "FspkZipError" && e.code) ? e : FspkZipError("E_INFLATE", "解压失败：" + (e && e.message));
    });
  }
  return Promise.reject(FspkZipError("E_NO_INFLATE", "当前环境不支持解压"));
}

/* ── 写端 ── */
var DOS_TIME = 0, DOS_DATE = (0 << 9) | (1 << 5) | 1;   /* 1980-01-01 00:00 */
var FLAG_UTF8 = 0x0800;
async function writeZip(entries, opts){
  opts = opts || {};
  var deflate = opts.deflateRaw || defaultDeflateRaw;
  if(!Array.isArray(entries) || !entries.length) throw FspkZipError("E_EMPTY", "没有条目");
  if(!entries[0] || typeof entries[0] !== "object") throw FspkZipError("bad_input", "条目须为对象");
  if(entries[0].path !== M.MANIFEST_PATH) throw FspkZipError("E_MANIFEST_FIRST", "第一个条目必须是 manifest.json");
  if(entries.length > LIMITS.ENTRIES) throw FspkZipError("E_TOO_MANY", "条目数超过上限");
  var seen = Object.create(null), locals = [], centrals = [], offset = 0, totalRaw = 0;
  for(var i = 0; i < entries.length; i++){
    var en = entries[i];
    if(!en || typeof en !== "object") throw FspkZipError("bad_input", "条目须为对象");
    var pe = (en.path === M.MANIFEST_PATH) ? null : M.pathError(en.path);
    if(pe) throw FspkZipError("E_BAD_NAME", "条目名非法：" + (typeof en.path === "string" ? en.path : typeof en.path) + "（" + pe + "）");
    var lk = "$" + String(en.path).toLowerCase();
    if(seen[lk]) throw FspkZipError("E_DUP_NAME", "条目名重复：" + en.path);
    seen[lk] = 1;
    var raw = toBytes(en.data);
    if(raw.length > LIMITS.FILE_BYTES) throw FspkZipError("E_FILE_TOO_LARGE", "单文件超过 8MB：" + en.path);
    totalRaw += raw.length;
    if(totalRaw > LIMITS.UNZIPPED_TOTAL) throw FspkZipError("E_TOTAL_TOO_LARGE", "解压总量超过 60MB");
    var method = 0, body = raw;
    if(i > 0 && !en.store && raw.length > 0){
      var d = await deflate(raw);
      if(d !== null && d !== undefined){
        var db = toBytes(d);
        if(db.length < raw.length){ method = 8; body = db; }
      }
    }
    var crc = crc32(raw), name = toBytes(en.path);
    var lh = new Uint8Array(30 + name.length), lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, FLAG_UTF8, true);
    lv.setUint16(8, method, true); lv.setUint16(10, DOS_TIME, true); lv.setUint16(12, DOS_DATE, true);
    lv.setUint32(14, crc, true); lv.setUint32(18, body.length, true); lv.setUint32(22, raw.length, true);
    lv.setUint16(26, name.length, true); lv.setUint16(28, 0, true); lh.set(name, 30);
    var ch = new Uint8Array(46 + name.length), cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
    cv.setUint16(8, FLAG_UTF8, true); cv.setUint16(10, method, true); cv.setUint16(12, DOS_TIME, true);
    cv.setUint16(14, DOS_DATE, true); cv.setUint32(16, crc, true); cv.setUint32(20, body.length, true);
    cv.setUint32(24, raw.length, true); cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true); ch.set(name, 46);
    locals.push(lh, body); centrals.push(ch);
    offset += lh.length + body.length;
    if(offset > LIMITS.PACK_BYTES) throw FspkZipError("E_PACK_TOO_LARGE", "整包超过 20MB");
  }
  var cdSize = 0; centrals.forEach(function(c){ cdSize += c.length; });
  if(offset + cdSize + 22 > LIMITS.PACK_BYTES) throw FspkZipError("E_PACK_TOO_LARGE", "整包超过 20MB");
  var eo = new Uint8Array(22), ev = new DataView(eo.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
  return concat(locals.concat(centrals, [eo]), offset + cdSize + 22);
}

/* ── 读端 ── */
/* TextDecoder 延迟创建：老测试的 vm 沙箱不一定提供它，加载本文件时不许碰（否则整段载入即抛）。 */
var _utf8 = null;
function utf8(){
  if(_utf8) return _utf8;
  if(typeof TextDecoder === "undefined") throw FspkZipError("E_NO_TEXTDECODER", "当前环境缺少 TextDecoder");
  _utf8 = new TextDecoder("utf-8", {fatal: true});
  return _utf8;
}
function findEOCD(b){
  var min = Math.max(0, b.length - 22 - 0xFFFF);
  for(var i = b.length - 22; i >= min; i--){
    if(b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x05 && b[i + 3] === 0x06){
      var clen = b[i + 20] | (b[i + 21] << 8);
      if(i + 22 + clen === b.length) return i;
    }
  }
  return -1;
}
function openZip(input, opts){
  opts = opts || {};
  var inflate = opts.inflateRaw || defaultInflateRaw;
  var b = toBytes(input);
  if(b.length > LIMITS.PACK_BYTES) throw FspkZipError("E_PACK_TOO_LARGE", "整包超过 20MB");
  if(b.length < 22) throw FspkZipError("E_NOT_ZIP", "不是 zip 文件");
  var dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  var eo = findEOCD(b);
  if(eo < 0) throw FspkZipError("E_NOT_ZIP", "找不到 zip 中央目录结尾");
  if(dv.getUint16(eo + 4, true) !== 0 || dv.getUint16(eo + 6, true) !== 0) throw FspkZipError("E_MULTIDISK", "不支持分卷 zip");
  var n = dv.getUint16(eo + 10, true), cdSize = dv.getUint32(eo + 12, true), cdOff = dv.getUint32(eo + 16, true);
  if(n === 0xFFFF || cdOff === 0xFFFFFFFF || cdSize === 0xFFFFFFFF) throw FspkZipError("E_ZIP64", "不支持 zip64");
  if(n !== dv.getUint16(eo + 8, true)) throw FspkZipError("E_CORRUPT", "条目数不一致");
  if(n === 0) throw FspkZipError("E_EMPTY", "空 zip");
  if(n > LIMITS.ENTRIES) throw FspkZipError("E_TOO_MANY", "条目数超过上限");
  var cdEnd = cdOff + cdSize;
  if(cdEnd > eo) throw FspkZipError("E_CORRUPT", "中央目录越界");
  var entries = [], byName = Object.create(null), declTotal = 0, p = cdOff;
  for(var i = 0; i < n; i++){
    if(p + 46 > cdEnd || dv.getUint32(p, true) !== 0x02014b50) throw FspkZipError("E_CORRUPT", "中央目录损坏");
    var flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
    var crc = dv.getUint32(p + 16, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    var nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), kl = dv.getUint16(p + 32, true);
    var diskStart = dv.getUint16(p + 34, true), off = dv.getUint32(p + 42, true);
    if(p + 46 + nl + el + kl > cdEnd) throw FspkZipError("E_CORRUPT", "中央目录越界");
    var name;
    try{ name = utf8().decode(b.subarray(p + 46, p + 46 + nl)); }catch(e){ throw FspkZipError("E_BAD_NAME", "条目名不是合法 UTF-8"); }
    p += 46 + nl + el + kl;
    if(diskStart === 0xFFFF) throw FspkZipError("E_ZIP64", "不支持 zip64");
    if(diskStart !== 0) throw FspkZipError("E_MULTIDISK", "不支持分卷 zip");
    if(flags & 0x0001) throw FspkZipError("E_ENCRYPTED", "不支持加密条目：" + name);
    if(method !== 0 && method !== 8) throw FspkZipError("E_METHOD", "不支持的压缩方法 " + method + "：" + name);
    if(csize === 0xFFFFFFFF || usize === 0xFFFFFFFF || off === 0xFFFFFFFF) throw FspkZipError("E_ZIP64", "不支持 zip64");
    var pe = (name === M.MANIFEST_PATH) ? null : M.pathError(name);
    if(pe) throw FspkZipError("E_BAD_NAME", "条目名非法：" + name + "（" + pe + "）");
    var lk = "$" + name.toLowerCase();
    if(byName[lk]) throw FspkZipError("E_DUP_NAME", "条目名重复：" + name);
    if(usize > LIMITS.FILE_BYTES) throw FspkZipError("E_FILE_TOO_LARGE", "单文件声明超过 8MB：" + name);
    if(method === 0 && csize !== usize) throw FspkZipError("E_CORRUPT", "store 条目大小不一致：" + name);
    declTotal += usize;
    if(declTotal > LIMITS.UNZIPPED_TOTAL) throw FspkZipError("E_TOTAL_TOO_LARGE", "声明解压总量超过 60MB");
    var ent = {name: name, method: method, crc32: crc, csize: csize, usize: usize, offset: off, index: i};
    byName[lk] = ent; entries.push(ent);
  }
  if(p !== cdEnd) throw FspkZipError("E_CORRUPT", "中央目录大小不符");
  var first = entries[0];
  var manifestFirstStored = first.name === M.MANIFEST_PATH && first.method === 0;
  if(opts.requireManifestFirst !== false && !manifestFirstStored)
    throw FspkZipError("E_MANIFEST_FIRST", "manifest.json 必须是第一个条目且不压缩");

  var extracted = 0, inFlight = 0;   /* 全局实时累计 + 在途预留（防并发突破 60MB） */
  async function extractEntry(ent){
    var o = ent.offset;
    if(o + 30 > cdOff || dv.getUint32(o, true) !== 0x04034b50) throw FspkZipError("E_CORRUPT", "本地头损坏：" + ent.name);
    var lflags = dv.getUint16(o + 6, true), lmethod = dv.getUint16(o + 8, true);
    if(lflags & 0x0001) throw FspkZipError("E_ENCRYPTED", "不支持加密条目：" + ent.name);
    if(lmethod !== ent.method) throw FspkZipError("E_CORRUPT", "本地头压缩方式与中央目录不一致：" + ent.name);
    var lnl = dv.getUint16(o + 26, true), lel = dv.getUint16(o + 28, true);
    if(o + 30 + lnl + lel > cdOff) throw FspkZipError("E_CORRUPT", "本地头越界：" + ent.name);
    var lname;
    try{ lname = utf8().decode(b.subarray(o + 30, o + 30 + lnl)); }catch(e){ lname = null; }
    if(lname !== ent.name) throw FspkZipError("E_CORRUPT", "本地头文件名与中央目录不一致：" + ent.name);
    var ds = o + 30 + lnl + lel, de = ds + ent.csize;
    if(de > cdOff) throw FspkZipError("E_CORRUPT", "条目数据越界：" + ent.name);
    var avail = LIMITS.UNZIPPED_TOTAL - extracted - inFlight;
    if(ent.usize > avail) throw FspkZipError("E_TOTAL_TOO_LARGE", "解压总量超过 60MB");
    var body = b.subarray(ds, de), out;
    var room = Math.min(ent.usize, LIMITS.FILE_BYTES, avail);
    inFlight += ent.usize;
    try{
      if(ent.method === 0){
        out = body.slice();
      } else {
        out = toBytes(await inflate(body, room));
      }
    } finally {
      inFlight -= ent.usize;
    }
    /* 二次核对：注入的适配层未必守 maxOut；实际字节必须恰好等于声明 */
    if(out.length > room || out.length > ent.usize) throw FspkZipError("E_SIZE_EXCEEDED", "解压字节超过声明大小：" + ent.name);
    if(out.length !== ent.usize) throw FspkZipError("E_SIZE_MISMATCH", "解压字节与声明不符：" + ent.name);
    if(extracted + out.length > LIMITS.UNZIPPED_TOTAL) throw FspkZipError("E_TOTAL_TOO_LARGE", "解压总量超过 60MB");
    extracted += out.length;
    if(crc32(out) !== ent.crc32) throw FspkZipError("E_CRC", "CRC 校验失败：" + ent.name);
    return out;
  }
  var publicEntries = entries.map(function(e){
    return {name: e.name, method: e.method, crc32: e.crc32, csize: e.csize, usize: e.usize, offset: e.offset, index: e.index};
  });
  return {
    entries: publicEntries,
    manifestFirstStored: manifestFirstStored,
    /* has/extract 一律按 zip 条目名的原大小写精确匹配：避免「has 说有小写、extract 拒」的假阳性。 */
    has: function(name){
      if(typeof name !== "string") return false;
      var e = byName["$" + name.toLowerCase()];
      return !!e && e.name === name;
    },
    extract: function(name){
      if(typeof name !== "string") return Promise.reject(FspkZipError("E_NO_ENTRY", "没有条目"));
      var ent = byName["$" + name.toLowerCase()];
      if(!ent || ent.name !== name) return Promise.reject(FspkZipError("E_NO_ENTRY", "没有条目：" + name));
      return extractEntry(ent);
    },
    extractAll: async function(){
      var map = Object.create(null);
      for(var j = 0; j < entries.length; j++) map[entries[j].name] = await extractEntry(entries[j]);
      return map;
    },
    extractedBytes: function(){ return extracted; }
  };
}
async function readZip(input, opts){
  var z = openZip(input, opts);
  return {entries: z.entries, manifestFirstStored: z.manifestFirstStored, files: await z.extractAll()};
}

var API = {
  crc32: crc32, writeZip: writeZip, openZip: openZip, readZip: readZip,
  defaultDeflateRaw: defaultDeflateRaw, defaultInflateRaw: defaultInflateRaw,
  FspkZipError: FspkZipError
};
if(typeof window !== "undefined") window.FSPK_ZIP = API;
if(typeof module !== "undefined" && module.exports) module.exports = API;
})();
