/* 蒸馏切页/分阶段保存/续蒸回归（2026-11-28 用户真机实报）：
 * 场景一：蒸馏中切页 → 回来落主页（上传+剧本包，2026-11-28 晚用户改版口径：
 * 不被进度页劫持），主页下方有实时进度条，点条进详情；单个角色蒸完立即落卡。
 * 场景二：蒸到一半 App 重启（reload）→ 上传页有未完成横幅；重传同一文件
 * 一键续蒸，已蒸的角色不重跑，完成后会话记录清除。
 * DISTILL_LLM.chat 用假实现驱动（顾晚舟挂起），其余全走真实 UI/核心/包存储。
 * 注意：listCharacterCards 返回的是「发现名单」条目，是否有卡看 hasCard。 */
import { chromium, devices } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => { cond ? pass++ : fail++; console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "").slice(0, 260)}`); };

const NOVEL = [
  "沈砚秋推开窗，看着江面。沈砚秋是临江沈家的长子，自幼习武。顾晚舟端着茶走进来，顾晚舟笑道：砚秋，今日又起这么早。",
  "沈砚秋接过茶，对顾晚舟说：晚舟，昨日的事还没了结。顾晚舟点头，顾晚舟说：我都听你的。沈砚秋沉吟片刻，沈砚秋道：那便今夜动手。",
  "夜里，沈砚秋带着顾晚舟翻墙进了后园。顾晚舟低声问：砚秋，你可有把握？沈砚秋答：有。顾晚舟便不再多言，跟在沈砚秋身后。",
].join("\n");

function fakeInstaller(hangB) {
  window.__releaseB = !hangB;
  const CHARS = { characters: [
    { name: "沈砚秋", aliases: [], importance: 9, reason: "主角" },
    { name: "顾晚舟", aliases: [], importance: 7, reason: "配角" },
  ] };
  DISTILL_LLM.chat = async function(messages) {
    const sys = (messages.find(m => m.role === "system") || {}).content || "";
    const usr = (messages.find(m => m.role === "user") || {}).content || "";
    if (sys.indexOf("角色识别器") >= 0) return { content: JSON.stringify(CHARS) };
    if (sys.indexOf("去重器") >= 0) return { content: JSON.stringify(CHARS) };
    if (sys.indexOf("蒸馏规划师") >= 0) return { content: JSON.stringify({ reasons: { "沈砚秋": "主角", "顾晚舟": "配角" } }) };
    let req = null;
    try { req = JSON.parse(usr); } catch (e) {}
    if (req && req.excerpt && req.characters && req.characters.length) {
      const name = req.characters[0];
      if (name === "顾晚舟" && hangB) {
        const t0 = Date.now();
        while (!window.__releaseB && Date.now() - t0 < 60000) await new Promise(r => setTimeout(r, 200));
      }
      return { content: "- core_identity: " + name + "是临江一带的关键人物。\n- core_traits: 沉稳, 果断\n- speech_style: 言简意赅\n- appearance_feature: 身形挺拔，眉目清正\n" };
    }
    return { content: "{}" };
  };
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });

async function bootPage() {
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
  return { page, errors };
}
async function driveWizard(page) {
  await page.setInputFiles("#d_file", { name: "测试小说.txt", mimeType: "text/plain", buffer: Buffer.from(NOVEL, "utf8") });
  await page.waitForFunction(() => !document.getElementById("d_next0").disabled, null, { timeout: 10000 });
  await page.tap("#d_next0");
  await page.waitForSelector("#d_depth", { timeout: 10000 });
  await page.selectOption("#d_depth", "quick");
  await page.tap("#d_todiscover");
  await page.waitForSelector("[data-char]", { timeout: 30000 });
  await page.tap("#d_plan");
  await page.waitForSelector("#d_confirm", { timeout: 20000 });
  await page.tap("#d_confirm");
}

/* ---------- 场景一：分阶段保存 + 切页不丢 ---------- */
console.log("scenario 1: staged save + nav away/back");
{
  const { page, errors } = await bootPage();
  await page.evaluate(fakeInstaller, true);
  await driveWizard(page);
  let staged = true;
  try { await page.waitForFunction(() => {
    const pkgs = DISTILL_PACKAGE.listPackages();
    return pkgs.length && DISTILL_PACKAGE.listCharacterCards(pkgs[pkgs.length - 1].id).filter(c => c.hasCard).length >= 1;
  }, null, { timeout: 20000 }); }
  catch (e) { staged = false; }
  t("分阶段保存：先蒸完的角色立即成卡（不等整轮结束）", staged);
  await page.evaluate(() => setNav("create"));
  await page.waitForTimeout(400);
  await page.evaluate(() => setNav("distill"));
  await page.waitForTimeout(400);
  const navState = await page.evaluate(() => ({
    stages: !!document.getElementById("d_stages"),
    dropzone: !!document.getElementById("d_file"),
    strip: !!document.querySelector("[id^=\"d_strip_msg_\"]"),
    stripText: (document.querySelector("[id^=\"d_strip_msg_\"]") || {}).textContent || "",
  }));
  t("切页回来落主页（不被进度页劫持）", navState.dropzone && !navState.stages, navState);
  t("主页下方有蒸馏进度条且带实时文案", navState.strip && navState.stripText.length > 0, navState);
  await page.tap("[data-dact='openProgress']");
  await page.waitForTimeout(300);
  const detail = await page.evaluate(() => ({
    stages: !!document.getElementById("d_stages"),
    msg: (document.getElementById("d_msg") || {}).textContent || "",
  }));
  t("点进度条进详情页（阶段+进度都在）", detail.stages && detail.msg.length > 0, detail);
  await page.evaluate(() => DISTILL_UI.showHome());
  await page.waitForTimeout(300);
  const backHome = await page.evaluate(() => !!document.querySelector("[id^=\"d_strip_msg_\"]"));
  t("从详情回主页后进度条还在", backHome);
  await page.evaluate(() => { window.__releaseB = true; });
  let done2 = true;
  try { await page.waitForFunction(() => {
    const pkgs = DISTILL_PACKAGE.listPackages();
    return pkgs.length && DISTILL_PACKAGE.listCharacterCards(pkgs[pkgs.length - 1].id).filter(c => c.hasCard).length >= 2;
  }, null, { timeout: 40000 }); } catch (e) { done2 = false; }
  t("整轮完成后两张卡齐全", done2);
  t("场景一无未捕获异常", errors.length === 0, errors.slice(0, 3));
  await page.close();
}

/* ---------- 场景二：重启后续蒸 ---------- */
console.log("scenario 2: restart + resume");
{
  const { page, errors } = await bootPage();
  await page.evaluate(fakeInstaller, true);
  await driveWizard(page);
  let staged = true;
  try { await page.waitForFunction(() => {
    const pkgs = DISTILL_PACKAGE.listPackages();
    return pkgs.length && DISTILL_PACKAGE.listCharacterCards(pkgs[pkgs.length - 1].id).filter(c => c.hasCard).length >= 1;
  }, null, { timeout: 20000 }); } catch (e) { staged = false; }
  t("重启前：第一个角色已落卡", staged);
  /* 模拟 App 被杀/重启：reload 后 JS 状态全失，只剩 localStorage */
  await page.reload();
  await page.waitForFunction(() => typeof setNav === "function", null, { timeout: 15000 });
  await page.evaluate(() => setNav("distill"));
  await page.waitForFunction(() => typeof DISTILL_UI !== "undefined" && !!document.getElementById("d_file"), null, { timeout: 20000 });
  const banner = await page.evaluate(() => {
    const slot = document.getElementById("d_resume_slot");
    return slot ? slot.textContent : "";
  });
  t("重启后上传页有未完成横幅（含已完成数）", /未完成/.test(banner) && /1\/2/.test(banner), banner.slice(0, 120));
  await page.evaluate(fakeInstaller, false);
  await page.setInputFiles("#d_file", { name: "测试小说.txt", mimeType: "text/plain", buffer: Buffer.from(NOVEL, "utf8") });
  await page.waitForSelector("[data-dact='resumeDistill']", { timeout: 10000 });
  await page.tap("[data-dact='resumeDistill']");
  let resumed = true;
  try { await page.waitForFunction(() => {
    const pkgs = DISTILL_PACKAGE.listPackages();
    return pkgs.length && DISTILL_PACKAGE.listCharacterCards(pkgs[pkgs.length - 1].id).filter(c => c.hasCard).length >= 2;
  }, null, { timeout: 40000 }); } catch (e) { resumed = false; }
  t("一键续蒸完成两张卡", resumed);
  await page.waitForFunction(() => !localStorage.getItem("nd_distill_session"), null, { timeout: 20000 }).catch(() => {});
  const sessGone = await page.evaluate(() => !localStorage.getItem("nd_distill_session"));
  t("完成后会话记录清除", sessGone);
  t("场景二无未捕获异常", errors.length === 0, errors.slice(0, 3));
  await page.close();
}

await browser.close();
console.log(`distill-resume: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
