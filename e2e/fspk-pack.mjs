/* 剧本包真浏览器验收（M7/M8）：导入 → 书库 → 进聊 → 存档 → 删包；恶意样本 XSS 零执行。
 * 用法：bash e2e/run.sh（run.sh 会带上本 spec） */
import assert from "node:assert/strict";
import { chromium, devices } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const browser = await chromium.launch();
let pass = 0;
const ok = (name, cond, extra) => { assert.ok(cond, name + (extra !== undefined ? " " + JSON.stringify(extra) : "")); pass++; };

function bookFor(novel, chars, title){
  return {
    run: {
      run_id: "e2ebook", novel: novel, characters: chars, scope: null, n_chunks: 2,
      profiles: chars.map(n => ({ name: n, md: "- core_identity: 少年" })),
      outline_md: "# 大纲\n第一幕", sections: [], relations: [], worldbook: [],
      conflicts: [], arcs: [], foretell: null, zhipi: null, methodology: null,
      openings: {}, corrections: []
    },
    cards: chars.map(n => ({ name: n, fields: { core_identity: "少年" }, md: "## " + n })),
    worldcard: {
      id: "worldcard-e2ebook", name: "测试世界", description: "设定",
      worldBookEntries: [{ uid: "e1", comment: "概览", content: "设定", spoiler: 0 }]
    },
    plot: {}, images: [
      { kind: "cover", path: "cover.png", bytes: new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3]), ext: "png" }
    ]
  };
}
async function buildInPage(page, book, opts){
  const b0 = Object.assign({}, book, {
    images: (book.images || []).map(im => Object.assign({}, im, { bytes: Array.from(im.bytes || []) }))
  });
  const arr = await page.evaluate(async ({ b, o }) => {
    /* PF-6：fspk 整组懒加载，构建样本前先拉组 */
    if (window.RP_LAZY && RP_LAZY.ensureGroup) await RP_LAZY.ensureGroup("fspk");
    const bk = b;
    for (const im of bk.images || []) im.bytes = new Uint8Array(im.bytes);
    const pack = await window.FSPK_EXPORT.buildPack(bk, {
      id: o.id, version: o.version || "1.0.0", authorName: o.author || "E2E",
      now: "2026-12-13T00:00:00.000Z", loadImage: () => Promise.resolve(null)
    });
    return Array.from(pack.bytes);
  }, { b: b0, o: opts });
  return Buffer.from(arr);
}
async function importBuffer(page, buf, name){
  await page.locator("#fspk_file").setInputFiles({ name: name, mimeType: "application/zip", buffer: buf });
  await page.waitForSelector(".fspk-preview", { timeout: 15000 });
}
async function toShelf(page){
  await page.evaluate(() => {
    if (typeof setNav === "function") setNav("product");
    if (typeof showRuns === "function") showRuns();
  });
  await page.waitForSelector(".bw-card", { timeout: 10000 });
}

try {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.accept().catch(() => {}));
  await page.addInitScript(() => { try { localStorage.setItem("nd_onboarded", "1"); } catch (e) {} });
  await page.goto(BASE);
  await page.waitForFunction(() => typeof NAV !== "undefined" && typeof chatWith === "function" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
  /* 等 M7 启动清理/书库层 boot 落定（幂等，最多 1s） */
  await page.waitForTimeout(600);

  /* ============ 1. 合法包：导入 ============ */
  const builtinBefore = await page.evaluate(() => INDEX.filter(x => !x.fspk).length);
  const novel = "回归剧本" + Date.now().toString(36);
  const packBuf = await buildInPage(page, bookFor(novel, ["甲", "乙"]), { id: "e2e.pack" + Date.now().toString(36), author: "E2E作者" });
  await toShelf(page);
  await importBuffer(page, packBuf, "e2e.fusheng.zip");
  const previewText = await page.locator(".fspk-preview").textContent();
  ok("预览卡显示书名", previewText.indexOf(novel) >= 0, previewText.slice(0, 80));
  ok("预览卡显示作者", previewText.indexOf("E2E作者") >= 0);
  ok("预览卡标未验证作者", previewText.indexOf("未验证作者") >= 0);
  const coverSrc = await page.locator(".fspk-cover-img").getAttribute("src");
  ok("预览封面走 blob URL", !!coverSrc && coverSrc.indexOf("blob:") === 0, coverSrc);

  await page.locator('[data-fspk-act="import"]').tap();
  /* 提交成功后书库刷新（书库层会 push INDEX + 刷新当前页） */
  await page.waitForFunction((nm) => Array.from(document.querySelectorAll(".bw-name")).some(e => e.textContent === nm), novel, { timeout: 15000 });
  pass++;
  const card = page.locator(".bw-card").filter({ hasText: novel }).first();
  const cardText = await card.textContent();
  ok("书库出现导入书", cardText.indexOf(novel) >= 0);
  ok("导入书带「导入」徽标", cardText.indexOf("导入") >= 0, cardText);
  ok("导入书标「未验证作者」", cardText.indexOf("未验证作者") >= 0);
  ok("导入书有删除按钮", await card.locator("[data-fspk-del]").count() === 1);
  const runId = await page.evaluate((nm) => {
    const r = INDEX.find(x => x.fspk && x.novel === nm);
    return r ? r.run_id : null;
  }, novel);
  ok("包 run_id 为 fspk_ 派生", !!runId && runId.indexOf("fspk_") === 0, runId);

  /* ============ 2. 进书页 → 进聊 ============ */
  await card.locator(".bw-name").tap();
  await page.waitForSelector(".chargrid .charcard", { timeout: 10000 });
  const headTitle = await page.locator("#title").textContent();
  ok("书页标题为导入书", headTitle.indexOf(novel) >= 0, headTitle);
  const hasChar = await page.locator(".chargrid .charcard").count();
  ok("书页人物来自包内 cards", hasChar >= 2, hasChar);

  await page.evaluate((rid) => { chatWith(rid, "甲"); }, runId);
  await page.waitForSelector("#chatlog", { timeout: 15000 });
  const chatState = await page.evaluate(() => ({
    chat: (typeof CHAT !== "undefined") ? { runId: CHAT.runId, name: CHAT.name, mode: CHAT.mode } : null,
    nav: (typeof NAV !== "undefined") ? NAV : null,
    view: (document.getElementById("view") || {}).innerHTML.slice(0, 160)
  }));
  ok("进入聊天且 CHAT 指向导入包", !!(chatState.chat && chatState.chat.runId && chatState.chat.runId.indexOf("fspk_") === 0 && chatState.chat.name === "甲"), chatState);

  /* ============ 3. 存档：键走包命名空间 ============ */
  const saved = await page.evaluate(() => {
    const k = chatHistKey();
    saveHist(k, [{ role: "assistant", content: "存档夹具" }]);
    const sk = savesKey();
    savesStoreSet(sk, JSON.stringify([{ id: 1, name: "e2e", ts: Date.now(), history: getHist(k), mem: null, plot: null }]));
    return { k: k, sk: sk, n: getSaves().length };
  });
  ok("聊天键含包 run_id", saved.k.indexOf(runId) >= 0, saved.k);
  ok("存档键含包 run_id", saved.sk.indexOf(runId) >= 0, saved.sk);
  ok("存档可读回", saved.n === 1, saved.n);

  /* ============ 4. 删包：书库 + 数据 + 存档命名空间 ============ */
  await toShelf(page);
  const card2 = page.locator(".bw-card").filter({ hasText: novel }).first();
  await card2.locator("[data-fspk-del]").scrollIntoViewIfNeeded();
  await card2.locator("[data-fspk-del]").tap();
  await page.waitForSelector("#cfy_yes", { timeout: 5000 });
  await page.locator("#cfy_yes").tap();
  await page.waitForFunction((nm) => !Array.from(document.querySelectorAll(".bw-name")).some(e => e.textContent === nm), novel, { timeout: 10000 });
  pass++;
  const after = await page.evaluate(async (rid) => {
    const saves = await RP_STORE.getItemAsync("nd_saves_nd_chat_" + rid + "_甲");
    const chats = await RP_STORE.getItemAsync("nd_chat_" + rid + "_甲");
    const idx = JSON.parse(localStorage.getItem("nd_packs_index") || "[]");
    return {
      inIndex: !!(window.__DATA__ && __DATA__.runs[rid]),
      idxN: idx.length,
      saves: saves,
      chats: chats,
      shelfHas: INDEX.some(x => x.run_id === rid)
    };
  }, runId);
  ok("删包后运行时数据已清", after.inIndex === false);
  ok("删包后 INDEX 已清", after.shelfHas === false);
  ok("删包后包索引为空", after.idxN === 0, after.idxN);
  ok("删包后该包存档键已删", after.saves === null, after.saves);
  ok("删包后该包聊天键已删", after.chats === null, after.chats);
  /* 内置书仍在 */
  const builtinN = await page.evaluate(() => INDEX.filter(x => !x.fspk).length);
  ok("内置书不受影响", builtinN === builtinBefore && builtinN >= 5, { builtinBefore, builtinN });

  /* ============ 5. 恶意样本：XSS 零执行 ============ */
  const evilNovel = '<img src=x onerror="window.__xss=1">';
  const evilBuf = await buildInPage(page, bookFor(evilNovel, ['\'");window.__xss2=1;//']), { id: "e2e.evil", author: "<svg onload=window.__xss3=1>" });
  await toShelf(page);
  await importBuffer(page, evilBuf, "evil.fusheng.zip");
  await page.waitForTimeout(400);
  const xss = await page.evaluate(() => ({
    a: window.__xss, b: window.__xss2, c: window.__xss3,
    injectedImg: !!document.querySelector('.fspk-preview img[src="x"]'),
    rawOnError: Array.from(document.querySelectorAll("#view *")).some(el => el.hasAttribute("onerror"))
  }));
  ok("恶意书名 onerror 未执行", xss.a === undefined);
  ok("恶意角色名未执行", xss.b === undefined);
  ok("恶意作者名未执行", xss.c === undefined);
  ok("恶意 img 未注入 DOM", xss.injectedImg === false);
  ok("onerror 未成为任何 DOM 属性（只作为转义文本）", xss.rawOnError === false);
  await page.locator('[data-fspk-act="cancel"]').tap();
  await page.waitForTimeout(300);

  assert.deepEqual(errors, [], "无浏览器未捕获异常");
  console.log(`PASS fspk pack：导入→书库→进聊→存档→删包→恶意样本 XSS 零执行（${pass} 断言）`);
  await ctx.close();
} finally {
  await browser.close();
}
