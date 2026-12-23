/* AIRP A1: buildMessages 请求装配结构化快照 lastAssembly
 * 覆盖: segments[] 来源路径/token、historyKeep/Drop 原因与成对裁剪保护、
 * worldbookDiagnostics[] 六类原因码、memoryRows[] 入选/淘汰原因/token、
 * 旧 stats 字段兼容。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const assert = require("assert");

function mkEnv(){
  const store = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    clear: () => { for (const k in store) delete store[k]; }
  };
  const ctx = { console, JSON, Math, Date, localStorage, setTimeout, Promise,
    setInterval: () => 0, clearInterval: () => {} };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  ["rp/lorebook.js", "rp/memory.js", "rp/prompt.js"].forEach(f => {
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  });
  return {
    ctx,
    P: vm.runInContext("RP_PROMPT", ctx),
    E: code => vm.runInContext(code, ctx)
  };
}

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log("ok -", name); }
  catch (e) { fail++; console.log("FAIL -", name, "\n     ", e.message); }
};

const CARD = { name: "林远", fields: { core_traits: "冷静" } };

/* ---------- 1. 3 世界书 + 超预算: 原因码/token/segments 来源路径 ---------- */
t("3 世界书: matched/disabled/budget-exceeded 原因码 + token 正确", () => {
  const env = mkEnv(), P = env.P;
  const wb = [
    { id: "w_match", name: "帮派", key: ["帮派"], content: "城里有三大帮派。", enabled: true },
    { id: "w_big", name: "长设定", key: ["帮派"], content: "长".repeat(300), enabled: true },
    { id: "w_off", name: "停用条目", key: ["帮派"], content: "不该出现", enabled: false }
  ];
  const b = P.buildMessages(CARD, {
    novel: "旧梦", worldbook: wb, relations: [],
    history: [{ role: "user", content: "说说帮派的事" }]
  }, { maxContext: 1024, response: 512 });

  const A = b.lastAssembly;
  assert(A, "返回带 lastAssembly");
  assert.strictEqual(A.version, 1);
  assert.strictEqual(P.lastAssembly, A, "RP_PROMPT.lastAssembly 与返回一致");
  assert.deepStrictEqual(A.budget && {
    maxCtx: A.budget.maxCtx, response: A.budget.response, priming: A.budget.priming
  }, { maxCtx: 1024, response: 512, priming: 200 }, "预算元信息");
  assert.strictEqual(typeof A.budget.sysTokens, "number");
  assert.strictEqual(typeof A.budget.histTokens, "number");

  const d = {};
  A.worldbookDiagnostics.forEach(x => { d[x.id] = x; });
  assert.strictEqual(d.w_match.reason, "matched");
  assert.strictEqual(d.w_match.selected, true);
  assert(d.w_match.tokens > 0, "matched tokens");
  assert(d.w_match.hits.includes("帮派"), "命中词记录: " + JSON.stringify(d.w_match.hits));
  assert.strictEqual(d.w_match.sourcePath, "lorebook#w_match");

  assert.strictEqual(d.w_off.reason, "disabled");
  assert.strictEqual(d.w_off.selected, false);
  assert(d.w_off.tokens > 0);

  assert.strictEqual(d.w_big.reason, "budget-exceeded");
  assert.strictEqual(d.w_big.selected, false);
  assert(d.w_big.tokens > 0, "budget-exceeded 带 token 估算");

  const segs = A.segments.filter(s => s.included);
  const loreSeg = segs.find(s => s.kind === "lore");
  assert(loreSeg, "lore 段在 segments 里");
  assert(loreSeg.sourcePath.indexOf("lorebook") >= 0, "lore 来源路径: " + loreSeg.sourcePath);
  assert(loreSeg.tokens > 0);
  assert(loreSeg.text.includes("城里有三大帮派"), "segments 保留原始正文");
  const droppedSeg = A.segments.find(s => s.included === false && s.kind === "lore");
  assert(!droppedSeg, "lore 未整段超预算 (单条超预算而非整段)");

  /* 旧 stats 字段兼容 */
  assert.strictEqual(typeof b.stats.maxCtx, "number");
  assert(Array.isArray(b.stats.loreHits) && b.stats.loreHits.includes("帮派"));
  assert(Array.isArray(b.stats.loreHitDetails));
  assert(b.stats.segTokens && typeof b.stats.segTokens.lore === "number");
  assert.strictEqual(typeof b.stats.histTokens, "number");
});

/* ---------- 2. 另外三类世界书原因码 ---------- */
t("条件未满足 / 主词未命中 / 辅词不符 原因码", () => {
  const env = mkEnv(), P = env.P;
  const wb = [
    { id: "w_cond", name: "条件条目", key: ["帮派"], content: "条件激活内容", condition: false },
    { id: "w_nop", name: "主词未中", key: ["不存在的词"], content: "不会触发" },
    { id: "w_sec", name: "辅词不符", key: ["帮派"], keysecondary: ["令牌"],
      selectiveLogic: 0, content: "需要令牌才出现" }
  ];
  const b = P.buildMessages(CARD, {
    novel: "旧梦", worldbook: wb, relations: [],
    history: [{ role: "user", content: "帮派最近如何" }]
  }, { maxContext: 2048 });
  const d = {};
  b.lastAssembly.worldbookDiagnostics.forEach(x => { d[x.id] = x; });
  assert.strictEqual(d.w_cond.reason, "condition-failed");
  assert.strictEqual(d.w_nop.reason, "no-primary-hit");
  assert.strictEqual(d.w_sec.reason, "secondary-failed");
  assert(d.w_sec.primaryHits.includes("帮派"));
  assert.strictEqual(d.w_sec.selected, false);
  assert(b.lastAssembly.worldbookDiagnostics.every(x => typeof x.tokens === "number"));
});

/* ---------- 3. 2 条记忆 + 预算淘汰: memoryRows 原因/token ---------- */
t("2 条记忆超预算: 新条目入选、旧条目淘汰并带原因/token", () => {
  const env = mkEnv(), P = env.P;
  env.E(`RP_MEM.save('r1','n1',{short:[
    {id:1,time:'昨天',fact:'甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥'},
    {id:2,time:'前天',fact:'一二三四五六七八九十百千万亿兆京垓秭穰沟涧正载'}
  ]})`);
  const b = P.buildMessages(CARD, {
    novel: "旧梦", worldbook: [], relations: [],
    history: [{ role: "user", content: "你好" }],
    memBudgeted: { runId: "r1", name: "n1" }
  }, { maxContext: 2048, memBudget: 100 });
  const rows = b.lastAssembly.memoryRows;
  assert.strictEqual(rows.length, 2, "2 条记忆各一行: " + JSON.stringify(rows));
  const r2 = rows.find(x => x.sourcePath === "memory#short:2");
  const r1 = rows.find(x => x.sourcePath === "memory#short:1");
  assert.strictEqual(r2.selected, true, "新条目入选");
  assert.strictEqual(r2.reason, "selected");
  assert(r2.tokens > 0);
  assert.strictEqual(r1.selected, false, "旧条目被预算淘汰");
  assert.strictEqual(r1.reason, "budget-exceeded");
  assert(r1.tokens > 0);
  assert(rows.every(x => x.text && x.sourcePath && typeof x.tokens === "number"));
  const memSeg = b.lastAssembly.segments.find(s => s.kind === "memory" && s.included);
  assert(memSeg && memSeg.sourcePath === "memory→memory" && memSeg.tokens > 0);
  assert(Array.isArray(b.stats.memHits), "旧 stats.memHits 保留");
});

/* ---------- 4. 历史成对裁剪保护 + historyKeep/Drop ---------- */
t("历史成对裁剪: 整对保留/整对丢弃，带原因与 token", () => {
  const env = mkEnv(), P = env.P;
  const hist = [
    { role: "user", content: "旧".repeat(700) },
    { role: "assistant", content: "旧答" },
    { role: "user", content: "新问一下" },
    { role: "assistant", content: "新答一下" }
  ];
  const b = P.buildMessages(CARD, {
    novel: "旧梦", worldbook: [], relations: [], history: hist
  }, { maxContext: 1024, response: 512 });
  const A = b.lastAssembly;
  assert.strictEqual(A.historyKeep.length, 2, "只保留最新一问一答");
  assert.strictEqual(JSON.stringify(A.historyKeep.map(x => x.index)), "[2,3]", "裁剪顺序: 保留最新一对");
  assert(A.historyKeep.every(x => x.reason === "pair-kept" && x.tokens > 0));
  assert.strictEqual(JSON.stringify(A.historyDrop.map(x => x.index)), "[0,1]", "丢弃旧一对按原序记录");
  assert(A.historyDrop.every(x => x.reason === "pair-over-budget" && x.tokens > 0));
  assert.strictEqual(A.historyDrop[1].pairProtected, true,
    "旧 assistant 单独能装下，但为成对保护随 user 一起丢弃");
  assert.strictEqual(b.stats.histKept, 2);
  assert.strictEqual(b.stats.histDropped, 2);
  const hSegs = A.segments.filter(s => s.kind === "history" && s.included);
  assert.strictEqual(JSON.stringify(hSegs.map(s => s.sourcePath)), JSON.stringify(["history#2", "history#3"]));
  /* 最终 messages 的 history 中不出现半截问答 */
  const histMsgs = b.messages.slice(1, -1);
  assert.strictEqual(JSON.stringify(histMsgs.map(m => m.role)), JSON.stringify(["user", "assistant"]));
});

console.log(`assembly snapshot: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
