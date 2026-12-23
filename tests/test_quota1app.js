/* quota1app 回归测试（2026-12-23）：
 * 1. 选角向导默认配额对齐：defaultCharModes 按排序位次默认 前1-3 full / 第4-15 batch / 第16+ skeleton；
 *    逐人切换保留，用户手动改 full 打标 manualFine 且不受自动上限 3 拦截。
 * 2. 骨架/群像角色「⬆ 精细蒸馏」按钮：cast 列表与角色详情页统一暴露，复用 upgradeCharFlow/startUpgrade，
 *    单人 charModes full 跑精蒸，成功写卡、tier 升 lead、记 manualFine:true，绕过自动上限 3。
 * 只用 Node vm，零外部依赖。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");

let pass = 0, fail = 0;
const t = (name, cond) => {
  if (cond) pass++;
  else { fail++; console.log("FAIL:", name); }
};

function makeWorld(opts) {
  opts = opts || {};
  const mem = new Map();
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
    key: i => Array.from(mem.keys())[i] || null,
    get length() { return mem.size; },
    clear: () => mem.clear()
  };
  const els = new Map();
  function mkEl(id) {
    const attrs = new Map();
    const listeners = {};
    const el = {
      id: id || "", innerHTML: "", textContent: "", value: "", style: {},
      disabled: false, checked: false, dataset: {},
      firstElementChild: { style: {} },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
      hasAttribute: k => attrs.has(k),
      addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
      _fire: (ev, e) => (listeners[ev] || []).forEach(fn => fn(e || { preventDefault(){}, stopPropagation(){} })),
      classList: { add(){}, remove(){}, toggle(){}, contains: () => false },
      querySelectorAll: () => [], querySelector: () => null, closest: () => null
    };
    return el;
  }
  const view = mkEl("view");
  const dFile = mkEl("d_file");
  const tierBtn = mkEl("d_tier_btn");
  els.set("view", view);
  els.set("d_file", dFile);
  els.set("d_tier_btn", tierBtn);

  const distillCalls = [];
  const toasts = [];
  let confirmResult = opts.confirmResult !== undefined ? opts.confirmResult : true;

  const sb = {
    localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
    parseInt, parseFloat, setTimeout: (fn) => { return 0; }, clearTimeout: () => {},
    setInterval: () => 0, clearInterval: () => {}, Promise, Map, Set,
    NAV: "distill",
    rpToast: m => toasts.push(String(m)),
    uiMessage: (ti, m) => toasts.push(ti + ":" + m),
    uiConfirm: async () => confirmResult,
    llmNeedCfg: () => toasts.push("need_cfg"),
    DISTILL_CHUNK: {
      chunkNovel: txt => [{ id: "c1", title: "第一章", stage: "early", text: String(txt || "") }]
    },
    DISTILL_LLM: {
      cfg: () => ({ key: "k-test", baseUrl: "https://example.invalid/v1", model: "m-test" }),
      chat: async () => ({ content: '{"reasons":{}}' }),
      resetStats: () => {}, resetRun: () => {}, setNoticeHook: () => {},
      fmtStageStats: () => "", fmtStats: () => "", getStats: () => ({ tokensIn: 0, tokensOut: 0 })
    },
    DISTILL_ALIAS: {
      booknlpCluster: () => ({ direct: {}, cands: {} }),
      judgeAmbiguous: async () => ({})
    },
    DISTILL_RELATIONS: {
      extractPairs: () => [], enrichEdges: async () => {}
    },
    DISTILL_PLOT: {
      summarizeChunks: async () => [], buildOutline: async () => [],
      extractConflicts: async () => [], extractArcs: async () => ({}),
      pairForeshadowing: () => [], buildTimeline: () => [], buildCharEvents: () => ({})
    },
    DISTILL_WORLDBOOK: { extractWorldbookFull: async () => ({ rules: [], locations: [], factions: [] }) },
    DISTILL_OPENINGS: { generateAll: async () => {} },
    DISTILL_PROVENANCE: {
      SOURCE_LABEL: { canon: "原文", ref: "旁证", inference: "推断", unknown: "未知" },
      SOURCE_COLOR: { canon: "#8f8", ref: "#88f", inference: "#ff8", unknown: "#888" },
      stats: () => ({ canon: 0, ref: 0, inference: 0 }),
      buildIndex: () => ({ facts: [] }),
      enrichSourceLocation: () => {}, gradeCertainty: () => {},
      validateCitations: () => [], verifyCitationContent: () => []
    },
    DISTILL_CORE: {
      distillNovel: async (chunks, chars, o) => {
        distillCalls.push({
          chars: chars.slice(),
          charModes: o && o.charModes ? Object.assign({}, o.charModes) : null
        });
        if (opts.distillBehavior) return opts.distillBehavior(chunks, chars, o);
        const out = {};
        const modes = {};
        chars.forEach(ch => {
          const m = (o && o.charModes && o.charModes[ch]) || "full";
          modes[ch] = m;
          const entry = {
            fields: {
              core_identity: ch + "的身份(" + m + ")",
              core_traits: ch + "的性格",
              speech_style: ch + "的说话方式"
            }
          };
          out[ch] = entry;
          if (o && o.onCharacterDone) o.onCharacterDone(ch, entry);
        });
        Object.defineProperty(out, "distillModes", { value: modes, enumerable: false });
        return out;
      }
    },
    document: {
      getElementById: id => (els.has(id) ? els.get(id) : null),
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener: () => {},
      createElement: () => mkEl()
    }
  };
  sb.window = sb; sb.globalThis = sb;
  const ctx = vm.createContext(sb);
  vm.runInContext(rp("distill_package.js"), ctx, { filename: "distill_package.js" });
  vm.runInContext(rp("distill_ui.js"), ctx, { filename: "distill_ui.js" });
  return {
    sb, UI: sb.DISTILL_UI, PKG: sb.DISTILL_PACKAGE,
    view, tierBtn, distillCalls, toasts,
    setConfirm: v => { confirmResult = v; },
    loadText: (title, text) => {
      sb.__PENDING_UPLOAD__ = { title, text: text || "测试正文内容，人物出场若干次。" };
      sb.DISTILL_UI.show();
    }
  };
}

(async function main() {
  /* ── 1. defaultCharModes 按排序位次：前1-3 full / 第4-15 batch / 第16+ skeleton ── */
  {
    const { UI } = makeWorld();
    /* 故意打乱输入顺序，验证按 importance/count 排序位次而非原始下标 */
    const discovered = Array.from({ length: 20 }, (_, i) => ({
      name: "角色" + (i + 1),
      importance: Math.max(1, 10 - Math.floor(i / 2)),
      count: 100 - i * 3,
      aliases: []
    }));
    const shuffled = discovered.slice().reverse();
    const modes = UI.defaultCharModes(shuffled);

    t("1.1 defaultCharModes 返回 null 原型字典", Object.getPrototypeOf(modes) === null);
    t("1.2 前1-3名默认 full",
      modes["角色1"] === "full" && modes["角色2"] === "full" && modes["角色3"] === "full");
    let batchOk = true;
    for (let i = 4; i <= 15; i++) {
      if (modes["角色" + i] !== "batch") batchOk = false;
    }
    t("1.3 第4-15名（共12人）默认 batch", batchOk);
    let skelOk = true;
    for (let i = 16; i <= 20; i++) {
      if (modes["角色" + i] !== "skeleton") skelOk = false;
    }
    t("1.4 第16+名默认 skeleton", skelOk);

    /* 边界：不足 3 人全 full；6 人时前 3 full / 第 4-6 batch */
    const two = UI.defaultCharModes([{ name: "甲", importance: 5 }, { name: "乙", importance: 4 }]);
    t("1.5 不足3人全默认 full", two["甲"] === "full" && two["乙"] === "full");
    const six = UI.defaultCharModes([
      { name: "A", importance: 10 }, { name: "B", importance: 9 }, { name: "C", importance: 6 },
      { name: "D", importance: 5 }, { name: "E", importance: 2 }, { name: "F", importance: 1 }
    ]);
    t("1.6 6人按位次前3 full 后3 batch",
      six.A === "full" && six.B === "full" && six.C === "full" &&
      six.D === "batch" && six.E === "batch" && six.F === "batch");
  }

  /* ── 2. pyramidQuota 支持 skeleton 与 manualFine（绕过上限 3） ── */
  {
    const { UI } = makeWorld();
    const chars = Array.from({ length: 20 }, (_, i) => ({
      name: "人" + (i + 1), importance: 20 - i, count: 20 - i, aliases: []
    }));
    const selected = Object.fromEntries(chars.map(c => [c.name, true]));
    const defModes = UI.defaultCharModes(chars);

    const qDef = UI.pyramidQuota(chars, selected, defModes);
    t("2.1 默认配额：3 full + 12 batch + 5 skeleton",
      qDef.lead.length === 3 && qDef.supporting.length === 12 &&
      qDef.omitted.length === 5 && qDef.run.length === 15);
    t("2.2 skeleton 角色不进 run 且保留 skeleton 档位",
      qDef.run.indexOf("人16") < 0 && qDef.modes["人16"] === "skeleton");

    /* 用户手动将第4名(batch)与第18名(skeleton)改为 full 并打标 manualFine */
    const customModes = Object.assign({}, defModes, { "人4": "full", "人18": "full" });
    const manualFine = { "人4": true, "人18": true };
    const qMan = UI.pyramidQuota(chars, selected, customModes, manualFine);
    t("2.3 手动改 full 不受自动上限 3 拦截（3自动+2手动=5人精蒸）",
      qMan.lead.length === 5 &&
      qMan.lead.includes("人1") && qMan.lead.includes("人2") && qMan.lead.includes("人3") &&
      qMan.lead.includes("人4") && qMan.lead.includes("人18"));
    t("2.4 manualFine 列表准确记录手动精蒸角色",
      Array.isArray(qMan.manualFine) && qMan.manualFine.includes("人4") && qMan.manualFine.includes("人18"));
    t("2.5 手动精蒸角色进入 run 且档位保持 full",
      qMan.run.includes("人4") && qMan.run.includes("人18") &&
      qMan.modes["人4"] === "full" && qMan.modes["人18"] === "full");

    /* 若未标 manualFine，自动流程仍把多余的 full 截断在 3 */
    const qAuto = UI.pyramidQuota(chars, selected, customModes);
    t("2.6 未标 manualFine 的多余 full 仍受自动上限 3 约束",
      qAuto.lead.length === 3 && qAuto.modes["人4"] === "batch");
  }

  /* ── 3. 向导逐人切换（setCharMode）打标 manualFine 并透传到 startDistill ── */
  {
    const W = makeWorld();
    const { UI, PKG, view, distillCalls } = W;
    const chars = Array.from({ length: 18 }, (_, i) => ({
      name: "向导" + (i + 1), importance: 20 - i, count: 50 - i, aliases: []
    }));
    const pkg = PKG.createPackage("向导测试书");
    pkg.characters = chars;
    PKG.updatePackage(pkg);
    const text = "向导测试正文".repeat(20);
    /* 写入准备态让 maybeRestorePrep 接管到 step 2（选角步） */
    const pickHash = (s) => {
      let h = 5381;
      for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
      return (h >>> 0).toString(36);
    };
    const sel = Object.fromEntries(chars.map(c => [c.name, true]));
    W.sb.localStorage.setItem("nd_distill_prep_" + pickHash("向导测试书"), JSON.stringify({
      fileName: "向导测试书", textLen: text.length, step: 2, depth: "quick",
      discovered: chars, selected: sel, charModes: UI.defaultCharModes(chars),
      plan: null, pkgId: pkg.id, ts: Date.now()
    }));
    W.loadText("向导测试书", text);

    t("3.1 选角页渲染三档切换（full/batch/skeleton）",
      view.innerHTML.includes('data-cmode="full"') &&
      view.innerHTML.includes('data-cmode="batch"') &&
      view.innerHTML.includes('data-cmode="skeleton"'));
    t("3.2 导出 setCharMode 供逐人切换", typeof UI.setCharMode === "function");

    if (typeof UI.setCharMode === "function") {
      UI.setCharMode("向导4", "full");
      UI.setCharMode("向导17", "full");
      UI.setCharMode("向导5", "full");
      UI.setCharMode("向导5", "batch"); /* 改回 batch 应清除 manualFine */
      const res = await UI.startDistill();
      t("3.3 startDistill 成功完成", !!(res && res.ok));
      t("3.4 distillNovel 收到 5 位 full 角色（前3自动 + 向导4/向导17 手动）",
        distillCalls.length === 1 &&
        distillCalls[0].charModes["向导1"] === "full" &&
        distillCalls[0].charModes["向导2"] === "full" &&
        distillCalls[0].charModes["向导3"] === "full" &&
        distillCalls[0].charModes["向导4"] === "full" &&
        distillCalls[0].charModes["向导17"] === "full" &&
        distillCalls[0].charModes["向导5"] === "batch" &&
        distillCalls[0].chars.indexOf("向导18") < 0);
      const afterPkg = PKG.getPackage(pkg.id);
      t("3.5 包元数据记录手动精蒸 manualFine:true（不含改回 batch 的向导5）",
        typeof UI.isPkgManualFine === "function" &&
        UI.isPkgManualFine(afterPkg, "向导4") === true &&
        UI.isPkgManualFine(afterPkg, "向导17") === true &&
        UI.isPkgManualFine(afterPkg, "向导5") === false);
      t("3.6 未蒸馏的第18位保留 skeleton 档位",
        UI.getPkgCharMode(afterPkg, "向导18") === "skeleton");
    }
  }

  /* ── 4. 骨架/群像角色「⬆ 精细蒸馏」按钮（cast 列表 + 角色详情页）与单人精蒸闭环 ── */
  {
    const W = makeWorld();
    const { UI, PKG, view, tierBtn, distillCalls } = W;
    const pkg = PKG.createPackage("配额精蒸书");
    /* 已有 3 个满编 lead+full 主角，外加群像角色（cast无卡）、骨架角色（无卡无cast）、配角粗蒸卡 */
    pkg.characters = [
      { name: "主角一", aliases: [], importance: 10, count: 90, tier: "lead" },
      { name: "主角二", aliases: [], importance: 9, count: 80, tier: "lead" },
      { name: "主角三", aliases: [], importance: 8, count: 70, tier: "lead" },
      { name: "群像甲", aliases: ["小甲"], importance: 4, count: 12, tier: "supporting" },
      { name: "骨架乙", aliases: [], importance: 2, count: 4, tier: "supporting" },
      { name: "配角丙", aliases: [], importance: 5, count: 20, tier: "supporting" }
    ];
    pkg.distillModes = {
      "主角一": "full", "主角二": "full", "主角三": "full",
      "骨架乙": "skeleton", "配角丙": "batch"
    };
    PKG.updatePackage(pkg);
    ["主角一", "主角二", "主角三"].forEach(n =>
      PKG.saveCharacterCard(pkg.id, n, { name: n, description: n, _distill: { core_identity: n } }));
    PKG.saveCharacterCard(pkg.id, "配角丙", { name: "配角丙", description: "粗蒸", _distill: { core_identity: "粗蒸配角" } });
    PKG.saveData(pkg.id, "cast", {
      v: 1,
      members: [
        { name: "群像甲", aliases: ["小甲"], tier: "supporting", brief: "茶馆掌柜", voice: "客气", evidence: "ok" },
        { name: "仅群像丁", aliases: ["丁哥"], tier: "supporting", brief: "只在cast里的车夫", voice: "粗豪", evidence: "ok" }
      ]
    });

    /* 4a. 包详情 cast 列表统一暴露「⬆ 精细蒸馏」按钮 */
    UI.openPackage(pkg.id);
    const pkgHtml = view.innerHTML;
    t("4.1 cast 列表为群像甲暴露「⬆ 精细蒸馏」按钮",
      pkgHtml.includes('data-dact="promoteChar"') &&
      pkgHtml.includes('data-dname="群像甲"') &&
      pkgHtml.includes("⬆ 精细蒸馏"));
    t("4.2 cast 列表为仅在 cast 的成员（仅群像丁）暴露「⬆ 精细蒸馏」",
      pkgHtml.includes('data-dname="仅群像丁"'));
    t("4.3 cast 列表为骨架乙暴露「⬆ 精细蒸馏」",
      pkgHtml.includes('data-dname="骨架乙"'));

    /* 4b. 角色详情页统一暴露「⬆ 精细蒸馏」按钮（cast 无卡 / 纯骨架无卡 / 配角有粗蒸卡） */
    UI.openCharacter(pkg.id, "群像甲");
    t("4.4 群像角色详情页暴露「⬆ 精细蒸馏」按钮",
      view.innerHTML.includes('data-dact="promoteChar"') && view.innerHTML.includes("⬆ 精细蒸馏"));

    UI.openCharacter(pkg.id, "骨架乙");
    t("4.5 骨架角色详情页（无卡无cast）暴露「⬆ 精细蒸馏」按钮",
      view.innerHTML.includes('data-dact="promoteChar"') && view.innerHTML.includes("⬆ 精细蒸馏"));

    UI.openCharacter(pkg.id, "配角丙");
    t("4.6 配角详情页（有卡）tier 按钮暴露「⬆ 精细蒸馏」",
      tierBtn.innerHTML.includes('data-dact="promoteChar"') && tierBtn.innerHTML.includes("⬆ 精细蒸馏"));

    /* 4c. 载入原文后，通过 upgradeCharFlow 对群像甲跑单人精蒸（绕过 3 人上限） */
    W.loadText("配额精蒸书", "配额精蒸书原文内容，群像甲与仅群像丁出场。");
    await UI.upgradeCharFlow(pkg.id, "群像甲");
    t("4.7 upgradeCharFlow 以单人 charModes full 调 distillNovel",
      distillCalls.length === 1 &&
      distillCalls[0].chars.length === 1 && distillCalls[0].chars[0] === "群像甲" &&
      distillCalls[0].charModes && distillCalls[0].charModes["群像甲"] === "full");
    const cardA = PKG.getCharacterCard(pkg.id, "群像甲");
    const pkgAfterA = PKG.getPackage(pkg.id);
    const metaA = pkgAfterA.characters.find(c => c.name === "群像甲");
    t("4.8 群像甲精蒸成功写入 _char_ 角色卡",
      !!cardA && cardA.description.includes("群像甲的身份(full)"));
    t("4.9 群像甲 tier 升为 lead 且档位为 full",
      UI.pkgCharTier(pkgAfterA, "群像甲") === "lead" && UI.getPkgCharMode(pkgAfterA, "群像甲") === "full");
    t("4.10 群像甲记录 manualFine:true（包级与角色级）",
      !!(pkgAfterA.manualFine && pkgAfterA.manualFine["群像甲"] === true) &&
      !!(metaA && metaA.manualFine === true));
    t("4.11 群像甲已从 cast 移除且写 change_log",
      !PKG.getCast(pkg.id).members.some(m => m.name === "群像甲") &&
      (PKG.getData(pkg.id, "change_log") || []).some(x => x.character === "群像甲" && x.to === "lead"));
    const leadCount4 = pkgAfterA.characters.filter(c => UI.pkgCharTier(pkgAfterA, c.name) === "lead").length;
    t("4.12 绕过自动 3 人上限（当前 lead 数 = 4）", leadCount4 === 4);

    /* 4d. 直接调 startUpgrade 对「仅群像丁」（原本只在 cast 里，不在 meta.characters）跑单人精蒸 */
    const upRes = await UI.startUpgrade(pkg.id, "仅群像丁");
    const cardD = PKG.getCharacterCard(pkg.id, "仅群像丁");
    const pkgAfterD = PKG.getPackage(pkg.id);
    const metaD = pkgAfterD.characters.find(c => c.name === "仅群像丁");
    t("4.13 startUpgrade 支持仅在 cast 的骨架/群像角色并返回 manualFine:true",
      !!(upRes && upRes.ok && upRes.manualFine === true) &&
      distillCalls.length === 2 &&
      distillCalls[1].chars[0] === "仅群像丁" &&
      distillCalls[1].charModes["仅群像丁"] === "full");
    t("4.14 仅群像丁补入 characters、写卡、tier=lead、manualFine=true、移出 cast",
      !!cardD && !!metaD && metaD.tier === "lead" && metaD.manualFine === true &&
      !!(pkgAfterD.manualFine && pkgAfterD.manualFine["仅群像丁"] === true) &&
      !PKG.getCast(pkg.id).members.some(m => m.name === "仅群像丁"));

    /* 4e. 取消确认时：不写卡、不升 tier、不标 manualFine */
    W.setConfirm(false);
    await UI.upgradeCharFlow(pkg.id, "骨架乙");
    const pkgAfterCancel = PKG.getPackage(pkg.id);
    t("4.15 取消确认时不调用模型、不写卡、不改 tier、不标 manualFine",
      distillCalls.length === 2 &&
      PKG.getCharacterCard(pkg.id, "骨架乙") === null &&
      UI.pkgCharTier(pkgAfterCancel, "骨架乙") === "supporting" &&
      !(pkgAfterCancel.manualFine && pkgAfterCancel.manualFine["骨架乙"]));
  }

  /* ── 5. 导入清洗保留合法 manualFine:true、丢弃非法值 ── */
  {
    const { PKG } = makeWorld();
    const san = PKG.sanitizeImportCharacters([
      { name: "手动甲", importance: 4, tier: "lead", manualFine: true },
      { name: "非法乙", importance: 4, tier: "supporting", manualFine: "yes" }
    ]);
    t("5.1 sanitizeImportCharacters 保留 manualFine:true 并忽略非布尔值",
      san.characters[0].manualFine === true && !("manualFine" in san.characters[1]));
  }

  console.log(`test_quota1app: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.error("ERROR:", e && e.stack || e);
  process.exit(1);
});
