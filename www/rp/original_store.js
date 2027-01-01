/* 原著存储（2026-12-03 书架一期）：内置四本原著走 data/original_<runId>.js 懒加载；
 * 用户上传的作品全文存 IndexedDB（localStorage 装不下大书），书目登记在
 * localStorage 注册表 nd_shelf_uploads_v1（只存元数据，正文在 IDB）。
 * 对外统一接口 RP_ORIG.ensure(bookId) → Promise<{title, chapters:[{t,x}]}，
 * bookId 既可是内置 runId，也可是上传 id（up_ 与 file_ 前缀）。 */
var RP_ORIG = (function(){
"use strict";

var REG_KEY = "nd_shelf_uploads_v1";
var cache = {};       // bookId -> {title, chapters}
var inflight = {};    // bookId -> Promise

/* ---------- 章回切分（与 tools/build_originals.py 同口径） ---------- */
var CN = {"零":0,"一":1,"二":2,"两":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9};
function cn2int(s){
  if(/^[0-9]+$/.test(s)) return parseInt(s, 10);
  var total = 0, cur = 0;
  for(var i = 0; i < s.length; i++){
    var ch = s[i];
    if(CN[ch] != null) cur = CN[ch];
    else if(ch === "十"){ total += (cur || 1) * 10; cur = 0; }
    else if(ch === "百"){ total += (cur || 1) * 100; cur = 0; }
    else if(ch === "千"){ total += (cur || 1) * 1000; cur = 0; }
    else return null;
  }
  return total + cur;
}
var HEAD = /^第([0-9一二三四五六七八九十百千零两]+)([回章卷节])\s*(.{0,30})$/;
var VOLRE = /^【?第[0-9一二三四五六七八九十]+卷/;
function splitChapters(text){
  text = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  var lines = text.split("\n"), marks = [], expect = 1, volMark = -10;
  for(var i = 0; i < lines.length; i++){
    var s = lines[i].trim();
    if(s.length <= 42 && VOLRE.test(s)) volMark = i;
    if(s.length > 42) continue;
    var m = HEAD.exec(s);
    if(!m || m[2] === "卷") continue;
    var num = cn2int(m[1]);
    if(num == null) continue;
    if(num <= 3 && expect > 5 && i - volMark <= 6) expect = num + 1;
    else if(num < expect || num > expect + 1) continue;
    else expect = num + 1;
    marks.push({i: i, t: s});
  }
  var chapters = [];
  if(!marks.length){
    var body = text.trim();
    for(var k = 0; k < body.length; k += 12000)
      chapters.push({t: "第" + (chapters.length + 1) + "节", x: body.slice(k, k + 12000)});
    return chapters;
  }
  var pre = lines.slice(0, marks[0].i).join("\n").trim();
  if(pre.length > 200) chapters.push({t: "楔子", x: pre});
  for(var j = 0; j < marks.length; j++){
    var end = (j + 1 < marks.length) ? marks[j + 1].i : lines.length;
    chapters.push({t: marks[j].t, x: lines.slice(marks[j].i + 1, end).join("\n").trim()});
  }
  return chapters;
}

/* ---------- 注册表（上传书目元数据） ---------- */
function registry(){
  try{
    var raw = localStorage.getItem(REG_KEY);
    var list = raw === null ? [] : JSON.parse(raw);
    return Array.isArray(list) && list.every(function(e){ return e && typeof e.id === "string"; }) ? list : null;
  }catch(e){ return null; }
}
function requireRegistry(){
  var list = registry();
  if(!list) throw new Error("上传书目读取失败，请修复本地存储后重试");
  return list;
}
function saveRegistry(list){
  localStorage.setItem(REG_KEY, JSON.stringify(list));
}
function regAdd(entry){
  var list = requireRegistry().filter(function(e){ return e.id !== entry.id; });
  list.push(entry); saveRegistry(list);
}

/* ---------- IndexedDB ---------- */
var dbP = null;
function db(){
  if(dbP) return dbP;
  var p = new Promise(function(res, rej){
    var rq;
    try{ rq = indexedDB.open("fusheng_originals", 1); }
    catch(e){ rej(e); return; }
    rq.onupgradeneeded = function(){ rq.result.createObjectStore("books", {keyPath: "id"}); };
    rq.onsuccess = function(){ res(rq.result); };
    rq.onerror = function(){ rej(rq.error); };
    /* 被其它标签页/窗口阻塞时不能静默挂死：给出可重试的失败（dbP 会随
     * reject 一起清掉，关掉阻塞方后下一次调用能重新打开）。 */
    rq.onblocked = function(){ rej(new Error("本地书库被其它页面阻塞，请关闭其它打开的浮生页面后重试")); };
  });
  dbP = p;
  /* 首次失败不得永久缓存（2026-12-03 审计）：reject 后清掉 dbP，
   * 本会话后续调用重新尝试打开，而不是全军覆没到重开 App 为止。 */
  p.then(null, function(){ if(dbP === p) dbP = null; });
  return dbP;
}
function idbPut(id, data){
  return db().then(function(d){
    return new Promise(function(res, rej){
      var tx = d.transaction("books", "readwrite");
      tx.objectStore("books").put({id: id, title: data.title, chapters: data.chapters});
      tx.oncomplete = function(){ res(); };
      tx.onerror = function(){ rej(tx.error); };
    });
  });
}
function idbGet(id){
  return db().then(function(d){
    return new Promise(function(res, rej){
      var rq = d.transaction("books", "readonly").objectStore("books").get(id);
      rq.onsuccess = function(){ res(rq.result || null); };
      rq.onerror = function(){ rej(rq.error); };
    });
  });
}
function idbDel(id){
  return db().then(function(d){
    return new Promise(function(res, rej){
      var tx = d.transaction("books", "readwrite");
      tx.objectStore("books").delete(id);
      tx.oncomplete = function(){ res(); };
      tx.onerror = function(){ rej(tx.error); };
    });
  });
}

/* ---------- 统一入口 ---------- */
function builtinMeta(bookId){
  var idx = window.__ORIGINALS_INDEX__ || [];
  for(var i = 0; i < idx.length; i++) if(idx[i].runId === bookId) return idx[i];
  return null;
}
function loadBuiltin(bookId){
  return new Promise(function(res, rej){
    var s = document.createElement("script");
    s.src = "data/original_" + encodeURIComponent(bookId) + ".js";
    s.onload = function(){
      var d = (window.__ORIGINALS__ || {})[bookId];
      if(d) res(d); else rej(new Error("原著数据加载后仍缺失: " + bookId));
    };
    s.onerror = function(){ rej(new Error("原著加载失败: " + bookId)); };
    document.head.appendChild(s);
  });
}
function ensure(bookId){
  if(!bookId) return Promise.resolve(null);
  if(cache[bookId]) return Promise.resolve(cache[bookId]);
  if(inflight[bookId]) return inflight[bookId];
  var p;
  if(builtinMeta(bookId)){
    p = loadBuiltin(bookId);
  } else {
    p = idbGet(bookId).then(function(rec){
      if(!rec) throw new Error("这本书的原文不在本机（可能已被删除）");
      return {title: rec.title, chapters: rec.chapters};
    });
  }
  inflight[bookId] = p.then(function(d){
    cache[bookId] = d; inflight[bookId] = null; return d;
  }).catch(function(e){ inflight[bookId] = null; throw e; });
  return inflight[bookId];
}
function getCached(bookId){ return cache[bookId] || null; }

/* 这本书有没有可读原著：内置索引命中，或注册表里有同名上传。
 * 返回 {bookId, title} 或 null（同步判定，供书架/详情页渲染按钮）。 */
function availFor(runId, novelTitle){
  if(builtinMeta(runId)) return {bookId: runId, title: novelTitle || builtinMeta(runId).title};
  var list = registry() || [];
  for(var i = 0; i < list.length; i++)
    if(novelTitle && list[i].title === novelTitle) return {bookId: list[i].id, title: list[i].title};
  return null;
}

/* Publish only after the registry is durable; failed publication removes the body. */
function publishUpload(id, data, entry){
  try{ regAdd(entry); }
  catch(e){ return idbDel(id).then(function(){ throw e; }, function(rollback){
    throw new Error(e.message + "；原文清理失败：" + rollback.message);
  }); }
  cache[id] = data;
  return entry;
}
function putUpload(title, text){
  var chapters = splitChapters(text);
  var id = "up_" + Date.now().toString(36);
  var data = {title: title, chapters: chapters};
  return Promise.resolve().then(function(){ requireRegistry(); return idbPut(id, data); }).then(function(){
    var chars = chapters.reduce(function(a, c){ return a + (c.x || "").length; }, 0);
    var entry = {id: id, title: title, chapters: chapters.length, chars: chars, ts: Date.now()};
    return publishUpload(id, data, entry);
  });
}
/* 蒸馏页上传的文件顺手留底（书架可读）：同名已登记则不重复。 */
function retainFileText(fileName, text){
  try{
    var title = String(fileName || "").replace(/\.txt$/i, "");
    if(!title || !text) return Promise.resolve(null);
    var list = requireRegistry();
    for(var i = 0; i < list.length; i++) if(list[i].title === title) return Promise.resolve(list[i]);
    var chapters = splitChapters(text);
    var id = "file_" + Date.now().toString(36);
    var data = {title: title, chapters: chapters};
    return idbPut(id, data).then(function(){
      var chars = chapters.reduce(function(a, c){ return a + (c.x || "").length; }, 0);
      var entry = {id: id, title: title, chapters: chapters.length, chars: chars, ts: Date.now(), fromDistill: true};
      return publishUpload(id, data, entry);
    }).catch(function(){ return null; });
  }catch(e){ return Promise.resolve(null); }
}
function removeUpload(id){
  return Promise.resolve().then(function(){
    requireRegistry();
    return idbGet(id);
  }).then(function(body){
    return idbDel(id).then(function(){
      try{ saveRegistry(requireRegistry().filter(function(e){ return e.id !== id; })); }
      catch(e){
        if(!body) throw e;
        return idbPut(id, body).then(function(){ throw e; }, function(rollback){
          throw new Error(e.message + "；原文恢复失败：" + rollback.message);
        });
      }
      delete cache[id];
    });
  });
}

return { ensure: ensure, getCached: getCached, availFor: availFor, registry: registry,
         putUpload: putUpload, retainFileText: retainFileText, removeUpload: removeUpload,
         splitChapters: splitChapters, builtinMeta: builtinMeta };
})();
window.RP_ORIG = RP_ORIG;
