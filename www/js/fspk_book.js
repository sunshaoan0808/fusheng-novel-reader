/* fspk_book.js — 导入剧本包接入书库/运行时（剧本包传播 MVP · M8）
 * 依据：opus-scriptpack-share-20261213.md §4.3 预览 / §4.4 冲突 / §7.1 M8
 * 双环境：浏览器挂 window.FSPK_BOOK；Node 下 module.exports（纯函数可单测）。
 *
 * 做的事：
 *   1) 启动读 nd_packs_index → loadPack → 把包内 run/cards/worldcard 注入运行时结构
 *      （window.__DATA__.runs[packRunId] / rp_cards / __WORLDCARD_<runId> / CHAR_PLOTS）。
 *      packRunId 由包 id 派生（fspk_ 前缀 + 短哈希），与内置 5 本 run_id 不撞。
 *   2) 书库卡片：导入书加「导入 / 未验证作者」徽标与删除按钮（data-* + 委托，不拼 onclick）。
 *   3) 图片：包内 cover/img/char/img/avatar 以 blob: URL 注入 BOOKCOVER / CHARIMG / CHARAVATAR；
 *      封面按包优先（coverFor），同名小说不覆盖内置图；URL 在删包时 revoke。
 *   4) 删包：索引 + blob + 该包存档/聊天/记忆命名空间（委托 FSPK_STORE.deletePack）。
 *   5) openRun/chatWith 包守卫：包尚未载入内存时先载入再走原函数；内置书零改动。
 *   6) 预览卡「导入」按钮的提交入口（M7 commitPack → 冲突确认 → 注入 → 刷新书库）。
 *
 * 不做：聊天/存档逻辑重写（复用现有 openRun/chatWith/saveHist），明文/封存解密留给 M9。
 */
(function(){
"use strict";

var S = (typeof window !== "undefined" && window.FSPK_STORE) ? window.FSPK_STORE
  : ((typeof require === "function") ? require("./fspk_store.js") : null);
var M = (typeof window !== "undefined" && window.FSPK_MANIFEST) ? window.FSPK_MANIFEST
  : ((typeof require === "function") ? require("./fspk_manifest.js") : null);
if(!S || !M) throw new Error("fspk_book.js 需先加载 fspk_store.js / fspk_manifest.js");

var esc = (typeof escH === "function") ? escH : function(s){
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
};
var MIME = {png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp"};
var _loaded = {};       /* runId -> true（已注入运行时） */
var _covers = {};       /* runId -> blob URL */
var _urls = {};         /* runId -> [blob URL]（删包时 revoke） */
var _records = {};      /* runId -> index record */
var _bootPromise = null;
var _loadPromise = null;
var _wrapped = false;

function isObj(v){ return !!v && typeof v === "object" && !Array.isArray(v); }
function decodeUtf8(bytes){ return new TextDecoder("utf-8").decode(bytes); }
function jsonOf(files, pathName){
  if(!files || !files.has(pathName)) return null;
  try{ return JSON.parse(decodeUtf8(files.get(pathName))); }catch(e){ return null; }
}
function extOf(p){ var m = String(p).match(/\.([A-Za-z0-9]+)$/); return m ? m[1].toLowerCase() : ""; }
function baseName(p){ return String(p).split("/").pop().replace(/\.[A-Za-z0-9]+$/, ""); }
function bytesToBlobUrl(bytes, mime){
  if(typeof Blob === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) return null;
  try{ return URL.createObjectURL(new Blob([bytes], { type: mime || "application/octet-stream" })); }
  catch(e){ return null; }
}
function revokePackUrls(runId){
  var owned = _urls[runId] || [];
  /* 只摘除属于本包 URL 的键，不能删掉另一包/内置后来覆盖的图。 */
  [window.CHARIMG, window.CHARAVATAR].forEach(function(map){
    if(!map) return;
    Object.keys(map).forEach(function(k){ if(owned.indexOf(map[k]) >= 0) delete map[k]; });
  });
  owned.forEach(function(u){ try{ URL.revokeObjectURL(u); }catch(e){ /* ignore */ } });
  _urls[runId] = [];
}
function pushUrl(runId, u){ if(u){ (_urls[runId] || (_urls[runId] = [])).push(u); } return u; }

/* ── INDEX / 运行时注入 ── */
function dataRoot(){
  var w = (typeof window !== "undefined") ? window : null;
  if(!w || !w.__DATA__) return null;
  if(!w.__DATA__.runs) w.__DATA__.runs = {};
  if(!w.__DATA__.rp_cards) w.__DATA__.rp_cards = {};
  if(!w.__DATA__.index) w.__DATA__.index = [];
  return w.__DATA__;
}
function indexArr(){
  try{ return (typeof INDEX !== "undefined" && Array.isArray(INDEX)) ? INDEX : null; }catch(e){ return null; }
}
function findIndex(rid){
  var idx = indexArr();
  if(!idx) return null;
  for(var i = 0; i < idx.length; i++) if(idx[i] && idx[i].run_id === rid) return idx[i];
  return null;
}
function isPackRun(runId){ return typeof runId === "string" && runId.indexOf("fspk_") === 0; }
function isPackLoaded(runId){ return !!_loaded[runId]; }

/* 图片注入：封面按包存 coverFor；立绘/头像写现有全局映射（同名键不覆盖内置）。 */
function injectImages(pack, run){
  var files = pack.files, novel = String(run.novel || "");
  /* 更新/重新激活先释放本包旧图，保留内置及其它包的有效映射。 */
  revokePackUrls(pack.record.run_id);
  var out = { cover: null, char: 0, avatar: 0 };
  files.forEach(function(bytes, pathName){
    if(pathName === "cover.png" || pathName === "cover.jpg" || pathName === "cover.jpeg" || pathName === "cover.webp"){
      var cu = bytesToBlobUrl(bytes, MIME[extOf(pathName)] || "application/octet-stream");
      if(cu){ out.cover = cu; pushUrl(pack.record.run_id, cu); }
      return;
    }
    var isChar = pathName.indexOf("img/char/") === 0;
    var isAvatar = pathName.indexOf("img/avatar/") === 0;
    if(!isChar && !isAvatar) return;
    var u = bytesToBlobUrl(bytes, MIME[extOf(pathName)] || "application/octet-stream");
    if(!u) return;
    pushUrl(pack.record.run_id, u);
    var key = novel + "|" + baseName(pathName);
    if(isChar){
      if(!window.CHARIMG) window.CHARIMG = {};
      if(!window.CHARIMG[key]){ window.CHARIMG[key] = u; out.char++; }
    } else {
      if(!window.CHARAVATAR) window.CHARAVATAR = {};
      if(!window.CHARAVATAR[key]){ window.CHARAVATAR[key] = u; out.avatar++; }
    }
  });
  if(out.cover) _covers[pack.record.run_id] = out.cover;
  return out;
}

/* 把已解析/已读回的包注入运行时（INDEX 只加一次；重复调用幂等） */
function injectPack(pack){
  if(!pack || !isObj(pack.manifest) || !pack.files || typeof pack.files.has !== "function") return null;
  var D = dataRoot();
  if(!D || !pack || !pack.record) return null;
  var rec = pack.record;
  var runId = rec.run_id || S.makeRunId(rec.id);
  rec.run_id = runId;
  _records[runId] = rec;
  var run = jsonOf(pack.files, "data/run.json");
  if(!isObj(run)) return null;
  run.run_id = runId;
  run.novel = String(rec.novel || pack.manifest.novel || run.novel || "");
  if(!Array.isArray(run.characters)) run.characters = (pack.manifest.characters || []).slice();
  run.fspk = { id: rec.id, version: rec.version, pack_sha256: rec.pack_sha256 };
  var fs = jsonOf(pack.files, "data/foreshadowing.json");
  if(Array.isArray(fs)) run.foreshadowing = fs;
  D.runs[runId] = run;
  var cards = jsonOf(pack.files, "data/cards.json");
  D.rp_cards[runId] = Array.isArray(cards) ? cards : [];
  var wc = jsonOf(pack.files, "data/worldcard.json");
  if(wc && isObj(wc)){
    if(typeof window !== "undefined") window["__WORLDCARD_" + runId] = wc;
  }
  if(run.plot && isObj(run.plot)){
    if(typeof window !== "undefined"){
      if(!window.CHAR_PLOTS) window.CHAR_PLOTS = {};
      window.CHAR_PLOTS[runId] = run.plot;
    }
  }
  injectImages(pack, run);

  var idx = indexArr();
  if(idx){
    var ex = findIndex(runId);
    var entry = {
      run_id: runId, novel: run.novel, characters: run.characters.slice(),
      n_chunks: run.n_chunks || 0, n_profiles: (run.profiles || []).length,
      has_plot: !!run.plot, scope: run.scope || null,
      has_worldcard: !!(wc && isObj(wc)),
      fspk: true, pack_id: rec.id, pack_version: rec.version,
      unofficial: true, official_claim: !!rec.official_claim,
      fspk_corrupt: false
    };
    if(ex) Object.keys(entry).forEach(function(k){ ex[k] = entry[k]; });
    else idx.push(entry);
  }
  _loaded[runId] = true;
  /* M9：封存包注册到运行时（只拿密文），再按当前进度补解锁；明文只进内存，不落盘 */
  try{
    if(window.FSPK_SEAL && typeof window.FSPK_SEAL.registerPack === "function")
      window.FSPK_SEAL.registerPack(runId, pack);
    if(window.FSPK_SEAL && window.FSPK_SEAL.syncRun) window.FSPK_SEAL.syncRun(runId);
  }catch(e){ console.warn('[fspk] seal sync failed', e && e.message || e); }
  return runId;
}

/* 损坏包占位：索引里留着记录，书库可见 + 可删除，但点开只提示 */
function markCorrupt(rec){
  if(!rec || !rec.id) return null;
  var runId = rec.run_id || S.makeRunId(rec.id);
  rec.run_id = runId;
  rec.status = "corrupt";
  _records[runId] = rec;
  var idx = indexArr();
  if(idx && !findIndex(runId)){
    idx.push({
      run_id: runId, novel: String(rec.novel || ""), characters: rec.characters || [],
      n_chunks: 0, n_profiles: 0, has_plot: false, scope: null, has_worldcard: false,
      fspk: true, pack_id: rec.id, pack_version: rec.version,
      unofficial: true, fspk_corrupt: true
    });
  }
  return runId;
}

/* 载入索引里的所有包（启动/删包后重扫共用）；失败标损坏，不抛 */
function loadAll(){
  if(_loadPromise) return _loadPromise;
  var p = S.readIndex().then(function(index){
    return index.reduce(function(p, rec){
      if(!rec || !rec.id) return p;
      return p.then(function(){
        var expectedRunId = rec.run_id || S.makeRunId(rec.id);
        if(isPackLoaded(expectedRunId)) return;
        return S.loadPack(rec.id, index).then(function(pack){
          if(!pack){ markCorrupt(rec); return; }
          pack.record = rec;
          var rid = injectPack(pack);
          if(!rid) markCorrupt(rec);
        }, function(){ markCorrupt(rec); });
      });
    }, Promise.resolve());
  });
  _loadPromise = p.then(function(v){ _loadPromise = null; return v; }, function(e){ _loadPromise = null; throw e; });
  return _loadPromise;
}

function boot(){
  if(_bootPromise) return _bootPromise;
  _bootPromise = loadAll().then(function(){
    wrapRuntime();
    try{ if(typeof bookRefreshShelf === "function") bookRefreshShelf(); }catch(e){ console.warn('[fspk] shelf refresh failed', e && e.message || e); }
    return true;
  }).catch(function(e){
    _bootPromise = null;
    console.warn("[fspk] book boot failed", e && e.message || e);
    return false;
  });
  return _bootPromise;
}

/* ── 运行时函数守卫（只对 fspk_ run 生效；内置路径原样透传） ── */
function ensureThen(runId, cb, placeholder){
  if(isPackLoaded(runId)) return cb();
  var view = (typeof document !== "undefined") ? document.getElementById("view") : null;
  if(view && placeholder) view.innerHTML = `<div class="empty">${esc(placeholder)}</div>`;
  loadAll().then(function(){
    if(isPackLoaded(runId)) cb();
    else if(typeof toast === "function") toast("剧本包数据缺失，可能已被删除");
    else if(typeof rpToast === "function") rpToast("剧本包数据缺失，可能已被删除");
  });
  return undefined;
}
function wrapRuntime(){
  if(_wrapped || typeof window === "undefined") return;
  _wrapped = true;
  if(typeof window.openRun === "function"){
    var origOpen = window.openRun;
    window.openRun = function(runId){
      if(isPackRun(runId) && !isPackLoaded(runId))
        return ensureThen(runId, function(){ return origOpen(runId); }, "正在加载剧本包…");
      return origOpen.apply(this, arguments);
    };
  }
  if(typeof window.chatWith === "function"){
    var origChat = window.chatWith;
    window.chatWith = function(runId, name){
      if(isPackRun(runId) && !isPackLoaded(runId))
        return ensureThen(runId, function(){ return origChat(runId, name); }, "正在加载剧本包…");
      return origChat.apply(this, arguments);
    };
  }
}

/* ── 书库：封面/删除/损坏包入口 ── */
function coverFor(runId){ return _covers[runId] || null; }
function packIdOf(runId){ var r = _records[runId]; return r ? r.id : null; }
function recordOf(runId){ return _records[runId] || null; }

function openBook(runId){
  var rec = _records[runId];
  if(rec && rec.status === "corrupt"){
    var msg = "这个剧本包的数据已损坏或缺失，可在书库卡片上删除它。";
    if(typeof uiMessage === "function"){ try{ uiMessage("剧本包损坏", msg); return; }catch(e){ /* fallthrough */ } }
    if(typeof toast === "function"){ toast(msg); return; }
  }
  if(typeof openRun === "function") return openRun(runId);
}

/* 书库卡片删除按钮：data-fspk-del=<pack id>，document 捕获阶段委托 */
/* 导入书卡片点击：捕获阶段先于卡片自带的 openRun onclick 处理。
 * 损坏包不进 openRun（避免 RP_LAZY 去拉不存在的 data/run_*.js），只提示可删。 */
function installBookOpenDelegation(doc){
  doc = doc || (typeof document !== "undefined" ? document : null);
  if(!doc) return false;
  if(doc.__fspkBookBound) return true;
  doc.__fspkBookBound = true;
  doc.addEventListener("click", function(e){
    var el = e.target;
    while(el && el !== doc){
      var rid = el.getAttribute ? el.getAttribute("data-fspk-book") : null;
      if(rid){
        /* 卡片里的按钮/链接（改名、分享、删除）不当作「打开书」；交给各自的委托 */
        if(e.target !== el && e.target.closest && e.target.closest("button,a,input,label")) return;
        if(e.preventDefault) e.preventDefault();
        if(e.stopPropagation) e.stopPropagation();
        openBook(rid);
        return;
      }
      el = el.parentNode;
    }
  }, true);
  return true;
}

function installDeleteDelegation(doc){
  doc = doc || (typeof document !== "undefined" ? document : null);
  if(!doc || doc.__fspkDelBound) return false;
  doc.__fspkDelBound = true;
  doc.addEventListener("click", function(e){
    var el = e.target;
    while(el && el !== doc){
      var pid = el.getAttribute ? el.getAttribute("data-fspk-del") : null;
      if(pid){
        if(e.preventDefault) e.preventDefault();
        if(e.stopPropagation) e.stopPropagation();
        confirmDelete(pid);
        return;
      }
      el = el.parentNode;
    }
  }, true);
  return true;
}
async function confirmDelete(packId){
  var ok = false;
  try{
    if(typeof uiConfirm === "function")
      ok = await uiConfirm("删除剧本包", "删除后包数据和它的聊天/存档都会一起清掉，不能恢复。确定删除？", "删除");
    else ok = true;
  }catch(e){ return false; }
  if(!ok) return false;
  var res;
  try{ res = await S.deletePack(packId); }
  catch(e){
    var message = e && e.rollbackError ? "删除失败：数据恢复未完成，请重试或重启应用" : "删除失败：无法完成存储操作";
    if(typeof toast === "function") toast(message);
    else if(typeof rpToast === "function") rpToast(message);
    return false;
  }
  if(!res || !res.ok){ if(typeof toast === "function") toast("删除失败：没有找到这个剧本包"); return false; }
  var rid = res.record.run_id;
  try{ if(window.FSPK_SEAL && window.FSPK_SEAL.unregister) window.FSPK_SEAL.unregister(rid); }catch(e){ /* ignore */ }
  revokePackUrls(rid);
  try{ delete _loaded[rid]; delete _records[rid]; delete _covers[rid]; }catch(e){ /* ignore */ }
  var D = dataRoot();
  if(D){ try{ delete D.runs[rid]; }catch(e){ /* ignore */ } try{ delete D.rp_cards[rid]; }catch(e){ /* ignore */ } }
  if(typeof window !== "undefined"){ try{ delete window["__WORLDCARD_" + rid]; }catch(e){ /* ignore */ } try{ if(window.CHAR_PLOTS) delete window.CHAR_PLOTS[rid]; }catch(e){ /* ignore */ } }
  var idx = indexArr();
  if(idx){ for(var i = idx.length - 1; i >= 0; i--) if(idx[i] && idx[i].run_id === rid) idx.splice(i, 1); }
  if(typeof toast === "function") toast("已删除剧本包《" + (res.record.title || res.record.novel || "") + "》");
  else if(typeof rpToast === "function") rpToast("已删除剧本包");
  try{ if(typeof bookRefreshShelf === "function") bookRefreshShelf(); }catch(e){ /* ignore */ }
  return true;
}

/* ── 预览卡「导入」→ commitPack（含冲突确认） ── */
function msgBox(title, text, okText){
  if(typeof uiConfirm === "function"){
    return uiConfirm(title, text, okText).then(function(v){ return !!v; }, function(){ return false; });
  }
  /* 不用原生 confirm（全仓守卫禁止裸 confirm；App 统一走 uiConfirm 弹窗） */
  return Promise.resolve(false);
}
function notify(text){
  if(typeof toast === "function"){ try{ toast(text); return; }catch(e){ /* ignore */ } }
  if(typeof rpToast === "function"){ try{ rpToast(text); return; }catch(e){ /* ignore */ } }
  if(typeof console !== "undefined") console.log("[fspk] " + text);
}
async function importParsed(result, meta){
  if(!result || !result.manifest) return null;
  var r = await S.commitPack(result);
  if(r.action === "already"){
    var alreadyActivated = await activateRecord(r.record || null, r.id);
    if(alreadyActivated){ notify("这个剧本包已经导入过，直接打开"); r.activated = true; }
    else { notify("剧本包已存在，但加载失败"); r.activated = false; }
    return r;
  }
  if(r.action === "blocked" && r.canDowngrade){
    var okD = await msgBox("本机已有更高版本", esc(r.warning), "仍然降级安装");
    if(!okD){ notify("已取消导入"); return r; }
    r = await S.commitPack(result, { allowDowngrade: true });
  }
  if(r.action === "copy-need-confirm"){
    var okC = await msgBox("需要另存为副本", esc(r.warning), "另存副本导入");
    if(!okC){ notify("已取消导入"); return r; }
    r = await S.commitPack(result, { copyConfirmed: true });
  }
  if(r.action !== "add" && r.action !== "update" && r.action !== "copy"){
    notify(r.warning || "导入未完成");
    return r;
  }
  var activated = await activateRecord(r.record, r.id);
  if(!activated){
    r.activated = false;
    notify("剧本包已写入，但加载失败，请稍后重试");
    return r;
  }
  r.activated = true;
  if(typeof NAV !== "undefined" && NAV === "fspkpreview"){
    try{
      if(typeof worldHomeTab === "function") worldHomeTab("shelf");
      else if(typeof setNav === "function") setNav("product");
      else if(typeof showRuns === "function") showRuns();
    }catch(e){ if(typeof showRuns === "function") showRuns(); }
  } else {
    try{ if(typeof bookRefreshShelf === "function") bookRefreshShelf(); }
    catch(e){ if(typeof showRuns === "function") showRuns(); }
  }
  var v = r.action === "update" ? "已更新" : (r.action === "copy" ? "已另存副本" : "已导入");
  notify(v + "《" + ((r.record && (r.record.title || r.record.novel)) || "") + "》" + (r.action === "update" ? "（存档与聊天已保留，旧存档可能和新剧情对不上）" : ""));
  return r;
}
async function activateRecord(rec, id){
  var index = await S.readIndex();
  var target = rec || S.findRecord(index, id);
  if(!target) return null;
  var pack = await S.loadPack(target.id, index);
  if(!pack) return null;
  pack.record = target;
  return injectPack(pack);
}
function cancelImport(){
  if(typeof showRuns === "function"){ showRuns(); return; }
  try{ if(typeof bookRefreshShelf === "function") bookRefreshShelf(); }catch(e){ /* ignore */ }
}

var API = {
  boot: boot, loadAll: loadAll, injectPack: injectPack, markCorrupt: markCorrupt,
  isPackRun: isPackRun, isPackLoaded: isPackLoaded,
  coverFor: coverFor, packIdOf: packIdOf, recordOf: recordOf,
  openBook: openBook, installBookOpenDelegation: installBookOpenDelegation,
  installDeleteDelegation: installDeleteDelegation,
  confirmDelete: confirmDelete, importParsed: importParsed, cancelImport: cancelImport,
  _reset: function(){ _loaded = {}; _records = {}; _covers = {}; _urls = {}; _bootPromise = null; _loadPromise = null; _wrapped = false; }
};
if(typeof window !== "undefined"){
  window.FSPK_BOOK = API;
  /* 书库卡片入口（供 app_shelf.js 的 onclick 调用，保持既有 onclick 模式） */
  window.fspkOpenBook = openBook;
  try{ installBookOpenDelegation(document); }catch(e){ /* ignore */ }
  try{ installDeleteDelegation(document); }catch(e){ /* ignore */ }
  /* 若 storage 清理已跑完（DOMContentLoaded 后），这里也主动补一次 boot（幂等） */
  if(typeof document !== "undefined" && (document.readyState === "complete" || document.readyState === "interactive"))
    setTimeout(function(){ boot(); }, 0);
}
if(typeof module !== "undefined" && module.exports) module.exports = API;
})();
