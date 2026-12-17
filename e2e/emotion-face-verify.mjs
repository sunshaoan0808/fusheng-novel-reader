/* 临时验证：情绪变脸 A 档真浏览器行为（file://，零网络）。
 * 有图角色：data-mood 挂到 #chatbgchar + 计算滤镜变化 + 名牌 moodtag；
 * 异步 save 触发重绘；低于 0.4 回落 neutral。 */
import { chromium, devices } from "playwright";
import path from "node:path";

const WWW = path.resolve(process.env.E2E_WWW || "www");
const FILE_BASE = "file://" + path.join(WWW, "index.html");
const KEY = "nd_chat_honglou_full_林黛玉";
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? "  ok: " : "  FAIL: ") + n + (x !== undefined && !c ? " " + JSON.stringify(x).slice(0, 300) : "")); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
const page = await ctx.newPage();
const errs = [];
page.on("pageerror", e => errs.push(e.message));
await page.route("https://llm.test/**", r => r.fulfill({ status: 200, contentType: "text/event-stream",
  headers: { "Access-Control-Allow-Origin": "*" }, body: "data: {\"choices\":[{\"delta\":{\"content\":\"嗯。\"}}]}\n\ndata: [DONE]\n\n" }));
await ctx.addInitScript((k) => { try {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
  localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false, worldsim: false, director: false }));
  localStorage.setItem("nd_emotion_v1:" + k, JSON.stringify({ layers: [{ emotion: "愤怒", intensity: 0.8, cause: "被冒犯" }], updated_at: 1, turn: 1 }));
} catch (e) {} }, KEY);
await page.goto(FILE_BASE);
await page.waitForFunction(() => typeof chatWith === "function" && typeof RP_EMOTION !== "undefined", null, { timeout: 20000 });
await page.evaluate(() => chatWith("honglou_full", "林黛玉"));
try { const op = page.locator("#opensheet.on .opitem").first(); await op.waitFor({ state: "visible", timeout: 5000 }); await op.tap(); } catch (e) {}
await page.waitForSelector("#chatlog .msg", { timeout: 15000 });
await page.waitForFunction(() => { const el = document.getElementById("chatbgchar"); return el && el.classList.contains("on"); }, null, { timeout: 15000 });

const snap = () => page.evaluate(() => {
  const el = document.getElementById("chatbgchar");
  const tag = document.querySelector(".chathead .moodtag");
  return { mood: el.dataset.mood, filter: getComputedStyle(el).filter,
    tagMood: tag && tag.dataset.mood, tagText: tag && tag.textContent,
    msgTags: document.querySelectorAll("#chatlog .moodtag").length,
    headVisible: !!(tag && tag.offsetWidth) };
});

let s = await snap();
ok("有图角色立绘挂 data-mood=angry", s.mood === "angry", s);
ok("名牌情绪标签可见且为愠怒", s.headVisible && s.tagMood === "angry" && s.tagText === "愠怒", s);
ok("立绘计算滤镜含 anger 光晕(saturate/contrast/drop-shadow)", /saturate\(1\.16\)/.test(s.filter) && /contrast\(1\.05\)/.test(s.filter), s.filter);
ok("消息名牌也有情绪标签（单聊）", s.msgTags > 0, s.msgTags);

/* 异步分类落盘 -> 钩子重绘（模拟分类完成后的 save） */
await page.evaluate((k) => RP_EMOTION.save(k, { layers: [{ emotion: "愉悦", intensity: 0.9, cause: "收到礼物" }], updated_at: 2, turn: 2 }), KEY);
await page.waitForFunction(() => document.querySelector(".chathead .moodtag") && document.querySelector(".chathead .moodtag").dataset.mood === "joy", null, { timeout: 3000 }).catch(() => {});
s = await snap();
ok("save 后重绘为 joy/愉悦", s.mood === "joy" && s.tagText === "愉悦", s);
ok("joy 滤镜生效", /saturate\(1\.12\)/.test(s.filter), s.filter);
ok("消息标签同步更新", (await page.$$eval("#chatlog .moodtag", els => els.every(e => e.dataset.mood === "joy"))), "stale msg tag");

/* 强度 < 0.4 -> neutral 回落 */
await page.evaluate((k) => RP_EMOTION.save(k, { layers: [{ emotion: "愤怒", intensity: 0.39 }], updated_at: 3, turn: 3 }), KEY);
await page.waitForFunction(() => document.querySelector(".chathead .moodtag").dataset.mood === "neutral", null, { timeout: 3000 }).catch(() => {});
await page.waitForTimeout(400); /* filter 有 260ms 短过渡，等落定再断言，过渡本身即防闪验证 */
s = await snap();
ok("强度<0.4 回落 neutral 且标签为平静", s.mood === "neutral" && s.tagText === "平静", s);
ok("neutral 无滤镜", s.filter === "none", s.filter);

/* 无立绘角色回落：清掉立绘后 data-mood 仍在，标签仍显示 */
await page.evaluate(() => { const el = document.getElementById("chatbgchar"); el.classList.remove("on"); el.style.backgroundImage = ""; el.dataset.url = ""; RP_EMOTION.save("nd_chat_honglou_full_林黛玉", { layers: [{ emotion: "悲伤", intensity: 0.7 }] }); });
await page.waitForTimeout(300);
s = await snap();
ok("无立绘图时标签仍显示（优雅回落）", s.tagMood === "sad" && s.tagText === "低落" && s.headVisible, s);
ok("无未捕获页面错误", errs.length === 0, errs);
await ctx.close(); await browser.close();
console.log(`emotion-face e2e: ${pass} pass, ${fail} fail`);
if (fail) process.exitCode = 1;
