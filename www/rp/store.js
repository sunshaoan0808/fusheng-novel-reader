/* RP 存储适配层：大体积数据（角色卡、大聊天历史）走 IndexedDB，
 * 超大体积（>256KB 且有原生桥接）走 App 私有文件（2GB 配额，不受 WebView 限制），
 * localStorage 只留索引；迁移幂等（版本标记）、失败回退 localStorage；
 * 无 IndexedDB 环境（Node 测试）时全部走 localStorage 回退。
 * 浏览器 / Node 双环境兼容：indexedDB / navigator / NDFILE 引用前均有 typeof 守卫。
 *
 * 历史类键（nd_chat_/nd_group_/nd_travchat_）是 5MB localStorage 的主要消耗者，
 * 策略与其它大键不同（真搬家）：写入仍先落 localStorage 保证不丢，IDB 确认落盘
 * （回读验证一致）后删除 LS 副本、只留标记；同步读靠 MEM 镜像，warmCache 冷启动
 * 把全部历史键预热进 MEM。其余大键维持复制模式（LS 副本保留）。
 * 第二批真搬家键（MOVE_PREFIXES：蒸馏包/断点/壁纸/助手存档/平行存档）与历史键
 * 同策略，入选标准与排除项见 isMoveKey 上方注释。 */
var RP_STORE = (function(){
"use strict";

var DB_NAME = "nd_store";
var DB_VER = 1;
var OS_NAME = "kv";
var MIGRATE_VERSION = 1;
var MARK_KEY = "nd_store_v";
var IDX_PREFIX = "nd_idbidx_";
var COPY_PREFIX = "nd_idbcopied_"; /* 已落盘 IDB 的键标记。普通大键：localStorage 副本保留；
 * 历史类键：副本已删除，标记是 warmCache 预热与"数据在 IDB"判断的唯一登记。 */
var FILE_PREFIX = "nd_fileidx_"; /* 已搬进文件层的键标记（localStorage 副本已删，同步读走 MEM 内存镜像） */
/* 同步读取缓存：IDB/文件内容的内存镜像，保证 localStorage 副本被手动清理后同步读取仍能命中 */
var MEM = {};
/* v37: 内存镜像加 LRU 上限。MEM 原先只进不出，长会话/多聊天持续涨内存；
 * 淘汰只影响"同步读命中"，后续会从 IDB/文件/localStorage 重新补读，不丢数据。 */
var MEM_MAX = 40;
function memSet(k, v){
  MEM[k] = v;   /* 直接赋值：批量替换曾把它改成自调用，别再改回 memSet */
  try{
    var ks = Object.keys(MEM);
    if(ks.length > MEM_MAX){
      var drop = ks.length - MEM_MAX;
      for(var i = 0; i < ks.length && drop > 0; i++){
        if(ks[i] === k) continue;
        /* 历史键的 LS 副本已搬走，MEM 是同步读的唯一来源，淘汰了等于读空，不淘汰。
         * 历史条数有界（每聊天最多 80 条消息），全量驻留可接受。真搬家键同理。 */
        if(isHistKey(ks[i]) || isMoveKey(ks[i])) continue;
        delete MEM[ks[i]]; drop--;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
var BIG_MIN_BYTES = 64 * 1024;
var FILE_MIN_BYTES = 256 * 1024; /* 超过此体积且有原生桥接时走文件层（2GB），否则走 IDB */

/* 大键前缀表：命中即视为候选大体积数据 */
/* P1-7: 补齐全部单调增长的大键前缀，否则它们永不迁移、只挤 5MB localStorage */
var BIG_PREFIXES = [
  "nd_chat_",          /* 单聊历史 */
  "nd_group_",         /* 群聊历史 */
  "nd_hoststate_v1_",  /* 群聊主持状态 */
  "nd_travchat_",      /* 穿越聊天 */
  "nd_trav_",          /* 穿越会话/世界状态 (traverse.js) */
  "nd_travws_",        /* 穿越世界状态 (traverse.js) */
  "nd_identity_",      /* 穿越身份 (traverse.js) */
  "nd_imported_cards", /* 导入的角色卡 */
  "nd_custom_chars",   /* 自定义角色 */
  "nd_cw_",            /* 写卡草稿 */
  "nd_saves_",         /* 平行存档（内嵌整段 history） */
  "nd_mem2_",          /* 长期记忆 (memory.js) */
  "nd_lore_",          /* 世界书 (app.js) */
  "nd_albums_v1",      /* 记忆事件簿 (album.js) */
  "nd_cg_art_v1",      /* CG 图鉴留底图 (app_prefs.js -> RP_STORE IDB) */
  "nd_package_",       /* 蒸馏剧本包 (distill_package.js，真搬家见 MOVE_PREFIXES) */
  "nd_distill_ckpt_",  /* 蒸馏断点 (distill_ui.js，真搬家) */
  "nd_wallpaper_",     /* 壁纸（全局/按聊天，真搬家；新写本就走 setItemAsync） */
  "nd_asst_",          /* 小助手对话/撤销/记忆/计划 (assistant.js，真搬家) */
  "nd_chatarc_"        /* PF-5a 聊天归档 (app_chat_core.js，只追加；复制模式不入 MOVE，见 isMoveKey 上方) */
];

function SUPPORTED(){
  try{
    return typeof indexedDB !== "undefined" && !!indexedDB;
  }catch(e){ return false; }
}

function isBigKey(key){
  var k = String(key == null ? "" : key);
  for(var i = 0; i < BIG_PREFIXES.length; i++){
    if(k.indexOf(BIG_PREFIXES[i]) === 0) return true;
  }
  return false;
}

/* 历史类键：聊天历史三类，走"真搬家"策略（见文件头）。
 * 排除同前缀的小配置键：nd_chat_pins_v1（置顶列表）、nd_chat_last（最近聊天标记），
 * 它们不是历史，体积小且被多处直读 localStorage，必须留在 LS。 */
var HIST_PREFIXES = ["nd_chat_", "nd_group_", "nd_travchat_"];
var HIST_EXCLUDE = {"nd_chat_pins_v1": true, "nd_chat_last": true};
function isHistKey(key){
  var k = String(key == null ? "" : key);
  if(HIST_EXCLUDE[k]) return false;
  for(var i = 0; i < HIST_PREFIXES.length; i++){
    if(k.indexOf(HIST_PREFIXES[i]) === 0) return true;
  }
  return false;
}
/* 真搬家键（第二批）：与历史键同策略——写入即落 IDB 并删 LS 副本，同步读走 MEM。
 * 入选标准：体积可观且全部读路径都经 RP_STORE.getSync / getItemAsync（或已适配为
 * 该口径）；直读 localStorage 的键族（nd_mem2_ / nd_lore_ / nd_plotrun_ 等）不在此列，
 * 仍是复制模式，避免搬走后同步读读空。主题元数据 nd_custom_themes_v1 只存壁纸引用
 * （图本体早已走 setItemAsync），体积小，不入选。
 * 排除小键：nd_package_index（包索引，多处同步直读 LS、仅几百字节）、
 * nd_distill_ckpt_idx（pkgId→断点键映射，同上）——它们是搬家后仍留在 LS 的小索引。
 * 另排除仍被直接 localStorage 读写的同前缀键（W2 直读保护，改动直读点前先留 LS 副本）：
 * nd_asst_fab_pos（index.html）、nd_asst_follow_theme_v1（classics.js）、
 * nd_distill_ckpt_all（distill_ui.js）。
 * PF-5a 聊天归档 nd_chatarc_ 只进 BIG_PREFIXES，故意不入选 MOVE：MOVE 会把 LS 副本
 * 删掉、同步读只能走 MEM/文件层，而 saveHist 要在每次写入时先读归档做去重；冷启动
 * warmCache 未完成时读空会把旧归档覆盖掉（getHist 的 HIST_NOT_WARMED 守卫防的正是
 * 这类顺序）。归档仍需 LS 副本兜底去重，故维持复制模式；将来归档读路径全部改
 * RP_STORE.getSync + 冷启动守卫后，再评估搬到 MOVE。 */
var MOVE_PREFIXES = ["nd_package_", "nd_distill_ckpt_", "nd_wallpaper_", "nd_asst_", "nd_saves_"];
var MOVE_EXCLUDE = {"nd_package_index": true, "nd_distill_ckpt_idx": true,
  "nd_asst_fab_pos": true, "nd_asst_follow_theme_v1": true, "nd_distill_ckpt_all": true};
function isMoveKey(key){
  var k = String(key == null ? "" : key);
  if(MOVE_EXCLUDE[k]) return false;
  for(var i = 0; i < MOVE_PREFIXES.length; i++){
    if(k.indexOf(MOVE_PREFIXES[i]) === 0) return true;
  }
  return false;
}
/* 最近聊天索引（saveHist 维护，lastChatInfo 在 app_chat_settings.js 只读 localStorage）：
 * 索引指向的那条历史保留 LS 副本，保住"最近聊天/召回通知"的同步快路径；
 * 索引换人后，旧键会在下一次 warmCache 清扫时被自动搬走。 */
var LASTCHAT_IDX_KEY = "nd_lastchat_idx";
function lastChatKey(){
  try{
    var raw = _lsGet(LASTCHAT_IDX_KEY);
    if(!raw) return null;
    var o = JSON.parse(raw);
    return (o && typeof o.key === "string" && o.key) ? o.key : null;
  }catch(e){ return null; }
}
/* 该键是否有 IDB 落盘标记（供 getHist 区分"确实无数据"与"已搬走但尚未预热"） */
function hasIdbMark(key){
  var k = String(key);
  return _lsGet(IDX_PREFIX + k) === "1" || _lsGet(COPY_PREFIX + k) === "1";
}

/* ---- localStorage 小工具（全部 try/catch） ---- */
function _lsGet(k){
  try{
    var v = localStorage.getItem(k);
    return v == null ? null : v;
  }catch(e){ return null; }
}
function _lsSet(k, v){
  try{ localStorage.setItem(k, String(v)); return true; }catch(e){ return false; }
}
function _lsDel(k){
  try{ localStorage.removeItem(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function _lsKeys(){
  try{
    if(typeof localStorage === "undefined" || !localStorage) return [];
    if(typeof localStorage.length === "number" && typeof localStorage.key === "function"){
      var out = [];
      for(var i = 0; i < localStorage.length; i++){
        var k = localStorage.key(i);
        if(k != null) out.push(String(k));
      }
      return out;
    }
    /* 纯对象 fake（如测试桩）：只收非函数值键 */
    var ks = Object.keys(localStorage), ret = [];
    for(var j = 0; j < ks.length; j++){
      if(typeof localStorage[ks[j]] !== "function") ret.push(ks[j]);
    }
    return ret;
  }catch(e){ return []; }
}

/* 写一次持久化标记；已有标记则无需重写（P0-2: 写失败必须返回 false，调用方不得删旧副本） */
function _markOnce(prefix, k){
  if(_lsGet(prefix + k) === "1") return true;
  return _lsSet(prefix + k, "1");
}

/* ---- IndexedDB 底层（Promise 封装） ---- */
var _dbPromise = null;
function _openDb(){
  if(_dbPromise) return _dbPromise;
  _dbPromise = new Promise(function(resolve, reject){
    var idb = null;
    try{
      if(typeof indexedDB === "undefined" || !indexedDB) throw new Error("no indexedDB");
      idb = indexedDB;
    }catch(err){ reject(err); return; }
    var req;
    try{ req = idb.open(DB_NAME, DB_VER); }catch(err){ reject(err); return; }
    var done = false;
    function ok(db){ if(!done){ done = true; resolve(db); } }
    req.onupgradeneeded = function(e){
      try{
        var db = e.target.result;
        var names = db.objectStoreNames;
        var has = names && typeof names.contains === "function" && names.contains(OS_NAME);
        if(!has && typeof db.createObjectStore === "function"){
          db.createObjectStore(OS_NAME, {keyPath: "k"});
        }
      }catch(err){ console.warn('[fusheng]', err && err.message || err); }
      ok(e.target.result);
    };
    req.onsuccess = function(e){ ok(e.target.result); };
    req.onerror = function(e){
      reject((e && e.target && e.target.error) || new Error("idb open failed"));
    };
    req.onblocked = function(){ reject(new Error("idb blocked")); };
  });
  _dbPromise.then(null, function(){ _dbPromise = null; });
  return _dbPromise;
}

function _tx(mode, fn){
  return _openDb().then(function(db){
    return new Promise(function(resolve, reject){
      var tx, store, req, result, settled = false;
      function fail(err){
        if(settled) return;
        settled = true;
        reject(err || new Error("idb tx failed"));
      }
      try{ tx = db.transaction(OS_NAME, mode); }catch(err){ reject(err); return; }
      try{ store = tx.objectStore(OS_NAME); }catch(err){ reject(err); return; }
      /* 真实 IDBTransaction 原型上有 oncomplete；以此判断是否需要等事务提交。
       * 请求 onsuccess 只代表语句执行成功，不等于事务 commit 成功（P0-1）。 */
      var waitCommit = !!(tx && ("oncomplete" in tx));
      if(waitCommit){
        tx.oncomplete = function(){
          if(settled) return;
          settled = true;
          resolve(result);
        };
        tx.onabort = function(e){
          fail((e && e.target && e.target.error) || tx.error || new Error("idb tx abort"));
        };
        tx.onerror = function(e){
          fail((e && e.target && e.target.error) || tx.error || new Error("idb tx error"));
        };
      }
      try{ req = fn(store); }catch(err){ reject(err); return; }
      req.onsuccess = function(e){
        result = e && e.target ? e.target.result : undefined;
        if(!waitCommit){
          if(settled) return;
          settled = true;
          resolve(result);
        }
      };
      req.onerror = function(e){
        fail((e && e.target && e.target.error) || new Error("idb op failed"));
      };
    });
  });
}

/* ---- 文件层（NDFILE，原生桥接，2GB 配额） ---- */
function fileOK(){
  try{
    return typeof NDFILE !== "undefined" && NDFILE &&
      typeof NDFILE.SUPPORTED === "function" && NDFILE.SUPPORTED();
  }catch(e){ return false; }
}
function hasFileMark(k){ return _lsGet(FILE_PREFIX + k) === "1"; }
/* 文件层写入：文件先落盘，再写标记，标记成功后才删 localStorage/IDB 副本；
 * 标记写失败时撤掉新文件并抛错，保留旧 LS 副本（P0-2 不留孤儿）。 */
function fileSetItem(k, v){
  return NDFILE.setItem(k, v).then(function(){
    if(!_markOnce(FILE_PREFIX, k)){
      try{ NDFILE.removeItem(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      throw new Error("store: file mark failed: " + k);
    }
    memSet(k, v);
    _lsDel(k); _lsDel(IDX_PREFIX + k); _lsDel(COPY_PREFIX + k);
    if(SUPPORTED()){
      _tx("readwrite", function(s){ return s.delete(k); }).then(function(){}, function(){});
    }
  });
}

/* ---- 对外异步读写：优先文件层，其次 IDB，失败同步回退 localStorage ---- */
function idbGet(k){
  if(SUPPORTED()){
    return _tx("readonly", function(s){ return s.get(k); }).then(function(rec){
      if(rec && rec.v !== undefined && rec.v !== null) return rec.v;
      return _lsGet(k); /* IDB 未命中：回退读 localStorage（未迁移的小键） */
    }, function(){
      return _lsGet(k);
    });
  }
  return Promise.resolve(_lsGet(k));
}
function getItemAsync(key, opts){
  var k = String(key);
  /* 读改写：标记层不可用时不能回退到可能过期的副本。 */
  if(opts && opts.strict) return Promise.resolve().then(function(){
    if(localStorage.getItem(FILE_PREFIX+k)==='1') return NDFILE.getItem(k);
    if(localStorage.getItem(IDX_PREFIX+k)==='1' || localStorage.getItem(COPY_PREFIX+k)==='1')
      return _tx('readonly',function(s){return s.get(k);}).then(function(rec){return rec && rec.v;});
    return {ls:true,value:localStorage.getItem(k)};
  }).then(function(result){
    if(result && result.ls) return result.value;
    if(typeof result !== 'string') throw Error('missing marked record');
    return result;
  });
  /* 快路径：无文件/IDB 标记且 LS 无值 = 键从未落盘，直接返回 null，
   * 免掉一次 IndexedDB 打开+事务（手机档 x6 实测每次 ~80-120ms；进聊天前
   * 两次壁纸预热均走这里）。有 LS 值时也无需问 IDB：copy 模式下 LS 恒为最新。 */
  if(!hasFileMark(k) && _lsGet(IDX_PREFIX + k) !== "1" && _lsGet(COPY_PREFIX + k) !== "1"){
    return Promise.resolve(_lsGet(k));
  }
  if(fileOK() && hasFileMark(k)){
    return NDFILE.getItem(k).then(function(v){
      if(v != null) return v;
      return idbGet(k); /* 文件丢失：回退 IDB/localStorage */
    }, function(){ return idbGet(k); });
  }
  return idbGet(k);
}

function idbSetItem(k, v){
  if(SUPPORTED()){
    return _tx("readwrite", function(s){ return s.put({k: k, v: v}); }).then(function(){
      /* commit 成功后才写索引标记；标记写失败不得报成功（否则数据不可达） */
      if(!_markOnce(IDX_PREFIX, k)) throw new Error("store: idb mark failed: " + k);
      /* 同步读者必须立即看到已提交的新值；不能留下会被 warmCache 优先读取的旧 LS。 */
      memSet(k, v);
      if(!_lsSet(k, v)) _lsDel(k);
    }, function(){
      /* IDB 抛错：同步回退 localStorage。
       * P1-9(a): 必须清掉 COPY 标记，否则 warmCache 会用 IDB 里的旧值盖掉本次回退的新值。
       * P1-9(b): LS 回退也失败（配额）则 reject，不能 resolve 假装成功。 */
      if(!_lsSet(k, v)) throw new Error("store: persist failed (idb+ls): " + k);
      _lsDel(COPY_PREFIX + k);
      _lsDel(IDX_PREFIX + k); /* 新值在 LS，旧 IDX 标记不能继续指向旧 IDB 值 */
      memSet(k, v);
    });
  }
  if(!_lsSet(k, v)) throw new Error("store: persist failed (ls): " + k);
  memSet(k, v);
  return Promise.resolve();
}
/* 同步文件层写入（仅 >256KB 且有原生同步桥接时可用）：
 * 供 saveHist 等同步接口在大值路径避开 localStorage 5MB 上限；成功返回 true，
 * 未处理或失败返回 false 由调用方回退。标记/清理顺序与 fileSetItem 一致（P0-2）。 */
function setItemSync(key, value){
  var k = String(key), v = (value == null) ? "" : String(value);
  if(!fileOK() || v.length <= FILE_MIN_BYTES) return false;
  var br = null;
  try{
    if(typeof Android !== "undefined" && Android &&
       typeof Android.ndFileWrite === "function") br = Android;
  }catch(e){ br = null; }
  if(!br) return false;
  var r;
  try{ r = br.ndFileWrite(k, v); }catch(e){ return false; }
  if(r !== "ok") return false;
  if(!_markOnce(FILE_PREFIX, k)){
    try{ if(typeof br.ndFileDelete === "function") br.ndFileDelete(k); }catch(e){}
    return false;
  }
  memSet(k, v);
  _lsDel(k); _lsDel(IDX_PREFIX + k); _lsDel(COPY_PREFIX + k);
  if(SUPPORTED()){
    _tx("readwrite", function(s){ return s.delete(k); }).then(function(){}, function(){});
  }
  return true;
}
function setItemAsync(key, value){
  var k = String(key), v = String(value);
  function dropOldFile(){
    if(!hasFileMark(k)) return;
    _lsDel(FILE_PREFIX + k);
    if(fileOK()) NDFILE.removeItem(k).then(function(){}, function(){});
  }
  if(fileOK() && v.length > FILE_MIN_BYTES){
    /* P1-9(b): 文件层失败再走 IDB；IDB（含 LS 回退）也失败则整体 reject。
     * P0-3: 只有新值确认落盘成功后才清旧文件/旧标记；失败时旧层原样保留可读。 */
    return fileSetItem(k, v).then(function(){}, function(){
      return idbSetItem(k, v).then(function(){
        memSet(k, v);
        dropOldFile();
      });
    });
  }
  if(fileOK() && hasFileMark(k)){
    /* 值缩小到阈值下：先把新值写到 IDB/LS 并确认成功，再撤下旧文件与标记。
     * P0-3: 新写失败时旧文件/旧标记原样保留，不得先删旧值。 */
    return idbSetItem(k, v).then(function(){
      memSet(k, v);
      dropOldFile();
    });
  }
  return idbSetItem(k, v);
}

function removeItemAsync(key){
  var k = String(key);
  _lsDel(IDX_PREFIX + k); /* 索引标记一并清除 */
  _lsDel(COPY_PREFIX + k); /* 复制标记也要清：残留会让 warmCache/getHist 以为 IDB 还有这份数据 */
  _lsDel(FILE_PREFIX + k);
  delete MEM[k];
  if(fileOK()) NDFILE.removeItem(k).then(function(){}, function(){});
  if(SUPPORTED()){
    return _tx("readwrite", function(s){ return s.delete(k); }).then(function(){
      _lsDel(k);
    }, function(){
      _lsDel(k);
    });
  }
  _lsDel(k);
  return Promise.resolve();
}

/* 幂等迁移：把命中 BIG_PREFIXES 且体积 > 64KB 的 localStorage 键搬进 IDB。
 * IDB 不可用 -> {moved:0, skipped:true, reason:"no-idb"}；
 * 已是当前版本 -> {moved:0, skipped:true}；单键失败不中断整体。 */
function migrate(onProgress){
  if(!SUPPORTED()){
    return Promise.resolve({moved: 0, skipped: true, reason: "no-idb"});
  }
  if(_lsGet(MARK_KEY) === String(MIGRATE_VERSION)){
    return Promise.resolve({moved: 0, skipped: true});
  }
  var keys = _lsKeys().filter(function(k){
    return k !== MARK_KEY && isBigKey(k);
  });
  var total = keys.length, moved = 0, failed = 0, i = 0;
  function prog(){
    if(typeof onProgress === "function"){
      try{ onProgress({done: i, total: total, moved: moved}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }
  }
  function step(){
    if(i >= keys.length){
      if(failed === 0) _lsSet(MARK_KEY, String(MIGRATE_VERSION));
      return Promise.resolve({moved: moved, failed: failed, skipped: false});
    }
    var k = keys[i++];
    var v = _lsGet(k);
    if(v == null || v.length <= BIG_MIN_BYTES){ prog(); return step(); }
    return setItemAsync(k, v).then(function(){
      /* 复制模式：IDB 落盘后 localStorage 副本保留（同步读取不受影响），只记标记 + 内存镜像 */
      memSet(k, v);
      /* v37: 文件层成功时由 fileSetItem 写 FILE 标记，不能再补 COPY 标记（统计会虚高） */
      if(!hasFileMark(k)) _lsSet(COPY_PREFIX + k, "1");
      moved++;
      prog();
      return step();
    }, function(){
      failed++;
      prog();
      return step();
    });
  }
  return step();
}

/* 同步读取缓存：IDB 内容的内存镜像，保证 localStorage 副本被手动清理后同步读取仍能命中 */
function cacheGet(key){ var k = String(key); return (k in MEM)? MEM[k]: null; }
function cacheSet(key, value){ MEM[String(key)] = String(value); }
/* 同步读（v36）：MEM -> 文件层同步补读（冷启动预热未完成时） -> localStorage。
 * 解决冷启动快速点开聊天时 getHist 读空、进而 showChat 用空历史覆盖真实记录的问题。
 * P0-2 修复：文件层瞬时读失败（抛错/哨兵）时重试一次；仍失败则**保留文件标记**、
 * 返回 null，绝不删标记。标记只在"文件确实不存在"时才清除。 */
function getSync(key){
  var k = String(key);
  if(k in MEM) return MEM[k];
  if(fileOK() && hasFileMark(k)){
    var v = null, failed = false;
    try{ v = NDFILE.getItemSync(k); }
    catch(e){
      /* 瞬时抖动重试一次 */
      try{ v = NDFILE.getItemSync(k); }
      catch(e2){ failed = true; }
    }
    if(failed) return null; /* 标记保留：下次还能读到，不可当作"无数据" */
    if(v != null){ memSet(k, v); return v; }
    /* 桥明确返回 null = 文件确实不存在：清掉过期标记，回退下层 */
    _lsDel(FILE_PREFIX + k);
  }
  return _lsGet(k);
}
/* 严格同步读：与 getSync 相同，但文件层持续读失败时抛错而不是返回 null，
 * 供 getHist 等关键路径区分"读失败"与"确实无数据"。 */
function getSyncStrict(key){
  var k = String(key);
  if(k in MEM) return MEM[k];
  if(localStorage.getItem(FILE_PREFIX + k) === '1'){
    if(!fileOK()) throw new Error('store: file unavailable');
    var v = null, err = null;
    try{ v = NDFILE.getItemSync(k); }
    catch(e){
      try{ v = NDFILE.getItemSync(k); }
      catch(e2){ err = e2; }
    }
    if(err) throw err; /* 标记保留，调用方按失败处理 */
    if(v != null){ memSet(k, v); return v; }
    throw new Error('store: marked file missing: ' + k);
  }
  var lv = localStorage.getItem(k);
  if(lv == null && (localStorage.getItem(IDX_PREFIX+k)==='1' || localStorage.getItem(COPY_PREFIX+k)==='1')){
    throw new Error('HIST_NOT_WARMED');
  }
  return lv;
}
/* 该键是否在文件层（有标记） */
function hasFileKey(key){ return hasFileMark(String(key)); }
/* 把键撤下文件层：删原生文件 + 标记（值已变小或调用方另有存储时用）。
 * 防止旧大文件在下次冷启动 warmCache 时"复活"，盖掉 localStorage 里的新值。 */
function evictFile(key){
  var k = String(key);
  _lsDel(FILE_PREFIX + k);
  if(fileOK()){
    try{ NDFILE.removeItem(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
}
/* 历史键搬家：把 v 落 IDB 并回读验证一致后，才删 localStorage 副本（留 COPY 标记）。
 * 验证不过（IDB 没存住、或 idbSetItem 走了 LS 回退）绝不删——LS 副本是数据底线。
 * 删除前再比对一次 LS 现值：期间若有更新的写入（值已变），跳过删除，交给新值自己的
 * syncBig 处理，避免删掉新副本。spare=true 时只落盘不删副本（最近聊天索引键）。 */
function evictHistToIdb(k, v, spare, primaryPrior){
  var priorMem=MEM[k], primary=arguments.length===4;
  if(!SUPPORTED()) return Promise.resolve(false);
  return idbSetItem(k, v).then(function(){
    return getIdbOnly(k).then(function(back){
      if(back !== v) return false;
      /* 标记未持久化前绝不删 LS 副本（已有 IDX 标记也算已有可达登记） */
      if(!_markOnce(COPY_PREFIX, k) && !hasIdbMark(k)) return false;
      if(MEM[k]!==priorMem && MEM[k]!==v) return false;
      if(primary){
        if(localStorage.getItem(k)!==primaryPrior) return false;
        if(primaryPrior!=null) localStorage.removeItem(k);
      }
      memSet(k, v);
      if(!spare && _lsGet(k) === v) _lsDel(k);
      return true;
    }, function(){ return false; });
  }, function(){ return false; });
}
/* 大键双写：localStorage 写入后，若值超过阈值则异步搬到 IDB/文件层（失败静默，读走 localStorage）。
 * 有原生桥接且值 >256KB 时走文件层并删除 localStorage 副本（这就是 5MB 上限的来源），
 * 同步读取走 MEM 内存镜像不受影响。
 * 历史类键例外：不等 64KB 阈值（几十条小聊天同样能堆满 5MB），每次写入都走
 * evictHistToIdb 真搬家；无 IDB 时 LS 就是主存，不动。 */
function syncBig(key, value, primary){
  var k = String(key), v = (value == null)? "": String(value);
  if(!isBigKey(k)) return;
  var hist = isHistKey(k);
  var mv = isMoveKey(k);
  if(primary && hist){
    /* LS 拒写：旧副本不能在重启时遮住已验证的新 IDB 值。 */
    var prior=localStorage.getItem(k);
    if(hasFileMark(k)) return Promise.resolve(false);
    return evictHistToIdb(k,v,true,prior).catch(function(){return false;});
  }
  if(!hist && !mv && v.length <= BIG_MIN_BYTES) return;
  function fallbackIdb(){
    if(!SUPPORTED()) return;
    if(hist || mv) evictHistToIdb(k, v, hist && k === lastChatKey());
    else idbSetItem(k, v).then(function(){
      _markOnce(COPY_PREFIX, k);
      memSet(k, v);
    }, function(){});
  }
  if(fileOK() && v.length > FILE_MIN_BYTES){
    fileSetItem(k, v).then(function(){}, fallbackIdb);
    return;
  }
  if(hist || mv){
    if(SUPPORTED()) evictHistToIdb(k, v, hist && k === lastChatKey());
    else memSet(k, v); /* 无 IDB：LS 是主存，同步镜像可更新 */
    return;
  }
  if(SUPPORTED()){
    idbSetItem(k, v).then(function(){
      _markOnce(COPY_PREFIX, k);
      memSet(k, v);
    }, function(){});
  } else {
    memSet(k, v);
  }
}
/* 纯 IDB 读取（不回退 localStorage），供 cleanup 验证落盘用 */
function getIdbOnly(key){
  var k = String(key);
  if(!SUPPORTED()) return Promise.resolve(null);
  return _tx("readonly", function(s){ return s.get(k); }).then(function(rec){
    return (rec && rec.v !== undefined && rec.v !== null)? rec.v: null;
  }, function(){ return null; });
}
/* 启动时预热：把已落盘 IDB/文件层的大键读回内存镜像（异步，不阻塞 UI）；
 * 历史键另带搬家清扫：LS 残留副本在验证落盘后删掉（见 jobs 构建处）。 */
function warmCache(){
  if(!SUPPORTED() && !fileOK()) return Promise.resolve(0);
  /* v37: 原来是逐键串行 await（N 个键 = N 个来回），冷启动会把后台队列拖很长。
   * 改成固定并发 6 的分批并行：仍是后台任务，不占首屏，但总时长降到约原来的 1/6。 */
  var PAR = 6, n = 0;
  function runPool(jobs){
    if(!jobs.length) return Promise.resolve();
    var i = 0;
    function worker(){
      if(i >= jobs.length) return Promise.resolve();
      var job = jobs[i++];
      return job().then(function(ok){ if(ok) n++; }, function(){})
        .then(worker);
    }
    var ws = [];
    for(var w = 0; w < Math.min(PAR, jobs.length); w++) ws.push(worker());
    return Promise.all(ws);
  }
  var jobs = [];
  var spare = lastChatKey();
  /* IDB 预热任务。历史键特殊：LS 副本还在时，写入顺序恒为"LS 先行、IDB 其后"，
   * LS 即最新写——以 LS 为准回填 MEM 并回写 IDB 愈合，绝不让 IDB 旧值"复活"
   * 盖掉更新的 LS 副本（App 在 syncBig 落盘前被杀就是这个窗口）。 */
  function warmIdbJob(k){
    return function(){
      if(isHistKey(k) || isMoveKey(k)){
        var lv = _lsGet(k);
        if(lv != null){
          memSet(k, lv);
          return idbSetItem(k, lv).then(function(){ return true; }, function(){ return true; });
        }
      }
      return getIdbOnly(k).then(function(v){ if(v != null){ memSet(k, v); return true; } return false; });
    };
  }
  if(SUPPORTED()){
    _lsKeys().filter(function(k){ return k.indexOf(COPY_PREFIX) === 0; })
      .map(function(k){ return k.slice(COPY_PREFIX.length); })
      .forEach(function(k){ jobs.push(warmIdbJob(k)); });
    /* 只落了 IDX 标记的历史键（经 setItemAsync 写 IDB、无 COPY 标记）一并预热 */
    _lsKeys().filter(function(k){ return k.indexOf(IDX_PREFIX) === 0; })
      .map(function(k){ return k.slice(IDX_PREFIX.length); })
      .forEach(function(k){
        if(!isHistKey(k) && !isMoveKey(k)) return;
        if(_lsGet(COPY_PREFIX + k) === "1") return; /* 已在上面处理 */
        jobs.push(warmIdbJob(k));
      });
    /* 搬家清扫（老用户存量）：LS 里还留着的历史键与真搬家键统一搬走——落 IDB、
     * 回读验证、删 LS 副本。覆盖从未被 syncBig/migrate 碰过的小聊天、蒸馏包、
     * 断点、壁纸、助手存档、平行存档与上次搬到一半被杀的键；
     * 幂等：搬完后 LS 无副本，后续启动枚举不到、无事可做。文件层键除外（文件层
     * 自有同步读路径，瞬时 LS 副本由 saveHist/syncBig 流程收尾）。 */
    _lsKeys().filter(function(k){ return (isHistKey(k) || isMoveKey(k)) && !hasFileMark(k); })
      .forEach(function(k){
        jobs.push(function(){
          var lv = _lsGet(k);
          if(lv == null) return Promise.resolve(false);
          return evictHistToIdb(k, lv, k === spare);
        });
      });
  }
  if(fileOK()){
    _lsKeys().filter(function(k){ return k.indexOf(FILE_PREFIX) === 0; })
      .map(function(k){ return k.slice(FILE_PREFIX.length); })
      .forEach(function(k){
        jobs.push(function(){
          return NDFILE.getItem(k).then(function(v){
            if(v == null) return false;
            if(isHistKey(k)){
              var lv = _lsGet(k);
              if(lv != null && lv !== v){
                /* LS 有更新的写（上次保存没来得及落文件层）：以 LS 为准并重新同步 */
                memSet(k, lv);
                syncBig(k, lv);
                return true;
              }
            }
            memSet(k, v); return true;
          }, function(){ return false; });
        });
      });
  }
  return runPool(jobs).then(function(){ return n; });
}
/* 手动释放：删除 localStorage 里已确认落盘 IDB 的大键副本（返回释放字节数）。内存镜像保留，同步读取不受影响。 */
function cleanupCopied(){
  if(!SUPPORTED()) return Promise.resolve({freed: 0, count: 0, reason: "no-idb"});
  var keys = _lsKeys().filter(function(k){ return k.indexOf(COPY_PREFIX) === 0; })
    .map(function(k){ return k.slice(COPY_PREFIX.length); });
  var freed = 0, count = 0, chain = Promise.resolve();
  keys.forEach(function(k){
    chain = chain.then(function(){
      return getIdbOnly(k).then(function(v){
        if(v == null) return; /* IDB 没这份，不删 */
        var cur = _lsGet(k);
        if(cur != null){ freed += cur.length; _lsDel(k); count++; }
        memSet(k, v);
      }, function(){});
    });
  });
  return chain.then(function(){ return {freed: freed, count: count}; });
}
/* 已复制到 IDB 的大键数量（供存储页展示） */
function copiedCount(){
  return _lsKeys().filter(function(k){ return k.indexOf(COPY_PREFIX) === 0; }).length;
}
/* 清空全部：删 IDB 整库 + 文件层全部文件 + MEM + 各类标记。
 * localStorage 的 nd_ 业务键由调用方（wipeAll）清理。
 * v36: 文件层改用 NDFILE.clearAll() 直接清空目录，不再依赖 nd_fileidx_ 标记反推
 * （调用方可能先删了 localStorage 导致标记丢失，旧逻辑会留下孤儿文件）。 */
function wipeAll(){
  try{ for(var k in MEM){ delete MEM[k]; } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var pending = [];
  /* 文件层：直接清空整个 ndblob 目录，不依赖标记 */
  if(fileOK()){
    pending.push(NDFILE.clearAll().then(function(){ return true; }, function(){ return false; }));
  }
  try{
    _lsKeys().forEach(function(k){
      if(k.indexOf(FILE_PREFIX) === 0 || k.indexOf(IDX_PREFIX) === 0 ||
         k.indexOf(COPY_PREFIX) === 0 || k === MARK_KEY) _lsDel(k);
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var idbDone = Promise.resolve();
  if(SUPPORTED()){
    try{
      idbDone = new Promise(function(resolve){
        var req = indexedDB.deleteDatabase(DB_NAME);
        req.onsuccess = function(){ resolve(true); };
        req.onerror = function(){ resolve(false); };
        req.onblocked = function(){ resolve(false); };
      });
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  return Promise.all(pending.concat([idbDone])).then(function(results){ return results.every(function(x){ return x !== false; }); });
}

/* 估算 IDB 用量（字节）。无 navigator.storage.estimate 时返回 null，Node 下不报错。 */
function idbBytes(){
  try{
    var nav = (typeof navigator !== "undefined") ? navigator : null;
    if(nav && nav.storage && typeof nav.storage.estimate === "function"){
      return Promise.resolve(nav.storage.estimate()).then(function(r){
        return (r && typeof r.usage === "number") ? r.usage : null;
      }, function(){ return null; });
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}

/* 文件层总字节数（同步；无桥接返回 -1）。供存储页展示。 */
function fileBytes(){
  try{
    if(typeof NDFILE !== "undefined" && NDFILE &&
       typeof NDFILE.totalBytes === "function") return NDFILE.totalBytes();
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return -1;
}
/* 文件层键数量（供存储页展示） */
function fileCount(){
  try{
    if(typeof NDFILE !== "undefined" && NDFILE &&
       typeof NDFILE.listKeys === "function") return NDFILE.listKeys().length;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return 0;
}

return {
  SUPPORTED: SUPPORTED,
  BIG_PREFIXES: BIG_PREFIXES,
  MIGRATE_VERSION: MIGRATE_VERSION,
  MARK_KEY: MARK_KEY,
  IDX_PREFIX: IDX_PREFIX,
  FILE_PREFIX: FILE_PREFIX,
  BIG_MIN_BYTES: BIG_MIN_BYTES,
  FILE_MIN_BYTES: FILE_MIN_BYTES,
  isBigKey: isBigKey,
  isHistKey: isHistKey,
  isMoveKey: isMoveKey,
  hasIdbMark: hasIdbMark,
  getItemAsync: getItemAsync,
  setItemAsync: setItemAsync,
  setItemSync: setItemSync,
  removeItemAsync: removeItemAsync,
  migrate: migrate,
  idbBytes: idbBytes,
  fileBytes: fileBytes,
  fileCount: fileCount,
  cacheGet: cacheGet,
  cacheSet: cacheSet,
  getSync: getSync,
  getSyncStrict: getSyncStrict,
  hasFileKey: hasFileKey,
  evictFile: evictFile,
  syncBig: syncBig,
  warmCache: warmCache,
  cleanupCopied: cleanupCopied,
  copiedCount: copiedCount,
  wipeAll: wipeAll
};
})();
