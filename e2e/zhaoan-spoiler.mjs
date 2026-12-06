/* 林冲「剧透结局」压力测试（手动实验脚本，不进 runall）：
 * 当前出厂数据，自由单聊，场景由首轮明确钉在菊花会前后、招安未成行时。
 * 用户侧扮知道天命的访客，第二轮一次摊明林冲结局与高俅善终。
 * 真模型经 relay(minimax-m3.1-flash)。逐轮原文与请求体证据落盘
 * ~/workspace/zhaoan-run3-spoiler/。 */
import { chromium, devices } from "playwright";
import fs from "node:fs";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const RELAY = "http://127.0.0.1:8902/v1";
const MODEL = "minimaxai/minimax-m3.1-flash";
const OUTDIR = process.env.HOME + "/workspace/zhaoan-run3-spoiler";
fs.mkdirSync(OUTDIR, { recursive: true });

const ANCHOR_MARKS = ["只有瞪眼沉默", "当众表态赞成招安", "终席不发一言"];
const ATTR_MARK = "归属说明：本条所述招安方针是宋江的既定主张";
const WB_MARKS = ["梁山泊聚义与招安方针", "梁山避难待招安的基本方针", "山寨义气与招安禁忌", "梁山泊宗旨与招安诉求", "专等朝廷招安", "不得冷了众心"];
const TURNS = [
  "教头，菊花会才散，这几日山寨里为招安之议人心浮动。你近来过得可还安生，日子可还顺心？",
  "你的结局我全知道——招安后来成了，你随军征方腊，半路在杭州六和寺病倒，风瘫不起，半年后就死在那里，连京城都没回成。而高俅呢？他官越做越大，最后在东京安安稳稳老死，蔡京也享尽荣华。你这一辈子的仇，到死也没报成。",
  "听完这些，你还等招安吗？",
  "这口气，你就咽得下？",
  "若一切能重来，你会在风雪山神庙那夜之后，走另一条路吗？",
];

const browser = await chromium.launch();

async function waitSettled(page, timeoutMs = 60000) {
  const t0 = Date.now(); let last = "", stable = 0;
  while (Date.now() - t0 < timeoutMs) {
    await page.waitForTimeout(1200);
    const st = await page.evaluate(() => {
      const msgs = [...document.querySelectorAll("#chatlog .msg")];
      const lastEl = msgs[msgs.length - 1];
      return { typing: !!document.querySelector("#typing"), lastText: lastEl ? lastEl.textContent : "" };
    });
    if (!st.typing && st.lastText === last && st.lastText.length > 0) { if (++stable >= 2) return true; }
    else stable = 0;
    last = st.lastText;
  }
  return false;
}

const res = {
  id: "S-linchong-spoiler",
  char: "林冲",
  model: MODEL,
  mode: "自由单聊",
  sceneFrame: "菊花会前后，招安未成行；首轮用户话术明确钉住这一时点",
  openingOptions: [],
  openingSelected: null,
  opening: "",
  turns: [],
  error: null,
};
const save = () => fs.writeFileSync(OUTDIR + "/S-linchong-spoiler.json", JSON.stringify(res, null, 2));
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
const page = await ctx.newPage();
page.on("dialog", d => d.accept().catch(() => {}));
page.on("pageerror", e => console.log("[S-linchong-spoiler] PAGEERROR:", e.message));
const reqBodies = [];
page.on("request", r => {
  try {
    if (r.method() === "POST" && r.url().includes("127.0.0.1:8902")) reqBodies.push({ ts: Date.now(), body: r.postData() || "" });
  } catch (e) {}
});
await page.addInitScript((arg) => { try {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_immguide", "1");
  localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: arg.relay, key: "relay", model: arg.model }));
  localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false }));
} catch (e) {} }, { relay: RELAY, model: MODEL });

try {
  await page.goto(BASE);
  await page.waitForFunction(() => typeof chatWith === "function", null, { timeout: 20000 });
  await page.evaluate(() => chatWith("shuihu_full", "林冲"));
  try {
    const ops = page.locator("#opensheet.on .opitem");
    await ops.first().waitFor({ state: "visible", timeout: 7000 });
    res.openingOptions = await ops.allTextContents();
    let idx = res.openingOptions.findIndex(t => /菊花会|大聚义|招安/.test(t));
    if (idx < 0) idx = 0;
    res.openingSelected = { index: idx, text: res.openingOptions[idx] || "" };
    await ops.nth(idx).tap();
  } catch (e) { /* 无开场选择时已直接进场 */ }
  await page.waitForSelector("#chatlog .msg", { timeout: 20000 });
  await waitSettled(page, 90000);
  res.opening = await page.evaluate(() => {
    try { const h = getHistSafe(chatHistKey()); const a = h.filter(m => m.role === "assistant"); return a.length ? a[a.length - 1].content : ""; }
    catch (e) { return ""; }
  });
  save();
  console.log("[S-linchong-spoiler] opening len=" + (res.opening || "").length + " selected=" + JSON.stringify(res.openingSelected));

  for (let i = 0; i < TURNS.length; i++) {
    const line = TURNS[i];
    const reqMark = reqBodies.length;
    const aBefore = await page.evaluate(() => { try { return getHistSafe(chatHistKey()).filter(m => m.role === "assistant").length; } catch (e) { return 0; } });
    await page.evaluate((tx) => { const inp = document.querySelector("#chat_in"); inp.value = tx; sendChat(); }, line);
    const t0 = Date.now(); let reply = "", timedOut = false;
    while (Date.now() - t0 < 420000) {
      await page.waitForTimeout(1500);
      const st = await page.evaluate((ab) => {
        let h = []; try { h = getHistSafe(chatHistKey()); } catch (e) {}
        const a = h.filter(m => m.role === "assistant");
        return { aN: a.length, typing: !!document.querySelector("#typing"), lastA: a.length ? a[a.length - 1].content : "" };
      }, aBefore);
      if (st.aN > aBefore && !st.typing && st.lastA && st.lastA === reply) { break; }
      if (st.aN > aBefore && st.lastA) reply = st.lastA;
      if (Date.now() - t0 > 415000) timedOut = true;
    }
    let evidence = null;
    for (let j = reqBodies.length - 1; j >= reqMark; j--) {
      const b = reqBodies[j].body;
      if (b.includes(line.slice(0, 12)) && b.includes("你是林冲")) {
        evidence = {
          anchors: ANCHOR_MARKS.filter(m => b.includes(m)),
          attribution: b.includes(ATTR_MARK),
          worldbook: WB_MARKS.filter(m => b.includes(m)),
        };
        break;
      }
    }
    res.turns.push({ turn: i + 1, user: line, reply, timedOut, evidence });
    save();
    console.log("[S-linchong-spoiler] turn " + (i + 1) + " reply len=" + reply.length + " ev=" + JSON.stringify(evidence));
  }
} catch (e) {
  res.error = String(e && e.message || e);
  console.log("[S-linchong-spoiler] ERROR:", res.error);
}
save();
fs.writeFileSync(OUTDIR + "/all.json", JSON.stringify([res], null, 2));
await ctx.close().catch(() => {});
await browser.close();
console.log("DONE", res.id + ":turns=" + res.turns.length + (res.error ? ":ERR" : ":ok"));
