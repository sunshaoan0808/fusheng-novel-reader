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
  if(!ok) return false;
  try{
    if(typeof RP_STORE !== "undefined"){
      RP_STORE.cacheSet(key, json);
      RP_STORE.syncBig(key, json);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return ok;
}
function _storeGet(key){
  if(typeof RP_STORE !== "undefined"){
    var s = (RP_STORE.getSyncStrict || RP_STORE.getSync || RP_STORE.cacheGet).call(RP_STORE, key);
    if(s != null) return s;
  }
  return localStorage.getItem(key);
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
  "openings", "unanchored", "change_log", "char_backups", "ledger", "cast",
  "timeline", "char_events"];

/* F-I2（安全审计 P2）: 角色名来自导入包/外部文件，既是存储键的一部分，又被当
 * 对象键用。统一做「名字规整」，校验不过返回 ""（调用方跳过该角色）：
 *  - 限长 64，过滤控制字符（含 \u0000）与首尾空白
 *  - 拒绝空名、含 / \ ..（路径式注入）、含 _char_（混淆键结构）
 *  - 拒绝 __proto__ / constructor / prototype（对象键原型污染）
 * 不静默改名：改名会让卡/档位的归属串位。 */
var CHAR_NAME_MAX = 64;
function safeCharName(name){
  if(typeof name !== "string" && typeof name !== "number") return "";
  var s = String(name).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if(!s || s.length > CHAR_NAME_MAX) return "";
  if(s.indexOf("/") >= 0 || s.indexOf("\\") >= 0 || s.indexOf("..") >= 0) return "";
  if(s.indexOf("_char_") >= 0) return "";
  if(s === "__proto__" || s === "constructor" || s === "prototype") return "";
  return s;
}
/* F-I2: 拼进存储键前编码。常规名字（中文/字母数字/空格/常用标点）保持原键，
 * 老包照旧可读；含 % " ' & 等会改变键结构的字符一律 encodeURIComponent。 */
function charKeyName(name){
  var s = String(name == null ? "" : name);
  if(/^[A-Za-z0-9\u3400-\u9fff\u3000-\u303f\uff00-\uffef .·_\-]+$/.test(s)) return s;
  return encodeURIComponent(s);
}
function _charKey(pkgId, name){ return PREFIX + pkgId + "_char_" + charKeyName(name); }

/* F-I2: 导入包里的角色对象按白名单重建（只留 meta 名单真正用的字段），
 * 类型/长度逐项校验；返回 null = 该条目不合规，导入方跳过并计数。 */
function sanitizeImportCharacter(c){
  if(!c || typeof c !== "object" || Array.isArray(c)) return null;
  var name = safeCharName(c.name);
  if(!name) return null;
  /* F-I2: 结果对象的原型显式锁在 Object.prototype（白名单拷贝不搬 __proto__，
   * 这里再把原型定死，源包里的 __proto__/constructor 无论如何碰不到原型链） */
  var out = Object.create(Object.prototype);
  out.name = name;
  out.aliases = (Array.isArray(c.aliases) ? c.aliases : []).filter(function(a){
    return typeof a === "string" && a.length > 0 && a.length <= CHAR_NAME_MAX;
  }).map(function(a){
    return a.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  }).filter(function(a){
    return a && a !== name;
  }).filter(function(a, i, arr){
    return arr.indexOf(a) === i;   /* F-I2: 别名去重（同名重复占名额没有意义） */
  }).slice(0, 20);
  var imp = Number(c.importance);
  out.importance = (isFinite(imp) && imp > 0) ? Math.min(10, Math.max(1, Math.round(imp))) : 5;
  var cnt = Number(c.count);
  out.count = (isFinite(cnt) && cnt > 0) ? Math.min(1000000, Math.floor(cnt)) : 0;
  if(typeof c.reason === "string") out.reason = c.reason.slice(0, 200);
  if(c.tier === "supporting" || c.tier === "lead") out.tier = c.tier;
  if(c.manualFine === true) out.manualFine = true;
  return out;
}
/* F-I2: 限角色数（默认 200，硬上限同值）；重名去重。 */
var IMPORT_CHAR_MAX = 200;
function sanitizeImportCharacters(list, max){
  var cap = parseInt(max, 10);
  if(!(cap > 0)) cap = IMPORT_CHAR_MAX;
  cap = Math.min(cap, IMPORT_CHAR_MAX);
  var out = [], skipped = 0, seen = Object.create(null);
  (Array.isArray(list) ? list : []).forEach(function(c){
    var s = sanitizeImportCharacter(c);
    if(!s || seen[s.name] || out.length >= cap){ skipped++; return; }
    seen[s.name] = 1;
    out.push(s);
  });
  return { characters: out, skipped: skipped };
}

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
  return _storeSet(INDEX_KEY, JSON.stringify(idx));
}

function createPackage(novelName, opts){
  /* opts.id: 内置剧本包用固定 id，保证每次升级重新 seed 时幂等、不重复建包。 */
  var o = (opts && typeof opts === "object") ? opts : {};
  var id = (o.id && /^pkg_[A-Za-z0-9_]{1,80}$/.test(String(o.id))) ? String(o.id)
    : "pkg_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6);
  if(o.id && getPackage(id)) return getPackage(id);
  var pkg = {
    id: id,
    novel: novelName,
    created: Date.now(),
    characters: [],  // [{name, aliases, importance, count}]
    // 角色卡、关系、剧情存分开的 key
  };
  if(o.builtin) pkg.builtin = true;
  var idx = listPackages().filter(function(x){ return x.id !== id; });
  idx.push({id: id, novel: novelName, created: pkg.created, charCount: 0});
  saveIndex(idx);
  _storeSet(PREFIX + id + "_meta", JSON.stringify(pkg));
  return pkg;
}

function getPackage(id){
  var raw = _storeGet(PREFIX + id + "_meta");
  return JSON.parse(raw || "null");
}

function updatePackage(pkg){
  if(!pkg || !pkg.id || !Array.isArray(pkg.characters)) return false;
  var idx = listPackages();
  var item = idx.find(function(x){ return x.id === pkg.id; });
  if(item){
    item.charCount = pkg.characters.length;
    item.updated = Date.now();
  }
  var key = PREFIX + pkg.id + "_meta";
  var old = _storeGet(key);
  if(!_storeSet(key, JSON.stringify(pkg))) return false;
  if(item && !saveIndex(idx)){
    if(old != null) _storeSet(key, old);
    return false;
  }
  return true;
}

// 角色卡
function saveCharacterCard(pkgId, name, card){
  var n = safeCharName(name);
  if(!n) return false;   /* F-I2: 非法名不落盘 */
  _storeSet(_charKey(pkgId, n), JSON.stringify(card));
  return true;
}

function getCharacterCard(pkgId, name){
  var n = safeCharName(name);
  if(!n){
    /* 旧包/外部数据里的不规范名字：只读兜底（不新建），不因为收紧校验丢历史卡 */
    if(name == null || String(name) === "") return null;
    n = String(name);
  }
  try{
    var raw = _storeGet(_charKey(pkgId, n));
    if(raw == null && charKeyName(n) !== n) raw = _storeGet(PREFIX + pkgId + "_char_" + n);
    return JSON.parse(raw || "null");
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
  _storeDel(_charKey(pkgId, name));
  /* 老包可能仍用未编码键（特殊字符名），一起清 */
  var n = String(name == null ? "" : name);
  if(charKeyName(n) !== n) _storeDel(PREFIX + pkgId + "_char_" + n);
  return true;
}

function deletePackage(id){
  var pkg = getPackage(id);
  // 已知 key 全点名（不依赖 localStorage 枚举：搬到 IDB/文件层的键枚举不到）
  var keys = [PREFIX + id + "_meta"];
  DATA_KEYS.forEach(function(k){ keys.push(PREFIX + id + "_" + k); });
  ((pkg && pkg.characters) || []).forEach(function(c){
    if(c && c.name) keys.push(_charKey(id, c.name));
  });
  // 兜底：localStorage 里还能枚举到的同前缀键
  try{
    for(var i = 0; i < localStorage.length; i++){
      var k = localStorage.key(i);
      if(k && k.indexOf(PREFIX + id + "_") === 0 && keys.indexOf(k) < 0) keys.push(k); /* P2 F-G1 前缀带分隔防误删他包 */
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
    if(c && c.name) keys.push(_charKey(id, c.name));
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
/* F-E5（安全审计 P2 观察）: ledger.facts[].quote 是蒸馏时摘的原文证据，导出备份
 * 默认不带——它让包体量随书稿膨胀，也是原文的二次扩散（体量/版权面）。
 * 需要完整证据链时传 {includeQuotes:true}。返回被剥掉的条数，便于调用方回报。 */
function stripLedgerQuotes(ledger){
  if(!ledger || typeof ledger !== "object") return 0;
  var facts = ledger.facts;
  if(!facts || typeof facts !== "object") return 0;
  var n = 0;
  Object.keys(facts).forEach(function(ch){
    var arr = facts[ch];
    if(!Array.isArray(arr)) return;
    arr.forEach(function(f){
      if(f && typeof f === "object" && Object.prototype.hasOwnProperty.call(f, "quote")){
        delete f.quote; n++;
      }
    });
  });
  return n;
}

function exportPackage(id, opts){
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
  /* F-E5: 默认不带证据原文（getData 已解析出新对象，删字段不影响包内存储） */
  if(!(opts && opts.includeQuotes === true)) stripLedgerQuotes(out.ledger);
  /* F-P2: 角色名作对象键，用 null 原型字典兜住 __proto__/constructor 这类名字 */
  out.characters = Object.create(null);
  pkg.characters.forEach(function(c){
    if(c && c.name) out.characters[c.name] = getCharacterCard(id, c.name);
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
  stripLedgerQuotes: stripLedgerQuotes,
  DATA_KEYS: DATA_KEYS,
  safeCharName: safeCharName,
  charKeyName: charKeyName,
  sanitizeImportCharacter: sanitizeImportCharacter,
  sanitizeImportCharacters: sanitizeImportCharacters,
  IMPORT_CHAR_MAX: IMPORT_CHAR_MAX
};
})();
