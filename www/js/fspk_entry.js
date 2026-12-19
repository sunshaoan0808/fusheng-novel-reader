/* fspk_entry.js — 剧本包导入入口（剧本包传播 MVP · M5）
 * 依据：opus-scriptpack-share-20261213.md §4.1 三个入口 / §7.1 M5
 * 双环境：浏览器挂 window.FSPK_ENTRY；Node 下 module.exports（pending 拉取单测直接 require）。
 *
 * 两个入口：
 *   ①书库页「导入剧本包」按钮 + <input type=file accept=".fusheng,.fusheng.zip,.zip">。
 *     选文件走 WebView 的 onShowFileChooser（MainActivity 已实现），JS 只需读 bytes。
 *   ②系统「用浮生打开」（VIEW/SEND intent）：原生把 content:// 读进内存，JS 用
 *     fspkPendingInfo/fspkPendingChunk/fspkPendingClear 拉取式分块取走——避免大字符串
 *     一次过桥（单次桥上限 5MB），也避免冷启动时 push 丢事件。
 * 两条路径最终都走同一个 FSPK_IMPORT.parsePack →（M6）预览卡。
 * 不信任后缀/文件名：只按魔数解析（parsePack 内部判定）。
 */
(function(){
"use strict";

var M = (typeof window !== "undefined" && window.FSPK_MANIFEST) ? window.FSPK_MANIFEST
  : ((typeof require === "function") ? require("./fspk_manifest.js") : null);
var I = (typeof window !== "undefined" && window.FSPK_IMPORT) ? window.FSPK_IMPORT
  : ((typeof require === "function") ? require("./fspk_import.js") : null);
if(!M || !I) throw new Error("fspk_entry.js 需先加载 fspk_manifest.js / fspk_import.js");

var LIMITS = M.LIMITS;
var PENDING_CHUNK = 768 * 1024;   /* 与 MainActivity.fspkPendingChunk 的块大小同步 */

function err(code, msg){ var e = new Error(msg || code); e.code = code; return e; }

function base64ToBytes(b64){
  if(b64 === null || b64 === undefined || b64 === "") return new Uint8Array(0);
  if(typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(String(b64), "base64"));
  var s = String(b64).replace(/[^A-Za-z0-9+/=]/g, "");
  var bin = (typeof atob === "function") ? atob(s) : "";
  var out = new Uint8Array(bin.length);
  for(var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function concatBytes(chunks, total){
  var out = new Uint8Array(total), p = 0;
  chunks.forEach(function(c){ out.set(c, p); p += c.length; });
  return out;
}

/* 拉取原生暂存的外部剧本包。
 * bridge 需实现 fspkPendingInfo / fspkPendingChunk / fspkPendingClear（见 MainActivity）。
 * 返回 Promise<{name, bytes} | null>；任何长度/接口异常都 reject，并清掉原生暂存。 */
function pullPendingPack(bridge){
  if(!bridge || typeof bridge.fspkPendingInfo !== "function") return Promise.resolve(null);
  function clear(){ try{ if(typeof bridge.fspkPendingClear === "function") bridge.fspkPendingClear(); }catch(ignore){ /* ignore */ } }
  var infoStr;
  try{ infoStr = bridge.fspkPendingInfo(); }
  catch(e){ clear(); return Promise.reject(err("E_PENDING_INFO", "读取待导入包信息失败：" + (e && e.message || e))); }
  if(!infoStr) return Promise.resolve(null);
  var info;
  try{ info = JSON.parse(infoStr); }
  catch(e){ clear(); return Promise.reject(err("E_PENDING_INFO", "待导入包信息格式错误")); }
  if(!info || typeof info !== "object" || Array.isArray(info)){
    clear();
    return Promise.reject(err("E_PENDING_INFO", "待导入包信息格式错误"));
  }
  if(info.error){
    clear();
    var msg = info.error === "too_large"
      ? "剧本包超过 20MB 上限，已拒绝导入"
      : (info.error === "empty" ? "剧本包内容为空" : "读取外部剧本包失败");
    return Promise.reject(err("E_PENDING_" + String(info.error).toUpperCase(), msg));
  }
  var size = info.size;
  if(typeof size !== "number" || !isFinite(size) || Math.floor(size) !== size || size <= 0 || size > LIMITS.PACK_BYTES){
    clear();
    return Promise.reject(err("E_PENDING_SIZE", "待导入包大小异常"));
  }
  var chunks = [], got = 0, seq = 0;
  for(;;){
    var b64;
    try{ b64 = bridge.fspkPendingChunk(seq++); }
    catch(e){ clear(); return Promise.reject(err("E_PENDING_CHUNK", "读取剧本包分块失败：" + (e && e.message || e))); }
    if(b64 === null || b64 === undefined || b64 === "") break;
    if(typeof b64 !== "string"){ clear(); return Promise.reject(err("E_PENDING_CHUNK", "剧本包分块格式错误")); }
    var part;
    try{ part = base64ToBytes(b64); }
    catch(e){ clear(); return Promise.reject(err("E_PENDING_CHUNK", "剧本包分块解码失败：" + (e && e.message || e))); }
    if(!part || part.length === 0){ clear(); return Promise.reject(err("E_PENDING_CHUNK", "剧本包分块解码为空")); }
    got += part.length;
    if(got > size){ clear(); return Promise.reject(err("E_PENDING_SIZE", "剧本包分块累计超过声明大小")); }
    chunks.push(part);
  }
  clear();
  if(got !== size) return Promise.reject(err("E_PENDING_SIZE", "剧本包分块长度与声明不符（" + got + "/" + size + "）"));
  return Promise.resolve({ name: String((info && info.name) || "pack"), bytes: concatBytes(chunks, got) });
}

var importSeq = 0;

function showToast(msg){
  var fn = (typeof toast === "function") ? toast
    : (typeof window !== "undefined" && typeof window.toast === "function" ? window.toast : null);
  if(fn){ fn(msg); return true; }
  return false;
}

/* 统一导入流程：bytes → parsePack → 预览卡。 */
function importBytesWithSeq(bytes, meta, seq){
  meta = meta || {};
  var mySeq = (typeof seq === "number") ? seq : ++importSeq;
  return I.parsePack(bytes, {}).then(function(res){
    res.fileName = meta.fileName || meta.name || "";
    if(mySeq !== importSeq) return res;
    var show = (typeof showFspkPreview === "function") ? showFspkPreview
      : (typeof window !== "undefined" ? window.showFspkPreview : null);
    if(typeof show === "function") return show(res, meta);
    /* M5 阶段预览卡尚未接入时的兜底（M6 会覆盖这条路径）：只提示，不落盘。 */
    showToast("已解析剧本包：" + res.manifest.title + "（预览卡待接入）");
    return res;
  });
}
function importBytes(bytes, meta){
  return importBytesWithSeq(bytes, meta);
}

function toUint8Array(ab){
  if(!ab) return null;
  if(ab instanceof Uint8Array) return ab;
  if(typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView && ArrayBuffer.isView(ab))
    return new Uint8Array(ab.buffer, ab.byteOffset, ab.byteLength);
  if(typeof ab === "object" && typeof ab.byteLength === "number"
     && Object.prototype.toString.call(ab) === "[object ArrayBuffer]")
    return new Uint8Array(ab);
  return null;
}

function readFileBuffer(file){
  if(typeof file.arrayBuffer === "function"){
    try{ return Promise.resolve(file.arrayBuffer()); }
    catch(e){ return Promise.reject(e); }
  }
  if(typeof FileReader === "function"){
    return new Promise(function(resolve, reject){
      try{
        var fr = new FileReader();
        fr.onload = function(){ resolve(fr.result); };
        fr.onerror = function(){ reject(err("E_READ_FILE", "读取所选文件失败")); };
        fr.onabort = function(){ reject(err("E_READ_FILE", "读取所选文件已取消")); };
        fr.readAsArrayBuffer(file);
      }catch(e){
        reject(err("E_READ_FILE", "读取所选文件失败：" + (e && e.message || e)));
      }
    });
  }
  return Promise.reject(err("E_READ_FILE", "当前环境无法读取所选文件"));
}

/* 文件选择入口：大小先闸，再读 bytes（不落盘）。 */
function importFileWithSeq(file, seq){
  if(!file) return Promise.reject(err("E_NO_FILE", "没有选择文件"));
  var mySeq = (typeof seq === "number") ? seq : ++importSeq;
  if(typeof file.size === "number" && file.size > LIMITS.PACK_BYTES)
    return Promise.reject(err("E_PACK_TOO_LARGE", "剧本包超过 20MB 上限"));
  return readFileBuffer(file).then(function(ab){
    var bytes = toUint8Array(ab);
    if(!bytes) throw err("E_READ_FILE", "读取所选文件结果无效");
    if(bytes.byteLength > LIMITS.PACK_BYTES) throw err("E_PACK_TOO_LARGE", "剧本包超过 20MB 上限");
    return importBytesWithSeq(bytes, { fileName: file.name }, mySeq);
  });
}
function importFile(file){
  return importFileWithSeq(file);
}

/* 书库页入口条（由 app_shelf.js 在渲染书架时拼接，与 uploadShelfHTML 同位置）。
 * 只挂 data-*，点击/切换走 installImportDelegation 的委托，不拼 onclick。 */
function importBarHTML(){
  return `<div class="fspk-importbar">`
    + `<button type="button" class="btn" data-fspk-import="pick">📥 导入剧本包</button>`
    + `<span class="fspk-importhint">.fusheng.zip 或 .zip；只读解析，确认前不落盘</span>`
    + `<input type="file" id="fspk_file" accept=".fusheng,.fusheng.zip,.zip" style="display:none" data-fspk-import="input">`
    + `</div>`;
}

function reportError(e){
  var msg = "导入失败：" + (e && e.message || e);
  if(!showToast(msg) && typeof console !== "undefined") console.warn("[fspk] " + msg);
}

function pf6FspkPending(doc){
  if(!doc || !doc.__pf6FspkBound) return false;
  var lazy = (typeof window !== "undefined") ? window.RP_LAZY : null;
  return !!(lazy && typeof lazy.groupReady === "function" && !lazy.groupReady("fspk"));
}

function installImportDelegation(doc){
  doc = doc || (typeof document !== "undefined" ? document : null);
  if(!doc || doc.__fspkImportBound || typeof doc.addEventListener !== "function") return false;
  function onClick(e){
    if(!e || pf6FspkPending(doc)) return;
    var el = e.target;
    while(el && el !== doc){
      if(el.getAttribute && el.getAttribute("data-fspk-import") === "pick"){
        if(typeof e.preventDefault === "function") e.preventDefault();
        if(typeof e.stopPropagation === "function") e.stopPropagation();
        var inp = (typeof doc.getElementById === "function") ? doc.getElementById("fspk_file") : null;
        if(inp && typeof inp.click === "function") inp.click();
        return;
      }
      el = el.parentNode;
    }
  }
  function onChange(e){
    if(!e || pf6FspkPending(doc)) return;
    var el = e.target;
    if(!el || !el.id || el.id !== "fspk_file") return;
    var file = el.files && el.files[0];
    try{ el.value = ""; }catch(ignore){ /* 允许再次选同一个文件 */ }
    if(!file) return;
    var mySeq = ++importSeq;
    importFileWithSeq(file, mySeq).catch(function(errObj){
      if(mySeq === importSeq) reportError(errObj);
    });
  }
  doc.addEventListener("click", onClick, true);
  try{
    doc.addEventListener("change", onChange, true);
  }catch(e){
    try{ if(typeof doc.removeEventListener === "function") doc.removeEventListener("click", onClick, true); }catch(ignore){ /* ignore */ }
    throw e;
  }
  doc.__fspkImportBound = true;
  return true;
}

/* 原生待导入包：热启动由 __onFspkPending 触发，冷启动由 onPageFinished 触发；
 * 也在加载完成时主动探一次（防 onPageFinished 时 JS 尚未就绪）。 */
function handlePendingPack(bridge){
  var mySeq = 0;
  return pullPendingPack(bridge).then(function(got){
    if(!got) return null;
    mySeq = ++importSeq;
    return importBytesWithSeq(got.bytes, { fileName: got.name }, mySeq);
  }).catch(function(e){
    if(!mySeq || mySeq === importSeq) reportError(e);
    return null;
  });
}

function runPending(bridge){
  if(!bridge || typeof bridge.fspkPendingInfo !== "function") return Promise.resolve(null);
  var hasPreview = (typeof showFspkPreview === "function")
    || (typeof window !== "undefined" && typeof window.showFspkPreview === "function");
  var lazy = (typeof window !== "undefined") ? window.RP_LAZY : null;
  if(!hasPreview && lazy && typeof lazy.ensureGroup === "function"
     && (typeof lazy.groupReady !== "function" || !lazy.groupReady("fspk"))){
    return Promise.resolve().then(function(){ return lazy.ensureGroup("fspk"); })
      .catch(function(){ /* 组加载失败时仍走兜底拉取 */ })
      .then(function(){ return handlePendingPack(bridge); });
  }
  return handlePendingPack(bridge);
}

function installPendingHook(){
  if(typeof window === "undefined") return false;
  window.__onFspkPending = function(){
    var b = (typeof window !== "undefined") ? window.Android : null;
    if(!b) return Promise.resolve(null);
    return runPending(b);
  };
  var b = window.Android;
  if(b && typeof b.fspkPendingInfo === "function") runPending(b);
  return true;
}

var API = {
  PENDING_CHUNK: PENDING_CHUNK,
  base64ToBytes: base64ToBytes, concatBytes: concatBytes,
  pullPendingPack: pullPendingPack, importBytes: importBytes, importFile: importFile,
  importBarHTML: importBarHTML, installImportDelegation: installImportDelegation,
  handlePendingPack: handlePendingPack, installPendingHook: installPendingHook
};
if(typeof window !== "undefined"){
  window.FSPK_ENTRY = API;
  /* app_shelf.js 用裸名 fspkImportBarHTML() 拼书架入口条（M5 接线曾漏这一步，
   * M8 e2e 发现：入口条一直没渲染，文件选择入口实际不可见）。 */
  window.fspkImportBarHTML = importBarHTML;
}
if(typeof module !== "undefined" && module.exports) module.exports = API;
/* 浏览器侧自动接线（index.html 里本文件在 app.js 之后加载） */
if(typeof document !== "undefined"){
  try{ installImportDelegation(document); }catch(e){ /* 骨架期不阻断 */ }
  try{ installPendingHook(); }catch(e){ /* 无桥环境忽略 */ }
}
})();
