/* 浮生 · 场景生图自动化 e2e 冒烟（2026-12-15，真浏览器假 LLM/假生图源）
 * 覆盖：设置页入口可见 + 保存持久化；正文落定自动生图（不手动点）→ 生成中占位 +
 * 失败静默重试 → 图挂到场景卡落盘；生成期间输入框可用不阻塞；关闭开关后不再自动生成。 */
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8931/index.html";
const REPLY = "黛玉轻轻点了点头。⟦地点=潇湘馆⟧⟦在场=林黛玉⟧⟦+10分钟⟧";
const SSE = "data: " + JSON.stringify({ choices: [{ delta: { content: REPLY }, finish_reason: null }] }) + "\n\n"
  + "data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] }) + "\n\n"
  + "data: [DONE]\n\n";
const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=";
const PNG = Buffer.from(PNG_B64, "base64");

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  cond ? pass++ : fail++;
  console.log((cond ? "  ok: " : "  FAIL: ") + name + (cond ? "" : (extra !== undefined ? " " + JSON.stringify(extra) : "")));
};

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
let imgHits = 0;
await page.route("https://llm.test/**", async (route) => {
  const req = route.request();
  if (req.method() === "POST") {
    let body = {};
    try { body = JSON.parse(req.postData() || "{}"); } catch (e) {}
    if (body && body.stream) {
      return route.fulfill({ status: 200, contentType: "text/event-stream", body: SSE });
    }
    return route.fulfill({ status: 200, contentType: "application/json",
      body: JSON.stringify({ choices: [{ message: { content: "A quiet courtyard at dusk, a woman in white, cinematic illustration, no text" } }] }) });
  }
  return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
});
await page.route("https://image.pollinations.ai/**", async (route) => {
  imgHits++;
  if (imgHits === 1) {
    /* 第一次故意失败：验证自动配图静默重试（不弹错、占位保留直到重试成功） */
    await route.fulfill({ status: 503, contentType: "text/plain", body: "busy" });
    return;
  }
  await new Promise((r) => setTimeout(r, 500));
  await route.fulfill({ status: 200, contentType: "image/png", body: PNG });
});

await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });

/* 1) 设置页入口可见 + 频率控制保存持久化 */
await page.evaluate(() => setNav("settings"));
await page.waitForSelector("#r_sceneauto", { timeout: 10000 });
ok("设置页可见场景自动配图开关", await page.locator("#r_sceneauto").isVisible());
ok("设置页可见频率选择（每幕/每N轮）", await page.locator("#r_sceneautomode").isVisible());
const modes = await page.locator("#r_sceneautomode option").evaluateAll((els) => els.map((e) => e.value));
ok("频率选项含每幕 scene / 每N轮 turns", modes.includes("scene") && modes.includes("turns"), modes);
ok("设置页可见每 N 轮输入", await page.locator("#r_sceneautoevery").isVisible());
ok("开关默认开启", await page.locator("#r_sceneauto").isChecked());
await page.locator("#r_sceneautomode").selectOption("turns");
await page.locator("#r_sceneautoevery").fill("2");
await page.locator("#btn_save_rp_base").click();
await page.waitForTimeout(250);
const savedCfg = await page.evaluate(() => getRpCfg());
ok("频率设置保存到 RP 配置", savedCfg.sceneAuto === true && savedCfg.sceneAutoMode === "turns" && savedCfg.sceneAutoEvery === 2, savedCfg);
await page.locator("#r_sceneautomode").selectOption("scene");
await page.locator("#r_sceneautoevery").fill("3");
await page.locator("#btn_save_rp_base").click();
await page.waitForTimeout(250);

/* 2) 进入聊天并发送一轮：正文落定即自动生图 */
await page.evaluate(() => chatWith("honglou_full", "林黛玉"));
await page.waitForFunction(() => !!document.getElementById("chatlog") || !!document.querySelector("#opensheet.on .opitem"), null, { timeout: 20000 });
const op = page.locator("#opensheet.on .opitem").first();
if (await op.count()) await op.tap();
await page.waitForSelector("#chatlog", { timeout: 20000 });
ok("进入黛玉单聊", true);

await page.evaluate(() => window.sendChatText("你好。"));
await page.waitForSelector(".sct-pending", { timeout: 6000 });
ok("生成中出现占位「场景配图中…」", (await page.locator(".sct-pending").innerText()).includes("场景配图中"));
const inputUsable = await page.evaluate(() => {
  const i = document.getElementById("chat_in");
  return !!i && !i.disabled && window.__isStreaming() === false;
});
ok("生成期间输入框可用（不阻塞输入）", inputUsable);
await page.locator("#chat_in").fill("继续");
ok("生成期间可正常输入文字", (await page.locator("#chat_in").inputValue()) === "继续");
await page.locator("#chat_in").fill("");

await page.waitForFunction(() => {
  const img = document.querySelector(".scenetpl .sct-img");
  return img && /^https:\/\/image\.pollinations\.ai\//.test(img.src);
}, null, { timeout: 15000 });
ok("首次生图失败后静默重试成功并挂图", imgHits >= 2, imgHits);
ok("图到位后占位消失", (await page.locator(".sct-pending").count()) === 0);
const persisted = await page.evaluate(() => {
  const h = getHistSafe(chatHistKey());
  const m = h[h.length - 1];
  return !!(m && m.scene && typeof m.scene.img === "string" && /^https:\/\/image\.pollinations\.ai\//.test(m.scene.img));
});
ok("配图已写入历史场景卡（落盘）", persisted);

/* 3) 设置页关闭开关后：下一轮不再自动生成、无占位 */
await page.evaluate(() => setNav("settings"));
await page.waitForSelector("#r_sceneauto", { timeout: 10000 });
await page.locator("#r_sceneauto").uncheck();
await page.locator("#btn_save_rp_base").click();
await page.waitForTimeout(250);
ok("关闭开关已保存", await page.evaluate(() => getRpCfg().sceneAuto === false));
await page.evaluate(() => showChat());
await page.waitForSelector("#chatlog", { timeout: 10000 });
const beforeImgs = await page.locator(".scenetpl .sct-img").count();
await page.evaluate(() => window.sendChatText("再来一句。"));
await page.waitForTimeout(800);
ok("关闭后不出现生成中占位", (await page.locator(".sct-pending").count()) === 0);
const lastNoAuto = await page.evaluate(() => {
  const h = getHistSafe(chatHistKey());
  const m = h[h.length - 1];
  return !!(m && m.role === "assistant" && m.scene && m.scene.place && !m.scene.img && !m.scene.autoTried);
});
ok("关闭后新回复的场景卡不触发自动生图", lastNoAuto);
ok("关闭后场景卡图片数不变", (await page.locator(".scenetpl .sct-img").count()) === beforeImgs);

ok("无未捕获页面错误", pageErrors.length === 0, pageErrors.slice(0, 3));
await browser.close();
console.log("\nsceneauto e2e: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
