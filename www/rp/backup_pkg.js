/* 备份包格式与校验 (B2, 2026-12-13)
 * 审计 §5.2：单一 zip 容器 + manifest.json + 逐文件 SHA-256。
 * 本层只做"字节 <-> 结构"：打包 / 解包 / 校验，**不写存储、不碰 UI、不弹框**
 * （写盘是 B3 原生桥，落域是 B6 恢复；UI 是 B4）。因此校验失败时天然零写入。
 *
 * 包内布局（与审计一致）：
 *   manifest.json          # 元信息：app/kind/schema/appVersion/createdAt/counts/bytes/
 *                          # includes/entries[{path,bytes,sha256}]/manifestDigest
 *   data/<域>.json         # B1 serialize() 的分域文件（id/schema/keys/meta）
 *   blobs/<sha256>.bin     # 二进制（壁纸/CG/上传正文），按内容哈希去重，默认 STORED
 *
 * 压缩：CompressionStream("deflate-raw")；不可用或压缩后反而更大 → STORED 回退。
 *       opts.compress 可取 auto(默认) | deflate(不支持则报错，不静默降级) | stored。
 * 哈希：WebCrypto crypto.subtle.digest("SHA-256")，node 与 WebView 都有；
 *       取不到时明确抛错（code=nocrypto），绝不"校验通过"了事。
 * 版本：schema 整数只增不改语义。读取时 schema > 本层 SCHEMA 直接拒绝（不落任何数据）。
 * Node 测试：无 window 亦可跑（见 tests/test_b2_backup_pkg.js）。 */
var RP_BACKUP_PKG = (function(){
"use strict";
var SCHEMA = 1;
var APP = "fusheng";
var KIND = "backup";
var MANIFEST = "manifest.json";
var SIG_LOC = 0x04034b50, SIG_CEN = 0x02014b50, SIG_EOCD = 0x06054b50;
var FLAG_UTF8 = 0x0800;
var MAX_ENTRY_BYTES = 256 * 1024 * 1024;   /* 单条目解压上限：防 zip 炸弹 */
var MAX_TOTAL_BYTES = 512 * 1024 * 1024;   /* 整包解压上限 */

var CRC_TABLE = (function(){
  var table = [], n, k, c;
  for(n = 0; n < 256; n++){
    c = n;
    for(k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function fail(msg, code){
  var e = new Error(msg);
  e.code = code || "backup_pkg";
  e.pkg = true;   /* 本层自造错误标记：区分底层 zlib/流错误，统一包成可读提示 */
  return e;
}
function limitLabel(n){
  n = Math.max(0, parseInt(n, 10) || 0);
  return n >= 1024 * 1024 ? Math.round(n / 1024 / 1024) + " MB" : n + " 字节";
}
function u16(b, o){ return (b[o] | (b[o + 1] << 8)) >>> 0; }
function u32(b, o){ return ((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0); }
function w16(a, o, v){ a[o] = v & 0xff; a[o + 1] = (v >>> 8) & 0xff; }
function w32(a, o, v){ a[o] = v & 0xff; a[o + 1] = (v >>> 8) & 0xff; a[o + 2] = (v >>> 16) & 0xff; a[o + 3] = (v >>> 24) & 0xff; }
function concatBytes(list){
  var n = 0, i;
  for(i = 0; i < list.length; i++) n += list[i].length;
  var out = new Uint8Array(n), off = 0;
  for(i = 0; i < list.length; i++){ out.set(list[i], off); off += list[i].length; }
  return out;
}
/* 跨 realm 安全：不用 instanceof，按 [object ArrayBuffer]/typed array 结构判定 */
function bytesOf(input){
  if(input == null) return null;
  if(typeof input === "string") return utf8(input);
  var tag = Object.prototype.toString.call(input);
  if(tag === "[object ArrayBuffer]") return new Uint8Array(input);
  if(input && typeof input.byteLength === "number" && input.buffer && typeof input.byteOffset === "number")
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if(input && typeof input.length === "number" && tag === "[object Uint8Array]") return input;
  return null;
}
function toArrayBuffer(bytes){
  var copy = new Uint8Array(bytes.length);   /* 复制一份，规避跨 realm 的 ArrayBuffer 归属问题 */
  copy.set(bytes);
  return copy.buffer;
}
function utf8(s){
  if(typeof TextEncoder === "undefined") throw fail("当前环境不支持 TextEncoder，无法写入备份包文本。", "notencoder");
  return new TextEncoder().encode(String(s == null ? "" : s));
}
function textOf(bytes){
  if(typeof TextDecoder === "undefined") throw fail("当前环境不支持 TextDecoder，无法读取备份包文本。", "notdecoder");
  try{ return new TextDecoder("utf-8").decode(bytes); }
  catch(e){ throw fail("备份包文本不是有效的 UTF-8。", "badencoding"); }
}
function hex(bytes){
  var s = "", i, v;
  for(i = 0; i < bytes.length; i++){ v = bytes[i]; s += (v < 16 ? "0" : "") + v.toString(16); }
  return s;
}
function crc32(b){
  var c = 0xffffffff, i;
  for(i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function cryptoObj(){
  try{ if(typeof crypto !== "undefined" && crypto && crypto.subtle) return crypto; }catch(e){ }
  try{ if(typeof globalThis !== "undefined" && globalThis.crypto && globalThis.crypto.subtle) return globalThis.crypto; }catch(e){ }
  return null;
}
/* 逐文件 SHA-256：取不到 WebCrypto 就明确报错（不静默跳过校验） */
function sha256Hex(bytes){
  var c = cryptoObj(), buf;
  if(!c) return Promise.reject(fail("当前环境不支持 crypto.subtle，无法计算 SHA-256（备份包必须逐文件校验）。", "nocrypto"));
  try{ buf = toArrayBuffer(bytes); }catch(e){ return Promise.reject(fail("SHA-256 输入数据无效：" + (e && e.message || e), "nocrypto")); }
  return c.subtle.digest("SHA-256", buf).then(function(d){
    return hex(new Uint8Array(d));
  }, function(e){
    throw fail("SHA-256 计算失败：" + (e && e.message || e), "nocrypto");
  });
}
function hasCompress(){ return typeof CompressionStream !== "undefined"; }
function hasDecompress(){ return typeof DecompressionStream !== "undefined"; }
function readStream(stream, cap, name){
  var reader = stream.getReader(), chunks = [], total = 0;
  function next(){
    return reader.read().then(function(step){
      if(step.done){
        var out = new Uint8Array(total), off = 0;
        chunks.forEach(function(c){ out.set(c, off); off += c.length; });
        return out;
      }
      total += step.value.length;
      if(cap && total > cap){
        try{ reader.cancel(); }catch(e){ /* ignore */ }
        throw fail("条目解压后超过上限（" + limitLabel(cap) + "）：" + (name || ""), "toolarge");
      }
      chunks.push(step.value);
      return next();
    });
  }
  return next();
}
function deflateRaw(bytes, name){
  if(!hasCompress()) return Promise.reject(fail("当前环境不支持 CompressionStream('deflate-raw')，无法压缩。", "nocompress"));
  var cs;
  try{ cs = new CompressionStream("deflate-raw"); }
  catch(e){ return Promise.reject(fail("当前环境无法创建 deflate 压缩流：" + (e && e.message || e), "nocompress")); }
  try{ return readStream(new Blob([bytes]).stream().pipeThrough(cs), 0, name); }
  catch(e){ return Promise.reject(fail("压缩失败：" + (e && e.message || e) + "：" + (name || ""), "nocompress")); }
}
function inflateRaw(raw, cap, name){
  if(!hasDecompress()) return Promise.reject(fail("当前环境不支持 DecompressionStream('deflate-raw')，无法解压备份包。", "nodecompress"));
  var ds;
  try{ ds = new DecompressionStream("deflate-raw"); }
  catch(e){ return Promise.reject(fail("当前环境无法创建 deflate 解压流：" + (e && e.message || e), "nodecompress")); }
  try{ return readStream(new Blob([raw]).stream().pipeThrough(ds), cap, name); }
  catch(e){ return Promise.reject(fail("解压流创建失败：" + (e && e.message || e) + "：" + (name || ""), "badzip")); }
}
function safePath(p){
  var s = String(p == null ? "" : p).replace(/\\/g, "/"), parts, i, part;
  if(!s || s.charAt(0) === "/") return "";
  parts = s.split("/");
  for(i = 0; i < parts.length; i++){
    part = parts[i];
    if(!part || part === "." || part === "..") return "";
  }
  return parts.join("/");
}
function appVersion(){
  try{ if(typeof window !== "undefined" && window && window.BUILD_INFO) return String(window.BUILD_INFO.commit || window.BUILD_INFO.vcode || ""); }catch(e){ }
  return "";
}
function isoOf(t){ try{ return new Date(t).toISOString(); }catch(e){ return ""; } }
function dosParts(ms){
  var d = new Date(ms);
  if(!d || isNaN(d.getTime())) d = new Date(0);
  var y = d.getFullYear();
  if(y < 1980) y = 1980;
  return {
    time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() & 63) >> 1),
    date: (((y - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31)
  };
}

/* ---------- 写：文件列表 -> zip 字节 ---------- */
function normalizeFiles(collected, opts){
  var src = collected, out = [], seen = {};
  if(Array.isArray(src)) src = { files: src };
  if(!src || typeof src !== "object") throw fail("packBackup: 需要 B1 serialize() 结果或 {files:[...]}。", "badinput");
  var files = Array.isArray(src.files) ? src.files : [];
  if(Array.isArray(opts && opts.extraFiles)) files = files.concat(opts.extraFiles);
  files.forEach(function(f){
    if(!f || f.path == null) throw fail("packBackup: 文件缺少 path。", "badpath");
    var path = safePath(f.path);
    if(!path) throw fail("packBackup: 非法路径（不允许绝对路径/..）：" + f.path, "badpath");
    if(path === MANIFEST) throw fail("packBackup: " + MANIFEST + " 由打包层生成，不允许作为普通文件传入。", "badpath");
    if(seen[path]) throw fail("packBackup: 重复路径：" + path, "dup");
    seen[path] = 1;
    var bytes = f.bytes != null ? bytesOf(f.bytes) : bytesOf(f.text != null ? String(f.text) : "");
    if(!bytes) throw fail("packBackup: 文件内容不是字节或文本：" + path, "badinput");
    out.push({ path: path, bytes: bytes });
  });
  out.sort(function(a, b){ return a.path < b.path ? -1 : 1; });
  return out;
}
function buildZip(list, when){
  var d = dosParts(when), locals = [], central = [], off = 0;
  list.forEach(function(e){
    var nameBytes = utf8(e.path);
    var data = e.method === 8 ? e.compressed : e.bytes;
    var head = new Uint8Array(30 + nameBytes.length);
    w32(head, 0, SIG_LOC); w16(head, 4, 20); w16(head, 6, FLAG_UTF8); w16(head, 8, e.method);
    w16(head, 10, d.time); w16(head, 12, d.date);
    w32(head, 14, e.crc); w32(head, 18, data.length); w32(head, 22, e.bytes.length);
    w16(head, 26, nameBytes.length); w16(head, 28, 0);
    head.set(nameBytes, 30);
    locals.push(head); locals.push(data);
    var cen = new Uint8Array(46 + nameBytes.length);
    w32(cen, 0, SIG_CEN); w16(cen, 4, 20); w16(cen, 6, 20); w16(cen, 8, FLAG_UTF8); w16(cen, 10, e.method);
    w16(cen, 12, d.time); w16(cen, 14, d.date);
    w32(cen, 16, e.crc); w32(cen, 20, data.length); w32(cen, 24, e.bytes.length);
    w16(cen, 28, nameBytes.length); w16(cen, 30, 0); w16(cen, 32, 0);
    w16(cen, 34, 0); w16(cen, 36, 0); w32(cen, 38, 0); w32(cen, 42, off);
    cen.set(nameBytes, 46);
    central.push(cen);
    off += head.length + data.length;
  });
  var cd = concatBytes(central);
  var eocd = new Uint8Array(22);
  w32(eocd, 0, SIG_EOCD); w16(eocd, 4, 0); w16(eocd, 6, 0);
  w16(eocd, 8, list.length); w16(eocd, 10, list.length);
  w32(eocd, 12, cd.length); w32(eocd, 16, off); w16(eocd, 20, 0);
  return concatBytes(locals.concat([cd, eocd]));
}
/* manifest 的摘要口径：entries 按 path 排序后 "path\nbytes\nsha256" 逐行拼接再算一次哈希。
 * manifest 自身不写自身哈希（否则自指）。 */
function digestInput(entries){
  return entries.slice().sort(function(a, b){ return a.path < b.path ? -1 : 1; })
    .map(function(e){ return e.path + "\n" + e.bytes + "\n" + e.sha256; }).join("\n") + "\n";
}
function sumBytes(entries, pred){
  var n = 0;
  entries.forEach(function(e){ if(!pred || pred(e.path)) n += e.bytes; });
  return n;
}

function packBackup(collected, opts){
  opts = opts || {};
  return Promise.resolve().then(function(){
    var files = normalizeFiles(collected, opts);
    if(!files.length) throw fail("没有可打包的数据：备份包至少需要一个文件。", "empty");
    var mode = opts.compress || "auto";
    if(mode !== "auto" && mode !== "deflate" && mode !== "stored")
      throw fail("packBackup: 未知 compress 选项：" + mode + "（auto|deflate|stored）", "badopt");
    if(mode === "deflate" && !hasCompress())
      throw fail("当前环境不支持 CompressionStream('deflate-raw')，无法按 deflate 打包（可改用 stored）。", "nocompress");
    var jobs = files.map(function(f){
      var e = { path: f.path, bytes: f.bytes, method: 0, crc: crc32(f.bytes) };
      return sha256Hex(f.bytes).then(function(h){
        e.sha256 = h;
        if(mode === "stored" || /^blobs\//.test(e.path)) return e;   /* 二进制已压缩：恒 STORED */
        return deflateRaw(f.bytes, e.path).then(function(c){
          if(!c || !c.length || c.length >= f.bytes.length) return e;   /* 压不小就 STORED */
          e.method = 8; e.compressed = c;
          return e;
        }, function(err){
          if(mode === "deflate") throw err;   /* 显式要求 deflate 时不静默回退 */
          return e;                           /* auto：STORD 回退 */
        });
      });
    });
    return Promise.all(jobs).then(function(list){
      var entries = list.map(function(e){ return { path: e.path, bytes: e.bytes.length, sha256: e.sha256 }; });
      return sha256Hex(utf8(digestInput(entries))).then(function(md){
        var now = opts.now != null ? opts.now : Date.now();
        var deflated = 0;
        list.forEach(function(e){ if(e.method === 8) deflated++; });
        var src = opts.includes || (collected && collected.includes) || {};
        var manifest = {
          app: APP, kind: KIND, schema: SCHEMA,
          appVersion: String(opts.appVersion != null ? opts.appVersion : (collected && collected.appVersion) || appVersion()),
          createdAt: String(opts.createdAt != null ? opts.createdAt : (collected && collected.createdAt) || isoOf(now)),
          device: opts.device && typeof opts.device === "object" ? { model: String(opts.device.model || ""), webview: String(opts.device.webview || "") } : { model: "", webview: "" },
          counts: (opts.counts && typeof opts.counts === "object") ? opts.counts : ((collected && collected.counts) || {}),
          bytes: {
            total: sumBytes(entries),
            data: sumBytes(entries, function(p){ return p.indexOf("data/") === 0; }),
            blobs: sumBytes(entries, function(p){ return p.indexOf("blobs/") === 0; })
          },
          includes: {
            apiKeys: !!(src.apiKeys), privateMemory: !!(src.privateMemory), uploads: !!(src.uploads)
          },
          entries: entries,
          manifestDigest: md,
          base: opts.base != null ? opts.base : null,
          zip: { deflated: deflated, stored: entries.length - deflated }
        };
        var manifestBytes = utf8(JSON.stringify(manifest));
        var all = [{ path: MANIFEST, bytes: manifestBytes, method: 0, crc: crc32(manifestBytes) }].concat(list);
        var out = buildZip(all, now);
        if(opts.asBlob) return new Blob([out], { type: "application/zip" });
        return out;
      });
    });
  });
}

/* ---------- 读：zip 字节 -> 条目（中央目录优先；损坏时退回逐本地头扫描） ---------- */
function findEocd(b){
  var min = Math.max(0, b.length - 22 - 65535), i;
  for(i = b.length - 22; i >= min; i--){
    if(u32(b, i) === SIG_EOCD && i + 22 + u16(b, i + 20) <= b.length) return i;
  }
  return -1;
}
function parseCentral(b, eocd){
  var total = u16(b, eocd + 10), cdSize = u32(b, eocd + 12), cdOff = u32(b, eocd + 16);
  if(total === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff)
    throw fail("暂不支持 ZIP64 格式的备份包。", "zip64");
  if(cdOff + cdSize > b.length)
    throw fail("备份包中央目录被截断（声明到 " + (cdOff + cdSize) + "，实际 " + b.length + " 字节）。", "truncated");
  var off = cdOff, out = {}, i, rec;
  for(i = 0; i < total; i++){
    if(off + 46 > b.length || u32(b, off) !== SIG_CEN)
      throw fail("备份包的 zip 中央目录损坏（第 " + (i + 1) + "/" + total + " 条）。", "badzip");
    var nlen = u16(b, off + 28), elen = u16(b, off + 30), clen = u16(b, off + 32);
    if(off + 46 + nlen > b.length) throw fail("备份包的 zip 文件名损坏。", "badzip");
    var name = textOf(b.subarray(off + 46, off + 46 + nlen));
    var loff = u32(b, off + 42);
    rec = {
      name: name, flags: u16(b, off + 8), method: u16(b, off + 10), crc: u32(b, off + 16),
      csize: u32(b, off + 20), usize: u32(b, off + 24), offset: loff, dataOffset: -1
    };
    if(name && name.charAt(name.length - 1) !== "/"){
      if(out[name]) throw fail("备份包的 zip 有重复条目：" + name, "badzip");
      out[name] = rec;
    }
    off += 46 + nlen + elen + clen;
  }
  return out;
}
function scanLocal(b){
  var off = 0, out = {}, guard = 0;
  while(off + 30 <= b.length && u32(b, off) === SIG_LOC){
    if(++guard > 20000) throw fail("备份包的 zip 条目数异常（超过 20000），已中止。", "badzip");
    var nlen = u16(b, off + 26), elen = u16(b, off + 28), start = off + 30 + nlen + elen;
    if(start > b.length) throw fail("备份包的 zip 本地头损坏。", "badzip");
    var name = textOf(b.subarray(off + 30, off + 30 + nlen));
    var csize = u32(b, off + 18);
    if(start + csize > b.length) throw fail("备份包条目数据被截断：" + name, "truncated");
    if(name && name.charAt(name.length - 1) !== "/"){
      if(out[name]) throw fail("备份包的 zip 有重复条目：" + name, "badzip");
      out[name] = {
        name: name, flags: u16(b, off + 6), method: u16(b, off + 8), crc: u32(b, off + 14),
        csize: csize, usize: u32(b, off + 22), offset: off, dataOffset: start
      };
    }
    off = start + csize;
  }
  return out;
}
function readZip(input){
  var b = bytesOf(input);
  if(!b || !b.length) throw fail("备份包为空：没有可读取的 zip 数据。", "empty");
  if(b.length < 22) throw fail("备份包不是有效 zip（长度 " + b.length + " 字节，小于最小 zip 结构）。", "truncated");
  var eocd = findEocd(b), entries = null;
  if(eocd >= 0){
    try{ entries = parseCentral(b, eocd); }
    catch(err){
      try{ entries = scanLocal(b); }catch(e2){ throw err; }   /* 中央目录坏了就退回本地头 */
    }
  }
  if(!entries || !Object.keys(entries).length){
    entries = scanLocal(b);
    if(!Object.keys(entries).length) throw fail("备份包不是有效 zip（找不到任何条目）。", "badzip");
  }
  Object.keys(entries).forEach(function(n){
    var e = entries[n];
    if(e.dataOffset < 0){
      if(e.offset + 30 > b.length || u32(b, e.offset) !== SIG_LOC)
        throw fail("备份包条目偏移损坏：" + n, "badzip");
      e.dataOffset = e.offset + 30 + u16(b, e.offset + 26) + u16(b, e.offset + 28);
    }
  });
  return { bytes: b, entries: entries };
}
function limitsOf(opts){
  opts = opts || {};
  var per = parseInt(opts.maxEntryBytes, 10) > 0 ? parseInt(opts.maxEntryBytes, 10) : MAX_ENTRY_BYTES;
  var total = parseInt(opts.maxTotalBytes, 10) > 0 ? parseInt(opts.maxTotalBytes, 10) : MAX_TOTAL_BYTES;
  return { maxEntry: per, maxTotal: total };
}
function checkEntry(buf, rec, limits){
  if(buf.length !== rec.usize)
    throw fail("备份包条目解压后大小不符（声明 " + rec.usize + "，实际 " + buf.length + "）：" + rec.name, "size");
  if(buf.length > limits.maxEntry)
    throw fail("备份包条目过大（超过 " + limitLabel(limits.maxEntry) + "）：" + rec.name, "toolarge");
  if(crc32(buf) !== rec.crc)
    throw fail("备份包条目 CRC 校验失败（文件损坏或被篡改）：" + rec.name, "crc");
  return buf;
}
function extractEntry(rec, b, limits){
  return Promise.resolve().then(function(){
    if(rec.flags & 0x1) throw fail("备份包条目带加密标记，本版本不支持：" + rec.name, "encrypted");
    if(rec.flags & 0x8) throw fail("备份包条目使用了数据描述符（flags&8），本版本不支持：" + rec.name, "badzip");
    if(rec.usize > limits.maxEntry)
      throw fail("备份包条目声明大小超过上限（" + limitLabel(limits.maxEntry) + "）：" + rec.name, "toolarge");
    if(rec.dataOffset + rec.csize > b.length)
      throw fail("备份包条目数据被截断：" + rec.name, "truncated");
    var raw = b.subarray(rec.dataOffset, rec.dataOffset + rec.csize);
    if(rec.method === 0) return checkEntry(raw, rec, limits);
    if(rec.method !== 8) throw fail("备份包使用了不支持的压缩方式（method " + rec.method + "）：" + rec.name, "method");
    return inflateRaw(raw, limits.maxEntry, rec.name).then(function(buf){ return checkEntry(buf, rec, limits); },
      function(err){
        if(err && err.pkg) throw err;
        throw fail("备份包解压失败（文件可能损坏或被篡改）：" + rec.name
          + "（" + (err && err.message || err) + "）", "badzip");
      });
  });
}
function loadEntries(zip, opts){
  var limits = limitsOf(opts), names = Object.keys(zip.entries).sort(), out = {}, total = 0;
  return names.reduce(function(p, name){
    return p.then(function(){
      return extractEntry(zip.entries[name], zip.bytes, limits).then(function(buf){
        total += buf.length;
        if(total > limits.maxTotal)
          throw fail("备份包解压后总大小超过上限（" + limitLabel(limits.maxTotal) + "）。", "toolarge");
        out[name] = buf;
      });
    });
  }, Promise.resolve()).then(function(){ return out; });
}

/* ---------- 校验 ---------- */
function parseManifest(bytes){
  var txt = textOf(bytes), m;
  try{ m = JSON.parse(txt); }
  catch(e){ throw fail("manifest.json 不是有效 JSON（包可能被截断或篡改）：" + (e && e.message || e), "manifest"); }
  if(!m || typeof m !== "object" || Array.isArray(m)) throw fail("manifest.json 结构不正确（应为对象）。", "manifest");
  return m;
}
function checkManifest(m){
  if(String(m.app) !== APP || String(m.kind) !== KIND)
    throw fail("不是浮生备份包（app=" + m.app + ", kind=" + m.kind + "）。", "manifest");
  var s = m.schema;
  if(typeof s !== "number" || !isFinite(s) || s !== Math.floor(s) || s < 1)
    throw fail("备份包 schema 非法：" + s, "schema");
  if(s > SCHEMA)
    throw fail("备份包 schema " + s + " 高于本版本支持的 " + SCHEMA + "，请先升级 App 再恢复。", "schema");
  if(s < SCHEMA)
    throw fail("备份包 schema " + s + " 低于本版本支持的 " + SCHEMA + "（缺少迁移器）。", "schema");
  if(!Array.isArray(m.entries)) throw fail("manifest.json 缺少 entries 数组。", "manifest");
  var seen = {}, i, e;
  for(i = 0; i < m.entries.length; i++){
    e = m.entries[i];
    if(!e || typeof e !== "object") throw fail("manifest.entries 第 " + (i + 1) + " 项结构不正确。", "manifest");
    var p = safePath(e.path);
    if(!p) throw fail("manifest.entries 含非法路径：" + e.path, "manifest");
    if(p === MANIFEST) throw fail("manifest.entries 不允许包含 " + MANIFEST + " 自身。", "manifest");
    if(seen[p]) throw fail("manifest.entries 含重复路径：" + p, "manifest");
    seen[p] = 1;
    if(typeof e.bytes !== "number" || !isFinite(e.bytes) || e.bytes < 0)
      throw fail("manifest.entries[" + p + "].bytes 非法。", "manifest");
    if(typeof e.sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(e.sha256))
      throw fail("manifest.entries[" + p + "].sha256 非法。", "manifest");
  }
  if(typeof m.manifestDigest !== "string" || !/^[0-9a-f]{64}$/i.test(m.manifestDigest))
    throw fail("manifest.manifestDigest 缺失或格式非法。", "manifest");
  return m;
}
/* 完整读取 + 全量校验。返回内部结构（含每文件字节，供 unpack 复用，避免二次解压）。
 * 校验任一失败即 reject；本层不写任何存储，也不调用任何写入回调。 */
function verified(input, opts){
  return Promise.resolve().then(function(){
    var zip = readZip(input);
    return loadEntries(zip, opts).then(function(files){
      if(!files[MANIFEST]) throw fail("备份包缺少 manifest.json。", "manifest");
      var m = checkManifest(parseManifest(files[MANIFEST]));
      var declared = {}, jobs = m.entries.map(function(e){
        declared[e.path] = 1;
        var buf = files[e.path];
        if(!buf) throw fail("备份包缺少 manifest 声明的文件：" + e.path, "missing");
        if(buf.length !== e.bytes)
          throw fail("文件字节数与 manifest 不符：" + e.path + "（声明 " + e.bytes + "，实际 " + buf.length + "）。", "size");
        return sha256Hex(buf).then(function(h){
          if(h.toLowerCase() !== e.sha256.toLowerCase())
            throw fail("文件哈希与 manifest 不符（文件被篡改）：" + e.path, "sha");
        });
      });
      return Promise.all(jobs).then(function(){
        return sha256Hex(utf8(digestInput(m.entries))).then(function(dg){
          if(dg.toLowerCase() !== m.manifestDigest.toLowerCase())
            throw fail("manifestDigest 不符（manifest 被篡改或损坏）。", "digest");
          var total = sumBytes(m.entries);
          if(m.bytes && typeof m.bytes.total === "number" && m.bytes.total !== total)
            throw fail("manifest.bytes.total 与条目总字节不符（声明 " + m.bytes.total + "，实际 " + total + "）。", "bytes");
          var extra = Object.keys(files).filter(function(n){ return n !== MANIFEST && !declared[n]; }).sort();
          var deflated = 0, stored = 0;
          m.entries.forEach(function(e){ if(zip.entries[e.path].method === 8) deflated++; else stored++; });
          return {
            ok: true, manifest: m, schema: m.schema, includes: m.includes || {},
            counts: m.counts || {}, zip: { deflated: deflated, stored: stored },
            entries: m.entries.map(function(e){
              return { path: e.path, bytes: e.bytes, sha256: e.sha256, method: zip.entries[e.path].method };
            }),
            extra: extra, files: files
          };
        });
      });
    });
  });
}
/* 对外校验 API：只回摘要，不回文件内容。任一不符抛错（code 见 fail 调用处）。 */
function verifyBackup(input, opts){
  return verified(input, opts).then(function(v){
    return { ok: true, schema: v.schema, manifest: v.manifest, counts: v.counts,
      includes: v.includes, entries: v.entries, extra: v.extra, zip: v.zip };
  });
}
/* 解包：data/<域>.json -> domains（B6 落域用），blobs/* -> blobs，其余 -> raw。
 * 返回结构与 B1 collect() 对齐：{manifest, schema, domains:{id:{id,keys,meta,count}}, blobs, counts, includes}。 */
function unpackBackup(input, opts){
  return verified(input, opts).then(function(v){
    var domains = {}, blobs = {}, raw = [];
    v.entries.forEach(function(e){
      var buf = v.files[e.path];
      if(/^data\/[A-Za-z0-9_.-]+\.json$/.test(e.path)){
        var obj;
        try{ obj = JSON.parse(textOf(buf)); }
        catch(err){ throw fail("备份包内 " + e.path + " 不是有效 JSON：" + (err && err.message || err), "json"); }
        if(!obj || typeof obj !== "object" || !obj.keys || typeof obj.keys !== "object" || Array.isArray(obj.keys))
          throw fail("备份包内 " + e.path + " 结构不正确（缺 keys 对象）。", "json");
        var id = String(obj.id || e.path.replace(/^data\//, "").replace(/\.json$/, ""));
        domains[id] = { id: id, keys: obj.keys, meta: obj.meta || null, count: Object.keys(obj.keys).length };
      }else if(/^blobs\//.test(e.path)){
        blobs[e.path] = buf;
      }else{
        raw.push(e.path);
      }
    });
    return { manifest: v.manifest, schema: v.schema, domains: domains, blobs: blobs,
      files: v.entries.map(function(e){ return e.path; }), extra: v.extra, raw: raw,
      counts: v.counts, includes: v.includes };
  });
}
return { SCHEMA: SCHEMA, MANIFEST: MANIFEST, APP: APP, KIND: KIND,
  packBackup: packBackup, unpackBackup: unpackBackup, verifyBackup: verifyBackup };
})();
if(typeof window !== "undefined" && window && !window.RP_BACKUP_PKG) window.RP_BACKUP_PKG = RP_BACKUP_PKG;
if(typeof module !== "undefined" && module.exports) module.exports = RP_BACKUP_PKG;
