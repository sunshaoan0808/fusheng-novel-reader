/* 主题包样板期 e2e（M5）：四套主题逐套切换后壁纸 / 主题包 CSS / Logo / 助手头像与名字确实变化；
 * 同时输出首页+设置+聊天+助手截图到 dispatch/theme2-shots/ 供用户验收。
 * 用法：E2E_BASE=http://127.0.0.1:8901/index.html NODE_PATH=<playwright> node e2e/theme-pack.mjs */
import { chromium, devices } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const SHOT_DIR = process.env.THEME_SHOT_DIR || path.join(process.env.HOME, "workspace/dispatch/theme2-shots");
fs.mkdirSync(SHOT_DIR, { recursive: true });

const PACKS = {
  nixiao:   { name: "霓", wall: "assets/themes/nixiao/wall.webp",   avatar: "assets/themes/nixiao/avatar.webp",   sd: "a" },
  xiuchen:  { name: "砂", wall: "assets/themes/xiuchen/wall.webp",  avatar: "assets/themes/xiuchen/avatar.webp",  sd: "b" },
  tieqiong: { name: "穹", wall: "assets/themes/tieqiong/wall.webp", avatar: "assets/themes/tieqiong/avatar.webp", sd: "c" },
  suzhou:   { name: "昼", wall: "assets/themes/suzhou/wall.webp",   avatar: "assets/themes/suzhou/avatar.webp",   sd: "a" },
};
const md5 = b => createHash("md5").update(b).digest("hex");
let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n, extra !== undefined ? JSON.stringify(extra) : "")); };

const browser = await chromium.launch();

async function freshPage(theme) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  page.on("dialog", d => d.accept().catch(() => {}));
  const pageErrors = [];
  const failedReq = [];
  page.on("pageerror", e => pageErrors.push(e.message));
  const origin = new URL(BASE).origin;
  page.on("requestfailed", r => { if (r.url().startsWith(origin)) failedReq.push("REQFAIL " + r.url()); });
  /* 打回修复：404/500 不会触发 requestfailed，必须另听 response 状态码才不漏检。 */
  page.on("response", r => { if (r.url().startsWith(origin) && r.status() >= 400) failedReq.push(r.status() + " " + r.url()); });
  /* 开发态静态服务没有 APK 构建产物 build-info.json，ailog 的一次性 fetch 会打 404；
   * 这是预期开发态缺失，测试里用 200 空壳兜住，避免污染“零 404”验收口径。 */
  await page.route("**/build-info.json", r => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await page.addInitScript((th) => {
    try {
      localStorage.setItem("nd_onboarded", "1");
      localStorage.setItem("nd_theme_v1", th);
      localStorage.setItem("nd_bg_src_v1", "theme");
      localStorage.setItem("nd_home_v11", "0"); /* 截书架首页（方向稿合同：顶栏浮生 + hero + 助手卡）；三分区新首页书架段复用同一 shelfBodyHTML */
      localStorage.removeItem("nd_classics_persona");
      localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
      localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false, worldsim: false, director: false }));
    } catch (e) {}
  }, theme);
  await page.goto(BASE);
  await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
  await page.waitForTimeout(500);
  return { ctx, page, pageErrors, failedReq };
}

async function gotoHome(page) {
  /* 真首页 = 书架首页（showRuns/shelfBodyHTML；三分区新首页的书架段复用同一份）：
   * 有顶栏「浮生」data-brand、场景头图 .pack-hero、常驻小助手卡 .pack-asst 与书封 .bw-card。 */
  await page.evaluate(() => {
    if (typeof showRuns === "function") showRuns();
    else if (typeof worldHomeTab === "function") worldHomeTab("shelf");
  });
  await page.waitForSelector(".pack-hero", { timeout: 10000 });
  await page.waitForSelector(".pack-asst", { timeout: 10000 });
  await page.waitForTimeout(350);
}

async function gotoSettings(page) {
  await page.evaluate(() => { if (typeof showSettings === "function") showSettings(); });
  await page.waitForFunction(() => !!document.getElementById("themecardsbox"), null, { timeout: 10000 });
  await page.waitForTimeout(200);
}

async function enterChat(page) {
  await page.evaluate(() => {
    if (typeof chatWith === "function") chatWith("honglou_full", "林黛玉");
    else startChat("honglou_full", "林黛玉");
  });
  await page.waitForSelector("#opensheet.on .opitem", { timeout: 10000 }).catch(() => {});
  if (await page.locator("#opensheet.on .opitem").count()) {
    await page.locator("#opensheet.on .opitem").first().tap();
    const reopen = page.locator("#cfy_yes");
    await page.waitForSelector("#cfy_yes", { timeout: 800 }).catch(() => {});
    if (await reopen.count()) await reopen.tap();
  }
  await page.waitForSelector("#chatlog .msg", { timeout: 15000 });
  await page.evaluate(() => {
    const hist = [
      { role: "user", content: "今晚的夜色怎么样？" },
      { role: "assistant", content: "霓虹在雨里铺开，风从高楼之间穿过。远处钟声敲了三下，街角的面摊还亮着灯。", ts: 1730000000000 },
      { role: "user", content: "再讲讲那条街。" },
      { role: "assistant", content: "灯牌一格一格地亮着，湿漉漉的路面把光揉成碎片。有人撑伞走过，影子被拉得很长。", ts: 1730000060000 },
    ];
    saveHist("nd_chat_honglou_full_林黛玉", hist);
    __chatRenderSig = null;
    renderChat();
  });
  await page.waitForTimeout(600);
}

async function snap(page, name) {
  const buf = await page.screenshot({ type: "png" });
  fs.writeFileSync(path.join(SHOT_DIR, name), buf);
  return buf;
}

/* ---------- 四套逐套：独立上下文冷启动 + 同页动态切换 ---------- */
for (const [tid, meta] of Object.entries(PACKS)) {
  const { ctx, page, pageErrors, failedReq } = await freshPage(tid);
  const st = await page.evaluate(() => {
    const root = document.documentElement;
    const link = document.getElementById("themepackCss");
    const cs = link ? getComputedStyle(link) : null;
    return {
      pack: root.getAttribute("data-pack"),
      logo: root.getAttribute("data-logo"),
      asstAttr: root.getAttribute("data-asst-avatar"),
      packWall: root.style.getPropertyValue("--pack-wall"),
      asstAvatar: root.style.getPropertyValue("--asst-avatar"),
      linkHref: link ? link.getAttribute("href") : null,
      linkAttached: !!(link && link.parentNode === document.head),
      appBg: getComputedStyle(document.getElementById("app")).backgroundImage,
      asstName: (typeof ND_CLASSICS !== "undefined") ? ND_CLASSICS.displayName() : null,
      themeAsst: (typeof ND_CLASSICS !== "undefined" && ND_CLASSICS.themeAsst()) ? ND_CLASSICS.themeAsst().name : null,
    };
  });
  t(tid + " 冷启动 data-pack/data-logo", st.pack === tid && st.logo === tid, st);
  t(tid + " 懒加载当前主题 CSS", st.linkHref === "assets/themes/" + tid + "/theme.css" && st.linkAttached, st);
  t(tid + " --pack-wall 指向专属壁纸", st.packWall.includes(meta.wall), st.packWall);
  t(tid + " 首页背景含专属壁纸", st.appBg.includes(meta.wall), st.appBg.slice(0, 160));
  t(tid + " 助手头像变量+属性随主题", st.asstAttr === tid && st.asstAvatar.includes(meta.avatar), st);
  t(tid + " 主题助手名字=" + meta.name, st.asstName === meta.name && st.themeAsst === meta.name, st);

  /* 打回修复：先截真首页（书架页，含 hero/助手卡/书封），再进设置/助手/聊天。 */
  await gotoHome(page);
  const home = await page.evaluate(() => ({
    title: document.getElementById("title")?.textContent || "",
    brand: document.getElementById("title")?.getAttribute("data-brand") || "",
    hero: !!document.querySelector(".pack-hero"),
    heroImg: document.querySelector(".pack-hero img")?.getAttribute("src") || "",
    asst: !!document.querySelector(".pack-asst"),
    asstName: document.querySelector(".pack-asst-nm")?.textContent || "",
    books: document.querySelectorAll(".bookwall .bw-card").length,
    settingsBox: !!document.getElementById("themecardsbox"),
  }));
  t(tid + " 真首页含 hero/助手卡/书架且不是设置页", home.title === "浮生" && home.brand === "1"
    && home.hero && home.heroImg.includes("assets/themes/" + tid + "/hero.webp")
    && home.asst && home.asstName.includes("AI · " + meta.name)
    && home.books > 0 && !home.settingsBox, home);
  const homeHash = md5(await snap(page, tid + "-home.png"));

  /* 设置页主题卡：横版精选预览 + 完整主题包分区 + 小助手跟随主题预览 */
  await gotoSettings(page);
  const settings = await page.evaluate(() => {
    const cards = [...document.querySelectorAll("#themecardsbox .packcard")];
    const imgs = [...document.querySelectorAll("#themecardsbox .packcard .packprev2 img")];
    const badge = document.querySelector("#themecardsbox .packcard .pkbadge");
    const follow = document.getElementById("asstfollowbox");
    const box = document.getElementById("themecardsbox");
    const rows = cards.map(c => {
      const r = c.getBoundingClientRect();
      const pr = c.querySelector(".packprev2")?.getBoundingClientRect();
      const tr = c.querySelector(".tname")?.getBoundingClientRect();
      const img = c.querySelector(".packprev2 img");
      return { left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height),
        prevW: pr ? Math.round(pr.width) : 0, prevH: pr ? Math.round(pr.height) : 0,
        tnameH: tr ? Math.round(tr.height) : 0, imgLoaded: !!(img && img.complete && img.naturalWidth > 0) };
    });
    const palette = [...box.querySelectorAll(".themerow:not(.packrow) .themecard")].slice(0, 3)
      .map(c => Math.round(c.getBoundingClientRect().width));
    return { cards: cards.length, imgSrcs: imgs.map(i => i.getAttribute("src")), badge: badge ? badge.textContent : "",
      hasPackSection: /完整主题包/.test(box.textContent || ""),
      hasDarkSection: /中式色板 · 夜间/.test(box.textContent || ""),
      hasLightSection: /中式色板 · 日间/.test(box.textContent || ""),
      hasFollow: !!follow && /小助手跟随主题/.test(follow.textContent || ""),
      followAvatar: follow ? (follow.querySelector("img") || {}).src || "" : "",
      heroOnSettings: !!document.querySelector(".pack-hero"), rows, palette };
  });
  const settingsHash = md5(await snap(page, tid + "-settings.png"));
  t(tid + " 设置页四张主题包宽卡有预览图", settings.cards === 4 && settings.imgSrcs.every(s => /card-preview\.webp$/.test(s)), settings);
  t(tid + " 设置页完整主题包/色板分区+跟随预览可见", settings.badge === "完整主题包" && settings.hasPackSection
    && settings.hasDarkSection && settings.hasLightSection && settings.hasFollow && settings.followAvatar.includes(meta.avatar), settings);
  t(tid + " 主题包宽卡真 2 列横版（非窄竖条）", settings.rows.length === 4
    && settings.rows.every(r => r.w >= 120 && r.w >= 2 * r.h / 3 && r.prevW >= r.w - 20
      && r.prevW > r.prevH && r.tnameH <= 26 && r.imgLoaded)
    && settings.rows[0].top === settings.rows[1].top && settings.rows[0].left !== settings.rows[1].left
    && settings.rows[2].top > settings.rows[0].top
    && settings.palette.length === 3 && settings.palette.every(w => w >= 60 && w <= 110), settings);
  t(tid + " home 与 settings 截图内容不同（真首页非设置页）", homeHash !== settingsHash
    && !settings.heroOnSettings && home.settingsBox === false, { homeHash, settingsHash });
  await page.evaluate(() => { if (typeof openAssistant === "function") openAssistant(); });
  await page.waitForSelector("#asst_win", { timeout: 10000 });
  const asst = await page.evaluate(() => ({
    name: document.querySelector("#asst_win .asst_brand")?.textContent || "",
    banner: !!document.querySelector("#asst_win .asst-standee"),
    avatarAttr: document.documentElement.getAttribute("data-asst-theme")
  }));
  t(tid + " 助手抽屉主题头像/立绘横幅", asst.name.includes(meta.name) && asst.banner && asst.avatarAttr === tid, asst);
  await snap(page, tid + "-asst.png");
  await page.evaluate(() => { if (typeof closeAssistant === "function") closeAssistant(); });

  await enterChat(page);
  const chat = await page.evaluate((sd) => {
    const bg = document.getElementById("chatbglayer");
    const btn = document.querySelector(".cbsend");
    const ic = btn ? btn.querySelector(".cb-send-ic") : null;
    const span = btn ? btn.querySelector(".sd-" + sd) : null;
    const svg = span ? span.querySelector("svg") : null;
    const br = btn ? btn.getBoundingClientRect() : null;
    const sr = svg ? svg.getBoundingClientRect() : null;
    const txt = btn ? btn.querySelector(".cb-send-t") : null;
    return {
      bgImg: bg ? bg.style.backgroundImage : "",
      hasMsg: !!document.querySelector("#chatlog .msg"),
      asstAvatar: getComputedStyle(document.documentElement).getPropertyValue("--asst-avatar"),
      send: {
        btn: br ? { w: Math.round(br.width), h: Math.round(br.height) } : null,
        icDisplay: ic ? getComputedStyle(ic).display : null,
        spanDisplay: span ? getComputedStyle(span).display : null,
        svg: sr ? { w: Math.round(sr.width), h: Math.round(sr.height),
          cx: Math.round(sr.left + sr.width / 2), cy: Math.round(sr.top + sr.height / 2) } : null,
        btnCenter: br ? { x: Math.round(br.left + br.width / 2), y: Math.round(br.top + br.height / 2) } : null,
        color: svg ? getComputedStyle(svg).color : null,
        txtDisplay: txt ? getComputedStyle(txt).display : null,
      },
    };
  }, meta.sd);
  t(tid + " 聊天页壁纸=专属 wall.webp", chat.bgImg.includes(meta.wall), chat.bgImg);
  t(tid + " 聊天页正常渲染消息", chat.hasMsg);
  t(tid + " 发送键字形可见且居中", !!chat.send.btn && chat.send.btn.w >= 40 && chat.send.btn.h >= 40
    && chat.send.icDisplay !== "none" && chat.send.spanDisplay !== "none"
    && !!chat.send.svg && chat.send.svg.w >= 10 && chat.send.svg.h >= 10
    && Math.abs(chat.send.svg.cx - chat.send.btnCenter.x) <= 2
    && Math.abs(chat.send.svg.cy - chat.send.btnCenter.y) <= 2
    && chat.send.txtDisplay === "none"
    && !!chat.send.color && chat.send.color !== "rgba(0, 0, 0, 0)", chat.send);
  await snap(page, tid + "-chat.png");

  t(tid + " 无未捕获异常/无失败请求", pageErrors.length === 0 && failedReq.length === 0,
    { errors: pageErrors.slice(0, 3), failed: failedReq.slice(0, 3) });
  await ctx.close();
}

/* ---------- 同页快速轮换四套：最终只保留最后一套的 link / 壁纸 / 头像 ---------- */
{
  const { ctx, page, pageErrors, failedReq } = await freshPage("moye");
  const t0 = await page.evaluate(() => ({
    pack: document.documentElement.getAttribute("data-pack"),
    link: !!document.getElementById("themepackCss"),
    asst: (typeof ND_CLASSICS !== "undefined") ? ND_CLASSICS.displayName() : "",
  }));
  t("默认墨夜不加载主题包 CSS", t0.pack === null && !t0.link && t0.asst === "浮生小助手", t0);
  for (const tid of ["nixiao", "xiuchen", "tieqiong", "suzhou"]) {
    await page.evaluate((id) => RP_THEME.apply(id), tid);
    await page.waitForTimeout(120);
    const s = await page.evaluate(() => ({
      pack: document.documentElement.getAttribute("data-pack"),
      href: (document.getElementById("themepackCss") || {getAttribute(){return null;}}).getAttribute("href"),
      links: document.querySelectorAll("#themepackCss").length,
      wall: document.documentElement.style.getPropertyValue("--pack-wall"),
      av: document.documentElement.style.getPropertyValue("--asst-avatar"),
      name: ND_CLASSICS.displayName(),
    }));
    t("轮换到 " + tid + " 属性/CSS/壁纸/头像/名字全换", s.pack === tid && s.links === 1
      && s.href === "assets/themes/" + tid + "/theme.css"
      && s.wall.includes(PACKS[tid].wall) && s.av.includes(PACKS[tid].avatar)
      && s.name === PACKS[tid].name, { tid, ...s });
  }
  /* 自定义壁纸来源下切主题：bgMode=custom 不被覆盖，包壁纸不顶掉自定义图 */
  const custom = await page.evaluate(() => {
    localStorage.setItem("nd_bg_src_v1", "custom");
    RP_THEME.apply("nixiao");
    return { bg: RP_THEME.getBgMode(), kind: RP_THEME.effectiveWp().kind };
  });
  t("自定义壁纸来源切主题不被覆盖", custom.bg === "custom" && custom.kind === "upload", custom);
  /* 切回非包主题：包 CSS/属性整包摘除 */
  await page.evaluate(() => RP_THEME.apply("moye"));
  const back = await page.evaluate(() => ({
    pack: document.documentElement.getAttribute("data-pack"),
    logo: document.documentElement.getAttribute("data-logo"),
    asst: document.documentElement.getAttribute("data-asst-avatar"),
    link: !!document.getElementById("themepackCss"),
  }));
  t("切回墨夜整包摘除", back.pack === null && back.logo === null && back.asst === null && !back.link, back);
  t("轮换过程无未捕获异常/无失败请求", pageErrors.length === 0 && failedReq.length === 0,
    { errors: pageErrors.slice(0, 3), failed: failedReq.slice(0, 3) });
  await ctx.close();
}

await browser.close();
console.log(`\ntheme-pack e2e: ${pass} pass, ${fail} fail; shots -> ${SHOT_DIR}`);
process.exit(fail ? 1 : 0);
