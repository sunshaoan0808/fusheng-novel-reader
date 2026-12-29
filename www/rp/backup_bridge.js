/* 原生备份桥 JS 封装（B3b，2026-12-13）
 *
 * 真机 Android 壳（MainActivity.JsBridge）提供：
 *   ndBackupWrite(name, base64) -> JSON   {ok,name,size}（冲突时 name 为未覆盖旧文件的实际新名）| {error,message}
 *   ndBackupRead(name)          -> base64 | ""（文件不存在）| {error}
 *   ndBackupList()              -> JSON   [{name,size,mtime}]
 *   ndBackupDelete(name)        -> JSON   {ok,name}
 *   ndBackupExportSAF(name, base64) -> void，结果走 window 事件 "nd-backup-export"
 *   ndBackupImportSAF()             -> void，结果走 window 事件 "nd-backup-import"
 *   DownloadListener 兜不住的下载走 window 事件 "nd-download"(reason=needs_js)
 *
 * 本层只做 Promise 化与字节/文本换算，**不碰 UI、不拼包**（包是 B2，UI 是 B4）：
 *   RP_BACKUP_BRIDGE.write(name, Uint8Array|ArrayBuffer) -> Promise<{ok,name,size}>
 *   RP_BACKUP_BRIDGE.read(name)   -> Promise<Uint8Array|null>（不存在为 null）
 *   RP_BACKUP_BRIDGE.list()       -> Promise<[{name,size,mtime}]>（按 mtime 倒序）
 *   RP_BACKUP_BRIDGE.delete(name) -> Promise<{ok,name}>
 *   RP_BACKUP_BRIDGE.exportSAF(name, bytes[, {timeoutMs}]) -> Promise<{ok,name,uri,size}>
 *   RP_BACKUP_BRIDGE.importSAF([{timeoutMs}]) -> Promise<{name,size,bytes,base64}>
 *
 * 约定/红线：
 *  - 文件名白名单 [A-Za-z0-9._-]、禁 ".."、须字母数字开头、≤128 字符；与 Java 侧同一口径，
 *    **本地先拒**（bad_name），不让非法名进原生层。
 *  - base64 分块（8KB）拼接，避免大备份 String.fromCharCode.apply 爆栈。
 *  - 无桥时所有 API 返回 **reject**（code=no-bridge，文案明确），不静默、不抛同步异常。
 *  - SAF 事件带超时（默认 60s，code=timeout），且导出/导入串行，避免并发事件串号。
 *  - nd-download 的 needs_js 分支：fetch -> 落 files/backups/（write）-> 成功/失败都可见提示。
 *
 * Node 测试见 tests/test_b3_backup_bridge.js（window 可注入假桥）。 */
(function(root, factory){
  var api = factory(root);
  if(root && !root.RP_BACKUP_BRIDGE) root.RP_BACKUP_BRIDGE = api;
  if(typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this), function(root){
"use strict";
var MAX_NAME = 128;
var NAME_RE = /^[A-Za-z0-9._-]+$/;
var B64_CHUNK = 0x2000;          /* 8KB 一块：String.fromCharCode.apply 的安全参数规模 */
var SAF_TIMEOUT_MS = 60000;      /* 系统文件选择器等待上限（需求口径 60s） */
var DL_PREFIX = "dl_";

function makeError(msg, code){
  var e = new Error(msg);
  e.code = code || "backup_bridge";
  e.bridge = true;
  return e;
}
function now(){
  try{ return Date.now(); }catch(e){ return 0; }
}
function A(){
  var a = root && root.Android;
  return a && typeof a === "object" ? a : null;
}
/* 核心四方法缺任一 = 视为无桥；SAF 两方法按需单独检查 */
function ensure(fnName){
  var a = A();
  if(!a || typeof a.ndBackupWrite !== "function" || typeof a.ndBackupRead !== "function"
      || typeof a.ndBackupList !== "function" || typeof a.ndBackupDelete !== "function")
    throw makeError("当前环境没有原生备份桥（需在 Android App 内使用，浏览器预览不可用）", "no-bridge");
  if(fnName && typeof a[fnName] !== "function")
    throw makeError("原生备份桥缺少 " + fnName + " 能力（请升级 App 到含 B3 原生桥的版本）", "no-bridge");
  return a;
}
function hasCore(){
  try{ return !!ensure(); }catch(e){ return false; }
}
function hasSAF(){
  try{ var a = ensure(); return typeof a.ndBackupExportSAF === "function" && typeof a.ndBackupImportSAF === "function"; }
  catch(e){ return false; }
}

/* 文件名白名单：与 Java ndBackupFile 同口径，本地先拒 */
function checkName(name){
  if(typeof name !== "string") throw makeError("文件名必须是字符串", "bad_name");
  var s = name.trim();
  if(!s) throw makeError("文件名不能为空", "bad_name");
  if(s.length > MAX_NAME) throw makeError("文件名过长（上限 " + MAX_NAME + " 字符）", "bad_name");
  if(s.indexOf("..") >= 0) throw makeError("文件名不能包含 ..", "bad_name");
  if(!NAME_RE.test(s)) throw makeError("文件名不合法：只允许 A-Z a-z 0-9 . _ -", "bad_name");
  if(!/^[A-Za-z0-9]/.test(s)) throw makeError("文件名必须以字母或数字开头", "bad_name");
  return s;
}

/* 跨 realm 安全的字节判定（vm/iframe 里 instanceof 不可靠） */
function toBytes(input, what){
  var label = what || "内容";
  if(input && typeof input === "object"){
    var tag = Object.prototype.toString.call(input);
    if(tag === "[object ArrayBuffer]") return new Uint8Array(input);
    if(typeof ArrayBuffer !== "undefined" && typeof ArrayBuffer.isView === "function" && ArrayBuffer.isView(input)){
      return new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength);
    }
  }
  throw makeError(label + "必须是 Uint8Array 或 ArrayBuffer", "bad_arg");
}

function b64EncodeBinary(bin){
  try{
    if(typeof root.btoa === "function") return root.btoa(bin);
    if(typeof btoa === "function") return btoa(bin);
  }catch(e){ throw makeError("base64 编码失败：" + (e && e.message || e), "bad_b64"); }
  throw makeError("当前环境缺少 base64 编码能力", "no-b64");
}
function b64DecodeBinary(text){
  try{
    if(typeof root.atob === "function") return root.atob(text);
    if(typeof atob === "function") return atob(text);
  }catch(e){ throw makeError("base64 解码失败：" + (e && e.message || e), "bad_b64"); }
  throw makeError("当前环境缺少 base64 解码能力", "no-b64");
}
/* Uint8Array -> base64（8KB 分块，大文件不爆栈） */
function bytesToB64(bytes){
  var parts = [], i, n = bytes.length, sub;
  for(i = 0; i < n; i += B64_CHUNK){
    sub = bytes.subarray(i, Math.min(i + B64_CHUNK, n));
    parts.push(String.fromCharCode.apply(null, sub));
  }
  return b64EncodeBinary(parts.join(""));
}
/* base64 -> Uint8Array（分块填充，接受换行/空白） */
function b64ToBytes(b64, what){
  var s = String(b64 == null ? "" : b64).replace(/[\s\r\n]+/g, "");
  var bin = b64DecodeBinary(s);
  var out = new Uint8Array(bin.length), off, end, i;
  for(off = 0; off < bin.length; off += B64_CHUNK){
    end = Math.min(off + B64_CHUNK, bin.length);
    for(i = off; i < end; i++) out[i] = bin.charCodeAt(i) & 0xff;
  }
  return out;
}

/* 原生返回的 JSON：错误统一带 error 码（bad_name/io/forbidden/too_large…） */
function parseBridge(text, what){
  var s = String(text == null ? "" : text);
  if(s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  var obj;
  try{ obj = JSON.parse(s); }
  catch(e){ throw makeError((what || "原生桥") + "返回了无法解析的数据：" + s.slice(0, 80), "bridge"); }
  if(obj && typeof obj === "object" && obj.error){
    throw makeError(obj.message || ("原生桥错误：" + obj.error), String(obj.error));
  }
  return obj;
}

/* ---------- 文件 API ---------- */
function write(name, data){
  return Promise.resolve().then(function(){
    var a = ensure("ndBackupWrite");
    var nm = checkName(name);
    var bytes = toBytes(data, "备份内容");
    var obj = parseBridge(a.ndBackupWrite(nm, bytesToB64(bytes)), "备份写入");
    if(!obj || obj.ok !== true) throw makeError("备份写入未确认成功", "bridge");
    // The native bridge can allocate a different name on collision. Return a
    // name that read/delete will accept, not the original collision target.
    return { ok: true, name: typeof obj.name === "string" ? checkName(obj.name) : nm,
      size: typeof obj.size === "number" ? obj.size : bytes.length };
  });
}
function read(name){
  return Promise.resolve().then(function(){
    var a = ensure("ndBackupRead");
    var nm = checkName(name);
    var res = a.ndBackupRead(nm);
    if(res == null) throw makeError("原生桥未返回数据", "bridge");
    var s = String(res);
    if(s === "") return null;                 /* Java 约定：文件不存在返回 "" */
    if(s.charAt(0) === "{"){                  /* 错误对象（base64 字母表不含 "{"） */
      parseBridge(s, "备份读取");
      throw makeError("备份读取返回了非 base64 内容", "bridge");
    }
    return b64ToBytes(s, "备份文件 " + nm);
  });
}
function list(){
  return Promise.resolve().then(function(){
    var a = ensure("ndBackupList");
    var arr = parseBridge(a.ndBackupList(), "备份列表");
    if(!Array.isArray(arr)) throw makeError("备份列表格式不正确（应为数组）", "bridge");
    var out = [], i, x, nm;
    for(i = 0; i < arr.length; i++){
      x = arr[i];
      if(!x || typeof x.name !== "string") continue;
      try{ nm = checkName(x.name); }catch(e){ continue; }
      out.push({ name: nm, size: typeof x.size === "number" ? x.size : 0,
        mtime: typeof x.mtime === "number" ? x.mtime : 0 });
    }
    out.sort(function(p, q){
      if(q.mtime !== p.mtime) return q.mtime - p.mtime;
      return p.name < q.name ? -1 : (p.name > q.name ? 1 : 0);
    });
    return out;
  });
}
function del(name){
  return Promise.resolve().then(function(){
    var a = ensure("ndBackupDelete");
    var nm = checkName(name);
    var obj = parseBridge(a.ndBackupDelete(nm), "备份删除");
    if(obj && obj.ok === false) throw makeError("备份删除失败", "io");
    return { ok: true, name: obj && typeof obj.name === "string" ? obj.name : nm };
  });
}

/* ---------- SAF 事件 ---------- */
/* 返回 {promise, cancel(err)}：超时/调用失败都能收口，绝不留悬挂监听 */
function eventWaiter(type, timeoutMs){
  var finished = false, timer = null;
  var resolveP, rejectP;
  var promise = new Promise(function(res, rej){ resolveP = res; rejectP = rej; });
  function cleanup(){
    if(finished) return false;
    finished = true;
    if(timer){ try{ clearTimeout(timer); }catch(e){} timer = null; }
    try{ if(root && typeof root.removeEventListener === "function") root.removeEventListener(type, onEvent); }catch(e){}
    return true;
  }
  function onEvent(ev){
    if(!cleanup()) return;
    resolveP(ev ? ev.detail : null);
  }
  function cancel(err){
    if(!cleanup()) return;
    rejectP(err || makeError("文件选择已中止", "cancel"));
  }
  if(!root || typeof root.addEventListener !== "function"){
    cleanup();
    rejectP(makeError("当前环境不支持系统文件选择事件", "no-event"));
    return { promise: promise, cancel: cancel };
  }
  var ms = Number(timeoutMs);
  if(!(ms > 0)) ms = SAF_TIMEOUT_MS;
  try{ root.addEventListener(type, onEvent); }
  catch(e){
    cleanup();
    rejectP(makeError("监听文件选择事件失败：" + (e && e.message || e), "no-event"));
    return { promise: promise, cancel: cancel };
  }
  timer = setTimeout(function(){
    if(!cleanup()) return;
    rejectP(makeError("等待系统文件选择超时（" + Math.round(ms / 1000) + " 秒）", "timeout"));
  }, ms);
  return { promise: promise, cancel: cancel };
}
/* SAF 只能一次一个：并发调用排队，避免两个面板的事件串到同一个 Promise */
var safChain = Promise.resolve();
function serial(task){
  var run = safChain.then(task, task);
  safChain = run.then(function(){}, function(){});
  return run;
}
function eventDetailToResult(detail, fallbackName, what){
  if(!detail || typeof detail !== "object")
    throw makeError(what + "没有返回结果", "bridge");
  if(detail.error)
    throw makeError(detail.message || (what + "失败：" + detail.error), String(detail.error));
  if(detail.ok !== true) throw makeError(what + "未确认成功", "bridge");
  return detail;
}

function exportSAF(name, data, opts){
  return serial(function(){
    return Promise.resolve().then(function(){
      var a = ensure("ndBackupExportSAF");
      var nm = checkName(name);
      var bytes = toBytes(data, "导出内容");
      var b64 = bytesToB64(bytes);
      var w = eventWaiter("nd-backup-export", opts && opts.timeoutMs);
      try{ a.ndBackupExportSAF(nm, b64); }
      catch(e){ w.cancel(makeError("启动系统导出失败：" + (e && e.message || e), "bridge")); }
      return w.promise.then(function(detail){
        var d = eventDetailToResult(detail, nm, "备份导出");
        return { ok: true, name: typeof d.name === "string" ? d.name : nm,
          uri: typeof d.uri === "string" ? d.uri : "",
          size: typeof d.size === "number" ? d.size : bytes.length };
      });
    });
  });
}

function importSAF(opts){
  return serial(function(){
    return Promise.resolve().then(function(){
      var a = ensure("ndBackupImportSAF");
      var w = eventWaiter("nd-backup-import", opts && opts.timeoutMs);
      try{ a.ndBackupImportSAF(); }
      catch(e){ w.cancel(makeError("启动系统导入失败：" + (e && e.message || e), "bridge")); }
      return w.promise.then(function(detail){
        var d = eventDetailToResult(detail, "", "备份导入");
        var b64 = typeof d.base64 === "string" ? d.base64 : "";
        var bytes = b64 ? b64ToBytes(b64, "导入文件") : new Uint8Array(0);
        var nm = typeof d.name === "string" ? d.name : "";
        return { name: nm, size: bytes.length, bytes: bytes, base64: b64 };
      });
    });
  });
}

/* ---------- nd-download needs_js：fetch -> 落盘 -> 可见提示 ---------- */
function notify(text){
  try{ if(typeof root.rpToast === "function"){ root.rpToast(text); return true; } }catch(e){ }
  try{ if(root.RP_WARN && typeof root.RP_WARN.saveFail === "function"){ root.RP_WARN.saveFail(text); return true; } }catch(e){ }
  try{ if(typeof console !== "undefined" && console.warn) console.warn("[backup]", text); }catch(e){ }
  return false;
}
/* 白名单化：非法字符替换为 _，禁 ".."，首字符补齐字母数字 */
function sanitizeName(name, maxLen){
  var cap = Number(maxLen) > 0 ? Math.floor(Number(maxLen)) : MAX_NAME;
  var s = String(name == null ? "" : name).trim();
  s = s.replace(/[^A-Za-z0-9._-]/g, "_");
  s = s.replace(/\.\.+/g, ".");
  s = s.replace(/^[^A-Za-z0-9]+/, "");
  if(!s) s = "download.bin";
  if(s.length > cap){
    var dot = s.lastIndexOf(".");
    var ext = (dot > 0 && s.length - dot <= 16) ? s.slice(dot) : "";
    s = s.slice(0, Math.max(1, cap - ext.length)) + ext;
    s = s.replace(/^[^A-Za-z0-9]+/, "");
    if(!s) s = "download.bin";
  }
  return s;
}
function downloadName(detail){
  var d = detail || {}, base = "";
  if(typeof d.name === "string" && d.name) base = d.name;
  else{
    var u = String(d.url || "").split("#")[0].split("?")[0];
    var seg = u.substring(u.lastIndexOf("/") + 1);
    try{ seg = decodeURIComponent(seg); }catch(e){ }
    base = seg;
  }
  var prefix = DL_PREFIX + now() + "_";
  return prefix + sanitizeName(base, MAX_NAME - prefix.length);
}
function fetchBytes(url){
  return Promise.resolve().then(function(){
    if(typeof root.fetch !== "function")
      throw makeError("当前环境不支持下载文件（缺少 fetch）", "no-fetch");
    return root.fetch(String(url));
  }).then(function(res){
    if(!res) throw makeError("下载失败：没有响应", "fetch");
    if(res.ok === false) throw makeError("下载失败：HTTP " + (res.status || "?"), "fetch");
    if(typeof res.arrayBuffer === "function") return res.arrayBuffer();
    if(typeof res.blob === "function"){
      return res.blob().then(function(blob){
        if(!blob || typeof blob.arrayBuffer !== "function")
          throw makeError("下载失败：无法读取文件字节", "fetch");
        return blob.arrayBuffer();
      });
    }
    throw makeError("下载失败：响应不可读", "fetch");
  }).then(function(buf){ return toBytes(buf, "下载内容"); });
}
/* 返回 Promise：resolve 落盘结果（失败时 resolve null，但提示一定发出去） */
function handleDownload(detail){
  var d = detail || {};
  if(d.reason !== "needs_js" || !d.url) return Promise.resolve(null);
  var nm = downloadName(d);
  return fetchBytes(d.url)
    .then(function(bytes){ return write(nm, bytes); })
    .then(function(r){
      notify("下载已保存：" + r.name + "（" + r.size + " 字节）");
      return r;
    })
    .catch(function(e){
      notify("下载保存失败：" + (e && e.message || e) + "（可在设置-备份中查看）");
      return null;
    });
}
var dlInstalled = false;
function onDownloadEvent(ev){
  var d = ev && ev.detail;
  if(!d || d.reason !== "needs_js") return;
  try{ handleDownload(d); }
  catch(e){ notify("下载保存失败：" + (e && e.message || e)); }
}
function installDownloadHandler(){
  if(dlInstalled) return false;
  if(!root || typeof root.addEventListener !== "function") return false;
  root.addEventListener("nd-download", onDownloadEvent);
  dlInstalled = true;
  return true;
}

var api = {
  TIMEOUT_MS: SAF_TIMEOUT_MS,
  hasBridge: hasCore,
  hasSAF: hasSAF,
  write: write,
  read: read,
  list: list,
  "delete": del,
  exportSAF: exportSAF,
  importSAF: importSAF,
  handleDownload: handleDownload,
  sanitizeName: sanitizeName,
  _checkName: checkName,
  _bytesToB64: bytesToB64,
  _b64ToBytes: b64ToBytes,
  _installDownloadHandler: installDownloadHandler
};
installDownloadHandler();
return api;
});
