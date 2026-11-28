/* 蒸馏管理回归（2026-11-28 用户要求）：剧本包多选删除/全部删除（含半成品），
 * 以及按字段重蒸（勾字段+写理由 → 理由进提示词 → 只换被勾字段）。
 * 假 DISTILL_LLM.chat 驱动真实向导与重蒸执行器。 */
import { chromium, devices } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => { cond ? pass++ : fail++; console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "").slice(0, 260)}`); };

const NOVEL = [
  "沈砚秋推开窗，看着江面。沈砚秋是临江沈家的长子，自幼习武。顾晚舟端着茶走进来，顾晚舟笑道：砚秋，今日又起这么早。",
  "沈砚秋接过茶，对顾晚舟说：晚舟，昨日的事还没了结。顾晚舟点头，顾晚舟说：我都听你的。沈砚秋沉吟片刻，沈砚秋道：那便今夜动手。",
  "夜里，沈砚秋带着顾晚舟翻墙进了后园。顾晚舟低声问：砚秋，你可有把握？沈砚秋答：有。顾晚舟便不再多言，跟在沈砚秋身后。",
].join("\n");

function fakeInstaller() {
  window.__phase = "v1";
  window.__guidance = "";
  const CHARS = { characters: [
    { name: "沈砚秋", aliases: [], importance: 9, reason: "主角" },
    { name: "顾晚舟", aliases: [], importance: 7, reason: "配角" },
  ] };
  DISTILL_LLM.chat = async function(messages) {
    const sys = (messages.find(m => m.role === "system") || {}).content || "";
    const usr = (messages.find(m => m.role === "user") || {}).content || "";
    if (sys.indexOf("角色识别器") >= 0) return { content: JSON.stringify(CHARS) };
    if (sys.indexOf("去重器") >= 0) return { content: JSON.stringify(CHARS) };
    if (sys.indexOf("蒸馏规划师") >= 0) return { content: JSON.stringify({ reasons: {} }) };
    let req = null;
    try { req = JSON.parse(usr); } catch (e) {}
    if (req && req.excerpt && req.characters && req.characters.length) {
      const name = req.characters[0];
      if (window.__phase === "v2") {
        if (sys.indexOf("重蒸要求") >= 0) window.__guidance = sys;
        return { content: "- core_identity: " + name + "是被重写的身份不应采用\n- core_traits: 果断, 多疑\n- speech_style: 言简意赅\n" };
      }
      return { content: "- core_identity: " + name + "是临江一带的关键人物。\n- core_traits: 沉稳, 果断\n- speech_style: 言简意赅\n- appearance_feature: 身形挺拔，眉目清正\n" };
    }
    return { content: "{}" };
  };
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", e => errors.push(e.message));
page.on("dialog", d => d.accept().catch(() => {}));
await page.addInitScript(() => { try {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
} catch (e) {} });
await page.goto(BASE);
await page.waitForFunction(() => typeof setNav === "function", null, { timeout: 15000 });
await page.evaluate(() => setNav("distill"));
await page.waitForFunction(() => typeof DISTILL_UI !== "undefined" && !!document.getElementById("d_file"), null, { timeout: 20000 });
await page.evaluate(fakeInstaller);

async function wizard(fileName) {
  await page.setInputFiles("#d_file", { name: fileName, mimeType: "text/plain", buffer: Buffer.from(NOVEL, "utf8") });
  await page.waitForFunction(() => !document.getElementById("d_next0").disabled, null, { timeout: 10000 });
  await page.tap("#d_next0");
  await page.waitForSelector("#d_depth", { timeout: 10000 });
  await page.selectOption("#d_depth", "quick");
  await page.tap("#d_todiscover");
  await page.waitForSelector("[data-char]", { timeout: 30000 });
  await page.tap("#d_plan");
  await page.waitForSelector("#d_confirm", { timeout: 20000 });
  await page.tap("#d_confirm");
  await page.waitForFunction(() => {
    const pkgs = DISTILL_PACKAGE.listPackages();
    const p = pkgs[pkgs.length - 1];
    return p && DISTILL_PACKAGE.listCharacterCards(p.id).filter(c => c.hasCard).length >= 2;
  }, null, { timeout: 40000 });
  await page.waitForSelector("[data-dact='pkgSelMode']", { timeout: 20000 });
}
const pkgCount = () => page.evaluate(() => DISTILL_PACKAGE.listPackages().length);

/* 两个包 */
await wizard("测试小说.txt");
await page.tap("[data-dact='backToUpload']");
await page.waitForSelector("#d_file", { timeout: 10000 });
await wizard("测试小说二.txt");
t("建成两个剧本包", (await pkgCount()) === 2);

/* 删除所选 */
await page.tap("[data-dact='pkgSelMode']");
await page.waitForSelector("[data-dact='togglePkgSel']", { timeout: 10000 });
await page.tap("[data-dact='togglePkgSel']");
await page.tap("[data-dact='pkgDelSel']");
await page.waitForFunction(() => DISTILL_PACKAGE.listPackages().length === 1, null, { timeout: 10000 });
t("删除所选：剩一个包", (await pkgCount()) === 1);

/* 删除全部 */
await page.tap("[data-dact='pkgSelMode']");
await page.waitForSelector("[data-dact='pkgDelAll']", { timeout: 10000 });
await page.tap("[data-dact='pkgDelAll']");
await page.waitForFunction(() => DISTILL_PACKAGE.listPackages().length === 0, null, { timeout: 10000 });
t("删除全部：包清空", (await pkgCount()) === 0);

/* 重蒸：重建一包 → 角色页 → 勾 core_traits + 理由 → 只换该字段 */
await page.evaluate(() => DISTILL_UI.showHome());
await page.waitForSelector("#d_file", { timeout: 10000 });
await wizard("测试小说.txt");
const pkgId = await page.evaluate(() => DISTILL_PACKAGE.listPackages()[0].id);
const before = await page.evaluate(id => DISTILL_PACKAGE.getCharacterCard(id, "沈砚秋")._distill, pkgId);
await page.tap("[data-dact='openPackage']");
await page.waitForSelector("[data-dact='openCharacter']", { timeout: 10000 });
await page.tap("[data-dact='openCharacter'][data-dname='沈砚秋']");
await page.waitForSelector("[data-dact='openRedo']", { timeout: 10000 });
await page.tap("[data-dact='openRedo']");
await page.waitForSelector("[data-redofield='core_traits']", { timeout: 10000 });
await page.check("[data-redofield='core_traits']");
await page.fill("#d_redo_reason", "性格写得太扁平，没写出他的多疑");
await page.evaluate(() => { window.__phase = "v2"; });
await page.tap("[data-dact='startRedo']");
await page.waitForFunction(id => {
  const c = DISTILL_PACKAGE.getCharacterCard(id, "沈砚秋");
  return c && String(c._distill.core_traits || "").includes("多疑");
}, pkgId, { timeout: 40000 });
const after = await page.evaluate(id => DISTILL_PACKAGE.getCharacterCard(id, "沈砚秋")._distill, pkgId);
t("被勾字段已换新值", String(after.core_traits).includes("多疑"), after.core_traits);
t("未勾字段保留旧值（身份没被重写）", after.core_identity === before.core_identity, { before: before.core_identity, after: after.core_identity });
const guidance = await page.evaluate(() => window.__guidance);
t("理由与字段进了重蒸提示词", guidance.includes("重蒸要求") && guidance.includes("没写出他的多疑") && guidance.includes("core_traits"), guidance.slice(-200));
t("全程无未捕获异常", errors.length === 0, errors.slice(0, 3));

await browser.close();
console.log(`distill-manage: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
