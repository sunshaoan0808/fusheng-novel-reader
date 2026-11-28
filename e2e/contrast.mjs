/* 主题对比度真浏览器审计：8 套主题 × 代表页面，遍历可见文本元素，
 * 读 computed color + 祖先链合成有效背景，算 WCAG 对比度。
 * 令牌级守卫在 tests/test_contrast.js；本层查硬编码色/alpha 合成/级联结果。
 * 用法：bash e2e/run-contrast.sh */
import { chromium, devices } from "playwright";
import fs from "fs";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const LONG = "那年春天来得迟，桃花开到三月末才见了影子。她站在廊下，看雨丝斜斜地织进院子里的青砖缝，忽然想起许多年前的一个下午。".repeat(8);

const AUDIT_FN = () => {
  function parseC(s) {
    const m = String(s).match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(",").map(x => parseFloat(x));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  function over(f, b) { const a = f.a + b.a * (1 - f.a); return { r: (f.r * f.a + b.r * b.a * (1 - f.a)) / a, g: (f.g * f.a + b.g * b.a * (1 - f.a)) / a, b: (f.b * f.a + b.b * b.a * (1 - f.a)) / a, a }; }
  function lum(c) { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); }
  function ratio(c1, c2) { const l1 = lum(c1), l2 = lum(c2); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); }
  const rootBg = (() => { const v = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim(); const m = v.match(/#([0-9a-f]{6})/i); if (!m) return { r: 255, g: 255, b: 255, a: 1 }; const n = parseInt(m[1], 16); return { r: n >> 16 & 255, g: n >> 8 & 255, b: n & 255, a: 1 }; })();
  function effBg(el) {
    let acc = null, image = false, n = el;
    while (n && n !== document.documentElement) {
      const cs = getComputedStyle(n);
      if (cs.backgroundImage && cs.backgroundImage !== "none") image = true;
      const bg = parseC(cs.backgroundColor);
      if (bg && bg.a > 0) { acc = acc ? over(acc, bg) : bg; if (acc.a >= 0.999) break; }
      n = n.parentElement;
    }
    if (!acc) acc = rootBg; else if (acc.a < 1) acc = over(acc, rootBg);
    return { color: acc, image };
  }
  const out = [];
  const els = document.querySelectorAll("body *");
  for (const el of els) {
    let txt = "";
    for (const nd of el.childNodes) if (nd.nodeType === 3) txt += nd.textContent;
    txt = txt.trim(); if (!txt) continue;
    const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || parseFloat(cs.opacity) === 0) continue;
    const fg = parseC(cs.color); if (!fg) continue;
    const bg = effBg(el);
    const fgEff = fg.a < 1 ? over(fg, bg.color) : fg;
    const fs2 = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight) >= 700;
    const large = fs2 >= 18 || (fs2 >= 14 && bold);
    out.push({
      sel: el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.split(/\s+/).slice(0, 2).join(".") : ""),
      text: txt.slice(0, 24), ratio: Math.round(ratio(fgEff, bg.color) * 100) / 100,
      fg: cs.color, bgImg: bg.image, large, fs: fs2,
    });
  }
  return out;
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
const page = await ctx.newPage();
page.on("dialog", d => d.accept().catch(() => {}));
await page.addInitScript(() => { try { localStorage.setItem("nd_onboarded", "1"); } catch (e) {} });
await page.goto(BASE);
await page.waitForFunction(() => typeof NAV !== "undefined" && typeof RP_THEME !== "undefined", null, { timeout: 15000 });

/* 备好一个聊天（供 chat 页与详情页） */
await page.evaluate(() => chatWith("honglou_full", "林黛玉"));
const op = page.locator("#opensheet.on .opitem").first();
if (await op.count()) await op.tap();
await page.waitForSelector("#chatlog .msg", { timeout: 15000 });
await page.evaluate((long) => {
  saveHist("nd_chat_honglou_full_林黛玉", [
    { role: "user", content: "后来呢？" },
    { role: "assistant", content: long },
    { role: "user", content: "再讲讲那天院子里的事。" },
    { role: "assistant", content: "好，我慢慢讲给你听。" },
  ]);
  __chatRenderSig = null; renderChat();
}, LONG);
await page.waitForTimeout(400);

const themes = await page.evaluate(() => RP_THEME.THEMES.map(t => t.id));
const report = {};
for (const tid of themes) {
  await page.evaluate((id) => { RP_THEME.apply(id); }, tid);
  await page.waitForTimeout(250);
  const pages = {};
  /* 聊天页（当前已在聊天） */
  pages.chat = await page.evaluate(AUDIT_FN);
  /* 设置页 */
  await page.evaluate(() => setNav("settings"));
  await page.waitForTimeout(350);
  pages.settings = await page.evaluate(AUDIT_FN);
  /* 书架/产品页 */
  await page.evaluate(() => setNav("product"));
  await page.waitForTimeout(350);
  pages.shelf = await page.evaluate(AUDIT_FN);
  /* 回聊天页备下一轮 */
  await page.evaluate(() => { setNav("chat"); });
  await page.waitForTimeout(350);
  report[tid] = pages;
}
await browser.close();
fs.writeFileSync(new URL("./contrast-report.json", import.meta.url), JSON.stringify(report, null, 1));

/* 汇总：每主题每页面的不达标项（小字 <4.5 / 大字 <3），按 (sel,fg) 去重取最差 */
for (const [tid, pages] of Object.entries(report)) {
  for (const [pg, items] of Object.entries(pages)) {
    const bad = new Map();
    for (const it of items) {
      const lim = it.large ? 3 : 4.5;
      if (it.ratio < lim) {
        const k = it.sel + "|" + it.fg + "|" + it.bgImg;
        if (!bad.has(k) || bad.get(k).ratio > it.ratio) bad.set(k, it);
      }
    }
    if (bad.size) {
      console.log(`\n== ${tid} / ${pg}: ${bad.size} 类不达标`);
      [...bad.values()].sort((a, b) => a.ratio - b.ratio).slice(0, 14).forEach(it =>
        console.log(`   ${it.ratio.toFixed(2)}  ${it.sel}  fg=${it.fg}${it.bgImg ? " [over-image/gradient]" : ""}  「${it.text}」 fs=${it.fs}`));
    } else {
      console.log(`\n== ${tid} / ${pg}: 全达标 (${items.length} 个文本元素)`);
    }
  }
}
