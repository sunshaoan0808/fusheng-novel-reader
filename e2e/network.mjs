/* P0-2 网络注入：拦截 /chat/completions，验 5xx / 慢响应 / 离线下
 * 聊天发送的状态完整性：不重复、不静默失败、不崩、恢复后能续。 */
import { chromium, devices } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => { cond ? pass++ : fail++; console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "")}`); };
const MARK = "网络标记回复XYZ";
const sse = (text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`;

async function boot(browser) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.accept().catch(() => {}));
  await page.addInitScript(() => {
    try {
      localStorage.setItem("nd_onboarded", "1");
      localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
      localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false, worldsim: false, director: false }));
    } catch (e) {}
  });
  await page.goto(BASE);
  await page.waitForFunction(() => typeof NAV !== "undefined" && typeof startChat === "function", null, { timeout: 15000 });
  await page.evaluate(() => startChat("honglou_full", "林黛玉"));
  await page.waitForSelector("#chatlog", { timeout: 15000 });
  await page.evaluate(() => {
    window.__toasts = [];
    for (const fn of ["rpToast", "rpToastOnce"]) {
      if (typeof window[fn] === "function") {
        const orig = window[fn];
        window[fn] = function (m) { window.__toasts.push(String(m)); return orig.apply(this, arguments); };
      }
    }
  });
  return { ctx, page, errors };
}
const send = (page, text) => page.evaluate((tx) => { const inp = document.querySelector("#chat_in"); inp.value = tx; sendChat(); }, text);
const state = (page) => page.evaluate((mark) => {
  const msgs = [...document.querySelectorAll("#chatlog .msg")];
  const toast = document.querySelector("#toast, .toast");
  return {
    user: msgs.filter(m => m.classList.contains("me")).length,
    assistantWithMark: msgs.filter(m => m.textContent.includes(mark)).length,
    logText: document.querySelector("#chatlog").textContent,
    toastText: toast ? toast.textContent : "",
  };
}, MARK);

const browser = await chromium.launch();

/* 用例 A：持续 500（网关全程故障） */
console.log("case: persistent HTTP 500");
{
  const { ctx, page, errors } = await boot(browser);
  let hits = 0;
  await page.route("**/chat/completions", (route) => {
    hits++;
    return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { message: "upstream boom" } }) });
  });
  await send(page, "网络测试一");
  await page.waitForTimeout(10000);
  const s1 = await page.evaluate(() => ({
    user: [...document.querySelectorAll("#chatlog .msg")].filter(m => m.classList.contains("me")).length,
    mark: document.querySelector("#chatlog").textContent.includes("网络标记回复XYZ"),
    typing: !!document.querySelector("#typing"),
    toasts: window.__toasts || [],
    logText: document.querySelector("#chatlog").textContent,
  }));
  t("持续 500 时用户消息只出现一次", s1.user === 1, s1);
  t("持续 500 时没有假回复", !s1.mark, s1);
  t("失败后不卡在「正在输入」", !s1.typing, s1);
  /* 失败提示形态：发送管线把错误落成一条 ghost 气泡进历史（⚠️ 出错了：…），不是 toast */
  t("失败在聊天里有可见错误气泡", /⚠️|出错了|发送失败/.test(s1.logText), s1.logText.slice(-120));
  t("重试有上限（请求数 ≤6，不无限刷）", hits >= 1 && hits <= 6, hits);
  await page.unroute("**/chat/completions");
  await page.route("**/chat/completions", (route) => {
    const body = route.request().postData() || "";
    return route.fulfill({ status: 200, contentType: "text/event-stream", body: sse(body.includes("网络测试") ? MARK : "{}") });
  });
  await send(page, "网络测试二");
  await page.waitForFunction((mark) => document.querySelector("#chatlog").textContent.includes(mark), MARK, { timeout: 15000 }).catch(() => {});
  const s2 = await state(page);
  t("恢复后回复到达且只一份", s2.assistantWithMark === 1, s2);
  t("全程无未捕获异常", errors.length === 0, errors);
  await ctx.close();
}

/* 用例 B：慢响应 + 连点发送 */
console.log("case: slow response, double send");
{
  const { ctx, page, errors } = await boot(browser);
  let hits = 0;
  await page.route("**/chat/completions", async (route) => {
    hits++;
    await new Promise(r => setTimeout(r, 2500));
    const body = route.request().postData() || "";
    return route.fulfill({ status: 200, contentType: "text/event-stream", body: sse(body.includes("网络测试") ? MARK : "{}") });
  });
  await page.evaluate(() => { const inp = document.querySelector("#chat_in"); inp.value = "网络测试三"; sendChat(); sendChat(); });
  await page.waitForFunction((mark) => document.querySelector("#chatlog").textContent.includes(mark), MARK, { timeout: 20000 }).catch(() => {});
  const s = await state(page);
  t("连点不重复发送（用户消息一份）", s.user === 1, s);
  t("慢响应回复最终到达", s.assistantWithMark === 1, { hits, ...s });
  t("无未捕获异常", errors.length === 0, errors);
  await ctx.close();
}

/* 用例 C：离线发送 */
console.log("case: offline send");
{
  const { ctx, page, errors } = await boot(browser);
  await ctx.setOffline(true);
  await send(page, "网络测试四");
  await page.waitForTimeout(3500);
  const s1 = await state(page);
  t("离线时用户消息保留一份", s1.user === 1, s1);
  t("离线时没有假回复", s1.assistantWithMark === 0, s1);
  t("离线有可见错误信号", /失败|错误|重试|网络|超时|离线/.test(s1.toastText + s1.logText), { toast: s1.toastText, tail: s1.logText.slice(-80) });
  await ctx.setOffline(false);
  t("离线期未捕获异常只许 NetworkError 且 ≤ 基线 6", errors.every(x => /network error/i.test(x)) && errors.length <= 6, errors);
  await ctx.close();
}

await browser.close();
console.log(`network: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
