/* 浮生 · 小助手能力补缺 e2e (2026-12-04, 真浏览器 + 脚本化假 LLM):
 * 链1: 助手改自建世界书条目 (改动单 diff → 执行 → getLore 落盘 → 撤销还原)
 * 链2: 助手删自建世界书条目 (改动单 → 执行 → 撤销还原)
 * 链3: 助手给原著卡林冲改 ooc_redline (改动单 → 覆盖层落盘 → findCard 生效
 *      → 原著数据零污染 → 卡面「本地已改」痕迹 → 聊天系统提示真带新红线)
 * 链4: 蒸馏条目改/删被如实拒绝且不泄内容 */
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const SSE = "data: " + JSON.stringify({ choices: [{ delta: { content: "林冲点了点头。" }, finish_reason: null }] }) + "\n\n"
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
page.on("pageerror", (e) => console.log("PAGEERROR:", String(e && e.message || e)));
const bodies = [];
await page.route("https://llm.test/**", async (route) => {
  const req = route.request();
  let body = {};
  try { body = JSON.parse(req.postData() || "{}"); } catch (e) {}
  if (req.method() === "POST") bodies.push(body);
  if (body.stream) {
    await route.fulfill({ status: 200, contentType: "text/event-stream", body: SSE });
    return;
  }
  const msgs = body.messages || [];
  const users = msgs.filter(m => m.role === "user" && !String(m.content || "").startsWith("[工具结果"));
  const lastUser = users.length ? String(users[users.length - 1].content || "") : "";
  const ui = msgs.indexOf(users[users.length - 1]);
  const tail = msgs.slice(ui).map(m => String(m.content || "")).join("\n");
  let content = "好的。";
  if (lastUser.includes("改槐下条目")) {
    if (tail.includes("[工具结果·edit_lorebook_entry]")) content = "改好了，槐下旧规的新内容生效了。";
    else if (tail.includes("[工具结果·search_worldbook]")) content = '<tool>{"name":"edit_lorebook_entry","args":{"entry":"槐下旧规","content":"槐树下不许点灯 REV1"}}</tool>';
    else content = '<tool>{"name":"search_worldbook","args":{"keyword":"槐下"}}</tool>';
  } else if (lastUser.includes("删掉槐下条目")) {
    if (tail.includes("[工具结果·delete_lorebook_entry]")) content = "删好了。";
    else if (tail.includes("[工具结果·search_worldbook]")) content = '<tool>{"name":"delete_lorebook_entry","args":{"entry":"槐下旧规"}}</tool>';
    else content = '<tool>{"name":"search_worldbook","args":{"keyword":"槐下"}}</tool>';
  } else if (lastUser.includes("给林冲补红线")) {
    if (tail.includes("[工具结果·edit_card_field]")) content = "红线补好了，林冲的言行会按新红线走。";
    else if (tail.includes("[工具结果·get_character]")) content = '<tool>{"name":"edit_card_field","args":{"name":"林冲","field":"ooc_redline","value":"绝不向高俅低头求饶 REVLINE；绝不滥杀无辜"}}</tool>';
    else content = '<tool>{"name":"get_character","args":{"name":"林冲"}}</tool>';
  }
  await route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] }) });
});

await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
await page.evaluate(() => showTraverse());
await page.waitForFunction(() => window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs.shuihu_full, null, { timeout: 30000 });

/* 进林冲单聊 (助手 ctx 需要 runId+charName) */
await page.evaluate(() => chatWith("shuihu_full", "林冲"));
await page.waitForFunction(() => !!document.getElementById("chatlog") || !!document.querySelector("#opensheet.on .opitem"), null, { timeout: 20000 });
const op = page.locator("#opensheet.on .opitem").first();
if (await op.count()) await op.tap();
await page.waitForSelector("#chatlog", { timeout: 20000 });
ok("进入林冲单聊", true);

/* 种两条自建世界书 (与世界书页手动新建同一存储: nd_lore_<runId>) */
await page.evaluate(() => {
  localStorage.setItem("nd_lore_shuihu_full", JSON.stringify([
    {title: "槐下旧规", keys: ["槐下"], content: "槐树下不许大声说话"},
    {title: "井边杂记", keys: ["井边"], content: "井边杂记内容"},
  ]));
});
const seeded = await page.evaluate(() => getLore("shuihu_full", "林冲").length);
ok("自建条目种子落盘", seeded === 2);

await page.evaluate(() => openAssistant());
await page.waitForSelector("#asst_win", { timeout: 5000 });
const loreOf = () => page.evaluate(() => getLore("shuihu_full", "林冲"));
const clickExec = () => page.evaluate(() => {
  const bs = [...document.querySelectorAll(".asst_confirm .btn")];
  const b = bs.find(x => x.textContent === "执行") || document.querySelector(".asst_confirm .btn:not(.ghost)");
  b.click();
});

/* ---------- 链1: 改自建条目 ---------- */
await page.fill("#asst_in", "帮我改槐下条目的内容");
await page.evaluate(() => sendAssistant());
await page.waitForSelector(".asst_confirm", { timeout: 15000 });
const card1 = await page.evaluate(() => document.querySelector(".asst_confirm").textContent);
ok("链1 改动单出现", card1.includes("槐下旧规"));
ok("链1 diff 带新内容", card1.includes("不许点灯"));
ok("链1 未执行前未落盘", (await loreOf())[0].content === "槐树下不许大声说话");
await clickExec();
await page.waitForFunction(() => getLore("shuihu_full", "林冲")[0].content.includes("REV1"), null, { timeout: 15000 });
ok("链1 执行后落盘 (同一 getLore 路径)", true);
await page.evaluate(() => ASSISTANT.undoLast());
const afterUndo1 = await loreOf();
ok("链1 撤销还原", afterUndo1[0].content === "槐树下不许大声说话" && afterUndo1.length === 2);

/* ---------- 链2: 删自建条目 ---------- */
await page.fill("#asst_in", "帮我删掉槐下条目");
await page.evaluate(() => sendAssistant());
await page.waitForSelector(".asst_confirm", { timeout: 15000 });
const card2 = await page.evaluate(() => document.querySelector(".asst_confirm").textContent);
ok("链2 删除改动单出现", card2.includes("槐下旧规"));
await clickExec();
await page.waitForFunction(() => getLore("shuihu_full", "林冲").length === 1, null, { timeout: 15000 });
ok("链2 执行后条目已删", (await loreOf())[0].title === "井边杂记");
await page.evaluate(() => ASSISTANT.undoLast());
ok("链2 撤销恢复被删条目", (await loreOf()).length === 2);

/* ---------- 链3: 原著卡改 ooc_redline ---------- */
const origRedline = await page.evaluate(() => {
  const c = window.__DATA__.rp_cards.shuihu_full.find(x => x.name === "林冲");
  return c.fields.ooc_redline;
});
ok("链3 林冲原著红线存在 (旧值可辨识)", origRedline.includes("主动谄媚权贵"));
await page.fill("#asst_in", "给林冲补红线");
await page.evaluate(() => sendAssistant());
await page.waitForSelector(".asst_confirm", { timeout: 15000 });
const card3 = await page.evaluate(() => document.querySelector(".asst_confirm").textContent);
ok("链3 改动单出现且带新红线", card3.includes("REVLINE"));
ok("链3 未执行前覆盖层为空", await page.evaluate(() => !localStorage.getItem("nd_card_override_shuihu_full")));
await clickExec();
await page.waitForFunction(() => (localStorage.getItem("nd_card_override_shuihu_full") || "").includes("REVLINE"), null, { timeout: 15000 });
ok("链3 覆盖层落盘", true);
const eff = await page.evaluate(() => RP.findCard("shuihu_full", "林冲").fields.ooc_redline);
ok("链3 findCard 读到新红线 (消费)", eff.includes("绝不向高俅低头求饶"));
const rawAfter = await page.evaluate(() => window.__DATA__.rp_cards.shuihu_full.find(x => x.name === "林冲").fields.ooc_redline);
ok("链3 原著数据零污染", rawAfter === origRedline);
await page.evaluate(() => closeAssistant());

/* ---------- 链3b: 卡面「本地已改」痕迹 + 世界书页可见 (第二页, 同 context 共享存储) ---------- */
const page2 = await ctx.newPage();
page2.on("pageerror", (e) => console.log("PAGEERROR2:", String(e && e.message || e)));
await page2.goto(BASE, { waitUntil: "load" });
await page2.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view"), null, { timeout: 15000 });
await page2.evaluate(() => showTraverse());
await page2.waitForFunction(() => window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs.shuihu_full, null, { timeout: 30000 });
await page2.evaluate(() => charDetail("shuihu_full", "林冲"));
await page2.waitForFunction(() => document.getElementById("view").textContent.includes("本地已改"), null, { timeout: 15000 });
const detailTxt = await page2.evaluate(() => document.getElementById("view").textContent);
ok("链3b 卡面有「本地已改」痕迹", detailTxt.includes("本地已改") && detailTxt.includes("绝不做的事"));
await page2.evaluate(() => loreEditor("shuihu_full"));
await page2.waitForFunction(() => document.getElementById("view").textContent.includes("槐下旧规"), null, { timeout: 15000 });
ok("链3b 世界书页可见自建条目", true);
await page2.close();

/* ---------- 链3c: 聊天系统提示真带新红线 (消费终点) ---------- */
const before = bodies.length;
await page.evaluate(() => window.sendChatText("教头，今日可好？"));
await page.waitForFunction(() => document.getElementById("chatlog") && document.getElementById("chatlog").textContent.includes("林冲点了点头"), null, { timeout: 20000 }).catch(() => {});
const streamBodies = bodies.slice(before).filter(b => b.stream);
ok("链3c 聊天请求已发出", streamBodies.length >= 1);
const sys = streamBodies.length ? String((streamBodies[streamBodies.length - 1].messages || [])[0]?.content || "") : "";
ok("链3c 系统提示带新红线", sys.includes("绝不向高俅低头求饶"));
ok("链3c 系统提示不带旧红线独有句", !sys.includes("主动谄媚权贵"));

/* ---------- 链4: 蒸馏条目改/删拒绝且不泄内容 ---------- */
const refusal = await page.evaluate(() => {
  const run = window.__DATA__.runs.shuihu_full;
  const e0 = (run.worldbook || [])[0];
  const actx = {runId: "shuihu_full", charName: "林冲"};
  const m1 = ASSISTANT._tools.edit_lorebook_entry.run({entry: e0.title, content: "篡改"}, actx);
  const m2 = ASSISTANT._tools.delete_lorebook_entry.run({entry: e0.title}, actx);
  const rule0 = ((e0.rules || [])[0] || "").slice(0, 12);
  return {m1, m2, leak: rule0 && (m1.includes(rule0) || m2.includes(rule0)),
    loreN: getLore("shuihu_full", "林冲").length, title: e0.title};
});
ok("链4 蒸馏条目改被拒", /蒸馏条目/.test(refusal.m1) && /改不了/.test(refusal.m1));
ok("链4 蒸馏条目删被拒", /蒸馏条目/.test(refusal.m2) && /删不了/.test(refusal.m2));
ok("链4 拒绝话术不泄条目内容", !refusal.leak);
ok("链4 拒绝后自建表未动", refusal.loreN === 2);

console.log(fail ? ("ASSTCARDLORE E2E FAIL x" + fail) : "ASSTCARDLORE E2E ALL PASS (" + pass + ")");
await browser.close();
process.exit(fail ? 1 : 0);
