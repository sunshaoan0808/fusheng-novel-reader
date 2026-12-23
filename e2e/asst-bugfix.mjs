/* 小助手全量实测生产 bug e2e（真浏览器 / 真 Image 验活 / 真命令层） */
import { chromium } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8955/index.html";
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { cond ? pass++ : fail++; console.log((cond ? "  ok: " : "  FAIL: ") + name + (cond || extra == null ? "" : "  ← " + extra)); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.addInitScript(() => {
  try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
    localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false, worldsim: false, director: false, apex: false, temporal: false, ppaMode: "off", cgAuto: false }));
  } catch (e) {}
});
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", e => { errors.push(String(e && e.message || e)); console.log("PAGEERROR:", e && e.message || e); });
page.on("dialog", d => d.dismiss().catch(() => {}));
await page.route("https://llm.test/**", async route => {
  let content = "测试模型回复内容。";
  try {
    const body = JSON.parse(route.request().postData() || "{}");
    const all = (body.messages || []).map(m => String(m.content || "")).join("\n");
    if (/Rewrite the following Chinese scene/.test(all)) content = "test scene illustration, quiet room";
    else if (/角色发现|候选角色|extract|JSON/.test(all) && /角色/.test(all)) content = '{"characters":[]}';
  } catch (e) {}
  await route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] }) });
});
let imgHits = 0;
await page.route("https://image.pollinations.ai/**", route => { imgHits++; return route.fulfill({ status: 500, contentType: "text/plain", body: "mock image 500" }); });

await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof startChat === "function");
await page.evaluate(async () => {
  await openAssistant();
  await RP_LAZY.ensureGroup("distill");
  await RP_LAZY.ensureRun("honglou_full");
  await loadWorldcard("honglou_full");
  startChat("honglou_full", "林黛玉");
});
await page.waitForFunction(() => typeof ASSISTANT !== "undefined" && typeof RP_TOOLREG !== "undefined" && Object.keys(ASSISTANT._tools).length >= 116 && typeof RP_PLOTRUN !== "undefined" && typeof DISTILL_PACKAGE !== "undefined");

const setup = await page.evaluate(() => {
  saveHist(chatHistKey(), [{ role: "user", content: "妹妹可安好？", ts: 1730000000000 }]);
  renderChat();
  try { RP_BAGQ && RP_BAGQ.bag && localStorage.removeItem("nd_bagq_v1"); } catch (e) {}
  const pkg = DISTILL_PACKAGE.createPackage("测试书");
  pkg.characters = [{ name: "测试角色", importance: 9, count: 10, tier: "lead", aliases: [] }];
  pkg.distillModes = { "测试角色": "batch" };
  DISTILL_PACKAGE.updatePackage(pkg);
  DISTILL_PACKAGE.saveCharacterCard(pkg.id, "测试角色", { name: "测试角色", fields: { core_identity: "测试身份", core_traits: "冷静", speech_style: "简洁" } });
  window.__T = {};
  window.__T.invoke = async function(name, args, opts) {
    opts = opts || {};
    try {
      const ctx = (typeof asstCtx === "function") ? asstCtx() : { hooks: {} };
      ctx.hooks = Object.assign({}, ctx.hooks || {});
      ASSISTANT.clearHistory();
      const queue = (opts.preReads || []).slice();
      queue.push({ name, args: args || {} });
      let step = 0;
      const callChat = async () => step < queue.length
        ? '<tool>' + JSON.stringify({ name: queue[step].name, args: queue[step++].args || {} }) + '</tool>' : "完成。";
      const cfg = { key: "sk-test", base: "https://llm.test/v1", model: "test-model" };
      const r = await ASSISTANT.chat("e2e " + name, cfg, callChat, ctx, {});
      let refusal = null;
      if (r.pending && !opts.noExec) {
        if (opts.expectDoubleRefusal) refusal = await ASSISTANT.execPending(cfg, callChat, ctx, {}, {});
        const exec = await ASSISTANT.execPending(cfg, callChat, ctx, {}, { double: !!opts.double });
        var execText = exec && exec.text || "";
      }
      const hist = ASSISTANT.getHistory().map(m => String(m.content || ""));
      const pref = "[工具结果·" + name + "]";
      let toolOut = null;
      for (let i = hist.length - 1; i >= 0; i--) if (hist[i].indexOf(pref) === 0) { toolOut = hist[i].slice(pref.length).trim(); break; }
      return { ok: true, toolOut, hist, pending: r.pending || null, refusal: refusal || null, execText: execText || "" };
    } catch (e) { return { ok: false, error: String(e && e.stack || e) }; }
  };
  return { pkgId: pkg.id, stages: RP_PLOTRUN.listStages("honglou_full").length };
});
console.log("SETUP", JSON.stringify(setup));

/* B01 tools_list 目录完整进上下文 */
{
  const r = await page.evaluate(() => __T.invoke("tools_list", {}));
  const msg = (r.hist || []).filter(m => m.indexOf("[工具结果·tools_list]") === 0).pop() || "";
  ok("B01 tools_list 投喂结果含 memory_add_fact（未被 2400 截断）", /memory_add_fact/.test(msg) && msg.length > 6000, "len=" + msg.length);
}

/* B02 forget_memory 读回与复核 */
{
  const r = await page.evaluate(async () => {
    localStorage.setItem("nd_asst_memory_v1", JSON.stringify(["e2e alpha", "e2e beta"]));
    const out = await __T.invoke("forget_memory", { text: "e2e alpha" });
    return { out, mem: ASSISTANT.memLoad() };
  });
  ok("B02 forget_memory 后 memLoad 不含目标且复核确认",
    r.mem.length === 1 && r.mem[0] === "e2e beta" && /已回读确认忘掉/.test(String(r.out.toolOut)),
    "mem=" + JSON.stringify(r.mem) + " out=" + String(r.out.toolOut).slice(0, 120));
}

/* B03 drop_bag_item 空行囊错误可读 */
{
  const r = await page.evaluate(() => __T.invoke("drop_bag_item", { name: "不存在" }));
  ok("B03 drop_bag_item 错误文本可读、非 [object Object]",
    r.toolOut && r.toolOut.indexOf("[object Object]") < 0 && /行囊|空的/.test(r.toolOut),
    "out=" + String(r.toolOut).slice(0, 120));
}

/* B04 delete_stage：改名 + 隐藏后仍按同一 id 删除；不存在如实报失败 */
{
  const pre = [{ name: "list_custom_stages", args: { runId: "honglou_full" } }];
  await page.evaluate((pre) => __T.invoke("add_stage", { title: "e2e 自建幕", description: "d", runId: "honglou_full", nodes: ["e2e 节点"] }, { preReads: pre }), pre);
  await page.evaluate((pre) => __T.invoke("edit_stage", { stage: "e2e 自建幕", title: "e2e 自建幕改", description: "d2", runId: "honglou_full" }, { preReads: pre }), pre);
  const hide = await page.evaluate((pre) => __T.invoke("hide_stage", { stage: "e2e 自建幕改", hide: true, runId: "honglou_full" }, { preReads: pre }), pre);
  ok("B04 hide_stage 改名后复核认到同一幕", /已回读确认（已隐藏）/.test(String(hide.toolOut)), "out=" + String(hide.toolOut).slice(0, 160));
  const del = await page.evaluate((pre) => __T.invoke("delete_stage", { stage: "e2e 自建幕改", runId: "honglou_full" }, { preReads: pre, double: true, expectDoubleRefusal: true }), pre);
  const state = await page.evaluate(() => ({ added: RP_WCOVERRIDE.load("honglou_full").addedStages.map(s => s.title), hidden: RP_WCOVERRIDE.load("honglou_full").hiddenStages }));
  ok("B04 隐藏+改名的自建幕删除成功且复核确认",
    /已删除/.test(String(del.toolOut)) && /复核：已回读确认删除/.test(String(del.toolOut)) && state.added.length === 0 && del.refusal && del.refusal.pendingKept,
    "out=" + String(del.toolOut).slice(0, 180) + " state=" + JSON.stringify(state));
  const miss = await page.evaluate((pre) => __T.invoke("delete_stage", { stage: "不存在的幕", runId: "honglou_full" }, { preReads: pre, double: true }), pre);
  ok("B04 删除不存在目标如实报失败、不出现已回读确认删除",
    /找不到/.test(String(miss.toolOut)) && !/已回读确认删除/.test(String(miss.toolOut)),
    "out=" + String(miss.toolOut).slice(0, 160));
}

/* B05 search_worldbook 命中自建条目触发词 */
{
  const pre = [{ name: "search_worldbook", args: { keyword: "贾", runId: "honglou_full" } }];
  await page.evaluate((pre) => __T.invoke("add_lorebook_entry", { title: "e2e 世界书条目", keys: ["e2e触发词"], content: "e2e 内容", runId: "honglou_full" }, { preReads: pre }), pre);
  const r = await page.evaluate(() => __T.invoke("search_worldbook", { keyword: "e2e触发词", runId: "honglou_full" }));
  ok("B05 search_worldbook 检索自建触发词命中", /e2e 世界书条目/.test(String(r.toolOut)), "out=" + String(r.toolOut).slice(0, 160));
}

/* B06/B07 distill 入口拒绝反馈 */
{
  const s = await page.evaluate(() => __T.invoke("distill_start", {}));
  ok("B06 distill_start 前置不足回传拒绝原因且不报已调用入口",
    /请至少选一个角色/.test(String(s.toolOut)) && !/已调用蒸馏启动入口/.test(String(s.toolOut)),
    "out=" + String(s.toolOut).slice(0, 160));
  const u = await page.evaluate((pkgId) => __T.invoke("distill_upgrade", { name: "测试角色", pkgId }), setup.pkgId);
  ok("B07 distill_upgrade 缺原文回传拒绝且不报调用补蒸入口",
    /补蒸要读原文|补蒸没有启动/.test(String(u.toolOut)) && !/调用精蒸补蒸入口/.test(String(u.toolOut)),
    "out=" + String(u.toolOut).slice(0, 180));
}

/* B08/B09 生图真实 Image 验活：mock 500 时不得报已生成 */
{
  const before = imgHits;
  const g = await page.evaluate(() => __T.invoke("image_generate", { prompt: "e2e 测试画面", seed: 42 }));
  ok("B08 image_generate 图片 500 时报失败且不报已生成",
    /生图失败/.test(String(g.toolOut)) && !/图已生成/.test(String(g.toolOut)) && imgHits > before,
    "out=" + String(g.toolOut).slice(0, 160) + " hits=" + (imgHits - before));
  const p = await page.evaluate(() => __T.invoke("image_portrait", { name: "林黛玉", runId: "honglou_full" }, { preReads: [{ name: "get_character", args: { name: "林黛玉", runId: "honglou_full" } }] }));
  ok("B09 image_portrait 图片 500 时报失败且不报已生成",
    /立绘生成失败/.test(String(p.toolOut)) && !/立绘已生成/.test(String(p.toolOut)),
    "out=" + String(p.toolOut).slice(0, 160));
}

ok("无页面错误", errors.length === 0, errors.join(" | "));
console.log(fail ? ("ASST-BUGFIX FAIL x" + fail) : ("ASST-BUGFIX ALL PASS (" + pass + ")"));
await browser.close();
process.exit(fail ? 1 : 0);
