/* P0-1 升级迁移：旧版本数据夹具喂给当前代码，断言迁移生效、用户自设值不动、
 * 老聊天/老存档可读、坏数据不崩。夹具形态取自真实历史：
 * respTokens 512 / maxContext 8192（旧默认）、蒸馏仅覆盖模型名、无 mid 的老消息、
 * 无 parentId 的老存档、v94 前的 nd_api_cfg_v1 单接口配置。 */
import { chromium, devices } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => { cond ? pass++ : fail++; console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "")}`); };

async function boot(browser, seed) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.accept().catch(() => {}));
  await page.addInitScript((s) => {
    try { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); } catch (e) {}
  }, seed);
  await page.goto(BASE);
  await page.waitForFunction(() => typeof NAV !== "undefined" && typeof getRpCfg === "function", null, { timeout: 15000 });
  await page.waitForTimeout(400);
  return { ctx, page, errors };
}

const browser = await chromium.launch();

/* 用例 A：标准老用户（旧默认值 + 旧配置形态） */
console.log("case: legacy user A (old defaults)");
{
  const seed = {
    nd_onboarded: "1",
    nd_rp_cfg_v1: JSON.stringify({ respTokens: 512, maxContext: 8192, temperature: 0.7 }),
    nd_api_cfg_v1: JSON.stringify({ base: "https://old.example/v1", key: "sk-old", model: "old-model", imgModel: "old-img" }),
    nd_models: JSON.stringify(["old-model", "m2"]),
    nd_distill_llm: JSON.stringify({ model: "deepseek/deepseek-v4.1-flash" }),
    "nd_chat_honglou_full_林黛玉": JSON.stringify([
      { role: "assistant", content: "姑娘来了，坐。" },
      { role: "user", content: "姐姐今日气色好些了。" },
      { role: "assistant", content: "多谢惦记，已大好了。" },
    ]),
    "nd_saves_nd_chat_honglou_full_林黛玉": JSON.stringify([
      { id: 1731000000000, name: "老存档一", ts: 1731000000000, history: [{ role: "user", content: "旧档消息" }] },
    ]),
  };
  const { ctx, page, errors } = await boot(browser, seed);
  const r = await page.evaluate(() => {
    const out = {};
    const cfg = getRpCfg();
    out.respTokens = cfg.respTokens; out.maxContext = cfg.maxContext; out.temperature = cfg.temperature;
    const raw = JSON.parse(localStorage.getItem("nd_rp_cfg_v1"));
    out.migMarks = !!raw._migResp2000 && !!raw._migCtx32k;
    out.npcCast = cfg.npcCast; out.npcMark = !!raw._migNpcCastOn;
    out.providers = LLM_ROLES.getProviders().length;
    const roles = LLM_ROLES.getRoles();
    out.roleChat = roles.chat && roles.chat.model;
    out.roleDistill = roles.distill && roles.distill.model;
    out.legacyKept = !!localStorage.getItem("nd_api_cfg_v1");
    chatWith("honglou_full", "林黛玉");
    out.pickerShown = !!document.querySelector("#opensheet.on");
    openSheet(false);
    startChat("honglou_full", "林黛玉"); /* 续聊路径：不经开场选择（选开场=开新档，会清历史，属设计） */
    return out;
  });
  await page.waitForTimeout(600);
  t("多开场角色先弹开场选择器", r.pickerShown, r);
  t("respTokens 512 → 2000", r.respTokens === 2000, r);
  t("maxContext 8192 → 32768", r.maxContext === 32768, r);
  t("用户自设 temperature 0.7 不被动", r.temperature === 0.7, r);
  t("迁移标记落盘", r.migMarks, r);
  t("老配置没有 npcCast 键：配角调度默认开", r.npcCast === true, r);
  t("npcCast 迁移标记落盘", r.npcMark, r);
  t("厂家表自动迁移 ≥1", r.providers >= 1, r);
  t("对话指派 = 旧主模型", r.roleChat === "old-model", r);
  t("蒸馏指派 = 仅覆盖的模型名（共用主接口）", r.roleDistill === "deepseek/deepseek-v4.1-flash", r);
  t("旧配置键保留", r.legacyKept, r);
  const h = await page.evaluate(() => {
    const hs = getHistSafe("nd_chat_honglou_full_林黛玉");
    return { n: hs.length, allMid: hs.every(m => m.mid || m.id), bubbles: document.querySelectorAll("#chatlog .msg").length };
  });
  t("老聊天 3 条全读出且补齐 mid", h.n === 3 && h.allMid, h);
  t("老聊天渲染出消息", h.bubbles >= 3, h);
  const sv = await page.evaluate(() => {
    const ss = getSaves();
    renderSaves();
    return { n: ss.length, name: ss[0] && ss[0].name };
  });
  t("无 parentId 的老存档可读", sv.n === 1 && sv.name === "老存档一", sv);
  const ld = await page.evaluate(() => { loadSaveSlot(1731000000000); return getHistSafe("nd_chat_honglou_full_林黛玉").length; });
  t("老存档可加载", ld === 1, ld);
  t("全程无未捕获异常", errors.length === 0, errors);
  await ctx.close();
}

/* 用例 B：用户改过默认值 → 迁移不许动 */
console.log("case: legacy user B (custom values stay)");
{
  const { ctx, page, errors } = await boot(browser, {
    nd_onboarded: "1",
    nd_rp_cfg_v1: JSON.stringify({ respTokens: 777, maxContext: 16384 }),
  });
  const r = await page.evaluate(() => { const c = getRpCfg(); return { rt: c.respTokens, mc: c.maxContext }; });
  t("respTokens 777 保持", r.rt === 777, r);
  t("maxContext 16384 保持", r.mc === 16384, r);
  t("无未捕获异常", errors.length === 0, errors);
  await ctx.close();
}

/* 用例 C：聊天数据损坏 → 不许崩、不许白屏 */
console.log("case: corrupted history");
{
  const { ctx, page, errors } = await boot(browser, {
    nd_onboarded: "1",
    "nd_chat_honglou_full_林黛玉": "{broken json!!",
  });
  await page.evaluate(() => { chatWith("honglou_full", "林黛玉"); openSheet(false); startChat("honglou_full", "林黛玉"); });
  await page.waitForTimeout(600);
  const alive = await page.evaluate(() => !!document.querySelector("#chatlog") && document.body.textContent.length > 50);
  t("坏数据下 App 仍可用", alive, {});
  t("无未捕获异常", errors.length === 0, errors);
  await ctx.close();
}

/* 用例 D：npcCast 旧默认 false → true；迁移后用户主动关掉保持关 */
console.log("case: npcCast default-on migration");
{
  const { ctx, page, errors } = await boot(browser, {
    nd_onboarded: "1",
    nd_rp_cfg_v1: JSON.stringify({ npcCast: false, respTokens: 2000, maxContext: 32768 }),
  });
  const r = await page.evaluate(() => {
    const cfg = getRpCfg();
    const raw = JSON.parse(localStorage.getItem("nd_rp_cfg_v1"));
    return { npcCast: cfg.npcCast, mark: raw._migNpcCastOn };
  });
  t("存量 false 无标记：迁移为开", r.npcCast === true, r);
  t("一次性迁移标记落盘", r.mark === 1, r);
  t("无未捕获异常", errors.length === 0, errors);
  await ctx.close();
}
{
  const { ctx, page, errors } = await boot(browser, {
    nd_onboarded: "1",
    nd_rp_cfg_v1: JSON.stringify({ npcCast: false, _migNpcCastOn: 1 }),
  });
  const v = await page.evaluate(() => getRpCfg().npcCast);
  t("迁移后用户关掉：false 保持（设置页开关仍可关）", v === false, v);
  t("无未捕获异常", errors.length === 0, errors);
  await ctx.close();
}
/* 新装用户：设置页默认勾上，首次保存关掉也要落标记，重载后不得被迁移翻回 */
{
  const { ctx, page, errors } = await boot(browser, { nd_onboarded: "1" });
  await page.evaluate(() => setNav("settings"));
  await page.waitForFunction(() => !!document.getElementById("r_dir_npccast"), null, { timeout: 15000 });
  const checked = await page.evaluate(() => document.getElementById("r_dir_npccast").checked);
  t("新装设置页默认勾上配角调度", checked === true, checked);
  await page.evaluate(() => { document.getElementById("r_dir_npccast").checked = false; saveRpCfgUI(); });
  const saved = await page.evaluate(() => ({
    on: getRpCfg().npcCast,
    raw: JSON.parse(localStorage.getItem("nd_rp_cfg_v1") || "{}"),
  }));
  t("设置页关掉立即落盘 false", saved.on === false && saved.raw.npcCast === false, saved);
  t("首次保存补写迁移标记", saved.raw._migNpcCastOn === 1, saved.raw);
  await page.reload();
  await page.waitForFunction(() => typeof getRpCfg === "function", null, { timeout: 15000 });
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => getRpCfg().npcCast);
  t("重载后保持关：设置页开关仍可关", after === false, after);
  t("无未捕获异常", errors.length === 0, errors);
  await ctx.close();
}

await browser.close();
console.log(`migration: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
