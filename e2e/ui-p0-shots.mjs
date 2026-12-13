/* UI-P0 验收：真浏览器逐主题截图 + 计算样式断言。
 * 用法：PLAYWRIGHT_BROWSERS_PATH=... node e2e/ui-p0-shots.mjs  （www 由外部 http.server 伺服）
 * 仅用于本次修复验证，不入测试门禁。 */
import { chromium, devices } from "playwright";
import fs from "node:fs";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8911/index.html";
const OUT = process.env.SHOT_OUT || "/home/hatch/workspace/quick/bugfix/ui-p0-shots";
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const results = [];
const rec = (name, ok, detail) => { results.push({ name, ok, detail }); console.log((ok ? "  ✓ " : "  ✗ ") + name + (detail ? "  " + detail : "")); };

async function ctxFor(theme, withKey) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on("pageerror", e => console.log("  [pageerror]", String(e).slice(0, 140)));
  await page.addInitScript(({ theme, withKey }) => {
    try {
      localStorage.setItem("nd_onboarded", "1");
      localStorage.setItem("nd_immhint", "0");
      if (withKey) localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
    } catch (e) {}
    window.__WANT_THEME = theme;
  }, { theme, withKey });
  await page.goto(BASE);
  await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
  await page.evaluate((t) => { try { if (typeof setThemeUI === "function") setThemeUI(t); else RP_THEME.apply(t); } catch (e) {} }, theme);
  await page.waitForTimeout(300);
  return { ctx, page };
}

async function enterChat(page) {
  await page.evaluate(() => { try { chatWith("honglou_full", "林黛玉"); } catch (e) {} });
  await page.waitForSelector("#opensheet.on .opitem", { timeout: 8000 }).catch(() => {});
  const op = page.locator("#opensheet.on .opitem").first();
  if (await op.count()) { await op.tap().catch(() => {}); }
  await page.waitForSelector("#cfy_yes", { timeout: 800 }).catch(() => {});
  const yes = page.locator("#cfy_yes");
  if (await yes.count()) await yes.tap().catch(() => {});
  await page.waitForSelector("#chatlog", { timeout: 8000 }).catch(() => {});
  const long = "那年春天来得迟，桃花开到三月末才见了影子。她站在廊下，看雨丝斜斜地织进院子里的青砖缝，忽然想起许多年前的一个下午，也是这样的雨，也是这样的风，把窗纸吹得簌簌作响。";
  await page.evaluate((long) => {
    const k = "nd_chat_honglou_full_林黛玉";
    const hist = [
      { mid: "m1", role: "user", content: "后来呢？", ts: Date.now() },
      { mid: "m2", role: "assistant", content: long, ts: Date.now() },
      { mid: "m3", role: "user", content: "再讲讲那天院子里的事。", ts: Date.now() },
      { mid: "m4", role: "assistant", content: "好。那日风清，院里静极了。", ts: Date.now() },
    ];
    try { saveHist(k, hist); } catch (e) {}
    try { __chatRenderSig = null; renderChat(); } catch (e) {}
  }, long);
  await page.waitForTimeout(500);
}

async function shot(page, name) { await page.screenshot({ path: `${OUT}/${name}.png` }); }

/* ---------------- 逐主题 ---------------- */
for (const theme of ["xuanzhi", "moye"]) {
  const light = theme === "xuanzhi";
  console.log("== theme:", theme, "==");
  const { ctx, page } = await ctxFor(theme, false);

  // 首页（P0-5 胶囊条）
  await page.evaluate(() => { try { showHomeRoute(); } catch (e) {} });
  await page.waitForTimeout(400);
  await shot(page, `${theme}_home`);
  {
    const bg = await page.evaluate(() => { const el = document.querySelector(".wh-seg"); return el ? getComputedStyle(el).backgroundColor : null; });
    if (light) rec(`${theme} wh-seg 非水泥灰`, bg && bg !== "rgba(0, 0, 0, 0.28)", bg);
    else rec(`${theme} wh-seg 存在`, !!bg, bg);
  }

  // 书架书封（P0-4）
  await page.evaluate(() => { try { showRuns(); } catch (e) {} });
  await page.waitForTimeout(400);
  await shot(page, `${theme}_shelf`);
  {
    const c = await page.evaluate(() => { const el = document.querySelector(".bw-cover-default span") || document.querySelector(".bookcover-default span"); return el ? getComputedStyle(el).color : null; });
    rec(`${theme} 默认书封标题恒浅金`, c === "rgb(242, 221, 171)", c);
  }

  // 设置（P0-6 keyneed + P0-12 calendar 图标）
  await page.evaluate(() => { try { showSettings(); } catch (e) {} });
  await page.waitForTimeout(500);
  await shot(page, `${theme}_settings`);
  {
    const kn = await page.evaluate(() => { const el = document.querySelector(".keyneed"); return el ? { color: getComputedStyle(el).color, bg: getComputedStyle(el).backgroundColor } : null; });
    rec(`${theme} keyneed 文字非黑(#1a1206)`, !(kn && kn.color === "rgb(26, 18, 6)"), kn && (kn.color + " / " + kn.bg));
    const cal = await page.evaluate(() => {
      const h3 = [...document.querySelectorAll("h3")].find(h => h.textContent.includes("每日签到"));
      if (!h3) return null;
      const svg = h3.querySelector("svg.ic");
      return svg ? svg.innerHTML.trim().length : -1;
    });
    rec(`${theme} calendar 图标非空`, cal === null || cal > 0, "innerLen=" + cal);
  }

  // 同修（P0-9 课程标题裁切）
  await page.evaluate(() => { try { showStudy(); } catch (e) {} });
  await page.waitForTimeout(500);
  await shot(page, `${theme}_study`);
  {
    const r = await page.evaluate(() => {
      const h = document.querySelector(".study-courses-h");
      if (!h) return null;
      const t = h.querySelector(".study-courses-t");
      const acts = h.querySelector(".study-courses-acts");
      const hr = h.getBoundingClientRect();
      const tr = t ? t.getBoundingClientRect() : null;
      const btns = acts ? [...acts.children].map(b => b.getBoundingClientRect()) : [];
      const clipped = btns.filter(b => b.right > window.innerWidth + 1 || b.bottom > hr.bottom + 40).length;
      return { titleW: tr && tr.width, titleH: tr && tr.height, wrapH: hr.height, btnN: btns.length, clipped };
    });
    rec(`${theme} 课程标题非竖排`, r && r.titleW > r.titleH, r && JSON.stringify(r));
    rec(`${theme} 课程操作按钮无横向裁切`, r && r.clipped === 0, r && ("clipped=" + r.clipped + "/" + r.btnN));
  }

  // 角色落地页（P0-2 文字可读 + P0-10 头图）
  await page.evaluate(() => { try { charDetail("honglou_full", "林黛玉"); } catch (e) {} });
  await page.waitForTimeout(600);
  await shot(page, `${theme}_landing`);
  {
    const q = await page.evaluate(() => { const el = document.querySelector(".chx-quote"); return el ? getComputedStyle(el).color : null; });
    rec(`${theme} 落地页台词恒浅暖字`, q === "rgb(246, 238, 220)", q);
    const pos = await page.evaluate(() => { const el = document.querySelector(".chx-img"); return el ? getComputedStyle(el).backgroundPosition : null; });
    const ypct = pos ? parseFloat((pos.split(" ")[1] || "").replace("%", "")) : NaN;
    rec(`${theme} 头图裁切 Y<=10%`, !Number.isNaN(ypct) && ypct <= 10, pos);
  }

  // 聊天（P0-1 底栏 + P0-8 幽灵空白/提示）
  await page.evaluate(() => { try { exitChat && exitChat(); } catch (e) {} });
  await page.waitForTimeout(200);
  await enterChat(page);
  await shot(page, `${theme}_chat`);
  {
    const bar = await page.evaluate(() => { const el = document.querySelector(".chatbar"); return el ? getComputedStyle(el).backgroundColor : null; });
    if (light) rec(`${theme} 底栏非碳黑`, bar && !/^rgba?\(16, 14, 11/.test(bar), bar);
    else rec(`${theme} 底栏存在`, !!bar, bar);
    const hint = await page.evaluate(() => {
      const h = document.querySelector(".hint");
      if (!h) return { present: false };
      const wrap = document.querySelector(".chatwrap");
      const inWrap = wrap && wrap.contains(h);
      const r = h.getBoundingClientRect();
      return { present: true, inWrap, visible: r.height > 5 && getComputedStyle(h).display !== "none" };
    });
    rec(`${theme} 未配Key提示移入chatwrap且可见`, hint.present && hint.inWrap && hint.visible, JSON.stringify(hint));
    // 底栏距屏底不再被 111px 幽灵空白顶起：chatbar 底边贴近视口底
    const gap = await page.evaluate(() => { const el = document.querySelector(".chatbar"); if (!el) return -1; const r = el.getBoundingClientRect(); return Math.round(window.innerHeight - r.bottom); });
    rec(`${theme} 底栏贴近屏底(无幽灵空白)`, gap >= 0 && gap < 40, "gap=" + gap);
  }

  // 沉浸态（P0-3 浮球 + P0-11 提示裁切）：注入测量
  if (light) {
    const fab = await page.evaluate(() => {
      const el = document.createElement("div"); el.id = "asst_fab"; document.body.appendChild(el);
      const bg = getComputedStyle(el).backgroundColor; el.remove(); return bg;
    });
    rec(`${theme} 沉浸浮球非黑炭`, fab && !/^rgba?\(29, 25, 21/.test(fab), fab);
    const ih = await page.evaluate(() => {
      const el = document.createElement("div"); el.className = "immhint";
      el.textContent = "顶栏和输入框已隐藏，点底部细条或轻点正文空白处即可唤回。";
      document.body.appendChild(el);
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      const res = { left: Math.round(r.left), right: Math.round(r.right), vw: window.innerWidth, ws: cs.whiteSpace, h: Math.round(r.height) };
      el.remove(); return res;
    });
    rec(`${theme} 沉浸提示不超屏可换行`, ih.right <= ih.vw + 1 && ih.left >= -1 && ih.ws !== "nowrap", JSON.stringify(ih));
  }

  // P0-7 深色纯白块（vibe 预览）——仅在深色主题测
  if (!light) {
    const v = await page.evaluate(() => {
      const html = (typeof vibePreviewHTML === "function") ? vibePreviewHTML({ name: "测试角色", personality: "温婉", background: "书香门第", greeting: "你好", exampleDialogue: "甲：你好\n乙：安好" }) : "";
      const box = document.createElement("div"); box.id = "__vibe"; box.innerHTML = html; document.body.appendChild(box);
      const card = box.querySelector(".card");
      const ex = [...box.querySelectorAll("div")].find(d => d.textContent.startsWith("甲：你好"));
      const res = { cardBg: card ? getComputedStyle(card).backgroundColor : null, exColor: ex ? getComputedStyle(ex).color : null };
      box.remove(); return res;
    });
    rec(`${theme} vibe预览无纯白块`, v.cardBg && !/^rgb\(255, 253, 247\)/.test(v.cardBg), JSON.stringify(v));
  }

  // P0-13 @ 菜单（浅色主题）
  if (light) {
    const m = await page.evaluate(() => {
      const el = document.createElement("div"); el.className = "atmenu";
      el.innerHTML = '<div class="athint">点名</div><button>林黛玉</button>';
      document.body.appendChild(el);
      const bg = getComputedStyle(el).backgroundColor; const bd = getComputedStyle(el).borderColor;
      el.remove(); return { bg, bd };
    });
    rec(`${theme} @菜单非黑底`, m && !/^rgba?\(34, 29, 20/.test(m.bg), JSON.stringify(m));
  }

  await ctx.close();
}

await browser.close();
const fails = results.filter(r => !r.ok);
fs.writeFileSync(`${OUT}/checks.json`, JSON.stringify(results, null, 2));
console.log(`\n${results.length - fails.length}/${results.length} checks passed`);
if (fails.length) { console.log("FAILS:", fails.map(f => f.name)); process.exit(1); }
