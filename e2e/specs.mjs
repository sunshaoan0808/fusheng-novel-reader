/* 浮生 · 真浏览器验收层（Playwright + Chromium + Pixel 7 触摸模拟）
 * 加载真实 App（www/，由 run.sh 起静态服务），驱动真实 tap/滚动/布局。
 * 覆盖假 DOM 单元测试结构性测不到的交互层：
 *  - 展开全文：沉浸拦截曾吞掉第一下 tap（2026-11-28 真机实报，要点三次）
 *  - 页内动作重渲的滚动保持（世界书启停 / 存档删除；同批另 6 页由单测守）
 *  - 聊天页 360px 无横向溢出（点按工具条撑破消息宽度的同型回归）
 * 用法：bash e2e/run.sh [www目录] */
import { chromium, devices } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const LONG = "那年春天来得迟，桃花开到三月末才见了影子。她站在廊下，看雨丝斜斜地织进院子里的青砖缝，忽然想起许多年前的一个下午，也是这样的雨，也是这样的风，把窗纸吹得簌簌作响。那时候人还都在，笑声隔着两重院子都听得见，如今想来，竟像上辈子的事了。".repeat(8); /* 约 870 字，越过 600 字折叠阈值 */

let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) { pass++; console.log("  ok:", name); }
  else { fail++; console.log("  FAIL:", name, extra !== undefined ? JSON.stringify(extra) : ""); }
};

const browser = await chromium.launch();

async function freshPage() {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  page.on("dialog", d => d.accept().catch(() => {}));
  const pageErrors = [];
  page.on("pageerror", e => pageErrors.push(e.message));
  /* 老用户态：跳过首启新手引导（nd_onboarded），引导本身不在本层验收范围 */
  await page.addInitScript(() => { try { localStorage.setItem("nd_onboarded", "1"); } catch (e) {} });
  await page.goto(BASE);
  await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
  return { ctx, page, pageErrors };
}

async function enterChat(page) {
  await page.evaluate((long) => {
    const hist = [
      { role: "user", content: "后来呢？" },
      { role: "assistant", content: long },
      { role: "user", content: "再讲讲那天院子里的事。" },
      { role: "assistant", content: "好。" },
    ];
    localStorage.setItem("nd_chat_honglou_full_林黛玉", JSON.stringify(hist));
    return chatWith("honglou_full", "林黛玉");
  }, LONG);
  /* 多开场卡会先弹开场选择半屏：等半屏开稳再点第一个开场（真实用户路径）。
   * 2026-12-12：夹具预置了带用户消息的历史，换开场会先弹「确定重开？」确认，
   * 这里按真实用户路径点确认，否则聊天页不会渲染（旧夹具没这步，一直超时）。 */
  await page.waitForSelector("#opensheet.on .opitem", { timeout: 10000 });
  await page.locator("#opensheet.on .opitem").first().tap();
  await page.waitForSelector("#cfy_yes", { timeout: 1000 }).catch(() => {});
  const reopen = page.locator("#cfy_yes");
  if (await reopen.count()) await reopen.tap();
  await page.waitForSelector("#chatlog .msg", { timeout: 15000 });
  /* 选开场会以开场白重置历史，故进聊后再灌入夹具历史并强制重渲 */
  await page.evaluate((long) => {
    const hist = [
      { role: "user", content: "后来呢？" },
      { role: "assistant", content: long },
      { role: "user", content: "再讲讲那天院子里的事。" },
      { role: "assistant", content: "好。" },
    ];
    saveHist("nd_chat_honglou_full_林黛玉", hist); /* 必须走 saveHist：getHist 先读 RP_STORE 缓存，直写 localStorage 会被影子盖住 */
    __chatRenderSig = null; /* 全局词法变量，必须裸赋值，挂 window 上无效 */
    renderChat();
  }, LONG);
  await page.waitForTimeout(600);
}

/* ---------- 用例 0：启动冒烟 ---------- */
console.log("case: boot");
{
  const { ctx, page, pageErrors } = await freshPage();
  t("App 启动无未捕获异常", pageErrors.length === 0, pageErrors.slice(0, 3));
  await ctx.close();
}

/* ---------- 用例 1：展开全文，一下 tap 展开 ---------- */
console.log("case: fold one-tap");
{
  const { ctx, page } = await freshPage();
  await enterChat(page);
  const btn = page.locator(".bubble.foldable .foldtoggle").first();
  await btn.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => {
    const b = document.querySelector(".bubble.foldable");
    const body = b && b.querySelector(".foldbody");
    return { collapsed: b ? b.classList.contains("collapsed") : null, h: body ? body.getBoundingClientRect().height : 0 };
  });
  t("长消息初始折叠", before.collapsed === true, before);
  await btn.tap();
  await page.waitForTimeout(350);
  const after = await page.evaluate(() => {
    const b = document.querySelector(".bubble.foldable");
    const body = b && b.querySelector(".foldbody");
    const bt = b && b.querySelector(".foldtoggle");
    return { collapsed: b ? b.classList.contains("collapsed") : null, h: body ? body.getBoundingClientRect().height : 0, label: bt ? bt.textContent : "" };
  });
  t("一下 tap 即展开（不再被沉浸拦截吞掉）", after.collapsed === false, after);
  t("按钮文案变「收起」", after.label === "收起", after);
  t("正文真实高度展开", after.h > before.h + 100, { before: before.h, after: after.h });
  await ctx.close();
}

/* ---------- 用例 2：聊天页无横向溢出（工具条浮现时） ---------- */
console.log("case: chat no horizontal overflow");
{
  const { ctx, page } = await freshPage();
  await enterChat(page);
  const bubble = page.locator("#chatlog .msg .bubble").first();
  await bubble.scrollIntoViewIfNeeded();
  await bubble.tap();
  await page.waitForTimeout(800);
  await bubble.tap();
  await page.waitForTimeout(500);
  const m = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    iw: window.innerWidth,
    tools: !!document.querySelector(".msgtools"),
  }));
  t("360px 下无横向溢出", m.sw <= m.iw + 1, m);
  await ctx.close();
}

/* ---------- 用例 3：世界书启停后滚动保持 ---------- */
console.log("case: lore toggle keeps scroll");
{
  const { ctx, page } = await freshPage();
  await enterChat(page);
  await page.evaluate(() => {
    const arr = [];
    for (let i = 0; i < 30; i++) arr.push({ key: ["条目" + i], content: "世界书内容 " + i + "，用于撑起列表高度。", enabled: true });
    saveLore(CHAT.runId, arr);
    renderLoreList(CHAT.runId);
  });
  await page.waitForTimeout(300);
  const toggles = page.locator("button", { hasText: "停用" });
  await toggles.nth(20).scrollIntoViewIfNeeded(); /* 先把目标滚进视口并停稳，再记基线：tap 自带的 scrollIntoView 不算页面行为 */
  await page.waitForTimeout(250);
  const y0 = await page.evaluate(() => window.scrollY);
  t("列表可滚到深处", y0 >= 800, y0);
  await toggles.nth(20).tap();
  await page.waitForTimeout(300);
  const y1 = await page.evaluate(() => window.scrollY);
  t("点第 21 条停用后不弹回页首", Math.abs(y1 - y0) <= 30, { y0, y1 });
  await ctx.close();
}

/* ---------- 用例 4：存档删除后滚动保持 ---------- */
console.log("case: saves delete keeps scroll");
{
  const { ctx, page } = await freshPage();
  await enterChat(page);
  await page.evaluate(() => {
    const slots = [];
    for (let i = 0; i < 15; i++) slots.push({ id: 1732000000000 + i, name: "存档 " + i, ts: Date.now() - i * 60000, history: [{ role: "user", content: "x" }], parentId: null }); /* id 用数字：生产 id 恒为 Date.now()，字符串 id 不是真实形态 */
    /* 必须走 savesStoreSet：getSaves 先读 RP_STORE 内存镜像，直写 localStorage
       会被镜像里的旧值盖住（与 saveHist 同一条夹具口径）。 */
    savesStoreSet(savesKey(), JSON.stringify(slots));
    renderSaves();
  });
  await page.waitForTimeout(300);
  const del = page.locator("button", { hasText: "删除" });
  await del.nth(10).scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  const y0 = await page.evaluate(() => window.scrollY);
  t("存档列表可滚到深处", y0 >= 400, y0);
  await del.nth(10).tap();
  /* 删除已从原生 confirm 改为 App 内 uiConfirm（2026-11 原生弹窗清零），
   * 夹具按真实路径点确认；不点则存档不会删。 */
  await page.waitForSelector("#cfy_yes", { timeout: 2000 }).catch(() => {});
  const delYes = page.locator("#cfy_yes");
  if (await delYes.count()) await delYes.tap();
  await page.waitForTimeout(400);
  const st = await page.evaluate(() => ({ y: window.scrollY, left: getSaves().length }));
  t("删第 11 个存档后不弹回页首", Math.abs(st.y - y0) <= 30, { y0, y1: st.y });
  t("存档确实删掉一个", st.left === 14, st);
  await ctx.close();
}

/* 章节进度页「返回聊天」：曾误调 run 页签函数 setTab("chat")，RUN 为 null 时
 * 抛 TypeError 中断 onclick，按钮点了没反应（2026-11-28 猴子遍历抓到） */
console.log("case: chapter picker back to chat");
{
  const { ctx, page, pageErrors } = await freshPage();
  await enterChat(page);
  const errBefore = pageErrors.length;
  await page.evaluate(() => chapterPicker());
  await page.waitForTimeout(300);
  const back = page.locator("button.back", { hasText: "返回聊天" });
  t("章节进度页有返回按钮", (await back.count()) === 1, await back.count());
  await back.first().tap();
  await page.waitForTimeout(500);
  const st = await page.evaluate(() => ({ msgs: document.querySelectorAll("#chatlog .msg").length, errs: 0 }));
  t("点返回后回到聊天且消息在", st.msgs >= 1, st);
  t("返回过程无未捕获异常", pageErrors.length === errBefore, pageErrors.slice(errBefore));
  await ctx.close();
}

/* llm-v2 W5 设置页「模型」节冒烟（shift/on 两种模式）：
 * on → 只渲染新版节（①②③⑤），旧主表单/旧用途卡不出现；快速配置保存 → 刷新 → resolve 生效；
 * shadow → 仍走旧渲染（回滚分支零代码）。 */
console.log("case: llm-v2 settings model section");
{
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", e => errs.push(e.message));
  await page.addInitScript(() => {
    try {
      localStorage.setItem("nd_onboarded", "1");
      if (localStorage.getItem("nd_llm_v2_mode")) return; /* 刷新后保留保存结果，不重灌夹具 */
      localStorage.setItem("nd_llm_v2_mode", JSON.stringify({ mode: "on", by: "user" }));
      localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://e2e.test/v1", key: "sk-e2e-fake", model: "m-before" }));
      localStorage.setItem("nd_llm_providers_v1", JSON.stringify([{ id: "p1", name: "E2E", base: "https://e2e.test/v1", key: "sk-e2e-fake", models: ["m-before"] }]));
      localStorage.setItem("nd_llm_roles_v1", JSON.stringify({ chat: { pid: "p1", model: "m-before" } }));
    } catch (e) {}
  });
  await page.goto(BASE);
  await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
  await page.evaluate(() => setNav("settings", "api"));
  await page.waitForSelector("#llm_v2_box", { timeout: 10000 });
  const st = await page.evaluate(() => ({
    v2: !!document.getElementById("llm_v2_box"), oldForm: !!document.getElementById("api_cfg_card"),
    oldRoles: !!document.getElementById("llm_roles_box"), quick: !!document.getElementById("lm_quick_base"),
    roles: !!document.getElementById("lm_roles"), adv: !!document.getElementById("llm_adv_box"),
    mode: LLM.v2.mode(), keyInDom: document.documentElement.innerHTML.indexOf("sk-e2e-fake") >= 0,
  }));
  t("on：只渲染新版「模型」节，旧三卡不渲染", st.v2 && !st.oldForm && !st.oldRoles, st);
  t("on：①②③⑤ 都在（快速配置/连接/用途/高级）", st.quick && st.roles && st.adv, st);
  t("设置页 DOM 不回显 Key", !st.keyInDom, st);
  await page.locator("#lm_quick_model").fill("m-after");
  await page.locator("#lm_quick_key").fill("sk-e2e-fake");
  await page.locator("#llm_v2_quickcard button", { hasText: "保存" }).first().tap();
  await page.waitForTimeout(400);
  const saved = await page.evaluate(() => ({ model: LLM.resolve("chat").model, v2: LLM.v2.state().roles.chat.model }));
  t("on：快速配置保存写进 v2 且 resolve 生效", saved.model === "m-after" && saved.v2 === "m-after", saved);
  await page.reload();
  await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
  await page.evaluate(() => setNav("settings", "api"));
  /* 用 waitForFunction 而非 waitForSelector：设置页 DOM 由 showMe 二次 prepend，Chrome 下 waitForSelector
   * 偶发一直判不可见（元素在、boundingBox 有、checkVisibility true），已实测排除产品问题。 */
  await page.waitForFunction(() => { const b = document.getElementById("llm_v2_box"); return !!(b && b.textContent && b.textContent.length > 20); }, null, { timeout: 10000 });
  const after = await page.evaluate(() => { const b = document.getElementById("llm_v2_box"); return { txt: b ? b.textContent : "", model: LLM.resolve("chat").model }; });
  t("on：刷新后状态条与 resolve 仍是新模型", after.model === "m-after" && after.txt.indexOf("m-after") >= 0, after);
  await page.evaluate(() => LLM_ADV.act("shadow"));
  await page.waitForTimeout(400);
  const sh = await page.evaluate(() => ({ mode: LLM.v2.mode(), v2: !!document.getElementById("llm_v2_box"),
    oldForm: !!document.getElementById("api_cfg_card"), oldRoles: !!document.getElementById("llm_roles_box") }));
  t("shadow：整页回旧渲染（回滚分支零代码）", sh.mode === "shadow" && !sh.v2 && sh.oldForm && sh.oldRoles, sh);
  t("设置页切换过程无未捕获异常", errs.length === 0, errs);
  await ctx.close();
}

await browser.close();
console.log(`e2e: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
