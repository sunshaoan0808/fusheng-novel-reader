/* 浮生 · 小助手统一工具注册表 e2e 冒烟 (2026-12-15 feat/assistant-cli-all)
 * 验：① 小助手打开后 RP_TOOLREG 已加载、116 个工具都有 schema/权限/确认策略；
 *     ② 模型提危险工具（clear_chat_history）→ 红框改动单 → 第一次点变「再次确认执行」且未执行
 *        → 第二次点才执行；③ 普通写工具（set_theme）仍是一次确认；④ tools_list 可发现。
 * 用法: bash e2e/run-assttools.sh（需先起 www 服务 8901） */
import { chromium } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { cond ? pass++ : fail++; console.log((cond ? "  ok: " : "  FAIL: ") + name + (cond || extra == null ? "" : "  ← " + extra)); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
    localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false, worldsim: false, director: false }));
  } catch (e) {}
});
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", e => { errors.push(String(e && e.message || e)); console.log("PAGEERROR:", e && e.message || e); });
page.on("dialog", d => d.dismiss().catch(() => {}));

/* 脚本化模型：按最后一条用户消息决定回什么 */
await page.route("https://llm.test/**", async (route) => {
  let content = "（无脚本）";
  try {
    const body = JSON.parse(route.request().postData() || "{}");
    const msgs = body.messages || [];
    const users = msgs.filter(m => m.role === "user" && !/^\[(工具结果|系统)/.test(String(m.content || "")));
    const lastUser = users.length ? String(users[users.length - 1].content || "") : "";
    const toolRes = msgs.filter(m => /^\[工具结果/.test(String(m.content || ""))).map(m => String(m.content));
    const last = toolRes.length ? toolRes[toolRes.length - 1] : "";
    if (lastUser.includes("列工具")) content = /\[工具结果·tools_list\]/.test(last) ? "工具都在上面了。" : '<tool>{"name":"tools_list","args":{"category":"memory"}}</tool>';
    else if (lastUser.includes("清空记录")) {
      if (/\[工具结果·clear_chat_history\]/.test(last)) content = "记录已清空。";
      else if (/\[工具结果·get_chat_transcript\]/.test(last)) content = '<tool>{"name":"clear_chat_history","args":{}}</tool>';
      else content = '<tool>{"name":"get_chat_transcript","args":{}}</tool>';
    } else if (lastUser.includes("换主题")) {
      if (/\[工具结果·set_theme\]/.test(last)) content = "主题换好了。";
      else content = '<tool>{"name":"set_theme","args":{"theme":"宣纸"}}</tool>';
    }
  } catch (e) {}
  await route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] }) });
});

await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof NAV !== "undefined" && typeof startChat === "function", null, { timeout: 15000 });
/* 进聊天并灌两条记录（clear_chat_history 要在聊天里才有东西可清） */
await page.evaluate(() => {
  startChat("honglou_full", "林黛玉");
  saveHist("nd_chat_honglou_full_林黛玉", [
    { role: "assistant", content: "黛玉掩了泪痕，起身让坐。", ts: 1730000000000 },
    { role: "user", content: "妹妹可安好？", ts: 1730000000100 },
  ]);
  __chatRenderSig = null; renderChat();
});
await page.waitForSelector("#chatlog .msg", { timeout: 15000 });
await page.evaluate(() => openAssistant());
await page.waitForFunction(() => typeof RP_TOOLREG !== "undefined" && typeof ASSISTANT !== "undefined" && Object.keys(ASSISTANT._tools).length > 0, null, { timeout: 15000 });

/* ① 注册表完整性 */
const reg = await page.evaluate(() => {
  const ids = Object.keys(ASSISTANT._tools);
  const bad = ids.filter(n => { const d = RP_TOOLREG.get(n); return !d || !d.params || !d.params.properties || !Array.isArray(d.params.required) || !d.perm || !d.confirm; });
  const dangers = RP_TOOLREG.list().filter(d => d.perm === "danger").map(d => d.id);
  return { n: ids.length, bad, dangers, cats: RP_TOOLREG.categories().length, schemas: RP_TOOLREG.schemas().length };
});
ok("工具总数 116（81 旧 + 35 补齐）", reg.n === 116, reg.n);
ok("每个工具都有 schema/权限/确认策略", reg.bad.length === 0, reg.bad.join(","));
ok("分类 16 域", reg.cats === 16, reg.cats);
ok("危险名单 11 条", reg.dangers.length === 11, reg.dangers.join(","));
ok("原生 FC schema 数 = 有执行体工具数", reg.schemas === reg.n - 3, reg.schemas);
ok("原生 FC schema 带 properties", await page.evaluate(() => { const s = RP_TOOLREG.schemas().find(x => x.function.name === "hide_stage"); return s && s.function.parameters.properties.hide && s.function.parameters.required.includes("hide"); }));

/* ② 危险操作二次确认 */
await page.fill("#asst_in", "帮我清空记录");
await page.evaluate(() => sendAssistant());
await page.waitForSelector(".asst_confirm.danger", { timeout: 15000 }).catch(async (e) => { console.log("MSGS:", await page.evaluate(() => document.getElementById("asst_msgs").textContent)); throw e; });
ok("危险工具出红框改动单", true);
const cardTxt = await page.evaluate(() => document.querySelector(".asst_confirm.danger").textContent);
ok("改动单标「危险操作」并说明不可撤销", /危险操作/.test(cardTxt) && /不可自动撤销/.test(cardTxt));
ok("首按钮是「执行…」", await page.evaluate(() => document.querySelector(".asst_confirm.danger .btn").textContent.trim() === "执行…"));
const before = await page.evaluate(() => JSON.parse(localStorage.getItem("nd_chat_honglou_full_林黛玉") || "null"));
ok("确认前聊天记录还在", Array.isArray(before) && before.length === 2);
await page.evaluate(() => document.querySelector(".asst_confirm.danger .btn").click());
await page.waitForFunction(() => document.querySelector(".asst_confirm.danger .btn").textContent.includes("再次确认执行"), null, { timeout: 5000 });
const mid = await page.evaluate(() => JSON.parse(localStorage.getItem("nd_chat_honglou_full_林黛玉") || "null"));
ok("第一次点：按钮变「再次确认执行」且未执行", Array.isArray(mid) && mid.length === 2);
ok("第一次点：没有触发模型汇报轮（无执行留痕）", await page.evaluate(() => !document.querySelector(".asst_tool:last-child") || !/已执行/.test(document.querySelector(".asst_tool:last-child").textContent)));
await page.evaluate(() => document.querySelector(".asst_confirm.danger .btn").click());
await page.waitForFunction(() => { const h = localStorage.getItem("nd_chat_honglou_full_林黛玉"); return !h || JSON.parse(h).length === 0; }, null, { timeout: 15000 }).catch(() => {});
await page.waitForFunction(() => /记录已清空|已清空/.test(document.getElementById("asst_msgs").textContent), null, { timeout: 15000 }).catch(() => {});
const after = await page.evaluate(() => JSON.parse(localStorage.getItem("nd_chat_honglou_full_林黛玉") || "[]"));
ok("第二次点：聊天记录已清空", after.length === 0, after.length);
ok("执行后出现撤销/结果留痕", await page.evaluate(() => /clear_chat_history/.test(document.getElementById("asst_msgs").textContent)));

/* ③ 普通写操作一次确认 */
const theme0 = await page.evaluate(() => localStorage.getItem("nd_theme_v1"));
await page.fill("#asst_in", "帮我换主题");
await page.evaluate(() => sendAssistant());
await page.waitForSelector(".asst_confirm:not(.danger)", { timeout: 15000 });
ok("普通写工具改动单非红框、按钮「执行」", await page.evaluate(() => document.querySelector(".asst_confirm:not(.danger) .btn").textContent.trim() === "执行"));
await page.evaluate(() => document.querySelector(".asst_confirm:not(.danger) .btn").click());
await page.waitForFunction((t0) => { const v = localStorage.getItem("nd_theme_v1"); return v && v !== t0; }, theme0, { timeout: 15000 }).catch(() => {});
ok("一次点击即执行（主题落盘）", await page.evaluate((t0) => { const v = localStorage.getItem("nd_theme_v1"); return v && v !== t0; }, theme0));
await page.waitForFunction(() => /主题换好了/.test(document.getElementById("asst_msgs").textContent), null, { timeout: 15000 }).catch(() => {});

/* ④ 可发现性 */
await page.fill("#asst_in", "列工具");
await page.evaluate(() => sendAssistant());
await page.waitForFunction(() => /🔧 tools_list/.test(document.getElementById("asst_msgs").textContent) && /工具都在上面了/.test(document.getElementById("asst_msgs").textContent), null, { timeout: 15000 });
ok("模型用 tools_list 列目录并汇报", true);
ok("tools_list 结果进对话（含 memory_add_fact，按域过滤）", await page.evaluate(() => {
  const r = ASSISTANT.getHistory().filter(m => /^\[工具结果·tools_list\]/.test(m.content)).map(m => m.content).pop() || "";
  return (/memory_add_fact/.test(r) && !/study_status/.test(r) && /共 \d+ 个工具/.test(r));
}));

ok("无页面错误", errors.length === 0, errors.join(" | "));
console.log(fail ? ("ASSTTOOLS FAIL x" + fail) : "ASSTTOOLS ALL PASS (" + pass + ")");
await browser.close();
process.exit(fail ? 1 : 0);
