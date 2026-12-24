/* P1-3 回归测试：小助手 distill_set_grade 真生效（写 manualFine / plan.modes、
 * 同步内存 S、第 4+ 个 full 不被 3 人上限截回、读回验真）。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");

let pass = 0, fail = 0;
const t = (name, cond, detail) => {
  if (cond) pass++;
  else { fail++; console.log("FAIL:", name, detail !== undefined ? detail : ""); }
};

function pickHash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function makeWorld(opts) {
  opts = opts || {};
  const mem = opts.mem || new Map();
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
    key: i => Array.from(mem.keys())[i] || null,
    get length() { return mem.size; },
    clear: () => mem.clear()
  };

  let btnEls = new Map();
  function mkEl(id) {
    const attrs = new Map();
    const listeners = {};
    return {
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
  }
  const view = mkEl("view");
  const dFile = mkEl("d_file");
  let _html = "";
  Object.defineProperty(view, "innerHTML", {
    get: () => _html,
    set: (v) => {
      _html = String(v || "");
      btnEls = new Map();
      const re = /id="([^"]+)"/g;
      let m;
      while ((m = re.exec(_html)) !== null) {
        if (!btnEls.has(m[1])) btnEls.set(m[1], mkEl(m[1]));
      }
    }
  });

  const distillCalls = [];
  const toasts = [];
  const sb = {
    localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
    parseInt, parseFloat, isFinite, encodeURIComponent, decodeURIComponent,
    setTimeout: () => 0, clearTimeout: () => {},
    setInterval: () => 0, clearInterval: () => {},
    Promise, Map, Set,
    NAV: "distill",
    rpToast: m => toasts.push(String(m)),
    uiConfirm: async () => true,
    llmNeedCfg: () => toasts.push("need_cfg"),
    RP_LAZY: { ensure: () => Promise.resolve() },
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
    DISTILL_RELATIONS: { extractPairs: () => [], enrichEdges: async () => {} },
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
        const out = {};
        const modes = {};
        chars.forEach(ch => {
          const m = (o && o.charModes && o.charModes[ch]) || "full";
          modes[ch] = m;
          const entry = { fields: { core_identity: ch + "(" + m + ")" } };
          out[ch] = entry;
          if (o && o.onCharacterDone) o.onCharacterDone(ch, entry);
        });
        Object.defineProperty(out, "distillModes", { value: modes, enumerable: false });
        return out;
      }
    },
    document: {
      getElementById: id => {
        if (id === "view") return view;
        if (id === "d_file") return dFile;
        return btnEls.has(id) ? btnEls.get(id) : null;
      },
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener: () => {},
      createElement: () => mkEl()
    }
  };
  sb.window = sb; sb.globalThis = sb;
  const ctx = vm.createContext(sb);
  ["distill_package.js", "distill_ui.js", "commands.js"].forEach(f =>
    vm.runInContext(rp(f), ctx, { filename: f })
  );
  return {
    sb, mem,
    UI: sb.DISTILL_UI, PKG: sb.DISTILL_PACKAGE, CMD: sb.RP_COMMANDS,
    view, distillCalls, toasts,
    getBtn: id => btnEls.get(id) || null,
    callCmd: (id, args) => sb.RP_COMMANDS.get(id).run(args || {}, {}),
    loadText: (title, text) => {
      sb.__PENDING_UPLOAD__ = { title, text };
      sb.DISTILL_UI.show();
    }
  };
}

function makeChars(n) {
  return Array.from({ length: n }, (_, i) => ({
    name: "人物" + (i + 1), aliases: [], importance: Math.max(1, 20 - i), count: 100 - i * 3
  }));
}

(async function main() {
  const book = "助手改档书";
  const text = "助手改档测试正文内容。".repeat(20);
  const chars = makeChars(17); /* 1-3 full, 4-15 batch, 16-17 skeleton */
  const prepKey = "nd_distill_prep_" + pickHash(book);

  /* ── 场景 1：步骤 3 已有计划书，助手把第 4 名(batch)与第 16 名(skeleton)设为 full，直接 distill_start 真生效 ── */
  {
    const W = makeWorld();
    const pkg = W.PKG.createPackage(book);
    pkg.characters = chars;
    W.PKG.updatePackage(pkg);
    const sel = Object.fromEntries(chars.map(c => [c.name, true]));
    W.sb.localStorage.setItem(prepKey, JSON.stringify({
      fileName: book, textLen: text.length, step: 2, depth: "quick",
      discovered: chars, selected: sel, charModes: W.UI.defaultCharModes(chars),
      manualFine: {}, plan: null, pkgId: pkg.id, ts: Date.now()
    }));
    W.loadText(book, text);

    /* 先生成计划书（此时仅 人物1/2/3 是 full，人物4 是 batch，人物16 是 skeleton 不在计划） */
    W.getBtn("d_plan")._fire("click");
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));

    const out4 = await W.callCmd("distill_set_grade", { name: "人物4", grade: "full" });
    t("1.1 助手设置人物4为 full 返回读回精蒸",
      typeof out4 === "string" && out4.includes("读回：精蒸（full）"), out4);

    const out16 = await W.callCmd("distill_set_grade", { name: "人物16", grade: "full" });
    t("1.2 助手设置第16位(skeleton)为 full 返回读回精蒸",
      typeof out16 === "string" && out16.includes("读回：精蒸（full）"), out16);

    /* 检查持久化 prep：charModes + manualFine + plan.modes 全部一致 */
    const prepAfter = JSON.parse(W.sb.localStorage.getItem(prepKey));
    t("1.3 prep 写入 manualFine（人物4/人物16 均为 true）",
      !!(prepAfter.manualFine && prepAfter.manualFine["人物4"] === true && prepAfter.manualFine["人物16"] === true),
      prepAfter.manualFine);
    t("1.4 prep.plan.modes 同步更新（人物4/人物16 为 full）",
      !!(prepAfter.plan && prepAfter.plan.modes &&
        prepAfter.plan.modes["人物4"] === "full" && prepAfter.plan.modes["人物16"] === "full"),
      prepAfter.plan && prepAfter.plan.modes);

    /* 检查包 meta 也同步 manualFine */
    const pkgAfter = W.PKG.getPackage(pkg.id);
    t("1.5 pkg 写入 distillModes 与 manualFine",
      pkgAfter.distillModes["人物4"] === "full" &&
      W.UI.isPkgManualFine(pkgAfter, "人物4") === true &&
      W.UI.isPkgManualFine(pkgAfter, "人物16") === true);

    /* 直接通过助手命令 distill_start 开跑（走内存 S） */
    await W.callCmd("distill_start", {});
    t("1.6 distill_start 立即走内存 S，人物4 与 人物16 均为 full（不被 3 人上限截回）",
      W.distillCalls.length === 1 &&
      W.distillCalls[0].charModes["人物1"] === "full" &&
      W.distillCalls[0].charModes["人物2"] === "full" &&
      W.distillCalls[0].charModes["人物3"] === "full" &&
      W.distillCalls[0].charModes["人物4"] === "full" &&
      W.distillCalls[0].charModes["人物16"] === "full" &&
      W.distillCalls[0].charModes["人物5"] === "batch",
      W.distillCalls[0]);
  }

  /* ── 场景 2：刷新恢复后再开跑，第 4 个 full 仍不被 3 人上限截回；改回 sketch 清除 manualFine ── */
  {
    const W1 = makeWorld();
    const pkg = W1.PKG.createPackage(book);
    pkg.characters = chars;
    W1.PKG.updatePackage(pkg);
    const sel = Object.fromEntries(chars.map(c => [c.name, true]));
    W1.sb.localStorage.setItem(prepKey, JSON.stringify({
      fileName: book, textLen: text.length, step: 2, depth: "quick",
      discovered: chars, selected: sel, charModes: W1.UI.defaultCharModes(chars),
      manualFine: {}, plan: null, pkgId: pkg.id, ts: Date.now()
    }));
    W1.loadText(book, text);

    await W1.callCmd("distill_set_grade", { name: "人物4", grade: "full" });
    await W1.callCmd("distill_set_grade", { name: "人物5", grade: "full" });
    const outBack = await W1.callCmd("distill_set_grade", { name: "人物5", grade: "sketch" });
    t("2.1 人物5 改回 sketch 返回读回粗蒸",
      typeof outBack === "string" && outBack.includes("读回：粗蒸（sketch）"), outBack);

    const prepMid = JSON.parse(W1.sb.localStorage.getItem(prepKey));
    t("2.2 改回 sketch 清除 manualFine 标记",
      prepMid.manualFine["人物4"] === true && !prepMid.manualFine["人物5"],
      prepMid.manualFine);

    /* 模拟刷新（新 vm 共享 mem）再恢复并开跑 */
    const W2 = makeWorld({ mem: W1.mem });
    W2.loadText(book, text);
    await W2.callCmd("distill_start", {});
    t("2.3 刷新恢复后开跑：人物4 保持 full（4人精蒸），人物5 为 batch",
      W2.distillCalls.length === 1 &&
      W2.distillCalls[0].charModes["人物4"] === "full" &&
      W2.distillCalls[0].charModes["人物5"] === "batch",
      W2.distillCalls[0]);
  }

  /* ── 场景 3：未完成会话同步 manualFine，读回验真能识破内存/配额失配 ── */
  {
    const W = makeWorld();
    const pkg = W.PKG.createPackage(book);
    pkg.characters = chars.slice(0, 6);
    W.PKG.updatePackage(pkg);
    const sel = Object.fromEntries(chars.slice(0, 6).map(c => [c.name, true]));
    W.sb.localStorage.setItem(prepKey, JSON.stringify({
      fileName: book, textLen: text.length, step: 2, depth: "quick",
      discovered: chars.slice(0, 6), selected: sel, charModes: W.UI.defaultCharModes(chars.slice(0, 6)),
      manualFine: {}, plan: null, pkgId: pkg.id, ts: Date.now()
    }));
    W.sb.localStorage.setItem("nd_distill_sessions", JSON.stringify({
      [pkg.id]: {
        pkgId: pkg.id, fileName: book, chars: chars.slice(0, 6).map(c => c.name),
        charModes: W.UI.defaultCharModes(chars.slice(0, 6)), done: [], ts: Date.now()
      }
    }));

    await W.callCmd("distill_set_grade", { name: "人物4", grade: "full" });
    const sess = JSON.parse(W.sb.localStorage.getItem("nd_distill_sessions"))[pkg.id];
    t("3.1 未完成会话同步写入 manualFine",
      sess.charModes["人物4"] === "full" && !!(sess.manualFine && sess.manualFine["人物4"] === true),
      sess);

    /* 若内存读回显示被截回 batch（模拟失配），读回验真必须报错而非假报生效 */
    W.loadText(book, text);
    const origRead = W.UI.readGrade;
    W.UI.readGrade = () => ({ matched: true, rawMode: "full", effectiveMode: "batch", manualFine: false, planMode: "batch" });
    const badRes = await W.callCmd("distill_set_grade", { name: "人物4", grade: "full" });
    W.UI.readGrade = origRead;
    t("3.2 读回验真识破实际档位失配并返回错误（不假报生效）",
      !!(badRes && typeof badRes === "object" && typeof badRes.err === "string") ||
      (typeof badRes === "string" && badRes.includes("未生效")),
      badRes);
  }

  console.log(`test_commands_set_grade_quota: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.error("ERROR:", e && e.stack || e);
  process.exit(1);
});
