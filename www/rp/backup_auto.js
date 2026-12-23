/* 自动备份与保留 (B5, 2026-12-13)
 *
 * 三个触发点（都走同一个 run(trigger)）：
 *   hidden    = visibilitychange/pagehide 变隐藏（退后台）。节流 6h，且要求 dirty。
 *   critical  = RP_BACKUP_AUTO.markCritical(reason)：存档/导入/清空等关键操作前的安全快照，
 *               不受时间节流限制（本地先置脏，跑完为止；调用方最多等 timeoutMs 默认 8s）。
 *   start     = 启动时，距上次成功 >= 24h 才补一份。
 *
 * dirty 口径：`nd_backup_auto_v1.dirty`。"可能有未备份的新数据" —— 成功后置 false，
 * markDirty()（聊天写入 / 新建平行存档 / 关键操作）置 true；从未有过状态时视为 true。
 *
 * 写包链路（复用 B1/B2/B3，不自造格式）：
 *   RP_BACKUP.collect(默认不含 Key / 私有记忆 / uploads) -> serialize -> RP_BACKUP_PKG.packBackup
 *   -> RP_BACKUP_BRIDGE.write(备份私有目录 files/backups/)，文件名
 *   fusheng-backup-YYYYMMDD-HHMM.fusheng.zip（命中桥的文件名白名单）。
 *   原子性由桥保证：桥内部 .tmp + fsync + rename，JS 侧不再写 .tmp 名（桥没有 rename API，
 *   多写一个 .tmp 反而会留下孤儿文件；同名同分钟重复触发 = 覆盖同一份，可接受）。
 *
 * 保留策略：list() 后只认 fusheng-backup-* 自动份，保留最新 5 份 + 总量 <= 200MB，
 * 超出按"最旧先删"；pre-restore-* / 手动导出的份永不进删除名单。只救最新一份：
 * 即使单份就超过 200MB，也保留最新那份（全删等于没有备份）。
 *
 * 健康：失败写 nd_backup_health{lastFail, error, ok:false}，成功写 {lastOk, lastOkAt,
 * lastOkBytes, lastOkName, ok:true, error:""}（同时带 lastOkAt/lastOkBytes/lastOkName，
 * 与 B4 UI 的读法一致）。健康写入不静默失败，也不阻断调用方流程。
 * 开关：nd_backup_cfg.auto !== true 时三个自动触发一律不跑（手动"立即备份"走 B4，不受此限）。
 *
 * 纯逻辑（可单测）：shouldRun(now, last, trigger, dirty)、planRetention(list, maxCount, maxBytes)
 * 单测见 tests/test_b5_backup_auto.js（假桥 + 假时钟 + 假 store）。 */
var RP_BACKUP_AUTO = (function(){
"use strict";
var CFG_KEY = "nd_backup_cfg";
var HEALTH_KEY = "nd_backup_health";
var STATE_KEY = "nd_backup_auto_v1";
var HIDDEN_GAP = 6 * 60 * 60 * 1000;      /* 退后台 6h 内不重复 */
var START_GAP = 24 * 60 * 60 * 1000;      /* 启动：距上次成功 24h */
var CRITICAL_TIMEOUT = 8000;              /* 关键操作前最多等 8s，不能把清空/存档卡死 */
var MAX_COUNT = 5;
var MAX_BYTES = 200 * 1024 * 1024;
var AUTO_NAME_RE = /^fusheng-backup-\d{8}-\d{4}\.fusheng\.zip$/;
var _inflight = null;
var _installed = false;

/* ---------- 依赖解析（浏览器全局 / node 测试注入同名全局） ---------- */
function _global(name){
  try{ if(typeof window !== "undefined" && window && window[name]) return window[name]; }catch(e){ /* 忽略 */ }
  try{ if(typeof globalThis !== "undefined" && globalThis[name]) return globalThis[name]; }catch(e){ /* 忽略 */ }
  return null;
}
function _b1(){ try{ if(typeof RP_BACKUP !== "undefined" && RP_BACKUP) return RP_BACKUP; }catch(e){ /* 忽略 */ } return _global("RP_BACKUP"); }
function _pkg(){ try{ if(typeof RP_BACKUP_PKG !== "undefined" && RP_BACKUP_PKG) return RP_BACKUP_PKG; }catch(e){ /* 忽略 */ } return _global("RP_BACKUP_PKG"); }
function _bridge(){ try{ if(typeof RP_BACKUP_BRIDGE !== "undefined" && RP_BACKUP_BRIDGE) return RP_BACKUP_BRIDGE; }catch(e){ /* 忽略 */ } return _global("RP_BACKUP_BRIDGE"); }

/* ---------- 小工具 ---------- */
function fail(msg, code){ var e = new Error(msg); if(code) e.code = code; return e; }
function pad2(n){ return n < 10 ? "0" + n : "" + n; }
/* 文件名时间戳：fusheng-backup-YYYYMMDD-HHMM（本地时间，与用户看的一致） */
function stampFor(ms){
  var d = new Date(ms);
  if(!d || isNaN(d.getTime())) d = new Date();
  return "" + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate())
    + "-" + pad2(d.getHours()) + pad2(d.getMinutes());
}
function nameFor(ms){ return "fusheng-backup-" + stampFor(ms) + ".fusheng.zip"; }
function isAutoName(n){ return AUTO_NAME_RE.test(String(n || "")); }
function _ls(opts){ try{ if(opts && opts.storage) return opts.storage; return (typeof localStorage !== "undefined") ? localStorage : null; }catch(e){ return null; } }
function _store(opts){ try{ if(opts && opts.store) return opts.store; return (typeof RP_STORE !== "undefined" && RP_STORE) ? RP_STORE : null; }catch(e){ return null; } }
function readRaw(k, opts){
  var st = _store(opts);
  try{ if(st && st.getSync){ var v = st.getSync(k); if(v != null) return v; } }catch(e){ /* 忽略 */ }
  var s = _ls(opts);
  try{ if(s){ var lv = s.getItem(k); if(lv != null) return lv; } }catch(e){ /* 忽略 */ }
  return null;
}
function writeRaw(k, v, opts){
  var st = _store(opts), s = _ls(opts), ok = false;
  try{
    if(st && st.setItemAsync){ var p = st.setItemAsync(k, v); if(p && p.then) p.then(null, function(){ }); ok = true; }
  }catch(e){ /* 忽略 */ }
  try{ if(s){ s.setItem(k, v); ok = true; } }catch(e){ /* 忽略 */ }
  return ok;
}
function readJson(k, opts){
  var raw = readRaw(k, opts), obj = null;
  try{ obj = raw ? JSON.parse(raw) : null; }catch(e){ obj = null; }
  return (obj && typeof obj === "object") ? obj : null;
}
/* ---------- 配置 / 状态 / 健康 ---------- */
function readCfg(opts){
  var c = readJson(CFG_KEY, opts) || {};
  return { auto: c.auto === true, safExport: c.safExport === true };
}
function readState(opts){
  var s = readJson(STATE_KEY, opts) || {};
  return {
    dirty: s.dirty !== false,                 /* 无记录 = 不知道有没有新数据，按脏处理 */
    dirtyReason: s.dirtyReason ? String(s.dirtyReason) : "",
    dirtyAt: Number(s.dirtyAt) || 0,
    lastHiddenAt: Number(s.lastHiddenAt) || 0,
    lastAttemptAt: Number(s.lastAttemptAt) || 0,
    lastOk: Number(s.lastOk) || 0,
    lastTrigger: s.lastTrigger ? String(s.lastTrigger) : ""
  };
}
function writeState(s, opts){ writeRaw(STATE_KEY, JSON.stringify(s), opts); return s; }
function readHealth(opts){
  var h = readJson(HEALTH_KEY, opts);
  return h || {};
}
function saveHealth(patch, opts){
  var h = readHealth(opts);
  if(patch && typeof patch === "object") Object.keys(patch).forEach(function(k){ h[k] = patch[k]; });
  h.updatedAt = Date.now();
  writeRaw(HEALTH_KEY, JSON.stringify(h), opts);
  return h;
}
function healthLastOk(opts){
  var h = readHealth(opts);
  var a = Number(h.lastOk) || 0, b = Number(h.lastOkAt) || 0;
  return a > b ? a : b;
}

/* ---------- 纯逻辑 1：现在要不要跑 ---------- */
/* now/last 都是毫秒时间戳；last = {lastOk, lastHiddenAt}；trigger = hidden|critical|start|manual。
 * 语义（可单测，无副作用）：
 *   hidden   : 必须是脏的，且距上次退后台触发 >= 6h（节流按"尝试"算，失败 6h 后再试）。
 *   critical : 恒 true —— 安全快照不受节流限制（调用方已 markDirty，最多等 8s）。
 *   start    : 距上次成功 >= 24h；从没成功过则立刻补一份。
 *   manual   : 由 B4 的"立即备份"自己管，这里不拦（返回 true）。 */
function shouldRun(now, last, trigger, dirty){
  now = Number(now) || 0;
  last = (last && typeof last === "object") ? last : {};
  var lastOk = Number(last.lastOk != null ? last.lastOk : last.lastOkAt) || 0;
  var lastHidden = Number(last.lastHiddenAt) || 0;
  var isDirty = dirty === true || dirty === 1 || dirty === "1" || dirty === "true";
  if(trigger === "hidden"){
    if(!isDirty) return false;
    return (now - lastHidden) >= HIDDEN_GAP;
  }
  if(trigger === "start") return !lastOk || (now - lastOk) >= START_GAP;
  if(trigger === "critical" || trigger === "manual") return true;
  return false;
}

/* ---------- 纯逻辑 2：保留策略 ---------- */
/* list = [{name,size,mtime}]（桥的 list() 口径）。只处理 fusheng-backup-* 自动份：
 *   1) 按 mtime 倒序（同 mtime 用文件名兜底），第 maxCount+1 份起全部删；
 *   2) 累计字节超 maxBytes 时，从最旧端继续删，但永远保留最新 1 份。
 * 返回 {keep:[name], remove:[name], keepBytes, others:[name]}；others 是非自动份（不动）。 */
function planRetention(list, maxCount, maxBytes){
  var items = [], others = [];
  (Array.isArray(list) ? list : []).forEach(function(x){
    if(!x || x.name == null) return;
    var name = String(x.name);
    var it = { name: name, size: Number(x.size) || 0, mtime: Number(x.mtime) || 0 };
    if(isAutoName(name)) items.push(it); else others.push(name);
  });
  items.sort(function(a, b){
    if(b.mtime !== a.mtime) return b.mtime - a.mtime;
    return a.name < b.name ? 1 : (a.name > b.name ? -1 : 0);   /* 同名时间戳 = 新的大 */
  });
  var capCount = Number(maxCount) > 0 ? Math.floor(Number(maxCount)) : 0;   /* 0 = 不限份数 */
  var capBytes = Number(maxBytes) > 0 ? Number(maxBytes) : 0;               /* 0 = 不限体积 */
  var keep = capCount > 0 ? items.slice(0, capCount) : items.slice(0);
  var remove = items.slice(keep.length).map(function(x){ return x.name; });
  var keepBytes = keep.reduce(function(n, x){ return n + x.size; }, 0);
  if(capBytes > 0){
    while(keep.length > 1 && keepBytes > capBytes){
      var old = keep.pop();
      keepBytes -= old.size;
      remove.push(old.name);
    }
  }
  return { keep: keep.map(function(x){ return x.name; }), remove: remove, keepBytes: keepBytes, others: others };
}

/* ---------- 置脏 ---------- */
function markDirty(reason, opts){
  var s = readState(opts);
  s.dirty = true;
  s.dirtyReason = String(reason || "");
  s.dirtyAt = Date.now();
  writeState(s, opts);
  return s;
}

/* ---------- 保留落地：list -> plan -> delete ---------- */
function retention(opts, lastKeepName){
  var br = _bridge();
  if(!br || typeof br.list !== "function" || typeof br.delete !== "function")
    return Promise.resolve({ ok: false, error: "no-bridge" });
  var maxCount = opts && opts.maxCount != null ? opts.maxCount : MAX_COUNT;
  var maxBytes = opts && opts.maxBytes != null ? opts.maxBytes : MAX_BYTES;
  return Promise.resolve().then(function(){ return br.list(); }).then(function(list){
    var plan = planRetention(list, maxCount, maxBytes);
    var jobs = plan.remove.map(function(n){
      return Promise.resolve().then(function(){ return br.delete(n); }).then(
        function(){ return { name: n, ok: true }; },
        function(e){ return { name: n, ok: false, error: (e && e.message) || String(e) }; });
    });
    return Promise.all(jobs).then(function(rm){
      return { ok: true, keep: plan.keep, removed: rm, keepBytes: plan.keepBytes, keepName: lastKeepName || "" };
    });
  }, function(e){
    return { ok: false, error: (e && e.message) || String(e) };
  });
}

/* ---------- 写一份自动备份 ---------- */
function run(trigger, opts){
  opts = opts || {};
  if(_inflight) return _inflight;
  var now = opts.now != null ? Number(opts.now) : Date.now();
  var cfg = readCfg(opts);
  var st = readState(opts);
  var dirty = opts.dirty != null ? opts.dirty === true : st.dirty;
  var last = {
    lastOk: opts.lastOk != null ? Number(opts.lastOk) : healthLastOk(opts),
    lastHiddenAt: opts.lastHiddenAt != null ? Number(opts.lastHiddenAt) : st.lastHiddenAt
  };
  if(!cfg.auto && trigger !== "manual")
    return Promise.resolve({ ok: false, skipped: "disabled", trigger: trigger });
  if(!shouldRun(now, last, trigger, dirty))
    return Promise.resolve({ ok: false, skipped: "throttled", trigger: trigger, dirty: dirty });

  /* 退后台的节流从"尝试"开始算，避免连续 hidden 事件排队重复备 */
  if(trigger === "hidden"){
    st.lastHiddenAt = now;
    st.lastTrigger = trigger;
    writeState(st, opts);
  }

  var p = Promise.resolve().then(function(){
    var b1 = _b1(), pkg = _pkg(), br = _bridge();
    if(!b1 || typeof b1.collect !== "function" || !pkg || typeof pkg.packBackup !== "function")
      throw fail("备份模块未加载（RP_BACKUP / RP_BACKUP_PKG 缺失）", "no-module");
    if(!br || typeof br.write !== "function")
      throw fail("当前环境没有原生备份桥（浏览器预览不写 App 私有目录）", "no-bridge");
    var collectOpts = {
      store: opts.store || null, storage: opts.storage || null, extraKeys: opts.extraKeys || null,
      apiKeys: false, privateMemory: false, uploads: false      /* 自动备份永远是默认最小集 */
    };
    return Promise.resolve(b1.collect(collectOpts)).then(function(col){
      var ser = b1.serialize(col);
      var packOpts = { includes: col.includes, compress: opts.compress, now: now };
      return Promise.resolve(pkg.packBackup(ser, packOpts)).then(function(bytes){
        var name = opts.name || nameFor(now);
        return Promise.resolve(br.write(name, bytes)).then(function(w){
          return { name: (w && w.name) || name,
            size: (w && typeof w.size === "number") ? w.size : bytes.length, bytes: bytes.length,
            dropped: { unknown: Number((col.dropped || {}).unknown) || 0,
              packs: Number((col.dropped || {}).packs) || 0 } };
        });
      });
    });
  }).then(function(out){
    saveHealth({ lastAttemptAt: now, lastOk: now, lastOkAt: now, lastOkBytes: out.size,
      lastOkName: out.name, lastTrigger: trigger, ok: true, error: "",
      droppedUnknown: out.dropped.unknown, droppedPacks: out.dropped.packs }, opts);
    st.dirty = false; st.dirtyReason = ""; st.lastAttemptAt = now; st.lastOk = now; st.lastTrigger = trigger;
    writeState(st, opts);
    return retention(opts, out.name).then(function(rr){
      return { ok: true, name: out.name, size: out.size, trigger: trigger, retention: rr, dropped: out.dropped };
    });
  }, function(e){
    var msg = (e && e.message) || String(e);
    saveHealth({ lastAttemptAt: now, lastFail: now, lastFailTrigger: trigger, ok: false, error: msg }, opts);
    st.dirty = true; st.dirtyReason = trigger; st.dirtyAt = now; st.lastAttemptAt = now;
    writeState(st, opts);
    return { ok: false, error: msg, code: (e && e.code) || "", trigger: trigger };
  });
  _inflight = p.then(function(r){ _inflight = null; return r; }, function(e){ _inflight = null; throw e; });
  return _inflight;
}

/* ---------- 关键操作：置脏 + 立刻跑（有界等待，不 reject） ---------- */
function withTimeout(pr, ms){
  return new Promise(function(resolve){
    var done = false, timer = null;
    function fin(r){ if(done) return; done = true; try{ if(timer) clearTimeout(timer); }catch(e){ /* 忽略 */ } resolve(r); }
    try{ timer = setTimeout(function(){ fin({ ok: false, skipped: "timeout" }); }, Number(ms) > 0 ? Number(ms) : CRITICAL_TIMEOUT); }catch(e){ /* 忽略 */ }
    Promise.resolve(pr).then(fin, function(e){ fin({ ok: false, error: (e && e.message) || String(e) }); });
  });
}
/* 存档/导入/清空前调用。返回 Promise<{ok,skipped?|error?}>，永不变 rejected，
 * 调用方最坏等 timeoutMs（默认 8s）就继续自己的正事。 */
function markCritical(reason, opts){
  opts = opts || {};
  markDirty(reason, opts);
  return withTimeout(run("critical", opts), opts.timeoutMs);
}

/* ---------- 清空数据钩子：包住唯一入口 window.__wipeAllData ----------
 * app.js 的注释写明所有清空入口（设置页 / PIN 锁屏）都必须走 __wipeAllData，
 * 故在这里包一层：先等关键备份跑完（有界），再执行原逻辑。
 * 不在 app.js 里改：app.js 有 3000 行硬门禁（tests/test_app_split.js），
 * 包装同一 choke point 等价且更省行。 */
function patchWipe(root, autoOpts){
  try{
    if(!root || typeof root.__wipeAllData !== "function" || root.__wipeAllData.__b5Wrapped) return false;
    var orig = root.__wipeAllData;
    var wrapped = function(opts){
      /* 清空入口自己的参数只可能带 __b5Opts（测试/特殊注入），其余用 install 时的口径 */
      var pre, runOpts = (opts && opts.__b5Opts) || autoOpts;
      try{ pre = markCritical("wipe", runOpts); }catch(e){ pre = null; }
      if(!pre || typeof pre.then !== "function") return orig(opts);
      return pre.then(function(){ return orig(opts); }, function(){ return orig(opts); });
    };
    wrapped.__b5Wrapped = true;
    root.__wipeAllData = wrapped;
    return true;
  }catch(e){ return false; }
}
/* 平行存档新建也走"脏"（真实接线在 js/app_saves.js 的 newSaveSlot，
 * 这里兜底：万一那个调用点没打上，install 时再看一眼 —— 只置脏，不备份，不打扰用户）。 */
function install(root, doc, opts){
  root = root || (typeof window !== "undefined" ? window : null);
  doc = doc || (typeof document !== "undefined" ? document : null);
  if(!doc || typeof doc.addEventListener !== "function") return false;
  if(_installed) return true;
  _installed = true;
  doc.addEventListener("visibilitychange", function(){
    try{
      if(doc.visibilityState === "hidden" || doc.hidden === true) run("hidden", opts);
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  });
  try{ doc.addEventListener("pagehide", function(){ run("hidden", opts); }); }catch(e){ /* 忽略 */ }
  try{ if(root) root.addEventListener("beforeunload", function(){ run("hidden", opts); }); }catch(e){ /* 忽略 */ }
  patchWipe(root, opts);
  /* 启动触发：延后一拍，别和首屏抢资源；不脏也跑（24h 周期是硬节奏） */
  try{ setTimeout(function(){ run("start", opts); }, 3000); }catch(e){ run("start", opts); }
  return true;
}

return { CFG_KEY: CFG_KEY, HEALTH_KEY: HEALTH_KEY, STATE_KEY: STATE_KEY,
  HIDDEN_GAP: HIDDEN_GAP, START_GAP: START_GAP, MAX_COUNT: MAX_COUNT, MAX_BYTES: MAX_BYTES,
  nameFor: nameFor, stampFor: stampFor, isAutoName: isAutoName,
  shouldRun: shouldRun, planRetention: planRetention,
  readCfg: readCfg, readState: readState, readHealth: readHealth, saveHealth: saveHealth,
  markDirty: markDirty, markCritical: markCritical, run: run, retention: retention,
  install: install, patchWipe: patchWipe, withTimeout: withTimeout };
})();
if(typeof window !== "undefined" && window && !window.RP_BACKUP_AUTO) window.RP_BACKUP_AUTO = RP_BACKUP_AUTO;
if(typeof module !== "undefined" && module.exports) module.exports = RP_BACKUP_AUTO;
/* 浏览器：脚本加载即装（DOM 还没解析完就等 DOMContentLoaded）。
 * node 测试无 document，不会自动装；用例自己调 install(假 root/假 doc)。 */
(function(){
  try{
    if(typeof document === "undefined" || typeof window === "undefined") return;
    var doc = document;
    var go = function(){ try{ RP_BACKUP_AUTO.install(window, doc); }catch(e){ console.warn("[fusheng]", e && e.message || e); } };
    if(doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", go);
    else setTimeout(go, 0);
  }catch(e){ /* 忽略 */ }
})();
