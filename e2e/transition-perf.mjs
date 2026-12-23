/* 进聊天转场性能量测（feat/chat-transition）
 * 口径：Playwright + 本地 http 服务 www；seed nd_onboarded=1/nd_immguide=1；
 * saveHist(chatKey(runId,name), hist) 种 80 条；startChat 直进；
 * CDP Emulation.setCPUThrottlingRate x6。
 * 输出：每次进聊天首帧（rAF 首次看到 #chatlog .msg）、longtask 列表、renderChat 同步耗时、
 * 节点/HTML 体量；并可按配置拆解幽灵克隆/入场动画/backdrop/消息渲染贡献。
 *
 * 用法：node e2e/transition-perf.mjs [--iters 5] [--out path.json] [--configs full,noAnim,...]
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

const RUN_ID = "honglou_full";
const CHAR_NAME = "林黛玉";

function makeHist(n) {
  const baseTs = Date.now() - n * 60000;
  const hist = [];
  const paras = [
    "那年春天来得迟，桃花开到三月末才见了影子。她站在廊下，看雨丝斜斜地织进院子里的青砖缝。",
    "**风过竹梢**，簌簌有声。远处传来一阵笑声，又很快被雨声压了下去。",
    "她忽然想起许多年前的一个下午，也是这样的雨，也是这样的风，把窗纸吹得簌簌作响。",
  ];
  for (let i = 0; i < n; i++) {
    const isUser = i % 2 === 0;
    const content = isUser
      ? `第 ${i + 1} 句：后来呢？院子里的人可还在？`
      : `${paras[i % paras.length]}\n\n${paras[(i + 1) % paras.length]}\n\n她低声道：“第 ${i + 1} 段往事，你还记得么？”`;
    hist.push({
      mid: "m" + (i + 1),
      role: isUser ? "user" : "assistant",
      content,
      ts: baseTs + i * 60000,
    });
  }
  return hist;
}

const CONFIGS = {
  cold: { preload: false },
  full: {},
  noGhost: { blockGhost: true },
  noAnim: { css: "#view > .page-enter{animation:none!important} #chatlog .msg{animation:none!important}" },
  noBackdrop: { css: "*,*::before,*::after{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}" },
  noAnimNoBackdrop: { css: "#view > .page-enter{animation:none!important} #chatlog .msg{animation:none!important} *,*::before,*::after{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}" },
  msg30: { histLen: 30 },
  msg1: { histLen: 1 },
  noEnterAnim: { css: "#view > .page-enter{animation:none!important}" },
  noBgAnim: { css: ".chatbg .bglayer{animation:none!important}" },
};

function median(arr) {
  if (!arr.length) return null;
  const s = arr.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function avg(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null; }
function r1(v) { return v == null ? null : Math.round(v * 10) / 10; }

const { chromium, devices } = await import("playwright");
const srv = await startServer();
const BASE = `http://127.0.0.1:${srv.port}/index.html`;
const browser = await chromium.launch();
const results = {};

try {
  const activeConfigs = Object.entries(CONFIGS).filter(([name]) => !CONFIG_FILTER.length || CONFIG_FILTER.includes(name));
  const samplesBy = Object.fromEntries(activeConfigs.map(([name]) => [name, []]));
  for (let it = 0; it < ITERS; it++) {
    for (const [name, cfg] of activeConfigs) {
      const samples = samplesBy[name];
      const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
      const page = await ctx.newPage();
      const pageErrors = [];
      page.on("pageerror", (e) => pageErrors.push(e.message));
      await page.addInitScript(() => {
        try {
          localStorage.setItem("nd_onboarded", "1");
          localStorage.setItem("nd_immguide", "1");
        } catch (e) {}
      });
      await page.goto(BASE);
      await page.waitForFunction(() => typeof NAV !== "undefined" && typeof startChat === "function" &&
        document.getElementById("view") && document.getElementById("view").innerHTML.length > 100,
      null, { timeout: 15000 });

      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });

      if (cfg.css) {
        await page.addStyleTag({ content: cfg.css });
      }

      const histLen = cfg.histLen || 80;
      const hist = makeHist(histLen);
      const sample = await page.evaluate(async ({ runId, name, hist, cfg }) => {
        /* 包装关键函数记录时间线；__pageGhost 记录调用与实际 DOM 影像 */
        const perf = { ghostCalls: [], renderChatMs: 0, renderChatCalls: 0, renderChatHtmlLen: 0, phases: [] };
        const phase = (name, t0, t1) => perf.phases.push({ name, absStart: t0, dur: +(t1 - t0).toFixed(1) });
        let __t0 = 0;
        try {
          const origGhost = window.__pageGhost;
          if (typeof origGhost === "function") {
            window.__pageGhost = function (from, to) {
              const t = performance.now();
              const r = origGhost.apply(this, arguments);
              perf.ghostCalls.push({ from, to, ms: +(performance.now() - t).toFixed(1),
                domGhost: !!document.querySelector(".page-ghost") });
              return r;
            };
          }
        } catch (e) {}
        if (cfg.blockGhost) {
          try { window.__pageGhost = function () {}; } catch (e) {}
        }
        try {
          const origRender = window.renderChat;
          if (typeof origRender === "function") {
            window.renderChat = function () {
              const t = performance.now();
              const r = origRender.apply(this, arguments);
              perf.renderChatMs += performance.now() - t;
              perf.renderChatCalls++;
              try {
                const lg = document.getElementById("chatlog");
                if (lg) perf.renderChatHtmlLen = lg.innerHTML.length;
              } catch (e) {}
              return r;
            };
          }
        } catch (e) {}
        /* 包装 showChat 与主要子阶段 */
        const wrapPhase = (nm) => {
          try {
            const orig = window[nm];
            if (typeof orig !== "function") return;
            window[nm] = function () {
              const t = performance.now();
              const r = orig.apply(this, arguments);
              if (r && typeof r.then === "function") {
                return r.then((v) => { phase(nm, t, performance.now()); return v; },
                  (e) => { phase(nm, t, performance.now()); throw e; });
              }
              phase(nm, t, performance.now());
              return r;
            };
          } catch (e) {}
        };
        ["startChat", "showChat", "attachHeadHide", "renderScenChips", "paintChatBg", "updateChapterBadge", "applySoulWarm",
          "renderWsBar", "renderSimBar", "refreshSceneBanner", "renderCtxBar", "ambientOnOpen", "mountChatModelEntry",
          "warmFonts", "warmWallpaper", "warmGlobalWall", "warmChatMedia",
          "setBars", "ensureToBottom", "__immPadClear", "ensureBarSampler", "loadWorldcard", "resolveChatBg", "renderChatSearch", "paintChatBg", "updateChapterBadge"]
          .forEach(wrapPhase);

        const longtasks = [];
        try {
          const po = new PerformanceObserver((list) => {
            for (const e of list.getEntries()) longtasks.push({ start: e.startTime, dur: e.duration });
          });
          po.observe({ entryTypes: ["longtask"] });
          window.__ltPo = po;
        } catch (e) {}

        /* 种历史：必须走 saveHist（getHist 优先读缓存） */
        saveHist(chatKey(runId, name), hist);

        /* 预热非渲染开销（run 数据/伏笔数据/字体）：模拟真实用户从书页进聊的稳态；
         * cold 配置不预热，单独记录。均在 CPU 节流下执行但不计入首帧。 */
        if (cfg.preload !== false) {
          try { await RP_LAZY.ensureRun(runId); } catch (e) {}
          try { await Promise.all([RP_LAZY.ensureData("foreshadow_cal"), RP_LAZY.ensureData("char_plots")]); } catch (e) {}
          try { await warmFonts(); } catch (e) {}
        }

        /* 让浏览器先落定一次，再开始计时 */
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

        __t0 = performance.now();
        const t0 = __t0;
        startChat(runId, name);

        let domReady = null, firstPaint = null;
        await new Promise((resolve) => {
          let stage = 0;
          const check = () => {
            if (stage === 0) {
              const log = document.getElementById("chatlog");
              if (log && log.querySelector(".msg")) {
                domReady = performance.now();
                stage = 1;
                requestAnimationFrame(check);
                return;
              }
            } else if (stage === 1) {
              firstPaint = performance.now();
              resolve();
              return;
            }
            requestAnimationFrame(check);
          };
          requestAnimationFrame(check);
        });
        /* 再等两帧让首帧绘制/动画启动，收集长任务 */
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const tEnd = performance.now();
        const logs = longtasks.filter((x) => x.start >= t0 - 1 && x.start <= tEnd + 1);
        const log = document.getElementById("chatlog");
        const anims = (document.getAnimations ? document.getAnimations() : []).map((a) => ({
          name: a.animationName || (a.effect && a.effect.target && a.effect.target.className) || "",
          target: a.effect && a.effect.target ? (a.effect.target.id || a.effect.target.className || a.effect.target.tagName) : "",
          state: a.playState,
        }));
        const res = {
          firstFrameMs: domReady - t0,
          firstPaintMs: firstPaint - t0,
          longtasks: logs.map((x) => ({ start: +(x.start - t0).toFixed(1), dur: +(x.dur).toFixed(1) })),
          longtaskTotalMs: logs.reduce((a, b) => a + b.dur, 0),
          longtaskMaxMs: logs.reduce((a, b) => Math.max(a, b.dur), 0),
          ghostCalls: perf.ghostCalls,
          ghostDomAtEnd: document.querySelectorAll(".page-ghost").length,
          renderChatMs: perf.renderChatMs,
          renderChatCalls: perf.renderChatCalls,
          renderChatHtmlLen: perf.renderChatHtmlLen,
          phases: perf.phases.map((x) => ({ name: x.name, start: +(x.absStart - t0).toFixed(1), dur: x.dur })),
          t0Abs: t0,
          chatlogHtmlLen: log ? log.innerHTML.length : 0,
          chatlogMsgs: log ? log.querySelectorAll(".msg").length : 0,
          totalNodes: document.querySelectorAll("*").length,
          chatlogNodes: log ? log.querySelectorAll("*").length : 0,
          viewChildren: document.getElementById("view") ? document.getElementById("view").children.length : 0,
          animations: anims.length,
          animNames: [...new Set(anims.map((a) => a.name))].slice(0, 20),
          backdropEls: (() => {
            let n = 0;
            try {
              document.querySelectorAll("*").forEach((el) => {
                const cs = getComputedStyle(el);
                const bf = cs.backdropFilter || cs.webkitBackdropFilter;
                if (bf && bf !== "none") n++;
              });
            } catch (e) {}
            return n;
          })(),
          bodyChatmode: document.body.classList.contains("chatmode"),
        };
        try { if (window.__ltPo) window.__ltPo.disconnect(); } catch (e) {}
        return res;
      }, { runId: RUN_ID, name: CHAR_NAME, hist, cfg: { blockGhost: !!cfg.blockGhost, preload: cfg.preload } });

      sample.errors = pageErrors.slice(0, 3);
      sample.iter = it;
      samples.push(sample);
      await ctx.close();
    }
  }

  for (const [name] of activeConfigs) {
    const samples = samplesBy[name];
    const ff = samples.map((s) => s.firstFrameMs);
    const fp = samples.map((s) => s.firstPaintMs);
    const lt = samples.map((s) => s.longtaskTotalMs);
    const rcm = samples.map((s) => s.renderChatMs);
    results[name] = {
      iters: ITERS,
      firstFrameMs: { values: ff.map(r1), min: r1(Math.min(...ff)), max: r1(Math.max(...ff)), median: r1(median(ff)), avg: r1(avg(ff)) },
      firstPaintMs: { values: fp.map(r1), min: r1(Math.min(...fp)), max: r1(Math.max(...fp)), median: r1(median(fp)), avg: r1(avg(fp)) },
      longtaskTotalMs: { values: lt.map(r1), median: r1(median(lt)), avg: r1(avg(lt)) },
      longtaskMaxMs: { median: r1(median(samples.map((s) => s.longtaskMaxMs))) },
      renderChatMs: { values: rcm.map(r1), median: r1(median(rcm)), avg: r1(avg(rcm)) },
      ghostCalls: samples.map((s) => s.ghostCalls.length),
      chatlogMsgs: samples[0].chatlogMsgs,
      chatlogHtmlLen: samples[0].chatlogHtmlLen,
      chatlogNodes: samples[0].chatlogNodes,
      totalNodes: samples[0].totalNodes,
      viewChildren: samples[0].viewChildren,
      animations: samples[0].animations,
      animNames: samples[0].animNames,
      backdropEls: samples[0].backdropEls,
      errors: samples.flatMap((s) => s.errors).slice(0, 5),
      raw: samples,
    };
    console.log(`[${name}] firstFrame median=${results[name].firstFrameMs.median}ms ` +
      `min=${results[name].firstFrameMs.min} max=${results[name].firstFrameMs.max} ` +
      `paint median=${results[name].firstPaintMs.median}ms | ` +
      `longtask median=${results[name].longtaskTotalMs.median}ms | ` +
      `renderChat median=${results[name].renderChatMs.median}ms | ` +
      `ghost=${results[name].ghostCalls.join("/")} msgs=${results[name].chatlogMsgs} ` +
      `html=${results[name].chatlogHtmlLen} nodes=${results[name].chatlogNodes} ` +
      `anims=${results[name].animations} backdropEls=${results[name].backdropEls}`);
  }
} finally {
  await browser.close();
  srv.proc.kill("SIGTERM");
}

if (OUT) {
  fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(results, null, 2));
  console.log("wrote " + OUT);
}
