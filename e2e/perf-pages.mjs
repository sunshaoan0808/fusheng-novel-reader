/* 全站页面与交互性能量测（feat/gemini-perf2）
 * 口径：Playwright 真 Chromium（360×800）+ 本地 http 服务 www；
 *       CDP Emulation.setCPUThrottlingRate（默认 x6）；
 *       heavy 数据（多书、多角色、240+ 条长聊天历史、记忆/统计/日志）；
 *       采集各路径 syncMs、firstFrameMs、longtask、DOM 节点数、滚动帧率/掉帧、流式每帧耗时。
 *
 * 用法：node e2e/perf-pages.mjs [--iters 2] [--cpu 6] [--out path.json]
 *       --cold-only --cold-profile [--www baseline/www]：同口径冷启动 + CDP CPU/trace/resource 证据
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const ARGS = process.argv.slice(2);
function arg(name, def) {
  const i = ARGS.indexOf(name);
  return i >= 0 && ARGS[i + 1] ? ARGS[i + 1] : def;
}
const ITERS = Number(arg("--iters", "2"));
const CPU_RATE = Number(arg("--cpu", "6"));
const OUT = arg("--out", "");
const WWW = path.resolve(arg("--www", path.join(ROOT, "www")));

if (!process.env.PLAYWRIGHT_BROWSERS_PATH) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(os.homedir(), "workspace", "pw-browsers");
}
if (!process.env.TMPDIR) {
  const dir = path.join(os.homedir(), ".cache", "perf-tmp");
  fs.mkdirSync(dir, { recursive: true });
  process.env.TMPDIR = dir;
}

function startServer(directory = WWW) {
  return new Promise((resolve, reject) => {
    const proc = spawn("python3", ["-u", "-m", "http.server", "0", "--bind", "127.0.0.1", "--directory", directory],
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
function r1(v) { return v == null ? null : Math.round(v * 10) / 10; }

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

  const chunk = "那年春天来得迟，桃花开到三月末才见了影子。她站在廊下，看雨丝斜斜地织进院子里的青砖缝。".repeat(4);
  // 240 条长聊天历史
  const longMsgs = [];
  for (let j = 0; j < 240; j++) {
    longMsgs.push({
      mid: `m_hl_${j}`,
      role: j % 2 ? "assistant" : "user",
      content: j % 7 === 0 ? `${chunk}\n\n**段落二**：${chunk.slice(0, 120)}\n\n- 要点一\n- 要点二` : chunk,
      ts: 1700000000000 + j * 60000,
    });
  }
  localStorage.setItem("nd_chat_honglou_full_林黛玉", JSON.stringify(longMsgs));
  localStorage.setItem("nd_chat_last", "honglou_full|林黛玉");

  const names = ["林黛玉", "薛宝钗", "贾宝玉", "王熙凤", "史湘云", "妙玉", "晴雯", "袭人", "探春", "平儿", "鸳鸯", "紫鹃"];
  for (let i = 0; i < names.length; i++) {
    const msgs = [];
    for (let j = 0; j < 24; j++) {
      msgs.push({ mid: `m_${i}_${j}`, role: j % 2 ? "assistant" : "user", content: chunk.slice(0, 220), ts: 1700000000000 + j * 60000 });
    }
    if (names[i] !== "林黛玉") localStorage.setItem(`nd_chat_honglou_full_${names[i]}`, JSON.stringify(msgs));
    localStorage.setItem(`nd_mem2_honglou_full_${names[i]}`, JSON.stringify({ facts: [chunk.slice(0, 160)], mood: "平静" }));
  }
  const stats = {};
  names.forEach((n, idx) => {
    stats[`honglou_full|${n}`] = { s: idx + 2, t: (idx + 1) * 18, pi: 12000 * (idx + 1), po: 8000 * (idx + 1), fav: idx < 6 };
  });
  localStorage.setItem("nd_playstats_v1", JSON.stringify(stats));
  localStorage.setItem("nd_ailog_v1", JSON.stringify(Array.from({ length: 20 }, (_, i) => ({
    id: "l" + i, ts: 1700000000000 + i * 1000, model: "deepseek-chat", ok: true, prompt: chunk.slice(0, 160), reply: chunk.slice(0, 160),
  }))));
}

async function measureAction(page, label, fn) {
  return page.evaluate(async ({ label, fnStr }) => {
    const longtasks = [];
    let po = null;
    try {
      po = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) longtasks.push(e.duration);
      });
      po.observe({ entryTypes: ["longtask"] });
    } catch (e) {}

    const t0 = performance.now();
    const act = new Function(`return (${fnStr})()`);
    const ret = await act();
    const tSyncEnd = performance.now();

    let firstFrame = null;
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        firstFrame = performance.now();
        requestAnimationFrame(() => resolve());
      });
    });
    const tEnd = performance.now();
    try { if (po) po.disconnect(); } catch (e) {}

    const view = document.getElementById("view");
    return {
      label,
      syncMs: tSyncEnd - t0,
      firstFrameMs: firstFrame - t0,
      settleMs: tEnd - t0,
      longtaskCount: longtasks.length,
      longtaskTotalMs: longtasks.reduce((a, b) => a + b, 0),
      longtaskMaxMs: longtasks.reduce((a, b) => Math.max(a, b), 0),
      domNodes: document.querySelectorAll("*").length,
      viewDomNodes: view ? view.querySelectorAll("*").length : 0,
      extra: ret || null,
    };
  }, { label, fnStr: fn.toString() });
}

const { chromium, devices } = await import("playwright");
const srv = await startServer();
const compareWWW = arg('--compare-www', '');
let compareSrv = null;
if (compareWWW) {
  // startServer reads WWW through its argument, leaving the primary target unchanged.
  compareSrv = await startServer(path.resolve(compareWWW));
}
const BASE = `http://127.0.0.1:${srv.port}/index.html`;
const browser = await chromium.launch();
const allSamples = {};

try {
  for (let it = 0; it < ITERS * (compareSrv ? 2 : 1); it++) {
    const isBaseline = compareSrv && it % 2 === 0;
    const target = isBaseline ? `http://127.0.0.1:${compareSrv.port}/index.html` : BASE;
    const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));
    await page.route("https://bench.example.invalid/**", (route) => route.fulfill({
      status: 200, contentType: "application/json", body: JSON.stringify({ data: [] }),
    }));
    await page.addInitScript(() => {
      window.__coldCLS = 0;
      new PerformanceObserver(list => {
        for (const e of list.getEntries()) if (!e.hadRecentInput) window.__coldCLS += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.addInitScript(({ seedStr }) => {
      localStorage.clear();
      (new Function(seedStr))();
    }, { seedStr: `(${seedHeavyData.toString()})()` });

    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Performance.enable");
    if (ARGS.includes("--profile")) { await cdp.send("Profiler.enable"); await cdp.send("Profiler.start"); }
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_RATE });

    const coldTrace = [];
    if (ARGS.includes("--cold-profile")) {
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.start");
      cdp.on("Tracing.dataCollected", ({ value }) => coldTrace.push(...value));
      await cdp.send("Tracing.start", { categories: "devtools.timeline,v8,blink.user_timing,loading", options: "record-as-much-as-possible" });
    }
    const tBoot0 = Date.now();
    await page.goto(target, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => typeof setNav === "function" &&
      document.getElementById("view") && document.getElementById("view").innerHTML.length > 50,
      null, { timeout: 20000 });
    const bootMs = Date.now() - tBoot0;
    if (ARGS.includes("--cold-profile")) {
      const { profile } = await cdp.send("Profiler.stop");
      const complete = new Promise(resolve => cdp.once("Tracing.tracingComplete", resolve));
      await cdp.send("Tracing.end");
      await complete;
      const dir = path.dirname(OUT || path.join(os.homedir(), "workspace/dispatch/perf3/results.json"));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `cold-${it}.cpuprofile`), JSON.stringify(profile));
      fs.writeFileSync(path.join(dir, `cold-${it}.trace.json`), JSON.stringify(coldTrace));
      fs.writeFileSync(path.join(dir, `cold-${it}.resources.json`), JSON.stringify(await page.evaluate(() => ({
        navigation: performance.getEntriesByType("navigation")[0].toJSON(),
        paint: performance.getEntriesByType("paint").map(e => e.toJSON()),
        resources: performance.getEntriesByType("resource").map(e => e.toJSON())
      }))));
    }

    const record = (key, s) => {
      if (!allSamples[key]) allSamples[key] = [];
      allSamples[key].push(s);
    };

    const coldPaint = await page.evaluate(async () => {
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      return {
        fcpMs: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
        cls: window.__coldCLS,
        viewText: document.getElementById('view')?.textContent,
        viewDomNodes: document.getElementById('view')?.querySelectorAll('*').length,
        css: [...document.styleSheets].map(s => s.href),
      };
    });
    if (coldPaint.fcpMs == null) throw new Error('cold FCP was not observed');
    record(isBaseline ? 'cold_boot_baseline' : "cold_boot_home", {
      label: "cold_boot_home",
      extra: coldPaint,
      syncMs: bootMs,
      firstFrameMs: bootMs,
      settleMs: bootMs,
      longtaskCount: 0,
      longtaskTotalMs: 0,
      longtaskMaxMs: 0,
      domNodes: await page.evaluate(() => document.querySelectorAll("*").length),
      viewDomNodes: await page.evaluate(() => document.getElementById("view")?.querySelectorAll("*").length || 0),
    });

    if (ARGS.includes("--cold-only")) {
      if (pageErrors.length) throw new Error(`page errors: ${pageErrors.join("; ")}`);
      await ctx.close();
      continue;
    }
    // 底栏五页切换
    record("nav_chat_picker", await measureAction(page, "nav_chat_picker", async () => {
      setNav("chat");
      await RP_LAZY.ensureAllRuns();
      showChatPicker();
    }));
    record("nav_study_first", await measureAction(page, "nav_study_first", async () => {
      setNav("study");
      await new Promise((r) => setTimeout(r, 350));
    }));
    record("nav_create", await measureAction(page, "nav_create", () => { setNav("create"); }));
    record("nav_me", await measureAction(page, "nav_me", () => { setNav("me"); }));
    record("nav_product_home", await measureAction(page, "nav_product_home", () => { setNav("product"); }));

    // 进角色页、进剧本包页、进选角页
    record("open_char_detail", await measureAction(page, "open_char_detail", () => {
      charDetail("honglou_full", "林黛玉", "product");
    }));
    record("open_pack_run", await measureAction(page, "open_pack_run", () => {
      openRun("honglou_full");
    }));
    record("open_picker", await measureAction(page, "open_picker", () => {
      showChatPicker();
    }));

    // 进聊天页（240+ 条长历史）首帧
    record("chat_240_open", await measureAction(page, "chat_240_open", async () => {
      if (typeof startChat === "function") startChat("honglou_full", "林黛玉");
      else { CHAT = { runId: "honglou_full", name: "林黛玉" }; setNav("chat"); }
      await new Promise((r) => {
        const check = () => document.querySelector("#chatlog .msg") ? r() : setTimeout(check, 20);
        check();
      });
      const count = getHist(chatHistKey()).length;
      if (count !== 240) throw new Error(`heavy history expected 240, got ${count}`);
      return { historyCount: count, msgCount: document.querySelectorAll("#chatlog .msg").length };
    }));

    // 长历史滚动帧率与 longtask
    record("chat_240_scroll", await measureAction(page, "chat_240_scroll", async () => {
      const log = document.getElementById("chatlog");
      if (!log) return { frames: 0 };
      const maxH = Math.max(0, log.scrollHeight - log.clientHeight);
      const frameTimes = [];
      const lt = [];
      let po = null;
      try {
        po = new PerformanceObserver((l) => { for (const e of l.getEntries()) lt.push(e.duration); });
        po.observe({ entryTypes: ["longtask"] });
      } catch (e) {}
      const steps = 16;
      for (let i = 1; i <= steps; i++) {
        const s0 = performance.now();
        log.scrollTop = Math.round(maxH * (1 - i / steps));
        await new Promise((r) => requestAnimationFrame(r));
        frameTimes.push(performance.now() - s0);
      }
      try { if (po) po.disconnect(); } catch (e) {}
      const jank = frameTimes.filter((d) => d > 33.4).length;
      return {
        frames: frameTimes.length,
        avgFrameMs: frameTimes.reduce((a, b) => a + b, 0) / Math.max(1, frameTimes.length),
        maxFrameMs: Math.max(...frameTimes),
        jankFrames: jank,
        scrollLtMs: lt.reduce((a, b) => a + b, 0),
      };
    }));

    // 聊天流式输出期间主线程占用（模拟 40 个 token 块）
    record("chat_stream_40tok", await measureAction(page, "chat_stream_40tok", async () => {
      const tok = "林妹妹且住，这雨丝里带着海棠花信，我再替你添一炉银霜炭。";
      __liveGen = __curGen; __liveKey = chatHistKey();
      setStreaming(true);
      const t0 = performance.now();
      const frameCost = [];
      for (let i = 0; i < 40; i++) {
        const f0 = performance.now();
        if (typeof streamToken === "function") streamToken(tok + (i % 8 === 7 ? "\n\n" : ""));
        await new Promise((r) => requestAnimationFrame(r));
        frameCost.push(performance.now() - f0);
      }
      const totalMs = performance.now() - t0;
      const metrics = window.__streamMetrics || null;
      const liveChars = document.getElementById("live")?.textContent.length || 0;
      if (!liveChars) throw new Error("stream fixture produced no live output");
      setStreaming(false);
      return {
        liveChars,
        totalMs,
        avgFrameMs: frameCost.reduce((a, b) => a + b, 0) / Math.max(1, frameCost.length),
        maxFrameMs: Math.max(...frameCost),
        metrics,
      };
    }));

    // 同修页打开（热切换）
    record("nav_study_warm", await measureAction(page, "nav_study_warm", async () => {
      openStudy("today");
      await new Promise((r) => setTimeout(r, 120));
    }));

    if (pageErrors.length) throw new Error(`page errors: ${pageErrors.join("; ")}`);
    if (ARGS.includes("--profile")) {
      const { profile } = await cdp.send("Profiler.stop");
      fs.writeFileSync(path.join(os.homedir(), "workspace/dispatch/perf2/profile.json"), JSON.stringify(profile));
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  srv.proc.kill("SIGTERM");
  compareSrv?.proc.kill('SIGTERM');
}

const summary = {};
for (const [k, arr] of Object.entries(allSamples)) {
  const firstExtra = arr[arr.length - 1]?.extra || null;
  summary[k] = {
    fcpMs: r1(median(arr.map(x => x.extra?.fcpMs).filter(x => x != null))),
    cls: median(arr.map(x => x.extra?.cls).filter(x => x != null)),
    clsMax: Math.max(...arr.map(x => x.extra?.cls ?? 0)),
    syncMs: r1(median(arr.map((x) => x.syncMs))),
    firstFrameMs: r1(median(arr.map((x) => x.firstFrameMs))),
    settleMs: r1(median(arr.map((x) => x.settleMs))),
    longtaskTotalMs: r1(median(arr.map((x) => x.longtaskTotalMs))),
    longtaskMaxMs: r1(median(arr.map((x) => x.longtaskMaxMs))),
    domNodes: arr[arr.length - 1]?.domNodes || 0,
    viewDomNodes: arr[arr.length - 1]?.viewDomNodes || 0,
    extra: firstExtra,
  };
}

const sorted = Object.entries(summary).sort((a, b) => (b[1].firstFrameMs || 0) - (a[1].firstFrameMs || 0));
console.log(JSON.stringify({ cpuRate: CPU_RATE, iters: ITERS, ranking: sorted.map(([k, v]) => ({ path: k, ...v })) }, null, 2));
if (OUT) {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ cpuRate: CPU_RATE, iters: ITERS, samples: allSamples, summary, ranking: sorted }, null, 2));
}
