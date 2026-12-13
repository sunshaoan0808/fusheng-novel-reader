/* PF-5b 聊天归档窗口（纯逻辑 + 归档读取）
 *
 * 背景：PF-5a 起 saveHist 只保留最新 MAX_KEEP=80 条，更早的消息追加到
 * localStorage["nd_chatarc_<聊天键>"]（JSON 数组，旧→新，只追加不重排）。
 * 本模块只做"怎么从归档里取"的纯逻辑，不碰 DOM、不改存储：
 *   - readArchive(chatKey)                读归档数组（RP_STORE 优先，LS 兜底；损坏/非数组→[]）
 *   - pageBefore(archive, loadedCount, pageSize=40)
 *                                          从尾部向前分页取更早的 pageSize 条，
 *                                          items 保持旧→新序，remaining=还没取回的条数。
 *                                          调用方把每页 items 前插到已渲染列表头部；
 *                                          loadedCount 传"已从归档取回的累计条数"。
 *   - searchArchive(archive, q)           在归档里搜 content（大小写不敏感），
 *                                          命中返回 {index,msg,archived:true}，index 为归档下标
 *   - mergeSearch(histHits, arcHits)      合并当前窗口命中与归档命中，逐条标 archived
 *                                          （false=当前聊天窗口，true=归档；hist 在前、arc 在后，
 *                                          两者按 saveHist 口径天然不相交，故不做去重）
 *
 * 加载顺序：纯函数 + 调用时读存储，index.html 放在 rp/* 段末尾、js/app_chat_core.js 之前即可。
 * app_chat_core.js 的 saveHist 自包含，不依赖本模块；UI 接线（PF-5b2）由 app_chat_core/搜索入口
 * 在运行时读全局 RP_CHATARC。
 */
var RP_CHATARC = (function(){
"use strict";

var ARC_PREFIX = "nd_chatarc_";
var PAGE_SIZE = 40;

function archiveKey(chatKey){
  return ARC_PREFIX + ((chatKey == null) ? "" : String(chatKey));
}

/* 归档写入走 localStorage + RP_STORE.cacheSet/syncBig（PF-5a）。读也先问 RP_STORE：
 * 冷启动时文件层/IDB 镜像比 LS 副本新；它内部本就回退 LS。这里再兜一层 LS，
 * 覆盖 RP_STORE 未加载（单测/极早期）或同步读瞬时失败返回 null 的情况。 */
function storageGet(key){
  try{
    if(typeof RP_STORE !== "undefined" && RP_STORE && typeof RP_STORE.getSync === "function"){
      var v = RP_STORE.getSync(key);
      if(v != null) return v;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof localStorage !== "undefined" && localStorage) return localStorage.getItem(key);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}

function readArchive(chatKey){
  var raw = storageGet(archiveKey(chatKey));
  if(raw == null || raw === "") return [];
  var arr;
  try{ arr = JSON.parse(raw); }
  catch(e){ return []; } /* 坏 JSON 当作没有归档，不让窗口/搜索崩 */
  if(!Array.isArray(arr)) return [];
  return arr.filter(function(m){ return m && typeof m === "object"; });
}

function normInt(v, def){
  var n = Math.floor(Number(v));
  return (isFinite(n) && n >= 0) ? n : def;
}

/* 从尾部向前取一页：loadedCount=已取回条数（从最新往旧累加）。
 * 1920 条、pageSize=40：第一次 {items: 1881..1920, remaining: 1880}；
 * 第二次 loadedCount=40 → {items: 1841..1880, remaining: 1840}；… 取到 remaining=0。 */
function pageBefore(archive, loadedCount, pageSize){
  var list = Array.isArray(archive) ? archive : [];
  var size = (pageSize === undefined || pageSize === null) ? PAGE_SIZE : normInt(pageSize, 0);
  if(size <= 0) size = PAGE_SIZE;
  var loaded = Math.min(normInt(loadedCount, 0), list.length);
  var end = list.length - loaded;
  if(end <= 0) return { items: [], remaining: 0 };
  var start = Math.max(0, end - size);
  return { items: list.slice(start, end), remaining: start };
}

function contentOf(m){
  if(m.content == null) return "";
  return (typeof m.content === "string") ? m.content : String(m.content);
}

function searchArchive(archive, q){
  var list = Array.isArray(archive) ? archive : [];
  var needle = (q == null) ? "" : String(q).toLowerCase();
  if(!needle) return [];
  var out = [];
  for(var i = 0; i < list.length; i++){
    var m = list[i];
    if(!m || typeof m !== "object") continue;
    if(contentOf(m).toLowerCase().indexOf(needle) >= 0){
      out.push({ index: i, msg: m, archived: true });
    }
  }
  return out;
}

/* 合并两类命中并标注来源：archived=false 当前窗口 / true 归档。
 * 不复制 msg，只浅拷贝命中对象，调用方的原数组和消息对象不被改写。 */
function mergeSearch(histHits, arcHits){
  var out = [];
  function push(hits, archived){
    if(!Array.isArray(hits)) return;
    for(var i = 0; i < hits.length; i++){
      var hit = hits[i];
      if(!hit || typeof hit !== "object") continue;
      var item = {};
      for(var k in hit){
        if(Object.prototype.hasOwnProperty.call(hit, k)) item[k] = hit[k];
      }
      item.archived = archived;
      out.push(item);
    }
  }
  push(histHits, false);
  push(arcHits, true);
  return out;
}

return {
  ARC_PREFIX: ARC_PREFIX,
  PAGE_SIZE: PAGE_SIZE,
  archiveKey: archiveKey,
  readArchive: readArchive,
  pageBefore: pageBefore,
  searchArchive: searchArchive,
  mergeSearch: mergeSearch
};
})();

if (typeof module !== "undefined" && module.exports) { module.exports = RP_CHATARC; }
