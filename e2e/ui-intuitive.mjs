/* UI 直观性修复回归（2026-12-03）：蒸馏「下一步」未选文件禁用+灰化、选文件/返回后点亮；
 * 蒸馏文案去黑话；写卡页双入口合并为一张卡两种方式、英文占位符清除、空状态区不占位。 */
import { chromium, devices } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => { cond ? pass++ : fail++; console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "").slice(0, 260)}`); };
const NOVEL = "沈砚秋推开窗，看着江面。沈砚秋是临江沈家的长子，自幼习武。顾晚舟端着茶走进来，顾晚舟笑道：砚秋，今日又起这么早。";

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

/* ---------- 蒸馏 ---------- */
await page.evaluate(() => setNav("distill"));
await page.waitForFunction(() => typeof DISTILL_UI !== "undefined" && !!document.getElementById("d_next0"), null, { timeout: 20000 });
let r = await page.evaluate(() => {
  const b = document.getElementById("d_next0");
  const cs = getComputedStyle(b);
  return { disabled: b.disabled, opacity: parseFloat(cs.opacity), filter: cs.filter,
    intro: document.querySelector("#view .card").textContent };
});
t("未选文件: 下一步 disabled", r.disabled === true, r);
t("未选文件: 按钮灰化 (opacity<1)", r.opacity < 1, r);
t("介绍文案已去黑话", r.intro.includes("生成走你在设置里配的模型接口") && !r.intro.includes("LLM") && !r.intro.includes("API"), r.intro.slice(0, 80));

await page.setInputFiles("#d_file", { name: "测试小说.txt", mimeType: "text/plain", buffer: Buffer.from(NOVEL, "utf8") });
await page.waitForFunction(() => !document.getElementById("d_next0").disabled, null, { timeout: 10000 });
r = await page.evaluate(() => { const b = document.getElementById("d_next0"); return { opacity: parseFloat(getComputedStyle(b).opacity) }; });
t("选文件后: 下一步点亮 (opacity=1)", r.opacity === 1, r);

await page.tap("#d_next0");
await page.waitForSelector("#d_back2", { timeout: 10000 });
await page.tap("#d_back2");
await page.waitForFunction(() => !!document.getElementById("d_next0"), null, { timeout: 10000 });
r = await page.evaluate(() => {
  const b = document.getElementById("d_next0");
  return { disabled: b.disabled, dz: document.getElementById("d_dropzone").className,
    main: document.getElementById("d_dzmain").textContent, info: document.getElementById("d_fileinfo").textContent };
});
t("返回第 0 步: 书在手, 下一步仍点亮", r.disabled === false, r);
t("返回第 0 步: 上传区呈已选态且显示书名", r.dz.includes("has-file") && r.main.includes("测试小说") && r.info.includes("字"), r);

/* ---------- 写卡页 ---------- */
await page.evaluate(() => showWriter());
await page.waitForFunction(() => !!document.getElementById("gen_tab_vibe"), null, { timeout: 10000 });
r = await page.evaluate(() => {
  const cards = Array.from(document.querySelectorAll("#view .card .secttl")).map(e => e.textContent);
  const bodyText = document.getElementById("view").textContent;
  const vs = document.getElementById("vibe_status"), qs = document.getElementById("qg_status");
  return { cards, hasOldTitles: bodyText.includes("AI 生成角色") || bodyText.includes("一键生成角色卡"),
    hasEnglish: bodyText.includes("Describe your character"),
    vibeVisible: document.getElementById("gen_pane_vibe").style.display !== "none",
    quickVisible: document.getElementById("gen_pane_quick").style.display !== "none",
    vibeStatusHidden: getComputedStyle(vs).display === "none",
    qgStatusHidden: getComputedStyle(qs).display === "none",
    vibeBtn: !!document.getElementById("vibe_btn"), desc: !!document.getElementById("vibe_desc") };
});
t("写卡页只剩一张生成卡, 标题为「生成角色卡」", r.cards.filter(c => c.includes("生成角色卡")).length === 1 && !r.hasOldTitles, r.cards);
t("英文占位符已清除", !r.hasEnglish);
t("默认显示一句话描述 pane, 名字+设定 pane 隐藏", r.vibeVisible && !r.quickVisible, r);
t("空状态区不占位 (vibe/qg status 均 display:none)", r.vibeStatusHidden && r.qgStatusHidden, r);
t("一句话描述入口在 (vibe_desc/vibe_btn)", r.vibeBtn && r.desc);

await page.tap("#gen_tab_quick");
r = await page.evaluate(() => ({
  vibeVisible: document.getElementById("gen_pane_vibe").style.display !== "none",
  quickVisible: document.getElementById("gen_pane_quick").style.display !== "none",
  qgName: !!document.getElementById("qg_name"), qgPremise: !!document.getElementById("qg_premise"),
  qgBtn: !!document.getElementById("qg_btn"), tabQuickActive: !document.getElementById("gen_tab_quick").className.includes("ghost") }));
t("切到名字+设定: pane 互换, 入口齐全 (qg_name/qg_premise/qg_btn)", !r.vibeVisible && r.quickVisible && r.qgName && r.qgPremise && r.qgBtn, r);
t("切到名字+设定: tab 高亮跟随", r.tabQuickActive, r);

await page.tap("#gen_tab_vibe");
r = await page.evaluate(() => document.getElementById("gen_pane_vibe").style.display !== "none" && !!document.getElementById("vibe_btn"));
t("切回一句话描述: pane 与入口恢复", r === true);

t("无页面错误", errors.length === 0, errors.slice(0, 3));
console.log(`ui-intuitive e2e: ${pass} pass, ${fail} fail`);
await browser.close();
process.exit(fail ? 1 : 0);
