// 同修课堂 360×800 布局验收：进度条不挤压 / 课点卡横滑 / 对话区吃满高度 / 多行输入。
// 跑法：PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers node e2e/tongxiu.mjs
// 需静态服务：python3 -m http.server 8901 --directory www
import { chromium } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_immguide", "1");
    localStorage.removeItem("nd_study_kpmap_always");
    const kps = Array.from({ length: 8 }, (_, i) => ({
      id: "kp" + (i + 1),
      title: ["主效应与交互", "条件效果", "自由度分配", "正交表", "方差来源", "显著性与实际意义", "重复与随机化", "结论外推"][i],
      steps: [{
        id: "kp" + (i + 1) + "s1", visual: "interaction", focus: "bl_ah",
        question: "先只算一格：B 低时，A 从低到高让结果从 10 变到 6。这次变化量是多少？",
        expect: { type: "number", values: [-4], tolerance: 0.1 }, hints: ["变化量 = 后一个数 − 前一个数。"],
        explain: "10→6 是 −4。", verify: { question: "复述：B 低时 A 的变化量？", expect: { type: "number", values: [-4] } }
      }]
    }));
    localStorage.setItem("nd_study_courses", JSON.stringify([{
      version: 1, id: "import-e2e", title: "实验设计 · 交互作用与正交表", builtin: false, tutor: "吴用",
      intro: "导入教材。", outro: "收工。", sections: [{ id: "s1", title: "第一章", text: "实验设计正文" }],
      kps, status: "ready", goalType: "study", createdAt: Date.now(), updatedAt: Date.now(),
      charCount: 6, chunkMax: 4000, sourceType: "paste"
    }]));
    localStorage.setItem("nd_study_active", "import-e2e");
  } catch (e) {}
});
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e && e.message || e)));
await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof showStudy === "function", null, { timeout: 20000 });
await page.evaluate(() => showStudy());
await page.waitForTimeout(500);

const rect = (sel) => page.evaluate((s) => {
  const e = document.querySelector(s);
  if (!e) return null;
  const b = e.getBoundingClientRect();
  return { x: b.x, y: b.y, w: b.width, h: b.height, bottom: b.bottom, right: b.right };
}, sel);

/* 1) 整屏课堂：页面自身不滚，对话区内部滚 */
const dims = await page.evaluate(() => ({
  docH: document.documentElement.scrollHeight, vh: innerHeight,
  docW: document.documentElement.scrollWidth, vw: innerWidth,
  chat: (() => { const e = document.getElementById("studyChat"); return e ? { h: e.clientHeight, sh: e.scrollHeight, of: getComputedStyle(e).overflowY } : null; })(),
  live: !!document.querySelector(".study-live"),
  bodyClass: document.body.classList.contains("studymode")
}));
t("课堂页启用整屏布局", dims.live && dims.bodyClass);
t("页面不产生整页纵向滚动", dims.docH <= dims.vh + 1);
t("360 宽无横向溢出", dims.docW <= dims.vw + 1);
t("对话区占满剩余高度且内部滚动", dims.chat && dims.chat.h >= 220 && dims.chat.of === "auto");
t("对话区内容超出时可滚动", dims.chat && dims.chat.sh >= dims.chat.h && dims.chat.of === "auto");

/* 2) 进度条与常显开关不挤压 */
const bar = await rect(".study-kpbar"), kpmin = await rect(".study-kpmin"), always = await rect(".study-kpalways");
const alwaysText = await page.evaluate(() => (document.querySelector(".study-kpalways") || {}).textContent);
t("进度行与常显按钮同时可见", !!bar && !!kpmin && !!always);
t("常显按钮文案完整（常显/常显开）", alwaysText === "常显" || alwaysText === "常显开");
t("常显按钮独立成块不重叠进度条", always.x >= kpmin.right - 0.5 || always.y >= kpmin.bottom - 0.5);
t("常显按钮触控宽度 ≥44px", always && always.w >= 43.5);
const kmText = await page.evaluate(() => {
  const e = document.querySelector(".study-kpmin-t");
  return e ? { text: e.textContent, clipped: e.scrollWidth > e.clientWidth + 1 } : null;
});
t("课点步数文案可见", kmText && kmText.text.includes("课点"));

/* 3) 输入栏：多行文本域、加高、常驻底部 */
const ta = await page.evaluate(() => {
  const e = document.getElementById("studyInput");
  if (!e) return null;
  const b = e.getBoundingClientRect();
  const cs = getComputedStyle(e);
  return { tag: e.tagName, h: b.height, bottom: b.bottom, fs: parseFloat(cs.fontSize), vh: innerHeight };
});
t("输入栏是 textarea（可多行）", ta && ta.tag === "TEXTAREA");
t("输入栏高度 ≥64px", ta && ta.h >= 64);
t("输入栏在视口内", ta && ta.bottom <= ta.vh + 1);
const chrome = await page.evaluate(() => ({
  navDisplay: getComputedStyle(document.getElementById("mainnav")).display,
  topDisplay: getComputedStyle(document.getElementById("topbar")).display,
  vh: innerHeight
}));
t("课堂隐藏全局顶底栏", chrome.navDisplay === "none" && chrome.topDisplay === "none");
t("输入栏留在视口内", ta && ta.bottom <= chrome.vh + 1);
const copyH = await rect(".study-live-compose");
t("输入区整体常驻（不随对话滚动）", copyH && copyH.bottom <= chrome.vh + 1);

/* 4) 问题区字号/行高提升 */
const q = await page.evaluate(() => {
  const e = document.querySelector(".study-q");
  const cs = getComputedStyle(e);
  return { fs: parseFloat(cs.fontSize), lh: parseFloat(cs.lineHeight), text: e.textContent };
});
t("问题区字号 ≥15px", q && q.fs >= 15);
t("问题区行高 ≥1.6 倍字号", q && q.lh >= q.fs * 1.6);
t("问题正文完整显示", q && q.text.includes("变化量是多少"));

/* 4.5) 常显开状态：按钮变长后仍不与进度条重叠、不横向溢出 */
await page.evaluate(() => document.querySelector(".study-kpalways").click());
await page.waitForTimeout(300);
const alwaysOn = await page.evaluate(() => {
  const bar = document.querySelector(".study-kpbar").getBoundingClientRect();
  const min = document.querySelector(".study-kpmin").getBoundingClientRect();
  const btn = document.querySelector(".study-kpalways").getBoundingClientRect();
  return { text: document.querySelector(".study-kpalways").textContent,
    overlap: !(btn.x >= min.right - 0.5 || btn.y >= min.bottom - 0.5),
    inside: btn.right <= bar.right + 1 && btn.bottom <= bar.bottom + 1,
    docW: document.documentElement.scrollWidth, vw: innerWidth };
});
t("常显开状态文案可见", alwaysOn.text === "常显开");
t("常显开状态仍不与进度条重叠", alwaysOn.overlap === false);
t("常显开状态不横向溢出", alwaysOn.docW <= alwaysOn.vw + 1 && alwaysOn.inside);
await page.evaluate(() => document.querySelector(".study-kpalways").click());
await page.waitForTimeout(250);

/* 5) 课点卡横向滚动，不硬挤 8 张 */
await page.evaluate(() => studyToggleKpMap());
await page.waitForTimeout(300);
const kps = await page.evaluate(() => {
  const w = document.querySelector(".study-kps");
  if (!w) return null;
  const cards = [...w.querySelectorAll(".study-kp")];
  const b = cards[0].getBoundingClientRect();
  return {
    n: cards.length, sw: w.scrollWidth, cw: w.clientWidth, ox: getComputedStyle(w).overflowX,
    firstW: b.width, firstH: b.height,
    wideEnough: cards.every(c => c.getBoundingClientRect().width >= 110),
    singleRow: cards.every(c => Math.abs(c.getBoundingClientRect().top - b.top) < 1)
  };
});
t("8 张课点卡全部渲染", kps && kps.n === 8);
t("课点区横向可滚动", kps && kps.ox === "auto" && kps.sw > kps.cw);
t("每张课点卡有可读宽度 ≥110px", kps && kps.wideEnough);
t("课点卡单行横排（不竖排硬挤）", kps && kps.singleRow);
t("课点卡高度恢复为正常卡片（<110px）", kps && kps.firstH < 110);
const scrollable = await page.evaluate(() => {
  const w = document.querySelector(".study-kps");
  w.scrollLeft = 400;
  return { left: w.scrollLeft, max: w.scrollWidth - w.clientWidth };
});
t("课点区可实际右滑", scrollable.left > 0);

/* 6) P0-r1：课堂不挂课程设置 DOM；设置退到独立路由 */
const classroom = await page.evaluate(() => ({
  tools: !!document.querySelector(".study-tools"),
  toolsbar: !!document.querySelector(".study-toolsbar"),
  head: !!document.querySelector(".study-head"),
  foot: !!document.querySelector(".study-foot"),
  bar: !!document.querySelector(".study-classbar"),
  help: !!document.querySelector(".study-acts-compact")
}));
t("课堂不挂课程设置 DOM", !classroom.tools && !classroom.toolsbar && !classroom.head);
t("课堂不再重复进度脚注", !classroom.foot);
t("课堂有轻顶栏与单层求助口", classroom.bar && classroom.help);
await page.evaluate(() => openStudy("settings", { courseId: "import-e2e" }));
await page.waitForTimeout(350);
const setUI = await page.evaluate(() => ({
  txt: document.body.innerText,
  hasSel: !!document.querySelector("select"),
  tabs: document.querySelectorAll(".study-route-tabs").length
}));
t("课程设置页承接导师/范围/编组", setUI.txt.includes("主讲导师")
  && setUI.txt.includes("本次范围") && setUI.txt.includes("编组（可选）") && setUI.hasSel);
t("进入详情后收掉根层导航", setUI.tabs === 0);
await page.evaluate(() => openStudy("classroom", { courseId: "import-e2e" }));
await page.waitForTimeout(350);

/* 7) 多行输入：Enter 换行不提交，Ctrl+Enter 才提交 */
await page.locator("#studyInput").click();
await page.keyboard.type("第一行");
await page.keyboard.press("Enter");
await page.keyboard.type("第二行");
const multi = await page.evaluate(() => document.getElementById("studyInput").value);
t("Enter 在输入栏内换行（可多行）", multi.includes("\n") && multi.split("\n").length === 2);
const attemptsBefore = await page.evaluate(() => (ND_STUDY.load() || {}).attempts || 0);
await page.keyboard.press("Control+Enter");
await page.waitForTimeout(800);
const submitted = await page.evaluate(() => ({
  shared: !document.getElementById("studyInput") || !document.getElementById("studyInput").value,
  feedback: (document.querySelector(".study-feedback") || {}).textContent || "",
  attempts: (ND_STUDY.load() || {}).attempts || 0
}));
t("Ctrl+Enter 触发提交（草稿清空或出现判定反馈）", submitted.shared || submitted.feedback.length > 0 || submitted.attempts !== attemptsBefore);

/* 8) P0-11：320px + 字号 1.3 无横向溢出，问题与输入仍可用 */
await page.setViewportSize({ width: 320, height: 800 });
await page.evaluate(() => document.documentElement.style.setProperty("--fs", "1.3"));
await page.waitForTimeout(300);
const narrow = await page.evaluate(() => {
  const q = document.querySelector(".study-q");
  const ta = document.getElementById("studyInput");
  const nav = document.getElementById("mainnav");
  const tb = ta ? ta.getBoundingClientRect() : null;
  return {
    docW: document.documentElement.scrollWidth, vw: innerWidth,
    qfs: q ? parseFloat(getComputedStyle(q).fontSize) : 0,
    qText: q ? q.textContent : "",
    taW: tb ? tb.width : 0,
    taBottom: tb ? tb.bottom : 0,
    navTop: innerHeight
  };
});
t("320px 字号 1.3 无横向溢出", narrow.docW <= narrow.vw + 1);
t("320px 问题字号仍 ≥15px", narrow.qfs >= 15);
t("320px 问题正文未被截断", narrow.qText.includes("变化量是多少"));
t("320px 输入栏有可用宽度且不压底栏", narrow.taW >= 120 && narrow.taBottom <= narrow.navTop + 1);

/* 9) 软键盘近似：视口高度压到 520，问题与输入仍在可见区 */
await page.setViewportSize({ width: 360, height: 520 });
await page.evaluate(() => { if (window.__studyViewportSync) window.__studyViewportSync(); });
await page.waitForTimeout(250);
const keyboard = await page.evaluate(() => {
  const chat = document.getElementById("studyChat");
  const q = document.querySelector(".study-q");
  const ta = document.getElementById("studyInput");
  const nav = document.getElementById("mainnav");
  const cb = chat ? chat.getBoundingClientRect() : null;
  const qb = q ? q.getBoundingClientRect() : null;
  const tb = ta ? ta.getBoundingClientRect() : null;
  return {
    qVisible: !!(cb && qb && qb.bottom > cb.top && qb.top < cb.bottom),
    taVisible: !!(tb && tb.top >= 0 && tb.bottom <= innerHeight + 1),
    docH: document.documentElement.scrollHeight, vh: innerHeight
  };
});
t("视口变矮后当前问题仍在对话区可见", keyboard.qVisible);
t("视口变矮后输入栏仍在视口内", keyboard.taVisible);
t("视口变矮不产生整页纵向滚动", keyboard.docH <= keyboard.vh + 1);

/* 10) 离开课堂无残态：studymode 清除；再进入仍回到课堂 */
await page.evaluate(() => setNav("product"));
await page.waitForTimeout(250);
const left = await page.evaluate(() => ({
  studymode: document.body.classList.contains("studymode"),
  immersive: document.body.classList.contains("immersive")
}));
t("离开课堂清除 studymode/immersive", left.studymode === false && left.immersive === false);
await page.evaluate(() => showStudy());
await page.waitForTimeout(300);
const backIn = await page.evaluate(() => ({
  studymode: document.body.classList.contains("studymode"),
  hasChat: !!document.getElementById("studyChat")
}));
t("再进入课堂恢复整屏布局", backIn.studymode && backIn.hasChat);

/* 11) P0-r1：一级入口 → 今天 → 继续那一问 → 手札 */
await page.setViewportSize({ width: 360, height: 800 });
await page.evaluate(() => setNav("product"));
await page.waitForTimeout(300);
const navInfo = await page.evaluate(() => {
  const btns = [...document.querySelectorAll("#mainnav button")];
  const navs = btns.map(b => b.dataset.nav);
  return { n: btns.length, navs, studyAfterChat: navs.indexOf("study") === navs.indexOf("chat") + 1 };
});
t("底栏五项且同修紧跟在聊天之后", navInfo.n === 5 && navInfo.studyAfterChat);
await page.click('#mainnav button[data-nav="study"]');
await page.waitForTimeout(700);
const today = await page.evaluate(() => ({
  nav: NAV, route: STUDY_NAV.route,
  tabs: document.querySelectorAll(".study-route-tab").length,
  heroes: document.querySelectorAll(".study-hero").length,
  active: (document.querySelector("#mainnav button.active") || {}).dataset.nav
}));
t("同修一击到「今天」且底栏选中", today.nav === "study" && today.route === "today" && today.active === "study");
t("根层只有今天/课程/手札三页", today.tabs === 3);
t("今天最多一张主卡", today.heroes === 1);

await page.click(".study-route-tab:nth-child(2)");
await page.waitForTimeout(300);
const courses = await page.evaluate(() => ({
  route: STUDY_NAV.route, rows: document.querySelectorAll(".study-course-row").length
}));
t("课程页列出一门课", courses.route === "courses" && courses.rows >= 1);
await page.click(".study-course-row");
await page.waitForTimeout(300);
const course = await page.evaluate(() => ({
  route: STUDY_NAV.route, primary: (document.querySelector(".study-primary .btn") || {}).textContent
}));
t("课程详情只给继续/开新节一个主动作", course.route === "course" && !!course.primary);
await page.click(".study-primary .btn");
await page.waitForTimeout(600);
const cls = await page.evaluate(() => ({
  route: STUDY_NAV.route,
  bar: !!document.querySelector(".study-classbar"),
  q: !!document.querySelector(".study-q"),
  navHidden: getComputedStyle(document.getElementById("mainnav")).display === "none"
}));
t("点继续直达上次那一问", cls.route === "classroom" && cls.q && cls.bar && cls.navHidden);
await page.click(".study-acts-compact .btn");
await page.waitForTimeout(250);
const help = await page.evaluate(() => ({
  n: document.querySelectorAll(".study-helpmenu .btn").length,
  labels: [...document.querySelectorAll(".study-helpmenu .btn")].map(b => b.textContent)
}));
t("课内只有单层求助菜单", help.n >= 3 && help.labels.includes("提示")
  && help.labels.includes("直接讲") && help.labels.includes("先跳过"));
await page.evaluate(() => studyBack());
await page.waitForTimeout(350);
await page.evaluate(() => openStudy("journal"));
await page.waitForTimeout(350);
const journal = await page.evaluate(() => ({
  route: STUDY_NAV.route,
  rows: document.querySelectorAll(".study-journal-row").length,
  weekly: document.body.innerText.includes("学习周报")
}));
t("手札根页有课次时间线", journal.route === "journal" && journal.rows >= 1);
t("周报/画像只在手札找得到", journal.weekly);
await page.setViewportSize({ width: 320, height: 800 });
await page.waitForTimeout(300);
const narrowNav = await page.evaluate(() => ({
  docW: document.documentElement.scrollWidth, vw: innerWidth,
  rects: [...document.querySelectorAll("#mainnav button")].map(b => {
    const r = b.getBoundingClientRect();
    return { w: r.width, right: r.right };
  })
}));
t("320px 五栏不横向溢出", narrowNav.docW <= narrowNav.vw + 1);
t("320px 五项各自 ≥44px 可点", narrowNav.rects.every(r => r.w >= 44));

/* 单题复习也是一屏一事：目标卡直达、隐藏全局栏、退出清除整屏态。 */
await page.setViewportSize({ width: 360, height: 800 });
const reviewId = await page.evaluate(() => {
  const cid = "import-e2e";
  const L = ND_STUDY.lessonById(cid);
  let s = ND_STUDY.readSession(cid) || ND_STUDY.startLesson(cid, Date.now() - 86400000);
  const card = ND_STUDY.ensureReviewCard(s, L, L.kps[0], Date.now() - 86400000);
  card.due = Date.now() - 1000;
  card.status = "pending";
  ND_STUDY.save(s);
  openStudy("review", { courseId: cid, reviewId: card.id }, "today");
  return card.id;
});
await page.waitForTimeout(350);
const reviewScreen = await page.evaluate(() => ({
  route: STUDY_NAV.route,
  mode: document.body.classList.contains("studyreviewmode"),
  navHidden: getComputedStyle(document.getElementById("mainnav")).display === "none",
  target: !!document.querySelector(".study-review-q"),
  count: __studyReviewUI.total
}));
t("目标闪卡直达独立复习屏并隐藏底栏", reviewScreen.route === "review" && reviewScreen.mode
  && reviewScreen.navHidden && reviewScreen.target && reviewScreen.count >= 1);
await page.evaluate(() => studyBack());
await page.waitForTimeout(250);
t("离开单题复习清除整屏态", !await page.evaluate(() => document.body.classList.contains("studyreviewmode")));

t("无页面脚本异常", errors.length === 0);

/* 12) 冷加载失败可重试；加载中切聊天不被迟到回调盖回 */
const ctx2 = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
await ctx2.addInitScript(() => {
  try{ localStorage.setItem("nd_onboarded", "1"); }catch (e) {}
});
const page2 = await ctx2.newPage();
const errors2 = [];
page2.on("pageerror", (e) => errors2.push(String(e && e.message || e)));
let blocked = true, delayAfter = 900;
await page2.route(/\/js\/app_study\.js$/, async (route) => {
  if (blocked) { await route.fulfill({ status: 500, body: "blocked" }); return; }
  if (delayAfter) { await new Promise((r) => setTimeout(r, delayAfter)); delayAfter = 0; }
  await route.continue();
});
await page2.goto(BASE, { waitUntil: "load" });
await page2.waitForFunction(() => typeof NAV !== "undefined" && typeof setNav === "function", null, { timeout: 15000 });
await page2.waitForTimeout(200);
await page2.evaluate(() => setNav("study"));
await page2.waitForTimeout(1200);
const failed = await page2.evaluate(() => ({
  nav: NAV,
  retry: !!document.querySelector(".study-route-error .btn"),
  text: (document.querySelector(".study-route-error") || {}).textContent || ""
}));
t("同修冷加载失败留在可重试骨架", failed.nav === "study" && failed.retry && failed.text.includes("加载失败"));
blocked = false;
await page2.unroute(/\/js\/app_study\.js$/);
await page2.route(/\/js\/app_study\.js$/, async (route) => {
  if (delayAfter) { await new Promise((r) => setTimeout(r, delayAfter)); delayAfter = 0; }
  await route.continue();
});
await page2.click(".study-route-error .btn");
await page2.waitForTimeout(80);
await page2.evaluate(() => setNav("chat"));
await page2.waitForTimeout(1800);
const afterRace = await page2.evaluate(() => ({
  nav: NAV,
  title: (document.getElementById("title") || {}).textContent || "",
  study: !!document.querySelector(".study-route"),
  chatmode: document.body.classList.contains("chatmode")
}));
t("加载中切聊天后迟到回调不盖回同修", afterRace.nav === "chat" && !afterRace.study && afterRace.title === "选个角色开聊");
await page2.evaluate(() => setNav("study"));
await page2.waitForTimeout(600);
const reloaded = await page2.evaluate(() => ({
  route: STUDY_NAV.route,
  tabs: document.querySelectorAll(".study-route-tab").length
}));
t("重试成功后同修进入今天", reloaded.route === "today" && reloaded.tabs === 3);
t("同修冷加载页无脚本异常", errors2.length === 0);
await ctx2.close();

await browser.close();
console.log(`\n同修布局 e2e：${pass}/${pass + fail} 项通过`);
if (fail) { console.log("FAILED:", fail); process.exit(1); }
