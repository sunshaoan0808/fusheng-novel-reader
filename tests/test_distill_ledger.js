/* 事实账本蒸馏内核试点回归 (2026-12-03):
 * 覆盖: 抽取解析与别名归一 / 引文不中丢弃 (rejected_noevidence) /
 * 串名事实送裁判 cross 丢弃 (rejected_crossname) / 裁判 ok 放行与裁判
 * 抛错 fail-open / 去重 (相等+长句包含) / 同时序矛盾窄口径只标记 /
 * 非法类型与名单外角色拒收 / 抽取解析失败重试一次、再失败跳块不阻塞 /
 * 合成缺料留空与 final 结构对齐 / checkpoint 恢复不重复抽取 /
 * kernel 路由 (默认账本/chain 回旧链/不在场回落旧链 + 分级路由) /
 * 类型表完整性。
 * 只用 Node vm, 零依赖 (沙盒搭法同 test_distill_crossname_review.js)。 */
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

const FACTS_CH1 = [
  { char: "黛玉", type: "appearance", statement: "林黛玉身量苗条举止娴雅", quote: "黛玉身量苗条，举止娴雅" },
  { char: "林黛玉", type: "appearance", statement: "林黛玉身量苗条举止娴雅，体态轻盈", quote: "黛玉身量苗条，举止娴雅" },
  { char: "林黛玉", type: "identity", statement: "林黛玉是贾府表小姐", quote: "林黛玉进贾府那日" },
  { char: "林黛玉", type: "behavior", statement: "贾宝玉摔玉发怒", quote: "贾宝玉摔玉怒道：这破石头有什么稀罕" },
  { char: "贾宝玉", type: "speech", statement: "贾宝玉说这破石头没什么稀罕", quote: "这破石头有什么稀罕" },
  { char: "林黛玉", type: "emotion", statement: "林黛玉掩面而泣", quote: "黛玉掩面而泣" },
  { char: "林黛玉", type: "identity", statement: "林黛玉是林如海之女", quote: "林黛玉是巡盐御史林如海的女儿" },
  { char: "林黛玉", type: "cooking", statement: "林黛玉会做饭", quote: "黛玉掩面而泣" },
  { char: "王熙凤", type: "identity", statement: "王熙凤是贾府管家", quote: "林黛玉进贾府那日" }
];
const FACTS_CH2 = [
  { char: "贾宝玉", type: "trait", statement: "贾宝玉赞赏林黛玉的诗才", quote: "宝玉赞黛玉诗才" }
];
const SYNTH_DAIYU = "## 林黛玉\n\n### 基础身份定位\n- **core_identity**: 贾府表小姐 [ch001]\n\n### 外在具象人设\n- **appearance_feature**: 身量苗条，举止娴雅 [ch001]\n";
const SYNTH_BAOYU = "## 贾宝玉\n\n### 核心精神内核\n- **core_traits**: 重情，痴顽 [ch001]\n";

/* 可编程 stub: handlers.extract/judge/synth/fullMd/batch 均为函数 */
function makeStub(handlers, counter) {
  return { chat: async (msgs) => {
    const sys = (msgs[0] && msgs[0].content) || "";
    const user = (msgs[1] && msgs[1].content) || "";
    if (counter) counter.total++;
    if (sys.indexOf("事实抽取器") >= 0) { if (counter) counter.extract++; return { content: handlers.extract(user) }; }
    if (sys.indexOf("串名复核员") >= 0) { if (counter) counter.judge++; return { content: handlers.judge(user) }; }
    if (sys.indexOf("档案合成器") >= 0) { if (counter) counter.synth++; return { content: handlers.synth(user) }; }
    if (sys.indexOf("给定人物列表") >= 0) { if (counter) counter.batch++; return { content: handlers.batch ? handlers.batch(user) : "{}" }; }
    if (sys.indexOf("人物档案蒸馏提示词") >= 0) { if (counter) counter.full++; return { content: handlers.fullMd ? handlers.fullMd(user) : "" }; }
    return { content: "{}" };
  } };
}
function stdHandlers(over) {
  const h = {
    extract: (user) => {
      const req = JSON.parse(user);
      if (req.chunk_id === "ch001") return JSON.stringify(FACTS_CH1);
      if (req.chunk_id === "ch002") return JSON.stringify(FACTS_CH2);
      return "[]";
    },
    judge: (user) => {
      const p = JSON.parse(user);
      const out = {};
      (p.fields || []).forEach(f => { out[f.field] = "cross"; });
      return JSON.stringify(out);
    },
    synth: (user) => user.indexOf("事实包: 林黛玉") >= 0 ? SYNTH_DAIYU : SYNTH_BAOYU,
    fullMd: () => "## 林黛玉\n\n### 基础身份定位\n- **core_identity**: 贾府表小姐 [ch001]\n",
    batch: () => JSON.stringify({ characters: { "林黛玉": { core_identity: "贾府表小姐" }, "贾宝玉": { core_identity: "贾府公子" } } })
  };
  return Object.assign(h, over || {});
}
function bootLedger(handlers, counter, extraFiles) {
  const sb = sandbox({ DISTILL_LLM: makeStub(handlers, counter) });
  load(sb, ["distill_prompt_full.js", "distill_crossname.js", "distill_core.js"].concat(extraFiles || ["distill_ledger.js"]));
  return sb;
}

(async function () {
  /* ── 0. 类型表完整性 ─────────────────────────────────────────── */
  {
    const sb = bootLedger(stdHandlers());
    const L = sb.DISTILL_LEDGER;
    t("类型表 12-16 类", L.FACT_TYPES.length >= 12 && L.FACT_TYPES.length <= 16);
    const ids = L.FACT_TYPES.map(x => x.id);
    t("类型 id 不重复", new Set(ids).size === ids.length);
    const covered = new Set();
    L.FACT_TYPES.forEach(x => x.fields.forEach(f => covered.add(f)));
    const auto = new Set(["description_count", "dialogue_count", "thought_count", "chunk_count", "evidence_source", "contradiction_note"]);
    const missing = sb.DISTILL_CORE.PROFILE_FIELDS.filter(f => !covered.has(f) && !auto.has(f));
    t("95 字段除自动/派生外全被类型覆盖", missing.length === 0);
    if (missing.length) console.log("  未覆盖:", missing.join(","));
  }

  /* ── 1. 纯函数: 解析/归一/判重/判反 ──────────────────────────── */
  {
    const sb = bootLedger(stdHandlers());
    const L = sb.DISTILL_LEDGER;
    const arr = L._parseFactArray("```json\n[{\"char\":\"林黛玉\"}]\n```");
    t("解析: 代码块包裹的 JSON 数组可解析", Array.isArray(arr) && arr.length === 1);
    t("解析: 垃圾输出返回 null", L._parseFactArray("这不是JSON") === null);
    t("判重: 归一化相等", L._isDuplicate("林黛玉 身量苗条。", "林黛玉身量苗条") === true);
    t("判重: 长句包含", L._isDuplicate("林黛玉身量苗条举止娴雅", "林黛玉身量苗条举止娴雅，体态轻盈") === true);
    t("判重: 短句不做包含判同", L._isDuplicate("黛玉泣", "黛玉掩面而泣") === false);
    t("判反: 完全同题反义命中", L._isNegationPair("贾宝玉喜欢读书", "贾宝玉不喜欢读书") === true);
    t("判反: 全等不算矛盾", L._isNegationPair("贾宝玉喜欢读书", "贾宝玉喜欢读书") === false);
    t("判反: 不同题不算矛盾", L._isNegationPair("贾宝玉喜欢读书", "贾宝玉不喜欢写字") === false);
    const ai = sb.DISTILL_CORE.buildAliasIndex(ALIAS_MAP);
    t("归一: 别名归本名", L._resolveChar("黛玉", CHARS, ALIAS_MAP, ai) === "林黛玉");
    t("归一: 名单外返回 null", L._resolveChar("王熙凤", CHARS, ALIAS_MAP, ai) === null);
  }

  /* ── 2. 端到端: 守卫全家桶 ───────────────────────────────────── */
  {
    const counter = { total: 0, extract: 0, judge: 0, synth: 0 };
    const sb = bootLedger(stdHandlers(), counter);
    const fin = await sb.DISTILL_LEDGER.distillNovelLedger([CH1, CH2], CHARS, { aliasMap: ALIAS_MAP });
    const daiyu = fin["林黛玉"], baoyu = fin["贾宝玉"];
    t("端到端: 两人都有成品", !!daiyu && !!baoyu);
    t("端到端: 黛玉入账 3 条 (别名归一+去重+串名/无据/非法已剔)", daiyu && daiyu.ledgerFacts.length === 3);
    t("端到端: 宝玉入账 2 条", baoyu && baoyu.ledgerFacts.length === 2);
    const st = fin.ledgerAudit.stats;
    t("审计: rejected_noevidence=1", st.rejected_noevidence === 1);
    t("审计: rejected_crossname=1", st.rejected_crossname === 1);
    t("审计: rejected_dup=1", st.rejected_dup === 1);
    t("审计: rejected_invalid_type=1", st.rejected_invalid_type === 1);
    t("审计: rejected_invalid_char=1", st.rejected_invalid_char === 1);
    t("审计: booked=5", st.booked === 5);
    t("审计: 裁判只为串名嫌疑调用 1 次", counter.judge === 1);
    t("合成: core_identity 落顶层", daiyu && daiyu.fields.core_identity === "贾府表小姐 [ch001]");
    t("合成: 缺料字段留空 (soul_goal)", daiyu && daiyu.fields.soul_goal === "");
    t("合成: evidence_source 由块号填充", daiyu && daiyu.fields.evidence_source.indexOf("ch001") >= 0);
    t("合成: chunk_count 为原文统计", daiyu && /^\d+$/.test(daiyu.fields.chunk_count) && +daiyu.fields.chunk_count >= 1);
    t("结构: 条目形状与旧链对齐 (fields/chunks/details/gateFailures)",
      daiyu && typeof daiyu.fields === "object" && typeof daiyu.chunks === "number" &&
      Array.isArray(daiyu.details) && Array.isArray(daiyu.gateFailures));
    t("结构: ledgerFacts 不可枚举 (不污染序列化)", Object.keys(daiyu).indexOf("ledgerFacts") < 0 &&
      JSON.stringify(daiyu).indexOf("ledgerFacts") < 0);
    t("结构: 宝玉 core_traits 合成落位", baoyu && baoyu.fields.core_traits.indexOf("重情") >= 0);
    t("时序: seq 按块序递增", daiyu.ledgerFacts.every((f, i, a) => i === 0 || a[i - 1].seq <= f.seq));
  }

  /* ── 3. 裁判 ok 放行 / 裁判抛错 fail-open ────────────────────── */
  {
    const sb = bootLedger(stdHandlers());
    const L = sb.DISTILL_LEDGER, C = sb.DISTILL_CORE;
    const ai = C.buildAliasIndex(ALIAS_MAP);
    async function bookWith(judgeImpl) {
      sb.DISTILL_LLM = { chat: async (msgs) => {
        if (((msgs[0] || {}).content || "").indexOf("串名复核员") >= 0) return judgeImpl();
        return { content: "{}" };
      } };
      const audit = { rejected: [], conflicts: [], stats: {} };
      const ledger = { "林黛玉": [], "贾宝玉": [] };
      const fact = { charId: "林黛玉", type: "behavior", statement: "贾宝玉摔玉发怒",
        quote: "贾宝玉摔玉怒道", chunkId: "ch001", stage: "early", seq: 0 };
      const ok = await L._bookFact(fact, { characters: CHARS, aliasMap: ALIAS_MAP, aliasIndex: ai,
        rosterNames: CHARS, ledger, audit, chunkText: CH1.text, signal: undefined });
      return { ok, audit, ledger };
    }
    const r1 = await bookWith(async () => ({ content: JSON.stringify({ fact: "ok" }) }));
    t("裁判 ok: 嫌疑事实放行入账", r1.ok === true && r1.ledger["林黛玉"].length === 1);
    const r2 = await bookWith(async () => { throw new Error("网关挂了"); });
    t("裁判抛错: fail-open 入账且标记未核", r2.ok === true && r2.ledger["林黛玉"][0].unverified === true &&
      r2.audit.stats.judgeUnverified === 1);
  }

  /* ── 4. 同时序矛盾: 只标记不拒收 ────────────────────────────── */
  {
    const sb = bootLedger(stdHandlers());
    const L = sb.DISTILL_LEDGER, C = sb.DISTILL_CORE;
    const ai = C.buildAliasIndex(ALIAS_MAP);
    const audit = { rejected: [], conflicts: [], stats: {} };
    const ledger = { "贾宝玉": [] };
    const text = "贾宝玉喜欢读书。贾宝玉不喜欢读书。";
    const ctx = { characters: CHARS, aliasMap: ALIAS_MAP, aliasIndex: ai, rosterNames: CHARS,
      ledger, audit, chunkText: text, signal: undefined };
    const f1 = { charId: "贾宝玉", type: "preference", statement: "贾宝玉喜欢读书", quote: "贾宝玉喜欢读书", chunkId: "chX", stage: "mid", seq: 0 };
    const f2 = { charId: "贾宝玉", type: "state", statement: "贾宝玉不喜欢读书", quote: "贾宝玉不喜欢读书", chunkId: "chX", stage: "mid", seq: 1 };
    /* 注: 两条 type 不同则不判矛盾; 这里先验同 type */
    f1.type = "state"; 
    const ok1 = await L._bookFact(f1, ctx);
    const ok2 = await L._bookFact(f2, ctx);
    t("矛盾: 两条都入账 (不拒收)", ok1 && ok2 && ledger["贾宝玉"].length === 2);
    t("矛盾: 两条都打 conflictFlag", ledger["贾宝玉"][0].conflictFlag === true && ledger["贾宝玉"][1].conflictFlag === true);
    t("矛盾: 审计 conflicts=1", audit.stats.conflicts === 1 && audit.conflicts.length === 1);
  }

  /* ── 5. 抽取解析失败: 重试一次; 再失败跳块不阻塞 ────────────── */
  {
    let calls = 0;
    const sb = bootLedger(stdHandlers({ extract: () => { calls++; return calls === 1 ? "垃圾输出" : JSON.stringify(FACTS_CH2); } }));
    const fin = await sb.DISTILL_LEDGER.distillNovelLedger([CH2], CHARS, { aliasMap: ALIAS_MAP });
    t("重试: 首次垃圾、二次成功入账", fin["贾宝玉"] && fin["贾宝玉"].ledgerFacts.length === 1 && calls === 2);
  }
  {
    const sb = bootLedger(stdHandlers({ extract: () => "永远垃圾" }));
    const fin = await sb.DISTILL_LEDGER.distillNovelLedger([CH1], CHARS, { aliasMap: ALIAS_MAP });
    t("跳块: 两次失败不抛错、整轮完成", !!fin);
    t("跳块: skippedChunks=1 且记 extract_failed", fin.ledgerAudit.stats.skippedChunks === 1 &&
      fin.ledgerAudit.rejected.some(r => r.kind === "extract_failed"));
    t("跳块: 无事实则无成品条目", !fin["林黛玉"]);
  }

  /* ── 6. checkpoint 恢复: 不重复抽取 ─────────────────────────── */
  {
    const counter = { total: 0, extract: 0, judge: 0, synth: 0 };
    const sb = bootLedger(stdHandlers(), counter);
    const cp = {};
    await sb.DISTILL_LEDGER.distillNovelLedger([CH1, CH2], CHARS, { aliasMap: ALIAS_MAP, checkpoint: cp });
    const extractAfterFirst = counter.extract;
    const fin2 = await sb.DISTILL_LEDGER.distillNovelLedger([CH1, CH2], CHARS, { aliasMap: ALIAS_MAP, checkpoint: cp });
    t("恢复: 第二轮零抽取调用", counter.extract === extractAfterFirst);
    t("恢复: 事实仍在账", fin2["林黛玉"] && fin2["林黛玉"].ledgerFacts.length === 3 &&
      fin2.ledgerAudit.stats.restored === 5);
  }

  /* ── 7. kernel 路由 (2026-12-04 转正口径): 默认与显式 ledger 走
   *    账本, 显式 chain 回旧全套链, 账本不在场回落旧链 ────────── */
  {
    const counter = { total: 0, extract: 0, judge: 0, synth: 0, full: 0 };
    const sb = bootLedger(stdHandlers(), counter);
    const fin = await sb.DISTILL_CORE.distillNovel([CH1], CHARS, { aliasMap: ALIAS_MAP, kernel: "ledger", appearanceMin: 1 });
    t("路由: kernel=ledger 走账本内核", !!fin.ledgerAudit && counter.extract >= 1);
    const fin2 = await sb.DISTILL_CORE.distillNovel([CH1], CHARS, { aliasMap: ALIAS_MAP, appearanceMin: 1 });
    t("路由: 无 kernel 默认走账本 (转正)", !!fin2.ledgerAudit && !!fin2["林黛玉"] &&
      Array.isArray((fin2["林黛玉"] || {}).ledgerFacts));
    const fullBefore = counter.full;
    const fin3 = await sb.DISTILL_CORE.distillNovel([CH1], CHARS, { aliasMap: ALIAS_MAP, kernel: "chain", appearanceMin: 1 });
    t("路由: kernel=chain 回旧全套链", !fin3.ledgerAudit && counter.full > fullBefore && !!fin3["林黛玉"]);
  }
  {
    /* 账本模块不在场: 显式 ledger 与默认都回落旧链不蒸没 */
    const sb = sandbox({ DISTILL_LLM: makeStub(stdHandlers()) });
    load(sb, ["distill_prompt_full.js", "distill_crossname.js", "distill_core.js"]);
    const fin = await sb.DISTILL_CORE.distillNovel([CH1], CHARS, { aliasMap: ALIAS_MAP, kernel: "ledger", appearanceMin: 1 });
    t("路由: 账本不在场 (显式 ledger) 回落旧全套链", !!fin["林黛玉"] && !fin.ledgerAudit);
    const fin2 = await sb.DISTILL_CORE.distillNovel([CH1], CHARS, { aliasMap: ALIAS_MAP, appearanceMin: 1 });
    t("路由: 账本不在场 (默认) 回落旧全套链", !!fin2["林黛玉"] && !fin2.ledgerAudit);
  }

  /* ── 7b. 分级路由: full 组默认账本 / batch 组原批量路径不动 /
   *     kernel=chain 时 full 组回旧链 ─────────────────────────── */
  {
    const counter = { total: 0, extract: 0, judge: 0, synth: 0, full: 0, batch: 0 };
    const sb = bootLedger(stdHandlers({ judge: () => JSON.stringify({}) }), counter);
    const fin = await sb.DISTILL_CORE.distillNovel([CH1], CHARS, {
      aliasMap: ALIAS_MAP, checkpoint: {}, concurrency: 1,
      charModes: { "贾宝玉": "batch" } });
    t("分级: 两人都在 final", !!fin["林黛玉"] && !!fin["贾宝玉"]);
    t("分级: 精蒸组走账本 (条目带 ledgerFacts)", Array.isArray((fin["林黛玉"] || {}).ledgerFacts));
    t("分级: 账本审计随合并保留", !!fin.ledgerAudit);
    t("分级: 粗蒸组走原批量 (无 ledgerFacts)", !!fin["贾宝玉"] && !fin["贾宝玉"].ledgerFacts &&
      (fin["贾宝玉"].fields || {}).core_identity === "贾府公子");
    t("分级: 旧全套链零调用, 抽取与批量各有调用", counter.full === 0 && counter.extract >= 1 && counter.batch >= 1);
    t("分级: 模式标记正确", !!fin.distillModes && fin.distillModes["林黛玉"] === "full" &&
      fin.distillModes["贾宝玉"] === "batch");
    /* 审计 #21: 粗蒸组的回退统计要随合并保留, 否则分级模式下看不见回退放大 */
    t("分级: 粗蒸组回退统计随合并保留", !!fin.fallbackStats && fin.fallbackStats.cap === 20 &&
      Object.keys(fin).indexOf("fallbackStats") < 0);
  }
  {
    const counter = { total: 0, extract: 0, judge: 0, synth: 0, full: 0, batch: 0 };
    const sb = bootLedger(stdHandlers(), counter);
    const fin = await sb.DISTILL_CORE.distillNovel([CH1], CHARS, {
      aliasMap: ALIAS_MAP, checkpoint: {}, concurrency: 1, kernel: "chain",
      charModes: { "贾宝玉": "batch" } });
    t("分级chain: 精蒸组回旧链 (无 ledgerFacts/ledgerAudit)", !!fin["林黛玉"] &&
      !fin["林黛玉"].ledgerFacts && !fin.ledgerAudit && counter.full >= 1 && counter.extract === 0);
    t("分级chain: 粗蒸组仍走批量", !!fin["贾宝玉"] &&
      (fin["贾宝玉"].fields || {}).core_identity === "贾府公子" && counter.batch >= 1);
  }

  /* ── 8. 截断抢救: 部分入账, 且守卫强度不降 (2026-12-04 复跑修复) ── */
  {
    const sb = bootLedger(stdHandlers());
    const L = sb.DISTILL_LEDGER;
    const full = JSON.stringify([FACTS_CH2[0], FACTS_CH2[0]]);
    const trunc = full.slice(0, full.length - 12); /* 砍掉尾元素后半截 */
    const sv = L._parseFactArray(trunc);
    t("抢救: 截断数组救回完整元素", Array.isArray(sv) && sv.length === 1 && sv[0].char === "贾宝玉");
    t("抢救: salvaged 标记立起", !!(sv && sv.salvaged));
    const okArr = L._parseFactArray(full);
    t("抢救: 完整数组走原路无 salvaged 标记", Array.isArray(okArr) && okArr.length === 2 && !okArr.salvaged);
    t("抢救: 拒答散文返回 null", L._parseFactArray("抱歉，我不能协助处理或抽取这段文本。") === null);
    t("抢救: 空串返回 null", L._parseFactArray("") === null);
    const resync = L._parseFactArray('[{"a": },{"b":2}]');
    t("抢救: 坏元素跳过、后续元素重新同步", Array.isArray(resync) && resync.length === 1 && resync[0].b === 2);
    const braceInStr = L._parseFactArray('[{"q":"}不是括号"},{"b":2},{"c":');
    t("抢救: 字符串内的 } 不误判元素闭合", Array.isArray(braceInStr) && braceInStr.length === 2);
  }
  {
    /* 截断输出里混一条伪造引文: 抢救入账后仍须被引文验真拒收 */
    const truncPayload =
      '[{"char":"林黛玉","type":"identity","statement":"林黛玉是贾府表小姐","quote":"林黛玉进贾府那日"},' +
      '{"char":"林黛玉","type":"identity","statement":"林黛玉是林如海之女","quote":"林黛玉是巡盐御史林如海的女儿"},' +
      '{"char":"林黛玉","type":"emotion","statement":"林黛玉掩面而泣时心想'; /* 尾元素截断 */
    const sb = bootLedger(stdHandlers({ extract: () => truncPayload }));
    const fin = await sb.DISTILL_LEDGER.distillNovelLedger([CH1], CHARS, { aliasMap: ALIAS_MAP });
    const st = fin.ledgerAudit.stats;
    t("抢救入账: 截断块不跳过 (skippedChunks=0)", st.skippedChunks === 0);
    t("抢救入账: salvagedChunks=1", st.salvagedChunks === 1);
    t("抢救入账: 真事实入账 (booked=1)", st.booked === 1 && fin["林黛玉"] && fin["林黛玉"].ledgerFacts.length === 1);
    t("抢救入账: 伪造引文仍被拒 (rejected_noevidence=1)", st.rejected_noevidence === 1);
  }

  /* ── 9. 分诊 v2 + 批量裁判 + 合成去重/并回 (2026-12-04 第三轮) ── */
  {
    const sb = bootLedger(stdHandlers());
    const L = sb.DISTILL_LEDGER, C = sb.DISTILL_CORE;
    const ai = C.buildAliasIndex(ALIAS_MAP);
    /* T1: 陈述有本人名 (deepseek 口径), 但引文无本人、有他人 -> 送裁 */
    const fT1 = { charId: "林黛玉", type: "behavior", statement: "林黛玉掷杯怒斥下人", quote: "宝玉掷杯怒道：再胡说便撵出去" };
    t("分诊v2 T1: 引文失锚命中他人", JSON.stringify(L._triageFact(fT1, CHARS, ai)) === JSON.stringify(["贾宝玉"]));
    /* 引文有本人 (别名亦算) -> 不送裁 */
    const fSelf = { charId: "林黛玉", type: "behavior", statement: "林黛玉掩面而泣", quote: "黛玉掩面而泣" };
    t("分诊v2: 引文有本人不送裁", L._triageFact(fSelf, CHARS, ai).length === 0);
    /* 引文无任何名单人名 -> 不送裁 (精度优先, 与宁漏勿滥一致) */
    const fNone = { charId: "林黛玉", type: "emotion", statement: "林黛玉心中悲伤", quote: "她将脸埋在孩子柔软的发顶" };
    t("分诊v2: 引文无人名不送裁", L._triageFact(fNone, CHARS, ai).length === 0);
    /* T2: 陈述+引文都无本人、他人只在陈述 -> 送裁 */
    const fT2 = { charId: "林黛玉", type: "relation", statement: "此人与贾宝玉自幼相识", quote: "两人自幼一处长大" };
    t("分诊v2 T2: 他人只在陈述亦命中", JSON.stringify(L._triageFact(fT2, CHARS, ai)) === JSON.stringify(["贾宝玉"]));
    /* T3: 同引文已被他人认领 (claims) -> 送裁, 与引文内容无关 */
    const claims = {}; claims[L._normQuoteKey("她将脸埋在孩子柔软的发顶")] = ["贾宝玉"];
    t("分诊v2 T3: 多头认领命中", JSON.stringify(L._triageFact(fNone, CHARS, ai, claims)) === JSON.stringify(["贾宝玉"]));
    t("分诊v2 T3: 本人认领不算多头", L._triageFact(fNone, CHARS, ai,
      (function(){ const c = {}; c[L._normQuoteKey(fNone.quote)] = ["林黛玉"]; return c; })()).length === 0);
  }
  {
    /* 批量裁判: 同块同人两条嫌疑只调一次裁判, 一 cross 一 ok 分别处置 */
    const CH3 = { id: "ch003", stage: "early", title: "第三回",
      text: "园中众人围看那首咏菊诗，宝玉拍手叫绝，连声说作诗之人心思玲珑。宝玉掷杯怒道：再胡说便撵出去。" };
    const counter = { total: 0, extract: 0, judge: 0, synth: 0 };
    const sb = bootLedger(stdHandlers({
      extract: (user) => {
        const req = JSON.parse(user);
        if (req.chunk_id !== "ch003") return "[]";
        return JSON.stringify([
          { char: "林黛玉", type: "trait", statement: "林黛玉诗才出众，作诗心思玲珑", quote: "宝玉拍手叫绝，连声说作诗之人心思玲珑" },
          { char: "林黛玉", type: "behavior", statement: "林黛玉掷杯怒斥下人", quote: "宝玉掷杯怒道：再胡说便撵出去" },
          { char: "贾宝玉", type: "speech", statement: "贾宝玉夸赞咏菊诗", quote: "宝玉拍手叫绝" }
        ]);
      },
      judge: (user) => {
        const p = JSON.parse(user);
        const out = {};
        (p.fields || []).forEach(f => { out[f.field] = String(f.text || "").indexOf("掷杯") >= 0 ? "cross" : "ok"; });
        return JSON.stringify(out);
      }
    }), counter);
    const fin = await sb.DISTILL_LEDGER.distillNovelLedger([CH3], CHARS, { aliasMap: ALIAS_MAP });
    const st = fin.ledgerAudit.stats;
    t("批量裁判: 同人两嫌疑合并一调 (judge=1)", counter.judge === 1 && st.judgeCalls === 1);
    t("批量裁判: ok 者入账", fin["林黛玉"] && fin["林黛玉"].ledgerFacts.some(f => f.statement.indexOf("诗才") >= 0));
    t("批量裁判: cross 者拒收 (rejected_crossname=1)", st.rejected_crossname === 1 &&
      !(fin["林黛玉"] && fin["林黛玉"].ledgerFacts.some(f => f.statement.indexOf("掷杯") >= 0)));
    t("批量裁判: 无嫌疑者零打扰入账", fin["贾宝玉"] && fin["贾宝玉"].ledgerFacts.length === 1);
  }
  {
    const sb = bootLedger(stdHandlers());
    const L = sb.DISTILL_LEDGER;
    const mdDup = "## 林黛玉\n\n### 语言表达\n- **sentence_openers**: 「晚辈明白。」[ch006-2]\n- **cadence**: \n\n### 可选语言微特征\n- **sentence_openers**: \n- **connective_tokens**: \n";
    const dd = L._dedupeFieldLines(mdDup);
    const soLines = dd.split("\n").filter(x => x.indexOf("sentence_openers") >= 0);
    t("去重: 重复字段只剩一行且保住已填值", soLines.length === 1 && soLines[0].indexOf("晚辈明白") >= 0);
    const mdDup2 = "## 林黛玉\n\n### 可选语言微特征\n- **sentence_openers**: \n\n### 语言表达\n- **sentence_openers**: 惯以「我」起句 [ch001]\n";
    const dd2 = L._dedupeFieldLines(mdDup2);
    const so2 = dd2.split("\n").filter(x => x.indexOf("sentence_openers") >= 0);
    t("去重: 空行在前、值在后时保住后面的值", so2.length === 1 && so2[0].indexOf("惯以") >= 0);
    const prim = { core_identity: "贾府表小姐", age_stage: "青年" };
    const sec = { big_five: "外向性=1；宜人性=2；尽责性=3；神经质=4；开放性=5", values: "大道=8, 亲情=10" };
    const mg = L._mergeStageFields(prim, sec, "");
    t("并回: 合规字段补入 (big_five)", !!mg.big_five);
    t("并回: 违规字段被门禁摘除 (values 逗号格式)", !mg.values);
    const primInfant = { core_identity: "某幼童", age_stage: "幼童" };
    const mg2 = L._mergeStageFields(primInfant, { big_five: "外向性=1；宜人性=2；尽责性=3；神经质=4；开放性=5" }, "");
    t("并回: 婴幼儿心理门同样拦 (big_five 不得并回)", !mg2.big_five);
    const mg3 = L._mergeStageFields({ values: "求道=9；亲情=6" }, { values: "大道=8；亲情=10" }, "");
    t("并回: 次稿已有值不被首稿覆盖", mg3.values === "求道=9；亲情=6");
  }

  /* ── 10. 守卫 1: 空白归一化回退 (2026-12-04 第三轮复盘) ────── */
  {
    const sb = bootLedger(stdHandlers());
    const L = sb.DISTILL_LEDGER, C = sb.DISTILL_CORE;
    const ROSTER = ["鲁智深"];
    const ai = C.buildAliasIndex({});
    /* 水浒版式: 句内换行 + 行首缩进 (含全角空格) */
    const text = "　　鲁达是经略府提辖，\n姓鲁名达。\n　　他生得面圆耳大，\n鼻直口方。";
    function mkCtx(){
      return { audit: { rejected: [], conflicts: [], stats: {} }, ledger: { "鲁智深": [] } };
    }
    async function tryBook(quote, ctx){
      const fact = { charId: "鲁智深", type: "identity", statement: "鲁达是经略府提辖",
        quote: quote, chunkId: "ch003-1", stage: "early", seq: 0 };
      const ok = await L._bookFact(fact, { characters: ROSTER, aliasMap: {}, aliasIndex: ai,
        rosterNames: ROSTER, ledger: ctx.ledger, audit: ctx.audit, chunkText: text, signal: undefined });
      return { ok, fact };
    }
    /* (1) 仅差换行/空格: 入账; 落盘仍是原始引文; 归一化计数 +1 */
    const ctx1 = mkCtx();
    const r1 = await tryBook("鲁达是经略府提辖，姓鲁名达。", ctx1);
    t("空白归一: 仅空白差异入账", r1.ok === true && ctx1.ledger["鲁智深"].length === 1);
    t("空白归一: 落盘仍是原始引文 (不存归一化文本)", ctx1.ledger["鲁智深"][0].quote === "鲁达是经略府提辖，姓鲁名达。");
    t("空白归一: verified_after_ws_norm=1", ctx1.audit.stats.verified_after_ws_norm === 1);
    /* 严格逐字命中时不走归一化、不计数 */
    const ctx1b = mkCtx();
    const r1b = await tryBook("姓鲁名达", ctx1b);
    t("空白归一: 严格命中不计数", r1b.ok === true && !ctx1b.audit.stats.verified_after_ws_norm);
    /* (2) 差一个实字: 仍拒收 */
    const ctx2 = mkCtx();
    const r2 = await tryBook("鲁达是经略府提辖，姓鲁名远。", ctx2);
    t("空白归一红线: 差实字仍拒收", r2.ok === false && ctx2.audit.stats.rejected_noevidence === 1 &&
      !ctx2.audit.stats.verified_after_ws_norm);
    /* (3) 差一个标点: 仍拒收 */
    const ctx3 = mkCtx();
    const r3 = await tryBook("鲁达是经略府提辖，姓鲁名达，", ctx3);
    t("空白归一红线: 差标点仍拒收", r3.ok === false && ctx3.audit.stats.rejected_noevidence === 1);
    /* (4) 顺序颠倒: 仍拒收 */
    const ctx4 = mkCtx();
    const r4 = await tryBook("姓鲁名达，鲁达是经略府提辖。", ctx4);
    t("空白归一红线: 顺序颠倒仍拒收", r4.ok === false && ctx4.audit.stats.rejected_noevidence === 1);
  }

  /* ── 11. 补抽: 主角垄断时给 0 入账在场角色单独再抽 (2026-12-05 第四轮) ── */
  {
    const sb = bootLedger(stdHandlers());
    const L = sb.DISTILL_LEDGER, C = sb.DISTILL_CORE;
    const ai = C.buildAliasIndex(ALIAS_MAP);
    t("补抽: 阈值常量 TOPUP_MIN_MENTIONS=10", L.TOPUP_MIN_MENTIONS === 10);
    t("补抽: 提及计数本名+别名合计 (含别名与本名重叠各计)",
      L._countMentions("黛玉来了。黛玉笑了。林黛玉叹气。", "林黛玉", ai) === 4);
    t("补抽: 提及计数非重叠推进", L._countMentions("贾宝玉贾宝玉", "贾宝玉", C.buildAliasIndex({})) === 2);
  }

  /* ── 11b. 裸亲属词所有格守卫 (审计 #7) ───────────────────────────
   * 账本自实现的 countMentions 曾绕过 distill_core 的所有格排除:
   * 「陈猴妈妈」会被算成裸词条目「妈妈」的提及/在场。 */
  {
    const sb = bootLedger(stdHandlers());
    const L = sb.DISTILL_LEDGER, C = sb.DISTILL_CORE;
    const ai = C.buildAliasIndex({});
    const txt = "陈猴妈妈来了，妈妈笑了。";
    t("亲属守卫: 他人所有格不计入裸词条目",
      L._countMentions(txt, "妈妈", ai, ["妈妈", "陈猴"]) === 1);
    t("亲属守卫: 无全量名单时保持旧计数",
      L._countMentions(txt, "妈妈", ai) === 2);
  }
  /* 在场筛选: 正文只有「陈猴妈妈」时, 裸词条目「妈妈」不算在场 */
  {
    const seen = [];
    const sb = bootLedger(stdHandlers({
      extract: (user) => { seen.push(JSON.parse(user).characters.map(c => c.name)); return "[]"; }
    }));
    await sb.DISTILL_LEDGER.distillNovelLedger(
      [{ id: "chM", stage: "early", text: "陈猴妈妈来了。" }],
      ["妈妈", "陈猴"], { checkpoint: {} });
    t("在场筛选: 他人所有格不算裸词条目在场",
      seen.length === 1 && JSON.stringify(seen[0]) === JSON.stringify(["陈猴"]));
  }
  /* 宝玉本块提及 12 次、黛玉 3 次; 主抽取只给黛玉事实 (垄断形态) */
  const CH_TOP = { id: "chT1", stage: "early", title: "补抽回",
    text: "贾宝玉在园中散步。贾宝玉见了花儿便笑。贾宝玉同姐妹们说话。贾宝玉读书不用功。贾宝玉爱吃胭脂。贾宝玉与袭人玩笑。贾宝玉怕贾政查问。贾宝玉梦游太虚幻境。贾宝玉醒来怅然。贾宝玉去给贾母请安。贾宝玉回房歇息。贾宝玉又想起林黛玉。林黛玉在窗前看花。林黛玉轻声叹息。" };
  {
    const seen = [];
    const counter = { total: 0, extract: 0, judge: 0, synth: 0 };
    const sb = bootLedger(stdHandlers({
      extract: (user) => {
        const req = JSON.parse(user);
        seen.push(req.characters.map(c => c.name));
        if (req.characters.length === 1 && req.characters[0].name === "贾宝玉")
          return JSON.stringify([{ char: "贾宝玉", type: "behavior", statement: "贾宝玉梦游太虚幻境", quote: "贾宝玉梦游太虚幻境" }]);
        return JSON.stringify([{ char: "林黛玉", type: "behavior", statement: "林黛玉在窗前看花", quote: "林黛玉在窗前看花" }]);
      }
    }), counter);
    const cp = {};
    const fin = await sb.DISTILL_LEDGER.distillNovelLedger([CH_TOP], CHARS, { aliasMap: ALIAS_MAP, checkpoint: cp });
    const st = fin.ledgerAudit.stats;
    t("补抽触发: 共两次抽取, 第二次 present 只含被饿角色",
      seen.length === 2 && JSON.stringify(seen[1]) === JSON.stringify(["贾宝玉"]));
    t("补抽触发: 主 pass present 为全员", JSON.stringify(seen[0]) === JSON.stringify(["林黛玉", "贾宝玉"]));
    t("补抽触发: 补抽事实经守卫入账", fin["贾宝玉"] && fin["贾宝玉"].ledgerFacts.length === 1 &&
      fin["贾宝玉"].ledgerFacts[0].statement === "贾宝玉梦游太虚幻境");
    t("补抽触发: topupCalls=1, topupBooked=1", st.topupCalls === 1 && st.topupBooked === 1);
    t("补抽触发: 补抽事实并入同一块 checkpoint", cp["ledger|chT1"] && cp["ledger|chT1"].facts.length === 2 &&
      cp["ledger|chT1"].facts.some(f => f.charId === "贾宝玉"));
    t("补抽触发: seq 与主 pass 连续 (同块 0,1)", fin["林黛玉"].ledgerFacts[0].seq === 0 &&
      fin["贾宝玉"].ledgerFacts[0].seq === 1);
  }
  {
    /* 提及 <10 且 0 入账: 不补抽 */
    const CH_FEW = { id: "chT2", stage: "early", title: "少提及回",
      text: "贾宝玉来了一趟。贾宝玉坐了坐。贾宝玉便走了。林黛玉在窗前看花。" };
    const counter = { total: 0, extract: 0, judge: 0, synth: 0 };
    const sb = bootLedger(stdHandlers({
      extract: () => JSON.stringify([{ char: "林黛玉", type: "behavior", statement: "林黛玉在窗前看花", quote: "林黛玉在窗前看花" }])
    }), counter);
    const fin = await sb.DISTILL_LEDGER.distillNovelLedger([CH_FEW], CHARS, { aliasMap: ALIAS_MAP });
    t("补抽门槛: 提及<10 不补抽 (只调一次, topupCalls=0)",
      counter.extract === 1 && fin.ledgerAudit.stats.topupCalls === 0 && !fin["贾宝玉"]);
  }
  {
    /* 已有 >=1 条入账: 不补抽 (哪怕提及 >=10) */
    const counter = { total: 0, extract: 0, judge: 0, synth: 0 };
    const sb = bootLedger(stdHandlers({
      extract: () => JSON.stringify([
        { char: "林黛玉", type: "behavior", statement: "林黛玉在窗前看花", quote: "林黛玉在窗前看花" },
        { char: "贾宝玉", type: "behavior", statement: "贾宝玉梦游太虚幻境", quote: "贾宝玉梦游太虚幻境" }
      ])
    }), counter);
    const fin = await sb.DISTILL_LEDGER.distillNovelLedger([CH_TOP], CHARS, { aliasMap: ALIAS_MAP });
    t("补抽门槛: 已有入账不补抽", counter.extract === 1 && fin.ledgerAudit.stats.topupCalls === 0 &&
      fin["贾宝玉"] && fin["贾宝玉"].ledgerFacts.length === 1);
  }
  {
    /* 补抽返回伪造引文: bookFact 照常拒收, 入账仍 0 */
    const sb = bootLedger(stdHandlers({
      extract: (user) => {
        const req = JSON.parse(user);
        if (req.characters.length === 1)
          return JSON.stringify([{ char: "贾宝玉", type: "behavior", statement: "贾宝玉三日没有吃饭", quote: "贾宝玉三日没有吃饭" }]);
        return JSON.stringify([{ char: "林黛玉", type: "behavior", statement: "林黛玉在窗前看花", quote: "林黛玉在窗前看花" }]);
      }
    }));
    const fin = await sb.DISTILL_LEDGER.distillNovelLedger([CH_TOP], CHARS, { aliasMap: ALIAS_MAP });
    const st = fin.ledgerAudit.stats;
    t("补抽守卫: 伪造引文被拒 (rejected_noevidence=1, topupBooked=0)",
      st.rejected_noevidence === 1 && st.topupBooked === 0 && st.topupCalls === 1 && !fin["贾宝玉"]);
  }
  {
    /* 补抽两次都失败: 该块正常完成, checkpoint 正常落盘 */
    const sb = bootLedger(stdHandlers({
      extract: (user) => {
        const req = JSON.parse(user);
        if (req.characters.length === 1) return "永远垃圾";
        return JSON.stringify([{ char: "林黛玉", type: "behavior", statement: "林黛玉在窗前看花", quote: "林黛玉在窗前看花" }]);
      }
    }));
    const cp = {};
    const fin = await sb.DISTILL_LEDGER.distillNovelLedger([CH_TOP], CHARS, { aliasMap: ALIAS_MAP, checkpoint: cp });
    const st = fin.ledgerAudit.stats;
    t("补抽失败: 两次尝试后跳过 (topupCalls=2), 整轮完成", st.topupCalls === 2 && !!fin["林黛玉"]);
    t("补抽失败: 不记跳块, checkpoint 照常落盘主 pass 事实",
      st.skippedChunks === 0 && cp["ledger|chT1"] && cp["ledger|chT1"].facts.length === 1);
  }

  /* ── 12. 抽取输出上限动态化 (审计 #16) ─────────────────────────
   * 旧实现固定 maxTokens:4000, 一次抽本块全部在场角色, 人一多输出被截断。
   * 现按在场人数 + 块长动态抬, 小块保持 4000, 封顶 12000。 */
  {
    const sb = bootLedger(stdHandlers());
    const L = sb.DISTILL_LEDGER;
    const f = L._extractMaxTokens || function(){ return -1; };
    /* 2026-12-15: 底数 4000→6000、封顶 12000→16000 (推理型模型 reasoning 吃掉约半预算) */
    t("maxTokens: 单人短块保持基线 6000", f(1, 1000) === 6000);
    t("maxTokens: 每多一人 +800", f(3, 1000) === 6000 + 2 * 800);
    t("maxTokens: 超 4000 字的长块每满 1000 字 +300", f(1, 6000) === 6000 + 2 * 300);
    t("maxTokens: 人数与块长叠加", f(3, 5000) === 6000 + 1600 + 300);
    t("maxTokens: 封顶 16000", f(30, 20000) === 16000);
    t("maxTokens: 非法入参兜底为基线", f(null, null) === 6000 && f("x", "y") === 6000);
    t("maxTokens: 导出常量与实现一致", L.EXTRACT_BASE_TOKENS === 6000 && L.EXTRACT_MAX_TOKENS === 16000);
  }

  /* ── 13. 未核事实不参与合成 (审计 #9) ───────────────────────── */
  {
    const CH = { id: "ch009", stage: "early", title: "九",
      text: "林黛玉进了贾府。贾宝玉摔玉怒道：这破石头有什么稀罕！黛玉掩面而泣。" };
    let synthInput = "";
    const handlers = stdHandlers({
      extract: () => JSON.stringify([
        { char: "林黛玉", type: "behavior", statement: "贾宝玉摔玉发怒", quote: "贾宝玉摔玉怒道" },
        { char: "林黛玉", type: "emotion", statement: "林黛玉掩面而泣", quote: "黛玉掩面而泣" }
      ]),
      judge: () => { throw new Error("裁判网关挂了"); },
      synth: (user) => { synthInput = user; return "## 林黛玉\n\n### 核心精神内核\n- **core_traits**: 多愁善感\n"; }
    });
    const sb = bootLedger(handlers);
    const cp = {};
    const fin = await sb.DISTILL_LEDGER.distillNovelLedger([CH], ["林黛玉"], {
      aliasMap: { "黛玉": "林黛玉", "宝玉": "贾宝玉" }, checkpoint: cp
    });
    const e = fin["林黛玉"];
    t("#9 未核事实不进合成输入", synthInput.indexOf("贾宝玉摔玉发怒") < 0 &&
      synthInput.indexOf("林黛玉掩面而泣") >= 0);
    t("#9 未核事实仍在账本 (待核可见)", !!e && e.ledgerFacts.length === 2 &&
      e.ledgerFacts.filter(f => f.unverified).length === 1);
    t("#9 条目记排除数", !!e && e.unverifiedExcluded === 1);
    t("#9 审计计数 unverifiedExcluded=1", fin.ledgerAudit.stats.unverifiedExcluded === 1);
    t("#9 未核标记随断点落盘", cp["ledger|ch009"].facts.some(f => f.unverified === true));
  }

  /* ── 14. 字段 -> 事实 seq 映射 (审计 #10) ────────────────────── */
  {
    const sb = bootLedger(stdHandlers());
    const L = sb.DISTILL_LEDGER;
    const sp = L._splitFieldSeq || function(){
      return {md: "", map: {}, coverage: {fields: 0, mapped: 0, invalidSeq: 0}};
    };
    const facts = [{ seq: 12 }, { seq: 15 }, { seq: 3 }];
    const r = sp("- **core_identity**: 甲 〔seq:12,15〕\n" +
                 "- **core_traits**: 乙 [seq:3]\n" +
                 "- **soul_goal**: 丙 (seq 99)\n" +
                 "- **values**: 丁", facts);
    t("#10 标记从字段值剥离", r.md.indexOf("seq") < 0 && r.md.indexOf("甲") >= 0 && r.md.indexOf("丁") >= 0);
    t("#10 多 seq 映射", JSON.stringify(r.map.core_identity) === "[12,15]");
    t("#10 方括号格式映射", JSON.stringify(r.map.core_traits) === "[3]");
    t("#10 无效 seq 不映射并计数", !r.map.soul_goal && r.coverage.invalidSeq === 1);
    t("#10 无标记字段不映射", !r.map.values);
    t("#10 覆盖率字段/映射计数", r.coverage.fields === 4 && r.coverage.mapped === 2);
  }

  /* ── 15. 合成落卡带字段->事实映射 (审计 #10 端到端) ─────────── */
  {
    const CH = { id: "ch010", stage: "early", title: "十",
      text: "林黛玉进贾府。黛玉掩面而泣。" };
    const handlers = stdHandlers({
      extract: () => JSON.stringify([
        { char: "林黛玉", type: "identity", statement: "林黛玉是贾府表小姐", quote: "林黛玉进贾府" },
        { char: "林黛玉", type: "trait", statement: "林黛玉性情敏感", quote: "黛玉掩面而泣" }
      ]),
      synth: () => "## 林黛玉\n\n### 基础身份定位\n- **core_identity**: 贾府表小姐 〔seq:0〕\n\n" +
                   "### 核心精神内核\n- **core_traits**: 敏感多情 〔seq:1〕\n"
    });
    const sb = bootLedger(handlers);
    const fin = await sb.DISTILL_LEDGER.distillNovelLedger([CH], ["林黛玉"], {
      aliasMap: { "黛玉": "林黛玉" }, checkpoint: {}
    });
    const e = fin["林黛玉"];
    t("#10 字段值不含 seq 标记", !!e && e.fields.core_identity === "贾府表小姐" &&
      e.fields.core_traits === "敏感多情");
    t("#10 字段->事实映射落条目", !!e && !!e._fieldFacts &&
      JSON.stringify(e._fieldFacts.core_identity) === "[0]" &&
      JSON.stringify(e._fieldFacts.core_traits) === "[1]");
    t("#10 覆盖率落条目", !!e && !!e._fieldFactCoverage &&
      e._fieldFactCoverage.mapped === 2 && e._fieldFactCoverage.fields >= 2);
    t("#10 映射不可枚举 (不污染序列化)", !!e && Object.keys(e).indexOf("_fieldFacts") < 0);
  }

  /* ── T. 抽取同一次调用顺带块梗概 → checkpoint["sum_"+id] (2026-12-15) ── */
  {
    const handlers = stdHandlers({
      extract: (user) => {
        const req = JSON.parse(user);
        if (req.chunk_id === "ch001") return JSON.stringify({
          facts: FACTS_CH1.filter(f => f.char !== "王熙凤"),
          summary: { events: [
            { event: "林黛玉进贾府", evidence: "林黛玉进贾府那日", characters: ["林黛玉"], location: "贾府" },
            { event: "编造事件", evidence: "这句话原文里没有", characters: ["林黛玉"] }
          ], turning_points: ["宝玉摔玉"], hooks: ["木石前盟"] },
          entities: { locations: [{ name: "贾府", aliases: [], desc: "贾家宅邸", evidence: "林黛玉进贾府那日" }],
                      items: [{ name: "通灵宝玉", desc: "宝玉所佩之玉", owner: "贾宝玉", status: "完好", evidence: "这破石头有什么稀罕" }] }
        });
        return JSON.stringify({ facts: [], summary: { events: [] } });
      }
    });
    const sb2 = bootLedger(handlers);
    const cp = {};
    await sb2.DISTILL_LEDGER.distillNovelLedger([CH1], CHARS, { aliasMap: ALIAS_MAP, checkpoint: cp });
    const sm = cp["sum_ch001"] && cp["sum_ch001"].summary;
    t("T1 抽取同调顺带产出块梗概并落 sum_ 缓存", !!sm && sm.chunk_id === "ch001" &&
      sm.events.length === 2 && sm.events[0].event === "林黛玉进贾府");
    t("T2 梗概结构符合 summarizeChunks 口径", !!sm && sm.title === "第一回" &&
      Array.isArray(sm.turning_points) && Array.isArray(sm.hooks) && sm.hooks[0].setup_chunk === "ch001");
    t("T3 引文验真: 原文有则留, 编造清空", !!sm && sm.events[0].evidence === "林黛玉进贾府那日" && sm.events[1].evidence === "");
    t("T4 facts 仍照常入账", !!cp["ledger|ch001"] && cp["ledger|ch001"].facts.length > 0);
    var ent = cp["wb_ent_ch001"];
    t("T5 抽取同调顺带产实体 → wb_ent_ 缓存", !!ent && ent.locations.length === 1 && ent.locations[0].name === "贾府" && ent.items.length === 1);
  }

  console.log("distill_ledger: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR:", e && e.stack || e); process.exit(1); });
