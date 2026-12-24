/* P1-1 回归测试：导入剧本包回填 meta.distillModes（与 manualFine），
 * 粗蒸徽标不丢失、单人精蒸补蒸不被误锁死，同时拒绝非法角色名/档位值（F-I2/F-P2）。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");

let pass = 0, fail = 0;
const t = (name, cond, detail) => {
  if (cond) pass++;
  else { fail++; console.log("FAIL:", name, detail !== undefined ? detail : ""); }
};

function makeWorld() {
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
    return {
      id: id || "", innerHTML: "", textContent: "", value: "", style: {},
      disabled: false, checked: false, dataset: {},
      firstElementChild: { style: {} },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
      hasAttribute: k => attrs.has(k),
      addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
      classList: { add(){}, remove(){}, toggle(){}, contains: () => false },
      querySelectorAll: () => [], querySelector: () => null, closest: () => null
    };
  }
  const view = mkEl("view");
  const dFile = mkEl("d_file");
  els.set("view", view);
  els.set("d_file", dFile);

  const docListeners = {};
  const toasts = [];
  const distillCalls = [];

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
    readFileLimited: async (file) => file.text,
    DISTILL_CHUNK: {
      chunkNovel: txt => [{ id: "c1", title: "第一章", stage: "early", text: String(txt || "") }]
    },
    DISTILL_LLM: {
      cfg: () => ({ key: "k-test", baseUrl: "https://example.invalid/v1", model: "m-test" }),
      chat: async () => ({ content: '{"reasons":{}}' }),
      resetStats: () => {}, resetRun: () => {}, setNoticeHook: () => {},
      fmtStageStats: () => "", fmtStats: () => "", getStats: () => ({ tokensIn: 0, tokensOut: 0 })
    },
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
          const entry = {
            fields: {
              core_identity: ch + "精蒸补蒸卡(" + m + ")",
              core_traits: ch + "性格",
              speech_style: ch + "口吻"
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
      addEventListener: (ev, fn) => { (docListeners[ev] = docListeners[ev] || []).push(fn); },
      createElement: () => mkEl()
    }
  };
  sb.window = sb; sb.globalThis = sb;
  const ctx = vm.createContext(sb);
  vm.runInContext(rp("distill_package.js"), ctx, { filename: "distill_package.js" });
  vm.runInContext(rp("distill_ui.js"), ctx, { filename: "distill_ui.js" });
  return {
    sb, UI: sb.DISTILL_UI, PKG: sb.DISTILL_PACKAGE,
    view, toasts, distillCalls,
    triggerImport: async (jsonText) => {
      const ev = { target: { id: "d_import_pkg_home", files: [{ text: jsonText }], value: "pkg.json" } };
      (docListeners.change || []).forEach(fn => fn(ev));
      await new Promise(r => setImmediate(r));
      await new Promise(r => setImmediate(r));
    },
    loadText: (title, text) => {
      sb.__PENDING_UPLOAD__ = { title, text: text || "测试正文内容" };
      sb.DISTILL_UI.show();
    }
  };
}

(async function main() {
  const W = makeWorld();
  const { UI, PKG, view, distillCalls } = W;

  /* 1. 构造含 full/batch/skeleton 三档角色的剧本包并导出 */
  const orig = PKG.createPackage("导入档位书");
  orig.characters = [
    { name: "主角甲", aliases: [], importance: 10, count: 80, tier: "lead" },
    { name: "配角乙", aliases: [], importance: 5, count: 25, tier: "lead" },
    { name: "骨架丙", aliases: [], importance: 2, count: 3, tier: "supporting" }
  ];
  orig.distillModes = { "主角甲": "full", "配角乙": "batch", "骨架丙": "skeleton" };
  orig.manualFine = { "主角甲": true };
  PKG.updatePackage(orig);
  PKG.saveCharacterCard(orig.id, "主角甲", { name: "主角甲", description: "精蒸卡", _distill: { core_identity: "精蒸卡" } });
  PKG.saveCharacterCard(orig.id, "配角乙", { name: "配角乙", description: "粗蒸卡", _distill: { core_identity: "粗蒸卡" } });

  const exported = PKG.exportPackage(orig.id);
  /* 注入非法键与非法值，验证导入清洗与原型安全（JSON.parse 保留 __proto__ 自有键） */
  const rawJson = JSON.stringify(exported).replace(
    '"骨架丙":"skeleton"',
    '"骨架丙":"skeleton","__proto__":"batch","bad/name":"batch","脏值":"weird"'
  );

  await W.triggerImport(rawJson);

  const list = PKG.listPackages();
  const importedMeta = list.find(x => x.id !== orig.id && x.novel === "导入档位书(导入)");
  t("1.1 导入成功新建剧本包", !!importedMeta);
  const imp = importedMeta ? PKG.getPackage(importedMeta.id) : null;

  t("1.2 导入回填 distillModes：粗蒸角色保持 batch",
    !!imp && UI.getPkgCharMode(imp, "配角乙") === "batch", imp && imp.distillModes);
  t("1.3 导入回填 distillModes：精蒸与骨架档位保持准确",
    !!imp && UI.getPkgCharMode(imp, "主角甲") === "full" && UI.getPkgCharMode(imp, "骨架丙") === "skeleton",
    imp && imp.distillModes);
  t("1.4 导入清洗拒绝非法角色名与非法档位值且无原型污染",
    !!imp && imp.distillModes &&
    !Object.prototype.hasOwnProperty.call(imp.distillModes, "__proto__") &&
    !("bad/name" in imp.distillModes) &&
    !("脏值" in imp.distillModes) &&
    ({}.polluted === undefined),
    imp && imp.distillModes);
  t("1.5 导入回填 manualFine",
    !!imp && UI.isPkgManualFine(imp, "主角甲") === true);

  /* 2. 包详情渲染粗蒸徽标 + 补蒸按钮 */
  if (imp) {
    UI.openPackage(imp.id);
    const html = view.innerHTML;
    t("1.6 导入包详情保留粗蒸徽标（dm-badge）", html.includes("dm-badge") && html.includes("粗蒸"));
    t("1.7 导入包详情为粗蒸角色配角乙暴露补蒸按钮",
      html.includes('data-dact="upgradeChar"') && html.includes('data-dname="配角乙"'));

    /* 3. 补蒸不再被误判为「已经是精蒸档了，不用补蒸」而锁死 */
    W.loadText("导入档位书(导入)", "导入档位书原文内容，配角乙出场。");
    const upRes = await UI.startUpgrade(imp.id, "配角乙");
    t("1.8 导入后的粗蒸角色可成功发起补蒸（不锁死）",
      !!(upRes && upRes.ok) && distillCalls.length === 1 &&
      distillCalls[0].chars[0] === "配角乙" &&
      distillCalls[0].charModes && distillCalls[0].charModes["配角乙"] === "full",
      upRes);
    const afterImp = PKG.getPackage(imp.id);
    t("1.9 补蒸完成后档位升为 full 且留底旧粗蒸卡",
      UI.getPkgCharMode(afterImp, "配角乙") === "full" &&
      !!(PKG.getData(imp.id, "char_backups") || {})["配角乙"]);
  }

  console.log(`test_distill_import_modes: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.error("ERROR:", e && e.stack || e);
  process.exit(1);
});
