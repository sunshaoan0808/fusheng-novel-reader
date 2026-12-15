/* 小助手长任务可中断+排队输入 / 旁聊多会话 e2e（真浏览器，假 LLM）
 * 用法: E2E_BASE=http://127.0.0.1:PORT/index.html node e2e/asst-sidechat.mjs
 * 场景 A: 蒸馏长任务执行中仍可输入（排队，不丢消息），点停止能中止长任务，随后排队消息自动按序发送
 * 场景 B: 旁聊多会话——新建会话、切换会话、各自历史隔离、重载后恢复
 */
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  cond ? pass++ : fail++;
  console.log((cond ? "  ok: " : "  FAIL: ") + name + (cond || extra == null ? "" : "  ← " + extra));
};

const browser = await chromium.launch();

async function newPage(replyFor) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("nd_onboarded", "1");
      localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
      localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false, worldsim: false, director: false, apex: false, temporal: false, ppaMode: "off" }));
    } catch (e) {}
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => { errors.push(String(e && e.message || e)); console.log("PAGEERROR:", e && e.message || e); });
  await page.route("https://llm.test/**", async route => {
    let content = "好的。";
    try {
      const body = JSON.parse(route.request().postData() || "{}");
      const msgs = body.messages || [];
      const users = msgs.filter(m => m.role === "user" && !/^\[(工具结果|系统)/.test(String(m.content || "")));
      const lastUser = users.length ? String(users[users.length - 1].content || "") : "";
      content = replyFor(lastUser, msgs) || content;
    } catch (e) {}
    await route.fulfill({ status: 200, contentType: "application/json",
      body: JSON.stringify({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] }) });
  });
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => typeof startChat === "function", null, { timeout: 15000 });
  await page.evaluate(async () => {
    await RP_LAZY.ensureGroup("distill");
    await openAssistant();
  });
  await page.waitForFunction(() => typeof ASSISTANT !== "undefined" && typeof DISTILL_UI !== "undefined", null, { timeout: 15000 });
  await page.waitForSelector("#asst_win", { timeout: 5000 });
  await page.evaluate(() => ASSISTANT.clearHistory());
  return { ctx, page, errors };
}

/* ================= 场景 A: 长任务可中断 + 执行中可继续输入排队 ================= */
try {
  const { ctx, page, errors } = await newPage((lastUser) => {
    if (lastUser.includes("开始蒸馏")) return '<tool>{"name":"distill_start","args":{}}</tool>';
    if (lastUser.includes("排队")) return "收到：" + lastUser;
    return "好的。";
  });

  /* 假蒸馏入口：startDistill 开一个长任务，只有 abortRunning 才返回；并预置一个后台无关 run */
  await page.evaluate(() => {
    window.__LONG = { runs: {}, aborted: [], other: { aborted: false } };
    DISTILL_UI.runningIds = () => ["pkg_other"].concat(Object.keys(window.__LONG.runs));
    DISTILL_UI.startDistill = function () {
      return new Promise(resolve => {
        window.__LONG.runs.pkg_long = { resolve, aborted: false };
      });
    };
    DISTILL_UI.abortRunning = function (ids) {
      const list = (ids && ids.length) ? ids : Object.keys(window.__LONG.runs);
      let n = 0;
      list.forEach(id => {
        if (id === "pkg_other") return;
        const r = window.__LONG.runs[id];
        if (!r) return;
        r.aborted = true;
        window.__LONG.aborted.push(id);
        delete window.__LONG.runs[id];
        n++;
        if (r.resolve) r.resolve({ ok: false, reason: "已中止。已完成的块已保存，下次同样的书+角色+深度会从断点继续。" });
      });
      return n;
    };
  });

  await page.fill("#asst_in", "开始蒸馏");
  await page.evaluate(() => sendAssistant());
  await page.waitForSelector(".asst_confirm", { timeout: 15000 });
  ok("A 蒸馏启动前先出改动单", true);

  await page.evaluate(() => document.querySelector(".asst_confirm .btn:not(.ghost)").click());
  await page.waitForFunction(() => window.__LONG && window.__LONG.runs.pkg_long, null, { timeout: 5000 });
  await page.waitForFunction(() => {
    const b = document.getElementById("asst_stop");
    return b && b.style.display !== "none";
  }, null, { timeout: 5000 });
  ok("A 长任务执行中停止键可见", true);

  /* 执行中继续输入：应排队而不是被丢弃 */
  await page.fill("#asst_in", "下一句排队");
  await page.evaluate(() => sendAssistant());
  await page.fill("#asst_in", "排队第二条");
  await page.evaluate(() => sendAssistant());
  const qState = await page.evaluate(() => ({
    queued: document.querySelectorAll(".asst_msg.user.queued").length,
    input: document.getElementById("asst_in").value,
    text: document.getElementById("asst_msgs").textContent,
  }));
  ok("A 执行中输入不丢：两条消息都进队列", qState.queued === 2, qState.queued);
  ok("A 排队后输入框已清空", qState.input === "", qState.input);
  ok("A 不再提示「等它说完再发」", qState.text.indexOf("等它说完再发") < 0);

  /* 点停止：长任务被中止 */
  await page.click("#asst_stop");
  await page.waitForFunction(() => window.__LONG.aborted.indexOf("pkg_long") >= 0, null, { timeout: 5000 });
  ok("A 点停止后长任务被中止", await page.evaluate(() => window.__LONG.aborted.indexOf("pkg_long") >= 0));
  ok("A 后台无关任务未被误伤", await page.evaluate(() => window.__LONG.other.aborted === false && DISTILL_UI.runningIds().indexOf("pkg_other") >= 0));

  /* 停止后排队消息按顺序自动发送 */
  await page.waitForFunction(() => {
    const t = document.getElementById("asst_msgs").textContent;
    return t.indexOf("收到：下一句排队") >= 0 && t.indexOf("收到：排队第二条") >= 0;
  }, null, { timeout: 15000 });
  const order = await page.evaluate(() => {
    const msgs = [...document.querySelectorAll(".asst_msg")].map(e => e.textContent);
    return {
      i1: msgs.findIndex(x => x.includes("收到：下一句排队")),
      i2: msgs.findIndex(x => x.includes("收到：排队第二条")),
      queuedLeft: document.querySelectorAll(".asst_msg.user.queued").length,
      busy: typeof __asstBusy !== "undefined" ? __asstBusy : null,
    };
  });
  ok("A 排队消息按 FIFO 顺序自动发送", order.i1 >= 0 && order.i2 > order.i1, order);
  ok("A 队列清空且回到空闲", order.queuedLeft === 0 && order.busy === false, order);
  ok("A 无页面异常", errors.length === 0, errors.join(" | "));
  await ctx.close();
} catch (e) {
  fail++;
  console.log("  FAIL A 场景异常:", String(e && e.message || e));
}

/* ================= 场景 B: 旁聊多会话（新建/切换/隔离/重载恢复） ================= */
try {
  const { ctx, page, errors } = await newPage((lastUser) => {
    if (lastUser.includes("会话一")) return "会话一答复";
    if (lastUser.includes("旁聊")) return "旁聊答复";
    return "好的。";
  });

  await page.fill("#asst_in", "会话一的问题");
  await page.evaluate(() => sendAssistant());
  await page.waitForFunction(() => document.getElementById("asst_msgs").textContent.indexOf("会话一答复") >= 0, null, { timeout: 15000 });

  ok("B 会话栏出现", await page.evaluate(() => !!document.getElementById("asst_sessions")));
  ok("B 会话栏有新建按钮", await page.evaluate(() => !!document.querySelector("#asst_sessions .asst_sess_new")));
  const firstTitle = await page.evaluate(() => (document.querySelector("#asst_sessions .asst_sess.on") || {}).textContent || "");
  ok("B 首条消息自动成为会话标题", firstTitle.indexOf("会话一的问题") >= 0, firstTitle);

  await page.click("#asst_sessions .asst_sess_new");
  await page.waitForFunction(() => document.querySelectorAll("#asst_sessions .asst_sess:not(.asst_sess_new)").length === 2, null, { timeout: 5000 });
  const cleared = await page.evaluate(() => document.getElementById("asst_msgs").textContent);
  ok("B 新会话打开后历史清空", cleared.indexOf("会话一答复") < 0);

  await page.fill("#asst_in", "旁聊的问题");
  await page.evaluate(() => sendAssistant());
  await page.waitForFunction(() => document.getElementById("asst_msgs").textContent.indexOf("旁聊答复") >= 0, null, { timeout: 15000 });
  const sideText = await page.evaluate(() => document.getElementById("asst_msgs").textContent);
  ok("B 旁聊会话不混入旧会话内容", sideText.indexOf("旁聊答复") >= 0 && sideText.indexOf("会话一答复") < 0);

  /* 切回第一个会话 */
  await page.evaluate(() => {
    const chips = [...document.querySelectorAll("#asst_sessions .asst_sess:not(.asst_sess_new)")];
    const hit = chips.find(c => c.textContent.indexOf("会话一") >= 0);
    if (hit) hit.click();
  });
  await page.waitForFunction(() => document.getElementById("asst_msgs").textContent.indexOf("会话一答复") >= 0, null, { timeout: 5000 });
  const backText = await page.evaluate(() => document.getElementById("asst_msgs").textContent);
  ok("B 切回会话一恢复其历史且不串旁聊", backText.indexOf("会话一答复") >= 0 && backText.indexOf("旁聊的问题") < 0);

  /* 整页重载：会话列表与当前会话历史恢复 */
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => typeof startChat === "function", null, { timeout: 15000 });
  await page.evaluate(async () => { await openAssistant(); });
  await page.waitForSelector("#asst_win", { timeout: 5000 });
  await page.waitForFunction(() => typeof ASSISTANT !== "undefined", null, { timeout: 15000 });
  const afterReload = await page.evaluate(() => ({
    chips: document.querySelectorAll("#asst_sessions .asst_sess:not(.asst_sess_new)").length,
    text: document.getElementById("asst_msgs").textContent,
  }));
  ok("B 重载后会话列表仍在", afterReload.chips === 2, afterReload.chips);
  ok("B 重载后当前会话历史恢复", afterReload.text.indexOf("会话一答复") >= 0, afterReload.text.slice(0, 80));

  await page.evaluate(() => {
    const chips = [...document.querySelectorAll("#asst_sessions .asst_sess:not(.asst_sess_new)")];
    const hit = chips.find(c => c.textContent.indexOf("旁聊") >= 0);
    if (hit) hit.click();
  });
  await page.waitForFunction(() => document.getElementById("asst_msgs").textContent.indexOf("旁聊答复") >= 0, null, { timeout: 5000 });
  ok("B 重载后旁聊会话仍可切回", true);
  ok("B 无页面异常", errors.length === 0, errors.join(" | "));
  await ctx.close();
} catch (e) {
  fail++;
  console.log("  FAIL B 场景异常:", String(e && e.message || e));
}

console.log("asst-sidechat e2e: " + pass + " pass, " + fail + " fail");
await browser.close();
process.exit(fail ? 1 : 0);
