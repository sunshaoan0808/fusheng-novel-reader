/* W4 字号键归一（2026-12-20）
 * 事实源唯一为 nd_font_scale；存量旧键 nd_fontscale 只在“全局键无值”时兜底迁移。
 * 覆盖四条真实路径：
 *   1) soul_p.fontScale() 旧键迁移后写回新键，并清掉旧键（读写不再两套事实源）；
 *   2) app_prefs.getFontScale() 旧键兜底读取 + 迁移写回新键；
 *   3) index.html 首屏内联脚本同样读旧键兜底（首帧不闪回默认档）；
 *   4) soul_p.reset5() 同时清 nd_font_scale 与旧键 nd_fontscale。
 * 全部走真实模块代码/真实 html，不做纯字符串断言（html 部分做内联脚本真跑）。
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES } = require("./lib_appsrc.js");

let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n, extra === undefined ? "" : extra)); };

/* ---------- 通用内存 Storage ---------- */
function mkStore(seed){
  const m = Object.assign({}, seed || {});
  return {
    _m: m,
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; },
  };
}

/* ---------- 1) soul_p：旧键迁移 + reset5 双清 ---------- */
{
  const store = mkStore({ nd_fontscale: "1.3" });
  const ctx = { localStorage: store, console, window: null };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/soul_p.js", "utf8"), ctx, { filename: "rp/soul_p.js" });
  const P = vm.runInContext("RP_SOUL_P", ctx);

  t("S1 旧键 1.3 被 fontScale 读到", P.fontScale() === 1.3, store._m);
  t("S1 迁移后新键已落盘", store._m.nd_font_scale === "1.3", store._m.nd_font_scale);
  t("S1 迁移后旧键已清除（只留一个事实源）", !("nd_fontscale" in store._m), store._m);

  /* 新键已在：旧键残留也不该盖过新键 */
  store._m.nd_font_scale = "0.9";
  store._m.nd_fontscale = "1.3";
  t("S2 新键优先，旧键不覆盖", P.fontScale() === 0.9, store._m);

  /* reset5：两键都清，且回落到默认 1 */
  store._m.nd_font_scale = "1.15";
  store._m.nd_fontscale = "1.3";
  P.reset5();
  t("S3 reset5 清掉新键", !("nd_font_scale" in store._m), store._m);
  t("S3 reset5 清掉旧键", !("nd_fontscale" in store._m), store._m);
  t("S3 reset5 后字号回落默认 1", P.fontScale() === 1, P.fontScale());

  /* 脏旧键不该把新键写成脏值之外的合法档：迁移保持原样但也只写到新键 */
  const store2 = mkStore({ nd_fontscale: "abc" });
  const ctx2 = { localStorage: store2, console, window: null };
  ctx2.window = ctx2;
  vm.createContext(ctx2);
  vm.runInContext(fs.readFileSync(WWW + "/rp/soul_p.js", "utf8"), ctx2, { filename: "rp/soul_p.js" });
  const P2 = vm.runInContext("RP_SOUL_P", ctx2);
  t("S4 旧键脏值不写入新键", !("nd_font_scale" in store2._m), store2._m);
  t("S4 旧键脏值时回落 1", P2.fontScale() === 1, store2._m);
}

/* ---------- 2) app_prefs.getFontScale：旧键兜底 + 迁移 ---------- */
function loadAppPrefs(store){
  const els = {};
  const mkEl = () => ({
    innerHTML: "", textContent: "", value: "", checked: false,
    classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } },
    style: { _p:{}, setProperty(k, v){ this._p[k] = v; } },
    dataset: {},
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
    insertAdjacentHTML(){}, setAttribute(){}, getAttribute(){ return null; },
    removeAttribute(){}, closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
    getBoundingClientRect(){ return { left:0, top:0, right:0, bottom:0, width:0, height:0 }; },
  });
  const ctx = {
    localStorage: store, console, setTimeout: () => 0, clearTimeout(){},
    setInterval: () => 1, clearInterval(){}, requestAnimationFrame: () => 1,
    cancelAnimationFrame(){}, fetch: () => Promise.reject(new Error("no net")),
    document: {
      body: mkEl(), documentElement: mkEl(), hidden: false,
      getElementById: id => els[id] || (els[id] = mkEl()),
      querySelector(){ return null; }, querySelectorAll: () => [],
      createElement: mkEl, addEventListener(){},
    },
    addEventListener(){}, location: { reload(){} },
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of APP_FILES(WWW)) {
    try{ vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f }); }catch(e){}
  }
  return ctx;
}

{
  const store = mkStore({ nd_fontscale: "1.15" });
  const ctx = loadAppPrefs(store);
  const got = vm.runInContext("getFontScale()", ctx);
  t("S5 app_prefs 旧键 1.15 兜底读到", got === 1.15, got);
  t("S5 app_prefs 迁移后新键已落盘", store._m.nd_font_scale === "1.15", store._m);
  t("S5 app_prefs 迁移后旧键已清除", !("nd_fontscale" in store._m), store._m);

  const store2 = mkStore({ nd_font_scale: "0.9", nd_fontscale: "1.3" });
  const ctx2 = loadAppPrefs(store2);
  t("S6 新键优先于旧键", vm.runInContext("getFontScale()", ctx2) === 0.9, store2._m);
  t("S6 新键有效时旧键不被采用也不被删改", store2._m.nd_fontscale === "1.3", store2._m);

  const store3 = mkStore({ nd_fontscale: "1.6" });   /* 越档旧值 */
  const ctx3 = loadAppPrefs(store3);
  t("S7 旧键越档值归一为 1", vm.runInContext("getFontScale()", ctx3) === 1, store3._m);
}

/* ---------- 3) index.html 首屏内联脚本：旧键兜底 ---------- */
{
  const html = fs.readFileSync(WWW + "/index.html", "utf8");
  const head = html.split("</head>")[0];
  const scripts = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const fsScript = scripts.find(s => s.indexOf("--fs") >= 0);
  t("S8 首屏存在字号内联脚本", !!fsScript);
  const runFirstPaint = (seed) => {
    const store = mkStore(seed);
    const de = { style: { _p:{}, setProperty(k, v){ this._p[k] = v; } } };
    const ctx = { localStorage: store, document: { documentElement: de }, console, window: null };
    ctx.window = ctx;
    vm.createContext(ctx);
    try{ vm.runInContext(fsScript, ctx); }catch(e){}
    return { fs: de.style._p["--fs"], store: store._m };
  };
  const onlyOld = runFirstPaint({ nd_fontscale: "1.3" });
  t("S8 只有旧键时首屏就用 1.3（不闪回默认）", onlyOld.fs === "1.3", onlyOld);
  t("S8 首屏迁移写回新键", onlyOld.store.nd_font_scale === "1.3", onlyOld.store);
  t("S8 首屏迁移后清旧键", !("nd_fontscale" in onlyOld.store), onlyOld.store);

  const bothKeys = runFirstPaint({ nd_font_scale: "0.9", nd_fontscale: "1.3" });
  t("S9 新键优先（首屏）", bothKeys.fs === "0.9", bothKeys);

  const dirty = runFirstPaint({ nd_fontscale: "1.6" });
  t("S10 旧键越档值首屏回落 1", dirty.fs === "1", dirty);

  /* 首屏脚本必须保持短小、无外部依赖（P0-28 约束：CSS 解析前执行） */
  t("S11 首屏字号脚本仍包在 try/catch 内", /try\{[\s\S]*localStorage[\s\S]*\}catch\(e\)/.test(fsScript), fsScript.length);
  t("S11 首屏字号脚本体量可控（<900 字符）", fsScript.length < 900, fsScript.length);
}

console.log(`font_key_unify: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
