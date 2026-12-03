/* 浮生 · 小助手卡死看门狗 e2e: 主模型沉默卡死 → STALL 内自动切备用
 * 主模型请求故意延迟 9 秒才回；__ASST_STALL_MS 压到 3 秒。
 * 断言：备用答复在 9 秒前到达 + 出现「长时间无响应」切换提示。 */
import { chromium } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; console.log((cond ? "  ok: " : "  FAIL: ") + name); };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "slow-primary", asstModel: "slow-primary", asstBackup: "fast-backup" }));
    window.__ASST_STALL_MS = 3000;
  } catch (e) {}
});
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR:", String(e && e.message || e)));
await page.route("https://llm.test/**", async (route) => {
  let model = "";
  try { model = JSON.parse(route.request().postData() || "{}").model || ""; } catch (e) {}
  if (model === "slow-primary") await new Promise(r => setTimeout(r, 9000));
  const content = model === "fast-backup" ? "这是备用模型的答复。" : "这是主模型的迟到答复。";
  await route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] }) });
});
await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
await page.evaluate(() => openAssistant());
await page.waitForSelector("#asst_win", { timeout: 5000 });
const t0 = Date.now();
await page.fill("#asst_in", "你好，答一句就行");
await page.evaluate(() => sendAssistant());
let gotBackup = false, gotNote = false, elapsed = 0;
while (Date.now() - t0 < 8500) {
  await page.waitForTimeout(500);
  const st = await page.evaluate(() => {
    const ai = Array.from(document.querySelectorAll(".asst_msg")).map(e => e.innerText).join("\n");
    return { backup: ai.includes("备用模型的答复"), note: ai.includes("长时间无响应"), late: ai.includes("迟到答复") };
  });
  if (st.backup) { gotBackup = true; gotNote = st.note; elapsed = Date.now() - t0; if (st.late) ok("主模型迟到答复未混入", false); break; }
}
ok("卡死后切到备用并拿到答复", gotBackup);
ok("出现「长时间无响应」切换提示", gotNote);
ok("总耗时 < 8.5 秒（没等满主模型的 9 秒）", gotBackup && elapsed < 8500);
console.log("asststall: " + pass + " pass, " + fail + " fail, elapsed=" + elapsed + "ms");
await browser.close();
process.exit(fail ? 1 : 0);
