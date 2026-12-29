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

/* ===== PF-5b2 UI：加载更早按钮 + 只读归档面板（自包含，样式内联不进全局 CSS） =====
 * 偏离：归档消息**不拼进 renderChat 的 h**（delMsg/idx 依赖 h 下标），面板只读。
 * 归档里的消息只有读，不会写回聊天；面板关闭即销毁。
 */

/* 聊天页顶部按钮：有归档才返回 HTML，否则空串（调用方直接拼接不会多出空块）。
 * 只包含固定文案 + 整数条数，无用户内容，故无注入面。 */
function buttonHTML(chatKey){
  try{
    var list = readArchive(chatKey);
    if(!list.length) return "";
    return '<button type="button" class="arcbtn" onclick="openChatArchive()"'
      + ' style="display:block;margin:10px auto;padding:6px 14px;border-radius:999px;'
      + 'border:1px solid rgba(127,127,127,.45);background:transparent;color:inherit;'
      + 'font-size:12px;line-height:1.4">加载更早的聊天记录（' + list.length + ' 条）</button>';
  }catch(e){
    console.warn('[fusheng]', e && e.message || e);
    return "";
  }
}

function searchCount(chatKey, q){
  try{
    return searchArchive(readArchive(chatKey), q).length;
  }catch(e){
    console.warn('[fusheng]', e && e.message || e);
    return 0;
  }
}

var PANEL_ID = "arcwin";
var STYLE_ID = "arcwin-style";

function ensurePanelStyle(){
  if(typeof document === "undefined" || !document || !document.createElement) return;
  if(document.getElementById(STYLE_ID)) return;
  var st = document.createElement("style");
  st.id = STYLE_ID;
  /* 面板是覆盖层：不影响聊天布局/滚动，故不参与沉浸式显隐 */
  st.textContent = "#" + PANEL_ID + "{position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column;"
    + "background:var(--bg,#16171b);color:var(--ink,#e8e6e3);}"
    + "#" + PANEL_ID + " .arcwin-head{display:flex;align-items:center;gap:8px;padding:10px 12px;"
    + "padding-top:calc(10px + env(safe-area-inset-top));border-bottom:1px solid rgba(127,127,127,.28);}"
    + "#" + PANEL_ID + " .arcwin-title{flex:1;font-size:14px;font-weight:600;min-width:0;overflow:hidden;"
    + "text-overflow:ellipsis;white-space:nowrap;}"
    + "#" + PANEL_ID + " .arcwin-close{border:0;background:transparent;color:inherit;font-size:18px;"
    + "line-height:1;padding:6px 10px;cursor:pointer;}"
    + "#" + PANEL_ID + " .arcwin-body{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:8px 12px;}"
    + "#" + PANEL_ID + " .arcwin-row{margin:0 0 10px;padding:8px 10px;border-radius:10px;"
    + "background:rgba(127,127,127,.12);}"
    + "#" + PANEL_ID + " .arcwin-role{font-size:11px;opacity:.65;margin-bottom:3px;}"
    + "#" + PANEL_ID + " .arcwin-txt{font-size:13px;line-height:1.55;white-space:pre-wrap;"
    + "word-break:break-word;}"
    + "#" + PANEL_ID + " .arcwin-foot{padding:10px 12px;padding-bottom:calc(10px + env(safe-area-inset-bottom));"
    + "text-align:center;border-top:1px solid rgba(127,127,127,.28);}"
    + "#" + PANEL_ID + " .arcwin-more{padding:7px 16px;border-radius:999px;border:1px solid rgba(127,127,127,.45);"
    + "background:transparent;color:inherit;font-size:12px;cursor:pointer;}"
    + "#" + PANEL_ID + " .arcwin-tip{font-size:12px;opacity:.6;}";
  (document.head || document.documentElement).appendChild(st);
}

function rowNode(m){
  var row = document.createElement("div");
  row.className = "arcwin-row";
  var role = document.createElement("div");
  role.className = "arcwin-role";
  var who = m.speaker ? String(m.speaker)
    : (m.role === "user" ? "我" : (m.role === "assistant" ? "AI" : ""));
  role.textContent = who;
  var txt = document.createElement("div");
  txt.className = "arcwin-txt";
  txt.textContent = contentOf(m); /* 一律 textContent，不解析 md/HTML */
  row.appendChild(role);
  row.appendChild(txt);
  return row;
}

function closeChatArchive(){
  try{
    var el = (typeof document !== "undefined" && document) ? document.getElementById(PANEL_ID) : null;
    if(el && el.parentNode) el.parentNode.removeChild(el);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

function currentChatKey(){
  /* 裸名读取（经典脚本共享全局词法作用域）；app_chat_core.js 里 chatHistKey 是顶层 const、
   * 未挂 globalThis，按 window.chatHistKey 取会是 undefined（tests/test_globals_export.js 门禁）。 */
  try{
    if(typeof chatHistKey === "function") return chatHistKey();
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}

/* 全屏只读面板：尾部 40 条起步，加载更早按页前插并补偿 scrollTop（视觉不跳），
 * 取完显示"已到最早"。切聊天/重新打开一律从尾部 40 条重建，不跨会话留状态。 */
function openChatArchive(chatKey){
  if(typeof document === "undefined" || !document || !document.createElement) return null;
  var key = (chatKey == null) ? currentChatKey() : chatKey;
  var archive = readArchive(key);
  if(!archive.length){
    if(typeof window !== "undefined" && window && typeof window.rpToast === "function") window.rpToast("没有更早的聊天记录");
    return null;
  }
  closeChatArchive();
  ensurePanelStyle();

  var wrap = document.createElement("div");
  wrap.id = PANEL_ID;
  wrap.setAttribute("role", "dialog");
  wrap.setAttribute("aria-modal", "true");

  var head = document.createElement("div");
  head.className = "arcwin-head";
  var title = document.createElement("div");
  title.className = "arcwin-title";
  title.textContent = "更早的聊天记录（只读）";
  var close = document.createElement("button");
  close.type = "button";
  close.className = "arcwin-close";
  close.setAttribute("aria-label", "关闭");
  close.textContent = "✕";
  close.addEventListener("click", closeChatArchive);
  head.appendChild(title);
  head.appendChild(close);

  var body = document.createElement("div");
  body.className = "arcwin-body";

  var foot = document.createElement("div");
  foot.className = "arcwin-foot";
  var more = document.createElement("button");
  more.type = "button";
  more.className = "arcwin-more";
  more.textContent = "加载更早";
  var tip = document.createElement("span");
  tip.className = "arcwin-tip";
  tip.textContent = "已到最早";
  tip.style.display = "none";
  foot.appendChild(more);
  foot.appendChild(tip);

  var loaded = 0;
  function loadPage(first){
    var p = pageBefore(archive, loaded, PAGE_SIZE);
    if(!p.items.length){
      more.style.display = "none";
      tip.style.display = "";
      return;
    }
    var frag = document.createDocumentFragment();
    for(var i = 0; i < p.items.length; i++) frag.appendChild(rowNode(p.items[i]));
    var oldH = body.scrollHeight;
    var oldTop = body.scrollTop;
    body.insertBefore(frag, body.firstChild); /* 每页前插到已渲染列表头部 → 保持旧→新 */
    loaded += p.items.length;
    if(first){
      body.scrollTop = body.scrollHeight; /* 首次打开停在尾部（最新归档） */
    }else{
      /* 头部新增内容后补偿：用户当前看到的那条留在原位，不往上跳 */
      body.scrollTop = oldTop + (body.scrollHeight - oldH);
    }
    more.textContent = "加载更早";
    if(p.remaining <= 0){
      more.style.display = "none";
      tip.style.display = "";
    }
  }
  more.addEventListener("click", function(){ loadPage(false); });

  wrap.appendChild(head);
  wrap.appendChild(body);
  wrap.appendChild(foot);
  document.body.appendChild(wrap);
  loadPage(true);
  return wrap;
}

try{
  if(typeof window !== "undefined" && window){
    window.openChatArchive = openChatArchive;
    window.closeChatArchive = closeChatArchive;
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }

return {
  ARC_PREFIX: ARC_PREFIX,
  PAGE_SIZE: PAGE_SIZE,
  archiveKey: archiveKey,
  readArchive: readArchive,
  pageBefore: pageBefore,
  searchArchive: searchArchive,
  mergeSearch: mergeSearch,
  searchCount: searchCount,
  buttonHTML: buttonHTML,
  openChatArchive: openChatArchive,
  closeChatArchive: closeChatArchive
};
})();

if (typeof module !== "undefined" && module.exports) { module.exports = RP_CHATARC; }
