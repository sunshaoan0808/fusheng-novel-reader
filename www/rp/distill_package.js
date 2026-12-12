/* 剧本包管理 (2026-10-07 v2): 一本书 = 一个剧本包。
 * 结构: meta + characters/ + relations + plot/ + worldbook
 * 存储: localStorage (小包) / IndexedDB (大包，复用 RP_STORE)
 */
var DISTILL_PACKAGE = (function(){
"use strict";

var PREFIX = "nd_package_";
var INDEX_KEY = "nd_package_index";

// 混合存储: 小数据走 localStorage，大数据自动搬到 IndexedDB/文件层
function _storeSet(key, json){
  var ok = true;
  try{ localStorage.setItem(key, json); }catch(e){
    ok = false;
    typeof RP_WARN!=="undefined"&&RP_WARN.saveFail("剧本包保存失败", e);
  }
  try{
    if(typeof RP_STORE !== "undefined"){
      RP_STORE.cacheSet(key, json);
      RP_STORE.syncBig(key, json);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return ok;
}
function _storeGet(key){
  var s = null;
  try{
    if(typeof RP_STORE !== "undefined"){
      s = (RP_STORE.getSync || RP_STORE.cacheGet).call(RP_STORE, key);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(s == null){
    try{ s = localStorage.getItem(key); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  return s;
}
function _storeDel(key){
  try{ localStorage.removeItem(key); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    /* 只删 localStorage 会漏掉 RP_STORE 已搬到 IndexedDB / 文件层的那份，
     * 于是"删了的包"仍占着空间、还能被 getSync 读回来。 */
    if(typeof RP_STORE !== "undefined" && RP_STORE.removeItemAsync) RP_STORE.removeItemAsync(key);
    else if(typeof RP_STORE !== "undefined" && RP_STORE.evictFile) RP_STORE.evictFile(key);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

/* 剧本包内的固定数据分区 (saveData 用到的 key)，删除时要逐个点名，
 * 不能只依赖 localStorage 枚举 —— 大包的数据根本不在 localStorage 里。 */
var DATA_KEYS = ["relations", "plot", "worldbook", "provenance", "audits", "probes",
  "openings", "unanchored", "change_log", "char_backups", "ledger", "cast"];

function listPackages(){
  var out = [];
  try{ out = JSON.parse(_storeGet(INDEX_KEY) || "[]"); }catch(e){ out = []; }
  if(!Array.isArray(out)) out = [];
  if(!out.length){
    /* 索引是所有剧本包的总目录, 每次 saveIndex 都先同步写 localStorage,
     * 存储层 (RP_STORE 内存镜像/手机文件层) 瞬时读空时以 localStorage 为准,
     * 免得删一个包后整个列表在界面上凭空消失 (2026-11-28 真机实报;
     * Chromium 里两期复现不出, 差异只剩手机端文件层)。 */
    try{
      var raw = localStorage.getItem(INDEX_KEY);
      var lsIdx = raw ? JSON.parse(raw) : [];
      if(Array.isArray(lsIdx) && lsIdx.length){
        if(typeof console !== "undefined" && console.warn)
          console.warn("[pkg] index store-read empty, fell back to localStorage x" + lsIdx.length);
        try{ if(typeof RP_STORE !== "undefined") RP_STORE.cacheSet(INDEX_KEY, raw); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        return lsIdx;
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  return out;
}

function saveIndex(idx){
  _storeSet(INDEX_KEY, JSON.stringify(idx));
}

function createPackage(novelName){
  // 加随机后缀: 同毫秒内连续创建(批量导入/快速重跑)原来会撞 id，后一个覆盖前一个
  var id = "pkg_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6);
  var pkg = {
    id: id,
    novel: novelName,
    created: Date.now(),
    characters: [],  // [{name, aliases, importance, count}]
    // 角色卡、关系、剧情存分开的 key
  };
  var idx = listPackages();
  idx.push({id: id, novel: novelName, created: pkg.created, charCount: 0});
  saveIndex(idx);
  _storeSet(PREFIX + id + "_meta", JSON.stringify(pkg));
  return pkg;
}

function getPackage(id){
  try{
    return JSON.parse(_storeGet(PREFIX + id + "_meta") || "null");
  }catch(e){ return null; }
}

function updatePackage(pkg){
  _storeSet(PREFIX + pkg.id + "_meta", JSON.stringify(pkg));
  var idx = listPackages();
  var item = idx.find(function(x){ return x.id === pkg.id; });
  if(item){
    item.charCount = pkg.characters.length;
    item.updated = Date.now();
    saveIndex(idx);
  }
}

// 角色卡
function saveCharacterCard(pkgId, name, card){
  _storeSet(PREFIX + pkgId + "_char_" + name, JSON.stringify(card));
}

function getCharacterCard(pkgId, name){
  try{
    return JSON.parse(_storeGet(PREFIX + pkgId + "_char_" + name) || "null");
  }catch(e){ return null; }
}

function listCharacterCards(pkgId){
  var pkg = getPackage(pkgId);
  if(!pkg) return [];
  return pkg.characters.map(function(c){
    var card = getCharacterCard(pkgId, c.name);
    return {name: c.name, aliases: c.aliases, importance: c.importance, hasCard: !!card};
  });
}

// 关系 / 剧情 / 世界书
function saveData(pkgId, key, data){
  _storeSet(PREFIX + pkgId + "_" + key, JSON.stringify(data));
}

function getData(pkgId, key){
  try{
    return JSON.parse(_storeGet(PREFIX + pkgId + "_" + key) || "null");
  }catch(e){ return null; }
}

/* 配角/群像层 (cast): 每包一个分区, 结构 {v, members:[...]}。
 * 老包没有这个分区时返回空表 (members 为空), 调用方无需判空。 */
function getCast(pkgId){
  var c = getData(pkgId, "cast");
  if(!c || typeof c !== "object") return {v: 1, members: []};
  if(!Array.isArray(c.members)) c.members = [];
  if(!c.v) c.v = 1;
  return c;
}

/* 收纳层级: lead(重点, 独立卡) / supporting(配角, 进 cast)。
 * 只改包 meta 的 characters[i].tier, 不搬数据 —— 补蒸/降级的产物迁移由上层做。 */
function setCharTier(pkgId, name, tier){
  if(tier !== "lead" && tier !== "supporting") return false;
  var pkg = getPackage(pkgId);
  if(!pkg || !Array.isArray(pkg.characters)) return false;
  for(var i = 0; i < pkg.characters.length; i++){
    var c = pkg.characters[i];
    if(c && c.name === name){
      c.tier = tier;
      updatePackage(pkg);
      return true;
    }
  }
  return false;
}

/* 删除单个角色卡 (重点降配角时用): localStorage 与 RP_STORE 两份一起清。
 * 只删 _char_ 键, meta 名单与档位标记保留 (升回重点时还要用)。 */
function deleteCharacterCard(pkgId, name){
  _storeDel(PREFIX + pkgId + "_char_" + name);
  return true;
}

function deletePackage(id){
  var pkg = getPackage(id);
  // 已知 key 全点名（不依赖 localStorage 枚举：搬到 IDB/文件层的键枚举不到）
  var keys = [PREFIX + id + "_meta"];
  DATA_KEYS.forEach(function(k){ keys.push(PREFIX + id + "_" + k); });
  ((pkg && pkg.characters) || []).forEach(function(c){
    keys.push(PREFIX + id + "_char_" + c.name);
  });
  // 兜底：localStorage 里还能枚举到的同前缀键
  try{
    for(var i = 0; i < localStorage.length; i++){
      var k = localStorage.key(i);
      if(k && k.indexOf(PREFIX + id) === 0 && keys.indexOf(k) < 0) keys.push(k);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  keys.forEach(function(k){ _storeDel(k); });
  var idx = listPackages().filter(function(x){ return x.id !== id; });
  saveIndex(idx);
}

/* 整本重蒸用: 只清产物 (角色卡 + 全部数据分区), 保留 meta 与索引 ——
 * 包还在、角色名单还在, 只是回到「未蒸馏」状态。 */
function wipeOutputs(id){
  var pkg = getPackage(id);
  var keys = [];
  DATA_KEYS.forEach(function(k){ keys.push(PREFIX + id + "_" + k); });
  ((pkg && pkg.characters) || []).forEach(function(c){
    keys.push(PREFIX + id + "_char_" + c.name);
  });
  try{
    for(var i = 0; i < localStorage.length; i++){
      var k = localStorage.key(i);
      if(k && k.indexOf(PREFIX + id + "_") === 0 && !/_meta$/.test(k) && keys.indexOf(k) < 0) keys.push(k);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  keys.forEach(function(k){ _storeDel(k); });
}

// 导出为 JSON (分享/完整备份)
function exportPackage(id){
  var pkg = getPackage(id);
  if(!pkg) return null;
  /* 审计 #12: 只导 relations/plot/worldbook 会漏掉 provenance/audits/probes/
   * openings/unanchored/change_log/char_backups/ledger/cast —— 换机恢复后
   * 出处链、审计、开场、变更日志、账本全丢。按 DATA_KEYS 全量打包,
   * 与删除/清产物的分区清单同源, 新增分区不会再漏。 */
  var out = {
    meta: pkg,
    characters: {}
  };
  DATA_KEYS.forEach(function(k){ out[k] = getData(id, k); });
  pkg.characters.forEach(function(c){
    out.characters[c.name] = getCharacterCard(id, c.name);
  });
  // T1: 标记已备份
  try{
    if(typeof DISTILL_BACKUP !== "undefined") DISTILL_BACKUP.markBackedUp(id);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return out;
}

return {
  listPackages: listPackages,
  createPackage: createPackage,
  getPackage: getPackage,
  updatePackage: updatePackage,
  saveCharacterCard: saveCharacterCard,
  getCharacterCard: getCharacterCard,
  listCharacterCards: listCharacterCards,
  saveData: saveData,
  getData: getData,
  getCast: getCast,
  setCharTier: setCharTier,
  deleteCharacterCard: deleteCharacterCard,
  deletePackage: deletePackage,
  wipeOutputs: wipeOutputs,
  exportPackage: exportPackage,
  DATA_KEYS: DATA_KEYS
};
})();
