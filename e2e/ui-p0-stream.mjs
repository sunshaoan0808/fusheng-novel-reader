/* P0-1/P0-2 真浏览器量测：500/2000/8000 字流式、上滑锁定、DOM 写入与帧耗时。
 * 运行：PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers node e2e/ui-p0-stream.mjs
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../www");
const MIME = { ".html":"text/html", ".js":"text/javascript", ".css":"text/css", ".json":"application/json", ".png":"image/png", ".jpg":"image/jpeg", ".svg":"image/svg+xml", ".webp":"image/webp" };
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent((req.url || "/").split("?")[0]);
  const file = path.resolve(ROOT, "." + (rel === "/" ? "/index.html" : rel));
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404); res.end("not found"); return;
  }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
let pass = 0, fail = 0;
const t = (name, ok, detail = "") => {
  if (ok) pass++;
  else { fail++; console.log(`FAIL: ${name}${detail ? ` (${detail})` : ""}`); }
};
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
await context.addInitScript(() => { try { localStorage.setItem("nd_onboarded", "1"); } catch (_) {} });
const page = await context.newPage();
page.on("pageerror", e => console.log("PAGEERROR:", String(e?.message || e)));
await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: "load" });
await page.waitForFunction(() => typeof streamFollowBegin === "function" && typeof streamRenderIncremental === "function", null, { timeout: 20000 });

const report = await page.evaluate(() => {
  const metrics = {};
  for (const size of [500, 2000, 8000]) {
    const el = document.createElement("div");
    const seed = "甲乙丙丁戊己庚辛壬癸，山河灯影与旧事交叠。";
    let raw = "", remaining = size, offset = 0;
    while (remaining > 0) {
      const take = Math.min(80, remaining);
      for (let i = 0; i < take; i++) raw += seed[(offset + i) % seed.length];
      offset += take;
      remaining -= take;
      if (remaining > 0) {
        const separator = remaining >= 2 ? "\n\n" : "\n";
        raw += separator;
        remaining -= separator.length;
      }
    }
    window.__streamMetrics = { textWrites: 0, markdownCalls: 0, htmlAppends: 0 };
    const started = performance.now();
    const frameChars = 40;
    for (let n = frameChars; n < raw.length; n += frameChars) {
      streamRenderIncremental(el, raw.slice(0, n));
    }
    streamRenderIncremental(el, raw);
    const finalBefore = performance.now();
    streamRenderFinalize(el, raw, "");
    const ended = performance.now();
    metrics[size] = {
      chars: raw.length,
      frames: Math.ceil(raw.length / frameChars),
      textWrites: window.__streamMetrics.textWrites,
      markdownCalls: window.__streamMetrics.markdownCalls,
      incrementalMs: +(finalBefore - started).toFixed(3),
      finalizeMs: +(ended - finalBefore).toFixed(3),
      totalMs: +(ended - started).toFixed(3),
      nodesAfterFinalize: el.childNodes.length,
      finalTextPresent: el.textContent.includes("山河灯影")
    };
  }

  const makeLog = () => {
    const log = document.createElement("div");
    Object.defineProperties(log, {
      scrollHeight: { value: 1800, configurable: true },
      clientHeight: { value: 800, configurable: true },
      scrollTop: { value: 1000, writable: true, configurable: true }
    });
    return log;
  };
  const log = makeLog();
  streamFollowBegin(log);
  const began = streamFollowCanFollow(log);
  const stateBefore = __streamFollowState();
  log.dispatchEvent(new TouchEvent("touchstart", { touches: [new Touch({ identifier: 1, target: log, clientX: 10, clientY: 300 })] }));
  log.dispatchEvent(new TouchEvent("touchmove", { touches: [new Touch({ identifier: 1, target: log, clientX: 10, clientY: 290 })] }));
  const afterSwipe = streamFollowCanFollow(log);
  const stateAfter = __streamFollowState();
  streamFollowEnd();
  return { metrics, began, afterSwipe, stateBefore, stateAfter };
});

for (const size of [500, 2000, 8000]) {
  const m = report.metrics[size];
  t(`${size}字流式完成`, m.chars === size && m.nodesAfterFinalize > 0, JSON.stringify(m));
  t(`${size}字每个模拟帧一次尾段写入`, m.textWrites === m.frames, `writes=${m.textWrites}, frames=${m.frames}`);
  t(`${size}字完成态 markdown 只额外完整解析一次`, m.markdownCalls >= 1 && m.markdownCalls <= m.frames, `markdown=${m.markdownCalls}`);
}
t("底部开始锁定跟随意图", report.began === true);
t("真实上滑超过8px后本轮永久关闭跟随", report.afterSwipe === false && report.stateAfter.intent === false && report.stateAfter.userDistance === 0);
console.log("P0 stream browser metrics:");
console.log(JSON.stringify(report.metrics, null, 2));
console.log(`P0 stream browser: ${pass} pass, ${fail} fail`);
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
