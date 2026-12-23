/* P0STORE 回归：store.js 事务提交/标记原子性/文件降级 + saveHist 归档与落盘顺序 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { appSource } = require("./lib_appsrc.js");
const src = appSource(WWW);

function extract(src, name){
  const pats = ["(?:let|const|var)\\s+" + name + "\\s*=\\s*\\([^)]*\\)\\s*=>"];
  for(const p of pats){
    const m = src.match(new RegExp(p));
    if(!m) continue;
    let j = src.indexOf("{", m.index), depth = 0;
    for(let k = j; k < src.length; k++){
      if(src[k] === "{") depth++;
      else if(src[k] === "}" && --depth === 0) return src.slice(m.index, k + 1);
    }
  }
  throw new Error("not found: " + name);
}
const SAVE_SRC = extract(src, "saveHist");

function makeLS(opts){
  opts = opts || {};
  const store = {};
  const ls = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => {
      if(opts.failSet && opts.failSet(String(k), String(v))) throw new Error("quota");
      store[k] = String(v);
    },
    removeItem: k => { delete store[k]; },
    key: i => Object.keys(store)[i] != null ? Object.keys(store)[i] : null,
    _store: store,
  };
  Object.defineProperty(ls, "length", {get: () => Object.keys(store).length});
  return ls;
}

/* 可注入事务提交时序的 fake IDB */
function makeFakeIDB(opts){
  opts = opts || {};
  const map = new Map();
  const db = {
    objectStoreNames: {contains: () => true},
    createObjectStore(){},
    transaction(){
      const tx = {oncomplete: null, onabort: null, onerror: null, error: null};
      tx.objectStore = function(){
        return {
          get(k){ return mkReq(map.has(k) ? {k, v: map.get(k)} : undefined, tx); },
          put(rec){
            const r = mkReq(undefined, tx);
            r._after = () => map.set(rec.k, rec.v);
            return r;
          },
          delete(k){
            const r = mkReq(undefined, tx);
            r._after = () => map.delete(k);
            return r;
          },
        };
      };
      return tx;
    }
  };
  function mkReq(result, tx){
    const r = {result, error: null};
    let okH = null, errH = null;
    Object.defineProperty(r, "onsuccess", {
      get: () => okH,
      set(fn){
        okH = fn;
        if(typeof fn === "function"){
          Promise.resolve().then(() => {
            if(!opts.abortCommit && r._after) r._after();
            if(typeof fn === "function") fn({target: r});
            if(opts.abortCommit){
              if(typeof tx.onerror === "function") tx.onerror({target: {error: new Error("commit abort")}});
              if(typeof tx.onabort === "function") tx.onabort({target: tx});
              return;
            }
            if(typeof tx.oncomplete === "function") tx.oncomplete({target: tx});
          });
        }
      }
    });
    Object.defineProperty(r, "onerror", {get: () => errH, set(fn){ errH = fn; }});
    return r;
  }
  return {
    _map: map,
    open(){
      const r = {result: db, error: null};
      Object.defineProperty(r, "onupgradeneeded", {get: () => null, set(fn){ if(typeof fn === "function") fn({target: r}); }});
      Object.defineProperty(r, "onsuccess", {get: () => null, set(fn){ if(typeof fn === "function") fn({target: r}); }});
      Object.defineProperty(r, "onerror", {get: () => null, set(){}});
      Object.defineProperty(r, "onblocked", {get: () => null, set(){}});
      return r;
    }
  };
}

function makeBridge(quota){
  const files = {};
  let total = 0;
  const bytes = s => Buffer.byteLength(s || "", "utf8");
  return {
    ndFileWrite(name, text){
      const b = bytes(text), old = (name in files) ? bytes(files[name]) : 0;
      if(total - old + b > quota) return "err:quota";
      total = total - old + b;
      files[name] = String(text == null ? "" : text);
      return "ok";
    },
    ndFileRead(name){ return (name in files) ? files[name] : null; },
    ndFileDelete(name){ if(name in files){ total -= bytes(files[name]); delete files[name]; } return true; },
    ndFileSize(name){ return (name in files) ? bytes(files[name]) : -1; },
    ndFileTotal(){ return total; },
    ndFileList(){ return JSON.stringify(Object.keys(files)); },
    ndFileClear(){ for(const k in files){ total -= bytes(files[k]); delete files[k]; } return true; },
    _files: files,
    _setQuota(q){ quota = q; }
  };
}
function loadStore(extra, lsOpts){
  const ls = makeLS(lsOpts);
  const ctx = Object.assign({localStorage: ls, console}, extra || {});
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  if(extra && extra.__withFile){
    vm.runInContext(fs.readFileSync(WWW + "/rp/filestore.js", "utf8"), ctx, {filename: "filestore.js"});
  }
  vm.runInContext(fs.readFileSync(WWW + "/rp/store.js", "utf8"), ctx, {filename: "store.js"});
  return {ctx, ls, E: c => vm.runInContext(c, ctx)};
}

function mkSaveEnv(opts){
  opts = opts || {};
  const store = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => {
      if(opts.failSet && opts.failSet(String(k), String(v))) throw new Error("quota");
      store[k] = String(v);
    },
    removeItem: k => { delete store[k]; },
  };
  const MEM = {};
  const arcWrites = [], toasts = [], writes = [];
  const RP_STORE = opts.RP_STORE || {
    isBigKey: k => String(k).indexOf("nd_chat_") === 0 || String(k).indexOf("nd_chatarc_") === 0,
    getSync: k => (k in MEM ? MEM[k] : (k in store ? store[k] : null)),
    cacheGet: k => (k in MEM ? MEM[k] : null),
    cacheSet: (k, v) => { MEM[k] = String(v); },
    syncBig: (k, v) => { if(String(k).indexOf("nd_chatarc_") === 0) arcWrites.push([k, String(v)]); },
  };
  const ctx = {
    console, localStorage, RP_STORE, store, MEM, arcWrites, toasts, writes,
    __toastOnceAt: {},
    isQuotaErr: e => !!e && e.name === "QuotaExceededError",
    rpToast: m => toasts.push(String(m)),
    rpToastOnce: function(m){ toasts.push(String(m)); },
  };
  vm.createContext(ctx);
  vm.runInContext(SAVE_SRC, ctx);
  return {E: code => vm.runInContext(code, ctx), store, MEM, arcWrites, toasts, writes, ctx};
}

function loadSaveWithStore(extra, lsOpts){
  const env = loadStore(extra, lsOpts);
  const ctx = env.ctx;
  ctx.__toastOnceAt = {};
  ctx.__toasts = [];
  ctx.rpToastOnce = m => { ctx.__toasts.push(String(m)); };
  ctx.rpToast = ctx.rpToastOnce;
  ctx.isQuotaErr = e => !!e && e.name === "QuotaExceededError";
  vm.runInContext(SAVE_SRC, ctx);
  return {ls: env.ls, E: env.E, ctx};
}

const mkMsgs = n => Array.from({length:n}, (_, i) => ({
  mid: "m" + (i + 1), role: (i % 2) ? "assistant" : "user", content: "m" + (i + 1), ts: 1700000000000 + i + 1
}));

let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : (fail++, console.log("FAIL:", name)); };
const tick = () => new Promise(r => setTimeout(r, 5));

(async () => {
/* 1) IDB 写不等 commit / commit abort 不得假成功 */
{
  const fake = makeFakeIDB({abortCommit: true});
  const {ls, E} = loadStore({indexedDB: fake}, {
    failSet: k => k === "nd_chat_tx" || k.indexOf("nd_idbidx_") === 0 || k.indexOf("nd_idbcopied_") === 0
  });
  let rejected = false;
  try{ await E('RP_STORE.setItemAsync("nd_chat_tx","new-val")'); }
  catch(e){ rejected = true; }
  t("commit abort 且回退LS失败时 setItemAsync 必须 reject", rejected === true);
  t("commit abort 不得写 IDX 标记", !("nd_idbidx_nd_chat_tx" in ls._store));
  t("commit abort 不得当成功保留新值", !fake._map.has("nd_chat_tx") || fake._map.get("nd_chat_tx") !== "new-val");
}

/* 2) 标记写失败绝不得删除 LS 副本成孤儿 */
{
  const bridge = makeBridge(2*1024*1024*1024);
  const {ls, E} = loadStore({Android: bridge, __withFile: true}, {
    failSet: k => k.indexOf("nd_fileidx_") === 0
  });
  const K = "nd_chat_mark_file", big = "z".repeat(300*1024);
  ls.setItem(K, big);
  E(`RP_STORE.syncBig(${JSON.stringify(K)}, ${JSON.stringify(big)})`);
  await tick(); await tick();
  const got = await E(`RP_STORE.getItemAsync(${JSON.stringify(K)})`);
  t("FILE 标记写失败时保留 LS 副本可读", ls.getItem(K) === big && got === big);
}
{
  const fake = makeFakeIDB();
  const {ls, E} = loadStore({indexedDB: fake}, {
    failSet: k => k.indexOf("nd_idbidx_") === 0 || k.indexOf("nd_idbcopied_") === 0
  });
  let rejected = false;
  try{ await E('RP_STORE.setItemAsync("nd_chat_m2","val2")'); }
  catch(e){ rejected = true; }
  t("IDX 标记写失败时 setItemAsync 不得假成功", rejected === true);
  const K = "nd_package_m3", v = "{\"x\":1}";
  ls.setItem(K, v);
  E(`RP_STORE.syncBig(${JSON.stringify(K)}, ${JSON.stringify(v)})`);
  await tick(); await tick();
  t("搬家标记写失败时不得删除 LS 副本", ls.getItem(K) === v);
}

/* 3) 文件层降级/重写失败顺序：新值确认落盘前不得删旧文件或旧标记 */
{
  const bridge = makeBridge(2*1024*1024*1024);
  const {ls, E} = loadStore({Android: bridge, __withFile: true}, {
    failSet: (k, v) => k === "nd_chat_shrink" && v.length < 100
  });
  const K = "nd_chat_shrink", big = "s".repeat(300*1024);
  await E(`RP_STORE.setItemAsync(${JSON.stringify(K)}, ${JSON.stringify(big)})`);
  t("3a 初始写入文件层", bridge._files[K] === big && ls.getItem("nd_fileidx_"+K) === "1");
  let rej = false;
  try{ await E(`RP_STORE.setItemAsync(${JSON.stringify(K)}, "small-new")`); }
  catch(e){ rej = true; }
  t("3a 降级写失败必须 reject（不得假成功）", rej === true);
  t("3a 降级失败保留旧文件与旧标记", bridge._files[K] === big
    && ls.getItem("nd_fileidx_"+K) === "1");
  t("3a 降级失败仍能读回旧值", await E(`RP_STORE.getItemAsync(${JSON.stringify(K)})`) === big);
}
{
  const bridge = makeBridge(2*1024*1024*1024);
  const fake = makeFakeIDB();
  const {ls, E} = loadStore({Android: bridge, indexedDB: fake, __withFile: true});
  const K = "nd_chat_rewrite", oldV = "o".repeat(300*1024), newV = "n".repeat(300*1024);
  await E(`RP_STORE.setItemAsync(${JSON.stringify(K)}, ${JSON.stringify(oldV)})`);
  bridge._setQuota(10); /* 文件层新写失败，回退 IDB */
  await E(`RP_STORE.setItemAsync(${JSON.stringify(K)}, ${JSON.stringify(newV)})`);
  t("3b 文件重写失败回退 IDB 后旧 FILE 标记清除", ls.getItem("nd_fileidx_"+K) === null);
  const got = await E(`RP_STORE.getItemAsync(${JSON.stringify(K)})`);
  t("3b 读回新值而非被旧文件遮住", got === newV);
}

/* 4) saveHist 归档先于截断；归档失败/坏档不得丢旧消息 */
{
  const K = "nd_chat_r1_归档", ARC = "nd_chatarc_" + K;
  const env = mkSaveEnv({failSet: k => k === ARC});
  const h = mkMsgs(200);
  env.E(`__r = saveHist(${JSON.stringify(K)}, ${JSON.stringify(h)})`);
  const r = env.E("__r");
  const main = JSON.parse(env.store[K] || "[]");
  t("4a 归档写失败 archivedOk=false", r.archivedOk === false && r.archived === 0);
  t("4a 归档失败时主历史保留全部旧消息", main.length === 200 && main[0].content === "m1");
  t("4a 归档失败不写坏归档键", !(ARC in env.store));
  t("4a 归档失败有可见 toast", env.toasts.some(x => x.indexOf("归档失败") >= 0));
}
{
  const K = "nd_chat_r1_坏档", ARC = "nd_chatarc_" + K;
  const env = mkSaveEnv();
  env.store[ARC] = "{bad json";
  const h = mkMsgs(200);
  env.E(`__r = saveHist(${JSON.stringify(K)}, ${JSON.stringify(h)})`);
  const r = env.E("__r");
  const main = JSON.parse(env.store[K] || "[]");
  t("4b 坏归档拒绝覆盖", env.store[ARC] === "{bad json");
  t("4b 坏归档 archivedOk=false", r.archivedOk === false);
  t("4b 坏归档时保留主历史旧消息", main.length === 200 && main[0].content === "m1");
}

/* 5) 大键不先写满 LS；缓存只在确认落盘后更新 */
{
  const fake = makeFakeIDB({abortCommit: true});
  const {ls, E} = loadStore({indexedDB: fake}, {
    failSet: k => k === "nd_chat_nocache"
  });
  E('RP_STORE.syncBig("nd_chat_nocache", "new-big-value")');
  await tick(); await tick();
  t("5a 持久化失败时 syncBig 不得更新 MEM 假成功", E('RP_STORE.cacheGet("nd_chat_nocache")') === null);
}
{
  const bridge = makeBridge(2*1024*1024*1024);
  let lsValueWrites = 0;
  const {ls, E, ctx} = loadSaveWithStore({Android: bridge, __withFile: true}, {
    failSet: (k, v) => {
      if(k === "nd_chat_r1_big") { lsValueWrites++; throw new Error("quota"); }
      return false;
    }
  });
  const K = "nd_chat_r1_big";
  const h = Array.from({length: 10}, (_, i) => ({mid:"b"+i, role:"user",
    content:"B".repeat(40000) + i, ts: 1700000000000 + i}));
  E(`__r = saveHist(${JSON.stringify(K)}, ${JSON.stringify(h)})`);
  const r = E("__r");
  t("5b 大历史走文件层时跳过写满 LS", lsValueWrites === 0);
  t("5b 大历史文件层写成功且报告 durableSaved", r.durableSaved === true && r.ok === true);
  t("5b 大历史可从文件层读回", (await E(`RP_STORE.getItemAsync(${JSON.stringify(K)})`)).length >= 400000);
  t("5b 大历史 MEM 同步可读", E(`RP_STORE.cacheGet(${JSON.stringify(K)})`).length >= 400000);
  t("5b 大历史 LS 无副本", ls.getItem(K) === null);
}
{
  const bridge = makeBridge(2*1024*1024*1024);
  const {ls, E} = loadSaveWithStore({Android: bridge, __withFile: true}, {
    failSet: k => k.indexOf("nd_fileidx_") === 0
  });
  const K = "nd_chat_r1_bigmark";
  const h = Array.from({length: 10}, (_, i) => ({mid:"bm"+i, role:"user",
    content:"M".repeat(40000) + i, ts: 1700000000000 + i}));
  E(`__r = saveHist(${JSON.stringify(K)}, ${JSON.stringify(h)})`);
  const r = E("__r");
  await tick(); await tick();
  t("5c 同步文件标记写失败回退 LS 且不假成功", r.durableSaved === true
    && ls.getItem(K) != null && bridge._files[K] === undefined);
}

console.log(`p0store: pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
