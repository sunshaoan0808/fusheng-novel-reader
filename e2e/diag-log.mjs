/* 导航 / 触摸诊断日志回归（2026-12-14）：
 *   设置页「调试」卡的开关默认关；开启后记录 touchstart/touchend/click 坐标与
 *   elementFromPoint 命中元素、setNav（from/to/时间戳）、页面所有权、异步渲染
 *   守卫拦截、底栏长按位移；查看页可复制 / 导出（走既有 copyText / downloadTxt）。
 *   关闭后不再记录；开启状态刷新后保持；环形缓冲上限 500 条。
 * 用法：先 `python3 -m http.server 8901 --directory www`，再
 *   PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers E2E_BASE=http://127.0.0.1:8901/index.html \
 *   NODE_PATH=<有 playwright 的 node_modules> node e2e/diag-log.mjs
 */
import { chromium, devices } from "playwright";
import fs from "fs";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  cond ? pass++ : fail++;
  console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "")}`);
};

async function newPage(browser) {
  const ctx = await browser.newContext({
    ...devices["Pixel 7"],
    viewport: { width: 360, height: 800 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
  });
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => typeof RP_DIAG === "object" && typeof setNav === "function", null, { timeout: 15000 });
  await page.waitForTimeout(200);
  return { ctx, page, errors };
}

/* 找一个非交互空白点，真实触摸点按不触发页面动作。 */
async function blankPoint(page) {
  return page.evaluate(() => {
    for (let y = 100; y < window.innerHeight - 100; y += 17) {
      for (let x = 12; x < window.innerWidth - 12; x += 17) {
        const el = document.elementFromPoint(x, y);
        if (!el) continue;
        if (el.closest("button,a,input,select,textarea,label,[onclick]")) continue;
        return { x, y, tag: el.tagName.toLowerCase() };
      }
    }
    return { x: Math.round(window.innerWidth / 2), y: Math.round(window.innerHeight / 2), tag: "?" };
  });
}

const browser = await chromium.launch();
try {
  const { ctx, page, errors } = await newPage(browser);

  /* A. 默认关：不落库、不记录 */
  t("默认开关为关", await page.evaluate(() => RP_DIAG.enabled() === false));
  t("默认无开启标记", await page.evaluate(() => localStorage.getItem("nd_diag_log_v1") === null));
  t("默认缓冲为空", await page.evaluate(() => RP_DIAG.stats().n === 0));

  const blank = await blankPoint(page);
  await page.touchscreen.tap(blank.x, blank.y);
  await page.waitForTimeout(120);
  t("关闭时触摸/点击不记录", await page.evaluate(() => RP_DIAG.stats().n === 0));

  await page.evaluate(() => setNav("settings"));
  await page.waitForTimeout(250);
  const advFold = page.locator('.settings-fold[data-fold="advanced"]');
  if ((await advFold.count()) === 1 && !(await advFold.evaluate((el) => el.classList.contains("open")))) {
    await advFold.locator(".settings-fold-toggle").click();
  }
  const toggle = page.locator("#diag_log_toggle");
  t("设置页出现诊断日志开关", (await toggle.count()) === 1);
  t("设置页开关默认未勾选", !(await toggle.isChecked()));

  /* B. 打开开关 -> 记录触摸/点击 */
  await toggle.click();
  await page.waitForFunction(() => RP_DIAG.enabled() === true, null, { timeout: 5000 });
  await page.waitForTimeout(300);
  await page.locator("#diag_log_toggle").waitFor({ state: "attached" });
  t("点按开关后开启", await page.evaluate(() => RP_DIAG.enabled() === true));
  t("开启状态持久化", await page.evaluate(() => localStorage.getItem("nd_diag_log_v1") === "1"));

  const blank2 = await blankPoint(page);
  await page.touchscreen.tap(blank2.x, blank2.y);
  await page.waitForTimeout(150);
  const evs = await page.evaluate(() => RP_DIAG.events());
  const ts = evs.find((e) => e.type === "touchstart");
  const te = evs.find((e) => e.type === "touchend");
  const ck = evs.find((e) => e.type === "click");
  t("记录 touchstart 坐标", !!ts && Math.abs(ts.x - blank2.x) <= 2 && Math.abs(ts.y - blank2.y) <= 2, ts);
  t("记录 touchend 坐标", !!te && Math.abs(te.x - blank2.x) <= 2 && Math.abs(te.y - blank2.y) <= 2, te);
  /* Chrome 的触摸调整会把合成 click 的点在可点击区域附近微移（实测 12→18），坐标只需与触摸点接近。 */
  t("记录 click 坐标", !!ck && Math.abs(ck.x - ts.x) <= 10 && Math.abs(ck.y - ts.y) <= 2, { click: ck, touch: ts });
  t("touchstart 记录 elementFromPoint 命中", !!ts && !!ts.hit && ts.hit !== "?", ts && ts.hit);
  t("click 记录 elementFromPoint 命中", !!ck && !!ck.hit && ck.hit !== "?", ck && ck.hit);
  /* 合成 click 不触发默认动作，用来逐点核对记录的 hit 就是 elementFromPoint。 */
  const hitProbe = await page.evaluate(() => {
    const x = 180, y = 420;
    const el = document.elementFromPoint(x, y);
    const tag = el && el.tagName ? el.tagName.toLowerCase() : "?";
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    const a = RP_DIAG.events().filter((e) => e.type === "click");
    const last = a[a.length - 1];
    return { tag, hit: last && last.hit, x: last && last.x, y: last && last.y };
  });
  t("click 命中元素与 elementFromPoint 一致", !!hitProbe.hit && hitProbe.hit.startsWith(hitProbe.tag) && hitProbe.x === 180, hitProbe);
  t("触摸事件带 nav 状态", !!ts && ts.nav === "settings", ts && ts.nav);

  /* C. 真实点底栏 -> setNav from/to + 页面所有权 */
  const navBox = await page.locator('#mainnav button[data-nav="product"]').boundingBox();
  await page.touchscreen.tap(navBox.x + navBox.width / 2, navBox.y + navBox.height / 2);
  await page.waitForTimeout(300);
  const navEv = await page.evaluate(() => {
    const a = RP_DIAG.events().filter((e) => e.type === "nav");
    return a[a.length - 1];
  });
  const ownerEv = await page.evaluate(() => {
    const a = RP_DIAG.events().filter((e) => e.type === "owner");
    return a[a.length - 1];
  });
  t("点底栏到达书架", (await page.evaluate(() => NAV)) === "product");
  t("setNav 记录 from/to/时间戳", !!navEv && navEv.from === "settings" && navEv.to === "product" && navEv.t > 0, navEv);
  t("页面所有权变更记录 token/label", !!ownerEv && ownerEv.token === (navEv && navEv.token) && ownerEv.label === "nav:product", ownerEv);

  /* D. 异步渲染守卫拦截 + 过期守卫命中 */
  const guard = await page.evaluate(() => {
    let done = 0;
    const g = __navGuard(() => { done++; });
    const tok = __navToken();
    setNav("me");
    g();
    return { done, stale: __navStale(tok) };
  });
  await page.waitForTimeout(80);
  const guardEv = await page.evaluate(() => {
    const a = RP_DIAG.events().filter((e) => e.type === "guard");
    return a[a.length - 1];
  });
  const staleEv = await page.evaluate(() => {
    const a = RP_DIAG.events().filter((e) => e.type === "stale");
    return a[a.length - 1];
  });
  t("__navGuard 丢弃迟到回调", guard.done === 0 && guard.stale === true);
  t("记录异步渲染守卫拦截", !!guardEv && guardEv.tok < guardEv.now, guardEv);
  t("记录过期守卫命中", !!staleEv && staleEv.tok < staleEv.now, staleEv);

  /* E. 底栏长按位移：合成 TouchEvent（不触发默认 click，避免改路由） */
  const hold = await page.evaluate(async () => {
    const btn = document.querySelector('#mainnav button[data-nav="chat"]');
    const r = btn.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const mk = (type, cx, cy) => {
      const touch = new Touch({ identifier: 7, target: btn, clientX: cx, clientY: cy, pageX: cx, pageY: cy, screenX: cx, screenY: cy });
      const ended = type === "touchend";
      btn.dispatchEvent(new TouchEvent(type, {
        bubbles: true, cancelable: true, composed: true,
        touches: ended ? [] : [touch], targetTouches: ended ? [] : [touch], changedTouches: [touch],
      }));
    };
    mk("touchstart", x, y);
    await new Promise((res) => setTimeout(res, 600));
    mk("touchmove", x + 18, y + 4);
    mk("touchend", x + 18, y + 4);
    return { x, y };
  });
  await page.waitForTimeout(120);
  const holdEv = await page.evaluate(() => {
    const a = RP_DIAG.events().filter((e) => e.type === "navhold");
    return a[a.length - 1];
  });
  t("记录底栏长按位移", !!holdEv && holdEv.ms >= 550 && holdEv.long === true && holdEv.moved === true
    && Math.abs(holdEv.dx - 18) < 0.2 && holdEv.maxD >= 18, holdEv);
  t("记录底栏矩形与滚动位移字段", !!holdEv && "barDx" in holdEv && "barDy" in holdEv && "scrollDy" in holdEv, holdEv);
  t("合成触摸未改路由", (await page.evaluate(() => NAV)) === "me");

  /* F. 查看页：文本含各类记录 */
  await page.evaluate(() => showDiagLog());
  await page.waitForTimeout(120);
  t("查看页标题", (await page.locator("#title").textContent()) === "诊断日志");
  const pre = await page.locator("#diag_log_text").textContent();
  const hasLine = (type) => new RegExp("\\n#\\d+ [\\d:.]+ " + type + " ").test(pre);
  t("日志文本含 touchstart/touchend/click", hasLine("touchstart") && hasLine("touchend") && hasLine("click"));
  t("日志文本含 nav/owner/guard/stale/navhold", hasLine("nav") && hasLine("owner") && hasLine("guard") && hasLine("stale") && hasLine("navhold"));
  t("日志文本含坐标与命中元素", /\(\d+(\.\d+)?,\d+(\.\d+)?\)/.test(pre) && /hit=/.test(pre));

  /* G. 复制走既有 copyText 通道 */
  await page.locator('#view button:has-text("复制")').click();
  await page.waitForTimeout(200);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  t("复制日志到剪贴板", clip.includes("浮生 · 导航 / 触摸诊断日志") && clip.includes("touchstart"), clip.slice(0, 80));

  /* H. 导出走既有 downloadTxt 通道 */
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 8000 }),
    page.locator('#view button:has-text("导出 TXT")').click(),
  ]);
  const dlPath = await download.path();
  const dlTxt = fs.readFileSync(dlPath, "utf8").replace(/^\ufeff/, "");
  t("导出文件名", /^fusheng-diag-\d{8}-\d{6}\.txt$/.test(download.suggestedFilename()), download.suggestedFilename());
  t("导出文本含日志头与事件", dlTxt.startsWith("# 浮生 · 导航 / 触摸诊断日志") && /\n#\d+ [\d:.]+ touchstart/.test(dlTxt), dlTxt.slice(0, 120));

  /* I. 环形缓冲上限 500 */
  const cap = await page.evaluate(() => {
    for (let i = 0; i < 520; i++) RP_DIAG.record("probe", { v: i });
    return RP_DIAG.stats();
  });
  const seqs = await page.evaluate(() => RP_DIAG.events().map((e) => e.i));
  t("缓冲上限 500", cap.n === 500 && cap.dropped >= 20, cap);
  t("丢弃最旧、保留最新", seqs.length === 500 && seqs[0] === seqs[499] - 499, [seqs[0], seqs[499]]);

  /* J. 清空 / 关闭后不再记录 / 关闭状态刷新保持 */
  await page.evaluate(() => diagLogClear());
  t("清空缓冲", await page.evaluate(() => RP_DIAG.stats().n === 0));

  await page.evaluate(() => toggleDiagLog(false));
  await page.waitForTimeout(120);
  const offN = await page.evaluate(() => RP_DIAG.stats().n);
  await page.touchscreen.tap(blank2.x, blank2.y);
  await page.waitForTimeout(120);
  t("关闭后不再记录", await page.evaluate((n) => RP_DIAG.stats().n === n, offN));
  t("关闭状态持久化", await page.evaluate(() => localStorage.getItem("nd_diag_log_v1") === "0"));

  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => typeof RP_DIAG === "object", null, { timeout: 15000 });
  t("刷新后仍为关闭", await page.evaluate(() => RP_DIAG.enabled() === false && RP_DIAG.stats().n === 0));

  await page.evaluate(() => toggleDiagLog(true));
  await page.waitForTimeout(80);
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => typeof RP_DIAG === "object", null, { timeout: 15000 });
  t("开启状态刷新后恢复并记录会话起点", await page.evaluate(() =>
    RP_DIAG.enabled() === true && RP_DIAG.stats().n >= 1 && RP_DIAG.events().some((e) => e.type === "meta")));

  t("无浏览器异常", errors.length === 0, errors.slice(0, 3));
  await ctx.close();
} finally {
  await browser.close();
}
console.log(`diag-log: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
