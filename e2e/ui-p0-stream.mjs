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
/* 补充真实布局/真实wheel/rAF量测，不能以脱离DOM和伪造scrollHeight替代。 */
const attached = [];
for (const size of [500, 2000, 8000]) {
  await page.evaluate(() => {
    streamFollowEnd();
    document.getElementById('ui-stream-probe')?.remove();
    const log = document.createElement('div'); log.id = 'ui-stream-probe';
    log.style.cssText = 'position:fixed;inset:100px 10px auto;height:400px;overflow:auto;overflow-anchor:none;z-index:99999;background:var(--card);font-size:16px;line-height:24px';
    const history = document.createElement('div');history.textContent = '历史山河灯影。'.repeat(600);
    const bubble = document.createElement('div');bubble.className = 'bubble';bubble.id = 'ui-stream-bubble';
    log.append(history,bubble);document.body.append(log);log.scrollTop = log.scrollHeight;
    window.__probeLog = log;window.__probeBefore = log.scrollTop;
    window.__probeScrolls = 0;log.addEventListener('scroll',()=>{window.__probeScrolls++;streamFollowObserveScroll(log);});
    streamFollowBegin(log);
  });
  await page.mouse.move(180, 280);
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(180);
  const measurement = await page.evaluate(async size => {
    const log = window.__probeLog, bubble = document.getElementById('ui-stream-bubble');
    const top = log.scrollTop, before = window.__probeBefore;
    const raw = '山河灯影与旧事，'.repeat(Math.ceil(size / 8)).slice(0, size);
    window.__streamMetrics = {textWrites:0,markdownCalls:0,htmlAppends:0};
    let worstFrameMs=0, textWritesPerFrameMax=0, scrollDrift=0, frames=0;
    for(let n=40;n<raw.length+40;n+=40){
      await new Promise(requestAnimationFrame);
      const writes=window.__streamMetrics.textWrites,start=performance.now();
      streamRenderIncremental(bubble,raw.slice(0,n));
      if(streamFollowCanFollow(log)){streamFollowMarkProgrammatic(log);log.scrollTo({top:log.scrollHeight-log.clientHeight,behavior:'auto'});}
      /* 强制真实layout，测文本更新与布局成本（不是整机帧率保证）。 */
      void bubble.offsetHeight;
      worstFrameMs=Math.max(worstFrameMs,performance.now()-start);
      textWritesPerFrameMax=Math.max(textWritesPerFrameMax,window.__streamMetrics.textWrites-writes);
      scrollDrift=Math.max(scrollDrift,Math.abs(log.scrollTop-top));frames++;
    }
    const locked=!streamFollowCanFollow(log), writes=window.__streamMetrics.textWrites;
    streamRenderFinalize(bubble,raw,'');
    const finalDrift=Math.abs(log.scrollTop-top);
    streamFollowResume(log);streamFollowMarkProgrammatic(log);log.scrollTo({top:log.scrollHeight-log.clientHeight,behavior:'auto'});
    const resumed=streamFollowCanFollow(log);const bottomGap=log.scrollHeight-log.clientHeight-log.scrollTop;
    streamFollowEnd();
    return {size,frames,textWrites:writes,textWritesPerFrameMax,worstFrameMs:+worstFrameMs.toFixed(2),userMoved:before-top,scrollDrift,finalDrift,locked,resumed,bottomGap};
  }, size);
  attached.push(measurement);
  t(`${size}字真实wheel上滑后不夺回`,measurement.userMoved>8&&measurement.locked&&measurement.scrollDrift<=1&&measurement.finalDrift<=1,JSON.stringify(measurement));
  t(`${size}字真实rAF每帧至多一次文本写入`,measurement.textWritesPerFrameMax===1&&measurement.textWrites===measurement.frames);
  t(`${size}字显式回底恢复跟随`,measurement.resumed&&measurement.bottomGap<=1);
}
const evidenceDir='/home/hatch/workspace/dispatch/ui-fix-shots';fs.mkdirSync(evidenceDir,{recursive:true});
fs.writeFileSync(path.join(evidenceDir,'p0-stream-metrics.json'),JSON.stringify({simulated:report.metrics,attached},null,2));
await page.screenshot({path:path.join(evidenceDir,'P0-真实长回复滚动量测.png')});
console.log('P0 attached browser metrics:',JSON.stringify(attached,null,2));
console.log(`P0 stream browser total: ${pass} pass, ${fail} fail`);
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
