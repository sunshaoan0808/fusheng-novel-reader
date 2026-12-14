/* 左右滑切换底栏（真触摸，Chromium + Pixel 7 触摸仿真）
 *
 * 覆盖：
 *  A 跟手位移：手指横滑未松手时 #view 的 translateX 跟随；
 *  B–E 五栏相邻切换（书架→聊天→同修→创作→我的，再右滑回聊天），顺序与底栏一致；
 *  F 松手阈值：慢滑 30px 不切；G 边界：书架右滑不切；
 *  H 纵向滚动：我的长页竖滑照常滚，不切页；
 *  I 页内横滑轨道：最近聊过 recentrow 内横滑只滚轨道，不切页；
 *  J 底栏自身横滑不切页；
 *  K 聊天会话（chatmode）内左右滑不切页；
 *  L 书籍子页（#tabs 可见）内左右滑不切页；
 *  M 设置开关关闭后手势失效，重新开启后恢复；设置页复选框即时生效。
 *
 * 用法：bash e2e/run-navswipe.sh（会起静态服务）
 * 或 E2E_BASE=http://127.0.0.1:8901/index.html node e2e/nav-swipe.mjs */
import { chromium, devices } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  cond ? pass++ : fail++;
  console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "").slice(0, 500)}`);
};

const SSE = (text) => "data: " + JSON.stringify({ choices: [{ delta: { content: text } }] }) + "\n\ndata: [DONE]\n\n";

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
const page = await ctx.newPage();
page.setDefaultTimeout(60000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => d.accept().catch(() => {}));
await page.route("https://llm.test/**", async (route) => {
  await route.fulfill({ status: 200, contentType: "text/event-stream", body: SSE("嗯，我记下了。") });
});
await page.addInitScript(() => {
  try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_home_v11", "0");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
    /* 最近聊过轨道夹具：10 个角色，保证 recentrow 真可横滑 */
    const names = ["林黛玉", "贾宝玉", "薛宝钗", "王熙凤", "史湘云", "贾探春", "妙玉", "袭人", "晴雯", "李纨"];
    const st = {};
    names.forEach((n, i) => { st["honglou_full|" + n] = { s: 1, t: i + 2, last: Date.now() - i * 60000, pi: 10, po: 10 }; });
    localStorage.setItem("nd_playstats_v1", JSON.stringify(st));
    localStorage.setItem("nd_chat_last", "honglou_full|林黛玉");
    /* 聊天会话夹具：有历史才直接进聊天页（不弹开场选择） */
    localStorage.setItem("nd_chat_honglou_full_林黛玉", JSON.stringify([
      { role: "user", content: "你来了。", ts: Date.now() - 60000 },
      { role: "assistant", content: "嗯，我一直在等你。", ts: Date.now() - 30000 },
    ]));
  } catch (e) {}
});
await page.goto(BASE, { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => typeof NAVSWIPE !== "undefined" && typeof NAV !== "undefined", null, { timeout: 120000 });
await page.waitForTimeout(500);
const cdp = await ctx.newCDPSession(page);

const navState = () => page.evaluate(() => ({
  nav: NAV,
  active: Array.from(document.querySelectorAll("#mainnav button.active")).map((b) => b.dataset.nav).join(","),
  title: (document.getElementById("title") || {}).textContent || "",
  transform: getComputedStyle(document.getElementById("view")).transform,
  chatmode: document.body.classList.contains("chatmode"),
  tabsVisible: !!(document.getElementById("tabs") && !document.getElementById("tabs").classList.contains("hidden")),
}));
const waitNav = async (nav, timeout = 12000) => {
  await page.waitForFunction((n) => NAV === n, nav, { timeout });
  /* 新页渲染 + 滑入动画结束：transform 归零（异步页会先停在屏幕外，等渲染完成才归位） */
  await page.waitForFunction(() => {
    const tf = getComputedStyle(document.getElementById("view")).transform;
    if (tf === "none") return true;
    const m = String(tf).match(/matrix\(([^)]+)\)/);
    if (!m) return true;
    return Math.abs(Number(m[1].split(",")[4]) || 0) < 0.5;
  }, null, { timeout });
  await page.waitForTimeout(260);
};
const settle = () => page.waitForTimeout(650);

/* 起手点：在 #view 内找一块不属于横滑轨道的空白/普通内容，尽量靠下（避开顶部轨道） */
async function safePoint() {
  return page.evaluate(() => {
    const v = document.getElementById("view");
    const r = v.getBoundingClientRect();
    const nav = document.getElementById("mainnav").getBoundingClientRect();
    const yMax = Math.min(r.bottom, nav.top) - 30;
    for (let y = yMax; y > r.top + 40; y -= 35) {
      for (let x = 40; x < Math.min(r.right, 340); x += 40) {
        const el = document.elementFromPoint(x, y);
        if (!el || !v.contains(el)) continue;
        let n = el, bad = false;
        while (n && n !== v) {
          const cs = getComputedStyle(n);
          if (/(auto|scroll)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth + 1) { bad = true; break; }
          if (cs.touchAction === "none" || /(^|\s)pan-x(\s|$)/.test(cs.touchAction)) { bad = true; break; }
          n = n.parentElement;
        }
        if (!bad) return { x, y };
      }
    }
    return { x: 180, y: Math.round((r.top + yMax) / 2) };
  });
}

async function touchStart(x, y) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
}
async function touchMove(x, y) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y, id: 1 }] });
}
async function touchEnd() {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
async function drag(x0, y0, dx, { steps = 8, stepMs = 18, holdMs = 0 } = {}) {
  await touchStart(x0, y0);
  for (let i = 1; i <= steps; i++) {
    await touchMove(Math.round(x0 + (dx * i) / steps), y0);
    await page.waitForTimeout(stepMs);
  }
  if (holdMs) await page.waitForTimeout(holdMs);
  await touchEnd();
}
const translateX = (tf) => {
  if (!tf || tf === "none") return 0;
  const m = String(tf).match(/matrix\(([^)]+)\)/);
  if (!m) return 0;
  const parts = m[1].split(",").map(Number);
  return parts[4] || 0;
};

try {
  /* ---------- A. 跟手位移 ---------- */
  {
    const pt = await safePoint();
    await touchStart(pt.x, pt.y);
    for (let i = 1; i <= 8; i++) {
      await touchMove(pt.x - 100 * i / 8, pt.y);
      await page.waitForTimeout(18);
    }
    const during = await navState();
    t("A1: 拖动中 #view 跟手位移（translateX≈-100px）", Math.abs(translateX(during.transform) + 100) <= 12, { tf: during.transform, pt });
    t("A2: 拖动中尚未切页", during.nav === "product", during);
    await touchEnd();
    await waitNav("chat");
    const st = await navState();
    t("A3: 松手越过阈值切到「聊天」", st.nav === "chat" && st.active === "chat", st);
    t("A4: 切页后复位 transform", st.transform === "none" || Math.abs(translateX(st.transform)) < 0.5, st);
  }

  /* ---------- B–E. 五栏顺序 ---------- */
  {
    let pt = await safePoint();
    await drag(pt.x, pt.y, -120);
    await waitNav("study");
    t("B: 聊天 → 同修（左滑）", (await navState()).nav === "study");

    pt = await safePoint();
    await drag(pt.x, pt.y, -120);
    await waitNav("create");
    t("B2: 同修 → 创作（左滑）", (await navState()).nav === "create");

    pt = await safePoint();
    await drag(pt.x, pt.y, -120);
    await waitNav("me");
    t("C: 创作 → 我的（左滑）", (await navState()).nav === "me");

    pt = await safePoint();
    await drag(pt.x, pt.y, 120);
    await waitNav("create");
    t("D: 我的 → 创作（右滑）", (await navState()).nav === "create");

    pt = await safePoint();
    await drag(pt.x, pt.y, 120);
    await waitNav("study");
    t("D2: 创作 → 同修（右滑，同底栏顺序）", (await navState()).nav === "study");

    pt = await safePoint();
    await drag(pt.x, pt.y, 120);
    await waitNav("chat");
    t("E: 同修 → 聊天（右滑，同底栏顺序）", (await navState()).nav === "chat");
  }

  /* ---------- F. 阈值：慢滑 30px 不切 ---------- */
  {
    await page.evaluate(() => setNav("product"));
    await settle();
    const pt = await safePoint();
    await drag(pt.x, pt.y, -30, { steps: 6, stepMs: 45 });
    await settle();
    const st = await navState();
    t("F1: 慢滑 30px 未过阈值，不切页", st.nav === "product", st);
    t("F2: 回弹后 transform 归零", st.transform === "none" || Math.abs(translateX(st.transform)) < 0.5, st);
  }

  /* ---------- G. 边界：书架右滑（无上一栏）不切 ---------- */
  {
    const pt = await safePoint();
    await drag(pt.x, pt.y, 120);
    await settle();
    const st = await navState();
    t("G1: 书架右滑无上一栏，停在书架", st.nav === "product", st);
    t("G2: 边界回弹后 transform 归零", st.transform === "none" || Math.abs(translateX(st.transform)) < 0.5, st);
  }

  /* ---------- H. 纵向滚动不切页 ---------- */
  {
    await page.evaluate(() => setNav("me"));
    await settle();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    const before = await page.evaluate(() => Math.max(window.scrollY || 0, document.getElementById("view").scrollTop || 0));
    const pt = await safePoint();
    /* 真竖滑：从同一个起手点向上 160px */
    await touchStart(pt.x, pt.y);
    for (let i = 1; i <= 8; i++) { await touchMove(pt.x, pt.y - 160 * i / 8); await page.waitForTimeout(18); }
    await touchEnd();
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => Math.max(window.scrollY || 0, document.getElementById("view").scrollTop || 0));
    const st = await navState();
    t("H1: 我的长页竖滑照常滚动", after > before + 20, { before, after });
    t("H2: 竖滑不切页", st.nav === "me", st);
  }

  /* ---------- I. 页内横滑轨道 ---------- */
  {
    await page.evaluate(() => setNav("product"));
    await settle();
    const rail = await page.evaluate(() => {
      const r = document.querySelector("#view .recentrow");
      if (!r) return null;
      const b = r.getBoundingClientRect();
      return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2), sw: r.scrollWidth, cw: r.clientWidth, sl: r.scrollLeft };
    });
    t("I0: 书架最近聊过轨道存在且可横滑", !!rail && rail.sw > rail.cw + 20, rail);
    if (rail) {
      await drag(rail.x, rail.y, -120);
      await page.waitForTimeout(500);
      const after = await page.evaluate(() => {
        const r = document.querySelector("#view .recentrow");
        return { nav: NAV, sl: r ? r.scrollLeft : -1 };
      });
      t("I1: 轨道内横滑不切页", after.nav === "product", after);
      t("I2: 轨道本身照常横滑（scrollLeft>0）", after.sl > 0, after);
    }
  }

  /* ---------- J. 底栏自身横滑 ---------- */
  {
    const box = await page.locator("#mainnav").boundingBox();
    await drag(box.x + box.width / 2, box.y + box.height / 2, -100);
    await settle();
    t("J: 底栏上横滑不切页", (await navState()).nav === "product");
  }

  /* ---------- K. 聊天会话不触发 ---------- */
  {
    await page.evaluate(() => startChat("honglou_full", "林黛玉"));
    await page.waitForSelector("#chatlog .msg", { timeout: 15000 });
    await settle();
    const before = await navState();
    t("K0: 已进入聊天会话", before.nav === "chat" && before.chatmode, before);
    const pt = await safePoint();
    await drag(pt.x, pt.y, -120);
    await settle();
    const st = await navState();
    t("K1: 聊天会话内左滑不切页", st.nav === "chat" && st.chatmode, st);
    t("K2: 聊天内容仍在", await page.evaluate(() => !!document.querySelector("#chatlog .msg")));
  }

  /* ---------- L. 书籍子页不触发 ---------- */
  {
    await page.evaluate(() => setNav("product"));
    await settle();
    await page.evaluate(() => openRun("jiumeng"));
    await page.waitForFunction(() => !document.getElementById("tabs").classList.contains("hidden"), null, { timeout: 15000 });
    await settle();
    const before = await navState();
    const pt = await safePoint();
    await drag(pt.x, pt.y, -120);
    await settle();
    const st = await navState();
    t("L1: 书籍页内左滑不切页", st.nav === "product" && st.tabsVisible, { before, st });
    t("L2: 书籍页标题未被换成创作", st.title !== "创作", st);
  }

  /* ---------- M. 设置开关 ---------- */
  {
    /* 书籍页会把 RUN 留在全局；回书架要一并清掉，否则 setNav('product') 会按 RUN 重开书页 */
    await page.evaluate(() => { RUN = null; setNav("product"); NAVSWIPE.setEnabled(false); });
    await settle();
    const pt = await safePoint();
    await drag(pt.x, pt.y, -120);
    await settle();
    t("M1: 关闭后左滑不切页", (await navState()).nav === "product");

    await page.evaluate(() => NAVSWIPE.setEnabled(true));
    const pt2 = await safePoint();
    await drag(pt2.x, pt2.y, -120);
    await waitNav("chat");
    t("M2: 重新开启后恢复切换", (await navState()).nav === "chat");

    /* 设置页复选框：我的 → 外观 · 手势 */
    await page.evaluate(() => setNav("me"));
    await settle();
    const cb = page.locator("#r_navswipe");
    t("M3: 设置页有「左右滑动切换底栏页面」开关", await cb.count() === 1);
    t("M4: 开关默认勾选", await cb.isChecked());
    await cb.uncheck();
    t("M5: 取消勾选即时关闭", await page.evaluate(() => NAVSWIPE.enabled()) === false);
    await cb.check();
    t("M6: 重新勾选即时开启", await page.evaluate(() => NAVSWIPE.enabled()) === true);
  }

  /* ---------- O. 滑动动画被外部切页打断 ---------- */
  {
    await page.evaluate(() => { RUN = null; setNav("product"); });
    await settle();
    const pt = await safePoint();
    await drag(pt.x, pt.y, -120);                 /* 松手，进入 170ms 滑出 */
    await page.evaluate(() => setNav("me"));      /* 动画中用户点了「我的」 */
    await waitNav("me");
    await page.waitForTimeout(900);               /* 让手势层的兜底定时器都过期 */
    t("O: 动画中外部切页后，迟到的滑动回调不覆盖新页", (await navState()).nav === "me");
  }

  t("N: 全程无浏览器异常", errors.length === 0, errors.slice(0, 5));
} finally {
  await ctx.close();
  await browser.close();
}

console.log(`\nnav-swipe: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
