/* 恢复与冲突合并 (B6, 2026-12-13)
 * 审计 §5.5：恢复必须先快照，再按域写入 + 回读比对；任一域失败即停，绝不半覆盖。
 * 本层只做"校验之后的落域"，不复用 B5 自动备份策略，也不碰 UI（B4 只负责调用与展示）：
 *   restore(bytes, opts) = verify+unpack -> pre-restore 快照(collect/serialize/pack/桥写/读回校验)
 *                        -> 按域合并写入(cards->packages->chats->saves->memories->lore->config/prefs->其余)
 *                        -> 逐键回读比对 -> 清 getHist 解析缓存 -> 返回 rollback 入口。
 *
 * 合并矩阵（§5.5；偏离/降级一律写进 result.notes，不静默）：
 *   · 聊天（同 key）：默认覆盖；keepBoth=true 时导入键改名 …__restored_<ts>，原聊天不动。
 *   · 平行存档：按 id 合并、追加不删，同 id 取 ts 较新者；nd_branchsrc 逐键补缺。
 *   · 长期记忆：short 按 id 并集去重；event3/record3 按 id（updatedAt 新者胜）；
 *     profile3 事实按文本并集；其余字段空不覆盖非空。
 *   · 角色卡：同名/同 id 且内容不同 -> 保留两者（导入卡名加后缀；id 撞了才加后缀），绝不静默覆盖。
 *   · 剧本包：按 pkgId 覆盖，索引 nd_package_index 按 id 并集。
 *   · 配置/偏好：逐字段合并，空值不覆盖非空（被 __redacted 的 Key 就是空串，天然不覆盖）。
 *   · 世界书：条目按标题/首个触发词覆盖，内容全等去重。
 * 版本/schema 不符、篡改包 -> verify 阶段抛错，**零存储写入**（快照也不会写）。
 * 已知偏离（均写进 notes，不静默）：schema 只认完全相等，旧版包迁移器尚未实现；
 * 包内 blobs/* 附件不写回（当前 App 打包不产生附件）；单项 scope 是"存储键"粒度。
 * 写入期失败（配额/IO）-> resolve {ok:false, snapshot, rollback, written}，不抛到 UI；
 * rollback() 读回快照后按原样覆盖并删除快照外的新键，把受影响域退回恢复前。
 * Node 测试可注入 storage / store / bridge / b1 / pkg（见 opts）。 */
var RP_BACKUP_RESTORE = (function(){
"use strict";
var SNAPSHOT_PREFIX = "pre-restore-";
var RESTORE_SEP = "__restored_";
var WRITE_ORDER = ["cards", "packages", "chats", "saves", "memories", "lore", "config", "prefs"];
var KNOWN_DOMAINS = { cards: 1, packages: 1, chats: 1, saves: 1, memories: 1, lore: 1,
  config: 1, prefs: 1, personas: 1, study: 1, assets: 1, wallpapers: 1,
  asst: 1, classics: 1, runtime: 1, logs: 1, uploads: 1, soulbak: 1, raw: 1 };
var CHATISH = /^nd_(chat|group|hoststate_v1|travchat|travws|trav)_/;
var BACKUP_STATE_PREFIX = "nd_backup_";
var STORE_MARKER = /^(nd_idbidx_|nd_idbcopied_|nd_fileidx_|nd_store_v$)/;

/* ---------- 依赖解析：浏览器全局 / node 注入同名全局均可 ---------- */
function _global(name){
  try{ if(typeof window !== "undefined" && window && window[name]) return window[name]; }catch(e){ /* 忽略：不可用就退回下一层 */ }
  try{ if(typeof globalThis !== "undefined" && globalThis[name]) return globalThis[name]; }catch(e){ /* 忽略：不可用就退回下一层 */ }
  return null;
}
function fail(msg, code){ var e = new Error(msg); if(code) e.code = code; return e; }
function _now(){ try{ return Date.now(); }catch(e){ return 0; } }
function pad2(n){ return n < 10 ? "0" + n : "" + n; }
function stampOf(ms){
  var d = new Date(Number(ms) || _now());
  return "" + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate())
    + "-" + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
}
function clone(v){
  if(v == null || typeof v !== "object") return v;
  try{ return JSON.parse(JSON.stringify(v)); }catch(e){ return v; }
}
function parseSafe(raw){
  if(raw == null) return null;
  if(typeof raw !== "string") return raw;
  var t = String(raw).trim();
  if(!t) return "";
  try{ return JSON.parse(t); }catch(e){ return raw; }
}
function isPlainObj(v){ return !!v && typeof v === "object" && !(v instanceof Array); }
function isEmpty(v){
  if(v == null) return true;
  if(typeof v === "string") return v.trim() === "";
  if(v instanceof Array) return v.length === 0;
  return false;
}
function deepEqual(a, b){
  if(a === b) return true;
  if(a == null || b == null) return false;
  if(typeof a !== typeof b) return false;
  if(typeof a !== "object"){
    return (typeof a === "number" && typeof b === "number" && isNaN(a) && isNaN(b));
  }
  var aa = a instanceof Array, bb = b instanceof Array;
  if(aa !== bb) return false;
  if(aa){
    if(a.length !== b.length) return false;
    for(var i = 0; i < a.length; i++){ if(!deepEqual(a[i], b[i])) return false; }
    return true;
  }
  var ka = Object.keys(a), kb = Object.keys(b);
  if(ka.length !== kb.length) return false;
  for(var j = 0; j < ka.length; j++){
    var k = ka[j];
    if(!(k in b)) return false;
    if(!deepEqual(a[k], b[k])) return false;
  }
  return true;
}
function serializeVal(v){ return (typeof v === "string") ? v : JSON.stringify(v); }

/* ---------- 存储读写（沿用既有写路径：LS 先写 + RP_STORE cacheSet/syncBig） ---------- */
function _storageOf(opts){
  if(opts && opts.storage) return opts.storage;
  try{ if(typeof localStorage !== "undefined") return localStorage; }catch(e){ /* 忽略：不可用就退回下一层 */ }
  return null;
}
function _readRaw(ctx, key, opts){
  opts = opts || {};
  var store = ctx.store, st = ctx.storage;
  /* 回读校验必须绕过 MEM；恢复合并仍可先走同步快路径。 */
  if(opts.persistent && store && store.getItemAsync){
    return Promise.resolve().then(function(){ return store.getItemAsync(key); }).then(function(v){
      return v == null ? null : v;
    });
  }
  try{ if(store && store.getSync){ var v = store.getSync(key); if(v != null) return Promise.resolve(v); } }catch(e){ /* 忽略：不可用就退回下一层 */ }
  try{ if(st && st.getItem){ var lv = st.getItem(key); if(lv != null) return Promise.resolve(lv); } }catch(e){ /* 忽略：不可用就退回下一层 */ }
  try{
    if(store && store.getItemAsync)
      return Promise.resolve().then(function(){ return store.getItemAsync(key); }).then(function(v){ return v == null ? null : v; });
  }catch(e){ /* 忽略：不可用就退回下一层 */ }
  return Promise.resolve(null);
}
function _writeRaw(ctx, key, str){
  var st = ctx.storage, store = ctx.store;
  var hadOld = false, old = null;
  if(st && st.getItem){
    try{ old = st.getItem(key); hadOld = old != null; }catch(e){
      return Promise.reject(fail("读取旧值失败：" + key + "（" + (e && e.message || e) + "）", "read"));
    }
  }
  /* 主题、偏好和聊天配置仍有同步 localStorage 消费方。先把同一份值写入
   * 这个通道，再更新 RP_STORE；否则 IDB 回读会成功但页面/重启仍读旧 LS。 */
  if(st && st.setItem){
    try{ st.setItem(key, str); }
    catch(e){ return Promise.reject(fail("写入存储失败：" + key + "（" + (e && e.message || e) + "）", "write")); }
  }
  if(store && store.setItemAsync){
    return Promise.resolve().then(function(){ return store.setItemAsync(key, str); }).then(function(){
      try{ if(store.cacheSet) store.cacheSet(key, str); }catch(e){ /* 缓存失败不改变已写入结果 */ }
      return str;
    }, function(e){
      /* IDB/文件层失败时撤销刚写的 LS，避免两层继续分裂。 */
      if(st && st.setItem){
        try{ if(hadOld) st.setItem(key, old); else if(st.removeItem) st.removeItem(key); }catch(_){ /* 保留原始写失败 */ }
      }
      throw fail("写入存储失败：" + key + "（" + (e && e.message || e) + "）", "write");
    });
  }
  if(!st) return Promise.reject(fail("没有可用的 localStorage（无法写入 " + key + "）。", "nostorage"));
  try{ if(store && store.cacheSet) store.cacheSet(key, str); }catch(e){ /* 缓存失败不改变已写入结果 */ }
  return Promise.resolve(str);
}
function _removeRaw(ctx, key){
  var st = ctx.storage, store = ctx.store;
  return Promise.resolve().then(function(){
    if(store && store.removeItemAsync) return store.removeItemAsync(key);
    st.removeItem(key);
    if(store && store.evictFile) return store.evictFile(key);
  }).then(function(){
    /* 不能走容错读取：读失败不代表键不存在。 */
    if(st && st.getItem(key) != null) throw Error("本地键仍存在");
    if(store && store.getItemAsync) return store.getItemAsync(key);
    if(!st || (store && store.removeItemAsync)) throw Error("无法核实持久化删除");
  }).then(function(value){
    if(value != null) throw Error("存储键仍存在");
  }).catch(function(e){
    throw fail("回滚删除失败：" + key + "（" + (e && e.message || e) + "）", "prune-remove");
  });
}

/* ---------- 合并：角色卡 ---------- */
function mergeCards(cur, inc, opts){
  opts = opts || {};
  var list = Array.isArray(cur) ? cur.map(clone) : [];
  var added = 0, same = 0, kept = 0;
  (Array.isArray(inc) ? inc : []).forEach(function(card){
    if(!card || typeof card !== "object") return;
    var hits = list.filter(function(x){
      if(!x || typeof x !== "object") return false;
      if(card.id != null && x.id != null && String(x.id) === String(card.id)) return true;
      return !!card.name && String(x.name || "") === String(card.name);
    });
    if(!hits.length){ list.push(clone(card)); added++; return; }
    if(hits.some(function(x){ return deepEqual(x, card); })){ kept++; return; }
    if(opts.overwriteSameName){
      var idx = list.indexOf(hits[0]);
      if(idx >= 0){ list[idx] = clone(card); same++; return; }
    }
    /* 同名/同 id 不同内容：保留两者，导入卡加后缀，绝不静默覆盖 */
    var copy = clone(card);
    var suffix = "（恢复 " + String(opts.stamp || "") + "）";
    if(copy.name) copy.name = String(copy.name) + suffix;
    if(copy.id != null && hits.some(function(x){ return x.id != null && String(x.id) === String(copy.id); }))
      copy.id = String(copy.id) + RESTORE_SEP + String(opts.stamp || "");
    list.push(copy); added++;
  });
  return { value: list, added: added, overwritten: same, deduped: kept };
}

/* ---------- 合并：平行存档 ---------- */
function mergeSaveSlots(cur, inc){
  var list = Array.isArray(cur) ? cur.map(clone) : [];
  var byId = {}, added = 0, replaced = 0, skipped = 0;
  list.forEach(function(s, i){ if(s && s.id != null) byId[String(s.id)] = i; });
  (Array.isArray(inc) ? inc : []).forEach(function(s){
    if(!s || typeof s !== "object") return;
    var id = (s.id != null) ? String(s.id) : "";
    if(id && byId[id] != null){
      var old = list[byId[id]];
      if((Number(s.ts) || 0) > (Number(old && old.ts) || 0)){ list[byId[id]] = clone(s); replaced++; }
      else skipped++;
      return;
    }
    if(id) byId[id] = list.length;
    list.push(clone(s)); added++;
  });
  return { value: list, added: added, replaced: replaced, skipped: skipped };
}

/* ---------- 合并：长期记忆（short 并集 / event/record 按 id / 事实并集） ---------- */
function _mergeByKey(curArr, incArr, keyOf, newer){
  var out = Array.isArray(curArr) ? curArr.map(clone) : [];
  var idx = {};
  out.forEach(function(e, i){ var k = keyOf(e); if(k) idx[k] = i; });
  var added = 0, replaced = 0;
  (Array.isArray(incArr) ? incArr : []).forEach(function(e){
    if(!e || typeof e !== "object") return;
    var k = keyOf(e);
    if(k && idx[k] != null){
      var old = out[idx[k]];
      if(newer ? newer(e, old) : false){ out[idx[k]] = clone(e); replaced++; }
      return;
    }
    if(k) idx[k] = out.length;
    out.push(clone(e)); added++;
  });
  return { value: out, added: added, replaced: replaced };
}
function mergeMemory(cur, inc){
  if(!isPlainObj(inc)) return { value: clone(inc), added: 0, replaced: 0 };
  if(!isPlainObj(cur)) return { value: clone(inc), added: 0, replaced: 0 };
  var out = clone(cur), n = {};
  /* short: {id,time,fact,view}，按 id 并集去重（无 id 的退回事实文本） */
  var rShort = _mergeByKey(out.short, inc.short, function(e){
    if(!e) return "";
    if(e.id != null) return "id:" + e.id;
    return "f:" + String(e.fact || "") + "|" + String(e.time || "");
  });
  if(rShort.added || rShort.replaced) out.short = rShort.value;
  /* profile3: 事实（entry.fact 为真）按文本并集；稳定事实按 id */
  var rProf = _mergeByKey(out.profile3, inc.profile3, function(e){
    if(!e) return "";
    if(e.fact) return "fact:" + String(e.text || "").trim();
    if(e.id != null) return "id:" + e.id;
    return "t:" + String(e.text || "").trim();
  }, function(a, b){ return (Number(a.updatedAt) || 0) > (Number(b.updatedAt) || 0); });
  if(rProf.added || rProf.replaced) out.profile3 = rProf.value;
  var rEv = _mergeByKey(out.event3, inc.event3, function(e){ return e && e.id != null ? "id:" + e.id : ""; },
    function(a, b){ return (Number(a.updatedAt) || 0) > (Number(b.updatedAt) || 0); });
  if(rEv.added || rEv.replaced) out.event3 = rEv.value;
  var rRec = _mergeByKey(out.record3, inc.record3, function(e){ return e && e.id != null ? "id:" + e.id : ""; },
    function(a, b){ return (Number(a.updatedAt) || 0) > (Number(b.updatedAt) || 0); });
  if(rRec.added || rRec.replaced) out.record3 = rRec.value;
  /* 其余标量/字段：空不覆盖非空 */
  Object.keys(inc).forEach(function(k){
    if(k === "short" || k === "profile3" || k === "event3" || k === "record3") return;
    var iv = inc[k];
    if(isEmpty(iv)) return;
    if(isPlainObj(iv) && isPlainObj(out[k])){ out[k] = mergeConfig(out[k], iv); return; }
    if(iv instanceof Array && out[k] instanceof Array){ out[k] = _mergeArrays(out[k], iv); return; }
    out[k] = clone(iv);
  });
  n.shortAdded = rShort.added; n.eventAdded = rEv.added; n.recordAdded = rRec.added;
  n.factAdded = rProf.added; n.replaced = rShort.replaced + rProf.replaced + rEv.replaced + rRec.replaced;
  return { value: out, added: n.shortAdded + n.eventAdded + n.recordAdded + n.factAdded, details: n };
}
function _mergeArrays(cur, inc){
  var out = Array.isArray(cur) ? cur.map(clone) : [];
  (Array.isArray(inc) ? inc : []).forEach(function(v){
    if(!out.some(function(x){ return deepEqual(x, v); })) out.push(clone(v));
  });
  return out;
}

/* ---------- 合并：世界书 ---------- */
function _loreIdent(e){
  if(!e || typeof e !== "object") return "";
  var t = String(e.title || e.name || e.comment || "").trim();
  if(t) return "t:" + t;
  var ks = e.keys || e.key;
  if(Array.isArray(ks) && ks.length){
    var first = String(ks[0] == null ? "" : ks[0]).trim();
    if(first) return "k:" + first;
  }
  return "";
}
function mergeLore(cur, inc){
  var list = Array.isArray(cur) ? cur.map(clone) : [];
  var idx = {};
  list.forEach(function(e, i){ var k = _loreIdent(e); if(k) idx[k] = i; });
  var added = 0, replaced = 0, deduped = 0;
  (Array.isArray(inc) ? inc : []).forEach(function(e){
    if(!e || typeof e !== "object") return;
    var key = _loreIdent(e);
    if(key && idx[key] != null){ list[idx[key]] = clone(e); replaced++; return; }
    if(list.some(function(x){ return String(x && x.content || "") !== "" && String(x.content || "") === String(e.content || "")
      && String(x.title || x.name || "") === String(e.title || e.name || ""); })){ deduped++; return; }
    if(list.some(function(x){ return deepEqual(x, e); })){ deduped++; return; }
    if(key) idx[key] = list.length;
    list.push(clone(e)); added++;
  });
  return { value: list, added: added, replaced: replaced, deduped: deduped };
}

/* ---------- 合并：配置/偏好（逐字段，空不覆盖非空） ---------- */
function mergeConfig(cur, inc){
  if(!isPlainObj(inc)) return isEmpty(inc) ? clone(cur) : clone(inc);
  if(!isPlainObj(cur)) return clone(inc);
  var out = clone(cur);
  Object.keys(inc).forEach(function(k){
    var iv = inc[k];
    if(isEmpty(iv)) return;
    if(isPlainObj(iv) && isPlainObj(out[k])){ out[k] = mergeConfig(out[k], iv); return; }
    out[k] = clone(iv);
  });
  return out;
}
function _hasText(v){ return v != null && String(v).trim() !== ""; }
function _configArrayMatch(cur, item, index){
  if(!Array.isArray(cur)) return null;
  var fields = ["id", "pid", "name"];
  for(var f = 0; f < fields.length; f++){
    var field = fields[f];
    if(item && item[field] != null){
      for(var i = 0; i < cur.length; i++){
        if(cur[i] && cur[i][field] != null && String(cur[i][field]) === String(item[field])) return cur[i];
      }
    }
  }
  return cur[index] || null;
}
/* 配置恢复的安全变体：脱敏备份的空 key 不能把已有凭证绑定到来包的 base/keyBase。
 * 数组仍保持旧的整数组替换语义，但逐项保护厂家记录里的绑定地址。 */
function mergeConfigSecure(cur, inc){
  if(Array.isArray(inc)){
    var arr = inc.map(clone);
    if(!Array.isArray(cur)) return arr;
    for(var i = 0; i < inc.length; i++){
      if(!isPlainObj(inc[i])) continue;
      var old = _configArrayMatch(cur, inc[i], i);
      if(isPlainObj(old)) arr[i] = mergeConfigSecure(old, inc[i]);
    }
    return arr;
  }
  if(!isPlainObj(inc)) return isEmpty(inc) ? clone(cur) : clone(inc);
  if(!isPlainObj(cur)) return clone(inc);
  var out = clone(cur);
  Object.keys(inc).forEach(function(k){
    var iv = inc[k];
    if(isEmpty(iv)) return;
    if(isPlainObj(iv) && isPlainObj(out[k])){ out[k] = mergeConfigSecure(out[k], iv); return; }
    if(Array.isArray(iv)){ out[k] = mergeConfigSecure(out[k], iv); return; }
    out[k] = clone(iv);
  });
  /* 默认备份把 key 清空并标记 __redacted；保持本机地址与 key 归属，
   * 否则恶意包可写入 base/keyBase，随后复用本机 Key 向攻击者发请求。 */
  if(_hasText(cur.key) && !_hasText(inc.key)){
    if(Object.prototype.hasOwnProperty.call(cur, "base")) out.base = clone(cur.base);
    if(Object.prototype.hasOwnProperty.call(cur, "keyBase")) out.keyBase = clone(cur.keyBase);
    else delete out.keyBase;
  }
  return out;
}
/* 非核心域与未来 raw 键采用保守策略：本机已有标量优先，数组并集，对象只补缺。
 * 这样恢复旧包不会静默抹掉本机新增数据，同时空目标仍能完整导入。 */
function mergePreserveArray(cur, inc){
  var out = Array.isArray(cur) ? cur.map(clone) : [];
  (Array.isArray(inc) ? inc : []).forEach(function(v){
    var id = v && typeof v === "object" && (v.id != null ? String(v.id) : (v.key != null ? String(v.key) : ""));
    var exists = out.some(function(x){
      if(deepEqual(x, v)) return true;
      if(!id || !x || typeof x !== "object") return false;
      var xid = x.id != null ? String(x.id) : (x.key != null ? String(x.key) : "");
      return xid && xid === id;
    });
    if(!exists) out.push(clone(v));
  });
  return out;
}
function mergePreserve(cur, inc){
  if(cur == null || isEmpty(cur)) return clone(inc);
  if(Array.isArray(cur) && Array.isArray(inc)) return mergePreserveArray(cur, inc);
  if(isPlainObj(cur) && isPlainObj(inc)){
    var out = clone(cur);
    Object.keys(inc).forEach(function(k){
      if(!(k in out) || isEmpty(out[k])) out[k] = clone(inc[k]);
      else if(isPlainObj(out[k]) && isPlainObj(inc[k])) out[k] = mergePreserve(out[k], inc[k]);
      else if(Array.isArray(out[k]) && Array.isArray(inc[k])) out[k] = mergePreserveArray(out[k], inc[k]);
    });
    return out;
  }
  return clone(cur);
}

/* ---------- 依赖与上下文 ---------- */
function _b1Of(opts){
  if(opts && opts.b1) return opts.b1;
  try{ if(typeof RP_BACKUP !== "undefined" && RP_BACKUP) return RP_BACKUP; }catch(e){ /* 忽略：不可用就退回下一层 */ }
  return _global("RP_BACKUP");
}
function _pkgOf(opts){
  if(opts && opts.pkg) return opts.pkg;
  try{ if(typeof RP_BACKUP_PKG !== "undefined" && RP_BACKUP_PKG) return RP_BACKUP_PKG; }catch(e){ /* 忽略：不可用就退回下一层 */ }
  return _global("RP_BACKUP_PKG");
}
function _bridgeOf(opts){
  if(opts && opts.bridge) return opts.bridge;
  try{ if(typeof RP_BACKUP_BRIDGE !== "undefined" && RP_BACKUP_BRIDGE) return RP_BACKUP_BRIDGE; }catch(e){ /* 忽略：不可用就退回下一层 */ }
  return _global("RP_BACKUP_BRIDGE");
}
function _ctx(opts){
  var b1 = _b1Of(opts), pkg = _pkgOf(opts);
  if(!b1 || typeof b1.collect !== "function") throw fail("采集组件未加载（缺少 RP_BACKUP）。", "nolib");
  if(!pkg || typeof pkg.unpackBackup !== "function") throw fail("打包/校验组件未加载（缺少 RP_BACKUP_PKG）。", "nolib");
  return { b1: b1, pkg: pkg, bridge: _bridgeOf(opts), storage: _storageOf(opts),
    store: (opts.store || _global("RP_STORE")) || null };
}
function _clearCaches(ctx){
  var out = { histCache: false, storeMem: "none", needsReload: true };
  try{
    /* getHist 是 app_chat_core.js 的顶层 const（全局词法作用域），bare 访问在浏览器可用；
     * node 测试里未声明时 typeof 安全返回 undefined。 */
    if(typeof getHist === "function"){ getHist.__cache = { raw: null, data: null }; out.histCache = true; }
  }catch(e){ /* 忽略：不可用就退回下一层 */ }
  try{
    /* RP_STORE 没有导出整表清空 MEM 的 API，只有 cacheSet/cacheGet。写键时已同步 cacheSet，
     * 所以这里只能记"写过的键已刷新"；整表重建（warmCache）会与异步 syncBig 抢 IDB 旧值，
     * 故意不在这里调用，改为让 UI 提示刷新/重开聊天。 */
    if(ctx.store) out.storeMem = (typeof ctx.store.cacheSet === "function") ? "written-keys-refreshed" : "no-setter";
  }catch(e){ /* 忽略：不可用就退回下一层 */ }
  return out;
}

/* ---------- 作用域筛选（full / 按角色 / 单项） ---------- */
var CHAR_DOMAINS = { cards: 1, chats: 1, saves: 1, memories: 1, lore: 1 };
/* 穿越会话的键是 nd_trav_<travId> / nd_travchat_<travId> / nd_travws_<travId> / nd_mem2_trav_<travId>，
 * 键名里没有角色名；按角色恢复必须先从包内会话对象的 charName 反查 travId，再补这些键。 */
function _charScopeExtras(unpacked, ch){
  var extra = {};
  var chats = (unpacked && unpacked.domains && unpacked.domains.chats && unpacked.domains.chats.keys) || {};
  Object.keys(chats).forEach(function(k){
    if(k.indexOf("nd_trav_") !== 0) return;
    var s = chats[k];
    if(!s || typeof s !== "object" || s instanceof Array) return;
    if(String(s.charName == null ? "" : s.charName).trim() !== ch) return;
    var tid = String(s.id != null ? s.id : k.slice(8));
    if(!tid) return;
    extra["nd_trav_" + tid] = 1;
    extra["nd_travchat_" + tid] = 1;
    extra["nd_travws_" + tid] = 1;
    extra["nd_mem2_trav_" + tid] = 1;
    extra["nd_saves_nd_travchat_" + tid] = 1;
    extra["nd_statejournal_nd_travchat_" + tid] = 1;
    if(s.identityId) extra["nd_identity_" + s.identityId] = 1;
  });
  return extra;
}
function _selectPayload(unpacked, opts, notes){
  var scope = opts.scope || "full";
  Object.keys(unpacked.domains || {}).forEach(function(id){
    if(!KNOWN_DOMAINS[id]) throw fail("备份包含不支持的数据域：" + id + "，拒绝落盘。", "domain");
  });
  if(scope !== "full" && scope !== "character" && scope !== "item")
    throw fail("未知恢复范围：" + scope + "（full|character|item）", "badopt");
  var ch = String(opts.character == null ? "" : opts.character).trim();
  var itemKey = String(opts.itemKey == null ? "" : opts.itemKey);
  if(scope === "character" && !ch) throw fail("按角色恢复需要 opts.character（角色名）。", "badopt");
  if(scope === "item" && !itemKey) throw fail("单项恢复需要 opts.itemKey（存储键名）。", "badopt");
  var byDomain = {}, total = 0;
  var extra = (scope === "character") ? _charScopeExtras(unpacked, ch) : {};
  Object.keys(unpacked.domains || {}).forEach(function(id){
    var keys = (unpacked.domains[id] && unpacked.domains[id].keys) || {};
    var jobs = [];
    Object.keys(keys).forEach(function(k){
      if(String(k).indexOf(BACKUP_STATE_PREFIX) === 0 || STORE_MARKER.test(String(k))) return;
      if(scope === "item"){
        if(k !== itemKey) return;
      }else if(scope === "character"){
        if(!CHAR_DOMAINS[id]) return;
        if(id === "cards"){
          var arr = Array.isArray(keys[k]) ? keys[k] : [];
          var picked = arr.filter(function(c){
            var nm = String((c && c.name) || "");
            return nm === ch || nm.indexOf(ch) === 0;
          });
          if(!picked.length) return;
          jobs.push({ key: k, value: picked });
          return;
        }
        if(!extra[k] && String(k).indexOf(ch) < 0) return;
      }
      jobs.push({ key: k, value: keys[k] });
    });
    if(!jobs.length) return;
    byDomain[id] = jobs; total += jobs.length;
  });
  if(!total){
    if(opts.replaceAll && opts.skipSnapshot){
      notes.push("空恢复前快照：清理本次恢复涉及域中新增的键。");
      return { scope: scope, character: ch, itemKey: itemKey, byDomain: {} };
    }
    throw fail(scope === "item"
      ? ("备份包里没有键 " + itemKey + "，未写入任何数据。")
      : ("备份包里没有与「" + ch + "」相关的数据，未写入任何数据。"), "empty");
  }
  if(scope !== "full"){
    var rest = Object.keys(unpacked.domains || {}).filter(function(id){ return !byDomain[id]; });
    if(rest.length) notes.push("按范围跳过域：" + rest.join(" / "));
  }
  if(scope === "character")
    notes.push("按角色范围只覆盖角色卡/聊天/存档/记忆（含该角色的穿越会话组）；配置、偏好、剧本包等未选域不动。");
  if(scope === "item")
    notes.push("单项恢复是存储键粒度：若该键本身是整表（角色卡库/存档数组），仍按整表合并规则写入。");
  return { scope: scope, character: ch, itemKey: itemKey, byDomain: byDomain };
}

/* ---------- 恢复前快照 ---------- */
/* Counter separates restores even under a fixed clock; a per-load nonce also
 * reduces collisions across WebView reloads and older bridges that overwrite. */
var snapshotNonce = Math.random().toString(36).slice(2) || "0";
var snapshotSeq = 0;
function snapshotName(ms){
  return SNAPSHOT_PREFIX + stampOf(ms) + "-" + snapshotNonce + "-" + (++snapshotSeq).toString(36) + ".fusheng.zip";
}
function _snapshot(ctx, sel, opts, st){
  var now = opts.now != null ? opts.now : _now();
  var name = opts.snapshotName || snapshotName(now);
  /* 恢复前快照是回滚的完整安全边界，不能继承来包的脱敏口径：
   * 来包未带 Key/soul 时，回滚仍必须把本机原值写回。仅允许调用方显式关闭
   * 非敏感的 uploads；apiKeys/privateMemory 始终强制保留。 */
  var si = (opts.snapshotIncludes && typeof opts.snapshotIncludes === "object") ? opts.snapshotIncludes : {};
  var inc = { apiKeys: true, privateMemory: true,
    uploads: si.uploads === true, raw: si.raw !== false };
  return Promise.resolve(ctx.b1.collect({ storage: ctx.storage, store: ctx.store,
    extraKeys: opts.extraKeys || null, apiKeys: inc.apiKeys, privateMemory: inc.privateMemory,
    uploads: inc.uploads, raw: inc.raw })).then(function(col){
    var affected = Object.keys(sel.byDomain);
    if(sel.scope !== "full") col = ctx.b1.pick(col, { domains: affected });
    var hasData = Object.keys(col.domains || {}).some(function(id){
      return col.domains[id] && Object.keys(col.domains[id].keys || {}).length;
    });
    if(!hasData){
      /* ZIP 不能没有 data 文件：用会被恢复筛选器丢弃的内部哨兵承载空快照。 */
      var marker = BACKUP_STATE_PREFIX + "empty_snapshot";
      var markerText = JSON.stringify({ marker: true });
      col.domains = { raw: { id: "raw", label: "恢复空快照哨兵", keys: {}, count: 1,
        bytes: markerText.length, meta: null } };
      col.domains.raw.keys[marker] = true;
      col.counts = { raw: 1 };
      col.bytes = { total: markerText.length, byDomain: { raw: markerText.length } };
    }
    var ser = ctx.b1.serialize(col);
    return Promise.resolve(ctx.pkg.packBackup(ser, { includes: inc, now: now })).then(function(bytes){
      if(!ctx.bridge || typeof ctx.bridge.write !== "function")
        throw fail("没有原生备份桥，无法写恢复前快照（浏览器预览不支持）。", "no-bridge");
      return Promise.resolve(ctx.bridge.write(name, bytes)).then(function(w){
        var actualName = (w && w.name) || name;
        return Promise.resolve(ctx.bridge.read(actualName)).then(function(back){
          if(!back || !back.length) throw fail("恢复前快照读回为空：" + actualName, "snapshot");
          return Promise.resolve(ctx.pkg.verifyBackup(back)).then(function(v){
            return { name: actualName, bytes: back.length, verified: true,
              skipped: false, scoped: sel.scope !== "full", manifest: v.manifest };
          });
        });
      });
    });
  }).then(null, function(e){
    if(e && e.code === "no-bridge") throw e;
    throw fail("恢复前快照失败，已中止（未写入任何数据）：" + ((e && e.message) || e), "snapshot");
  });
}

/* ---------- 合并辅助：剧本包索引 / 分支来源 ---------- */
function _mergePackageIndex(cur, inc){
  var list = Array.isArray(cur) ? cur.map(clone) : [];
  var byId = {};
  list.forEach(function(x, i){ if(x && x.id != null) byId[String(x.id)] = i; });
  (Array.isArray(inc) ? inc : []).forEach(function(x){
    if(!x || typeof x !== "object" || x.id == null) return;
    var id = String(x.id);
    if(byId[id] != null){
      var old = list[byId[id]];
      Object.keys(x).forEach(function(k){ if(!isEmpty(x[k])) old[k] = clone(x[k]); });
    }else{ byId[id] = list.length; list.push(clone(x)); }
  });
  return list;
}
function _mergeBranchSrc(cur, inc){
  var out = isPlainObj(cur) ? clone(cur) : {};
  if(isPlainObj(inc)) Object.keys(inc).forEach(function(k){
    if(!(k in out) && !isEmpty(inc[k])) out[k] = clone(inc[k]);
  });
  return out;
}

/* ---------- 单键落域 ---------- */
function _applyKey(ctx, domainId, job, opts, st){
  var key = job.key, inc = job.value;
  return _readRaw(ctx, key).then(function(curRaw){
    var cur = (curRaw == null) ? null : parseSafe(curRaw);
    var now = st.stamp;
    var out = { key: key, value: inc, skip: false, merged: null, note: "" };
    if(opts.replaceAll){
      /* rollback：快照里的键按原样覆盖 */
      out.merged = null;
    }else if(domainId === "cards"){
      if(/^nd_(custom_chars|imported_cards)$/.test(key)){
        var rc = mergeCards(cur, inc, { overwriteSameName: !!opts.overwriteSameNameCard, stamp: now });
        out.value = rc.value;
        out.merged = { added: rc.added, overwritten: rc.overwritten, deduped: rc.deduped };
      }
    }else if(domainId === "packages"){
      if(key === "nd_package_index"){ out.value = _mergePackageIndex(cur, inc); out.merged = { indexMerged: 1 }; }
    }else if(domainId === "chats"){
      if(opts.keepBoth && CHATISH.test(key) && curRaw != null){
        out.key = key + RESTORE_SEP + now;
        out.note = "keepBoth：" + key + " -> " + out.key;
      }
    }else if(domainId === "saves"){
      if(/^nd_saves_/.test(key)){
        if(Array.isArray(inc)){
          var rs = mergeSaveSlots(cur, inc);
          out.value = rs.value;
          out.merged = { added: rs.added, replaced: rs.replaced, skipped: rs.skipped };
        }
      }else if(key === "nd_branchsrc"){
        out.value = _mergeBranchSrc(cur, inc); out.merged = { branchMerged: 1 };
      }
    }else if(domainId === "memories"){
      var rm = mergeMemory(cur, inc);
      out.value = rm.value; out.merged = rm.details || null;
    }else if(domainId === "lore"){
      if(Array.isArray(inc)){
        var rl = mergeLore(cur, inc);
        out.value = rl.value; out.merged = { added: rl.added, replaced: rl.replaced, deduped: rl.deduped };
      }else{
        out.value = mergeConfig(cur, inc);
      }
    }else if(domainId === "config"){
      out.value = mergeConfigSecure(cur, inc);
    }else if(domainId === "prefs"){
      out.value = mergeConfig(cur, inc);
    }else if(KNOWN_DOMAINS[domainId]){
      out.value = mergePreserve(cur, inc);
      out.note = "保留本机已有值并合并域：" + domainId + " / " + key;
    }else{
      throw fail("备份包含不支持的数据域：" + domainId + "，拒绝落盘。", "domain");
    }
    /* 无变化不写：避免无谓刷本地存储与 MEM 镜像 */
    if(!opts.replaceAll && out.key === key && deepEqual(cur, out.value)) return out;
    var str = serializeVal(out.value);
    return _writeRaw(ctx, out.key, str).then(function(){
      return _readRaw(ctx, out.key, { persistent: true });
    }).then(function(back){
      if(back !== str) throw fail("回读比对失败：" + out.key + "（写入 " + str.length + "B，读回 "
        + (back == null ? "null" : back.length + "B") + "）", "verify");
      if(out.note) st.notes.push(out.note);
      return out;
    });
  });
}

/* ---------- 按域顺序写入 ---------- */
function _applyAll(ctx, sel, opts, st){
  var order = [];
  WRITE_ORDER.forEach(function(id){ if(sel.byDomain[id]) order.push(id); });
  Object.keys(sel.byDomain).sort().forEach(function(id){ if(order.indexOf(id) < 0) order.push(id); });
  var written = {}, merged = {};
  function step(i){
    if(i >= order.length) return Promise.resolve({ written: written, merged: merged });
    var id = order[i], jobs = sel.byDomain[id], w = 0, m = {}, j = 0;
    function one(){
      if(j >= jobs.length){
        written[id] = w; merged[id] = m; st.written = written;
        return step(i + 1);
      }
      var job = jobs[j++];
      return _applyKey(ctx, id, job, opts, st).then(function(r){
        if(r && r.merged) Object.keys(r.merged).forEach(function(k){
          m[k] = (m[k] || 0) + (Number(r.merged[k]) || 0);
        });
        if(r && !r.skip) w++;
        return one();
      });
    }
    return one().catch(function(e){ e.domain = id; st.written = written; throw e; });
  }
  return Promise.resolve().then(function(){
    st.phase = "apply";
    return opts.replaceAll ? _pruneMissing(ctx, sel, opts.pruneDomains).then(function(){ return step(0); }) : step(0);
  });
}
/* rollback 用：删除快照里没有的键，把半恢复的新键清掉。
 * affected = 快照覆盖的域 ∪ 本次恢复尝试过的域（失败域之前/之后写入的新键也要清）。 */
function _pruneMissing(ctx, sel, domains){
  var affected = {}, inSnap = {}, all = [], removed = 0;
  Object.keys(sel.byDomain || {}).forEach(function(id){ affected[id] = 1; });
  (domains || []).forEach(function(id){ affected[id] = 1; });
  Object.keys(sel.byDomain || {}).forEach(function(id){
    inSnap[id] = {};
    (sel.byDomain[id] || []).forEach(function(j){ inSnap[id][j.key] = 1; });
  });
  /* B1 为采集容忍部分枚举失败。先严格取键，再交给 B1 展开索引、过滤内部键。 */
  try{
    var st = ctx.storage, store = ctx.store, keys = [];
    if(st && typeof st.length === "number"){
      var count = st.length;
      for(var i = 0; i < count; i++){
        var key = st.key(i);
        if(key == null) throw Error("无法读取键序号 " + i);
        keys.push(key);
      }
      st = { length: keys.length, key: function(i){ return keys[i]; } };
    }
    var list = store && (store.listKeys || store.keys || store.allKeys);
    if(typeof list === "function"){
      var raw = list.call(store);
      if(!raw || (typeof raw.length !== "number" && !raw[Symbol.iterator])) throw Error("存储键列表无效");
      var extra = Array.from(raw);
      store = { listKeys: function(){ return extra; } };
    }else if(!st) throw Error("没有可枚举的存储");
    all = ctx.b1.listKeys(st, store, null);
    if(!Array.isArray(all)) throw Error("键列表无效");
  }catch(e){ throw fail("回滚枚举失败：" + (e && e.message || e), "prune-list"); }
  var jobs = [];
  all.forEach(function(k){
    var d = null;
    try{ d = ctx.b1.domainOf(k); }
    catch(e){ throw fail("回滚枚举失败：" + k + "（" + (e && e.message || e) + "）", "prune-list"); }
    if(!d || !affected[d.id]) return;
    if(inSnap[d.id] && inSnap[d.id][k]) return;   /* 快照里有 -> 由写回覆盖，不删 */
    jobs.push(k);
  });
  return jobs.reduce(function(chain, k){
    return chain.then(function(){ return _removeRaw(ctx, k); }).then(function(){ return ++removed; });
  }, Promise.resolve(0));
}

/* ---------- 解包（含完整校验） ---------- */
function _unpack(ctx, input){
  var bytes = input;
  if(bytes && bytes.bytes && !bytes.length) bytes = bytes.bytes;   /* inspectFile 结果 */
  if(!bytes || !bytes.length) throw fail("没有备份包内容（bytes 为空）。", "empty");
  /* unpackBackup 内部跑完整 verify（manifest / schema / 逐文件 SHA-256 / manifestDigest），
   * 任一不符都在写任何存储之前抛错 -> 调用方看到的就是零写入。 */
  return Promise.resolve(ctx.pkg.unpackBackup(bytes)).then(function(u){
    var want = (ctx.b1.SCHEMA != null) ? ctx.b1.SCHEMA : ctx.pkg.SCHEMA;
    if(u.schema !== want)
      throw fail("备份包 schema " + u.schema + " 与当前数据层 " + want + " 不符，拒绝落盘"
        + (u.schema > want ? "（请升级 App 后再恢复）。" : "（旧版包迁移器未实现）。"), "schema");
    return u;
  });
}

/* ---------- rollback 入口（返回给 UI/失败结果） ---------- */
function _makeRollback(ctx, snap, opts, domains){
  return function retryRollback(){
    if(!snap || !snap.name) return Promise.reject(fail("没有可用的恢复前快照（当时无可快照数据）。", "nosnapshot"));
    if(!ctx.bridge || typeof ctx.bridge.read !== "function")
      return Promise.reject(fail("没有备份桥，无法读回快照。", "no-bridge"));
    return Promise.resolve(ctx.bridge.read(snap.name)).then(function(bytes){
      if(!bytes || !bytes.length) throw fail("快照读回为空：" + snap.name, "nosnapshot");
      return restore(bytes, { b1: ctx.b1, pkg: ctx.pkg, bridge: ctx.bridge,
        storage: ctx.storage, store: ctx.store,
        scope: "full", skipSnapshot: true, replaceAll: true, pruneDomains: domains || [],
        now: opts && opts.now }).then(function(result){
          if(!result.ok){
            result.snapshot = snap;
            result.rollback = retryRollback;
          }
          return result;
        });
    });
  };
}

/* ---------- 主入口：restore(bytes, opts) ---------- */
function _failResult(ctx, st, opts, e, notes){
  st.phase = "failed";
  notes.push("写入期失败：已中止后续域，已写入的部分可从快照回滚。");
  return { ok: false, error: (e && e.message) || String(e), code: (e && e.code) || "write",
    domain: e && e.domain, scope: st.sel && st.sel.scope, snapshot: st.snapshot,
    written: st.written || {}, notes: notes, needsReload: true,
    rollback: _makeRollback(ctx, st.snapshot, opts,
      Object.keys((st.sel && st.sel.byDomain) || {})) };
}
function restore(input, opts){
  opts = opts || {};
  var notes = [];
  var st = { phase: "prep", stamp: stampOf(opts.now != null ? opts.now : _now()),
    written: {}, notes: notes, snapshot: null };
  var ctx = null;
  return Promise.resolve().then(function(){
    ctx = _ctx(opts);
    return _unpack(ctx, input);
  }).then(function(unpacked){
    if(!unpacked || !unpacked.domains || (!Object.keys(unpacked.domains).length
      && !(opts.replaceAll && opts.skipSnapshot)))
      throw fail("备份包里没有可恢复的数据域。", "empty");
    st.inc = (unpacked.includes && typeof unpacked.includes === "object") ? unpacked.includes : null;
    var nb = (unpacked.blobs && typeof unpacked.blobs === "object") ? Object.keys(unpacked.blobs).length : 0;
    if(nb) notes.push("备份包含 " + nb + " 个附件（blobs/*），本次未写回：附件正文需另落文件层，当前不支持。");
    st.sel = _selectPayload(unpacked, opts, notes);
    if(opts.skipSnapshot){
      notes.push("跳过恢复前快照（内部 rollback 调用）。");
      return null;
    }
    return _snapshot(ctx, st.sel, opts, st);
  }).then(function(snap){
    st.snapshot = snap;
    /* 写入期错误（配额/IO/回读不符）必须 resolve {ok:false,rollback}，不能变成未捕获拒绝：
     * UI 拿到的是"已中止 + 怎么回滚"，而不是一句笼统的异常。 */
    return _applyAll(ctx, st.sel, opts, st).then(function(out){
      if(snap && snap.name)
        notes.push("恢复前快照：" + snap.name + "（完整回滚口径，存 App 私有目录；pre-restore 份不会被自动保留策略删除，可手动清理）。");
      var cache = _clearCaches(ctx);
      if(!cache.histCache)
        notes.push("未找到 getHist 解析缓存（可能尚未打开聊天）：无需清理。");
      if(ctx.store && cache.storeMem === "written-keys-refreshed")
        notes.push("RP_STORE 已等待持久化 API 完成；界面需刷新/重开聊天才能看到结果。");
      else
        notes.push("RP_STORE 内存镜像未刷新（无 store 或缓存 API），需重启/刷新后才能看到结果。");
      return { ok: true, scope: st.sel.scope, keepBoth: !!opts.keepBoth,
        snapshot: snap, written: out.written, merged: out.merged, notes: notes,
        needsReload: true, cache: cache, rollback: _makeRollback(ctx, snap, opts,
          Object.keys(st.sel.byDomain)) };
    }, function(e){
      return _failResult(ctx, st, opts, e, notes);
    });
  });
}

return {
  SNAPSHOT_PREFIX: SNAPSHOT_PREFIX, RESTORE_SEP: RESTORE_SEP, WRITE_ORDER: WRITE_ORDER,
  restore: restore, snapshotName: snapshotName,
  mergeCards: mergeCards, mergeSaveSlots: mergeSaveSlots, mergeMemory: mergeMemory,
  mergeLore: mergeLore, mergeConfig: mergeConfig, stampOf: stampOf
};
})();
if(typeof window !== "undefined" && window && !window.RP_BACKUP_RESTORE) window.RP_BACKUP_RESTORE = RP_BACKUP_RESTORE;
if(typeof module !== "undefined" && module.exports) module.exports = RP_BACKUP_RESTORE;
