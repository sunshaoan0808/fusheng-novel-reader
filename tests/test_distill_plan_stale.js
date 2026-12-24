/* P1-2 回归测试：返回改档不被旧 S.plan 吞档。
 * 覆盖：
 * 1. 点 #d_backplan 清 S.plan 并立刻落盘 step:2 / plan:null，随后改档 savePrep 与刷新恢复不再回旧 step 3；
 * 2. 二次 onGenPlan 等待 LLM 期间：清旧 S.plan，界面显示「正在生成计划书...」、不渲染可点的 #d_confirm；
 * 3. 若旧 S.plan 残留或 onGenPlan 期间/改档后开跑，onStartDistill 按最新配额/档位跑，不被旧 plan.modes 吞掉；
 * 4. 迟到的旧 onGenPlan 响应不覆盖返回后的状态或新一轮计划。 */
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

  /* 动态解析 view.innerHTML 里出现的按钮 id，wire() 后可真实触发 click */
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
  let chatHandler = async () => ({ content: '{"reasons":{}}' });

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
    DISTILL_CHUNK: {
      chunkNovel: txt => [{ id: "c1", title: "第一章", stage: "early", text: String(txt || "") }]
    },
    DISTILL_LLM: {
      cfg: () => ({ key: "k-test", baseUrl: "https://example.invalid/v1", model: "m-test" }),
      chat: (...a) => chatHandler(...a),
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
  vm.runInContext(rp("distill_package.js"), ctx, { filename: "distill_package.js" });
  vm.runInContext(rp("distill_ui.js"), ctx, { filename: "distill_ui.js" });
  return {
    sb, mem, UI: sb.DISTILL_UI, PKG: sb.DISTILL_PACKAGE,
    view, distillCalls, toasts,
    getBtn: id => btnEls.get(id) || null,
    setChat: fn => { chatHandler = fn; },
    loadText: (title, text) => {
      sb.__PENDING_UPLOAD__ = { title, text };
      sb.DISTILL_UI.show();
    }
  };
}

function seedPrepStep2(W, book, text, chars) {
  const pkg = W.PKG.createPackage(book);
  pkg.characters = chars;
  W.PKG.updatePackage(pkg);
  const sel = Object.fromEntries(chars.map(c => [c.name, true]));
  const prepKey = "nd_distill_prep_" + pickHash(book);
  W.sb.localStorage.setItem(prepKey, JSON.stringify({
    fileName: book, textLen: text.length, step: 2, depth: "quick",
    discovered: chars, selected: sel, charModes: W.UI.defaultCharModes(chars),
    manualFine: {}, plan: null, pkgId: pkg.id, ts: Date.now()
  }));
  W.loadText(book, text);
  return { pkg, prepKey };
}

(async function main() {
  const chars = [
    { name: "角色1", aliases: [], importance: 10, count: 50 },
    { name: "角色2", aliases: [], importance: 9, count: 40 },
    { name: "角色3", aliases: [], importance: 8, count: 30 },
    { name: "角色4", aliases: [], importance: 6, count: 20 },
    { name: "角色5", aliases: [], importance: 4, count: 10 }
  ];
  const book = "返回改档书";
  const text = "返回改档测试正文".repeat(20);

  /* ── 场景 1：d_backplan 清 S.plan，改档后落盘保持 step:2，刷新不回旧计划 ── */
  {
    const W = makeWorld();
    const { prepKey } = seedPrepStep2(W, book, text, chars);

    /* 首次生成计划（此时 角色4=batch） */
    const btnPlan1 = W.getBtn("d_plan");
    t("1.1 step 2 存在 #d_plan 按钮", !!btnPlan1);
    btnPlan1._fire("click");
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));
    t("1.2 首次生成计划书渲染 #d_confirm 与 #d_backplan",
      !!W.getBtn("d_confirm") && !!W.getBtn("d_backplan") && W.view.innerHTML.includes("角色4"));

    /* 点返回修改 */
    W.getBtn("d_backplan")._fire("click");
    const prepAfterBack = JSON.parse(W.sb.localStorage.getItem(prepKey));
    t("1.3 点 #d_backplan 后落盘 step 回到 2 且 plan 为 null",
      prepAfterBack.step === 2 && prepAfterBack.plan === null,
      { step: prepAfterBack.step, hasPlan: !!prepAfterBack.plan });

    /* 在 step 2 把 角色4 改为精蒸 */
    W.UI.setCharMode("角色4", "full");
    const prepAfterEdit = JSON.parse(W.sb.localStorage.getItem(prepKey));
    t("1.4 改档后 savePrep 不写回旧 step:3 / 旧 plan",
      prepAfterEdit.step === 2 && prepAfterEdit.plan === null &&
      prepAfterEdit.charModes["角色4"] === "full" && prepAfterEdit.manualFine["角色4"] === true,
      { step: prepAfterEdit.step, hasPlan: !!prepAfterEdit.plan, m4: prepAfterEdit.charModes["角色4"] });

    /* 模拟刷新（新 vm 共享 localStorage）并重新载入同书 */
    const W2 = makeWorld({ mem: W.mem });
    W2.loadText(book, text);
    t("1.5 刷新恢复落在 step 2 选角页，不回旧计划页",
      !!W2.getBtn("d_plan") && !W2.getBtn("d_confirm"),
      { hasPlanBtn: !!W2.getBtn("d_plan"), hasConfirmBtn: !!W2.getBtn("d_confirm") });
  }

  /* ── 场景 2：二次 onGenPlan 等待 LLM 期间不渲染旧计划/#d_confirm；开跑不取旧 modes ── */
  {
    const W = makeWorld();
    seedPrepStep2(W, book, text, chars);

    /* 首次生成计划（角色4=batch） */
    W.getBtn("d_plan")._fire("click");
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));
    t("2.1 首次计划书 角色4 为粗蒸", /<b>角色4<\/b>[\s\S]{0,220}粗蒸/.test(W.view.innerHTML));

    /* 返回并改 角色4 为 full */
    W.getBtn("d_backplan")._fire("click");
    W.UI.setCharMode("角色4", "full");

    /* 挂起第二次 onGenPlan 的 LLM 调用 */
    let resolveChat2 = null;
    W.setChat(() => new Promise(res => { resolveChat2 = res; }));
    W.getBtn("d_plan")._fire("click");

    t("2.2 二次 onGenPlan 等待 LLM 期间显示正在生成计划书且无 #d_confirm",
      W.view.innerHTML.includes("正在生成计划书") && !W.getBtn("d_confirm"),
      { html: W.view.innerHTML.slice(0, 120) });

    /* 放行第二次 LLM 返回 */
    resolveChat2({ content: '{"reasons":{"角色4":"手动精蒸"}}' });
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));
    t("2.3 二次计划书落地后 角色4 显示精蒸且可点 #d_confirm",
      !!W.getBtn("d_confirm") && /<b>角色4<\/b>[\s\S]{0,220}精蒸/.test(W.view.innerHTML));

    /* 确认开跑 */
    const startP = W.UI.startDistill();
    await startP;
    t("2.4 开跑传给 distillNovel 的 charModes.角色4 === 'full'（不被旧计划吞档）",
      W.distillCalls.length === 1 && W.distillCalls[0].charModes["角色4"] === "full",
      W.distillCalls[0]);
  }

  /* ── 场景 3：即使旧 S.plan 存在时直接改档并开跑 / 并发 onGenPlan，也不被旧计划覆盖 ── */
  {
    const W = makeWorld();
    seedPrepStep2(W, book, text, chars);

    /* 首次生成计划（角色4=batch） */
    W.getBtn("d_plan")._fire("click");
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));

    /* 不点 d_backplan 直接改 角色4=full 并触发 qaAnswer('confirm','yes') 重走 onGenPlan（LLM 挂起） */
    W.UI.setCharMode("角色4", "full");
    let resolveLate = null;
    W.setChat(() => new Promise(res => { resolveLate = res; }));
    W.UI.qaAnswer("confirm", "yes");

    t("3.1 带旧 S.plan 直接重进 onGenPlan 时立即清旧计划、禁用 #d_confirm",
      W.view.innerHTML.includes("正在生成计划书") && !W.getBtn("d_confirm"));

    /* 等待期间直接调 startDistill：应按新档位开跑，且之后迟到的 onGenPlan 返回不覆盖界面 */
    await W.UI.startDistill();
    t("3.2 onGenPlan 期间开跑取最新 charModes（角色4=full）",
      W.distillCalls.length === 1 && W.distillCalls[0].charModes["角色4"] === "full",
      W.distillCalls[0]);

    resolveLate({ content: '{"reasons":{"角色4":"迟到响应"}}' });
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));
    t("3.3 迟到的旧 onGenPlan 响应不把界面覆盖回计划书",
      !W.getBtn("d_confirm"));
  }

  console.log(`test_distill_plan_stale: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.error("ERROR:", e && e.stack || e);
  process.exit(1);
});
