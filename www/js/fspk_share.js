/* fspk_share.js — 剧本包分享出口（剧本包传播 MVP · M3）
 * 依据：opus-scriptpack-share-20261213.md §3.3 体积预算 / §4.1 入口 / §7.1 M3
 * 双环境：浏览器挂 window.FSPK_SHARE；Node 下 module.exports（测试直接 require）。
 *
 * 原生桥约定（MainActivity.JsBridge，M3 实现）：
 *   fspkPackBegin(fileName, totalBytes) → token | null     开始一次分块写入（cache/shared，totol ≤20MB）
 *   fspkPackWrite(token, base64Chunk)   → boolean          追加一块（单块解码后 ≤ ND_SINGLE_OP_MAX）
 *   fspkPackEnd(token)                  → boolean          核对总字节数、fsync、.part 改名
 *   fspkPackShare(fileName)             → void             content:// + ACTION_SEND(application/zip)
 *   fspkPackAbort(token)                → void             放弃半截包
 *   sharePackFile(fileName, base64)     → void             旧版单次入口（M2 预留），仅小包可用
 *
 * 为什么必须分块：ND_SINGLE_OP_MAX = 5MB 是桥的硬上限（MainActivity），包上限 20MB，
 * 一次性把十几 MB 的 base64 字符串塞过桥会直接顶到上限/OOM。这里按 3MB 明文分块
 * （base64 约 4MB 字符，留在 5MB 闸内），顺序写入，原生端实时累计字节。
 *
 * 文件名清洗（双端各做一遍，纵深防御）：只允许 [A-Za-z0-9._-]；含 /、\、.. 一律拒绝；
 * 自动补 .fusheng.zip 后缀（§8 拍板后缀）。
 */
(function(){
"use strict";

var M = (typeof window !== "undefined" && window.FSPK_MANIFEST) ? window.FSPK_MANIFEST
  : ((typeof require === "function") ? require("./fspk_manifest.js") : null);
if(!M) throw new Error("fspk_share.js 需先加载 fspk_manifest.js");

var ND_SINGLE_OP_MAX = 5 * 1024 * 1024;       /* 与 MainActivity ND_SINGLE_OP_MAX 同步 */
var BRIDGE_CHUNK_BYTES = 3 * 1024 * 1024;     /* base64 约 4MB 字符，稳在 5MB 闸内 */

function err(code, msg){ var e = new Error(msg || code); e.code = code; return e; }

/* 文件名清洗：返回 null 表示拒绝。
 *   - 路径分隔符 / 反斜杠 / ".." 直接拒（不尝试修补，避免歧义）；
 *   - 其余非白名单字符替换为 "_"；
 *   - 缺 .fusheng.zip 后缀时补上；清洗后为空或超长拒。 */
function sanitizeFileName(name){
  if(typeof name !== "string") return null;
  if(!name) return null;
  if(name.indexOf("/") >= 0 || name.indexOf("\\") >= 0 || name.indexOf("..") >= 0) return null;
  var s = name.replace(/[^A-Za-z0-9._-]/g, "_");
  if(!s || s === "." || s === "_") return null;
  if(!/\.fusheng\.zip$/i.test(s)){
    s = s.replace(/\.fusheng$/i, "").replace(/\.zip$/i, "") + M.PACK_EXT;
  }
  if(s.indexOf("..") >= 0 || /^\.fusheng\.zip$/i.test(s)) return null;
  if(s.length > 120) return null;
  return s;
}

/* 包文件名：<id>.fusheng.zip（id 已由 manifest 校验），再走一遍清洗兜底 */
function packFileNameFor(id){
  if(typeof id !== "string" || !id) return null;
  return sanitizeFileName(M.packFileName(id));
}

function isPosInt(n){
  return typeof n === "number" && isFinite(n) && n > 0 && Math.floor(n) === n;
}

/* 分块计划：返回 [{offset, size}]，每块明文 ≤ chunkSize */
function chunkPlan(len, chunkSize){
  var cs = (chunkSize === undefined || chunkSize === null) ? BRIDGE_CHUNK_BYTES : chunkSize;
  if(!isPosInt(len) || !isPosInt(cs)) return [];
  var out = [];
  for(var off = 0; off < len; off += cs) out.push({offset: off, size: Math.min(cs, len - off)});
  return out;
}

function toUint8Array(bytes){
  if(!bytes || typeof bytes !== "object") return null;
  if(typeof Uint8Array !== "undefined" && bytes instanceof Uint8Array) return bytes;
  if(typeof ArrayBuffer !== "undefined"){
    if(bytes instanceof ArrayBuffer || Object.prototype.toString.call(bytes) === "[object ArrayBuffer]")
      return new Uint8Array(bytes);
    if(ArrayBuffer.isView(bytes)){
      if(Object.prototype.toString.call(bytes) === "[object Uint8Array]") return bytes;
      return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }
  }
  return null;
}

function validateBytes(bytes){
  if(bytes === null || bytes === undefined) return {err: err("E_EMPTY_PACK", "剧本包内容为空")};
  var u8 = toUint8Array(bytes);
  if(!u8) return {err: err("E_BAD_BYTES", "剧本包内容须为 Uint8Array / ArrayBuffer")};
  if(!u8.length) return {err: err("E_EMPTY_PACK", "剧本包内容为空")};
  if(u8.length > M.LIMITS.PACK_BYTES) return {err: err("E_PACK_TOO_LARGE", "剧本包超过 20MB 上限")};
  return {u8: u8};
}

function bytesToBase64(bytes){
  var u8 = toUint8Array(bytes);
  if(!u8) throw new TypeError("bytesToBase64 需传入 Uint8Array / ArrayBuffer / ArrayBufferView");
  if(typeof Buffer !== "undefined") return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString("base64");
  var s = "", CH = 0x8000;
  for(var i = 0; i < u8.length; i += CH)
    s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
  return btoa(s);
}

function bridgeHasChunked(b){
  return !!b && typeof b.fspkPackBegin === "function" && typeof b.fspkPackWrite === "function"
    && typeof b.fspkPackEnd === "function" && typeof b.fspkPackShare === "function";
}

function isThenable(v){
  return !!v && (typeof v === "object" || typeof v === "function") && typeof v.then === "function";
}

/* 分块上传 → 分享。任何一步失败都 abort 并 reject（调用方退回浏览器下载）。 */
function chunkedDeliver(bridge, name, bytes, opts){
  opts = (opts && typeof opts === "object") ? opts : {};
  if(!bridgeHasChunked(bridge)) return Promise.reject(err("E_NO_BRIDGE", "原生桥不支持分块分享"));
  var safeName = sanitizeFileName(name);
  if(!safeName) return Promise.reject(err("E_BAD_FILENAME", "文件名非法（只允许 [A-Za-z0-9._-]，不得含路径分隔符/..）"));
  var vb = validateBytes(bytes);
  if(vb.err) return Promise.reject(vb.err);
  var u8 = vb.u8;
  var cs = (opts.chunkSize === undefined || opts.chunkSize === null) ? BRIDGE_CHUNK_BYTES : opts.chunkSize;
  if(!isPosInt(cs) || cs > ND_SINGLE_OP_MAX)
    return Promise.reject(err("E_BAD_CHUNK_SIZE", "分块大小非法（须为 1 ~ 5MB 的正整数）"));
  var plan = chunkPlan(u8.length, cs);
  if(!plan.length) return Promise.reject(err("E_EMPTY_PACK", "剧本包内容为空"));
  var beginRes;
  try{ beginRes = bridge.fspkPackBegin(safeName, u8.length); }
  catch(e){ return Promise.reject(err("E_BRIDGE_BEGIN", "原生桥分块开始失败：" + ((e && e.message) || e))); }
  return Promise.resolve(beginRes).then(
    function(token){
      if(!token) return Promise.reject(err("E_BRIDGE_BEGIN", "原生桥拒绝创建剧本包文件（文件名/大小不合规）"));
      var aborted = false;
      function abort(reason){
        if(!aborted){
          aborted = true;
          try{
            if(typeof bridge.fspkPackAbort === "function"){
              var ar = bridge.fspkPackAbort(token);
              if(isThenable(ar)) Promise.resolve(ar).then(null, function(){ /* ignore */ });
            }
          }catch(e){ /* ignore */ }
        }
        return err("E_BRIDGE_WRITE", "原生桥写入失败：" + reason);
      }
      var i = 0;
      function runChunks(){
        while(i < plan.length){
          var idx = i + 1;
          var p = plan[i++];
          var b64;
          try{ b64 = bytesToBase64(u8.subarray(p.offset, p.offset + p.size)); }
          catch(e){ return Promise.reject(abort((e && e.message) || "encode threw")); }
          var ok;
          try{ ok = bridge.fspkPackWrite(token, b64); }
          catch(e){ return Promise.reject(abort((e && e.message) || "write threw")); }
          if(isThenable(ok)){
            return Promise.resolve(ok).then(
              function(val){
                if(!val) return Promise.reject(abort("第 " + idx + " 块被拒"));
                return runChunks();
              },
              function(e){ return Promise.reject(abort((e && e.message) || "write rejected")); }
            );
          }
          if(!ok) return Promise.reject(abort("第 " + idx + " 块被拒"));
        }
        return Promise.resolve();
      }
      return runChunks().then(function(){
        var endRes;
        try{ endRes = bridge.fspkPackEnd(token); }
        catch(e){ return Promise.reject(abort((e && e.message) || "end threw")); }
        return Promise.resolve(endRes).then(
          function(okEnd){
            if(!okEnd) return Promise.reject(abort("落盘长度核对失败"));
            var shareRes;
            try{ shareRes = bridge.fspkPackShare(safeName); }
            catch(e){ return Promise.reject(err("E_BRIDGE_SHARE", "调起系统分享失败：" + ((e && e.message) || e))); }
            return Promise.resolve(shareRes).then(
              function(){ return {via: "bridge", chunks: plan.length, fileName: safeName, bytes: u8.length}; },
              function(e){ return Promise.reject(err("E_BRIDGE_SHARE", "调起系统分享失败：" + ((e && e.message) || e))); }
            );
          },
          function(e){ return Promise.reject(abort((e && e.message) || "end rejected")); }
        );
      });
    },
    function(e){ return Promise.reject(err("E_BRIDGE_BEGIN", "原生桥分块开始失败：" + ((e && e.message) || e))); }
  );
}

/* 统一出口：有分块 API 走分块；只有旧 sharePackFile 且包 ≤5MB 才单次发；否则 reject。 */
function deliver(bridge, fileName, bytes, opts){
  opts = (opts && typeof opts === "object") ? opts : {};
  var rawName = (opts.fileName !== undefined && opts.fileName !== null && opts.fileName !== "")
    ? opts.fileName : fileName;
  var name;
  try{ name = sanitizeFileName(rawName); }
  catch(e){ return Promise.reject(err("E_BAD_FILENAME", "文件名非法")); }
  if(!name) return Promise.reject(err("E_BAD_FILENAME", "文件名非法（只允许 [A-Za-z0-9._-]，不得含路径分隔符/..）"));
  var vb = validateBytes(bytes);
  if(vb.err) return Promise.reject(vb.err);
  var u8 = vb.u8;
  if(bridgeHasChunked(bridge)) return chunkedDeliver(bridge, name, u8, opts);
  if(bridge && typeof bridge.sharePackFile === "function"){
    if(u8.length > ND_SINGLE_OP_MAX)
      return Promise.reject(err("E_SINGLE_OP_LIMIT",
        "剧本包超过原生桥单次上限（5MB），且当前 App 版本不支持分块分享，请改用浏览器导出"));
    try{
      return Promise.resolve(bridge.sharePackFile(name, bytesToBase64(u8))).then(
        function(){ return {via: "bridge", chunks: 1, fileName: name, bytes: u8.length}; },
        function(e){ return Promise.reject(err("E_BRIDGE_SHARE", "调起系统分享失败：" + ((e && e.message) || e))); }
      );
    }
    catch(e){ return Promise.reject(err("E_BRIDGE_SHARE", "调起系统分享失败：" + ((e && e.message) || e))); }
  }
  return Promise.reject(err("E_NO_BRIDGE", "没有可用的原生分享桥"));
}

var API = {
  ND_SINGLE_OP_MAX: ND_SINGLE_OP_MAX, BRIDGE_CHUNK_BYTES: BRIDGE_CHUNK_BYTES,
  sanitizeFileName: sanitizeFileName, packFileNameFor: packFileNameFor,
  chunkPlan: chunkPlan, bridgeHasChunked: bridgeHasChunked,
  bytesToBase64: bytesToBase64, chunkedDeliver: chunkedDeliver, deliver: deliver
};
if(typeof window !== "undefined") window.FSPK_SHARE = API;
if(typeof module !== "undefined" && module.exports) module.exports = API;
})();
