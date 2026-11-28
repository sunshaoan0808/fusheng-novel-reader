// e2e: 多剧本同时后台蒸馏 —— 两本书并行开跑, 状态互不踩, 卡各落各的包。
// 假 LLM 按正文内容分发两本书的角色; 两本书各挂住第二个角色, 分步放行。
import { chromium, devices } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/www/index.html";
let pass = 0, fail = 0; const fails = [];
function t(name, cond, extra) {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; fails.push(name); console.log("  FAIL", name, extra ? JSON.stringify(extra).slice(0, 400) : ""); }
}

const NOVEL_A = [
  "沈砚秋推开临渊城的城门，沈砚秋怀里抱着一摞旧账册。沈砚秋是来查账的，沈砚秋不是来游山玩水的。",
  "顾晚舟站在城楼上看着沈砚秋，顾晚舟笑道：沈姑娘，临渊的账可不好查。顾晚舟摇着扇子，顾晚舟又说：你可想清楚了。",
  "沈砚秋抬头回道：查不查得清是沈砚秋的事。沈砚秋把账册紧了紧，沈砚秋转身走进街市。顾晚舟望着沈砚秋的背影，顾晚舟对小厮说：盯着沈砚秋，别让沈砚秋出事。",
].join("\n");
const NOVEL_B = [
  "林知秋站在青梧镇的桥头，林知秋手里捏着一封没有落款的信。林知秋看了三天，林知秋还是看不懂。",
  "苏晚晴撑着油纸伞走近，苏晚晴轻声说：知秋，这封信你都看了三天了。苏晚晴叹了口气，苏晚晴又说：别一个人扛。",
  "林知秋把信折好收进袖中，林知秋说：晚晴，有些事知道了反而睡不着。林知秋跟苏晚晴并肩往镇里走，苏晚晴忽然停下脚步，苏晚晴说：林知秋，你听，今夜的更声多了一下。",
].join("\n");

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"] });
await ctx.addInitScript(() => { try {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
} catch (e) {} });
const page = await ctx.newPage();
page.setDefaultTimeout(30000);
setTimeout(() => { console.log("[distill-parallel] WATCHDOG 8min, force exit"); process.exit(2); }, 480000);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e && e.message || e)));

async function installFakeLLM() {
  await page.evaluate(() => {
    window.__installFake = () => {
      if (typeof DISTILL_LLM === "undefined" || !DISTILL_LLM.chat) return false;
      // 契约与 distill-resume 的假实现一致: 返回 {content}, 蒸馏请求是纯 JSON 的 user 消息,
      // 蒸馏应答用 md 字段行。按 user 内容里的书名人物区分 A/B 两本书。
      DISTILL_LLM.chat = async function (messages) {
        const sys = (messages.find((m) => m.role === "system") || {}).content || "";
        const usr = (messages.find((m) => m.role === "user") || {}).content || "";
        const isB = usr.indexOf("林知秋") >= 0;
        const chars = isB
          ? [{ name: "林知秋", aliases: [], importance: 9, reason: "主角" }, { name: "苏晚晴", aliases: [], importance: 7, reason: "配角" }]
          : [{ name: "沈砚秋", aliases: [], importance: 9, reason: "主角" }, { name: "顾晚舟", aliases: [], importance: 7, reason: "配角" }];
        if (sys.indexOf("角色识别器") >= 0) return { content: JSON.stringify({ characters: chars }) };
        if (sys.indexOf("去重器") >= 0) return { content: JSON.stringify({ characters: chars }) };
        if (sys.indexOf("蒸馏规划师") >= 0) return { content: JSON.stringify({ reasons: { "沈砚秋": "主角", "顾晚舟": "配角", "林知秋": "主角", "苏晚晴": "配角" } }) };
        let req = null;
        try { req = JSON.parse(usr); } catch (e) {}
        if (req && req.excerpt && req.characters && req.characters.length) {
          const name = req.characters[0];
          // A 书的顾晚舟挂 __releaseB, B 书的苏晚晴挂 __releaseC
          const flag = name === "顾晚舟" ? "__releaseB" : name === "苏晚晴" ? "__releaseC" : null;
          if (flag) {
            const t0 = Date.now();
            while (!window[flag] && Date.now() - t0 < 300000) await new Promise((r) => setTimeout(r, 200));
          }
          return { content: "- core_identity: " + name + "是故事里的关键人物。\n- core_traits: 沉稳, 果断\n- speech_style: 言简意赅\n- appearance_feature: 身形挺拔，眉目清正\n" };
        }
        return { content: "{}" };
      };
      return true;
    };
  });
  await page.waitForFunction(() => window.__installFake && window.__installFake(), null, { timeout: 20000 });
}

async function driveWizard(novel, fname) {
  await page.setInputFiles("#d_file", { name: fname, mimeType: "text/plain", buffer: Buffer.from(novel, "utf8") });
  await page.waitForTimeout(600);
  await page.tap("#d_next0");
  await page.waitForTimeout(400);
  const quick = page.locator("#d_depth option[value='quick']");
  if (await quick.count()) await page.selectOption("#d_depth", "quick");
  await page.tap("#d_todiscover");
  await page.waitForFunction(() => document.querySelectorAll("[data-char]").length >= 2, null, { timeout: 30000 });
  await page.tap("#d_plan");
  await page.waitForTimeout(400);
  await page.tap("#d_confirm");
  await page.waitForTimeout(600);
}

function pkgCards(novelName) {
  return page.evaluate((nn) => {
    const pkgs = DISTILL_PACKAGE.listPackages().filter((p) => p.novel === nn);
    if (!pkgs.length) return null;
    return DISTILL_PACKAGE.listCharacterCards(pkgs[0].id)
      .filter((c) => c.hasCard).map((c) => c.name).sort();
  }, novelName);
}

try {
  console.log("[distill-parallel] boot");
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForTimeout(2500);
  await page.evaluate(() => setNav("distill"));
  await page.waitForTimeout(800);
  await installFakeLLM();

  console.log("[distill-parallel] A 书开跑");
  await driveWizard(NOVEL_A, "测试小说A.txt");
  let a1 = null;
  try { await page.waitForFunction(() => {
    const pkgs = DISTILL_PACKAGE.listPackages().filter((p) => p.novel === "测试小说A");
    return pkgs.length && DISTILL_PACKAGE.listCharacterCards(pkgs[0].id).some((c) => c.hasCard && c.name === "沈砚秋");
  }, null, { timeout: 45000 }); a1 = true; } catch (e) { a1 = false; }
  t("A 书第一个角色先落卡（顾晚舟仍挂起）", a1 === true);

  console.log("[distill-parallel] 回主页开 B 书（A 还在后台跑）");
  await page.evaluate(() => DISTILL_UI.showHome());
  await page.waitForTimeout(400);
  await driveWizard(NOVEL_B, "测试小说B.txt");
  let b1 = null;
  try { await page.waitForFunction(() => {
    const pkgs = DISTILL_PACKAGE.listPackages().filter((p) => p.novel === "测试小说B");
    return pkgs.length && DISTILL_PACKAGE.listCharacterCards(pkgs[0].id).some((c) => c.hasCard && c.name === "林知秋");
  }, null, { timeout: 45000 }); b1 = true; } catch (e) { b1 = false; }
  t("B 书在 A 未完成时也能开跑并落卡", b1 === true);

  await page.evaluate(() => DISTILL_UI.showHome());
  await page.waitForTimeout(400);
  const strips = await page.evaluate(() => document.querySelectorAll("[data-dact='openProgress']").length);
  t("主页同时有两条进度条（两本书都在跑）", strips === 2, { strips });

  const aCards1 = await pkgCards("测试小说A");
  const bCards1 = await pkgCards("测试小说B");
  t("A 包里只有 A 的卡（没被 B 串）", JSON.stringify(aCards1) === JSON.stringify(["沈砚秋"]), aCards1);
  t("B 包里只有 B 的卡（没被 A 串）", JSON.stringify(bCards1) === JSON.stringify(["林知秋"]), bCards1);

  console.log("[distill-parallel] 放行 B 的第二个角色");
  await page.evaluate(() => { window.__releaseC = true; });
  let bDone = null;
  try { await page.waitForFunction(() => {
    const pkgs = DISTILL_PACKAGE.listPackages().filter((p) => p.novel === "测试小说B");
    return pkgs.length && DISTILL_PACKAGE.listCharacterCards(pkgs[0].id).filter((c) => c.hasCard).length >= 2;
  }, null, { timeout: 45000 }); bDone = true; } catch (e) { bDone = false; }
  t("B 书先跑完（A 仍挂起，互不阻塞）", bDone === true);
  const aCards2 = await pkgCards("测试小说A");
  t("B 完工时 A 包仍只有一张卡（A 还在跑）", JSON.stringify(aCards2) === JSON.stringify(["沈砚秋"]), aCards2);

  console.log("[distill-parallel] 放行 A 的第二个角色");
  await page.evaluate(() => { window.__releaseB = true; });
  let aDone = null;
  try { await page.waitForFunction(() => {
    const pkgs = DISTILL_PACKAGE.listPackages().filter((p) => p.novel === "测试小说A");
    return pkgs.length && DISTILL_PACKAGE.listCharacterCards(pkgs[0].id).filter((c) => c.hasCard).length >= 2;
  }, null, { timeout: 45000 }); aDone = true; } catch (e) { aDone = false; }
  t("A 书随后跑完", aDone === true);
  const aFinal = await pkgCards("测试小说A");
  const bFinal = await pkgCards("测试小说B");
  t("A 包最终两张卡齐全", JSON.stringify(aFinal) === JSON.stringify(["沈砚秋", "顾晚舟"].sort()), aFinal);
  t("B 包最终两张卡齐全", JSON.stringify(bFinal) === JSON.stringify(["林知秋", "苏晚晴"].sort()), bFinal);

  t("全程无 pageerror", errors.length === 0, errors.slice(0, 3));
} catch (e) {
  fail++; console.log("  EXC", String(e && e.message || e).slice(0, 300));
} finally {
  await browser.close();
}
console.log(`[distill-parallel] ${pass} passed, ${fail} failed`);
if (fail) { console.log("FAILED:", fails.join(" | ")); process.exit(1); }
