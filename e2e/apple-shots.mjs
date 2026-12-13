/* Apple UI 打磨截图对比：360x800 × 深(moye)/浅(xuanzhi) × 核心页面。
 * 用法：SHOTS_OUT=~/workspace/quick/apple-ui/shots-before bash e2e/run-shots.sh
 * 种子口径同 specs.mjs / cast-collect.mjs / tongxiu.mjs（nd_onboarded、saveHist、createPackage、nd_study_courses）。 */
import { chromium, devices } from "playwright";
import fs from "fs";
import path from "path";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const OUT = process.env.SHOTS_OUT || path.join(process.env.HOME, "workspace/quick/apple-ui/shots-before");
fs.mkdirSync(OUT, { recursive: true });
const THEMES = (process.env.SHOTS_THEMES || "moye,xuanzhi").split(",");
const LONG = "那年春天来得迟，桃花开到三月末才见了影子。她站在廊下，看雨丝斜斜地织进院子里的青砖缝，忽然想起许多年前的一个下午。".repeat(3);

const browser = await chromium.launch();
const log = [];

async function freshPage(theme) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("nd_onboarded", "1");
      localStorage.setItem("nd_immguide", "1");
      const kps = Array.from({ length: 4 }, (_, i) => ({
        id: "kp" + (i + 1), title: ["主效应与交互", "条件效果", "自由度分配", "正交表"][i],
        steps: [{ id: "kp" + (i + 1) + "s1", visual: "interaction", focus: "bl_ah",
          question: "B 低时，A 从低到高让结果从 10 变到 6。变化量是多少？",
          expect: { type: "number", values: [-4], tolerance: 0.1 }, hints: ["后一个数 − 前一个数。"],
          explain: "10→6 是 −4。", verify: { question: "复述变化量？", expect: { type: "number", values: [-4] } } }]
      }));
      localStorage.setItem("nd_study_courses", JSON.stringify([{ version: 1, id: "import-shots", title: "实验设计 · 交互作用与正交表",
        builtin: false, tutor: "吴用", intro: "导入教材。", outro: "收工。", sections: [{ id: "s1", title: "第一章", text: "正文" }],
        kps, status: "ready", goalType: "study", createdAt: Date.now(), updatedAt: Date.now(), charCount: 6, chunkMax: 4000, sourceType: "paste" }]));
    } catch (e) {}
  });
  const page = await ctx.newPage();
  page.on("dialog", d => d.accept().catch(() => {}));
  const errs = [];
  page.on("pageerror", e => errs.push(e.message));
  await page.goto(BASE);
  await page.waitForFunction(() => typeof NAV !== "undefined" && typeof RP_THEME !== "undefined" && document.getElementById("view").innerHTML.length > 100, null, { timeout: 20000 });
  await page.evaluate((id) => RP_THEME.apply(id), theme);
  await page.waitForTimeout(300);
  return { ctx, page, errs };
}

async function shot(page, theme, name) {
  await page.waitForTimeout(500);
  const xs = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const f = path.join(OUT, `${name}-${theme}.png`);
  await page.screenshot({ path: f });
  log.push(`${name}-${theme}: hscroll=${xs}`);
}

async function step(theme, name, fn) {
  const { ctx, page, errs } = await freshPage(theme);
  try { await fn(page); await shot(page, theme, name); }
  catch (e) { log.push(`${name}-${theme}: ERROR ${String(e.message).slice(0, 160)}`); }
  if (errs.length) log.push(`${name}-${theme}: pageerror ${errs.slice(0, 2).join(" | ")}`);
  await ctx.close();
}

async function seedPkg(page) {
  await page.evaluate(() => setNav("distill"));
  await page.waitForFunction(() => typeof DISTILL_UI !== "undefined" && typeof DISTILL_PACKAGE !== "undefined", null, { timeout: 20000 });
  return page.evaluate(() => {
    var pkg = DISTILL_PACKAGE.createPackage("清安录");
    pkg.characters = [
      { name: "沈清安", aliases: [], importance: 9, count: 12, tier: "lead" },
      { name: "顾长歌", aliases: [], importance: 7, count: 8, tier: "lead" },
      { name: "小厮阿福", aliases: [], importance: 3, count: 4, tier: "supporting" },
    ];
    pkg.distillModes = { "沈清安": "full", "顾长歌": "full", "小厮阿福": "batch" };
    DISTILL_PACKAGE.updatePackage(pkg);
    [["沈清安", "沉静克制，心有丘壑"], ["顾长歌", "少年意气，嘴硬心软"]].forEach(function (c) {
      DISTILL_PACKAGE.saveCharacterCard(pkg.id, c[0], { name: c[0], description: c[0] + "，世家旧人，身负旧案。", personality: c[1], first_mes: "",
        _distill: { core_identity: c[0] + "的身份", core_traits: c[1], speech_style: "言简意赅" } });
    });
    DISTILL_PACKAGE.saveData(pkg.id, "cast", { v: 1, members: [{ name: "小厮阿福", aliases: [], tier: "supporting", brief: "沈府小厮", voice: "絮叨", traits: "机灵", redline: "不背主", bonds: [], lines: [], appears: { chunks: 2, mentions: 0 }, source: "card", evidence: "ok" }] });
    return pkg.id;
  });
}

for (const th of THEMES) {
  await step(th, "01-home", async (p) => { await p.evaluate(() => setNav("product")); });
  await step(th, "02-char", async (p) => {
    await p.evaluate(() => { if (typeof charDetail === "function") charDetail("honglou_full", "林黛玉"); else throw new Error("no charDetail"); });
  });
  await step(th, "03-chat", async (p) => {
    await p.evaluate(() => chatWith("honglou_full", "林黛玉"));
    const op = p.locator("#opensheet.on .opitem").first();
    await p.waitForSelector("#opensheet.on .opitem", { timeout: 8000 }).catch(() => {});
    if (await op.count()) await op.tap();
    await p.waitForSelector("#cfy_yes", { timeout: 800 }).catch(() => {});
    if (await p.locator("#cfy_yes").count()) await p.locator("#cfy_yes").tap();
    await p.waitForSelector("#chatlog .msg", { timeout: 15000 });
    await p.evaluate((long) => {
      saveHist("nd_chat_honglou_full_林黛玉", [
        { role: "user", content: "后来呢？" },
        { role: "assistant", content: "*她垂下眼，指尖拨着帕子上的流苏。*\n\n" + long },
        { role: "user", content: "再讲讲那天院子里的事。" },
        { role: "assistant", content: "好，我慢慢讲给你听。" },
      ]);
      __chatRenderSig = null; renderChat(true);
    }, LONG);
  });
  await step(th, "04-pack", async (p) => { const id = await seedPkg(p); await p.evaluate((i) => DISTILL_UI.openPackage(i), id); });
  await step(th, "05-pkgchar", async (p) => { const id = await seedPkg(p); await p.evaluate((i) => DISTILL_UI.openCharacter(i, "沈清安"), id); });
  await step(th, "06-me", async (p) => { await p.evaluate(() => setNav("me")); });
  await step(th, "07-create", async (p) => { await p.evaluate(() => setNav("create")); });
  await step(th, "08-tongxiu", async (p) => { await p.evaluate(() => showStudy()); });
  await step(th, "09-chatpicker", async (p) => { await p.evaluate(() => { CHAT.name = null; setNav("chat"); }); });
}
await browser.close();
fs.writeFileSync(path.join(OUT, "_log.txt"), log.join("\n") + "\n");
console.log(log.join("\n"));
