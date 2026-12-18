/* 「我的」页打开性能量测（feat/gemini-perf-me）
 * 口径：Playwright 真 Chromium（Pixel 7, 360×800）+ 本地 http 服务 www；
 *       CDP Emulation.setCPUThrottlingRate（默认 x6，模拟中低端真机）；
 *       从默认首页调用 setNav("me") 进入「我的」页，采集同步耗时、首帧、
 *       首绘、longtask、CDP Script/Style/Layout 耗时（严格在 DOM 统计前采样，避免 getComputedStyle 污染）、
 *       HTML 字节数、DOM 节点数，并拆解各子阶段与 6 个折叠组各自成本。
 *
 * 用法：node e2e/me-perf.mjs [--iters 5] [--cpu 6] [--out path.json] [--configs clean,heavy,...]
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const WWW = path.join(ROOT, "www");
const ARGS = process.argv.slice(2);
function arg(name, def) {
  const i = ARGS.indexOf(name);
  return i >= 0 && ARGS[i + 1] ? ARGS[i + 1] : def;
}
const ITERS = Number(arg("--iters", "5"));
const CPU_RATE = Number(arg("--cpu", "6"));
const OUT = arg("--out", "");
const CONFIG_FILTER = arg("--configs", "").split(",").filter(Boolean);

if (!process.env.PLAYWRIGHT_BROWSERS_PATH) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(os.homedir(), "workspace", "pw-browsers");
}
if (!process.env.TMPDIR) {
  const dir = path.join(os.homedir(), ".cache", "perf-tmp");
  fs.mkdirSync(dir, { recursive: true });
  process.env.TMPDIR = dir;
}

function startServer() {
  return new Promise((resolve, reject) => {
    const proc = spawn("python3", ["-u", "-m", "http.server", "0", "--bind", "127.0.0.1", "--directory", WWW],
      { stdio: ["ignore", "pipe", "pipe"] });
    let buf = "";
    const timer = setTimeout(() => { cleanup(); proc.kill("SIGKILL"); reject(new Error("静态服务 8s 内未就绪")); }, 8000);
    const onData = (d) => {
      buf += d.toString();
      const m = /port (\d+)/i.exec(buf);
      if (!m) return;
      cleanup();
      resolve({ proc, port: Number(m[1]) });
    };
    const onError = (e) => { cleanup(); reject(e); };
    const onExit = (code) => { cleanup(); reject(new Error(`静态服务提前退出 code=${code}`)); };
    function cleanup() {
      clearTimeout(timer);
      proc.stdout.off("data", onData);
      proc.stderr.off("data", onData);
      proc.off("error", onError);
      proc.off("exit", onExit);
    }
    proc.stdout.on("data", onData);
    proc.stderr.on("data", onData);
    proc.on("error", onError);
    proc.on("exit", onExit);
  });
}

function median(arr) {
  if (!arr.length) return null;
  const s = arr.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function avg(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null; }
function r1(v) { return v == null ? null : Math.round(v * 10) / 10; }
function r2(v) { return v == null ? null : Math.round(v * 100) / 100; }

function seedHeavyData() {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_immguide", "1");
  localStorage.setItem("nd_cfg", JSON.stringify({
    base: "https://bench.example.invalid/v1",
    key: "sk-bench-dummy",
    model: "deepseek-chat",
  }));
  const models = [];
  for (let i = 0; i < 60; i++) models.push(`provider/model-benchmark-${i}`);
  localStorage.setItem("nd_models", JSON.stringify(models));

  const chunk = "那年春天来得迟，桃花开到三月末才见了影子。她站在廊下，看雨丝斜斜地织进院子里的青砖缝。".repeat(8);
  for (let i = 0; i < 30; i++) {
    const msgs = [];
    for (let j = 0; j < 20; j++) {
      msgs.push({ mid: `m_${i}_${j}`, role: j % 2 ? "assistant" : "user", content: chunk, ts: 1700000000000 + j * 60000 });
    }
    localStorage.setItem(`nd_chat_honglou_full_角色${i}`, JSON.stringify(msgs));
    localStorage.setItem(`nd_mem2_honglou_full_角色${i}`, JSON.stringify({ facts: [chunk, chunk], mood: "平静" }));
  }
  const stats = {};
  const names = ["林黛玉", "薛宝钗", "贾宝玉", "王熙凤", "史湘云", "妙玉", "晴雯", "袭人", "探春", "平儿", "鸳鸯", "紫鹃"];
  names.forEach((n, idx) => {
    stats[`honglou_full|${n}`] = { s: idx + 2, t: (idx + 1) * 18, pi: 12000 * (idx + 1), po: 8000 * (idx + 1), fav: idx < 6 };
  });
  localStorage.setItem("nd_playstats_v1", JSON.stringify(stats));
  localStorage.setItem("nd_ailog_v1", JSON.stringify(Array.from({ length: 20 }, (_, i) => ({
    id: "l" + i, ts: 1700000000000 + i * 1000, model: "deepseek-chat", ok: true, prompt: chunk.slice(0, 200), reply: chunk.slice(0, 200),
  }))));
  localStorage.setItem("nd_themes_custom_v1", JSON.stringify([
    { id: "c1", name: "深夜读书", base: "moye", wp: { kind: "auto" }, font: "lxgw" },
    { id: "c2", name: "宣纸晨光", base: "xuanzhi", wp: { kind: "auto" }, font: "serif" },
  ]));
}

const CONFIGS = {
  clean: { heavy: false },
  heavy: { heavy: true },
  heavy_allOpen: {
    heavy: true,
    foldState: { appearance: true, model: true, story: true, daily: true, data: true, advanced: true },
  },
  /* 以下仅用于基线根因消融（--configs 可按需选跑） */
  ablate_noBackdrop: {
    heavy: true,
    css: "*,*::before,*::after{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}",
  },
  ablate_noFontPrev: {
    heavy: true,
    css: ".themecard .fprev{font-family:inherit!important}",
  },
  ablate_hideCollapsedDisplayNone: {
    heavy: true,
    css: ".settings-fold:not(.open) .settings-fold-panel{display:none!important}",
  },
  ablate_noThemeCards: {
    heavy: true,
    stub: "themeCards",
  },
  ablate_noStPreset: {
    heavy: true,
    stub: "stPreset",
  },
  ablate_noMeStats: {
    heavy: true,
    stub: "meStats",
  },
};

function metricsMap(res) {
  const m = {};
  for (const it of res.metrics || []) m[it.name] = it.value;
  return m;
}

const { chromium, devices } = await import("playwright");
const srv = await startServer();
const BASE = `http://127.0.0.1:${srv.port}/index.html`;
const browser = await chromium.launch();
const results = {};

try {
  const defaultKeys = ["clean", "heavy", "heavy_allOpen"];
  const activeConfigs = Object.entries(CONFIGS).filter(([name]) =>
    CONFIG_FILTER.length ? CONFIG_FILTER.includes(name) : defaultKeys.includes(name)
  );
  const samplesBy = Object.fromEntries(activeConfigs.map(([name]) => [name, []]));

  for (let it = 0; it < ITERS; it++) {
    for (const [name, cfg] of activeConfigs) {
      const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
      const page = await ctx.newPage();
      const pageErrors = [];
      page.on("pageerror", (e) => pageErrors.push(e.message));
      const fontReqs = [];
      page.on("response", (res) => {
        if (/\.woff2?(\?|$)/i.test(res.url())) fontReqs.push(path.basename(res.url().split("?")[0]));
      });
      await page.route("https://bench.example.invalid/**", (route) => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: [] }),
      }));

      await page.addInitScript(({ heavy, foldState, seedStr }) => {
        localStorage.clear();
        localStorage.setItem("nd_onboarded", "1");
        localStorage.setItem("nd_immguide", "1");
        if (heavy) (new Function(seedStr))();
        if (foldState) localStorage.setItem("nd_settings_fold_v1", JSON.stringify(foldState));
      }, { heavy: !!cfg.heavy, foldState: cfg.foldState || null, seedStr: `(${seedHeavyData.toString()})()` });

      await page.goto(BASE);
      await page.waitForFunction(() => typeof setNav === "function" && typeof showMe === "function" &&
        document.getElementById("view") && document.getElementById("view").innerHTML.length > 50,
      null, { timeout: 15000 });

      if (cfg.css) await page.addStyleTag({ content: cfg.css });
      const fontsBeforeNav = fontReqs.length;

      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Performance.enable");
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_RATE });

      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

      await page.evaluate(({ stub }) => {
        const phases = {};
        window.__mePerfPhases = phases;
        if (stub === "themeCards") window.themeCardsHTML = () => "";
        if (stub === "stPreset") window.renderStPresetSel = () => {};
        if (stub === "meStats") window.meStatsHTML = () => "";

        function wrapFn(obj, prop, label) {
          if (!obj || typeof obj[prop] !== "function") return;
          const orig = obj[prop];
          obj[prop] = function () {
            const t = performance.now();
            const r = orig.apply(this, arguments);
            phases[label] = (phases[label] || 0) + (performance.now() - t);
            return r;
          };
        }
        [
          "showMe", "showSettings", "meStatsHTML", "renderStorageCard", "storageUsage",
          "themeCardsHTML", "fontCardsHTML", "fontScaleCardsHTML", "tshadowCardsHTML",
          "chatstyleCardsHTML", "segDefaultCardsHTML", "motionCardsHTML", "checkinCardHTML",
          "settingsFoldMount", "settingsBindDirty", "renderPinSettings", "renderStPresetSel",
          "syncSamplingLock", "renderModelTags", "asrSettingsCardHTML", "asrSettingsInit",
          "quickCfgSetCardHTML", "backupUiCardHTML", "prefSettingsCardHTML", "diagSettingsCardHTML",
          "worldHomeSwitchHTML", "storageHealthRows", "shelfStatsAll",
        ].forEach((fn) => wrapFn(window, fn, fn));
        if (window.RP_SOUL_CFG) wrapFn(window.RP_SOUL_CFG, "profilesCardHTML", "RP_SOUL_CFG.profilesCardHTML");
        if (window.LLM_ADV) wrapFn(window.LLM_ADV, "cardHTML", "LLM_ADV.cardHTML");
        if (window.LLM_ROLES_UI) wrapFn(window.LLM_ROLES_UI, "mount", "LLM_ROLES_UI.mount");
        if (window.LLM_UI) wrapFn(window.LLM_UI, "mount", "LLM_UI.mount");

        const viewEl = document.getElementById("view");
        if (viewEl) {
          const desc = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
          if (desc && desc.set) {
            Object.defineProperty(viewEl, "innerHTML", {
              configurable: true,
              get() { return desc.get.call(this); },
              set(v) {
                const t = performance.now();
                desc.set.call(this, v);
                phases["view.innerHTML_set"] = (phases["view.innerHTML_set"] || 0) + (performance.now() - t);
                phases["view.innerHTML_bytes"] = new Blob([String(v || "")]).size;
              },
            });
          }
          const origIAH = viewEl.insertAdjacentHTML;
          viewEl.insertAdjacentHTML = function (pos, html) {
            const t = performance.now();
            const r = origIAH.call(this, pos, html);
            phases["view.insertAdjacentHTML"] = (phases["view.insertAdjacentHTML"] || 0) + (performance.now() - t);
            phases["view.insertAdjacentHTML_bytes"] = new Blob([String(html || "")]).size;
            return r;
          };
        }
      }, { stub: cfg.stub || "" });

      const mBefore = metricsMap(await cdp.send("Performance.getMetrics"));

      const timing = await page.evaluate(async () => {
        const longtasks = [];
        try {
          const po = new PerformanceObserver((list) => {
            for (const e of list.getEntries()) longtasks.push({ start: e.startTime, dur: e.duration });
          });
          po.observe({ entryTypes: ["longtask"] });
          window.__ltPo = po;
        } catch (e) {}

        const t0 = performance.now();
        setNav("me");
        const tSyncEnd = performance.now();

        let firstFrame = null, firstPaint = null;
        await new Promise((resolve) => {
          requestAnimationFrame(() => {
            firstFrame = performance.now();
            requestAnimationFrame(() => {
              firstPaint = performance.now();
              resolve();
            });
          });
        });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const tEnd = performance.now();
        const logs = longtasks.filter((x) => x.start >= t0 - 1 && x.start <= tEnd + 1);
        try { if (window.__ltPo) window.__ltPo.disconnect(); } catch (e) {}
        return {
          syncMs: tSyncEnd - t0,
          firstFrameMs: firstFrame - t0,
          firstPaintMs: firstPaint - t0,
          settleMs: tEnd - t0,
          longtaskCount: logs.length,
          longtaskTotalMs: logs.reduce((a, b) => a + b.dur, 0),
          longtaskMaxMs: logs.reduce((a, b) => Math.max(a, b.dur), 0),
        };
      });

      /* 关键：在任何 DOM 遍历/getComputedStyle 之前先采 CDP Metrics，保证 style/layout 数值纯净 */
      const mAfter = metricsMap(await cdp.send("Performance.getMetrics"));
      const fontsDuringNav = fontReqs.slice(fontsBeforeNav);

      const domStats = await page.evaluate(() => {
        const view = document.getElementById("view");
        const groups = [...document.querySelectorAll("#view .settings-fold")].map((g) => {
          const panel = g.querySelector(".settings-fold-panel-inner");
          const html = panel ? panel.innerHTML : "";
          return {
            id: g.dataset.fold,
            open: g.classList.contains("open"),
            nodes: panel ? panel.querySelectorAll("*").length : 0,
            bytes: new Blob([html]).size,
            cards: panel ? panel.querySelectorAll(".setcard").length : 0,
            countBadge: Number(g.querySelector(".settings-fold-count")?.textContent || 0),
          };
        });
        const themeBox = document.getElementById("themecardsbox");
        const meHead = document.querySelector("#view .mehead");
        const collapsedNodes = groups.filter((g) => !g.open).reduce((a, b) => a + b.nodes, 0);
        const collapsedBytes = groups.filter((g) => !g.open).reduce((a, b) => a + b.bytes, 0);
        return {
          viewHtmlBytes: view ? new Blob([view.innerHTML]).size : 0,
          totalDomNodes: document.querySelectorAll("*").length,
          viewDomNodes: view ? view.querySelectorAll("*").length : 0,
          collapsedNodes,
          collapsedBytes,
          themeCardNodes: themeBox ? themeBox.querySelectorAll("*").length : 0,
          themeCardBytes: themeBox ? new Blob([themeBox.innerHTML]).size : 0,
          themeCardCount: themeBox ? themeBox.querySelectorAll(".themecard").length : 0,
          meHeadNodes: meHead ? meHead.querySelectorAll("*").length : 0,
          meHeadBytes: meHead ? new Blob([meHead.outerHTML]).size : 0,
          groups,
          phases: window.__mePerfPhases || {},
          lsKeys: localStorage.length,
        };
      });

      const sample = {
        ...timing,
        ...domStats,
        fontsDuringNav,
        cdp: {
          scriptMs: r2(((mAfter.ScriptDuration || 0) - (mBefore.ScriptDuration || 0)) * 1000),
          recalcStyleMs: r2(((mAfter.RecalcStyleDuration || 0) - (mBefore.RecalcStyleDuration || 0)) * 1000),
          layoutMs: r2(((mAfter.LayoutDuration || 0) - (mBefore.LayoutDuration || 0)) * 1000),
          taskMs: r2(((mAfter.TaskDuration || 0) - (mBefore.TaskDuration || 0)) * 1000),
          recalcStyleCount: (mAfter.RecalcStyleCount || 0) - (mBefore.RecalcStyleCount || 0),
          layoutCount: (mAfter.LayoutCount || 0) - (mBefore.LayoutCount || 0),
        },
        errors: pageErrors.slice(0, 5),
        iter: it,
      };
      samplesBy[name].push(sample);
      await ctx.close();
    }
  }

  for (const [name] of activeConfigs) {
    const samples = samplesBy[name];
    const pick = (fn) => samples.map(fn);
    const phaseKeys = [...new Set(samples.flatMap((s) => Object.keys(s.phases)))];
    const phaseMedians = {};
    for (const k of phaseKeys) phaseMedians[k] = r2(median(samples.map((s) => s.phases[k] || 0)));

    const summary = {
      iters: ITERS,
      cpuThrottle: CPU_RATE,
      syncMs: { median: r1(median(pick((s) => s.syncMs))), avg: r1(avg(pick((s) => s.syncMs))), values: pick((s) => r1(s.syncMs)) },
      firstFrameMs: { median: r1(median(pick((s) => s.firstFrameMs))), avg: r1(avg(pick((s) => s.firstFrameMs))), values: pick((s) => r1(s.firstFrameMs)) },
      firstPaintMs: { median: r1(median(pick((s) => s.firstPaintMs))), avg: r1(avg(pick((s) => s.firstPaintMs))), values: pick((s) => r1(s.firstPaintMs)) },
      longtaskTotalMs: { median: r1(median(pick((s) => s.longtaskTotalMs))), values: pick((s) => r1(s.longtaskTotalMs)) },
      longtaskMaxMs: { median: r1(median(pick((s) => s.longtaskMaxMs))) },
      cdp: {
        scriptMs: r1(median(pick((s) => s.cdp.scriptMs))),
        recalcStyleMs: r1(median(pick((s) => s.cdp.recalcStyleMs))),
        layoutMs: r1(median(pick((s) => s.cdp.layoutMs))),
        taskMs: r1(median(pick((s) => s.cdp.taskMs))),
        recalcStyleCount: median(pick((s) => s.cdp.recalcStyleCount)),
        layoutCount: median(pick((s) => s.cdp.layoutCount)),
      },
      viewHtmlBytes: samples[0].viewHtmlBytes,
      viewDomNodes: samples[0].viewDomNodes,
      totalDomNodes: samples[0].totalDomNodes,
      collapsedNodes: samples[0].collapsedNodes,
      collapsedBytes: samples[0].collapsedBytes,
      themeCardNodes: samples[0].themeCardNodes,
      themeCardBytes: samples[0].themeCardBytes,
      themeCardCount: samples[0].themeCardCount,
      meHeadNodes: samples[0].meHeadNodes,
      meHeadBytes: samples[0].meHeadBytes,
      fontsDuringNav: samples[0].fontsDuringNav,
      lsKeys: samples[0].lsKeys,
      groups: samples[0].groups,
      phases: phaseMedians,
      errors: samples.flatMap((s) => s.errors).slice(0, 5),
    };
    results[name] = summary;

    console.log(`\n=== [${name}] (CPU x${CPU_RATE}, iters=${ITERS}, lsKeys=${summary.lsKeys}) ===`);
    console.log(`  sync=${summary.syncMs.median}ms (${summary.syncMs.values}) | firstFrame=${summary.firstFrameMs.median}ms | firstPaint=${summary.firstPaintMs.median}ms | longtask=${summary.longtaskTotalMs.median}ms (max ${summary.longtaskMaxMs.median}ms)`);
    console.log(`  CDP(pure): task=${summary.cdp.taskMs}ms (script=${summary.cdp.scriptMs}ms, style=${summary.cdp.recalcStyleMs}ms [x${summary.cdp.recalcStyleCount}], layout=${summary.cdp.layoutMs}ms [x${summary.cdp.layoutCount}])`);
    console.log(`  DOM: viewNodes=${summary.viewDomNodes} (collapsed=${summary.collapsedNodes}, ${Math.round(summary.collapsedNodes * 100 / Math.max(1, summary.viewDomNodes))}%) | viewHTML=${summary.viewHtmlBytes}B (collapsed=${summary.collapsedBytes}B)`);
    console.log(`  ThemeCards: count=${summary.themeCardCount}, nodes=${summary.themeCardNodes}, bytes=${summary.themeCardBytes}B | meHead: nodes=${summary.meHeadNodes}, bytes=${summary.meHeadBytes}B`);
    console.log(`  FontsDuringNav(${summary.fontsDuringNav.length}): ${summary.fontsDuringNav.join(", ") || "(none)"}`);
    console.log("  Groups:", summary.groups.map((g) => `${g.id}(${g.open ? "OPEN" : "fold"}:${g.nodes}n/${g.bytes}B/${g.cards}c[badge=${g.countBadge}])`).join(" | "));
    const topPhases = Object.entries(phaseMedians)
      .filter(([k]) => !k.endsWith("_bytes") && k !== "showMe" && k !== "showSettings")
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);
    console.log("  Top JS/DOM phases (ms):", topPhases.map(([k, v]) => `${k}=${v}`).join(", "));
    if (summary.errors.length) console.log("  ERRORS:", summary.errors);
  }
} finally {
  await browser.close();
  srv.proc.kill("SIGTERM");
}

if (OUT) {
  fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(results, null, 2));
  console.log("\nwrote " + OUT);
}
