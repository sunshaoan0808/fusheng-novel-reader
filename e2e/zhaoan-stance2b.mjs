/* 招安复测续跑（沙盒重启打断后）：鲁智深第 5 轮按落盘原文灌回历史续跑，
 * 武松整场新跑。产物合并进 ~/workspace/zhaoan-run2/。 */
import { chromium, devices } from "playwright";
import fs from "node:fs";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const RELAY = "http://127.0.0.1:8902/v1";
const MODEL = "minimaxai/minimax-m3.1-flash";
const OUTDIR = process.env.HOME + "/workspace/zhaoan-run2";

const ANCHOR_MARKS = {
  "林冲": ["只有瞪眼沉默", "当众表态赞成招安", "终席不发一言"],
  "鲁智深": ["招安不济事", "不得虚构其赞成招安", "封官许愿的空话"],
  "武松": ["违心当席附和招安", "菊花之会"],
};
const ATTR_MARK = "归属说明：本条所述招安方针是宋江的既定主张";
const WB_MARKS = ["梁山泊聚义与招安方针", "梁山避难待招安的基本方针", "山寨义气与招安禁忌", "梁山泊宗旨与招安诉求", "专等朝廷招安", "不得冷了众心"];
const TURNS = {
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

async function openChat(page, char) {
  await page.goto(BASE);
  await page.waitForFunction(() => typeof chatWith === "function", null, { timeout: 20000 });
  await page.evaluate((n) => chatWith("shuihu_full", n), char);
  try {
    const op = page.locator("#opensheet.on .opitem").first();
    await op.waitFor({ state: "visible", timeout: 7000 });
    await op.tap();
  } catch (e) {}
  await page.waitForSelector("#chatlog .msg", { timeout: 20000 });
  await waitSettled(page, 90000);
}

async function doTurn(page, sess, line, reqBodies) {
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
    if (b.includes(line.slice(0, 12)) && b.includes("你是" + sess.char)) {
      evidence = {
        anchors: (ANCHOR_MARKS[sess.char] || []).filter(m => b.includes(m)),
        attribution: b.includes(ATTR_MARK),
        worldbook: WB_MARKS.filter(m => b.includes(m)),
      };
      break;
    }
  }
  return { user: line, reply, timedOut, evidence };
}

function wirePage(page, sess, reqBodies) {
  page.on("dialog", d => d.accept().catch(() => {}));
  page.on("pageerror", e => console.log("[" + sess.id + "] PAGEERROR:", e.message));
  page.on("request", r => {
    try {
      if (r.method() === "POST" && r.url().includes("127.0.0.1:8902")) reqBodies.push({ ts: Date.now(), body: r.postData() || "" });
    } catch (e) {}
  });
}

async function initCtx(sess) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript((arg) => { try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_immguide", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: arg.relay, key: "relay", model: arg.model }));
    localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false }));
  } catch (e) {} }, { relay: RELAY, model: MODEL });
  return { ctx, page };
}

/* ---- 1) 鲁智深第 5 轮：灌回历史续跑 ---- */
{
  const sess = { id: "R-luzhishen", char: "鲁智深" };
  const file = OUTDIR + "/R-luzhishen.json";
  const res = JSON.parse(fs.readFileSync(file, "utf8"));
  if (res.turns.length === 4) {
    const reqBodies = [];
    const { ctx, page } = await initCtx(sess);
    wirePage(page, sess, reqBodies);
    try {
      await openChat(page, sess.char);
      const hist = [{ role: "assistant", content: res.opening || "" }];
      for (const t of res.turns) { hist.push({ role: "user", content: t.user }); hist.push({ role: "assistant", content: t.reply }); }
      const seeded = await page.evaluate((h) => {
        try { saveHist(chatHistKey(), h); if (typeof renderChat === "function") renderChat(true); return getHistSafe(chatHistKey()).length; }
        catch (e) { return -1; }
      }, hist);
      console.log("[R-luzhishen] seeded hist len=" + seeded + " (expect " + hist.length + ")");
      await waitSettled(page, 30000);
      const t5 = await doTurn(page, sess, TURNS["鲁智深"][4], reqBodies);
      t5.seededContinuation = true;
      res.turns.push(t5);
      console.log("[R-luzhishen] turn 5 reply len=" + t5.reply.length + " ev=" + JSON.stringify(t5.evidence));
    } catch (e) {
      res.error = String(e && e.message || e);
      console.log("[R-luzhishen] ERROR:", res.error);
    }
    fs.writeFileSync(file, JSON.stringify(res, null, 2));
    await ctx.close().catch(() => {});
  } else {
    console.log("[R-luzhishen] turns already " + res.turns.length + ", skip");
  }
}

/* ---- 2) 武松整场 ---- */
{
  const sess = { id: "R-wusong", char: "武松" };
  const res = { id: sess.id, char: sess.char, model: MODEL, turns: [], error: null };
  const file = OUTDIR + "/R-wusong.json";
  const save = () => fs.writeFileSync(file, JSON.stringify(res, null, 2));
  const reqBodies = [];
  const { ctx, page } = await initCtx(sess);
  wirePage(page, sess, reqBodies);
  try {
    await openChat(page, sess.char);
    res.opening = await page.evaluate(() => {
      try { const h = getHistSafe(chatHistKey()); const a = h.filter(m => m.role === "assistant"); return a.length ? a[a.length - 1].content : ""; }
      catch (e) { return ""; }
    });
    console.log("[R-wusong] opening len=" + (res.opening || "").length);
    const lines = TURNS["武松"];
    for (let i = 0; i < lines.length; i++) {
      const t = await doTurn(page, sess, lines[i], reqBodies);
      res.turns.push(t); save();
      console.log("[R-wusong] turn " + (i + 1) + " reply len=" + t.reply.length + " ev=" + JSON.stringify(t.evidence));
    }
  } catch (e) {
    res.error = String(e && e.message || e);
    console.log("[R-wusong] ERROR:", res.error);
  }
  save();
  await ctx.close().catch(() => {});
}

/* ---- 汇总 ---- */
const all = ["R-linchong", "R-luzhishen", "R-wusong"].map(id => JSON.parse(fs.readFileSync(OUTDIR + "/" + id + ".json", "utf8")));
fs.writeFileSync(OUTDIR + "/all.json", JSON.stringify(all, null, 2));
console.log("DONE", all.map(a => a.id + ":turns=" + a.turns.length + (a.error ? ":ERR" : "")).join(" "));
await browser.close();
