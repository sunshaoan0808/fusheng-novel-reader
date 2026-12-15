// 同修首页结构化仪表盘真浏览器冒烟：360×800 入口可见、四块结构、真实计数、直达课堂、空状态引导。
// 跑法：PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers node e2e/tongxiu-dash.mjs
// 需静态服务：python3 -m http.server 8901 --directory www
import { chromium } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const browser = await chromium.launch();

async function seedCourse(ctx){
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("nd_onboarded", "1");
      localStorage.setItem("nd_immguide", "1");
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
        version: 1, id: "import-dash", title: "实验设计 · 交互作用与正交表", builtin: false, tutor: "吴用",
        intro: "导入教材。", outro: "收工。", sections: [{ id: "s1", title: "第一章", text: "实验设计正文" }],
        kps, status: "ready", goalType: "study", createdAt: Date.now(), updatedAt: Date.now(),
        charCount: 6, chunkMax: 4000, sourceType: "paste"
      }]));
      localStorage.setItem("nd_study_active", "import-dash");
    } catch (e) {}
  });
}

/* ---------- A. 有真实数据：仪表盘 + 直达课堂 ---------- */
{
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
  await seedCourse(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e && e.message || e)));
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => typeof openStudy === "function", null, { timeout: 20000 });
  await page.evaluate(() => openStudy("today"));
  await page.waitForFunction(() => typeof ND_STUDY !== "undefined" && !!document.querySelector(".study-route-today"), null, { timeout: 20000 });
  await page.evaluate(() => {
    const E = window.ND_STUDY;
    const cid = "import-dash";
    const now = Date.now();
    E.startLesson(cid, now - 5000);
    const s = E.readSession(cid);
    s.reviews = s.reviews || [];
    s.reviews.push({ id: "rv-kp1", kpId: "kp1", kpTitle: "主效应与交互", interval: 1, due: now - 1000, status: "pending", createdAt: now - 5000 });
    s.evidence = s.evidence || [];
    s.evidence.push({ id: "ev-wrong", kpId: "kp1", kpVersion: 0, stepId: "kp1s1", question: "先只算一格：B 低时，A 从低到高让结果从 10 变到 6。这次变化量是多少？", answer: "4", verdict: "wrong", mode: "self", ts: now - 500 });
    E.save(s);
    E.noteActivity(cid, 3, now);
    openStudy("today");
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => { const b = document.querySelector(".study-dash-go"); if (b && b.scrollIntoView) b.scrollIntoView({ block: "center" }); });
  await page.waitForTimeout(200);

  const dash = await page.evaluate(() => {
    const txt = document.body.innerText;
    const hero = document.querySelector(".study-hero");
    const go = document.querySelector(".study-dash-go");
    const nav = document.querySelector('#mainnav button[data-nav="study"]');
    const nb = nav ? nav.getBoundingClientRect() : null;
    const gb = go ? go.getBoundingClientRect() : null;
    return {
      route: STUDY_NAV.route,
      secs: document.querySelectorAll(".study-dash-sec").length,
      heroes: document.querySelectorAll(".study-hero").length,
      kps: document.querySelectorAll(".study-dash-kp").length,
      qn: [...document.querySelectorAll(".study-dash-qn")].map(e => e.textContent.replace(/\s+/g, " ").trim()),
      txt, hero: !!hero, input: !!document.getElementById("studyInput"),
      go: gb ? { w: gb.width, h: gb.height, bottom: gb.bottom } : null,
      nav: nb ? { w: nb.width, h: nb.height, x: nb.x, y: nb.y } : null,
      docW: document.documentElement.scrollWidth, vw: innerWidth,
      vh: innerHeight
    };
  });
  t("同修入口在底栏可见且有触控尺寸", dash.nav && dash.nav.w >= 44 && dash.nav.h >= 32 && dash.nav.y < dash.vh);
  t("打开同修先到结构化仪表盘", dash.route === "today" && dash.secs === 4);
  t("仪表盘包含今日任务/学习进度/复习队列/课程地图", ["今日任务", "学习进度", "复习队列", "课程地图"].every(x => dash.txt.includes(x)));
  t("首页只有一张主卡且不是对话框", dash.heroes === 1 && dash.hero && !dash.input);
  t("学习进度显示连续天数与真实计数", dash.txt.includes("连续 1 天") && dash.txt.includes("累计原答 1 条"));
  t("复习队列显示闪卡 1 到期与错题 1 待重练", dash.txt.includes("闪卡 1 到期") && dash.txt.includes("错题 1 待重练") && dash.qn.length === 2);
  t("课程地图列出 8 个知识点", dash.kps === 8);
  t("当前课题卡与继续学习按钮可见", dash.txt.includes("当前课题") && dash.go && dash.go.w >= 200 && dash.go.h >= 44 && dash.go.bottom <= dash.vh);
  t("360 宽无横向溢出", dash.docW <= dash.vw + 1);
  t("首页无运行时报错", errors.length === 0);

  await page.click(".study-dash-go");
  await page.waitForTimeout(500);
  const cls = await page.evaluate(() => ({
    route: STUDY_NAV.route,
    input: !!document.getElementById("studyInput"),
    role: (document.querySelector(".study-classrole") || {}).textContent || "",
    q: (document.querySelector(".study-q") || {}).textContent || ""
  }));
  t("继续学习直达课堂当前问", cls.route === "classroom" && cls.input && cls.q.includes("变化量是多少"));
  t("课堂标明讲解判分通道", cls.role.includes("讲解") && cls.role.includes("判分"));

  /* 底栏同修一键回根页今天 */
  await page.evaluate(() => setNav("product"));
  await page.waitForTimeout(250);
  await page.click('#mainnav button[data-nav="study"]');
  await page.waitForTimeout(500);
  const back = await page.evaluate(() => ({
    route: STUDY_NAV.route,
    dash: !!document.querySelector(".study-route-today"),
    navActive: (document.querySelector("#mainnav button.active") || {}).dataset.nav
  }));
  t("底栏同修永远回到今天仪表盘", back.route === "today" && back.dash && back.navActive === "study");
  await ctx.close();
}

/* ---------- B. 空状态：无课程无记录，有引导 ---------- */
{
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => {
    try { localStorage.setItem("nd_onboarded", "1"); localStorage.setItem("nd_immguide", "1"); } catch (e) {}
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e && e.message || e)));
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => typeof openStudy === "function", null, { timeout: 20000 });
  await page.evaluate(() => openStudy("today"));
  await page.waitForFunction(() => !!document.querySelector(".study-route-today"), null, { timeout: 20000 });
  await page.waitForTimeout(400);
  const empty = await page.evaluate(() => {
    const txt = document.body.innerText;
    return {
      txt,
      emptyBlocks: document.querySelectorAll(".study-dash-empty").length,
      sampleCta: txt.includes("从这一问开始") && txt.includes("用自己的书"),
      docW: document.documentElement.scrollWidth, vw: innerWidth,
      ctaVisible: !!document.querySelector(".study-hero-go")
    };
  });
  t("空状态四块都有引导", empty.emptyBlocks >= 3 && empty.txt.includes("还没有学习记录") && empty.txt.includes("复习队列是空的") && empty.txt.includes("还没有可继续的课程"));
  t("空状态保留本地样课与用自己的书入口", empty.sampleCta && empty.ctaVisible);
  t("空状态 360 宽无横向溢出", empty.docW <= empty.vw + 1);
  t("空状态无运行时报错", errors.length === 0);
  await ctx.close();
}

await browser.close();
console.log(`同修仪表盘 e2e：${pass}/${pass + fail} 项通过`);
if (fail) process.exit(1);
