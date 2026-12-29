/* fspk_store.js — 剧本包落盘 / 索引 / 事务与冲突（剧本包传播 MVP · M7）
 * 依据：opus-scriptpack-share-20261213.md §4.4 冲突表 / §4.5 失败回滚 / §6.1.3 兼容
 * 双环境：浏览器挂 window.FSPK_STORE；Node 下 module.exports（测试注入内存后端）。
 *
 * 存储抽象（不新造一套：浏览器走 RP_STORE，Node 测试走内存后端）：
 *   nd_packs_index                包索引（小 JSON 数组，localStorage 同步可读）
 *   nd_packs_staging_ids          进行中的 staging id 清单（崩溃恢复用，小数组）
 *   packs/<id>/pack               单个包的 JSON blob（manifest + base64 文件）
 *   packs/.staging/<id>/pack      暂存区（提交成功/回滚后删除）
 *   packs/.bak/<id>@<ver>/pack    更新前旧包备份（成功后保留一份，下次启动清理）
 *
 * 为什么单键 blob 而不是逐文件键：现有 RP_STORE 只有 get/set/remove，没有目录枚举；
 * 单键 blob 让「改名提交」只剩一次键替换、回滚只需恢复快照，逐字节一致最容易保证
 * （报告 §4.5 的目录语义用键前缀表达，见上）。图片/JSON 一律 base64 进 blob。
 *
 * 事务：staging 写全 → （更新时）备份 old → 提交 final → 更新索引。
 * 任一步失败：只恢复本次实际尝试写入的键（含索引和暂存清单）。
 * 故障注入：opts.failAt = 4|5|6（4=staging 写后、5=final 提交后、6=索引写后）。
 */
(function(){
"use strict";

var M = (typeof window !== "undefined" && window.FSPK_MANIFEST) ? window.FSPK_MANIFEST
  : ((typeof require === "function") ? require("./fspk_manifest.js") : null);
if(!M) throw new Error("fspk_store.js 需先加载 fspk_manifest.js");

var INDEX_KEY = "nd_packs_index";
var STAGING_IDS_KEY = "nd_packs_staging_ids";
var DELETE_LOG_KEY = "nd_packs_delete_log";
var PACK_ROOT = "packs/";
var FINAL_SUFFIX = "/pack";
var STORE_FORMAT = "fspk-store-v1";

function err(code, msg, detail){ var e = new Error(msg || code); e.code = code; if(detail) e.detail = detail; return e; }
function isObj(v){ return !!v && typeof v === "object" && !Array.isArray(v); }
function clone(v){ return v == null ? v : JSON.parse(JSON.stringify(v)); }

/* ── base64（浏览器/Node 双环境；blob 里的文件统一 base64） ── */
function bytesToB64(bytes){
  if(typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  var s = "", CH = 0x8000;
  for(var i = 0; i < bytes.length; i += CH)
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}
function b64ToBytes(b64){
  if(typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(String(b64), "base64"));
  var s = String(b64).replace(/[^A-Za-z0-9+/=]/g, "");
  var bin = atob(s), out = new Uint8Array(bin.length);
  for(var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/* ── 存储后端 ──
 * 接口：get(key)→Promise<string|null> / set(key,val)→Promise / remove(key)→Promise /
 *       keys()→Promise<string[]> / getSync(key)→string|null（仅小键）
 * 浏览器默认后端：索引/标记走 localStorage（同步可读），包 blob 走 RP_STORE（>256KB
 * 自动进原生文件层），拿不到 RP_STORE 时退回 localStorage。 */
function memoryBackend(initial){
  var map = {};
  if(initial) Object.keys(initial).forEach(function(k){ map[k] = String(initial[k]); });
  return {
    __memory: true,
    get: function(k){ k = String(k); return Promise.resolve(Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null); },
    set: function(k, v){ map[String(k)] = String(v); return Promise.resolve(); },
    remove: function(k){ delete map[String(k)]; return Promise.resolve(); },
    keys: function(){ return Promise.resolve(Object.keys(map)); },
    getSync: function(k){ k = String(k); return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
    snapshot: function(){ return clone(map); }
  };
}

function lsGet(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
function lsSet(k, v){ try{ localStorage.setItem(k, String(v)); return true; }catch(e){ return false; } }
function lsDel(k){ try{ localStorage.removeItem(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
function lsKeys(){
  try{
    var out = [];
    for(var i = 0; i < localStorage.length; i++){ var k = localStorage.key(i); if(k != null) out.push(String(k)); }
    return out;
  }catch(e){ return []; }
}
function rpStore(){
  try{ if(typeof RP_STORE !== "undefined" && RP_STORE) return RP_STORE; }catch(e){ /* 未加载 */ }
  return null;
}
function fileLayerKeys(){
  try{
    if(typeof NDFILE !== "undefined" && NDFILE && typeof NDFILE.listKeys === "function")
      return NDFILE.listKeys().map(String);
  }catch(e){ /* 无桥 */ }
  return [];
}
/* RP_STORE 的通用读/删会吞掉 IDB/文件错误，且删标记早于删实体。
 * 事务路径直接等同一 nd_store/kv 的事务提交；不从缓存判断数据是否存在。 */
function hasIdb(){ return typeof indexedDB !== "undefined" && !!indexedDB; }
function idbRequest(mode, operation){
  return new Promise(function(resolve, reject){
    var open = indexedDB.open("nd_store", 1);
    open.onupgradeneeded = function(){ open.result.createObjectStore("kv", {keyPath: "k"}); };
    open.onerror = function(){ reject(open.error); };
    open.onblocked = function(){ reject(err("E_PERSIST", "无法打开剧本包存储")); };
    open.onsuccess = function(){
      var db = open.result, tx, req;
      try{ tx = db.transaction("kv", mode); req = operation(tx.objectStore("kv")); }
      catch(e){ db.close(); reject(e); return; }
      tx.oncomplete = function(){ db.close(); resolve(req.result); };
      tx.onabort = function(){ db.close(); reject(req.error || tx.error || err("E_PERSIST", "存储事务已中止")); };
    };
  });
}
function nativeFiles(){
  return typeof NDFILE !== "undefined" && NDFILE && NDFILE.SUPPORTED() ? NDFILE : null;
}
function smallKey(k){ return k === INDEX_KEY || k === STAGING_IDS_KEY; }
async function strictBrowserGet(k){
  if(k === DELETE_LOG_KEY && hasIdb()){
    var log = await idbRequest("readonly", function(s){ return s.get(k); });
    return log ? log.v : null;
  }
  var ls = localStorage.getItem(k);
  if(smallKey(k) || k === DELETE_LOG_KEY) return ls;
  var files = nativeFiles();
  var fileMarked = localStorage.getItem("nd_fileidx_" + k) === "1";
  if(fileMarked && !files) throw err("E_READ", "文件层不可用：" + k);
  var file = files ? await files.getItem(k) : null;
  var idbMarked = localStorage.getItem("nd_idbidx_" + k) === "1" || localStorage.getItem("nd_idbcopied_" + k) === "1";
  if(idbMarked && !hasIdb()) throw err("E_READ", "IDB 不可用：" + k);
  var rec = hasIdb() ? await idbRequest("readonly", function(s){ return s.get(k); }) : null;
  if(fileMarked && file != null) return file;
  if(localStorage.getItem("nd_idbcopied_" + k) === "1" && ls != null) return ls;
  if(idbMarked && rec) return rec.v;
  return ls != null ? ls : (file != null ? file : (rec ? rec.v : null));
}
async function strictBrowserRemove(k){
  if(k === DELETE_LOG_KEY && hasIdb()){
    await idbRequest("readwrite", function(s){ return s.delete(k); });
    return;
  }
  if(!smallKey(k) && k !== DELETE_LOG_KEY){
    var files = nativeFiles();
    if(files && (await files.getItem(k)) != null && (await files.removeItem(k)) === false)
      throw err("E_PERSIST", "文件层拒绝删除：" + k);
    if(hasIdb()) await idbRequest("readwrite", function(s){ return s.delete(k); });
    var store = rpStore();
    // 实体层已严格删除；用公共接口同步失效其私有内存镜像。
    if(store && store.removeItemAsync && (await store.removeItemAsync(k)) === false)
      throw err("E_PERSIST", "存储拒绝删除：" + k);
    ["nd_fileidx_", "nd_idbidx_", "nd_idbcopied_"].forEach(function(p){
      localStorage.removeItem(p + k);
      if(localStorage.getItem(p + k) != null) throw err("E_PERSIST", "存储标记未删除：" + k);
    });
  }
  localStorage.removeItem(k);
}
async function strictBrowserKeys(){
  var out = new Set();
  // 原生文件名经过清洗及哈希不可逆，逻辑键由 localStorage 的迁移标记登记。
  var markers = /^(nd_fileidx_|nd_idbidx_|nd_idbcopied_)/;
  var length = localStorage.length;
  for(var i = 0; i < length; i++){
    var k = localStorage.key(i);
    if(typeof k !== "string") throw err("E_READ", "存储键枚举不完整");
    out.add(k.replace(markers, ""));
  }
  if(hasIdb()) (await idbRequest("readonly", function(s){ return s.getAllKeys(); })).forEach(function(k){ out.add(String(k)); });
  return Array.from(out);
}
function browserBackend(){
  return {
    getStrict: strictBrowserGet,
    removeStrict: strictBrowserRemove,
    keysStrict: strictBrowserKeys,
    setStrict: async function(k, v){
      if(k === DELETE_LOG_KEY && hasIdb()){
        await idbRequest("readwrite", function(s){ return s.put({k: k, v: v}); });
      }else if(smallKey(k) || k === DELETE_LOG_KEY){
        if(!lsSet(k, v)) throw err("E_PERSIST", "存储空间不足或写入失败");
      }else{
        var s = rpStore();
        if(s && s.setItemAsync){
          if((await s.setItemAsync(k, v)) === false) throw err("E_PERSIST", "存储拒绝写入：" + k);
          if(s.cacheSet) s.cacheSet(k, v);
        }else if(!lsSet(k, v)) throw err("E_PERSIST", "存储空间不足或写入失败");
      }
    },
    get: function(k){
      k = String(k);
      if(k === INDEX_KEY || k === STAGING_IDS_KEY) return Promise.resolve(lsGet(k));
      var s = rpStore();
      if(s && typeof s.getItemAsync === "function")
        return s.getItemAsync(k).then(function(v){ return v == null ? null : String(v); }, function(){ return lsGet(k); });
      return Promise.resolve(lsGet(k));
    },
    set: function(k, v){
      k = String(k); v = String(v);
      if(k === INDEX_KEY || k === STAGING_IDS_KEY){
        if(!lsSet(k, v)) return Promise.reject(err("E_PERSIST", "存储空间不足或写入失败"));
        return Promise.resolve();
      }
      var s = rpStore();
      if(s && typeof s.setItemAsync === "function")
        return s.setItemAsync(k, v).then(function(){}, function(){ if(!lsSet(k, v)) throw err("E_PERSIST", "存储空间不足或写入失败"); });
      if(!lsSet(k, v)) throw err("E_PERSIST", "存储空间不足或写入失败");
      return Promise.resolve();
    },
    remove: function(k){
      k = String(k);
      if(k === INDEX_KEY || k === STAGING_IDS_KEY){ lsDel(k); return Promise.resolve(); }
      var s = rpStore();
      if(s && typeof s.removeItemAsync === "function") return s.removeItemAsync(k).then(function(){}, function(){ lsDel(k); });
      lsDel(k); return Promise.resolve();
    },
    /* 能枚举到的键：localStorage + 原生文件层（IDB 内的小键不可枚举，崩溃恢复靠
     * nd_packs_staging_ids 标记 + 索引里已知的包 id 兜底）。 */
    keys: function(){
      var seen = {}, out = [];
      lsKeys().concat(fileLayerKeys()).forEach(function(k){ if(!seen[k]){ seen[k] = 1; out.push(k); } });
      return Promise.resolve(out);
    },
    getSync: function(k){ return lsGet(k); }
  };
}

var _backend = null;
function backend(){
  if(_backend) return _backend;
  if(typeof localStorage !== "undefined" && typeof RP_STORE !== "undefined") _backend = browserBackend();
  else if(typeof localStorage !== "undefined") _backend = browserBackend();
  else _backend = memoryBackend();
  return _backend;
}
function setBackend(b){ _backend = b || null; return backend(); }

function packKey(id){ return PACK_ROOT + id + FINAL_SUFFIX; }
function stagingKey(id){ return PACK_ROOT + ".staging/" + id + FINAL_SUFFIX; }
function bakKey(id, ver){ return PACK_ROOT + ".bak/" + id + "@" + String(ver) + FINAL_SUFFIX; }

/* ── 索引 ── */
function parseIndex(raw){
  if(!raw) return [];
  try{
    var arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter(isObj) : [];
  }catch(e){ return []; }
}
function readIndexSync(){ return parseIndex(backend().getSync ? backend().getSync(INDEX_KEY) : null); }
function readIndex(){ return backend().get(INDEX_KEY).then(parseIndex); }
function writeIndex(arr){
  return queueIndexWork(async function(){
    var b = backend();
    await recoverDelete(b);
    await readMutationIndex(b);
    await verifiedSet(b, INDEX_KEY, JSON.stringify(arr || []));
    return arr;
  });
}
function findRecord(index, id){ for(var i = 0; i < index.length; i++) if(index[i] && index[i].id === id) return index[i]; return null; }

/* ── semver 比较（不引第三方；预发布按 semver 规则：无预发布 > 有预发布） ── */
function parseSemver(v){
  var m = String(v || "").match(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/);
  if(!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] || "" };
}
function cmpPre(a, b){
  if(!a && !b) return 0;
  if(!a) return 1;
  if(!b) return -1;
  var x = a.split("."), y = b.split(".");
  for(var i = 0; i < Math.max(x.length, y.length); i++){
    var p = x[i], q = y[i];
    if(p === undefined) return -1;
    if(q === undefined) return 1;
    var pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if(pn && qn){ if(+p !== +q) return +p < +q ? -1 : 1; }
    else if(pn) return -1;
    else if(qn) return 1;
    else if(p !== q) return p < q ? -1 : 1;
  }
  return 0;
}
function cmpSemver(a, b){
  var x = parseSemver(a), y = parseSemver(b);
  if(!x || !y) return String(a) < String(b) ? -1 : (String(a) > String(b) ? 1 : 0);
  if(x.major !== y.major) return x.major < y.major ? -1 : 1;
  if(x.minor !== y.minor) return x.minor < y.minor ? -1 : 1;
  if(x.patch !== y.patch) return x.patch < y.patch ? -1 : 1;
  return cmpPre(x.pre, y.pre);
}

/* ── id / run_id 派生 ── */
function fnv(str){
  var h = 0x811c9dc5;
  for(var i = 0; i < str.length; i++){ h ^= str.charCodeAt(i); h = (h * 0x01000193) >>> 0; }
  return ("0000000" + h.toString(16)).slice(-8);
}
/* packRunId 用包 id 派生，带 fspk_ 前缀 + 短哈希，绝不会与内置 5 本 run_id 撞 */
function makeRunId(id){
  var base = String(id).toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "pack";
  return "fspk_" + base + "_" + fnv(String(id));
}
/* 副本 id：报告写 ~2，但 ~ 不在 id 白名单，故用 -copy2（任务口径允许并注明） */
function copyId(base, index){
  var n = 2, id = String(base);
  while(n < 1000){
    var suffix = "-copy" + n;
    var head = id;
    var max = 64 - suffix.length;
    if(head.length > max) head = head.slice(0, max);
    var cand = head + suffix;
    if(M.isValidId(cand) && !findRecord(index, cand)) return cand;
    n++;
  }
  throw err("E_COPY_ID", "无法为冲突包生成合法副本 id");
}

/* 显示名冒充官方：与内置书同名，且标题/作者名带「官方 / 浮生出品」等字样 */
var BUILTIN_NOVELS = ["红楼梦", "水浒传", "清安录", "九梦", "明日重制"];
var OFFICIAL_RE = /(官方|浮生出品|出品方|正版)/;
function builtinNovelsFrom(env){
  try{
    if(env && Array.isArray(env.index)) return env.index.map(function(r){ return r && r.novel; }).filter(Boolean);
  }catch(e){ /* fallthrough */ }
  return BUILTIN_NOVELS;
}
function isOfficialImpersonation(manifest, env){
  var m = manifest || {};
  var novels = builtinNovelsFrom(env);
  var sameNovel = novels.indexOf(String(m.novel || "")) >= 0;
  if(!sameNovel) return false;
  var text = String(m.title || "") + " " + String((m.author && m.author.name) || "");
  return OFFICIAL_RE.test(text);
}

/* ── 冲突判定（§4.4） ── */
function resolveConflict(parsed, index, opts){
  opts = opts || {};
  var m = parsed.manifest;
  var existing = findRecord(index, m.id);
  var res = {action: "add", id: m.id, existing: existing || null, warning: null};
  if(M.isReservedId(m.id)){
    res.action = opts.copyConfirmed ? "copy" : "copy-need-confirm";
    res.id = copyId(m.id, index);
    res.reason = "reserved_id";
    res.warning = "id 与内置书相同，不能覆盖，只能另存副本";
    return res;
  }
  if(!existing) return res;
  var cmp = cmpSemver(m.version, existing.version);
  if(cmp > 0){ res.action = "update"; return res; }
  if(cmp === 0){
    if(m.pack_sha256 === existing.pack_sha256){ res.action = "already"; return res; }
    res.action = opts.copyConfirmed ? "copy" : "copy-need-confirm";
    res.id = copyId(m.id, index);
    res.reason = "same_version_diff_hash";
    res.warning = "同版本但内容哈希不同（内容被改动过），只能另存副本";
    return res;
  }
  /* 低版本 */
  if(opts.allowDowngrade){ res.action = "update"; res.downgrade = true; return res; }
  res.action = "blocked";
  res.code = "E_DOWNGRADE";
  res.canDowngrade = true;
  res.warning = "本机已有更高版本 v" + existing.version + "，默认拒绝降级；如确需降级可手动选择（降级前自动备份）";
  return res;
}

/* ── blob 组装/读取 ── */
function packBlob(parsed, id, runId){
  var files = {};
  parsed.files.forEach(function(bytes, pathName){ files[pathName] = bytesToB64(bytes); });
  return JSON.stringify({
    format: STORE_FORMAT, id: id, run_id: runId,
    manifest: parsed.manifest, files: files,
    saved_at: new Date().toISOString()
  });
}
function recordOf(parsed, id, runId, opts){
  opts = opts || {};
  var m = parsed.manifest;
  return {
    id: id, run_id: runId,
    version: m.version, pack_sha256: m.pack_sha256,
    title: m.title, novel: m.novel,
    author: (m.author && m.author.name) || "",
    characters: Array.isArray(m.characters) ? m.characters.slice() : [],
    n_characters: m.n_characters,
    rating: m.rating, spoiler_policy: m.spoiler_policy,
    summary: m.summary || "",
    created_at: m.created_at,
    imported_at: opts.now || new Date().toISOString(),
    status: "ok",
    unofficial: true,
    official_claim: !!isOfficialImpersonation(m, opts.env),
    manifest: m
  };
}
function parseBlob(raw){
  if(!raw) return null;
  var o;
  try{
    o = JSON.parse(raw);
    if(!isObj(o) || o.format !== STORE_FORMAT || !isObj(o.manifest) || !isObj(o.files)) return null;
    var files = new Map();
    Object.keys(o.files).forEach(function(p){
      if(typeof o.files[p] !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(o.files[p])) throw new Error("bad file encoding");
      files.set(p, b64ToBytes(o.files[p]));
    });
    return {manifest: o.manifest, files: files, id: o.id, runId: o.run_id, saved_at: o.saved_at};
  }catch(e){ return null; }
}
function loadPack(id, idx){
  var rec = null;
  var pIdx = idx ? Promise.resolve(idx) : readIndex();
  return pIdx.then(function(index){
    rec = findRecord(index, id);
    return backend().get(packKey(id));
  }).then(function(raw){
    var pack = parseBlob(raw);
    if(!pack) return null;
    pack.record = rec;
    return pack;
  });
}

/* ── 快照 / 回滚 ── */
function snapshotState(extraIds){
  var b = backend();
  /* 已知键显式列出：浏览器 back 端的 keys() 枚举不到 IDB 内的小包 blob，
   * 只靠枚举会在回滚时漏删/漏恢复。extraIds 是本次提交的目标 id。 */
  var known = {};
  return b.keys().then(function(keys){
    keys.filter(function(k){ return k.indexOf(PACK_ROOT) === 0; })
      .forEach(function(k){ known[k] = 1; });
    return readIndex();
  }).then(function(index){
    index.forEach(function(r){ if(r && r.id){ known[packKey(r.id)] = 1; known[stagingKey(r.id)] = 1; } });
    (extraIds || []).forEach(function(id){ known[packKey(id)] = 1; known[stagingKey(id)] = 1; });
    return stagingIds();
  }).then(function(ids){
    ids.forEach(function(id){ known[stagingKey(id)] = 1; known[packKey(id)] = 1; });
    var rel = Object.keys(known);
    var snap = { pack: {}, index: null, stagingIds: null, keys: rel.slice() };
    return rel.reduce(function(p, k){
      return p.then(function(){ return b.get(k); }).then(function(v){ if(v != null) snap.pack[k] = v; });
    }, Promise.resolve()).then(function(){
      return b.get(INDEX_KEY);
    }).then(function(v){ snap.index = v; return b.get(STAGING_IDS_KEY); })
      .then(function(v){ snap.stagingIds = v; return snap; });
  });
}
function restoreState(snap){
  var b = backend();
  return b.keys().then(function(keys){
    var rel = keys.filter(function(k){ return k.indexOf(PACK_ROOT) === 0; });
    (snap.keys || []).forEach(function(k){ if(rel.indexOf(k) < 0) rel.push(k); });
    return rel.reduce(function(p, k){
      return p.then(function(){
        if(!Object.prototype.hasOwnProperty.call(snap.pack, k)) return b.remove(k);
      });
    }, Promise.resolve());
  }).then(function(){
    return Object.keys(snap.pack).reduce(function(p, k){
      return p.then(function(){ return b.set(k, snap.pack[k]); });
    }, Promise.resolve());
  }).then(function(){
    return snap.index == null ? b.remove(INDEX_KEY) : b.set(INDEX_KEY, snap.index);
  }).then(function(){
    return snap.stagingIds == null ? b.remove(STAGING_IDS_KEY) : b.set(STAGING_IDS_KEY, snap.stagingIds);
  });
}
function stagingIds(){
  return backend().get(STAGING_IDS_KEY).then(function(raw){
    try{ var a = JSON.parse(raw || "[]"); return Array.isArray(a) ? a.filter(function(x){ return typeof x === "string"; }) : []; }
    catch(e){ return []; }
  });
}
function parseStagingIds(raw){
  var ids;
  try{ ids = raw === null ? [] : JSON.parse(raw); }catch(e){ /* invalid */ }
  if(!Array.isArray(ids) || ids.some(function(id){ return typeof id !== "string"; }))
    throw err("E_READ", "剧本包暂存清单无效");
  return ids;
}
async function restoreEntries(b, entries){
  var firstError;
  for(var pair of entries){
    try{
      if((await strictGet(b, pair[0])) === pair[1]) continue;
      if(pair[1] === null) await verifiedRemove(b, pair[0]);
      else await verifiedSet(b, pair[0], pair[1]);
    }catch(e){ if(!firstError) firstError = e; }
  }
  if(firstError) throw firstError;
}

/* ── 提交 ──
 * commitPack(parsed, opts) → Promise<{
 *   action:"add"|"update"|"copy"|"already"|"blocked"|"copy-need-confirm",
 *   id, runId, record, existing?, reason?, warning?, canDowngrade?
 * }>
 * opts: {allowDowngrade, copyConfirmed, failAt(4|5|6), env:{index}, now}
 * 需要确认的动作（降级/副本）在确认前不写任何键。 */
function commitPack(parsed, opts){ return queueIndexWork(function(){ return commitPackImpl(parsed, opts); }); }
async function commitPackImpl(parsed, opts){
  opts = opts || {};
  if(!parsed || !isObj(parsed.manifest)) throw err("E_NO_MANIFEST", "缺少解析结果");
  if(!(parsed.files instanceof Map)) throw err("E_NO_FILES", "解析结果缺少 files");
  var b = backend();
  await recoverDelete(b);
  var state = await readMutationIndex(b), index = state.index;
  var plan = resolveConflict(parsed, index, {
    allowDowngrade: opts.allowDowngrade,
    copyConfirmed: opts.copyConfirmed,
    env: opts.env
  });
  if(plan.action === "blocked" || plan.action === "copy-need-confirm" || plan.action === "already")
    return plan;

  var id = plan.id;
  var runId = makeRunId(id);
  var record = recordOf(parsed, id, runId, opts);
  var blob = packBlob(parsed, id, runId);
  var old = findRecord(index, id);
  var finalKey = packKey(id), stageKey = stagingKey(id);
  var oldRaw = await strictGet(b, finalKey);
  var metaRaw = await strictGet(b, STAGING_IDS_KEY);
  var ids = parseStagingIds(metaRaw).filter(function(x){ return x !== id; });
  var before = new Map([[INDEX_KEY, state.raw], [STAGING_IDS_KEY, metaRaw],
    [finalKey, oldRaw], [stageKey, await strictGet(b, stageKey)]]);
  var backupKey = old && oldRaw !== null ? bakKey(id, old.version) : null;
  if(backupKey) before.set(backupKey, await strictGet(b, backupKey));
  var touched = new Set();
  async function put(k, v){ touched.add(k); await verifiedSet(b, k, v); }
  try{
    await put(STAGING_IDS_KEY, JSON.stringify(ids.concat(id)));
    await put(stageKey, blob);
    if(opts.failAt === 4) throw err("E_INJECT_4", "故障注入：staging 写入后失败");

    /* 更新/降级：先备份旧 blob（成功后保留，启动清理） */
    if(backupKey) await put(backupKey, oldRaw);
    await put(finalKey, blob);
    if(opts.failAt === 5) throw err("E_INJECT_5", "故障注入：提交 final 后失败");

    await verifiedRemove(b, stageKey);
    await put(STAGING_IDS_KEY, JSON.stringify(ids));

    var next = index.filter(function(r){ return !r || r.id !== id; });
    next.push(record);
    next.sort(function(a, b){ return String(a.id) < String(b.id) ? -1 : 1; });
    await put(INDEX_KEY, JSON.stringify(next));
    if(opts.failAt === 6) throw err("E_INJECT_6", "故障注入：索引写入后失败");
    return { action: plan.action, id: id, runId: runId, record: record,
             existing: plan.existing || null, warning: plan.warning || null,
             downgrade: !!plan.downgrade };
  }catch(e){
    try{
      await restoreEntries(b, Array.from(touched, function(k){ return [k, before.get(k)]; }).reverse());
    }catch(e2){
      e.rollbackError = String(e2 && e2.message || e2);
    }
    throw e;
  }
}

/* ── 删除包（索引 + blob + 该包存档/聊天命名空间） ── */
var savePrefixesFor = function(runId){
  return [
    "nd_chat_" + runId + "_",
    "nd_group_" + runId + "_",
    "nd_saves_nd_chat_" + runId + "_",
    "nd_saves_nd_group_" + runId + "_",
    "nd_mem2_" + runId + "_",
    "nd_scene_nd_chat_" + runId + "_",
    "nd_wallpaper_nd_chat_" + runId + "_"
  ];
};
function strictGet(b, k){ return (b.getStrict || b.get).call(b, k); }
async function verifiedSet(b, k, v){
  if((await (b.setStrict || b.set).call(b, k, v)) === false || (await strictGet(b, k)) !== v)
    throw err("E_PERSIST", "存储写入未生效：" + k);
}
async function verifiedRemove(b, k){
  if((await (b.removeStrict || b.remove).call(b, k)) === false || (await strictGet(b, k)) !== null)
    throw err("E_PERSIST", "存储删除未生效：" + k);
}
function parseMutationIndex(raw){
  if(raw === null) return [];
  var arr;
  try{ arr = JSON.parse(raw); }catch(e){ throw err("E_INDEX_PARSE", "剧本包索引解析失败"); }
  if(!Array.isArray(arr) || arr.some(function(r){ return !isObj(r) || typeof r.id !== "string" || !r.id; }))
    throw err("E_INDEX_PARSE", "剧本包索引格式错误");
  return arr;
}
async function readMutationIndex(b){
  var raw;
  try{ raw = await strictGet(b, INDEX_KEY); }
  catch(e){ throw err("E_INDEX_READ", "剧本包索引读取失败", e); }
  return { raw: raw, index: parseMutationIndex(raw) };
}
var indexTail = Promise.resolve();
function queueIndexWork(fn){
  var result = indexTail.then(function(){
    // 多标签页共享同一 origin 时，支持 Web Locks 的浏览器也跨上下文串行。
    var locks = typeof navigator !== "undefined" && navigator.locks;
    return locks ? locks.request("fspk-index-mutation", fn) : fn();
  });
  indexTail = result.catch(function(){});
  return result;
}
function deletePack(id){ return queueIndexWork(function(){ return deletePackImpl(id); }); }
function matchesDeleteScope(k, id, runId){
  var group = "nd_group_v2:" + encodeURIComponent(JSON.stringify([runId]).slice(0, -1) + ",");
  var prefixes = savePrefixesFor(runId).concat([group, "nd_saves_" + group,
    "nd_chatarc_" + group, "nd_chatarc_nd_group_" + runId + "_", "nd_chatarc_nd_chat_" + runId + "_"]);
  return k === packKey(id) || k === stagingKey(id) || k.indexOf(PACK_ROOT + ".bak/" + id + "@") === 0 ||
    prefixes.some(function(p){ return k.indexOf(p) === 0; });
}
async function recoverDelete(b, forceRollback){
  var raw = await strictGet(b, DELETE_LOG_KEY);
  if(raw === null) return;
  var log = JSON.parse(raw);
  if(!log || !M.isValidId(log.id) || log.runId !== makeRunId(log.id) || !Array.isArray(log.entries) ||
     !log.entries.every(function(pair){
       return Array.isArray(pair) && typeof pair[0] === "string" && (pair[1] === null || typeof pair[1] === "string") &&
         (pair[0] === INDEX_KEY || pair[0] === STAGING_IDS_KEY || matchesDeleteScope(pair[0], log.id, log.runId));
     })) throw err("E_DELETE_LOG", "删包恢复记录无效");
  // 索引是最后的业务写入。在它已提交的情况下，重启只需清理日志；
  // 最后一本书删掉后即使惰性模块尚未启动，也没有待恢复的数据。
  var indexEntry = log.entries.find(function(pair){ return pair[0] === INDEX_KEY; });
  if(!indexEntry) throw err("E_DELETE_LOG", "删包恢复记录缺少索引");
  var nextRaw = JSON.stringify(parseMutationIndex(indexEntry[1]).filter(function(r){ return r.id !== log.id; }));
  if(!forceRollback && (await strictGet(b, INDEX_KEY)) === nextRaw){
    var allAbsent = true;
    for(var pair of log.entries){
      if(pair[0] !== INDEX_KEY && pair[0] !== STAGING_IDS_KEY && (await strictGet(b, pair[0])) !== null){ allAbsent = false; break; }
    }
    if(allAbsent){ await verifiedRemove(b, DELETE_LOG_KEY); return; }
  }
  await restoreEntries(b, log.entries);
  await verifiedRemove(b, DELETE_LOG_KEY);
}
async function deletePackImpl(id){
  var b = backend();
  await recoverDelete(b);
  var state = await readMutationIndex(b), index = state.index;
  var rec = findRecord(index, id);
  if(!rec) return { ok: false, reason: "not_found" };
  if(!M.isValidId(id) || rec.run_id !== makeRunId(id)) throw err("E_INDEX_PARSE", "剧本包删除范围无效");
  var keys = await (b.keysStrict || b.keys).call(b);
  var targets = new Set(keys.filter(function(k){ return matchesDeleteScope(k, id, rec.run_id); }));
  targets.add(packKey(id));
  targets.add(stagingKey(id));
  var names = Array.isArray(rec.characters) ? rec.characters : [];
  names.forEach(function(nm){
    var chat = "nd_chat_" + rec.run_id + "_" + nm;
    [chat, "nd_saves_" + chat, "nd_mem2_" + rec.run_id + "_" + nm, "nd_scene_" + chat,
     "nd_wallpaper_" + chat, "nd_chatarc_" + chat].forEach(function(k){ targets.add(k); });
  });
  var entries = [];
  for(var k of targets){
    var v = await strictGet(b, k);
    if(v !== null) entries.push([k, v]);
  }
  var stagingRaw = await strictGet(b, STAGING_IDS_KEY);
  var ids = parseStagingIds(stagingRaw);
  var hadStaging = ids.indexOf(id) !== -1;
  var dataCount = entries.length;
  if(hadStaging) entries.push([STAGING_IDS_KEY, stagingRaw]);
  entries.push([INDEX_KEY, state.raw]);
  var log = JSON.stringify({id: id, runId: rec.run_id, entries: entries});
  try{
    // 删除日志先落盘；索引提交前必须核验所有目标数据均已删除。
    await verifiedSet(b, DELETE_LOG_KEY, log);
    for(var i = 0; i < dataCount; i++) await verifiedRemove(b, entries[i][0]);
    if(hadStaging) await verifiedSet(b, STAGING_IDS_KEY, JSON.stringify(ids.filter(function(x){ return x !== id; })));
    for(var target of targets){
      if((await strictGet(b, target)) !== null) throw err("E_PERSIST", "剧本包数据仍存在：" + target);
    }
    var next = index.filter(function(r){ return r.id !== id; });
    await verifiedSet(b, INDEX_KEY, JSON.stringify(next));
    await verifiedRemove(b, DELETE_LOG_KEY);
  }catch(e){
    try{ await recoverDelete(b, true); }
    catch(e2){ e.rollbackError = String(e2 && e2.message || e2); }
    throw e;
  }
  return { ok: true, record: rec };
}

/* ── 启动清理（§4.5）──
 * 1) 残留 .staging 删除（staging id 清单 + 可枚举键双路；索引里已知 id 也清一次）
 * 2) 上次成功保留的 .bak 清掉（报告：下次启动再清理）
 * 3) 索引指向的包不存在 → 标 status:"corrupt"（可移除，不自动删用户记录） */
function cleanupStartup(){ return queueIndexWork(cleanupStartupImpl); }
async function cleanupStartupImpl(){
  var b = backend();
  await recoverDelete(b);
  var index = (await readMutationIndex(b)).index;
  var ids = parseStagingIds(await strictGet(b, STAGING_IDS_KEY));
  var removedStaging = 0, removedBak = 0, marked = 0;
  var targets = new Set((await (b.keysStrict || b.keys).call(b)).filter(function(k){
    return k.indexOf(PACK_ROOT + ".staging/") === 0 || k.indexOf(PACK_ROOT + ".bak/") === 0;
  }));
  ids.forEach(function(id){ targets.add(stagingKey(id)); });
  index.forEach(function(r){ targets.add(stagingKey(r.id)); });
  for(var key of targets){
    if((await strictGet(b, key)) === null) continue;
    await verifiedRemove(b, key);
    if(key.indexOf(PACK_ROOT + ".bak/") === 0) removedBak++;
    else removedStaging++;
  }
  if(ids.length) await verifiedSet(b, STAGING_IDS_KEY, "[]");
  var changed = false;
  for(var n = 0; n < index.length; n++){
    var rec = index[n];
    if(!rec || !rec.id) continue;
    var raw = await strictGet(b, packKey(rec.id));
    var ok = !!parseBlob(raw);
    if(!ok && rec.status !== "corrupt"){ rec.status = "corrupt"; changed = true; marked++; }
    else if(ok && rec.status === "corrupt"){ rec.status = "ok"; changed = true; }
  }
  if(changed) await verifiedSet(b, INDEX_KEY, JSON.stringify(index));
  return { removedStaging: removedStaging, removedBak: removedBak, markedCorrupt: marked, index: index };
}

var API = {
  INDEX_KEY: INDEX_KEY, STAGING_IDS_KEY: STAGING_IDS_KEY, PACK_ROOT: PACK_ROOT,
  STORE_FORMAT: STORE_FORMAT,
  memoryBackend: memoryBackend, browserBackend: browserBackend,
  backend: backend, setBackend: setBackend,
  packKey: packKey, stagingKey: stagingKey, bakKey: bakKey,
  bytesToB64: bytesToB64, b64ToBytes: b64ToBytes,
  parseIndex: parseIndex, readIndexSync: readIndexSync, readIndex: readIndex,
  writeIndex: writeIndex, findRecord: findRecord,
  cmpSemver: cmpSemver, makeRunId: makeRunId, copyId: copyId,
  isOfficialImpersonation: isOfficialImpersonation, resolveConflict: resolveConflict,
  recordOf: recordOf, packBlob: packBlob, parseBlob: parseBlob, loadPack: loadPack,
  savePrefixesFor: savePrefixesFor,
  snapshotState: snapshotState, restoreState: restoreState,
  commitPack: commitPack, deletePack: deletePack, cleanupStartup: cleanupStartup
};
if(typeof window !== "undefined") window.FSPK_STORE = API;
if(typeof module !== "undefined" && module.exports) module.exports = API;

/* 启动清理（§4.5）：残留 .staging 删掉、上次 .bak 清掉、索引指向不存在的包标损坏。
 * 最小侵入：本文件在 app.js 之后加载，DOMContentLoaded 时跑一次；失败只记日志不阻断启动。
 * 清理完再通知书库层（M8 的 FSPK_BOOK.boot 会读索引并把导入书接进 INDEX）。 */
if(typeof window !== "undefined" && typeof document !== "undefined"){
  var __fspkStartupDone = false;
  var __fspkStartup = function(){
    if(__fspkStartupDone) return;
    __fspkStartupDone = true;
    API.cleanupStartup().then(function(){
      try{ if(window.FSPK_BOOK && typeof window.FSPK_BOOK.boot === "function") window.FSPK_BOOK.boot(); }
      catch(e){ console.warn("[fspk] book boot failed", e && e.message || e); }
    }).catch(function(e){ console.warn("[fspk] startup cleanup failed", e && e.message || e); });
  };
  if(document.readyState === "complete" || document.readyState === "interactive") setTimeout(__fspkStartup, 0);
  else document.addEventListener("DOMContentLoaded", __fspkStartup);
}
})();
