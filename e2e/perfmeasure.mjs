/* perfmeasure: cold/hot startup and 500/2000-message chat measurements.
 * Usage: node e2e/perfmeasure.mjs [--iters 5] [--cpu 6] [--out path.json]
 * The script measures the real www bundle and does not mutate app storage except
 * inside a fresh Playwright context used by each sample.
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
const arg = (name, def) => {
  const i = ARGS.indexOf(name);
  return i >= 0 && ARGS[i + 1] ? ARGS[i + 1] : def;
};
const ITERS = Number(arg("--iters", "5"));
const CPU = Number(arg("--cpu", "6"));
const OUT = arg("--out", path.join(os.homedir(), "workspace/dispatch/perfmeasure-results/perfmeasure.json"));
if (!process.env.PLAYWRIGHT_BROWSERS_PATH) process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(os.homedir(), "workspace", "pw-browsers");
process.env.TMPDIR ||= path.join(os.homedir(), ".cache", "perf-tmp");
fs.mkdirSync(process.env.TMPDIR, { recursive: true });

function startServer() {
  return new Promise((resolve, reject) => {
    const proc = spawn("python3", ["-u", "-m", "http.server", "0", "--bind", "127.0.0.1", "--directory", WWW],
      { stdio: ["ignore", "pipe", "pipe"] });
    let buf = "";
    const timer = setTimeout(() => { proc.kill("SIGKILL"); reject(new Error("static server timeout")); }, 8000);
    const onData = (d) => {
      buf += String(d);
      const m = /port (\d+)/i.exec(buf);
      if (!m) return;
      clearTimeout(timer);
      proc.stdout.off("data", onData);
      resolve({ proc, port: Number(m[1]) });
    };
    proc.stdout.on("data", onData);
    proc.stderr.on("data", onData);
    proc.once("error", reject);
    proc.once("exit", (code) => reject(new Error(`static server exited ${code}`)));
  });
}
function median(values) {
  const a = values.filter(Number.isFinite).slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const i = Math.floor(a.length / 2);
  return a.length % 2 ? a[i] : (a[i - 1] + a[i]) / 2;
}
function r1(v) { return v == null ? null : Math.round(v * 10) / 10; }
function summarize(rows, fields) {
  return Object.fromEntries(fields.map((f) => [f, { median: r1(median(rows.map((x) => x[f]))) , values: rows.map((x) => r1(x[f])) }]));
}
async function freshPage(browser, url, cacheDisabled) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.clear();
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_immguide", "1");
    localStorage.setItem("nd_motion_v1", "still");
  });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Performance.enable");
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
  if (cacheDisabled) {
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  }
  return { ctx, page, cdp, errors };
}
async function waitReady(page) {
  await page.waitForFunction(() => typeof setNav === "function" &&
    document.getElementById("view") && document.getElementById("view").children.length > 0,
  null, { timeout: 30000 });
}
async function traceStartup(cdp, fn) {
  const events = [];
  cdp.on("Tracing.dataCollected", ({ value }) => events.push(...value));
  await cdp.send("Tracing.start", {
    categories: "devtools.timeline,v8,blink.user_timing,loading",
    options: "record-as-much-as-possible",
  });
  const result = await fn();
  const complete = new Promise((resolve) => cdp.once("Tracing.tracingComplete", resolve));
  await cdp.send("Tracing.end");
  await complete;
  const startup = /\/startup\.js(?:$|\?)/;
  const compile = events.filter((e) => e.ph === "X" && e.name === "v8.compile" && startup.test(e.args?.data?.url || e.fileName || ""))
    .reduce((a, e) => a + (e.dur || 0) / 1000, 0);
  const execute = events.filter((e) => e.ph === "X" && e.name === "EvaluateScript" && startup.test(e.args?.data?.url || ""))
    .reduce((a, e) => a + (e.dur || 0) / 1000, 0);
  return { result, trace: { startupCompileMs: compile, startupExecuteMs: execute } };
}
async function startupSample(browser, base, mode, index) {
  const fresh = mode === "cold";
  const { ctx, page, cdp, errors } = await freshPage(browser, base, fresh);
  const t0 = Date.now();
  const traced = await traceStartup(cdp, async () => {
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await waitReady(page);
    return Date.now() - t0;
  });
  const metrics = await cdp.send("Performance.getMetrics");
  const nav = await page.evaluate(() => {
    const n = performance.getEntriesByType("navigation")[0];
    const startup = performance.getEntriesByName(location.origin + "/startup.js")[0] ||
      performance.getEntriesByType("resource").find((e) => e.name.endsWith("/startup.js"));
    const fcp = performance.getEntriesByName("first-contentful-paint")[0];
    return {
      dcl: n?.domContentLoadedEventEnd ?? null,
      load: n?.loadEventEnd ?? null,
      fcp: fcp?.startTime ?? null,
      startupResponseEnd: startup?.responseEnd ?? null,
      startupDuration: startup?.duration ?? null,
      startupTransfer: startup?.transferSize ?? null,
      startupEncoded: startup?.encodedBodySize ?? null,
    };
  });
  const row = {
    mode, index, bootMs: traced.result, dclMs: nav.dcl, loadMs: nav.load, fcpMs: nav.fcp,
    startupResponseEndMs: nav.startupResponseEnd, startupDurationMs: nav.startupDuration,
    startupTransferBytes: nav.startupTransfer, startupEncodedBytes: nav.startupEncoded,
    startupCompileMs: traced.trace.startupCompileMs, startupExecuteMs: traced.trace.startupExecuteMs,
    scriptDurationMs: (metrics.metrics.find((x) => x.name === "ScriptDuration")?.value || 0) * 1000,
    errors: errors.slice(0, 5),
  };
  await ctx.close();
  return row;
}
async function hotStartupSamples(browser, base) {
  const { ctx, page, cdp, errors } = await freshPage(browser, base, false);
  const rows = [];
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await waitReady(page);
  for (let i = 0; i < ITERS; i++) {
    const t0 = Date.now();
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitReady(page);
    const nav = await page.evaluate(() => {
      const n = performance.getEntriesByType("navigation")[0];
      const fcp = performance.getEntriesByName("first-contentful-paint")[0];
      return { dcl: n?.domContentLoadedEventEnd ?? null, fcp: fcp?.startTime ?? null };
    });
    rows.push({ mode: "hot", index: i, bootMs: Date.now() - t0, dclMs: nav.dcl, fcpMs: nav.fcp, errors: errors.slice(0, 5) });
  }
  await ctx.close();
  return rows;
}
function makeHist(n) {
  const base = Date.now() - n * 60000;
  const text = "那年春天来得迟，桃花开到三月末才见了影子。她站在廊下，看雨丝斜斜地织进院子里的青砖缝。";
  return Array.from({ length: n }, (_, i) => ({
    mid: "perf-" + i, role: i % 2 ? "assistant" : "user",
    content: i % 3 ? text : `${text}\n\n**第 ${i} 段**：她低声道：“你还记得么？”`,
    ts: base + i * 60000,
  }));
}
async function chatSample(browser, base, count) {
  const { ctx, page, errors } = await freshPage(browser, base, false);
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await waitReady(page);
  const row = await page.evaluate(async ({ count, hist }) => {
    const key = "nd_chat_honglou_full_林黛玉";
    const raw = JSON.stringify(hist);
    localStorage.setItem(key, raw);
    if (typeof RP_STORE !== "undefined" && RP_STORE.cacheSet) RP_STORE.cacheSet(key, raw);
    if (typeof getHist === "function" && getHist.__cache) getHist.__cache = { raw: null, data: null };
    const render = { calls: 0, syncMs: [], htmlLengths: [] };
    const originalRender = window.renderChat;
    if (typeof originalRender === "function") {
      window.renderChat = function () {
        const t = performance.now();
        const out = originalRender.apply(this, arguments);
        render.calls++;
        render.syncMs.push(performance.now() - t);
        const log = document.getElementById("chatlog");
        render.htmlLengths.push(log ? log.innerHTML.length : 0);
        return out;
      };
    }
    const longtasks = [];
    let po = null;
    try {
      po = new PerformanceObserver((list) => { for (const e of list.getEntries()) longtasks.push({ start: e.startTime, dur: e.duration }); });
      po.observe({ entryTypes: ["longtask"] });
    } catch (e) {}
    const t0 = performance.now();
    startChat("honglou_full", "林黛玉");
    await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => {
        const log = document.getElementById("chatlog");
        let stored = -1;
        try { stored = getHist(chatHistKey()).length; } catch (e) {}
        reject(new Error(`history fill timeout ${count}; rendered=${log ? log.querySelectorAll(".msg").length : -1}; stored=${stored}; html=${log ? log.innerHTML.length : -1}`));
      }, 420000);
      const check = () => {
        const n = document.querySelectorAll("#chatlog .msg").length;
        if (n >= count) { clearTimeout(deadline); resolve(); return; }
        requestAnimationFrame(check);
      };
      check();
    });
    const tReady = performance.now();
    const log = document.getElementById("chatlog");
    const scrollTimes = [];
    const scrollLongtasks = [];
    let scrollPo = null;
    try {
      scrollPo = new PerformanceObserver((list) => { for (const e of list.getEntries()) scrollLongtasks.push(e.duration); });
      scrollPo.observe({ entryTypes: ["longtask"] });
    } catch (e) {}
    const max = Math.max(0, log.scrollHeight - log.clientHeight);
    for (let i = 1; i <= 30; i++) {
      const f0 = performance.now();
      log.scrollTop = Math.round(max * (1 - i / 30));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      scrollTimes.push(performance.now() - f0);
    }
    if (scrollPo) scrollPo.disconnect();
    const tScrollEnd = performance.now();

    const fullT0 = performance.now();
    window.__chatRenderSig = null;
    window.renderChat(false, { noAnim: true });
    const fullSyncMs = performance.now() - fullT0;

    __liveGen = __curGen; __liveKey = chatHistKey();
    setStreaming(true);
    const streamTimes = [];
    const token = "她抬起眼，看见雨幕之外的灯火。";
    const streamT0 = performance.now();
    for (let i = 0; i < 40; i++) {
      const t = performance.now();
      streamToken(token);
      streamTimes.push(performance.now() - t);
    }
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const streamEnd = performance.now();
    setStreaming(false);
    if (po) po.disconnect();
    const values = scrollTimes.slice().sort((a, b) => a - b);
    const renderSorted = render.syncMs.slice().sort((a, b) => a - b);
    const renderMedian = renderSorted.length ? renderSorted[Math.floor(renderSorted.length / 2)] : null;
    return {
      count, renderCalls: render.calls, renderSyncMs: render.syncMs,
      initialRenderMedianMs: renderMedian, fillMs: tReady - t0,
      totalMs: tReady - t0, domMessages: document.querySelectorAll("#chatlog .msg").length,
      chatlogNodes: log.querySelectorAll("*").length, chatlogHtmlBytes: log.innerHTML.length,
      longtaskCount: longtasks.filter((x) => x.start >= t0 && x.start <= tReady).length,
      longtaskTotalMs: longtasks.filter((x) => x.start >= t0 && x.start <= tReady).reduce((a, x) => a + x.dur, 0),
      scrollAvgFrameMs: scrollTimes.reduce((a, x) => a + x, 0) / scrollTimes.length,
      scrollP95FrameMs: values[Math.min(values.length - 1, Math.floor(values.length * 0.95))],
      scrollJankFrames: scrollTimes.filter((x) => x > 33.4).length,
      scrollLongtaskTotalMs: scrollLongtasks.reduce((a, x) => a + x, 0),
      fullSyncMs, streamTotalMs: streamEnd - streamT0,
      streamTokenAvgMs: streamTimes.reduce((a, x) => a + x, 0) / streamTimes.length,
      streamTokenMaxMs: Math.max(...streamTimes),
    };
  }, { count, hist: makeHist(count) });
  row.errors = errors.slice(0, 5);
  await ctx.close();
  return row;
}

const { chromium, devices } = await import("playwright");
const srv = await startServer();
const base = `http://127.0.0.1:${srv.port}/index.html`;
const browser = await chromium.launch();
try {
  const cold = [];
  for (let i = 0; i < ITERS; i++) {
    console.log(`startup cold ${i + 1}/${ITERS}`);
    cold.push(await startupSample(browser, base, "cold", i));
  }
  console.log(`startup hot ${ITERS} samples`);
  const hot = await hotStartupSamples(browser, base);
  const history = [];
  for (const count of [500, 2000]) {
    console.log(`chat history ${count}`);
    history.push(await chatSample(browser, base, count));
  }
  const result = {
    baseline: "b66b9df9125473a4fa5a8f9c79270661b47a81ac",
    cpuThrottle: CPU, viewport: "360x800 Pixel 7", iters: ITERS,
    startup: {
      cold, hot,
      coldSummary: summarize(cold, ["bootMs", "dclMs", "fcpMs", "startupCompileMs", "startupExecuteMs", "scriptDurationMs"]),
      hotSummary: summarize(hot, ["bootMs", "dclMs", "fcpMs"]),
    },
    history,
  };
  fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ out: OUT, startup: { cold: result.startup.coldSummary, hot: result.startup.hotSummary }, history }, null, 2));
} finally {
  await browser.close();
  srv.proc.kill("SIGTERM");
}
