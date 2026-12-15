/* 选角页「换一批」回归（2026-12-15 真机实报）：
 *   ① 分类计数错误：步军头领显示 2（实际李逵/武松/鲁智深 3 人）；分类须来自权威身份字段。
 *   ② 选中标签/点换一批后整页重渲把滚动弹回页首（内容跳位）；须保持滚动位置。
 * 用法：bash e2e/run.sh 后或起静态服务后：
 *   E2E_BASE=http://127.0.0.1:8901/index.html node e2e/huanpici.mjs */
import { chromium, devices } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  cond ? pass++ : fail++;
  console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "")}`);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.addInitScript(() => {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_home_v11", "0");
  localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
});
await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof setNav === "function" && document.querySelector("#view").innerHTML.length > 50, null, { timeout: 15000 });
await page.evaluate(() => setNav("chat"));
await page.waitForTimeout(700);

/* 1) 分类计数与筛选一致 */
const info = await page.evaluate(() => {
  const chips = [...document.querySelectorAll(".pickchip")].map((x) => {
    const m = x.textContent.trim().match(/^(.*?)\s*(\d+)$/);
    return m ? { tag: m[1], n: +m[2], text: x.textContent.trim() } : { tag: x.textContent.trim(), n: null, text: x.textContent.trim() };
  });
  const all = allChars();
  const check = chips.map((c) => {
    if (c.n === null) return { ...c, expect: all.length };
    if (c.tag === "全部") return { ...c, expect: all.length };
    const expect = all.filter((x) => charTagsOf(x.runId, x.name).indexOf(c.tag) >= 0).length;
    return { ...c, expect };
  });
  return { chips: check, bujun: charTagsOf("shuihu_full", "鲁智深"), linchong: charTagsOf("shuihu_full", "林冲") };
});
t("步军头领计数=3", info.chips.some((c) => c.tag === "步军头领" && c.n === 3), info.chips);
t("所有分类计数与筛选一致", info.chips.every((c) => c.n === c.expect), info.chips);
t("鲁智深归步军头领", info.bujun.indexOf("步军头领") >= 0, info.bujun);
t("林冲归马军头领", info.linchong.indexOf("马军头领") >= 0, info.linchong);

/* 2) 选中「步军头领」：结果名单正确 + 滚动位置保持 */
const chip = page.locator(".pickchip", { hasText: "步军头领" }).first();
await chip.evaluate((el) => el.scrollIntoView({ block: "center" }));
await page.waitForTimeout(150);
const before = await page.evaluate(() => window.scrollY);
await chip.click();
await page.waitForTimeout(400);
const after = await page.evaluate(() => ({
  y: window.scrollY,
  h2: document.querySelector("h2.sec:not(:first-child)")?.textContent || "",
  allH2: [...document.querySelectorAll("h2.sec")].map((x) => x.textContent),
  names: [...document.querySelectorAll(".charcard .n")].map((x) => x.textContent),
}));
t("点击步军头领后滚动位置保持", Math.abs(after.y - before) <= 2 && before > 50, { before, after: after.y });
t("筛选结果=3 人", after.names.length === 3, after.names);
t("筛选结果=李逵/武松/鲁智深", JSON.stringify(after.names.slice().sort()) === JSON.stringify(["李逵", "武松", "鲁智深"].sort()), after.names);

/* 3) 清除筛选后点「换一批」：滚动位置保持 */
const allChip = page.locator(".pickchip", { hasText: "全部" }).first();
await allChip.evaluate((el) => el.scrollIntoView({ block: "center" }));
await page.waitForTimeout(100);
await allChip.click();
await page.waitForTimeout(400);
const shuffleBtn = page.locator("h2.sec", { hasText: "换一批看看" }).locator("button");
await shuffleBtn.evaluate((el) => el.scrollIntoView({ block: "center" }));
await page.waitForTimeout(150);
const before2 = await page.evaluate(() => window.scrollY);
await shuffleBtn.click();
await page.waitForTimeout(400);
const after2 = await page.evaluate(() => window.scrollY);
t("点换一批后滚动位置保持", Math.abs(after2 - before2) <= 2 && before2 > 0, { before: before2, after: after2 });
t("无浏览器异常", errors.length === 0, errors.slice(0, 3));

await browser.close();
console.log(`\nhuanpici e2e: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
