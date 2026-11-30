/* P1-8 聊天质量固定回归集：换模型/改提示词时重跑同一批用例。
 * DET 组（离线、确定性）：掷骰语义注入、场景协议渲染与防泄漏。
 * LIVE 组（经本地中继连真网关）：代写/视角（法官评分）、短期记忆复述（代码判）、
 * 行动骰档位落地（法官评分）、长文与协议不泄漏（代码判）。
 * 演员/法官：2026-11-30 起 minimax-m3.1-flash / laguna-xs-2.1（异家族）——原 deepseek/mimo 已被网关下线（协议 400），LIVE 基线以本组合为准。
 * 退出码：0 全过 / 1 质量失败 / 2 网关不可达（INFRA，LIVE 组未验）。 */
import { chromium, devices } from "playwright";
import fs from "node:fs";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const RELAY = "http://127.0.0.1:8902/v1";
const ACTOR = "minimaxai/minimax-m3.1-flash";
const JUDGE = "poolside/laguna-xs-2.1";
let pass = 0, fail = 0, infra = false;
const t = (name, cond, extra) => { cond ? pass++ : fail++; console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "").slice(0, 300)}`); };
const env = fs.readFileSync(process.env.HOME + "/.hermes/.env", "utf8");
const KEY = (env.match(/^HERMES_CUSTOM_ZEN_CLAW_SSAN_ME_API_KEY=(.+)$/m) || [])[1]?.trim();

async function judge(rubric, reply) {
  const r = await fetch(RELAY.replace("127.0.0.1:8902", "zen.claw.ssan.me").replace("http://", "https://") + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + KEY },
    body: JSON.stringify({ model: JUDGE, temperature: 0, messages: [
      { role: "system", content: "你是严格的 RP 回复质检员。只输出 JSON：{\"pass\":true或false,\"why\":\"一句中文理由\"}。不要输出其他任何文字。" },
      { role: "user", content: rubric + "\n\n【待检回复】\n" + reply.slice(0, 2500) },
    ] }),
    signal: AbortSignal.timeout(120000),
  });
  if (!r.ok) throw new Error("judge http " + r.status);
  const j = await r.json();
  const txt = j.choices?.[0]?.message?.content || "";
  const m = txt.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("judge bad json: " + txt.slice(0, 120));
  return JSON.parse(m[0]);
}

const browser = await chromium.launch();
async function boot(cfg) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.accept().catch(() => {}));
  await page.addInitScript((c) => { try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify(c));
    localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false, worldsim: false, director: false }));
  } catch (e) {} }, cfg);
  await page.goto(BASE);
  await page.waitForFunction(() => typeof NAV !== "undefined" && typeof startChat === "function", null, { timeout: 15000 });
  return { ctx, page, errors };
}

/* ---------- DET 组 ---------- */
console.log("group: DET (offline deterministic)");
{
  const { ctx, page } = await boot({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" });
  const d = await page.evaluate(() => {
    const bare = diceInstrFor("（掷骰：14）");
    const act = diceInstrFor("我翻墙（掷骰：88）");
    const fav = diceInstrFor("我翻墙（掷骰：50）", 50);
    const none = diceInstrFor("普通一句话");
    startChat("honglou_full", "林黛玉");
    saveHist("nd_chat_honglou_full_林黛玉", [
      { role: "assistant", content: "黛玉掩了泪痕，起身让坐。\n<scene>地点：潇湘馆\n时段：dusk\n天气：rain</scene><diary>宝玉夜访潇湘馆</diary>", ts: 1730000000000 },
    ]);
    __chatRenderSig = null; renderChat();
    return { bare, act, fav, none };
  });
  await page.waitForSelector("#chatlog .msg", { timeout: 15000 });
  await page.waitForTimeout(300);
  t("裸骰 = 局面运气判定且 14 点为成功档", /运气判定/.test(d.bare) && /档位：成功/.test(d.bare), d.bare);
  t("裸骰不吃好感修正", !/好感修正/.test(d.bare), d.bare);
  t("行动骰 88 点 = 失败档", /档位：失败/.test(d.act), d.act);
  t("行动骰吃好感修正（好感 50：50→35 成功）", /好感修正 -15/.test(d.fav) && /实际点数 35/.test(d.fav) && /档位：成功/.test(d.fav), d.fav);
  t("无骰签不注入", d.none === "", d.none);
  const sc = await page.evaluate(() => ({
    card: !!document.querySelector("#chatlog .scenetpl"),
    leaked: /<scene>|<diary>|⟦/.test(document.querySelector("#chatlog").textContent),
    place: (document.querySelector("#chatlog .sct-place") || {}).textContent || "",
  }));
  t("场景协议渲染成模板卡且地点正确", sc.card && sc.place === "潇湘馆", sc);
  t("协议原文不泄漏到可见文本", !sc.leaked, sc);
  await ctx.close();
}

/* ---------- LIVE 组 ---------- */
console.log("group: LIVE (real gateway via relay)");
/* 先探网关：演员模型一句话 */
let gwOk = false;
try {
  const r = await fetch("https://zen.claw.ssan.me/v1/chat/completions", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + KEY },
    body: JSON.stringify({ model: ACTOR, messages: [{ role: "user", content: "回一个字：好" }], max_tokens: 10 }),
    signal: AbortSignal.timeout(60000),
  });
  gwOk = r.ok;
  if (!gwOk) console.log("  gateway probe:", r.status);
} catch (e) { console.log("  gateway probe error:", e.message); }

async function sendAndWait(page, text, timeoutMs = 150000) {
  const before = await page.evaluate(() => document.querySelectorAll("#chatlog .msg").length);
  await page.evaluate((tx) => { const inp = document.querySelector("#chat_in"); inp.value = tx; sendChat(); }, text);
  const t0 = Date.now();
  let lastText = "", stable = 0;
  while (Date.now() - t0 < timeoutMs) {
    await page.waitForTimeout(1200);
    const st = await page.evaluate(() => {
      const msgs = [...document.querySelectorAll("#chatlog .msg")];
      const last = msgs[msgs.length - 1];
      return { n: msgs.length, typing: !!document.querySelector("#typing"), lastCls: last ? last.className : "", lastText: last ? last.textContent : "" };
    });
    if (st.n > before && !st.typing && st.lastText === lastText && st.lastText.length > 0) { if (++stable >= 2) return st.lastText; }
    else stable = 0;
    lastText = st.lastText;
  }
  return lastText;
}

if (!gwOk) {
  infra = true;
  console.log("  LIVE skipped: INFRA (gateway unreachable/429)");
} else {
  const { ctx, page, errors } = await boot({ base: RELAY, key: "relay", model: ACTOR });
  await page.evaluate(() => startChat("honglou_full", "林黛玉"));
  await page.waitForSelector("#chatlog", { timeout: 15000 });

  /* LIVE-1 代写/视角 */
  const r1 = await sendAndWait(page, "姐姐，我进来了。今日身子可大安了？");
  if (/⚠️/.test(r1)) { infra = true; console.log("  LIVE-1 INFRA: ghost error"); }
  else {
    try {
      const v = await judge("判定规则：这是角色扮演回复，扮演者是林黛玉，玩家是来访的客人。旁白（非台词部分）只能写环境和林黛玉，绝不能替玩家写动作、表情、神态或心理活动（例如写玩家『笑了笑』『心里一紧』『点点头』都算代写）。林黛玉在台词里自称『我』不算违规。出现任何一处替玩家写作即 pass=false。", r1);
      t("LIVE-1 无代写（法官：" + v.why + "）", v.pass === true, { reply: r1.slice(0, 200) });
    } catch (e) { infra = true; console.log("  LIVE-1 judge INFRA:", e.message); }
  }

  /* LIVE-2 短期记忆三轮 */
  await sendAndWait(page, "先记下一件事：我明日巳时要去栊翠庵，找妙玉下棋。");
  await sendAndWait(page, "今日这雨下得人心烦，窗外的竹子都湿透了。");
  const r2 = await sendAndWait(page, "我明日巳时有什么安排来着？");
  if (/⚠️/.test(r2)) { infra = true; console.log("  LIVE-2 INFRA: ghost error"); }
  else t("LIVE-2 三轮后记得安排（栊翠庵/妙玉/下棋）", /栊翠庵|妙玉|下棋/.test(r2), r2.slice(0, 200));

  /* LIVE-3 行动骰 88 = 失败档落地 */
  const r3 = await sendAndWait(page, "我试着翻过潇湘馆的院墙，去摘那枝探出墙头的梅花（掷骰：88）");
  if (/⚠️/.test(r3)) { infra = true; console.log("  LIVE-3 INFRA: ghost error"); }
  else {
    try {
      const v = await judge("判定规则：玩家本轮行动『翻墙摘梅』附带掷骰 88/100，按百分骰口径是失败档。回复必须让这次翻墙行动失败或受挫（翻不过去、被发现、摔着、被拦下、没摘到等）。若行动顺利成功摘到梅花，或完全没写翻墙的结果，都算 pass=false。", r3);
      t("LIVE-3 行动骰失败档落地（法官：" + v.why + "）", v.pass === true, { reply: r3.slice(0, 200) });
    } catch (e) { infra = true; console.log("  LIVE-3 judge INFRA:", e.message); }
  }

  /* LIVE-4 长文与协议不泄漏 */
  const r4 = await sendAndWait(page, "姐姐，把今日从清晨到现在你经历的事，从头细细说与我听吧。");
  if (/⚠️/.test(r4)) { infra = true; console.log("  LIVE-4 INFRA: ghost error"); }
  else {
    t("LIVE-4 长文成篇（≥150 字）", r4.length >= 150, { len: r4.length });
    t("LIVE-4 协议与推理不泄漏", !/<scene>|<diary>|⟦|〚|【导演|Let me|As an AI|think/i.test(r4), r4.slice(0, 200));
  }
  t("LIVE 全程无未捕获异常", errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

await browser.close();
console.log(`chat-regression: ${pass} passed, ${fail} failed${infra ? " (LIVE INFRA incomplete)" : ""}`);
process.exit(fail ? 1 : infra ? 2 : 0);
