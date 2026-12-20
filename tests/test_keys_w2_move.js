/* W2 MOVE 直读键保护回归 (2026-12-19)
 * 覆盖：
 *  1) 三个被直读的键进 MOVE_EXCLUDE：isMoveKey=false，warmCache/syncBig 不搬走其 LS 副本；
 *  2) commands.js 的 nd_package_* 兜底读路径优先 RP_STORE.getSync，无值再回落 localStorage；
 *  3) tools_ext.js 的 nd_package_* 兜底读路径同样优先 RP_STORE.getSync，无值再回落 localStorage。
 * 运行：node tests/test_keys_w2_move.js
 */
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(path.join(WWW, "rp", f), "utf8");

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const tick = () => new Promise(r => setTimeout(r, 10));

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
    Object.defineProperty(r, "onerror", {get: () => errH, set(fn){ errH = fn; }});
    return r;
  }
  return {
    _map: map,
    open(){
      const r = {result: db, error: null};
      Object.defineProperty(r, "onupgradeneeded", {
        get: () => null, set(fn){ if(typeof fn === "function") fn({target: r}); }
      });
      Object.defineProperty(r, "onsuccess", {
        get: () => null, set(fn){ if(typeof fn === "function") fn({target: r}); }
      });
      Object.defineProperty(r, "onerror", {get: () => null, set(){}});
      Object.defineProperty(r, "onblocked", {get: () => null, set(){}});
      return r;
    }
  };
}
function loadStore(extra){
  const ls = makeLS();
  const ctx = Object.assign({localStorage: ls, console}, extra || {});
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(rp("store.js"), ctx, {filename: "store.js"});
  return {ctx, ls, E: c => vm.runInContext(c, ctx)};
}

/* 最小工具链宿主（参照 tests/lib_toolenv.js，但由各场景自行注入 RP_STORE/夹具） */
function makeToolEnv(){
  const ls = makeLS();
  function mkEl(){
    return {innerHTML: "", textContent: "", value: "",
      style: {setProperty(){}, removeProperty(){}, getPropertyValue(){ return ""; }}, dataset: {},
      classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
      querySelector(){ return null; }, querySelectorAll(){ return []; },
      addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
      setAttribute(){}, getAttribute(){ return null; }, closest(){ return null; },
      scrollTo(){}, focus(){}};
  }
  const els = {};
  const document = {
    body: mkEl(), head: mkEl(), documentElement: mkEl(),
    getElementById: id => els[id] || (els[id] = mkEl()),
    querySelector: sel => { const m = String(sel).match(/^#([\w-]+)$/); return m ? (els[m[1]] || (els[m[1]] = mkEl())) : null; },
    querySelectorAll: () => [], createElement: () => mkEl(),
    addEventListener(){}, removeEventListener(){},
  };
  const ctx = {
    localStorage: ls, document,
    console: {log(){}, warn(){}, error(){}, info(){}},
    alert(){}, confirm(){ return true; }, prompt(){ return null; },
    setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
    requestAnimationFrame: () => 0,
    fetch: () => Promise.reject(new Error("no net")),
    navigator: {userAgent: "node"},
    addEventListener(){}, scrollTo(){},
    Date, Math, JSON, RegExp, Object, Array, String, Number, Boolean,
    parseInt, parseFloat, Promise, Map, Set, Error,
    __DATA__: {index: [], runs: {}, rp_cards: {}},
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  ctx.RP_LAZY = { ensureGroup: () => Promise.resolve(), groupReady: () => true };
  ["theme.js", "classics.js", "toolreg.js", "commands.js", "tools_ext.js", "assistant.js"]
    .forEach(f => vm.runInContext(rp(f), ctx, {filename: f}));
  return {ctx, ls, CMD: ctx.RP_COMMANDS};
}

async function main(){
  /* ================= 1. 排除键与搬家逻辑 ================= */
  {
    const {E} = loadStore();
    const keys = ["nd_asst_fab_pos", "nd_asst_follow_theme_v1", "nd_distill_ckpt_all"];
    keys.forEach(k => t("排除键不是搬家键: " + k, E('RP_STORE.isMoveKey(' + JSON.stringify(k) + ')') === false));
    /* 对照：同前缀的正常搬家键仍应命中 */
    t("对照 nd_asst_convo_v1 仍是搬家键", E('RP_STORE.isMoveKey("nd_asst_convo_v1")') === true);
    t("对照 nd_distill_ckpt_p1_1 仍是搬家键", E('RP_STORE.isMoveKey("nd_distill_ckpt_p1_1")') === true);
  }
  {
    const fake = makeFakeIDB();
    const {ls, E} = loadStore({indexedDB: fake});
    const vals = {
      "nd_asst_fab_pos": "{\"x\":12,\"y\":34}",
      "nd_asst_follow_theme_v1": "1",
      "nd_distill_ckpt_all": "{\"p1\":\"nd_distill_ckpt_p1_1\"}",
    };
    Object.keys(vals).forEach(k => ls.setItem(k, vals[k]));
    await E("RP_STORE.warmCache()");
    await tick(); await tick();
    Object.keys(vals).forEach(k => {
      t("warmCache 不搬走 " + k,
        ls._store[k] === vals[k] && !fake._map.has(k));
    });
    /* syncBig 同样不删 LS 副本（命中前缀但不属于搬家键族） */
    Object.keys(vals).forEach(k => {
      E('RP_STORE.syncBig(' + JSON.stringify(k) + ',' + JSON.stringify(vals[k]) + ')');
    });
    await tick(); await tick();
    Object.keys(vals).forEach(k => {
      t("syncBig 不删 " + k + " 的 LS 副本", ls._store[k] === vals[k]);
    });
  }

  /* ================= 2. commands.js 读路径优先 RP_STORE ================= */
  {
    const {ctx, ls, CMD} = makeToolEnv();
    /* 定义 RP_STORE：getSync 对新值返回，旧键返回 null 触发 LS 回落 */
    const storeMap = {
      "nd_package_index": JSON.stringify([{id: "p1", novel: "新书", created: 1}]),
      "nd_package_p1_meta": JSON.stringify({id: "p1", novel: "新书", created: 1,
        characters: [{name: "甲"}]}),
      "nd_package_p1_char_甲": "{\"card\":true}",
    };
    ctx.RP_STORE = {
      getSync: k => (k in storeMap ? storeMap[k] : null),
    };
    /* localStorage 里放旧值/空值：若读路径仍直读 LS，会看到旧书且进度 0/1 */
    ls.setItem("nd_package_index", JSON.stringify([{id: "p1", novel: "旧书", created: 1}]));
    ls.setItem("nd_package_p1_meta", JSON.stringify({id: "p1", novel: "旧书", created: 1,
      characters: [{name: "甲"}]}));

    const out = await CMD.get("distill_status").run({}, {});
    t("commands distill_status 读包索引/元数据优先 RP_STORE（见新书）",
      typeof out === "string" && out.indexOf("《新书》") >= 0 && out.indexOf("旧书") < 0);
    t("commands distillCardStats 优先 RP_STORE 读角色卡（进度 1/1）",
      typeof out === "string" && out.indexOf("1/1 张角色卡") >= 0);
    /* 回落验证：RP_STORE 对只存在 LS 的包返回 null，LS 有值 */
    ls.setItem("nd_package_ls_only_meta", JSON.stringify({id: "ls_only", novel: "回落书", created: 2,
      characters: [{name: "乙"}]}));
    ls.setItem("nd_package_index", JSON.stringify([{id: "ls_only", novel: "回落书", created: 2}]));
    const storeMap2 = {};
    ctx.RP_STORE = {getSync: k => (k in storeMap2 ? storeMap2[k] : null)};
    /* 用 distill_status 走包分支验证回落读取 */
    const out2 = await CMD.get("distill_status").run({}, {});
    t("commands 无 RP_STORE 值时回落 localStorage（见回落书）",
      typeof out2 === "string" && out2.indexOf("《回落书》") >= 0);
  }

  /* ================= 3. tools_ext.js 读路径优先 RP_STORE ================= */
  {
    const {ctx, ls, CMD} = makeToolEnv();
    /* DISTILL_PACKAGE 存在但读取抛错，逼 tools_ext 走兜底路径 */
    ctx.DISTILL_PACKAGE = {
      listPackages(){ throw new Error("distill 模块异常"); },
      getPackage(){ throw new Error("distill 模块异常"); },
    };
    const storeMap = {
      "nd_package_index": JSON.stringify([{id: "p1", novel: "新书", created: 1}]),
      "nd_package_p1_meta": JSON.stringify({id: "p1", novel: "新书", characters: [{name: "甲"}]}),
    };
    ctx.RP_STORE = {getSync: k => (k in storeMap ? storeMap[k] : null)};
    ls.setItem("nd_package_index", JSON.stringify([{id: "p1", novel: "旧书", created: 1}]));
    ls.setItem("nd_package_p1_meta", JSON.stringify({id: "p1", novel: "旧书", characters: [{name: "甲"}]}));

    const out = await CMD.get("distill_list_packages").run({}, {});
    t("tools_ext pkgList/pkgGet 优先 RP_STORE（见新书）",
      typeof out === "string" && out.indexOf("《新书》") >= 0 && out.indexOf("旧书") < 0);
    /* 回落：RP_STORE 返回 null，应读 LS */
    ctx.RP_STORE = {getSync: () => null};
    const out2 = await CMD.get("distill_list_packages").run({}, {});
    t("tools_ext 无 RP_STORE 值时回落 localStorage（见旧书）",
      typeof out2 === "string" && out2.indexOf("《旧书》") >= 0);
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
