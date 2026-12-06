/* 续蒸合成断点回归 (2026-12-07 用户实报): 到梗概阶段关掉 App, 续蒸时
 * 角色合成全部重跑 —— 账本阶段一 (抽取) 有 checkpoint、阶段二 (合成)
 * 没有, 每人 3 阶段合成调用全额重付, 观感就是「从头再来」。
 * 本测试: 第一轮跑完 → checkpoint 经 JSON 往返 (模拟真落盘) → 第二轮
 * 必须零抽取、零合成, 且 onCharacterDone 照常触发 (卡照常落)。
 * 事实变化时 (新增块带来新事实) 只重合成受影响的角色。
 * 修前红: 第二轮 synth > 0。 */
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

const ALIAS_MAP = { "黛玉": "林黛玉", "宝玉": "贾宝玉" };
const CHARS = ["林黛玉", "贾宝玉"];
const CH1 = { id: "ch001", stage: "early", title: "第一回",
  text: "林黛玉进贾府那日，黛玉身量苗条，举止娴雅。贾宝玉摔玉怒道：这破石头有什么稀罕！黛玉掩面而泣。" };
const CH2 = { id: "ch002", stage: "mid", title: "第二回",
  text: "贾宝玉与林黛玉在园中对诗，宝玉赞黛玉诗才，黛玉含笑不语。" };
const CH3 = { id: "ch003", stage: "mid", title: "第三回",
  text: "林黛玉葬花吟诗，黛玉泪洒花冢，感叹青春易逝。" };
const FACTS = {
  ch001: [
    { char: "林黛玉", type: "appearance", statement: "林黛玉身量苗条举止娴雅", quote: "黛玉身量苗条，举止娴雅" },
    { char: "林黛玉", type: "emotion", statement: "林黛玉掩面而泣", quote: "黛玉掩面而泣" },
    { char: "贾宝玉", type: "speech", statement: "贾宝玉说这破石头没什么稀罕", quote: "这破石头有什么稀罕" }
  ],
  ch002: [
    { char: "贾宝玉", type: "trait", statement: "贾宝玉赞赏林黛玉的诗才", quote: "宝玉赞黛玉诗才" }
  ],
  ch003: [
    { char: "林黛玉", type: "behavior", statement: "林黛玉葬花吟诗感叹青春易逝", quote: "黛玉泪洒花冢，感叹青春易逝" }
  ]
};
const SYNTH_DAIYU = "## 林黛玉\n\n### 基础身份定位\n- **core_identity**: 贾府表小姐 [ch001]\n\n### 外在具象人设\n- **appearance_feature**: 身量苗条，举止娴雅 [ch001]\n";
const SYNTH_BAOYU = "## 贾宝玉\n\n### 核心精神内核\n- **core_traits**: 重情，痴顽 [ch001]\n";

function makeStub(counter) {
  return { chat: async (msgs) => {
    const sys = (msgs[0] && msgs[0].content) || "";
    const user = (msgs[1] && msgs[1].content) || "";
    if (sys.indexOf("事实抽取器") >= 0) {
      counter.extract++;
      const req = JSON.parse(user);
      return { content: JSON.stringify(FACTS[req.chunk_id] || []) };
    }
    if (sys.indexOf("串名复核员") >= 0) { counter.judge++; return { content: "{}" }; }
    if (sys.indexOf("档案合成器") >= 0) {
      counter.synth++;
      return { content: user.indexOf("事实包: 林黛玉") >= 0 ? SYNTH_DAIYU : SYNTH_BAOYU };
    }
    return { content: "{}" };
  } };
}
function boot(counter) {
  const sb = sandbox({ DISTILL_LLM: makeStub(counter) });
  load(sb, ["distill_prompt_full.js", "distill_crossname.js", "distill_core.js", "distill_ledger.js"]);
  return sb;
}

(async function () {
  /* ── 1. 续蒸: 零抽取 + 零合成 ─────────────────────────── */
  {
    const counter = { extract: 0, judge: 0, synth: 0 };
    const sb = boot(counter);
    const cp = {};
    const done1 = [];
    await sb.DISTILL_LEDGER.distillNovelLedger([CH1, CH2], CHARS, {
      aliasMap: ALIAS_MAP, checkpoint: cp,
      onCharacterDone: (ch) => done1.push(ch)
    });
    t("第一轮: 有抽取有合成", counter.extract > 0 && counter.synth > 0);
    t("第一轮: 两人都落卡回调", done1.length === 2);

    /* checkpoint 经 JSON 往返 = 模拟落盘后重开 App 读回 */
    const cpBack = JSON.parse(JSON.stringify(cp));
    const e0 = counter.extract, s0 = counter.synth;
    const done2 = [];
    const fin2 = await sb.DISTILL_LEDGER.distillNovelLedger([CH1, CH2], CHARS, {
      aliasMap: ALIAS_MAP, checkpoint: cpBack,
      onCharacterDone: (ch) => done2.push(ch)
    });
    t("续蒸: 零抽取调用", counter.extract === e0);
    t("续蒸: 零合成调用 (合成有断点)", counter.synth === s0);
    t("续蒸: 两人照常触发落卡回调", done2.length === 2);
    t("续蒸: 成品字段与首轮一致", fin2["林黛玉"] && fin2["林黛玉"].fields.core_identity === "贾府表小姐 [ch001]" &&
      fin2["贾宝玉"] && fin2["贾宝玉"].fields.core_traits === "重情，痴顽 [ch001]");
    t("续蒸: 事实仍挂在成品上", fin2["林黛玉"].ledgerFacts.length === 2 && fin2["贾宝玉"].ledgerFacts.length === 2);

    /* ── 2. 新块带来新事实: 只重合成受影响的人 ──────────── */
    const e1 = counter.extract, s1 = counter.synth;
    await sb.DISTILL_LEDGER.distillNovelLedger([CH1, CH2, CH3], CHARS, {
      aliasMap: ALIAS_MAP, checkpoint: cpBack
    });
    t("增量: 新块被抽取一次", counter.extract === e1 + 1);
    /* 黛玉的事实横跨 early (ch001) + mid (ch003 新增) 两阶段 → 重合成 2 次调用;
     * 宝玉事实没变 → 0 次。这正是「只重合成受影响的人」的口径。 */
    t("增量: 只重合成黛玉一人 (early+mid 两阶段)", counter.synth === s1 + 2);
  }

  console.log(`test_distill_resume_synth: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
