const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
/* 真搬家键（第二批：蒸馏包/断点/壁纸/助手/平行存档）语义：
 * - isMoveKey 命中与排除（小索引键 nd_package_index / nd_distill_ckpt_idx 留在 LS）
 * - syncBig 对小体积搬家键也走搬家（不受 64KB 门限）：落 IDB、回读验证、删 LS 副本
 * - warmCache 清扫存量：无标记的老 LS 键启动即搬走，getSync 仍可同步读到
 * - 无 IDB 环境：syncBig 不动 LS（回退安全） */
function makeLS(){
  const store = {};
  const ls = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    key: i => Object.keys(store)[i] != null ? Object.keys(store)[i] : null,
    _store: store,
  };
  Object.defineProperty(ls, "length", {get: () => Object.keys(store).length});
  return ls;
}
function makeFakeIDB(){
  const map = new Map();
  const db = {
    objectStoreNames: {contains: () => true},
    createObjectStore(){},
    transaction(){
      return { objectStore(){
        return {
          get(k){ return mkReq(map.has(k) ? {k, v: map.get(k)} : undefined); },
          put(rec){ map.set(rec.k, rec.v); return mkReq(undefined); },
          delete(k){ map.delete(k); return mkReq(undefined); },
        };
      }};
    }
  };
  function mkReq(result){
    const r = {result, error: null};
    let okH = null, errH = null;
    Object.defineProperty(r, "onsuccess", {
      get: () => okH,
      set(fn){ okH = fn; if(typeof fn === "function") fn({target: r}); }
    });
    Object.defineProperty(r, "onerror", {
      get: () => errH, set(fn){ errH = fn; }
    });
    return r;
  }
  return {
    _map: map,
    open(){
      const r = {result: db, error: null};
      Object.defineProperty(r, "onupgradeneeded", {
        get: () => null,
        set(fn){ if(typeof fn === "function") fn({target: r}); }
      });
      Object.defineProperty(r, "onsuccess", {
        get: () => null,
        set(fn){ if(typeof fn === "function") fn({target: r}); }
      });
      Object.defineProperty(r, "onerror", {get: () => null, set(){}});
      Object.defineProperty(r, "onblocked", {get: () => null, set(){}});
      return r;
    }
  };
}
function loadModule(extra){
  const ls = makeLS();
  const ctx = Object.assign({localStorage: ls, console}, extra || {});
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/store.js", "utf8"), ctx, {filename: "store.js"});
  return {ctx, ls, E: c => vm.runInContext(c, ctx)};
}
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const tick = () => new Promise(r => setTimeout(r, 10));

async function main(){
  /* ---- isMoveKey 命中/排除 ---- */
  {
    const {E} = loadModule();
    t("包数据键是搬家键", E('RP_STORE.isMoveKey("nd_package_p1_char_甲")') === true);
    t("包 meta 是搬家键", E('RP_STORE.isMoveKey("nd_package_p1_meta")') === true);
    t("包索引不是搬家键", E('RP_STORE.isMoveKey("nd_package_index")') === false);
    t("断点是搬家键", E('RP_STORE.isMoveKey("nd_distill_ckpt_ab12_3")') === true);
    t("断点映射不是搬家键", E('RP_STORE.isMoveKey("nd_distill_ckpt_idx")') === false);
    t("壁纸是搬家键", E('RP_STORE.isMoveKey("nd_wallpaper_global")') === true);
    t("助手对话是搬家键", E('RP_STORE.isMoveKey("nd_asst_convo_v1")') === true);
    t("平行存档是搬家键", E('RP_STORE.isMoveKey("nd_saves_builtin_x")') === true);
    t("普通键不是搬家键", E('RP_STORE.isMoveKey("nd_rp_cfg_v1")') === false);
    t("历史键不靠搬家名单", E('RP_STORE.isMoveKey("nd_chat_x")') === false);
    t("新前缀进大键表", E('RP_STORE.isBigKey("nd_package_p1_meta")') === true
      && E('RP_STORE.isBigKey("nd_distill_ckpt_ab12_3")') === true
      && E('RP_STORE.isBigKey("nd_wallpaper_global")') === true
      && E('RP_STORE.isBigKey("nd_asst_convo_v1")') === true);
  }
  /* ---- syncBig：小体积搬家键也搬（不受 64KB 门限） ---- */
  {
    const fake = makeFakeIDB();
    const {ls, E} = loadModule({indexedDB: fake});
    const small = JSON.stringify({novel: "测试书", chars: ["甲"]});
    ls.setItem("nd_package_p1_meta", small);
    E('RP_STORE.syncBig("nd_package_p1_meta", ' + JSON.stringify(small) + ")");
    await tick(); await tick();
    t("syncBig 后 LS 副本删除", !("nd_package_p1_meta" in ls._store));
    t("syncBig 后数据在 IDB", fake._map.get("nd_package_p1_meta") === small);
    t("syncBig 后 getSync 可读", E('RP_STORE.getSync("nd_package_p1_meta")') === small);
    t("syncBig 后留复制标记", ls._store["nd_idbcopied_nd_package_p1_meta"] === "1");
    /* 小索引键不受影响：syncBig 对它走复制/忽略，LS 原样保留 */
    ls.setItem("nd_package_index", "[\"p1\"]");
    E('RP_STORE.syncBig("nd_package_index", "[\\"p1\\"]")');
    await tick();
    t("包索引仍留在 LS", ls._store["nd_package_index"] === "[\"p1\"]");
  }
  /* ---- warmCache 清扫存量：无标记老键启动搬走 ---- */
  {
    const fake = makeFakeIDB();
    const {ls, E} = loadModule({indexedDB: fake});
    const ckpt = "c".repeat(5000), convo = "a".repeat(3000), saves = "s".repeat(4000);
    ls.setItem("nd_distill_ckpt_zz9_1", ckpt);
    ls.setItem("nd_asst_convo_v1", convo);
    ls.setItem("nd_saves_builtin_run1_甲", saves);
    ls.setItem("nd_package_index", "[\"p1\"]");
    ls.setItem("nd_distill_ckpt_idx", "{\"p1\":\"nd_distill_ckpt_zz9_1\"}");
    await E("RP_STORE.warmCache()");
    await tick();
    t("存量断点已搬走", !("nd_distill_ckpt_zz9_1" in ls._store)
      && fake._map.get("nd_distill_ckpt_zz9_1") === ckpt);
    t("存量助手对话已搬走", !("nd_asst_convo_v1" in ls._store)
      && fake._map.get("nd_asst_convo_v1") === convo);
    t("存量平行存档已搬走", !("nd_saves_builtin_run1_甲" in ls._store)
      && fake._map.get("nd_saves_builtin_run1_甲") === saves);
    t("搬走后 getSync 读断点", E('RP_STORE.getSync("nd_distill_ckpt_zz9_1")') === ckpt);
    t("搬走后 getSync 读助手对话", E('RP_STORE.getSync("nd_asst_convo_v1")') === convo);
    t("小索引键留在 LS", ls._store["nd_package_index"] === "[\"p1\"]"
      && ls._store["nd_distill_ckpt_idx"] === "{\"p1\":\"nd_distill_ckpt_zz9_1\"}");
    /* 幂等：再跑一次 warmCache 无变化 */
    await E("RP_STORE.warmCache()");
    t("清扫幂等", fake._map.get("nd_distill_ckpt_zz9_1") === ckpt);
  }
  /* ---- 无 IDB：回退安全，LS 原样 ---- */
  {
    const {ls, E} = loadModule();
    ls.setItem("nd_package_p1_meta", "v1");
    E('RP_STORE.syncBig("nd_package_p1_meta", "v1")');
    await tick();
    t("无IDB时 syncBig 不删 LS", ls._store["nd_package_p1_meta"] === "v1");
    await E("RP_STORE.warmCache()");
    t("无IDB时 warmCache 不删 LS", ls._store["nd_package_p1_meta"] === "v1");
  }
}
main().then(() => {
  console.log(pass + " pass, " + fail + " fail");
  process.exitCode = fail ? 1 : 0;
}).catch(e => {
  console.log("FATAL:", e && e.message);
  console.log(pass + " pass, " + (fail + 1) + " fail");
  process.exitCode = 1;
});
