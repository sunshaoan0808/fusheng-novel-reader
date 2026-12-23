/* 配角调度默认开 e2e（2026-12-13）：真浏览器 + 真群聊发送管线。
 *
 * 用户拍板 npcCast 改默认开后，验证三件事：
 *  1. 老配置里没有 npcCast 键时，启动后 getRpCfg() 读到的就是开（不需要手动勾）；
 *  2. 剧情线导演（真实 RP_DIRECTOR 调用）点名 cast 配角后，该配角真的被写进
 *     本轮扮演 prompt，并按约定在正文里出场（【NPC 名字】段）；
 *  3. 注入给主演的配角卡内容来自蒸馏群像（brief/voice/traits/redline/lines），
 *     不是只有名字。
 *
 * 驱动方式：加载真实 App，种一个蒸馏剧本包（重点角色 + cast 配角），把 CHAT
 * 切到群聊后走 sendChatText() 的真实发送链路；LLM 请求全部拦截：
 *  - system prompt 含「可调度配角名单」的是导演调用，返回点名 JSON；
 *  - system prompt 含「【本轮出场的配角（NPC）】」的是主演调用，返回带
 *    【NPC 秦五】段的正文；
 *  - 其余后台调用（记忆/任务等）返回空 JSON，不影响断言。
 */
import { chromium, devices } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) { pass++; console.log("  ok:", name); }
  else { fail++; console.log("  FAIL:", name, extra === undefined ? "" : JSON.stringify(extra).slice(0, 400)); }
};

const CAST = {
  name: "秦五",
  brief: "城南货行的老账房，管着沈家三条货船",
  voice: "低声快语，报事先报坏消息",
  traits: "谨慎、记性极好",
  redline: "不可提少东家旧事",
  lines: ["老爷，账不对。", "这批货，怕是保不住了。"],
};
const NPC_REPLY = "沈砚秋接过密信，指尖在封蜡上停了停。\n【NPC 秦五】老爷，城南的货船今早沉了两条。\n沈砚秋没有立刻说话，只把密信折好收进袖中。";
const DIRECTOR_REPLY = JSON.stringify({
  pacing: "escalate", beat: "账房秦五匆匆送来沉船的消息",
  npc: [{ name: "秦五", intent: "递上密信并报沉船" }], delayed: null, ban: [],
});

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 390, height: 844 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", e => errors.push(e.message));
const prompts = [];
let directorCalls = 0, actorCalls = 0;

await page.addInitScript(() => {
  try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
    /* 关键：老配置里故意不写 npcCast，验证新默认开。 */
    localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({
      directorTier: "full", typewriter: false, worldsim: false,
      leanmem: false, apex: false, ttsAuto: false, optCards: false,
    }));
  } catch (e) {}
});

await page.route("https://llm.test/**", async route => {
  const req = route.request();
  let body = {};
  try { body = JSON.parse(req.postData() || "{}"); } catch (e) {}
  const all = (body.messages || []).map(m => typeof m.content === "string" ? m.content : JSON.stringify(m.content)).join("\n");
  prompts.push({ stream: !!body.stream, text: all });
  if (all.indexOf("可调度配角名单") >= 0) {
    directorCalls++;
    await route.fulfill({ status: 200, contentType: "application/json",
      body: JSON.stringify({ choices: [{ message: { role: "assistant", content: DIRECTOR_REPLY }, finish_reason: "stop" }] }) });
    return;
  }
  if (all.indexOf("【本轮出场的配角（NPC）】") >= 0) {
    actorCalls++;
    const sse = `data: ${JSON.stringify({ choices: [{ delta: { content: NPC_REPLY }, finish_reason: null }] })}\n\n` +
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`;
    await route.fulfill({ status: 200, contentType: "text/event-stream", body: sse });
    return;
  }
  if (body.stream) {
    await route.fulfill({ status: 200, contentType: "text/event-stream", body: "data: [DONE]\n\n" });
  } else {
    await route.fulfill({ status: 200, contentType: "application/json",
      body: JSON.stringify({ choices: [{ message: { role: "assistant", content: "{}" }, finish_reason: "stop" }] }) });
  }
});

await page.goto(BASE);
await page.waitForFunction(() => typeof setNav === "function" && typeof getRpCfg === "function", null, { timeout: 15000 });
const booted = await page.evaluate(() => ({
  npcCast: getRpCfg().npcCast,
  raw: JSON.parse(localStorage.getItem("nd_rp_cfg_v1") || "{}"),
}));
t("老配置没有 npcCast 键：启动即默认开", booted.npcCast === true, booted);
t("npcCast 迁移标记已写入", booted.raw._migNpcCastOn === 1, booted.raw);

/* 加载蒸馏模块，种一个带 cast 配角的剧本包。 */
await page.evaluate(() => setNav("distill"));
await page.waitForFunction(() => typeof DISTILL_PACKAGE !== "undefined" && !!DISTILL_PACKAGE.createPackage, null, { timeout: 20000 });
const pkgId = await page.evaluate((cast) => {
  const pkg = DISTILL_PACKAGE.createPackage("沉船记");
  pkg.characters = [
    { name: "沈砚秋", aliases: [], importance: 9, count: 20, tier: "lead" },
    { name: "顾晚舟", aliases: [], importance: 8, count: 10, tier: "lead" },
    { name: "秦五", aliases: [], importance: 3, count: 5, tier: "supporting" },
  ];
  DISTILL_PACKAGE.updatePackage(pkg);
  DISTILL_PACKAGE.saveCharacterCard(pkg.id, "沈砚秋", {
    name: "沈砚秋", description: "沈家长子", personality: "沉稳", first_mes: "",
    _distill: { core_identity: "临江沈家长子", core_traits: "沉稳, 寡言", speech_style: "缓声" },
  });
  DISTILL_PACKAGE.saveCharacterCard(pkg.id, "顾晚舟", {
    name: "顾晚舟", description: "沈砚秋的师妹", personality: "爽利", first_mes: "",
    _distill: { core_identity: "沈砚秋的师妹", core_traits: "爽利" },
  });
  DISTILL_PACKAGE.saveData(pkg.id, "cast", { v: 1, members: [Object.assign({
    evidence: "ok", bonds: [], appears: { chunks: 1, mentions: 2 },
  }, cast)] });
  return pkg.id;
}, CAST);

/* 走真实群聊发送链路（3e94a02 后群聊默认手动主持，切到导演群聊模式后再走 sendChatText -> RP.sendGroup）。 */
await page.evaluate((id) => {
  const members = ["沈砚秋", "顾晚舟"];
  localStorage.setItem("nd_group_host_distill_" + id + "_" + members.slice().sort().join("_"), "0");
  CHAT = { mode: "group", runId: "distill_" + id, name: null, members, forcedSpeaker: "沈砚秋" };
  saveHist(chatHistKey(), []);
  setNav("chat");
}, pkgId);
await page.waitForSelector("#chatlog", { timeout: 20000 });
await page.waitForTimeout(300);

await page.evaluate(() => sendChatText("城南货船的事，怎么处置？"));
await page.waitForTimeout(300);

const out = await page.evaluate(() => {
  const h = getHistSafe(chatHistKey());
  const last = h[h.length - 1] || {};
  return { hist: h.length, content: last.content || "", npcSpeaker: last.npcSpeaker || [],
    speaker: last.speaker || "", ui: (document.querySelector("#chatlog") || {}).textContent || "" };
});
const directorPrompt = prompts.filter(p => p.text.indexOf("可调度配角名单") >= 0).map(p => p.text).join("\n");
const actorPrompt = prompts.filter(p => p.text.indexOf("【本轮出场的配角（NPC）】") >= 0).map(p => p.text).join("\n");

t("剧情线导演真实调用", directorCalls >= 1, directorCalls);
t("导演 prompt 带可调度配角名单", /可调度配角名单/.test(directorPrompt) && directorPrompt.indexOf("秦五") >= 0);
t("主演 prompt 注入本轮配角卡", actorCalls >= 1 && actorPrompt.indexOf("【本轮出场的配角（NPC）】") >= 0);
t("注入的是蒸馏群像简要（brief）", actorPrompt.indexOf(CAST.brief) >= 0);
t("注入含说话方式/性格/红线", actorPrompt.indexOf(CAST.voice) >= 0 && actorPrompt.indexOf(CAST.traits) >= 0 && actorPrompt.indexOf(CAST.redline) >= 0);
t("注入含台词参考", actorPrompt.indexOf(CAST.lines[0]) >= 0);
t("配角真实出场：正文含 NPC 段", out.content.indexOf("【NPC 秦五】") >= 0, out.content);
t("消息记录开口配角 npcSpeaker", Array.isArray(out.npcSpeaker) && out.npcSpeaker.indexOf("秦五") >= 0, out.npcSpeaker);
t("界面渲染出配角台词", out.ui.indexOf("城南的货船") >= 0, out.ui.slice(-200));
t("全程无未捕获异常", errors.length === 0, errors.slice(0, 3));

await browser.close();
console.log(`npccast-default: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
