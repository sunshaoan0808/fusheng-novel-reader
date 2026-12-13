/* 存储上限与保留策略 (B7, 2026-12-13)
 * 审计报告 §4.1 指出两类"纯增量、无任何清理入口"的键族，配额满以前用户只会看到
 * "保存失败"却不知道删什么：
 *   1. nd_saves_<chatKey>  平行存档：每份内嵌整段 history，份数无上限；
 *   2. nd_soulmem_bak_<ts> Soul 私有记忆备份：每次备份都留一份，永不清理。
 * 本模块提供纯函数式裁剪（不改 UI、不依赖 DOM），写点调用后按上限保留最新几份并给出
 * 被删份数，由调用方提示用户"已自动清理最旧的 N 份"。保留上限可被 nd_limits_v1 覆盖。
 * 另附 usage() —— 设置页「本机存储」卡的三项占用（LS / IDB / FILE）口径来源。
 * Node 测试：只依赖传入的 storage（缺省 globalThis.localStorage），无 window 也可跑。 */
var RP_LIMITS = (function(){
var SAVES_MAX = 30;        /* 每个聊天平行存档上限（读档案按 ts 取最新） */
var SOULBAK_MAX = 3;       /* nd_soulmem_bak_ 份数上限（审计 §4.1 建议 3 份） */
var SAVES_MAX_KEY = "nd_limits_v1";
var SOULBAK_PREFIX = "nd_soulmem_bak_";

function _storage(s){ if(s) return s; try{ return (typeof localStorage !== "undefined") ? localStorage : null; }catch(e){ return null; } }
function _cfg(){
  try{
    var s = _storage(null);
    var raw = s && s.getItem(SAVES_MAX_KEY);
    if(!raw) return {};
    var o = JSON.parse(raw);
    return (o && typeof o === "object") ? o : {};
  }catch(e){ return {}; }
}
function savesMax(){ var n = Number(_cfg().savesMax); return (n > 0 ? Math.floor(n) : SAVES_MAX); }
function soulBakMax(){ var n = Number(_cfg().soulBakMax); return (n > 0 ? Math.floor(n) : SOULBAK_MAX); }

function _ts(x){ var t = x && x.ts; return typeof t === "number" && isFinite(t) ? t : 0; }
/* 存档裁剪：原地删掉最旧的若干份，保留 max 份 + keepIds 里点名的（当前分支源/刚存的）。
 * 返回 { pruned: 被删份数, removed: [id...], kept: 剩余份数 }。
 * 判定"新旧"用 ts，同 ts 用 id（数字 id=Date.now()）兜底，保证稳定。 */
function pruneSaves(arr, max, keepIds){
  var out = { pruned: 0, removed: [], kept: 0 };
  if(!arr || typeof arr.length !== "number") return out;
  var cap = (typeof max === "number" && max > 0) ? Math.floor(max) : savesMax();
  if(arr.length <= cap){ out.kept = arr.length; return out; }
  var keep = {};
  (keepIds || []).forEach(function(id){ if(id != null) keep[String(id)] = true; });
  var idx = [];
  for(var i = 0; i < arr.length; i++) idx.push(i);
  idx.sort(function(a, b){
    var d = _ts(arr[a]) - _ts(arr[b]);
    if(d !== 0) return d;
    return (Number(arr[a] && arr[a].id) || 0) - (Number(arr[b] && arr[b].id) || 0);
  });
  /* 从最旧开始删，直到总数（含被保护项）≤ cap */
  var total = arr.length, drop = [];
  for(var j = 0; j < idx.length && total > cap; j++){
    var it = arr[idx[j]];
    if(it && keep[String(it.id)]) continue;
    drop.push(idx[j]);
    total--;
  }
  if(!drop.length){ out.kept = arr.length; return out; }
  drop.sort(function(a, b){ return b - a; });   /* 从后往前删，索引不漂移 */
  drop.forEach(function(k){ var it = arr.splice(k, 1)[0]; if(it) out.removed.push(it.id); });
  out.pruned = out.removed.length;
  out.kept = arr.length;
  return out;
}
/* Soul 私有记忆备份裁剪：按键名里的时间戳（nd_soulmem_bak_<ts>）保留最新 max 份。
 * 返回 { pruned, removed:[key...], kept }。键名不带时间戳的一律保留（未知格式不冒险删）。 */
function _bakTs(k){
  var s = String(k || "").slice(SOULBAK_PREFIX.length);
  var n = Number(s);
  return isFinite(n) && n > 0 ? n : null;
}
function listSoulBaks(st){
  var s = _storage(st), out = [];
  if(!s) return out;
  try{
    if(typeof s.length === "number" && typeof s.key === "function"){
      for(var i = 0; i < s.length; i++){ var k = s.key(i); if(k && String(k).indexOf(SOULBAK_PREFIX) === 0) out.push(String(k)); }
    }else{
      Object.keys(s).forEach(function(k){ if(k.indexOf(SOULBAK_PREFIX) === 0 && typeof s[k] !== "function") out.push(k); });
    }
  }catch(e){ }
  return out;
}
function pruneSoulBaks(max, st){
  var out = { pruned: 0, removed: [], kept: 0 };
  var s = _storage(st);
  if(!s) return out;
  var cap = (typeof max === "number" && max > 0) ? Math.floor(max) : soulBakMax();
  var keys = listSoulBaks(s), timed = [], untimed = [];
  keys.forEach(function(k){ var t = _bakTs(k); if(t == null) untimed.push(k); else timed.push([t, k]); });
  timed.sort(function(a, b){ return a[0] - b[0]; });
  var keepN = cap;   /* 非时间戳键（未知格式）不计入上限，也不删 */
  var drop = timed.slice(0, Math.max(0, timed.length - keepN));
  drop.forEach(function(pair){
    try{ s.removeItem(pair[1]); out.removed.push(pair[1]); }catch(e){ }
  });
  out.pruned = out.removed.length;
  out.kept = listSoulBaks(s).length;
  return out;
}
/* 三项占用（设置页口径）：LS 按 UTF-16 每码元 2 字节；IDB/FILE 走 RP_STORE。
 * usage() 同步返回 LS；usageAsync() 补齐 IDB（Promise<bytes|null>）与文件层。 */
function usage(st){
  var s = _storage(st), bytes = 0, keys = 0;
  if(!s) return { ls: 0, keys: 0 };
  try{
    if(typeof s.length === "number" && typeof s.key === "function"){
      for(var i = 0; i < s.length; i++){
        var k = s.key(i); if(k == null) continue;
        var v = s.getItem(k);
        bytes += (String(k).length + String(v == null ? "" : v).length) * 2;
        keys++;
      }
    }else{
      Object.keys(s).forEach(function(k){ if(typeof s[k] === "function") return; bytes += (k.length + String(s[k] == null ? "" : s[k]).length) * 2; keys++; });
    }
  }catch(e){ }
  return { ls: bytes, keys: keys };
}
function usageAsync(){
  var p = Promise.resolve(null);
  try{
    if(typeof RP_STORE !== "undefined" && RP_STORE && RP_STORE.idbBytes){
      p = Promise.resolve(RP_STORE.idbBytes()).catch(function(){ return null; });
    }
  }catch(e){ }
  return p.then(function(idb){
    var u = usage(null), file = 0, fc = 0;
    try{
      if(typeof RP_STORE !== "undefined" && RP_STORE){
        if(RP_STORE.fileBytes) file = RP_STORE.fileBytes() || 0;
        if(RP_STORE.fileCount) fc = RP_STORE.fileCount() || 0;
      }
    }catch(e){ }
    return { ls: u.ls, keys: u.keys, idb: (typeof idb === "number" ? idb : null), file: file, fileCount: fc };
  });
}
return { SAVES_MAX: SAVES_MAX, SOULBAK_MAX: SOULBAK_MAX, SOULBAK_PREFIX: SOULBAK_PREFIX,
  savesMax: savesMax, soulBakMax: soulBakMax,
  pruneSaves: pruneSaves, pruneSoulBaks: pruneSoulBaks, listSoulBaks: listSoulBaks,
  usage: usage, usageAsync: usageAsync };
})();
if(typeof window !== "undefined" && window && !window.RP_LIMITS) window.RP_LIMITS = RP_LIMITS;
if(typeof module !== "undefined" && module.exports) module.exports = RP_LIMITS;
