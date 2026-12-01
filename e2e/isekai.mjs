/* 浮生 · 穿越 P2 e2e: 异世界全流程 (真浏览器, 假 LLM)
 * 选角(林黛玉) → 选目标世界(水浒传, 应为已接入) → 融合(异乡人) → 开局 →
 * 发言断言: 请求带异世界段 + 水浒传, 且不再有「不要编造目标世界」约束
 * (2026-12-01 整改: 世界清单从书架派生, 水浒数据落地即 ready)。 */
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const SSE = "data: " + JSON.stringify({ choices: [{ delta: { content: "江湖风起，梁山泊就在前方。" }, finish_reason: null }] }) + "\n\n"
  + "data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] }) + "\n\n"
  + "data: [DONE]\n\n";

let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; console.log((cond ? "  ok: " : "  FAIL: ") + name); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
  } catch (e) {}
});
const page = await ctx.newPage();
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e && e.message || e)));
const bodies = [];
await page.route("https://llm.test/**", async (route) => {
  const req = route.request();
  if (req.method() === "POST") { try { bodies.push(req.postData() || ""); } catch (e) {} }
  await route.fulfill({ status: 200, contentType: "text/event-stream", body: SSE });
});

await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });

/* 进穿越页 (guardAllRuns 拉全量 run 数据) → 异世界选角 */
await page.evaluate(() => showTraverse());
await page.waitForFunction(() => document.getElementById("view").textContent.includes("异世界穿越"), null, { timeout: 20000 });
await page.evaluate(() => isekaiPickSrc());
await page.waitForFunction(() => document.body.textContent.includes("选择穿越的角色"), null, { timeout: 15000 });
const srcBtn = page.locator("button.charcard", { hasText: "林黛玉" }).first();
ok("选角页有林黛玉", (await srcBtn.count()) > 0);
await srcBtn.tap();

/* 目标世界清单: 派生口径断言 */
await page.waitForFunction(() => document.body.textContent.includes("选择目标世界"), null, { timeout: 15000 });
const dstText = await page.evaluate(() => document.getElementById("view").textContent);
ok("水浒传在目标清单且已接入", dstText.includes("水浒传") && dstText.includes("已接入"));
ok("水浒不再是数据待接入", !/水浒传[\\s\\S]{0,40}数据待接入/.test(dstText));
ok("清安录也在目标清单(派生)", dstText.includes("清安录"));
ok("旧梦怪诞也在目标清单(派生)", dstText.includes("旧梦怪诞"));
const dstCard = page.locator(".card--tap", { hasText: "水浒传" }).first();
await dstCard.tap();

/* 融合页 → 开始穿越 */
await page.waitForFunction(() => document.body.textContent.includes("选择融合方式"), null, { timeout: 15000 });
await page.locator("button.btn", { hasText: "开始穿越" }).first().tap();
await page.waitForSelector("#chatlog", { timeout: 20000 });
const sess = await page.evaluate(() => {
  const keys = Object.keys(localStorage).filter(k => k.startsWith("nd_trav_") && !k.includes("state") && !k.includes("hist"));
  for (const k of keys) { try { const s = JSON.parse(localStorage.getItem(k)); if (s && s.mode === "isekai") return s; } catch (e) {} }
  return null;
});
ok("异世界会话已建", !!sess);
ok("会话指向水浒 run", !!sess && sess.worldId === "shuihu_full" && sess.worldKind === "book");
ok("融合为异乡人", !!sess && sess.fusion === "outsider");

/* 发言: 请求断言 */
const before = bodies.length;
await page.evaluate(() => window.sendChatText("这里是什么地方？"));
await page.waitForFunction(() => {
  const log = document.getElementById("chatlog");
  return log && log.textContent.includes("梁山泊");
}, null, { timeout: 25000 }).catch(() => {});
await page.waitForTimeout(300);
const sent = bodies.slice(before).join("\n");
ok("请求带异世界穿越段", sent.includes("「异世界穿越」"));
ok("请求带目标《水浒传》", sent.includes("《水浒传》"));
ok("请求不再有不要编造约束", !sent.includes("不要编造目标世界"));
ok("无未捕获页面错误", pageErrors.length === 0);
if (pageErrors.length) console.log("pageerrors:", pageErrors.slice(0, 3).join(" | "));
await browser.close();
console.log("\nisekai e2e: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
