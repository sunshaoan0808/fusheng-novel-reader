"use strict";
/* P0-img 回归（2026-12-20）：
 * 生图去重/预算/熔断、超时取消、CG 图鉴走 RP_STORE、自动配图并行触发与取消。 */
const fs = require("fs"), vm = require("vm");
let pass = 0, fail = 0;
const t = (n, ok, extra) => { if (ok) pass++; else { fail++; console.log("FAIL:", n, extra === undefined ? "" : extra); } };

function loadSceneimg(extra, store) {
  const st = store || {};
  const ctx = {
    console, Date, Math, JSON, Object, Array, String, Number, parseInt, parseFloat,
    setTimeout, clearTimeout, Promise, AbortController,
    localStorage: {
      getItem: k => (k in st ? st[k] : null),
      setItem: (k, v) => { st[k] = String(v); },
      removeItem: k => { delete st[k]; }
    },
  };
  Object.assign(ctx, extra || {});
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("www/rp/sceneimg.js", "utf8"), ctx);
  return { S: vm.runInContext("RP_SCENEIMG", ctx), st };
}

(async () => {
/* 默认口径不变：默认开、every 3 */
{
  const { S } = loadSceneimg({ getRpCfg: () => ({}) }, {});
  const c = S.sceneAutoCfg();
  t("默认口径：自动场景开且每 N 轮默认 3", c.on === true && c.every === 3, JSON.stringify(c));
}

/* 去重：同一场景连续轮不再触发；换场景放行 */
{
  const store = {};
  const { S } = loadSceneimg({ getRpCfg: () => ({ sceneAuto: true, sceneAutoMode: "scene" }) }, store);
  const a = S.shouldAutoScene("c1", { place: "潇湘馆", present: ["林黛玉"] });
  const b = S.shouldAutoScene("c1", { place: "潇湘馆", present: ["林黛玉"] });
  const c = S.shouldAutoScene("c1", { place: "怡红院", present: ["林黛玉"] });
  t("shouldAutoScene: 相同场景去重，换场景放行", a === true && b === false && c === true, [a, b, c].join(","));
}
{
  let calls = 0, optsSeen = null;
  const { S } = loadSceneimg({ RP_NET: {
    generateImage: async (cfg, prompt, model, opts) => { calls++; optsSeen = opts; return "data:image/png;base64,AAA"; }
  } }, {});
  const cfg = { imgSrc: "api", base: "b", key: "k", imgModel: "m" };
  const a = await S.autoSceneImage({ cfg, scene: { place: "走廊" }, excerpt: "同画面", chatKey: "dedup1", retries: 0, timeoutMs: 1000 });
  const b = await S.autoSceneImage({ cfg, scene: { place: "走廊" }, excerpt: "同画面", chatKey: "dedup1", retries: 0, timeoutMs: 1000 });
  t("autoSceneImage: 同 prompt 去重命中缓存不重复调用", !!a && b === a && calls === 1, "calls=" + calls);
  t("autoSceneImage: 生图调用带取消信号与超时参数", !!(optsSeen && optsSeen.signal), JSON.stringify(optsSeen||{}));
}

/* 预算：单聊每日上限，传 budget 便于测试 */
{
  let calls = 0;
  const { S } = loadSceneimg({ RP_NET: {
    generateImage: async () => { calls++; return "data:image/png;base64,BBB"; }
  } }, {});
  const cfg = { imgSrc: "api", base: "b", key: "k", imgModel: "m" };
  for (let i = 0; i < 6; i++) {
    await S.autoSceneImage({ cfg, scene: { place: "地点" + i }, chatKey: "budget1", budget: 2, retries: 0, timeoutMs: 1000 });
  }
  t("autoSceneImage: 达到预算上限后停止生图", calls === 2, "calls=" + calls);
}

/* 熔断：连续 3 次失败后短时间不再发请求 */
{
  let calls = 0;
  const { S } = loadSceneimg({ RP_NET: {
    generateImage: async () => { calls++; throw new Error("down"); }
  } }, {});
  const cfg = { imgSrc: "api", base: "b", key: "k", imgModel: "m" };
  for (let i = 0; i < 5; i++) {
    await S.autoSceneImage({ cfg, scene: { place: "故障" + i }, chatKey: "brk1", retries: 0, timeoutMs: 1000 });
  }
  t("autoSceneImage: 连续失败触发熔断（3 次后停发）", calls === 3, "calls=" + calls);
}

/* 超时：挂死请求自动收束返回 null */
{
  let calls = 0;
  const { S } = loadSceneimg({ RP_NET: {
    generateImage: () => { calls++; return new Promise(() => {}); }
  } }, {});
  const t0 = Date.now();
  const r = await S.autoSceneImage({ cfg: { imgSrc: "api", base: "b", key: "k", imgModel: "m" },
    scene: { place: "挂死" }, chatKey: "timeout1", retries: 0, timeoutMs: 30 });
  const dt = Date.now() - t0;
  t("autoSceneImage: 请求挂死按超时返回 null", r === null && calls === 1 && dt < 500, "dt=" + dt + " calls=" + calls);
}

/* 外部取消信号 */
{
  let calls = 0;
  const ac = new AbortController();
  const { S } = loadSceneimg({ RP_NET: {
    generateImage: (cfg, prompt, model, opts) => {
      calls++;
      return new Promise((res, rej) => {
        if (opts && opts.signal) opts.signal.addEventListener("abort", () => rej(new Error("aborted")));
      });
    }
  } }, {});
  const p = S.autoSceneImage({ cfg: { imgSrc: "api", base: "b", key: "k", imgModel: "m" },
    scene: { place: "取消" }, chatKey: "cancel1", retries: 2, timeoutMs: 5000, signal: ac.signal });
  setTimeout(() => ac.abort(), 15);
  const t0 = Date.now();
  const r = await p;
  const dt = Date.now() - t0;
  t("autoSceneImage: 外部取消立即返回 null 且不重试", r === null && calls === 1 && dt < 500, "dt=" + dt + " calls=" + calls);
}

/* chat.js generateImage 超时 + 取消 */
{
  let captured = null;
  const ctx = {
    console, setTimeout, clearTimeout, Promise, AbortController,
    fetch: (url, opts) => new Promise((res, rej) => {
      captured = opts;
      if (opts && opts.signal) opts.signal.addEventListener("abort", () => {
        const e = new Error("aborted"); e.name = "AbortError"; rej(e);
      });
    }),
  };
  ctx.window = ctx; ctx.navigator = {};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("www/rp/chat.js", "utf8"), ctx);
  const RP_NET = vm.runInContext("RP_NET", ctx);
  let err = null;
  const t0 = Date.now();
  try {
    await RP_NET.generateImage({ imgSrc: "api", base: "https://x/v1", key: "k", imgModel: "m", imgTimeoutMs: 30 }, "p", "m");
  } catch (e) { err = e; }
  const dt = Date.now() - t0;
  t("chat.generateImage: 挂死请求超时收束并 abort 信号",
    !!err && /超时/.test(err.message || "") && dt < 500 && !!(captured && captured.signal && captured.signal.aborted),
    "dt=" + dt + " err=" + (err && err.message) + " sig=" + !!(captured && captured.signal));
}

/* CG 图鉴：改走 RP_STORE，不直写 localStorage 主路径 */
{
  const prefs = fs.readFileSync("www/js/app_prefs.js", "utf8");
  const storejs = fs.readFileSync("www/rp/store.js", "utf8");
  const gallery = fs.readFileSync("www/js/app_gallery.js", "utf8");
  t("app_prefs: CG 图鉴读写走 RP_STORE", prefs.includes("RP_STORE") && prefs.includes("getItemAsync") && prefs.includes("setItemAsync"));
  t("app_prefs: 不再直写 hot 键 nd_cg_art_v1 字面量", !/localStorage\.setItem\(\s*["']nd_cg_art_v1["']/.test(prefs));
  t("store: nd_cg_art_v1 纳入大键前缀", storejs.includes('"nd_cg_art_v1"'));
  t("app_gallery: 图鉴读取兼容 RP_STORE", gallery.includes("RP_STORE"));
}

/* 自动配图并行/取消接线 */
{
  const rd = fs.readFileSync("www/js/app_rundata.js", "utf8");
  const pl = fs.readFileSync("www/js/app_plotline.js", "utf8");
  const chat = fs.readFileSync("www/rp/chat.js", "utf8");
  t("app_rundata: 自动配图带 AbortController 并传递 signal/chatKey",
    rd.includes("AbortController") && rd.includes("signal:") && rd.includes("chatKey:"));
  t("app_plotline: 自动配图在 saveHist 之前启动并行",
    pl.indexOf("window.autoSceneImgsAfterSend(k, r.history, __preLen)") < pl.indexOf("if(!isGroupHost) saveHist(k, r.history)"));
  t("chat.js: 自动 CG 生图带取消与超时参数",
    chat.includes("autoCgImage({") && chat.includes("signal:") && chat.includes("timeoutMs"));
}

console.log(`test_p0img: ${pass} pass, ${fail} fail`);
process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error(e); process.exit(1); });
