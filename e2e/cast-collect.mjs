/* 人物收纳 e2e（2026-12-12）：真浏览器驱动剧本包的收录资格 / 升降级 / 整理角色。
 * 覆盖 S5-S7 的交互层（假 DOM 单测 test_cast_tier 测不到的按钮状态与弹窗文案）：
 *  1. 配角收录按钮置灰（重点角色按钮可用）
 *  2. 配角升重点走单人精蒸补蒸，补蒸成功后可收录
 *  3. 降级：收录条目移除，小助手人设快照保留
 *  4. 整本重蒸前弹窗列出会失效的收录条目
 *  5. 手动整理角色批量降级
 * 种子口径遵守既有 e2e 夹具规范：nd_onboarded=1 跳过首启引导；不写聊天历史
 * （本套件不依赖 saveHist）；如写存档一律数字 id（本文件未用存档）。
 * 补蒸用假 DISTILL_CORE.distillNovel 驱动，其余全走真实 UI/包存储。 */
import { chromium, devices } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) { pass++; console.log("  ok:", name); }
  else { fail++; console.log("  FAIL:", name, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ""); }
};

const NOVEL = [
  "沈砚秋推开窗，看着江面。沈砚秋是临江沈家的长子，自幼习武。顾晚舟端着茶走进来，顾晚舟笑道：砚秋，今日又起这么早。",
  "沈砚秋接过茶，对顾晚舟说：晚舟，昨日的事还没了结。顾晚舟点头，顾晚舟说：我都听你的。沈砚秋沉吟片刻，沈砚秋道：那便今夜动手。",
].join("\n");

const browser = await chromium.launch();

async function freshPage() {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.accept().catch(() => {}));
  await page.addInitScript(() => {
    try {
      localStorage.setItem("nd_onboarded", "1");
      /* 蒸馏模型配置：补蒸前置校验 DISTILL_LLM.cfg() 要读到 key/baseUrl */
      localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
    } catch (e) {}
  });
  await page.goto(BASE);
  await page.waitForFunction(() => typeof setNav === "function", null, { timeout: 15000 });
  await page.evaluate(() => setNav("distill"));
  await page.waitForFunction(() => typeof DISTILL_UI !== "undefined" && !!document.getElementById("d_file"), null, { timeout: 20000 });
  return { ctx, page, errors };
}

/* 直接按存储口径种一个剧本包（createPackage + updatePackage + 卡/ cast），
 * 不走整本向导，保证每个用例的前置状态精确可控。 */
async function seedPackage(page, spec) {
  return page.evaluate((s) => {
    var pkg = DISTILL_PACKAGE.createPackage(s.novel);
    pkg.characters = s.chars.map(function (c) {
      return { name: c.name, aliases: c.aliases || [], importance: c.importance, count: 5, tier: c.tier };
    });
    pkg.distillModes = {};
    s.chars.forEach(function (c) { if (c.mode) pkg.distillModes[c.name] = c.mode; });
    DISTILL_PACKAGE.updatePackage(pkg);
    s.chars.forEach(function (c) {
      if (c.card) {
        DISTILL_PACKAGE.saveCharacterCard(pkg.id, c.name, {
          name: c.name,
          description: c.card.core_identity || "",
          personality: c.card.core_traits || "",
          first_mes: "",
          _distill: c.card,
        });
      }
    });
    var members = s.chars.filter(function (c) { return c.cast; }).map(function (c) {
      return {
        name: c.name, aliases: [], tier: "supporting",
        brief: "剧本群像摘要", voice: "说话方式", traits: "性格", redline: "红线",
        bonds: [], lines: [], appears: { chunks: 2, mentions: 0 }, source: "card", evidence: "ok",
      };
    });
    if (members.length) DISTILL_PACKAGE.saveData(pkg.id, "cast", { v: 1, members: members });
    return pkg.id;
  }, spec);
}

const CARD = (id, trait) => ({ core_identity: id + "的身份", core_traits: trait, speech_style: "言简意赅" });

/* ---------- 用例 1：配角收录按钮置灰 ---------- */
console.log("case: supporting collect button disabled");
{
  const { ctx, page, errors } = await freshPage();
  const pkgId = await seedPackage(page, {
    novel: "收纳一",
    chars: [
      { name: "重点甲", tier: "lead", importance: 9, mode: "full", card: CARD("甲", "沉稳") },
      { name: "配角乙", tier: "supporting", importance: 3, mode: "batch", card: CARD("乙", "机灵"), cast: true },
    ],
  });
  await page.evaluate((id) => DISTILL_UI.openPackage(id), pkgId);
  await page.waitForSelector("[data-dact='promoteChar']", { timeout: 10000 });

  const disabled = page.locator("button[disabled]").filter({ hasText: "经典收录" });
  t("配角卡收录按钮置灰", (await disabled.count()) === 1, await disabled.count());
  const attrs = await disabled.first().evaluate(b => ({ title: b.getAttribute("title") || "", text: b.textContent.trim() }));
  t("置灰按钮提示先升重点", /配角不能收录/.test(attrs.title) && /先升重点/.test(attrs.text), attrs);

  const leadBtn = page.locator("[data-dact='toggleClassic'][data-dname='重点甲']");
  t("重点角色收录按钮可用", (await leadBtn.count()) === 1 && !(await leadBtn.first().isDisabled()));

  const can = await page.evaluate((id) => ({
    canCollect: ND_CLASSICS.canCollect(id, "配角乙"),
    toggle: ND_CLASSICS.toggle(id, "配角乙", "收纳一"),
    listed: ND_CLASSICS.list().some(r => r.name === "配角乙"),
  }), pkgId);
  t("数据层拒绝配角收录", can.canCollect === false && can.toggle === false && can.listed === false, can);
  t("用例一无未捕获异常", errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

/* ---------- 用例 2：升级补蒸后可收录 ---------- */
console.log("case: promote via full re-distill then collect");
{
  const { ctx, page, errors } = await freshPage();
  const pkgId = await seedPackage(page, {
    novel: "收纳二",
    chars: [
      { name: "配角乙", tier: "supporting", importance: 3, mode: "batch", card: CARD("乙", "机灵"), cast: true },
    ],
  });
  /* 补蒸要读原文：先走上传把 S.chunks / S.fileName 备好（文件名去 .txt 后 = pkg.novel） */
  await page.evaluate(() => DISTILL_UI.showHome());
  await page.setInputFiles("#d_file", { name: "收纳二.txt", mimeType: "text/plain", buffer: Buffer.from(NOVEL, "utf8") });
  await page.waitForFunction(() => !document.getElementById("d_next0").disabled, null, { timeout: 10000 });
  /* 假蒸馏引擎：只返回这一名角色的精蒸产物与 full 档位 */
  await page.evaluate(() => {
    DISTILL_LLM.cfg = () => ({ baseUrl: "https://llm.test/v1", key: "sk-test", model: "test-model" });
    DISTILL_CORE.distillNovel = async function (chunks, chars) {
      const name = chars[0];
      const out = {};
      out[name] = { fields: { core_identity: name + "精蒸后的身份", core_traits: "沉稳, 果断", speech_style: "言简意赅", appearance_feature: "身形挺拔" }, gateFailures: [] };
      out.distillModes = {};
      out.distillModes[name] = "full";
      return out;
    };
  });

  await page.evaluate((id) => DISTILL_UI.openPackage(id), pkgId);
  await page.tap("[data-dact='promoteChar'][data-dname='配角乙']");
  await page.waitForSelector("#cfy_yes", { timeout: 10000 });
  const dlg = await page.locator(".cfcheck .cfbody").first().innerText();
  t("升重点先弹补蒸确认", /精蒸补蒸/.test(dlg), dlg.slice(0, 80));
  await page.tap("#cfy_yes");

  let promoted = true;
  try {
    await page.waitForFunction((id) => {
      const p = DISTILL_PACKAGE.getPackage(id);
      const c = p && (p.characters || []).find(x => x.name === "配角乙");
      return c && c.tier === "lead" && !!DISTILL_PACKAGE.getCharacterCard(id, "配角乙");
    }, pkgId, { timeout: 30000 });
  } catch (e) { promoted = false; }
  t("补蒸成功后层级落为 lead 且有独立卡", promoted);

  const collect = page.locator("[data-dact='toggleClassic'][data-dname='配角乙']");
  t("升重点后收录按钮出现且可用", (await collect.count()) === 1 && !(await collect.first().isDisabled()));
  await collect.first().tap();
  await page.waitForTimeout(200);
  const after = await page.evaluate((id) => ({
    classic: ND_CLASSICS.isClassic(id, "配角乙"),
    label: (document.querySelector("[data-dact='toggleClassic'][data-dname='配角乙']") || {}).textContent || "",
    cast: DISTILL_PACKAGE.getCast(id).members.some(m => m.name === "配角乙"),
  }), pkgId);
  t("补蒸后可成功收录", after.classic === true, after);
  t("收录按钮变为已收录", /已经典收录/.test(after.label), after.label);
  t("升级后从群像 cast 移除", after.cast === false, after);
  t("用例二无未捕获异常", errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

/* ---------- 用例 3：降级移除收录，人设快照保留 ---------- */
console.log("case: demote removes classic, keeps persona snapshot");
{
  const { ctx, page, errors } = await freshPage();
  const pkgId = await seedPackage(page, {
    novel: "收纳三",
    chars: [
      { name: "重点丙", tier: "lead", importance: 9, mode: "full", card: CARD("丙", "沉稳") },
    ],
  });
  const before = await page.evaluate((id) => {
    ND_CLASSICS.toggle(id, "重点丙", "收纳三");
    ND_CLASSICS.setPersona({ pkgId: id, name: "重点丙", novel: "收纳三", text: "身份: 丙\n性格: 沉稳", ts: 1 });
    return { classic: ND_CLASSICS.isClassic(id, "重点丙"), persona: ND_CLASSICS.persona() };
  }, pkgId);
  t("前置：已在收录架且设为小助手", before.classic && before.persona && before.persona.name === "重点丙", before);

  await page.evaluate((id) => DISTILL_UI.openCharacter(id, "重点丙"), pkgId);
  await page.tap("[data-dact='demoteChar'][data-dname='重点丙']");
  await page.waitForSelector("#cfy_yes", { timeout: 10000 });
  const msg = await page.locator(".cfcheck .cfbody").first().innerText();
  t("降级弹窗提示移出收录", /移出收录/.test(msg), msg.slice(0, 120));
  t("降级弹窗提示人设快照保留", /人设快照会保留/.test(msg), msg.slice(0, 120));
  await page.tap("#cfy_yes");

  let demoted = true;
  try {
    await page.waitForFunction((id) => {
      const p = DISTILL_PACKAGE.getPackage(id);
      const c = p && (p.characters || []).find(x => x.name === "重点丙");
      return c && c.tier === "supporting";
    }, pkgId, { timeout: 10000 });
  } catch (e) { demoted = false; }
  t("确认后降为 supporting", demoted);

  const after = await page.evaluate((id) => ({
    classic: ND_CLASSICS.isClassic(id, "重点丙"),
    inShelf: ND_CLASSICS.list().some(r => r.name === "重点丙"),
    card: !!DISTILL_PACKAGE.getCharacterCard(id, "重点丙"),
    cast: DISTILL_PACKAGE.getCast(id).members.some(m => m.name === "重点丙"),
    persona: ND_CLASSICS.persona(),
  }), pkgId);
  t("收录条目已移除", after.classic === false && after.inShelf === false, after);
  t("独立卡删除、群像条目写入", after.card === false && after.cast === true, after);
  t("小助手人设快照保留（名字与文本不变）",
    !!after.persona && after.persona.name === "重点丙" && /性格: 沉稳/.test(after.persona.text || ""), after.persona);
  t("用例三无未捕获异常", errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

/* ---------- 用例 4：整本重蒸前弹窗列出失效收录 ---------- */
console.log("case: redo package dialog lists invalidated classics");
{
  const { ctx, page, errors } = await freshPage();
  const pkgId = await seedPackage(page, {
    novel: "收纳四",
    chars: [
      { name: "重点丁", tier: "lead", importance: 9, mode: "full", card: CARD("丁", "沉稳") },
      { name: "重点戊", tier: "lead", importance: 8, mode: "full", card: CARD("戊", "爽朗") },
    ],
  });
  await page.evaluate((id) => {
    ND_CLASSICS.toggle(id, "重点丁", "收纳四");
    ND_CLASSICS.toggle(id, "重点戊", "收纳四");
  }, pkgId);

  await page.evaluate((id) => DISTILL_UI.openPackage(id), pkgId);
  await page.tap("[data-dact='redoPackage']");
  await page.waitForSelector("#cfy_yes", { timeout: 10000 });
  const msg = await page.locator(".cfcheck .cfbody").first().innerText();
  t("重蒸弹窗列出失效收录角色（重点丁）", /重点丁/.test(msg), msg.slice(0, 200));
  t("重蒸弹窗列出失效收录角色（重点戊）", /重点戊/.test(msg), msg.slice(0, 200));
  t("弹窗明说收录会失效", /失效/.test(msg) && /收录/.test(msg), msg.slice(0, 200));

  /* 取消，验证没被清：弹窗只做告知，确认后才执行 */
  await page.tap("#cfy_no");
  await page.waitForTimeout(300);
  const kept = await page.evaluate((id) => ({
    card: !!DISTILL_PACKAGE.getCharacterCard(id, "重点丁"),
    classic: ND_CLASSICS.isClassic(id, "重点丁"),
  }), pkgId);
  t("取消重蒸后产物与收录原样保留", kept.card === true && kept.classic === true, kept);
  t("用例四无未捕获异常", errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

/* ---------- 用例 5：手动整理角色批量降级 ---------- */
console.log("case: organize bulk demote");
{
  const { ctx, page, errors } = await freshPage();
  const pkgId = await seedPackage(page, {
    novel: "收纳五",
    chars: [
      { name: "龙套甲", tier: "lead", importance: 3, mode: "batch", card: CARD("甲", "木讷") },
      { name: "龙套乙", tier: "lead", importance: 4, mode: "batch", card: CARD("乙", "活泼") },
      { name: "主角丙", tier: "lead", importance: 9, mode: "full", card: CARD("丙", "沉稳") },
    ],
  });
  await page.evaluate((id) => DISTILL_UI.openPackage(id), pkgId);
  await page.tap("[data-dact='organize']");
  await page.waitForSelector("[data-dact='orgToggle']", { timeout: 10000 });

  const toggles = page.locator("[data-dact='orgToggle']");
  t("建议名单只列低戏份粗蒸角色（2 人）", (await toggles.count()) === 2, await toggles.count());
  const names = await toggles.evaluateAll(els => els.map(e => e.getAttribute("data-dname")));
  t("主角丙不在建议名单", names.indexOf("主角丙") < 0, names);

  await page.tap("[data-dact='orgToggle'][data-dname='龙套甲']");
  await page.tap("[data-dact='orgToggle'][data-dname='龙套乙']");
  const runBtn = page.locator("[data-dact='orgRun']");
  t("底部按钮显示选中人数", /2 人/.test(await runBtn.innerText()), await runBtn.innerText());
  await runBtn.tap();
  await page.waitForSelector("#cfy_yes", { timeout: 10000 });
  const msg = await page.locator(".cfcheck .cfbody").first().innerText();
  t("批量确认弹窗列出两个角色", /龙套甲/.test(msg) && /龙套乙/.test(msg), msg.slice(0, 120));
  await page.tap("#cfy_yes");

  let done = true;
  try {
    await page.waitForFunction((id) => {
      const p = DISTILL_PACKAGE.getPackage(id);
      const a = (p.characters || []).find(x => x.name === "龙套甲");
      const b = (p.characters || []).find(x => x.name === "龙套乙");
      return a && b && a.tier === "supporting" && b.tier === "supporting";
    }, pkgId, { timeout: 10000 });
  } catch (e) { done = false; }
  t("批量降级两人都落为 supporting", done);

  const st = await page.evaluate((id) => {
    const cast = DISTILL_PACKAGE.getCast(id).members.map(m => m.name);
    const log = DISTILL_PACKAGE.getData(id, "change_log") || [];
    return {
      cast,
      cardsGone: !DISTILL_PACKAGE.getCharacterCard(id, "龙套甲") && !DISTILL_PACKAGE.getCharacterCard(id, "龙套乙"),
      log: log.filter(x => x.action === "tier" && x.note === "organize").map(x => x.character),
      leadKept: (DISTILL_PACKAGE.getPackage(id).characters.find(x => x.name === "主角丙") || {}).tier,
    };
  }, pkgId);
  t("群像 cast 收录两人", st.cast.indexOf("龙套甲") >= 0 && st.cast.indexOf("龙套乙") >= 0, st.cast);
  t("两人独立卡已删除", st.cardsGone === true, st.cardsGone);
  t("change_log 记了两次 organize 降级", st.log.length === 2, st.log);
  t("主角未被误降", st.leadKept === "lead", st.leadKept);
  t("用例五无未捕获异常", errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

await browser.close();
console.log(`cast-collect: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
