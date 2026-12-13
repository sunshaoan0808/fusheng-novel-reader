#!/usr/bin/env node
/* PF-1 首屏预热剥离（2026-12-13）
 * 断言三处首屏预热真的撤了，且按需加载仍接在正确入口上：
 *  1) boot 里不再空闲预取第一个 run；
 *  2) 首页默认「现在」分区不再拉 worldcard（只在世界分区拉）；
 *  3) foreshadow_cal.js / char_plots.js 不在 index.html 静态引入，
 *     伏笔面板/剧情线编辑器/进聊天三处都挂了 RP_LAZY.ensureData。
 * 旧代码（静态 script + 无条件 worldWarmWorld + boot 预取）逐条变红。
 */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const WWW = path.join(ROOT, "www");
const rd = f => fs.readFileSync(path.join(WWW, f), "utf8");
let pass = 0, fail = 0;
const t = (name, cond, extra) => { cond ? pass++ : fail++; console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "")}`); };

const core = rd("js/app_core.js");
const world = rd("js/app_world.js");
const html = rd("index.html");
const lazy = rd("rp/lazy.js");
const fore = rd("js/app_foreshadow.js");
const chapter = rd("js/app_chapter.js");
const chatcore = rd("js/app_chat_core.js");

/* 1) boot 预取 */
t("boot 不再预取第一个 run", !/RP_LAZY\.ensureRun\(_first\)/.test(core) && !core.includes("_prefetch"));
t("boot 仍保留 showHomeRoute/showRuns 落点", core.includes("showHomeRoute") && core.includes("showRuns"));

/* 2) worldcard 预热 */
const warmCall = (world.match(/worldWarmWorld\(w\.runId\)/g) || []).length;
t("showWorldHome 仍会调用 worldWarmWorld（有且仅一次调用点）", warmCall === 1, warmCall);
t("worldcard 预热被 __worldTab===\"world\" 守卫", /if\(__worldTab === "world"\) worldWarmWorld\(w\.runId\);/.test(world));

/* 3) 静态引入 -> 按需 */
t("index.html 无 char_plots.js 静态引入", !html.includes('src="data/char_plots.js"'));
t("index.html 无 foreshadow_cal.js 静态引入", !html.includes('src="data/foreshadow_cal.js"'));
t("lazy.js 暴露 ensureData", lazy.includes("ensureData: ensureData") && lazy.includes("function ensureData("));
t("lazy.js 数据表含两个文件", lazy.includes('foreshadow_cal: "data/foreshadow_cal.js"') && lazy.includes('char_plots: "data/char_plots.js"'));
t("lazy ensureData 幂等/可重试", lazy.includes("dataState[name] = null") && lazy.includes("if(dataState[name]) return dataState[name]"));
t("伏笔面板打开前 ensureData", /showForeshadow = async[\s\S]{0,600}ensureData\("foreshadow_cal"\)/.test(fore));
t("剧情线编辑器打开前 ensureData", /plotEditor = async[\s\S]{0,600}ensureData\("char_plots"\)/.test(chapter));
t("进聊天 await 两份数据", /ensureRun\(CHAT\.runId\)[\s\S]{0,900}ensureData\("foreshadow_cal"\)[\s\S]{0,200}ensureData\("char_plots"\)/.test(chatcore));
t("聊天里的按需加载失败不阻断", /catch\(e\)\{ console\.warn\('\[fusheng\]', e && e\.message \|\| e\); \}\s*\}\s*if\(__navGone\(\)\) return;\s*await warmFonts\(\);/.test(chatcore));

/* ensureData 行为：node 里用最小 window/document 夹具真跑 lazy.js */
{
  const vm = require("vm");
  const ctx = { window: {}, console, Promise, encodeURIComponent };
  ctx.window = ctx;
  let created = 0;
  const listeners = [];
  ctx.document = {
    head: { appendChild(s) { created++; listeners.push(s); } },
    createElement() { return {}; },
    documentElement: {}
  };
  vm.createContext(ctx);
  vm.runInContext(lazy, ctx, { filename: "rp/lazy.js" });
  const L = ctx.RP_LAZY;
  t("ensureData 已挂出", !!L && typeof L.ensureData === "function");
  const p1 = L.ensureData("char_plots");
  const p2 = L.ensureData("char_plots");
  t("并发只发一个请求（单飞）", created === 1, created);
  /* 模拟脚本落地 */
  ctx.CHAR_PLOTS = { r1: { a: "大纲" } };
  listeners[0].onload();
  Promise.all([p1, p2]).then(() => {
    t("加载完成后 again 不再请求", (L.ensureData("char_plots"), created === 1), created);
    t("未知名安全返回", typeof L.ensureData("nope").then === "function");
    /* 失败可重试：__CAL__ 缺失 -> reject 且清缓存 */
    const p3 = L.ensureData("foreshadow_cal");
    listeners[1].onload();
    p3.then(() => { t("缺数据应 reject", false); finish(); },
            (e) => {
      t("加载后仍缺数据 -> reject", /缺失/.test(e.message));
      const p4 = L.ensureData("foreshadow_cal");
      t("失败后清缓存可重试", created === 3, created);
      p4.catch(() => {});
      finish();
    });
  });
}
function finish() {
  console.log(`\npf1-firstscreen: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
}
