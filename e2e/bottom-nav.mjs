/* 底栏四栏路由回归（2026-12-13 v134 真机实报 / v135 两次复报）：
 *   现象一（v134）：点「我的」却停在聊天选人页 —— 聊天页 await 回来无条件重放旧页。
 *   现象二（v135-a）：点底栏仍会跳回刚离开的书页 —— 书页 tab 的懒加载脚本
 *         （世界卡 / 剧情线 DAG / 伏笔）只校验 TAB，TAB 不随 setNav 复位，
 *         迟到回调把「我的」覆盖成旧书页；穿越/黄金路径的 loadWorldcard 回调
 *         还会把底栏强跳回「聊天」。
 *   现象三（v135-b，第二根因）：同修子页（共读原著 / 周报 / 画像 / 复习）的
 *         异步续接只有自己的 ui.mount，切底栏时它不变；读原著脚本（数百 KB）
 *         或等 LLM 寄语回来仍会整页重画，把「我的」盖回共读页。另外路由退场
 *         影像层级高过底栏，每次切页都把底栏整体盖住 240ms（视觉乱跳/无反馈）。
 *   本层用真实 Chromium + Pixel 7 触摸，逐项断言五个底栏到达正确页面；
 *   并延迟 run 数据 / 世界卡 / DAG / 伏笔脚本 / 原著脚本 1.2s，模拟真机慢加载。
 *   附命中矩阵：360×800 下 DPR 1/2.625/3.5 与 412×915 逐点断言
 *   elementFromPoint 命中自己的按钮（排除触摸热区错位）；退场影像期间逐栏断言
 *   触摸穿透与层级。E2E_GHOST_Z=35 可复现旧版影像盖住底栏的红色基线。
 * 用法：先 `python3 -m http.server 8901 --directory www`，再
 *   PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers E2E_BASE=http://127.0.0.1:8901/index.html \
 *   node e2e/bottom-nav.mjs
 */
import { chromium, devices } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const RUN_DELAY_MS = 1200;
const LAZY_DELAY_MS = 1200;
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  cond ? pass++ : fail++;
  console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "")}`);
};

/* 四栏各自的落点标记；首页使用固定世界记录，避免随最近聊天变更标题。 */
const ROUTES = {
  product: { title: "浮生", text: "书架" },
  chat: { title: "选个角色开聊", text: "全部角色" },
  study: { title: "同修", text: "今天" },
  create: { title: "创作", text: "蒸馏" },
  me: { title: "我的", text: "我的浮生" },
};

async function newPage(browser, { delayRuns, delayLazy, delayOriginal, viewport, dpr } = {}) {
  const ctx = await browser.newContext({
    ...devices["Pixel 7"],
    viewport: viewport || { width: 360, height: 800 },
    ...(dpr ? { deviceScaleFactor: dpr } : {}),
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_world_v1", JSON.stringify({runId: "honglou_full", name: "浮生"}));
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
  });
  if (delayRuns) {
    await page.route(/\/data\/run_[^/]+\.js$/, async (route) => {
      await new Promise((r) => setTimeout(r, RUN_DELAY_MS));
      await route.continue();
    });
  }
  if (delayLazy) {
    await page.route(delayLazy, async (route) => {
      await new Promise((r) => setTimeout(r, LAZY_DELAY_MS));
      await route.continue();
    });
  }
  if (delayOriginal) {
    await page.route(/\/data\/original_[^/]+\.js$/, async (route) => {
      await new Promise((r) => setTimeout(r, LAZY_DELAY_MS));
      await route.continue();
    });
  }
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => typeof NAV !== "undefined" && typeof setNav === "function", null, { timeout: 15000 });
  await page.waitForTimeout(250);
  return { ctx, page, errors };
}

function snapshot(page) {
  return page.evaluate(() => ({
    NAV,
    title: (document.getElementById("title") || {}).textContent || "",
    bodyClass: document.body.className,
    active: Array.from(document.querySelectorAll("#mainnav button.active")).map((b) => b.dataset.nav),
    text: ((document.getElementById("view") || {}).innerText || "").replace(/\s+/g, " "),
    pill: !!document.getElementById("runload_pill"),
  }));
}

function assertRoute(st, nav, label) {
  const want = ROUTES[nav];
  t(`${label}：到达「${nav}」`, st.NAV === nav && st.active.join() === nav, st);
  t(`${label}：标题「${want.title}」`, st.title === want.title, st);
  t(`${label}：内容含「${want.text}」`, st.text.includes(want.text), st);
}

/* 真实触摸点按底栏项（落点取按钮中心，同时用于命中断言） */
async function tapNav(page, nav) {
  const r = await page.locator(`#mainnav button[data-nav="${nav}"]`).boundingBox();
  await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
}
/* 真实触摸点按页内元素（居中滚入可视区，避开固定底栏 #mainnav 遮挡） */
async function tapText(page, sel, text) {
  const loc = page.locator(sel).filter({ hasText: text }).first();
  await loc.waitFor({ state: "visible" });
  await loc.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const box = await loc.boundingBox();
  if (!box) throw new Error(`找不到可点元素: ${sel} ${text}`);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}
/* elementFromPoint：按钮中心当前命中的是哪个底栏项 */
function navHit(page, nav) {
  return page.evaluate((n) => {
    const b = document.querySelector(`#mainnav button[data-nav="${n}"]`);
    if (!b) return null;
    const r = b.getBoundingClientRect();
    const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const hit = el && el.closest && el.closest("button");
    return hit ? hit.dataset.nav : null;
  }, nav);
}

const browser = await chromium.launch();
try {
  /* A. 静态逐项：页面稳定后逐个点，四个底栏都必须到达自己的页 */
  {
    const { ctx, page, errors } = await newPage(browser, { delayRuns: false });
    for (const nav of ["product", "chat", "study", "create", "me"]) {
      await page.locator(`#mainnav button[data-nav="${nav}"]`).tap();
      await page.waitForTimeout(500);
      assertRoute(await snapshot(page), nav, `稳定-${nav}`);
    }
    t("稳定：无浏览器异常", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  /* B. 在飞加载中切页：先点聊天触发 run 数据加载，再立刻点另一栏；
   *    晚到的旧页必须作废，不能把目的地覆盖成聊天选人页。 */
  for (const nav of ["product", "chat", "study", "create", "me"]) {
    const { ctx, page, errors } = await newPage(browser, { delayRuns: true });
    await page.locator('#mainnav button[data-nav="chat"]').tap();
    await page.locator(`#mainnav button[data-nav="${nav}"]`).tap();
    await page.waitForTimeout(RUN_DELAY_MS + 1400);
    const st = await snapshot(page);
    assertRoute(st, nav, `慢加载-${nav}`);
    t(`慢加载-${nav}：不高亮错栏`, st.active.join() === nav, st);
    t(`慢加载-${nav}：不残留加载浮层`, !st.pill, st);
    if (nav !== "chat") t(`慢加载-${nav}：清理 chatmode`, !/\bchatmode\b/.test(st.bodyClass), st);
    /* 再等一轮，确认没有第二个迟到回调把页面改回去 */
    await page.waitForTimeout(700);
    assertRoute(await snapshot(page), nav, `慢加载-${nav}-复验`);
    t(`慢加载-${nav}：无浏览器异常`, errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  /* C. 聊天页返回 -> 选人页开始全量加载 -> 立刻点「我的」 */
  {
    const { ctx, page, errors } = await newPage(browser, { delayRuns: true });
    await page.evaluate(() => startChat("honglou_full", "林黛玉"));
    await page.waitForSelector("#chatlog", { timeout: 15000 });
    await page.evaluate(() => exitChat());
    await page.locator('#mainnav button[data-nav="me"]').tap();
    await page.waitForTimeout(RUN_DELAY_MS + 1400);
    const st = await snapshot(page);
    assertRoute(st, "me", "返回后-我的");
    t("返回后-我的：无浏览器异常", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }
  /* D. v135 复报：书页 tab 懒加载（世界卡 / 剧情线 DAG / 伏笔）迟到，
   *    不许把用户随后点开的「我的」覆盖回旧书页（TAB 不随 setNav 复位）。 */
  const LAZY_TAB_CASES = [
    { label: "世界tab-世界卡", run: "jiumeng", tab: "world", delay: /\/data\/worldcard_[^/]+\.js$/ },
    { label: "剧情线tab-DAG", run: "jiumeng", tab: "storyline", delay: /\/data\/event_dag_[^/]+\.js$/ },
    { label: "更多tab-伏笔", run: "honglou_full", tab: "more", delay: /\/data\/run_[^/]+_foreshadowing\.js$/ },
  ];
  for (const c of LAZY_TAB_CASES) {
    const { ctx, page, errors } = await newPage(browser, { delayLazy: c.delay });
    await page.evaluate((id) => openRun(id), c.run);
    await page.waitForSelector("#tabs:not(.hidden)", { timeout: 15000 });
    await page.waitForTimeout(120);
    await page.locator(`#tabs button[data-tab="${c.tab}"]`).tap();
    await page.waitForTimeout(60);
    t(`${c.label}：底栏触点命中「我的」`, (await navHit(page, "me")) === "me");
    await tapNav(page, "me");
    await page.waitForTimeout(LAZY_DELAY_MS + 900);
    assertRoute(await snapshot(page), "me", `${c.label}迟到`);
    t(`${c.label}：无浏览器异常`, errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  /* E. v135 复报：穿越/黄金路径的 loadWorldcard 晚到重放，甚至把底栏强跳回「聊天」。 */
  {
    /* E1 走原著线 -> 选书 -> 选一幕（世界卡加载中切「我的」） */
    const { ctx, page, errors } = await newPage(browser, { delayLazy: /\/data\/worldcard_jiumeng\.js$/ });
    await page.evaluate(() => setNav("create"));
    await page.waitForTimeout(150);
    await tapText(page, ".hubtile", "穿越");
    await page.waitForTimeout(1200); /* guardAllRuns 拉全量 run */
    await tapText(page, ".travmode", "走原著线");
    await page.waitForTimeout(400);
    await tapText(page, ".card--tap", "旧梦怪诞");
    await page.waitForTimeout(60);
    t("走原著线：底栏触点命中「我的」", (await navHit(page, "me")) === "me");
    await tapNav(page, "me");
    await page.waitForTimeout(LAZY_DELAY_MS + 900);
    assertRoute(await snapshot(page), "me", "走原著线迟到");
    t("走原著线迟到：无浏览器异常", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }
  {
    /* E2 一键魂穿 -> 选书 -> 选人 -> 下一步（世界卡加载中切「我的」） */
    const { ctx, page, errors } = await newPage(browser, { delayLazy: /\/data\/worldcard_jiumeng\.js$/ });
    await page.evaluate(() => setNav("create"));
    await page.waitForTimeout(150);
    await tapText(page, ".hubtile", "穿越");
    await page.waitForTimeout(1200);
    await tapText(page, ".golden-hero", "一键魂穿");
    await page.waitForTimeout(200);
    await tapText(page, ".card--tap", "旧梦怪诞");
    await page.waitForTimeout(200);
    await tapText(page, ".btn", "下一步");
    await page.waitForTimeout(60);
    t("选开场：底栏触点命中「我的」", (await navHit(page, "me")) === "me");
    await tapNav(page, "me");
    await page.waitForTimeout(LAZY_DELAY_MS + 900);
    assertRoute(await snapshot(page), "me", "选开场迟到");
    t("选开场迟到：无浏览器异常", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }
  {
    /* E3 选开场页「进入原著线」触发世界卡加载 -> 立刻切「我的」：不得被 setNav('chat') 强跳 */
    const { ctx, page, errors } = await newPage(browser);
    await page.evaluate(() => setNav("create"));
    await page.waitForTimeout(150);
    await tapText(page, ".hubtile", "穿越");
    await page.waitForTimeout(1200);
    await tapText(page, ".golden-hero", "一键魂穿");
    await page.waitForTimeout(200);
    await tapText(page, ".card--tap", "旧梦怪诞");
    await page.waitForTimeout(200);
    await tapText(page, ".btn", "下一步");
    await page.waitForSelector(".gopening", { timeout: 15000 });
    /* 让下一次 loadWorldcard 真走慢加载：清掉已注入的全局，再挂 1.2s 延迟 */
    await page.route(/\/data\/worldcard_jiumeng\.js$/, async (route) => {
      await new Promise((r) => setTimeout(r, LAZY_DELAY_MS));
      await route.continue();
    });
    await page.evaluate(() => { try { delete window.__WORLDCARD_jiumeng; } catch (e) {} });
    await tapText(page, ".go-enter", "进入原著线");
    await page.waitForTimeout(80);
    t("进入原著线：底栏触点命中「我的」", (await navHit(page, "me")) === "me");
    await tapNav(page, "me");
    await page.waitForTimeout(LAZY_DELAY_MS + 900);
    const st = await snapshot(page);
    assertRoute(st, "me", "进入原著线迟到");
    t("进入原著线迟到：不被强跳回聊天", st.NAV === "me", st);
    t("进入原著线迟到：无浏览器异常", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  /* F. 命中矩阵：360×800 下 DPR 1 / 2.625 / 3.5，以及 412×915。
   *    逐项断言 elementFromPoint 命中自身 + 真实 tap 到达正确页。 */
  const HIT_MATRIX = [
    ["360x800@1", { width: 360, height: 800 }, 1],
    ["360x800@2.625", { width: 360, height: 800 }, 2.625],
    ["360x800@3.5", { width: 360, height: 800 }, 3.5],
    ["412x915@2.625", { width: 412, height: 915 }, 2.625],
  ];
  for (const [label, viewport, dpr] of HIT_MATRIX) {
    const { ctx, page, errors } = await newPage(browser, { viewport, dpr });
    const hits = await page.evaluate(() =>
      Array.from(document.querySelectorAll("#mainnav button")).map((b) => {
        const r = b.getBoundingClientRect();
        const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        const hit = el && el.closest && el.closest("button");
        return { nav: b.dataset.nav, hit: hit ? hit.dataset.nav : (el && (el.id || el.className)) || null };
      }));
    t(`${label}：五个底栏项中心命中自身`, hits.length === 5 && hits.every((h) => h.nav === h.hit), hits);
    for (const nav of ["product", "chat", "study", "create", "me"]) {
      await tapNav(page, nav);
      await page.waitForTimeout(400);
      const st = await snapshot(page);
      t(`${label}：tap ${nav} 到达并高亮`, st.NAV === nav && st.active.join() === nav, st);
    }
    t(`${label}：无浏览器异常`, errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  /* G. v135 第二根因：同修子页（共读原著）的异步续接不吃底栏切页。
   *    内置原著 original_*.js 是数百 KB 脚本，真机加载可达数秒；回调只查自己的
   *    ui.mount，切底栏时它不变，于是标题与 #view 被整页重画回共读页。
   *    书架 → 共读 → 读取中立刻点「我的」→ 终态必须仍是「我的」。 */
  {
    const { ctx, page, errors } = await newPage(browser, { delayOriginal: true });
    await page.locator('.wh-seg-b').filter({hasText: '书架'}).tap();
    const btn = page.locator(".bw-coread").first();
    await btn.scrollIntoViewIfNeeded();
    const box = await btn.boundingBox();
    t("共读：书架有「共读」入口", !!box);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    /* 主线程忙时触摸到 click 的合成本身可能 >120ms；先等页面真正进入「读取中」
     * 再切栏，才能稳定测到「加载中切页」这条竞态（原著脚本仍按 1.2s 延迟）。 */
    let entered = true;
    try{
      await page.waitForFunction(
        () => document.getElementById("title").textContent === "共读原著"
          && document.getElementById("view").innerText.includes("正在读取章节"),
        null, { timeout: 8000 });
    }catch(e){ entered = false; }
    t("共读：先进入读取中", entered, await snapshot(page));
    await tapNav(page, "me");
    await page.waitForTimeout(80);
    t("共读迟到：底栏触点命中「我的」", (await navHit(page, "me")) === "me");
    await page.waitForTimeout(LAZY_DELAY_MS + 900);
    const st = await snapshot(page);
    assertRoute(st, "me", "共读迟到");
    t("共读迟到：不被共读页盖回", !st.text.includes("共读 ·"), st);
    await page.waitForTimeout(600);
    assertRoute(await snapshot(page), "me", "共读迟到-复验");
    t("共读迟到：无浏览器异常", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  /* H. 路由退场影像层级：每次非聊天切页都会生成 .page-ghost，旧版 z-index:35
   *    高于底栏 z-index:20，且影像矩形铺到视口底部 —— 整个底栏被旧页快照盖住
   *    240ms，用户看到的就是「底栏乱跳 / 点了没反馈」。断言影像必须垫在底栏之下，
   *    影像可见期间四栏中心仍命中自身、真实触摸仍能切页。
   *    E2E_GHOST_Z=35 注入旧值即可复现红色基线。 */
  {
    const { ctx, page, errors } = await newPage(browser);
    if (process.env.E2E_GHOST_Z) {
      await page.addStyleTag({ content: `.page-ghost{z-index:${process.env.E2E_GHOST_Z} !important}` });
    }
    /* 影像只活 160–240ms，Node 往返就可能错过；在页内监听点击后采样，
     * 既不依赖往返时延，也正好落在 setNav 生成影像之后。 */
    await page.evaluate(() => {
      window.__ghostProbe = null;
      document.addEventListener("click", () => {
        setTimeout(() => {
          const g = document.querySelector(".page-ghost");
          const nav = document.getElementById("mainnav");
          window.__ghostProbe = g ? {
            ghost: true,
            gz: parseInt(getComputedStyle(g).zIndex, 10),
            nz: parseInt(getComputedStyle(nav).zIndex, 10),
            pe: getComputedStyle(g).pointerEvents,
            rect: g.getBoundingClientRect().toJSON(), navRect: nav.getBoundingClientRect().toJSON(),
            hits: [...nav.querySelectorAll("button")].every((b) => {
              const r = b.getBoundingClientRect();
              const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
              return el && el.closest("button") === b;
            }),
          } : { ghost: false };
        }, 0);
      }, { once: true });
    });
    const meBox = await page.locator('#mainnav button[data-nav="me"]').boundingBox();
    await page.touchscreen.tap(meBox.x + meBox.width / 2, meBox.y + meBox.height / 2);
    await page.waitForFunction(() => window.__ghostProbe !== null, null, { timeout: 5000 });
    const layer = await page.evaluate(() => window.__ghostProbe);
    t("退场影像：切页后立即采样确实出现", layer.ghost, layer);
    t("退场影像：不拦截触摸", layer.pe === "none", layer);
    t("退场影像：垫在底栏之下（不盖住常驻导航）", layer.ghost && layer.gz < layer.nz, layer);
    t("退场影像：可见期间五栏中心命中自身", layer.hits === true, layer);
    /* 影像存活期间真实触摸切「聊天」必须生效 */
    await tapNav(page, "chat");
    await page.waitForTimeout(1400);
    assertRoute(await snapshot(page), "chat", "影像期-聊天");
    t("退场影像：240ms 内退场", await page.evaluate(() => !document.querySelector(".page-ghost")));
    t("退场影像：无浏览器异常", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  /* I. 异步动作强跳路由：书架「蒸馏」先读原著原文（IndexedDB），读完才 setNav('distill')。
   *    读取期间点「我的」，迟到的 setNav 不许把底栏强跳到「蒸馏」。
   *    探针把 RP_ORIG.ensure 拖慢 800ms 复现慢设备窗口（不改页面结构）。 */
  {
    const { ctx, page, errors } = await newPage(browser);
    await page.evaluate(() => {
      RP_ORIG.ensure = () => new Promise((res) => setTimeout(() =>
        res({ title: "延迟原著", chapters: [{ t: "一", x: "正文" }] }), 800));
    });
    await page.evaluate(() => upCardDistill("fake_book"));
    await page.waitForTimeout(80);
    await tapNav(page, "me");
    await page.waitForTimeout(1400);
    const st = await snapshot(page);
    assertRoute(st, "me", "蒸馏迟到");
    t("蒸馏迟到：不被强跳到蒸馏页", st.NAV === "me" && st.title === "我的", st);
    await page.waitForTimeout(500);
    assertRoute(await snapshot(page), "me", "蒸馏迟到-复验");
    t("蒸馏迟到：无浏览器异常", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(`bottom-nav: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
