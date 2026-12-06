/* 指定重蒸 guidance 进入账本内核回归 (审计发现 #1):
 * 精蒸默认走事实账本 (distill_ledger.js)。此前 guidance 只被旧全套链
 * distillOneFull 消费, 账本抽取/合成完全不读它, 于是「按字段+理由重蒸」
 * 在精蒸下是空操作。本测试断言 guidance 同时进入账本抽取与合成的 system
 * 提示, 且不传 guidance 时不注入 (不改变原有口径)。
 * 只用 Node vm, 零依赖 (沙盒搭法同 test_distill_ledger.js)。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function sandbox(extra) {
  const mem = new Map();
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
    key: i => Array.from(mem.keys())[i] || null,
    get length() { return mem.size; },
    clear: () => mem.clear()
  };
  const sb = { localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
    parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set };
  if (extra) Object.assign(sb, extra);
  const ctx = vm.createContext(sb);
  sb.window = sb; sb.globalThis = sb;
  return ctx;
}
const load = (ctx, files) => files.forEach(f => vm.runInContext(rp(f), ctx, { filename: f }));

const CH = { id: "ch001", stage: "early", title: "第一回",
  text: "林黛玉身量苗条，举止娴雅，众人皆叹其风姿。" };
const FACTS = [
  { char: "林黛玉", type: "appearance", statement: "林黛玉身量苗条举止娴雅", quote: "身量苗条，举止娴雅" }
];
const SYNTH = "## 林黛玉\n\n### 外在具象人设\n- **appearance_feature**: 身量苗条，举止娴雅 [ch001]\n";

/* 可编程 stub: 记录每次 system, 按提示词特征分流抽取/合成 */
function boot() {
  const systems = [];
  const stub = { chat: async (msgs) => {
    const sys = (msgs[0] && msgs[0].content) || "";
    systems.push(sys);
    if (sys.indexOf("事实抽取器") >= 0) return { content: JSON.stringify(FACTS) };
    if (sys.indexOf("档案合成器") >= 0) return { content: SYNTH };
    return { content: "{}" };
  } };
  const sb = sandbox({ DISTILL_LLM: stub });
  load(sb, ["distill_prompt_full.js", "distill_crossname.js", "distill_core.js", "distill_ledger.js"]);
  return { L: sb.DISTILL_LEDGER, systems };
}

(async function () {
  const G = "【重蒸要求】用户对上一版不满意，理由：性格太扁平。本次重点重做以下字段：core_traits，请特别针对这些字段逐项修正。";

  /* ── 1. 带 guidance: 抽取与合成 system 都必须带上 ───────────── */
  {
    const { L, systems } = boot();
    const fin = await L.distillNovelLedger([CH], ["林黛玉"], {
      aliasMap: {}, guidance: G, _skipCrossnameReview: true
    });
    const extractSys = systems.filter(s => s.indexOf("事实抽取器") >= 0);
    const synthSys = systems.filter(s => s.indexOf("档案合成器") >= 0);
    t("抽取至少调用一次", extractSys.length >= 1);
    t("合成至少调用一次", synthSys.length >= 1);
    t("抽取 system 含 guidance", extractSys.every(s => s.indexOf(G) >= 0));
    t("合成 system 含 guidance", synthSys.every(s => s.indexOf(G) >= 0));
    t("带 guidance 仍正常产出条目", !!fin["林黛玉"] && (fin["林黛玉"].ledgerFacts || []).length === 1);
  }

  /* ── 2. 不带 guidance: 不注入 (不改变原有口径) ────────────────── */
  {
    const { L, systems } = boot();
    await L.distillNovelLedger([CH], ["林黛玉"], {
      aliasMap: {}, _skipCrossnameReview: true
    });
    t("无 guidance 时不注入重蒸要求", systems.every(s => s.indexOf("【重蒸要求】") < 0));
  }

  /* ── 3. guidance 只追加在尾部, 不改抽取/合成主提示 ───────────── */
  {
    const { L, systems } = boot();
    await L.distillNovelLedger([CH], ["林黛玉"], {
      aliasMap: {}, guidance: "GUIDANCE_TAIL_MARK", _skipCrossnameReview: true
    });
    const extractSys = systems.find(s => s.indexOf("事实抽取器") >= 0) || "";
    t("guidance 位于抽取 system 末尾", extractSys.slice(-"GUIDANCE_TAIL_MARK".length) === "GUIDANCE_TAIL_MARK");
  }

  console.log(`test_distill_guidance_ledger: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR:", e && e.stack || e); process.exit(1); });
