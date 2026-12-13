/* 导入文件读取统一闸（安全审计 F-D1）：
 * 在 readAsText/readAsArrayBuffer 之前先看 f.size，超限直接拒绝，
 * 不把整个文件读进内存 —— 防止误选/被诱导导入数百 MB JSON 时 WebView OOM。
 * 用法：
 *   readFileLimited(f, 5 * 1024 * 1024)          -> Promise<string>
 *   readFileLimited(f, 2 * 1024 * 1024, "buffer")-> Promise<ArrayBuffer>
 * 文件对象没有 size（测试桩）时按未知处理，直接读。 */
function fmtFileSize(n){
  n = +n || 0;
  if(n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1).replace(/\.0$/, "") + "MB";
  if(n >= 1024) return (n / 1024).toFixed(1).replace(/\.0$/, "") + "KB";
  return n + "B";
}
function readFileLimited(f, maxBytes, mode){
  return new Promise(function(resolve, reject){
    if(!f) return reject(new Error("没有选择文件"));
    var size = (typeof f.size === "number" && isFinite(f.size)) ? f.size : null;
    if(size !== null && maxBytes && size > maxBytes){
      return reject(new Error("文件过大（" + fmtFileSize(size) + "，上限 " + fmtFileSize(maxBytes) + "）"));
    }
    var asBuffer = mode === "buffer";
    /* 优先用 File.text()/arrayBuffer()（异步、实现简单）；老 WebView 回退 FileReader */
    if(asBuffer && typeof f.arrayBuffer === "function"){
      return Promise.resolve().then(function(){ return f.arrayBuffer(); }).then(resolve, reject);
    }
    if(!asBuffer && typeof f.text === "function"){
      return Promise.resolve().then(function(){ return f.text(); }).then(resolve, reject);
    }
    if(typeof FileReader === "undefined") return reject(new Error("文件读取不可用"));
    var fr = new FileReader();
    fr.onload = function(){ resolve(fr.result); };
    fr.onerror = function(){ reject(new Error("文件读取失败")); };
    if(asBuffer) fr.readAsArrayBuffer(f);
    else fr.readAsText(f, "utf-8");
  });
}
if(typeof window !== "undefined"){
  window.readFileLimited = readFileLimited;
  window.fmtFileSize = fmtFileSize;
}
