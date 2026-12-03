/* 存储专项验收（2026-12-03）：
 * A. 旧存量愈合：塞入约 4.3MB 旧形态数据（3 个大蒸馏包 + 蒸馏断点 + 旧版全局壁纸
 *    data URL + 助手对话 + 平行存档 + 一条长聊天），启动后 warmCache 应把真搬家键
 *    搬进 IDB 并删 LS 副本，LS 占用显著下降，且各功能读得到数据。
 * B. 用量卡：近 0% 占用时进度条为空（前景宽 0）、文案无误导（无「超限聊天无法保存」）。 */
import { chromium } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n, extra || "")); };

const SEED_JS = `
try{
  localStorage.setItem("nd_onboarded", "1");
  var block = "蒸馏字段内容示例：出身、性格、关系、经历，皆为填充文本用于体积模拟。0123456789";
  while(block.length < 1000) block += block;
  var fill = function(n){ var s = ""; while(s.length < n) s += block; return s.slice(0, n); };
  var landed = [], landedBytes = 0;
  var put = function(k, v){
    try{ localStorage.setItem(k, v); landed.push(k); landedBytes += (k.length + v.length) * 2; }
    catch(e){ /* 配额满：记录已落地的部分 */ }
  };
  var idx = [];
  for(var p = 1; p <= 3; p++){
    var id = "pkg_seed" + p;
    var chars = [];
    for(var c = 1; c <= 4; c++){
      var nm = "角色" + p + "_" + c;
      chars.push({name: nm, aliases: [], importance: 8, count: 100});
      put("nd_package_" + id + "_char_" + nm, JSON.stringify({name: nm, marker: "CARD_" + id + "_" + c, blob: fill(100000)}));
    }
    put("nd_package_" + id + "_meta", JSON.stringify({id: id, novel: "种子书" + p, created: 1700000000000, characters: chars}));
    put("nd_package_" + id + "_plot", JSON.stringify({blob: fill(50000)}));
    put("nd_package_" + id + "_worldbook", JSON.stringify({blob: fill(30000)}));
    idx.push({id: id, novel: "种子书" + p, created: 1700000000000, charCount: 4});
  }
  put("nd_package_index", JSON.stringify(idx));
  put("nd_distill_ckpt_seed_1", JSON.stringify({blob: fill(250000), aliasMap: {}}));
  put("nd_distill_ckpt_idx", JSON.stringify({pkg_seed1: "nd_distill_ckpt_seed_1"}));
  put("nd_wallpaper_global", "data:image/jpeg;base64," + fill(180000).replace(/[^A-Za-z0-9+/=]/g, "A"));
  var convo = [];
  for(var i = 0; i < 20; i++) convo.push({role: i % 2 ? "assistant" : "user", content: fill(3000)});
  put("nd_asst_convo_v1", JSON.stringify(convo));
  put("nd_saves_seedrun_甲", JSON.stringify([{id: 1, name: "种子存档", ts: 1700000000000, history: [{role: "user", content: fill(90000)}]}]));
  var hist = [];
  for(var j = 0; j < 30; j++) hist.push({role: j % 2 ? "assistant" : "user", content: fill(4000)});
  put("nd_chat_seedrun_甲", JSON.stringify(hist));
  window.__seed = {bytes: landedBytes, keys: landed};
}catch(e){ window.__seed = {bytes: 0, keys: [], err: String(e)}; }
`;

const browser = await chromium.launch();

/* ---------- A. 存量愈合 ---------- */
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(SEED_JS);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("PAGEERROR(A):", String(e && e.message || e)));
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => typeof storageUsage === "function", null, { timeout: 30000 });
  const seed = await page.evaluate(() => window.__seed || { bytes: 0, keys: [] });
  console.log("seeded bytes:", seed.bytes, "keys:", seed.keys.length, seed.err || "");
  t("种子存量 >= 4MB", seed.bytes >= 4 * 1024 * 1024, "got " + seed.bytes);
  /* 等 warmCache 搬家：轮询 LS 占用 */
  let after = null;
  for (let i = 0; i < 120; i++) {
    after = await page.evaluate(() => storageUsage().lsTotal);
    if (after < 400 * 1024) break;
    await page.waitForTimeout(500);
  }
  console.log("lsTotal before≈", seed.bytes, " after=", after);
  t("搬家后 LS 占用 < 400KB", after != null && after < 400 * 1024, "after=" + after);
  t("搬家后 LS 占用降幅 > 85%", after != null && seed.bytes > 0 && after < seed.bytes * 0.15,
    "after=" + after + " before=" + seed.bytes);
  const chk = await page.evaluate(async () => {
    const out = {};
    out.pkgKeysInLS = Object.keys(localStorage).filter(k => k.indexOf("nd_package_") === 0 && k !== "nd_package_index");
    out.ckptInLS = localStorage.getItem("nd_distill_ckpt_seed_1");
    out.wallInLS = localStorage.getItem("nd_wallpaper_global");
    out.convoInLS = localStorage.getItem("nd_asst_convo_v1");
    out.savesInLS = localStorage.getItem("nd_saves_seedrun_甲");
    out.histInLS = localStorage.getItem("nd_chat_seedrun_甲");
    out.indexInLS = localStorage.getItem("nd_package_index");
    out.ckptSync = (typeof RP_STORE !== "undefined") ? RP_STORE.getSync("nd_distill_ckpt_seed_1") : null;
    out.convoSync = (typeof RP_STORE !== "undefined") ? RP_STORE.getSync("nd_asst_convo_v1") : null;
    out.savesSync = (typeof RP_STORE !== "undefined") ? RP_STORE.getSync("nd_saves_seedrun_甲") : null;
    out.wallAsync = (typeof RP_STORE !== "undefined") ? await RP_STORE.getItemAsync("nd_wallpaper_global") : null;
    try { out.hist = getHist("nd_chat_seedrun_甲"); } catch (e) { out.histErr = String(e && e.message || e); }
    return out;
  });
  t("包数据键已离开 LS", chk.pkgKeysInLS.length === 0, JSON.stringify(chk.pkgKeysInLS.slice(0, 3)));
  t("断点已离开 LS", chk.ckptInLS === null);
  t("壁纸已离开 LS", chk.wallInLS === null);
  t("助手对话已离开 LS", chk.convoInLS === null);
  t("平行存档已离开 LS", chk.savesInLS === null);
  t("包索引仍在 LS", typeof chk.indexInLS === "string" && chk.indexInLS.indexOf("pkg_seed1") >= 0);
  t("断点 getSync 可读", typeof chk.ckptSync === "string" && chk.ckptSync.length > 200000);
  t("助手对话 getSync 可读", typeof chk.convoSync === "string" && chk.convoSync.indexOf("assistant") >= 0);
  t("平行存档 getSync 可读", typeof chk.savesSync === "string" && chk.savesSync.indexOf("种子存档") >= 0);
  t("壁纸 getItemAsync 可读", typeof chk.wallAsync === "string" && chk.wallAsync.indexOf("data:image/jpeg") === 0);
  t("历史 getHist 可读", Array.isArray(chk.hist) && chk.hist.length === 30, chk.histErr || "");
  /* 蒸馏包功能：懒加载 distill 组后读包 */
  const pkg = await page.evaluate(async () => {
    await window.RP_LAZY.ensureGroup("distill");
    const list = window.DISTILL_PACKAGE.listPackages();
    const meta = window.DISTILL_PACKAGE.getPackage("pkg_seed2");
    const card = window.DISTILL_PACKAGE.getCharacterCard("pkg_seed2", "角色2_3");
    const plot = window.DISTILL_PACKAGE.getData("pkg_seed2", "plot");
    return { n: list.length, novel: meta && meta.novel, marker: card && card.marker, plotLen: plot && plot.blob ? plot.blob.length : 0 };
  });
  t("包列表可读（3 个）", pkg.n === 3, "n=" + pkg.n);
  t("包 meta 可读", pkg.novel === "种子书2", String(pkg.novel));
  t("角色卡可读", pkg.marker === "CARD_pkg_seed2_3", String(pkg.marker));
  t("包 plot 分区可读", pkg.plotLen === 50000, "len=" + pkg.plotLen);
  await ctx.close();
}

/* ---------- B. 用量卡 0% 渲染与文案 ---------- */
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => { try { localStorage.setItem("nd_onboarded", "1"); } catch (e) {} });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("PAGEERROR(B):", String(e && e.message || e)));
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => typeof showSettings === "function", null, { timeout: 30000 });
  await page.evaluate(() => showSettings());
  await page.waitForTimeout(600);
  const card = await page.evaluate(() => {
    const fg = document.querySelector(".storbar-fg");
    const el = document.querySelector(".setcard");
    const r = fg ? fg.getBoundingClientRect() : null;
    return { fgW: r ? r.width : -1, text: el ? el.textContent.replace(/\s+/g, " ") : "" };
  });
  t("0% 时进度条前景为空", card.fgW === 0, "fgW=" + card.fgW);
  t("文案含中性说明", card.text.indexOf("只存设置与索引") >= 0);
  t("无误导文案（超限聊天无法保存）", card.text.indexOf("超限聊天无法保存") < 0);
  t("无误导文案（空间告急）", card.text.indexOf("空间告急") < 0);
  t("用量卡无 5MB 字样", card.text.indexOf("5 MB") < 0 && card.text.indexOf("5MB") < 0, card.text.slice(0, 120));
  const cardEl = await page.$(".setcard");
  if (cardEl) await cardEl.screenshot({ path: "/tmp/storfix/card-after.png" });
  await ctx.close();
}

await browser.close();
console.log("storage e2e: " + pass + " pass, " + fail + " fail");
process.exitCode = fail ? 1 : 0;
