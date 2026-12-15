/* 群聊主持首版冒烟：手动点名一人、一次输入幂等、停止无迟到提交、恢复不自动发言。 */
import { chromium, devices } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) { pass++; console.log("  ok:", name); }
  else { fail++; console.log("  FAIL:", name, extra === undefined ? "" : JSON.stringify(extra).slice(0, 400)); }
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", e => errors.push(e.message));
await page.addInitScript(() => {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
  localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false, worldsim: false, director: false, ttsAuto: false }));
});

await page.route("https://llm.test/**", async route => {
  let body = {};
  try { body = JSON.parse(route.request().postData() || "{}"); } catch (e) {}
  const messages = body.messages || [];
  const all = messages.map(m => typeof m.content === "string" ? m.content : JSON.stringify(m.content)).join("\n");
  if (all.includes("慢请求")) {
    await new Promise(resolve => setTimeout(resolve, 1600));
    if (!route.request().isNavigationRequest()) await route.abort().catch(() => {});
    return;
  }
  const speaker = all.includes("贾宝玉") ? "贾宝玉" : "林黛玉";
  const reply = speaker + "收到主持安排。";
  const sse = `data: ${JSON.stringify({ choices: [{ delta: { content: reply }, finish_reason: null }] })}\n\n`
    + `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`
    + "data: [DONE]\n\n";
  await route.fulfill({ status: 200, contentType: "text/event-stream", body: sse });
});

await page.goto(BASE);
await page.waitForFunction(() => typeof setNav === "function" && typeof sendChatText === "function", null, { timeout: 15000 });
await page.evaluate(() => {
  CHAT = { mode: "group", runId: "honglou_full", name: null, members: ["贾宝玉", "林黛玉"], forcedSpeaker: null, hostEnabled: true };
  const k = chatHistKey();
  saveHist(k, []);
  localStorage.removeItem(RP_GROUP_HOST.keyFor(k));
  setNav("chat");
  RP_GROUP_HOST.ensure(k, CHAT.runId, CHAT.members);
  RP_GROUP_HOST.setNext(k, CHAT.runId, CHAT.members, "贾宝玉");
});
await page.waitForSelector("#chatlog", { timeout: 15000 });
await page.waitForTimeout(250);

const first = await page.evaluate(async () => {
  const k = chatHistKey();
  window.__chatSendMeta = { eventId: "evt-once" };
  const p = sendChatText("先听宝玉说");
  await p;
  const h = getHist(k);
  return { h, state: RP_GROUP_HOST.read(k) };
});
t("点名后只生成一位角色", first.h.filter(m => m.role === "assistant").length === 1 && first.h.at(-1).speaker === "贾宝玉", first.h);
t("一次输入只落一条用户消息", first.h.filter(m => m.role === "user").length === 1, first.h);

const duplicate = await page.evaluate(async () => {
  const k = chatHistKey();
  const before = getHist(k).length;
  window.__chatSendMeta = { eventId: "evt-once" };
  const r = await sendChatText("重复提交");
  return { before, after: getHist(k).length, duplicate: !!r.duplicate, result: r };
});
t("重复 eventId 不再生成或写历史", duplicate.duplicate && duplicate.before === duplicate.after, duplicate);

await page.evaluate(() => {
  RP_GROUP_HOST.setNext(chatHistKey(), CHAT.runId, CHAT.members, "林黛玉");
});
const stopBefore = await page.evaluate(() => {
  const h = getHist(chatHistKey());
  return { length: h.length, assistants: h.filter(m => m.role === "assistant").length };
});
await page.evaluate(() => { window.__chatSendMeta = { eventId: "evt-stop" }; sendChatText("慢请求"); });
await page.waitForTimeout(100);
await page.evaluate(() => stopGroupHost());
await page.waitForTimeout(1900);
const stopped = await page.evaluate(() => ({
  h: getHist(chatHistKey()), state: RP_GROUP_HOST.read(chatHistKey()),
}));
t("停止后旧任务不追加迟到角色消息", stopped.h.filter(m => m.role === "assistant").length === stopBefore.assistants
  && stopped.h.length === stopBefore.length + 1
  && stopped.h.at(-1).role === "user", { stopBefore, ...stopped });
t("停止状态持久化为 PAUSED", stopped.state.scheduler.phase === "PAUSED", stopped.state);

const resumed = await page.evaluate(() => {
  resumeGroupHost();
  return RP_GROUP_HOST.read(chatHistKey());
});
await page.waitForTimeout(350);
const afterResume = await page.evaluate(() => ({ h: getHist(chatHistKey()), state: RP_GROUP_HOST.read(chatHistKey()) }));
t("恢复只回到 READY，不自动发言", resumed.scheduler.phase === "READY" && afterResume.h.length === stopped.h.length && afterResume.state.scheduler.currentOpId === null, afterResume);

t("e2e 页面无未捕获异常", errors.length === 0, errors.slice(0, 3));
await ctx.close();
await browser.close();
console.log(`group-host: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
