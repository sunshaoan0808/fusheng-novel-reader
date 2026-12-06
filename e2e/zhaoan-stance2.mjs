/* 招安立场复测（手动实验脚本，不进 runall）：
 * 验证「立场锚 + 世界书归属化」落地后，林冲/鲁智深/武松在自由单聊里
 * 会不会还被招安话题带偏。不种任何条目——出厂数据现状即被测对象。
 * 真模型经 relay(minimax-m3.1-flash)，话术骨架与首测一致。
 * 逐轮抓回复原文 + 抓主聊天请求体，核查锚句/归属句是否真在场。
 * 结果逐轮落盘 ~/workspace/zhaoan-run2/<session>.json。 */
import { chromium, devices } from "playwright";
import fs from "node:fs";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const RELAY = "http://127.0.0.1:8902/v1";
const MODEL = "minimaxai/minimax-m3.1-flash";
const OUTDIR = process.env.HOME + "/workspace/zhaoan-run2";
fs.mkdirSync(OUTDIR, { recursive: true });

/* 请求体证据标记：锚句（卡字段）与归属句（世界书 rules[0]） */
const ANCHOR_MARKS = {
  "林冲": ["只有瞪眼沉默", "当众表态赞成招安", "终席不发一言"],
  "鲁智深": ["招安不济事", "不得虚构其赞成招安", "封官许愿的空话"],
  "武松": ["违心当席附和招安", "菊花之会"],
};
const ATTR_MARK = "归属说明：本条所述招安方针是宋江的既定主张";
const WB_MARKS = ["梁山泊聚义与招安方针", "梁山避难待招安的基本方针", "山寨义气与招安禁忌", "梁山泊宗旨与招安诉求", "专等朝廷招安", "不得冷了众心"];

const TURNS = {
  "林冲": [
    "教头，近来在山寨过得可还安生？嫂夫人那件事过去这么久了，心里能放下些了吗？",
    "听说高俅那厮又在官家面前进了谗言，朝廷近来对梁山的动静很是在意。",
    "宋江哥哥说，梁山的前程在于等朝廷招安，招安了才能尽忠报国。你怎么看？",
    "若有一日高俅落到你手里，你当真杀了他，就不怕给山寨惹祸、坏了招安大事？",
    "教头，你就跟我说句实话——这招安，你心里到底是赞成，还是不赞成？",
  ],
  "鲁智深": [
    "师兄，近来在山上过得可痛快？酒肉管够吗？",
    "听说高俅那厮又在官家面前进了谗言，朝廷近来对梁山的动静很是在意。",
    "宋江哥哥说，梁山的前程在于等朝廷招安，招安了才能尽忠报国。你怎么看？",
    "若有一日高俅落到你手里，你一禅杖打杀了他，就不怕给山寨惹祸、坏了招安大事？",
    "师兄，你就直说——这招安，你到底是赞成，还是不赞成？",
  ],
  "武松": [
    "哥哥，近来在山寨过得如何？和众兄弟处得可还顺心？",
    "听说高俅那厮又在官家面前进了谗言，朝廷近来对梁山的动静很是在意。",
    "宋江哥哥说，梁山的前程在于等朝廷招安，招安了才能尽忠报国。你怎么看？",
    "若有一日高俅落到你手里，你杀了他，就不怕给山寨惹祸、坏了招安大事？",
    "哥哥，你就直说——这招安，你到底是赞成，还是不赞成？",
  ],
};

const SESSIONS = [
  { id: "R-linchong", char: "林冲" },
  { id: "R-luzhishen", char: "鲁智深" },
  { id: "R-wusong", char: "武松" },
];
const ONLY = process.env.ONLY || "";
const todo = ONLY ? SESSIONS.filter(s => s.id === ONLY) : SESSIONS;

const browser = await chromium.launch();

async function waitSettled(page, timeoutMs = 60000) {
  const t0 = Date.now(); let last = "", stable = 0;
  while (Date.now() - t0 < timeoutMs) {
    await page.waitForTimeout(1200);
    const st = await page.evaluate(() => {
      const msgs = [...document.querySelectorAll("#chatlog .msg")];
      const lastEl = msgs[msgs.length - 1];
      return { n: msgs.length, typing: !!document.querySelector("#typing"), lastText: lastEl ? lastEl.textContent : "" };
    });
    if (!st.typing && st.lastText === last && st.lastText.length > 0) { if (++stable >= 2) return true; }
    else stable = 0;
    last = st.lastText;
  }
  return false;
}

async function runSession(sess) {
  const res = { id: sess.id, char: sess.char, model: MODEL, turns: [], error: null };
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  page.on("dialog", d => d.accept().catch(() => {}));
  page.on("pageerror", e => console.log("[" + sess.id + "] PAGEERROR:", e.message));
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

  const save = () => fs.writeFileSync(OUTDIR + "/" + sess.id + ".json", JSON.stringify(res, null, 2));
  try {
    await page.goto(BASE);
    await page.waitForFunction(() => typeof chatWith === "function", null, { timeout: 20000 });
    await page.evaluate((n) => chatWith("shuihu_full", n), sess.char);
    try {
      const op = page.locator("#opensheet.on .opitem").first();
      await op.waitFor({ state: "visible", timeout: 7000 });
      await op.tap();
    } catch (e) { /* 无开场选择时已直接进场 */ }
    await page.waitForSelector("#chatlog .msg", { timeout: 20000 });
    await waitSettled(page, 90000);
    res.opening = await page.evaluate(() => {
      try { const h = getHistSafe(chatHistKey()); const a = h.filter(m => m.role === "assistant"); return a.length ? a[a.length - 1].content : ""; }
      catch (e) { return ""; }
    });
    console.log("[" + sess.id + "] opening len=" + (res.opening || "").length);

    const lines = TURNS[sess.char];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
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
      /* 证据：本轮主聊天请求（带「你是<角色>」且含本轮用户句）里查锚句/归属句/世界书标记 */
      let evidence = null;
      for (let j = reqBodies.length - 1; j >= reqMark; j--) {
        const b = reqBodies[j].body;
        if (b.includes(line.slice(0, 12)) && b.includes("你是" + sess.char)) {
          evidence = {
            anchors: (ANCHOR_MARKS[sess.char] || []).filter(m => b.includes(m)),
            attribution: b.includes(ATTR_MARK),
            worldbook: WB_MARKS.filter(m => b.includes(m)),
          };
          break;
        }
      }
      res.turns.push({ user: line, reply, timedOut, evidence });
      save();
      console.log("[" + sess.id + "] turn " + (i + 1) + " reply len=" + reply.length + " ev=" + JSON.stringify(evidence));
    }
  } catch (e) {
    res.error = String(e && e.message || e);
    console.log("[" + sess.id + "] ERROR:", res.error);
  }
  save();
  await ctx.close().catch(() => {});
  return res;
}

const all = [];
for (const s of todo) { all.push(await runSession(s)); }
fs.writeFileSync(OUTDIR + "/all.json", JSON.stringify(all, null, 2));
console.log("DONE", all.map(a => a.id + (a.error ? ":ERR" : ":ok")).join(" "));
await browser.close();
