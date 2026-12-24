/* 分级蒸馏 UI 回归（2026-12-03；2026-12-24 对齐 quota1app 与账本精蒸内核）：
 * 场景一：选角步默认按金字塔位次分级（前 1-3 名精蒸、第 4-15 名粗蒸、第 16+ 名骨架）→ 逐人切换
 * （含 label 内点击不连带翻转勾选）→ 全部精蒸/全部粗蒸一键 → 调回混合组合
 * → reload 后重新上传同书，prep 落盘恢复档位不丢 → 计划书带档位标 →
 * 开蒸后断言 distillNovel 收到的 charModes 与选择一致、包 meta 的
 * distillModes 落盘正确、粗/精两路产物文案可区分。
 * 场景二：包详情里粗蒸角色有「粗蒸」标 + 补蒸按钮，精蒸角色没有 →
 * 点补蒸（confirm 自动接受）→ 跑完标记变精蒸、卡被精蒸产物替换、
 * char_backups 里留有粗蒸旧卡、角色页补蒸按钮消失。
 * 场景三：老包（meta 无 distillModes）打开包详情/角色页不报错、无标无按钮。
 * DISTILL_LLM.chat 用假实现驱动，分发规则与 tests/test_distill_char_modes.js 同款。 */
import { chromium, devices } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => { cond ? pass++ : fail++; console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "").slice(0, 260)}`); };

const NOVEL = [
  "沈砚秋推开窗，看着江面。沈砚秋是临江沈家的长子，自幼习武，剑法在临江一带数一数二。顾晚舟端着茶走进来，顾晚舟笑道：砚秋，今日又起这么早。陆小七蹲在门边啃饼，陆小七含糊地说：少爷，今儿还去不去码头？",
  "沈砚秋接过茶，对顾晚舟说：晚舟，昨日的事还没了结。顾晚舟点头，顾晚舟说：我都听你的。沈砚秋沉吟片刻，沈砚秋道：那便今夜动手。陆小七把饼塞进怀里，陆小七道：我去备马。沈砚秋看了陆小七一眼，沈砚秋说：小七，你留在家里。",
  "夜里，沈砚秋带着顾晚舟翻墙进了后园。顾晚舟低声问：砚秋，你可有把握？沈砚秋答：有。顾晚舟便不再多言，跟在沈砚秋身后。陆小七在墙外等了半宿，陆小七冻得直哆嗦，陆小七小声骂道：下次再也不干等人的活了。沈砚秋翻墙出来时，沈砚秋的衣角沾了血，顾晚舟扶住沈砚秋，顾晚舟说：先回去再说。",
].join("\n");

function fakeInstaller() {
  const CHARS = { characters: [
    { name: "沈砚秋", aliases: [], importance: 9, reason: "主角" },
    { name: "顾晚舟", aliases: [], importance: 6, reason: "配角" },
    { name: "陆小七", aliases: [], importance: 3, reason: "跑腿" },
  ] };
  window.__modeCalls = [];
  const origNovel = DISTILL_CORE.distillNovel;
  DISTILL_CORE.distillNovel = function(chunks, chars, opts) {
    window.__modeCalls.push(JSON.parse(JSON.stringify((opts && opts.charModes) || null)));
    return origNovel.call(DISTILL_CORE, chunks, chars, opts);
  };
  DISTILL_LLM.chat = async function(messages) {
    const sys = (messages.find(m => m.role === "system") || {}).content || "";
    const usr = (messages.find(m => m.role === "user") || {}).content || "";
    if (sys.indexOf("角色识别器") >= 0) return { content: JSON.stringify(CHARS) };
    if (sys.indexOf("去重器") >= 0) return { content: JSON.stringify(CHARS) };
    if (sys.indexOf("蒸馏规划师") >= 0) return { content: JSON.stringify({ reasons: { "沈砚秋": "主角", "顾晚舟": "配角", "陆小七": "跑腿" } }) };
    if (sys.indexOf("别名裁决器") >= 0) {
      let can = "沈砚秋";
      try { can = (JSON.parse(usr).candidates || ["沈砚秋"])[0]; } catch (e) {}
      return { content: JSON.stringify({ canonical: can, conf: 9 }) };
    }
    if (sys.indexOf("串名复核员") >= 0) return { content: "{}" };
    let req = null;
    try { req = JSON.parse(usr); } catch (e) {}
    if (sys.indexOf("小说人物事实抽取器") >= 0 && req && Array.isArray(req.characters)) {
      const QUOTES = {
        "沈砚秋": "沈砚秋是临江沈家的长子，自幼习武，剑法在临江一带数一数二。",
        "顾晚舟": "顾晚舟端着茶走进来，顾晚舟笑道：砚秋，今日又起这么早。",
        "陆小七": "陆小七蹲在门边啃饼，陆小七含糊地说：少爷，今儿还去不去码头？",
      };
      const facts = req.characters.map(c => {
        const n = typeof c === "string" ? c : (c && c.name);
        return {
          char: n, type: "identity",
          statement: n + "是临江一带出场的关键人物",
          quote: QUOTES[n] || (req.excerpt || "").slice(0, 30)
        };
      }).filter(f => f.char);
      return { content: JSON.stringify({ facts, summary: { events: [], turning_points: [], hooks: [] }, entities: { locations: [], items: [] } }) };
    }
    if (sys.indexOf("小说人物档案合成器") >= 0) {
      const m = usr.match(/^#\s*事实包:\s*([^\s(（]+)/);
      const n = (m && m[1]) || "沈砚秋";
      return { content: "## " + n + "\n- core_identity: 精蒸版：" + n + "是临江沈家举足轻重的人物（全套细档） [1]\n- life_experience: " + n + "自幼在临江长大，" + n + "经历过夜闯后园一事 [1]" };
    }
    if (sys.indexOf("给定人物列表") >= 0 && req && req.characters) {
      const out = {};
      req.characters.forEach(n => {
        out[n] = {
          core_identity: "粗蒸版：" + n + "是临江一带出场的人物（简档）",
          life_experience: n + "在临江做事，" + n + "与沈家有来往"
        };
      });
      return { content: JSON.stringify({ characters: out }) };
    }
    if (req && req.characters && req.characters.length === 1 && req.excerpt) {
      const n = req.characters[0];
      return { content: "## " + n + "\n- core_identity: 精蒸版：" + n + "是临江沈家举足轻重的人物（全套细档）\n- life_experience: " + n + "自幼在临江长大，" + n + "经历过夜闯后园一事" };
    }
    return { content: "{}" };
  };
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });

async function bootPage() {
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.accept().catch(() => {}));
  await page.addInitScript(() => { try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
  } catch (e) {} });
  await page.goto(BASE);
  await page.waitForFunction(() => typeof setNav === "function", null, { timeout: 15000 });
  await page.evaluate(() => setNav("distill"));
  await page.waitForFunction(() => typeof DISTILL_UI !== "undefined" && !!document.getElementById("d_file"), null, { timeout: 20000 });
  return { page, errors };
}

const segOn = (page, name) => page.evaluate((n) => {
  const on = document.querySelector(`[data-cname="${n}"].on`);
  return on ? on.getAttribute("data-cmode") : null;
}, name);
const modesOf = (page) => page.evaluate(() => {
  const out = {};
  document.querySelectorAll("[data-cmode].on").forEach(el => { out[el.getAttribute("data-cname")] = el.getAttribute("data-cmode"); });
  return out;
});

/* ---------- 场景一：选角档位 → 落盘恢复 → 开蒸分流 ---------- */
console.log("scenario 1: modes select, prep restore, mixed run");
let pkgId = null;
{
  const { page, errors } = await bootPage();
  await page.evaluate(fakeInstaller);
  await page.setInputFiles("#d_file", { name: "分级测试.txt", mimeType: "text/plain", buffer: Buffer.from(NOVEL, "utf8") });
  await page.waitForFunction(() => !document.getElementById("d_next0").disabled, null, { timeout: 10000 });
  await page.tap("#d_next0");
  await page.waitForSelector("#d_depth", { timeout: 10000 });
  await page.selectOption("#d_depth", "quick");
  await page.tap("#d_todiscover");
  await page.waitForSelector("[data-char]", { timeout: 30000 });

  t("默认分级: 第1名 沈砚秋(★9)=精蒸", (await segOn(page, "沈砚秋")) === "full");
  t("默认分级: 第2名 顾晚舟(★6)=精蒸", (await segOn(page, "顾晚舟")) === "full");
  t("默认分级: 第3名 陆小七(★3)=精蒸", (await segOn(page, "陆小七")) === "full");

  /* 逐人切换，且不连带翻转勾选 */
  const chkBefore = await page.evaluate(() => document.querySelector('[data-char="顾晚舟"]').checked);
  await page.tap('[data-cmode="batch"][data-cname="顾晚舟"]');
  t("逐人切换: 顾晚舟→粗蒸", (await segOn(page, "顾晚舟")) === "batch");
  const chkAfter = await page.evaluate(() => document.querySelector('[data-char="顾晚舟"]').checked);
  t("切档位不连带翻转勾选", chkBefore === chkAfter, { chkBefore, chkAfter });
  await page.tap('[data-cmode="full"][data-cname="顾晚舟"]');
  t("逐人切换: 顾晚舟→精蒸", (await segOn(page, "顾晚舟")) === "full");
  await page.tap('[data-cmode="batch"][data-cname="沈砚秋"]');
  t("逐人切换: 沈砚秋→粗蒸", (await segOn(page, "沈砚秋")) === "batch");

  /* 一键全精/全粗 */
  await page.tap("#d_mode_full");
  let m = await modesOf(page);
  t("全部精蒸一键", m["沈砚秋"] === "full" && m["顾晚舟"] === "full" && m["陆小七"] === "full", m);
  await page.tap("#d_mode_batch");
  m = await modesOf(page);
  t("全部粗蒸一键", m["沈砚秋"] === "batch" && m["顾晚舟"] === "batch" && m["陆小七"] === "batch", m);

  /* 调回目标混合组合: 沈 full / 顾 batch / 陆 full */
  await page.tap('[data-cmode="full"][data-cname="沈砚秋"]');
  await page.tap('[data-cmode="full"][data-cname="陆小七"]');
  m = await modesOf(page);
  t("目标组合成形", m["沈砚秋"] === "full" && m["顾晚舟"] === "batch" && m["陆小七"] === "full", m);

  /* 落盘恢复: reload 后重传同书，档位应原样回来 */
  await page.reload();
  await page.waitForFunction(() => typeof setNav === "function", null, { timeout: 15000 });
  await page.evaluate(() => setNav("distill"));
  await page.waitForFunction(() => !!document.getElementById("d_file"), null, { timeout: 20000 });
  await page.evaluate(fakeInstaller);
  await page.setInputFiles("#d_file", { name: "分级测试.txt", mimeType: "text/plain", buffer: Buffer.from(NOVEL, "utf8") });
  await page.waitForSelector("[data-cmode]", { timeout: 20000 });
  m = await modesOf(page);
  t("落盘恢复: 档位不丢", m["沈砚秋"] === "full" && m["顾晚舟"] === "batch" && m["陆小七"] === "full", m);

  /* 计划书带档位 */
  await page.tap("#d_plan");
  await page.waitForSelector("#d_confirm", { timeout: 20000 });
  const planTxt = await page.evaluate(() => document.getElementById("view").textContent);
  t("计划书: 顾晚舟标粗蒸", /顾晚舟[\s\S]{0,40}粗蒸/.test(planTxt));
  t("计划书: 沈砚秋标精蒸", /沈砚秋[\s\S]{0,40}精蒸/.test(planTxt));

  /* 开蒸 → 等成品与标记落盘 */
  pkgId = await page.evaluate(() => {
    const idx = JSON.parse(localStorage.getItem("nd_package_index") || "[]");
    return idx.length ? idx[idx.length - 1].id : null;
  });
  t("发现时已建包", !!pkgId, pkgId);
  await page.tap("#d_confirm");
  await page.waitForFunction((id) => {
    const pkg = DISTILL_PACKAGE.getPackage(id);
    if (!pkg || !pkg.distillModes) return false;
    const ms = pkg.distillModes;
    return ms["沈砚秋"] && ms["顾晚舟"] && ms["陆小七"] &&
      DISTILL_PACKAGE.getCharacterCard(id, "沈砚秋") &&
      DISTILL_PACKAGE.getCharacterCard(id, "顾晚舟") &&
      DISTILL_PACKAGE.getCharacterCard(id, "陆小七");
  }, pkgId, { timeout: 180000 });

  const calls = await page.evaluate(() => window.__modeCalls);
  t("distillNovel 收到 charModes 与选择一致",
    calls.length >= 1 && calls[0] &&
    calls[0]["沈砚秋"] === "full" && calls[0]["顾晚舟"] === "batch" && calls[0]["陆小七"] === "full", calls);
  const landed = await page.evaluate((id) => {
    const pkg = DISTILL_PACKAGE.getPackage(id);
    const g = n => (DISTILL_PACKAGE.getCharacterCard(id, n) || {})._distill || {};
    return { modes: pkg.distillModes,
      ciShen: g("沈砚秋").core_identity || "", ciGu: g("顾晚舟").core_identity || "", ciLu: g("陆小七").core_identity || "" };
  }, pkgId);
  t("meta 标记落盘正确", landed.modes["沈砚秋"] === "full" && landed.modes["顾晚舟"] === "batch" && landed.modes["陆小七"] === "full", landed.modes);
  t("精蒸产物走全套", landed.ciShen.indexOf("精蒸版") >= 0 && landed.ciLu.indexOf("精蒸版") >= 0, landed);
  t("粗蒸产物走批量", landed.ciGu.indexOf("粗蒸版") >= 0, landed);
  t("场景一无页面错误", errors.length === 0, errors);

  /* ---------- 场景二：标记展示 + 精蒸补蒸 ---------- */
  console.log("scenario 2: badges + upgrade");
  await page.evaluate((id) => DISTILL_UI.openPackage(id), pkgId);
  await page.waitForSelector("[data-dact='openCharacter']", { timeout: 10000 });
  const pkgView = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll("[data-dact='openCharacter']"));
    const byName = {};
    cards.forEach(c => {
      const box = c.closest(".card") || c;
      byName[c.getAttribute("data-dname")] = {
        badge: !!box.querySelector(".dm-badge"),
        upBtn: !!box.querySelector("[data-dact='upgradeChar']") };
    });
    return byName;
  });
  t("包详情: 粗蒸角色有标+补蒸按钮", !!(pkgView["顾晚舟"] && pkgView["顾晚舟"].badge && pkgView["顾晚舟"].upBtn), pkgView);
  t("包详情: 精蒸角色无标无按钮", !!(pkgView["沈砚秋"] && !pkgView["沈砚秋"].badge && !pkgView["沈砚秋"].upBtn), pkgView);

  await page.tap("[data-dact='upgradeChar'][data-dname='顾晚舟']");
  await page.waitForSelector("#cfy_yes", { timeout: 10000 });
  await page.tap("#cfy_yes");
  await page.waitForFunction((id) => {
    const pkg = DISTILL_PACKAGE.getPackage(id);
    return pkg && pkg.distillModes && pkg.distillModes["顾晚舟"] === "full";
  }, pkgId, { timeout: 180000 });
  const after = await page.evaluate((id) => {
    const card = DISTILL_PACKAGE.getCharacterCard(id, "顾晚舟") || {};
    const bk = DISTILL_PACKAGE.getData(id, "char_backups") || {};
    return { ci: (card._distill || {}).core_identity || "",
      backupCi: ((bk["顾晚舟"] || {}).card || {})._distill ? bk["顾晚舟"].card._distill.core_identity || "" : "",
      backupMode: (bk["顾晚舟"] || {}).mode || "" };
  }, pkgId);
  t("补蒸后卡被精蒸产物替换", after.ci.indexOf("精蒸版") >= 0, after);
  t("旧粗蒸卡已留底", after.backupCi.indexOf("粗蒸版") >= 0 && after.backupMode === "batch", after);
  await page.waitForSelector("[data-dact='openCharacter'], [data-dact='openRedo']", { timeout: 15000 }).catch(() => {});
  const charView = await page.evaluate(() => ({
    badge: !!document.querySelector(".dm-badge"),
    upBtn: !!document.querySelector("[data-dact='upgradeChar']"),
  }));
  t("角色页: 升级后标与补蒸按钮消失", !charView.badge && !charView.upBtn, charView);
  t("场景二无页面错误", errors.length === 0, errors);
  await page.close();
}

/* ---------- 场景三：老包（无 distillModes）兼容 ---------- */
console.log("scenario 3: legacy package without modes meta");
{
  const { page, errors } = await bootPage();
  const legacyId = await page.evaluate(() => {
    const pkg = DISTILL_PACKAGE.createPackage("老书");
    pkg.characters = [{ name: "老陈", aliases: [], importance: 8, count: 42 }];
    DISTILL_PACKAGE.updatePackage(pkg);
    DISTILL_PACKAGE.saveCharacterCard(pkg.id, "老陈", {
      name: "老陈", description: "老陈是茶馆掌柜", personality: "稳重",
      first_mes: "", _distill: { core_identity: "老陈是茶馆掌柜", core_traits: "稳重" }
    });
    return pkg.id;
  });
  await page.evaluate((id) => DISTILL_UI.openPackage(id), legacyId);
  await page.waitForSelector("[data-dact='openCharacter']", { timeout: 10000 });
  let view = await page.evaluate(() => ({
    badge: !!document.querySelector(".dm-badge"),
    upBtn: !!document.querySelector("[data-dact='upgradeChar']"),
  }));
  t("老包包详情: 无粗蒸标无补蒸按钮", !view.badge && !view.upBtn, view);
  await page.evaluate((id) => DISTILL_UI.openCharacter(id, "老陈"), legacyId);
  await page.waitForSelector("[data-dact='openRedo']", { timeout: 10000 });
  view = await page.evaluate(() => ({
    badge: !!document.querySelector(".dm-badge"),
    upBtn: !!document.querySelector("[data-dact='upgradeChar']"),
  }));
  t("老包角色页: 无粗蒸标无补蒸按钮", !view.badge && !view.upBtn, view);
  t("老包无页面错误", errors.length === 0, errors);
  await page.close();
}

await browser.close();
console.log(`distill-modes e2e: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
