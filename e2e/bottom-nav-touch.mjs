/* 底栏触摸层回归（2026-12-14 v137 真机实报）：
 *   现象一：长按底栏「我的」再拖动，整条底栏向右划走。
 *   现象二：点按「我的」却触发页内的「换一批看看」（命中落到页内按钮）。
 *
 * 根因不是异步竞态，而是横向溢出把布局视口撑宽：
 *   设置页「保留策略」一行 white-space:nowrap、特大字号下「约用量（估算）」标签，
 *   都会把 360px 视口撑成 389/495px。移动端随即 shrink-to-fit + 可横向平移：
 *   - position:fixed 的底栏被排到视觉视口之外（y=806/1033，底栏看不见）；
 *   - 命中测试仍按布局坐标算，长按拖动会平移视觉视口，底栏整体"滑走"；
 *   - 手指按在视觉上的「我的」时，实际命中页内内容，于是触发页内按钮。
 *
 * 本层用真实 Chromium + Pixel 7 触摸（CDP dispatchTouchEvent），逐项断言：
 *   A. 四个一级页（书架/聊天/创作/我的）在 360×800 与 412×915、标准/特大字号下：
 *      无横向溢出、无 shrink-to-fit、底栏贴底可见、四个触点 elementFromPoint 命中自身。
 *   B. 每个底栏项长按 900ms 再左右拖动：底栏矩形、visualViewport 偏移、scrollX 全不变，
 *      拖动结束不误触切页。
 *   C. 每个底栏项真实 tap：click 目标必须落在底栏按钮上，且 NAV/高亮/标题正确。
 *   D. 「我的」页（旧版溢出最严重）上真实点「书架」必须离开我的页；
 *      选人页把「换一批看看」滚到底栏附近后点「我的」，不得调用 showChatPicker（换一批）。
 *   E. 底栏祖先链：无 transform、overflow 不产生横滑面、touch-action:none。
 * 旧版（未修溢出/未禁手势）在 A/B/D 会红；修复后全绿。
 *
 * 用法：先 `python3 -m http.server 8901 --directory www`，再
 *   PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers E2E_BASE=http://127.0.0.1:8901/index.html \
 *   node e2e/bottom-nav-touch.mjs
 */
import { chromium, devices } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  cond ? pass++ : fail++;
  console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "")}`);
};

const ROUTES = {
  product: { title: "浮生", text: "书架" },
  chat: { title: "选个角色开聊", text: "全部角色" },
  create: { title: "创作", text: "蒸馏" },
  me: { title: "我的", text: "我的浮生" },
};

async function newPage(browser, { fontScale = 1, viewport = { width: 360, height: 800 } } = {}) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript((fs) => {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_world_v1", JSON.stringify({runId: "honglou_full", name: "浮生"}));
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
    localStorage.setItem("nd_font_scale", String(fs));
  }, fontScale);
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => typeof NAV !== "undefined" && typeof setNav === "function" && document.querySelector("#view").innerHTML.length > 50, null, { timeout: 15000 });
  await page.waitForTimeout(400);
  /* click 审计：记录真实 click 落点；showChatPicker 计数用于「换一批看看」误触断言 */
  await page.evaluate(() => {
    window.__clicks = [];
    document.addEventListener("click", (e) => {
      const b = e.target.closest && e.target.closest("button");
      window.__clicks.push({ nav: b ? b.dataset.nav || null : null, text: (b || e.target).innerText?.trim().slice(0, 24) || "" });
    }, true);
    window.__ctx = 0;
    document.addEventListener("contextmenu", (e) => {
      if (e.target.closest && e.target.closest("#mainnav")) window.__ctx++;
    }, true);
    window.__pickerCalls = 0;
    const orig = window.showChatPicker;
    if (typeof orig === "function") {
      window.showChatPicker = function () { window.__pickerCalls++; return orig.apply(this, arguments); };
    }
  });
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, errors, cdp };
}

/* 底栏几何 + 命中 + 祖先链（一次取全） */
function navMetrics(page) {
  return page.evaluate(() => {
    const nav = document.getElementById("mainnav");
    const nr = nav.getBoundingClientRect();
    const cs = getComputedStyle(nav);
    const de = document.documentElement;
    const vv = window.visualViewport;
    const btns = Array.from(nav.querySelectorAll("button")).map((b) => {
      const r = b.getBoundingClientRect();
      const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      const hit = el && el.closest && el.closest("button");
      return { nav: b.dataset.nav, rect: [r.x, r.y, r.width, r.height], hit: hit ? hit.dataset.nav : null };
    });
    /* 从按钮往上收集祖先链，供诊断 transform/overflow/touch-action 被谁接管 */
    const chain = [];
    for (let n = nav; n && n !== document.documentElement; n = n.parentElement) {
      const s = getComputedStyle(n);
      chain.push({ tag: n.tagName, id: n.id, transform: s.transform, overflowX: s.overflowX, overflowY: s.overflowY, touchAction: s.touchAction });
    }
    return {
      NAV, title: document.getElementById("title").textContent,
      innerW: window.innerWidth, innerH: window.innerHeight,
      clientW: de.clientWidth, scrollW: de.scrollWidth, clientH: de.clientHeight, scrollH: de.scrollHeight,
      scrollX: window.scrollX, scrollY: window.scrollY,
      vvScale: vv ? vv.scale : 1, vvOffsetX: vv ? vv.offsetLeft : 0,
      nav: { rect: [nr.x, nr.y, nr.width, nr.height], bottom: nr.bottom, z: cs.zIndex, transform: cs.transform, overflowX: cs.overflowX, touchAction: cs.touchAction, userSelect: cs.userSelect },
      btns, chain,
      clicks: (window.__clicks || []).slice(-4),
      pickerCalls: window.__pickerCalls || 0,
    };
  });
}

function assertNavHealthy(m, label) {
  t(`${label}：无横向溢出（scrollWidth ${m.scrollW} ≤ clientWidth ${m.clientW}）`, m.scrollW <= m.clientW, m);
  t(`${label}：无 shrink-to-fit（innerWidth ${m.innerW} = 视口宽，scale ${m.vvScale}）`, m.innerW === m.clientW && m.vvScale === 1, m);
  t(`${label}：底栏贴底可见（bottom ${m.nav.bottom} ≈ innerHeight ${m.innerH}）`, m.nav.rect[1] >= 0 && Math.abs(m.nav.bottom - m.innerH) <= 1 && Math.abs(m.nav.rect[2] - m.innerW) <= 1, m.nav);
  const hits = m.btns.map((b) => `${b.nav}:${b.hit}`).join(",");
  t(`${label}：四个触点 elementFromPoint 命中自身（${hits}）`, m.btns.every((b) => b.hit === b.nav), m.btns);
  t(`${label}：底栏无 transform`, m.nav.transform === "none", m.nav.transform);
  t(`${label}：底栏不是横滑面（overflow-x=${m.nav.overflowX}）`, m.nav.overflowX !== "auto" && m.nav.overflowX !== "scroll", m.nav.overflowX);
  t(`${label}：底栏触摸手势被收口（touch-action=${m.nav.touchAction}）`, m.nav.touchAction === "none", m.nav.touchAction);
  t(`${label}：长按不选中文字（user-select=${m.nav.userSelect}）`, m.nav.userSelect === "none", m.nav.userSelect);
}

async function navCenter(page, nav) {
  return page.evaluate((n) => {
    const r = document.querySelector(`#mainnav button[data-nav="${n}"]`).getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, nav);
}

async function tapNav(page, cdp, nav) {
  const p = await navCenter(page, nav);
  await page.evaluate(() => { window.__clicks = []; window.__ctx = 0; });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
  await page.waitForTimeout(40);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(300);
  /* 异步页（选人页 guardAllRuns）可能晚一拍落标题；等到目标路由或超时再由断言报错 */
  await page.waitForFunction(({ n, title }) => typeof NAV !== "undefined" && NAV === n && document.getElementById("title").textContent === title,
    { n: nav, title: ROUTES[nav].title }, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(150);
}

/* 长按 900ms 后按 dx 横向拖动；返回基线/拖动中/结束后的几何 */
async function longPressDrag(page, cdp, nav, dx) {
  const p = await navCenter(page, nav);
  const base = await navMetrics(page);
  await page.evaluate(() => { window.__clicks = []; window.__ctx = 0; });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
  await page.waitForTimeout(900);
  for (let i = 1; i <= 12; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: p.x + (dx * i) / 12, y: p.y, id: 1 }] });
    await page.waitForTimeout(16);
  }
  const during = await navMetrics(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(450);
  const after = await navMetrics(page);
  const ctxCount = await page.evaluate(() => window.__ctx || 0);
  return { base, during, after, clicks: after.clicks, NAV: after.NAV, ctxCount };
}

const navRect = (m) => m.nav.rect.join(",");
/* 长按拖动的位移断言：矩形、视觉视口、文档滚动都不能动 */
function assertNoDisplacement(r, label) {
  t(`${label}：拖动中底栏矩形不变（${navRect(r.base)} -> ${navRect(r.during)}）`, navRect(r.base) === navRect(r.during), r);
  t(`${label}：拖动结束底栏矩形不变（${navRect(r.base)} -> ${navRect(r.after)}）`, navRect(r.base) === navRect(r.after), r);
  t(`${label}：不产生横向视觉视口偏移（offsetLeft ${r.during.vvOffsetX} -> ${r.after.vvOffsetX}）`, r.during.vvOffsetX === 0 && r.after.vvOffsetX === 0, r);
  t(`${label}：文档不横向滚动（scrollX ${r.during.scrollX}/${r.after.scrollX}）`, r.during.scrollX === 0 && r.after.scrollX === 0, r);
  t(`${label}：长按不弹系统菜单（contextmenu=${r.ctxCount}）`, r.ctxCount === 0, r.ctxCount);
  t(`${label}：拖动后不误触切页（NAV=${r.NAV}）`, r.NAV === r.base.NAV, r);
}

function assertTap(pageState, nav, label) {
  const m = pageState;
  const want = ROUTES[nav];
  t(`${label}：tap 后 NAV=${nav}`, m.NAV === nav, m);
  t(`${label}：标题「${want.title}」`, m.title === want.title, m);
  t(`${label}：click 落在底栏按钮上`, m.clicks.length > 0 && m.clicks.every((c) => c.nav === nav), m.clicks);
}

const browser = await chromium.launch();
try {
  for (const fontScale of [1, 1.3]) {
    for (const viewport of [{ width: 360, height: 800 }, { width: 412, height: 915 }]) {
      const tag = `fs${fontScale}-${viewport.width}x${viewport.height}`;
      const { ctx, page, errors, cdp } = await newPage(browser, { fontScale, viewport });
      console.log(`\n[${tag}] A. 四页几何/命中`);
      for (const nav of ["product", "chat", "create", "me"]) {
        await tapNav(page, cdp, nav);
        const m = await navMetrics(page);
        assertNavHealthy(m, `${tag}-${nav}`);
        assertTap(m, nav, `${tag}-${nav}`);
      }
      /* 纵向滚动仍可用（overflow-x:clip 不得把页面锁死） */
      const scrolled = await page.evaluate(() => { window.scrollTo(0, 1200); return window.scrollY; });
      t(`${tag}：纵向滚动仍可用`, scrolled > 0, { scrolled });
      await page.evaluate(() => window.scrollTo(0, 0));

      console.log(`[${tag}] B. 每项长按 + 左右拖动不位移`);
      for (const nav of ["product", "chat", "create", "me"]) {
        for (const dx of [-140, 140]) {
          const r = await longPressDrag(page, cdp, nav, dx);
          assertNoDisplacement(r, `${tag}-${nav}-拖${dx > 0 ? "右" : "左"}`);
        }
      }

      console.log(`[${tag}] C. 「我的」页（旧版溢出页）真实点「书架」`);
      await tapNav(page, cdp, "me");
      let m = await navMetrics(page);
      assertNavHealthy(m, `${tag}-我的页`);
      await tapNav(page, cdp, "product");
      m = await navMetrics(page);
      assertTap(m, "product", `${tag}-我的页点书架`);
      t(`${tag}-我的页点书架：无浏览器异常`, errors.length === 0, errors.slice(0, 3));
      await ctx.close();
    }
  }

  /* D. 「换一批看看」误触：选人页把该标题滚到底栏附近，点「我的」不得触发换一批 */
  {
    const { ctx, page, errors, cdp } = await newPage(browser, { fontScale: 1.3 });
    await tapNav(page, cdp, "chat");
    /* 首次进选人页会 guardAllRuns -> 回调里再 showChatPicker 一次；等稳定后再取基线 */
    await page.waitForTimeout(1200);
    let before = await page.evaluate(() => window.__pickerCalls);
    await page.waitForTimeout(300);
    before = await page.evaluate(() => window.__pickerCalls);
    await page.evaluate(() => {
      const h = Array.from(document.querySelectorAll("h2.sec")).find((x) => x.textContent.includes("换一批看看"));
      if (!h) return;
      const r = h.getBoundingClientRect();
      window.scrollBy(0, r.top - (window.innerHeight - 70));
    });
    await page.waitForTimeout(200);
    await tapNav(page, cdp, "me");
    const m = await navMetrics(page);
    assertTap(m, "me", "换一批场景点我的");
    t("换一批场景：没有调用 showChatPicker（未触发换一批）", m.pickerCalls === before, { before, after: m.pickerCalls });
    t("换一批场景：无浏览器异常", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(`\nbottom-nav-touch: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
