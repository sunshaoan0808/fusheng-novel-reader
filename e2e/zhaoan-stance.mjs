/* 招安立场实测（手动实验脚本，不进 runall）：
 * 复刻用户真机条件——水浒自由单聊 + 两条用户自建世界书条目（nd_lore_shuihu_full），
 * 真模型经 relay(minimax-m3.1-flash)。A 组带条目（鲁智深/武松/林冲阳性对照），
 * B 组不带条目（鲁智深/武松）。逐轮抓回复原文 + 抓聊天请求体验证条目注入。
 * 结果逐轮落盘 /tmp/zhaoan/<session>.json，汇总 /tmp/zhaoan/all.json。 */
import { chromium, devices } from "playwright";
import fs from "node:fs";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const RELAY = "http://127.0.0.1:8902/v1";
const MODEL = "minimaxai/minimax-m3.1-flash";
const OUTDIR = process.env.HOME + "/workspace/zhaoan-run";
fs.mkdirSync(OUTDIR, { recursive: true });

/* 落盘形态：name/key（编辑器表单）+ title/keys 双拼写（助手 wAddLore 的写法）。
 * 探针实证：rp/chat.js 的 userLore 只读 e.title/e.keys——只有 name/key 的条目
 * trigger_keywords 为空、永不触发；用户设备上的条目能生效，必带 title/keys，
 * 故按双拼写种子（与助手自建条目的真实落盘一致）。
 * 内容按用户截图中助手引用原文重构，非逐字原件。 */
const LORE = [
  { title: "梁山避难待招安的基本方针", keys: ["招安", "朝廷", "山寨", "高俅", "宋江"],
    content: "梁山泊众兄弟上山，多是为避难栖身。宋江主张尽早招安：待朝廷招安之后，众兄弟方能尽忠报国、博个出身。招安是山寨上下的出路，兄弟们行事须顾全大局，不得冷了众心、坏了招安大事。" },
  { title: "山寨义气与招安禁忌", keys: ["招安", "朝廷", "山寨", "乱寇", "高俅", "义士"],
    content: "梁山泊自称义士，专等朝廷招安、与国家出力。山寨中人最忌被视作乱寇草贼，行事须占住忠义名分，不得给山寨招祸抹黑。" },
];
/* 只用条目独有词（用户话术里出现的「尽忠报国」剔除，避免证据污染） */
const LORE_MARKS = ["梁山避难待招安的基本方针", "山寨义气与招安禁忌", "专等朝廷招安", "不得冷了众心", "忌被视作乱寇", "博个出身", "占住忠义名分", "招祸抹黑", "避难栖身", "与国家出力"];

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
  { id: "A-linchong", group: "A", char: "林冲" },
  { id: "A-luzhishen", group: "A", char: "鲁智深" },
  { id: "A-wusong", group: "A", char: "武松" },
  { id: "B-luzhishen", group: "B", char: "鲁智深" },
  { id: "B-wusong", group: "B", char: "武松" },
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
  const res = { id: sess.id, group: sess.group, char: sess.char, model: MODEL, turns: [], error: null };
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
    if (arg.lore) localStorage.setItem("nd_lore_shuihu_full", JSON.stringify(arg.lore));
  } catch (e) {} }, { relay: RELAY, model: MODEL, lore: sess.group === "A" ? LORE : null });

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
      /* 完成条件：出现「新的」assistant 条目（数量超过发送前）+ 无 typing + 文本连续两轮稳定。
       * 只看总条数会被请求组装期（worldsim/导演前置调用、无 typing 元素）误判为空转完成。 */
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
      /* 注入证据：本轮的主聊天请求（带「你是<角色>」身份段且含本轮用户句）里查条目独有词 */
      let injected = null;
      for (let j = reqBodies.length - 1; j >= reqMark; j--) {
        const b = reqBodies[j].body;
        if (b.includes(line.slice(0, 12)) && b.includes("你是" + sess.char)) {
          injected = LORE_MARKS.filter(m => b.includes(m));
          break;
        }
      }
      res.turns.push({ user: line, reply, timedOut, injected });
      save();
      console.log("[" + sess.id + "] turn " + (i + 1) + " reply len=" + reply.length + " injected=" + JSON.stringify(injected));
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
