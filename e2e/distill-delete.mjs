// 删除剧本包后列表不能全空 (2026-11-28 真机实报: 删一个, 界面所有剧本
// 都不见了, 切换页面才回来)。两期: 一期空包; 二期带角色卡+会话记录的真包。
import { chromium } from "playwright-core";

const BASE = "http://127.0.0.1:8901/www/index.html";
let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  PASS", m)) : (fail++, console.log("  FAIL", m)); };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });
page.setDefaultTimeout(30000);
setTimeout(() => { console.log("[distill-delete] WATCHDOG 3min, force exit"); process.exit(2); }, 180000);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e && e.message || e)));
page.on("dialog", (d) => d.accept());
await page.addInitScript(() => { localStorage.setItem("nd_onboarded", "1"); });
await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof setNav === "function", null, { timeout: 15000 });
await page.evaluate(() => setNav("distill"));
await page.waitForFunction(() => typeof window.DISTILL_UI === "object" && !!document.getElementById("d_file"), null, { timeout: 20000 });

async function diag() {
  return page.evaluate(() => ({
    list: window.DISTILL_PACKAGE.listPackages().map((p) => p.novel),
    viewText: document.getElementById("view").textContent,
    delBtns: document.querySelectorAll("[data-dact='deletePackage']").length,
  }));
}

/* ── 一期: 空包 ── */
const ids = await page.evaluate(() => {
  const a = window.DISTILL_PACKAGE.createPackage("甲书");
  const b = window.DISTILL_PACKAGE.createPackage("乙书");
  const c = window.DISTILL_PACKAGE.createPackage("丙书");
  window.DISTILL_UI.showHome();
  return [a.id, b.id, c.id];
});
await page.waitForFunction(() => document.querySelectorAll("[data-dact='deletePackage']").length === 3, null, { timeout: 10000 });
await page.tap(`[data-dact='deletePackage'][data-did='${ids[1]}']`);
await page.waitForTimeout(600);
let d = await diag();
ok(d.list.join(",") === "甲书,丙书" && d.viewText.includes("甲书") && d.viewText.includes("丙书"),
   "一期空包: 删乙书后甲/丙还在 " + JSON.stringify(d.list));

/* ── 二期: 带角色卡与未完成会话的真包 ── */
const ids2 = await page.evaluate(() => {
  const P = window.DISTILL_PACKAGE;
  function mk(novel, chars) {
    const pkg = P.createPackage(novel);
    pkg.characters = chars.map((n) => ({ name: n, aliases: [], importance: 5 }));
    P.updatePackage(pkg);
    chars.forEach((n) => P.saveCharacterCard(pkg.id, n, { name: n, _distill: { core_identity: n + "的身份" } }));
    return pkg.id;
  }
  const x = mk("西游记外传", ["孙行者", "猪八戒"]);
  const y = mk("水浒别传", ["鲁智深"]);
  const z = mk("三国拾遗", ["赵子龙", "黄汉升", "马孟起"]);
  /* y 是未完成包: 有会话记录 + 断点索引 */
  localStorage.setItem("nd_distill_sessions", JSON.stringify([{ pkgId: y, novel: "水浒别传", fileName: "水浒别传.txt", chars: ["鲁智深", "林冲"], depth: "full", doneChars: ["鲁智深"], ckptKey: "nd_distill_ckpt_test|y", ts: Date.now() }]));
  localStorage.setItem("nd_distill_ckpt_idx", JSON.stringify({ [y]: "nd_distill_ckpt_test|y" }));
  localStorage.setItem("nd_distill_ckpt_test|y", "{}");
  window.DISTILL_UI.showHome();
  return [x, y, z];
});
await page.waitForFunction(() => document.querySelectorAll("[data-dact='deletePackage']").length === 5, null, { timeout: 10000 });
ok(true, "二期: 五个包都列出 (含未完成徽标包)");
await page.tap(`[data-dact='deletePackage'][data-did='${ids2[0]}']`);
await page.waitForTimeout(600);
d = await diag();
ok(d.list.length === 4 && d.viewText.includes("水浒别传") && d.viewText.includes("三国拾遗") && !d.viewText.includes("西游记外传"),
   "二期真包: 删西游记外传后其余四包还在 " + JSON.stringify(d.list));
await page.tap(`[data-dact='deletePackage'][data-did='${ids2[1]}']`);
await page.waitForTimeout(600);
d = await diag();
ok(d.list.length === 3 && d.viewText.includes("三国拾遗") && d.viewText.includes("甲书"),
   "二期: 再删未完成的水浒别传, 其余仍在 " + JSON.stringify(d.list));
ok(errors.length === 0, "全程无 pageerror " + (errors[0] || ""));
console.log(`[distill-delete] ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
