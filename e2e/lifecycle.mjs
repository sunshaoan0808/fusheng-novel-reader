/* P0-4 生命周期：重载（≈WebView 进程被回收后重开）恢复、流式中途重载、
 * 长会话渲染基线。App 没有 visibilitychange 处理器，故重点在进程级恢复。 */
import { chromium, devices } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => { cond ? pass++ : fail++; console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "")}`); };
const MARK = "生命周期回复ABC";
const sse = (text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`;

async function boot(browser, seedExtra) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.accept().catch(() => {}));
  await page.addInitScript((extra) => {
    try {
      localStorage.setItem("nd_onboarded", "1");
      localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
      localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false, worldsim: false, director: false }));
      if (extra) for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
    } catch (e) {}
  }, seedExtra || null);
  const t0 = Date.now();
  await page.goto(BASE);
  await page.waitForFunction(() => typeof NAV !== "undefined" && typeof startChat === "function", null, { timeout: 15000 });
  return { ctx, page, errors, bootMs: Date.now() - t0 };
}

const browser = await chromium.launch();

/* 用例 A：重载后数据完好 */
console.log("case: reload recovery");
{
  const seed = {
    "nd_chat_honglou_full_林黛玉": JSON.stringify([
      { role: "assistant", content: "重载前第一条", ts: 1730000000000 },
      { role: "user", content: "重载前用户话", ts: 1730000001000 },
      { role: "assistant", content: "重载前最后一条", ts: 1730000002000 },
    ]),
    "nd_saves_nd_chat_honglou_full_林黛玉": JSON.stringify([
      { id: 1730000000000, name: "重载存档", ts: 1730000000000, history: [{ role: "user", content: "x" }], parentId: null },
    ]),
  };
  const { ctx, page, errors, bootMs } = await boot(browser, seed);
  console.log(`  boot: ${bootMs}ms`);
  await page.evaluate(() => startChat("honglou_full", "林黛玉"));
  await page.waitForSelector("#chatlog .msg", { timeout: 15000 });
  await page.reload();
  await page.waitForFunction(() => typeof NAV !== "undefined" && typeof startChat === "function", null, { timeout: 15000 });
  const st = await page.evaluate(() => {
    startChat("honglou_full", "林黛玉");
    const h = getHistSafe("nd_chat_honglou_full_林黛玉");
    return { n: h.length, last: h.length ? h[h.length - 1].content : "", saves: getSaves().length, resp: getRpCfg().respTokens };
  });
  await page.waitForTimeout(400);
  t("重载后历史 3 条完好", st.n === 3 && st.last === "重载前最后一条", st);
  t("重载后存档还在", st.saves === 1, st);
  t("重载后配置可读", st.resp === 2000, st);
  t("无未捕获异常", errors.length === 0, errors);
  await ctx.close();
}

/* 用例 B：流式生成中途重载（进程被杀）→ 回来不锁死、能继续发 */
console.log("case: reload mid-stream");
{
  const { ctx, page, errors } = await boot(browser, null);
  await page.route("**/chat/completions", async (route) => {
    await new Promise(r => setTimeout(r, 4000));
    const body = route.request().postData() || "";
    return route.fulfill({ status: 200, contentType: "text/event-stream", body: sse(body.includes("生命") ? MARK : "{}") });
  });
  await page.evaluate(() => startChat("honglou_full", "林黛玉"));
  await page.waitForSelector("#chatlog", { timeout: 15000 });
  await page.evaluate(() => { const inp = document.querySelector("#chat_in"); inp.value = "生命测试一"; sendChat(); });
  await page.waitForTimeout(1200); /* 流式进行中 */
  await page.reload();
  await page.waitForFunction(() => typeof NAV !== "undefined" && typeof startChat === "function", null, { timeout: 15000 });
  const st = await page.evaluate(() => {
    startChat("honglou_full", "林黛玉");
    const h = getHistSafe("nd_chat_honglou_full_林黛玉");
    return { userKept: h.some(m => m.content === "生命测试一"), streaming: typeof STREAMING !== "undefined" ? STREAMING : "?", inputDisabled: document.querySelector("#chat_in")?.disabled };
  });
  await page.waitForTimeout(400);
  t("中途重载后用户消息保留", st.userKept, st);
  t("回来不处于流式锁死", st.streaming === false || st.streaming === "?", st);
  await page.evaluate(() => { const inp = document.querySelector("#chat_in"); inp.value = "生命测试二"; sendChat(); });
  await page.waitForFunction((mark) => document.querySelector("#chatlog").textContent.includes(mark), MARK, { timeout: 15000 }).catch(() => {});
  const got = await page.evaluate((mark) => document.querySelector("#chatlog").textContent.includes(mark), MARK);
  t("重载后仍能正常发送并收到回复", got, {});
  t("无未捕获异常", errors.length === 0, errors);
  await ctx.close();
}

/* 用例 C：长会话基线（写入 300 条 → MAX_KEEP 上限与渲染耗时） */
console.log("case: long session baseline");
{
  const { ctx, page, errors } = await boot(browser, null);
  await page.evaluate(() => {
    startChat("honglou_full", "林黛玉");
    const h = [];
    for (let i = 0; i < 300; i++) h.push({ role: i % 2 ? "user" : "assistant", content: "长会话消息 " + i + "，" + "黛玉葬花词节选，侬今葬花人笑痴，他年葬侬知是谁。".repeat(3), ts: Date.now() - (300 - i) * 1000 });
    saveHist("nd_chat_honglou_full_林黛玉", h);
    __chatRenderSig = null; renderChat();
  });
  await page.waitForSelector("#chatlog .msg", { timeout: 15000 });
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => {
    const t0 = performance.now();
    __chatRenderSig = null; renderChat();
    const renderMs = performance.now() - t0;
    const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1;
    return { renderMs: Math.round(renderMs), memMB: mem, domMsgs: document.querySelectorAll("#chatlog .msg").length };
  });
  console.log(`  baseline: renderCap=${r.renderMs}ms heap=${r.memMB}MB domMsgs=${r.domMsgs}`);
  /* saveHist 有 MAX_KEEP=80 上限（设计：更早消息丢弃并 toast 告知），
   * 写入 300 条后存储应恰为 80，DOM 全量渲染这 80 条 */
  t("写入 300 条被 MAX_KEEP 截到 80", r.domMsgs === 80, r);
  t("80 条渲染 < 4000ms（沙盒基线）", r.renderMs < 4000, r);
  t("无未捕获异常", errors.length === 0, errors);
  await ctx.close();
}

await browser.close();
console.log(`lifecycle: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
