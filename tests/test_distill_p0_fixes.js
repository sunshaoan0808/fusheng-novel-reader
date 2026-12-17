/* 蒸馏管线 P0 回归:
 *   T1 finish_reason=length → 自动放大 max_tokens 重试 (4000→6000→9000) 并成功
 *   T2 未设 max_tokens 时截断不重试 (原样返回, 保持旧行为)
 *   T3 梗概并发: 6 块 / 并发 3 → 同时在飞 ≤3 且结果按原块序
 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function makeLlmSb(fetchImpl) {
  const mem = new Map();
  mem.set("nd_distill_llm", JSON.stringify({ baseUrl: "https://x.test/v1", key: "k", model: "m" }));
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
    key: i => Array.from(mem.keys())[i] || null,
    get length() { return mem.size; },
    clear: () => mem.clear()
  };
  const sb = { localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
    parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set, fetch: fetchImpl };
  const ctx = vm.createContext(sb);
  sb.window = sb; sb.globalThis = sb;
  vm.runInContext(fs.readFileSync(WWW + "/rp/distill_llm.js", "utf8"), ctx, { filename: "distill_llm.js" });
  return sb;
}

(async function () {
  /* T1: length → 放大重试 */
  {
    const bodies = [];
    let n = 0;
    const sb = makeLlmSb(async (url, init) => {
      bodies.push(JSON.parse(init.body));
      n++;
      return { ok: true, status: 200, text: async () => "",
        json: async () => n < 3
          ? ({ choices: [{ message: { content: "半截" }, finish_reason: "length" }] })
          : ({ choices: [{ message: { content: "完整" }, finish_reason: "stop" }] }) };
    });
    const r = await sb.DISTILL_LLM.chat([{ role: "user", content: "hi" }], { maxTokens: 4000 });
    t("T1a 截断重试后成功", r.content === "完整");
    t("T1b 三次请求", bodies.length === 3);
    t("T1c max_tokens 逐次放大 4000→6000→9000",
      bodies[0].max_tokens === 4000 && bodies[1].max_tokens === 6000 && bodies[2].max_tokens === 9000);
  }

  /* T4: 空正文 + finish=length (推理把预算吃光) → 抬预算重试, 不再报「空正文」白等 */
  {
    const bodies = [];
    let n = 0;
    const sb = makeLlmSb(async (url, init) => {
      bodies.push(JSON.parse(init.body));
      n++;
      return { ok: true, status: 200, text: async () => "",
        json: async () => n === 1
          ? ({ choices: [{ message: { content: "", reasoning_content: "想很久" }, finish_reason: "length" }] })
          : ({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }) };
    });
    const r = await sb.DISTILL_LLM.chat([{ role: "user", content: "hi" }], { maxTokens: 4000 });
    t("T4a 空正文+length 抬预算后成功", r.content === "ok");
    t("T4b 两次请求且预算 4000→6000", bodies.length === 2 && bodies[0].max_tokens === 4000 && bodies[1].max_tokens === 6000);
  }

  /* T5: usage 记账 — 每次 HTTP (含截断重试的失败尝试) 都计入, 按 stage 分开; fmtStats 带 token */
  {
    let n = 0;
    const sb = makeLlmSb(async () => {
      n++;
      const ok = n === 2;
      return { ok: true, status: 200, text: async () => "",
        json: async () => ({
          choices: [{ message: { content: ok ? "完整" : "半截" }, finish_reason: ok ? "stop" : "length" }],
          usage: ok
            ? { prompt_tokens: 120, completion_tokens: 80, completion_tokens_details: { reasoning_tokens: 60 }, prompt_tokens_details: { cached_tokens: 20 } }
            : { prompt_tokens: 100, completion_tokens: 50, completion_tokens_details: { reasoning_tokens: 40 }, prompt_tokens_details: { cached_tokens: 10 } }
        }) };
    });
    sb.DISTILL_LLM.resetStats();
    await sb.DISTILL_LLM.chat([{ role: "user", content: "hi" }], { maxTokens: 4000, stage: "summary" });
    const st = sb.DISTILL_LLM.getStats();
    t("T5a 两次尝试的 usage 都计入 in", st.tokensIn === 220);
    t("T5b out/reasoning/cached 累加", st.tokensOut === 130 && st.tokensReasoning === 100 && st.tokensCached === 30);
    t("T5c byStage 也带 token", st.byStage.summary.tokensIn === 220 && st.byStage.summary.tokensOut === 130);
    t("T5d fmtStats 含 token 字样", /token/.test(sb.DISTILL_LLM.fmtStats()));
    t("T5e fmtTokens 量级", sb.DISTILL_LLM.fmtTokens(12345) === "1.2 万" && sb.DISTILL_LLM.fmtTokens(950) === "950");
  }

  /* T6: parseJsonLoose — 围栏/弯引号/尾逗号/裸词值修复, 坏到没救返回 null */
  {
    const sb0 = makeLlmSb(async () => ({ ok: true, status: 200, text: async () => "", json: async () => ({}) }));
    const P = sb0.DISTILL_LLM.parseJsonLoose;
    t("T6a 代码围栏+尾逗号", JSON.stringify(P("```json\n{\"a\":1,}\n```")) === "{\"a\":1}");
    t("T6b 裸词+空串 (实测 ch008 事故)", JSON.stringify(P('{"location": lien "", "x": "ok"}')) === '{"location":"lien","x":"ok"}');
    t("T6c 裸词中文值", JSON.stringify(P('{"location": 客厅, "n": 3}')) === '{"location":"客厅","n":3}');
    t("T6d 弯引号", P('{\u201Ca\u201D: \u201Cb\u201D}') && P('{\u201Ca\u201D: \u201Cb\u201D}').a === "b");
    t("T6e 没救返回 null", P("完全不是 JSON") === null);
  }

  /* T7: reasoning_effort 透传 (localStorage nd_distill_effort; opts 可覆盖) */
  {
    let bodies = [];
    const sb = makeLlmSb(async (url, init) => {
      bodies.push(JSON.parse(init.body));
      return { ok: true, status: 200, text: async () => "",
        json: async () => ({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }) };
    });
    sb.localStorage.setItem("nd_distill_effort", "low");
    await sb.DISTILL_LLM.chat([{ role: "user", content: "hi" }], { maxTokens: 1000 });
    await sb.DISTILL_LLM.chat([{ role: "user", content: "hi" }], { maxTokens: 1000, reasoningEffort: "high" });
    await sb.DISTILL_LLM.chat([{ role: "user", content: "hi" }], { maxTokens: 1000, reasoningEffort: "" });
    t("T7a 默认带 nd_distill_effort=low", bodies[0].reasoning_effort === "low");
    t("T7b opts 覆盖为 high", bodies[1].reasoning_effort === "high");
    t("T7c 空串不发送该字段", !("reasoning_effort" in bodies[2]));
  }

  /* T2: 没设 max_tokens 时截断原样返回 (不无脑重试) */
  {
    let n = 0;
    const sb = makeLlmSb(async () => {
      n++;
      return { ok: true, status: 200, text: async () => "",
        json: async () => ({ choices: [{ message: { content: "半截" }, finish_reason: "length" }] }) };
    });
    const r = await sb.DISTILL_LLM.chat([{ role: "user", content: "hi" }]);
    t("T2a 无预算截断原样返回", r.content === "半截");
    t("T2b 只有一次请求", n === 1);
  }

  /* T3: summarizeChunks 并发 & 保序 */
  {
    const mem = new Map();
    const localStorage = {
      getItem: k => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, String(v)),
      removeItem: k => mem.delete(k), clear: () => mem.clear(),
      key: () => null, get length() { return mem.size; }
    };
    let inflight = 0, peak = 0;
    const sb = {
      localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
      parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set,
      DISTILL_LLM: {
        chat: async (msgs) => {
          inflight++; peak = Math.max(peak, inflight);
          await new Promise(r => setTimeout(r, 20));
          inflight--;
          const u = JSON.parse(msgs[1].content);
          return { content: JSON.stringify({ events: [u.chunk_id], turning_points: [], hooks: [] }) };
        }
      }
    };
    const ctx = vm.createContext(sb);
    sb.window = sb; sb.globalThis = sb;
    vm.runInContext(fs.readFileSync(WWW + "/rp/distill_plot.js", "utf8"), ctx, { filename: "distill_plot.js" });
    const chunks = ["c1", "c2", "c3", "c4", "c5", "c6"].map(id => ({ id, title: id, text: "正文" }));
    const ck = {};
    const sums = await sb.DISTILL_PLOT.summarizeChunks(chunks, [], {}, { checkpoint: ck });
    t("T3a 真正并发 (peak>=2 且 <=3)", peak >= 2 && peak <= 3);
    t("T3b 结果保序", sums.map(s => s.chunk_id).join(",") === "c1,c2,c3,c4,c5,c6");
    t("T3c checkpoint 全部写入", Object.keys(ck).filter(k => k.startsWith("sum_")).length === 6);
  }

  /* T8: 梗概解析失败 (模型拼写错) → 宽松解析救回; 救不回 → 重试一次; 两次都坏 → 跳过该块不抛 */
  {
    const mem = new Map();
    const localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)),
      removeItem: k => mem.delete(k), clear: () => mem.clear(), key: () => null, get length() { return mem.size; } };
    let n = 0;
    const sb = { localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
      parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set,
      DISTILL_LLM: {
        chat: async () => {
          n++;
          if (n === 1) return { content: '{"events": [ broken json' };   /* 坏 → 重试 */
          if (n === 2) return { content: '{"events": [{"event": "重试成功"}]}' };
          return { content: '{"events": [' };                            /* 之后全坏 (两次都失败 → 跳过) */
        }
      } };
    const ctx = vm.createContext(sb); sb.window = sb; sb.globalThis = sb;
    vm.runInContext(fs.readFileSync(WWW + "/rp/distill_plot.js", "utf8"), ctx, { filename: "distill_plot.js" });
    /* 注意: distl_plot 的 chat 调用会读 DISTILL_LLM.parseJsonLoose（此处 stub 没有）→ 它回落到 JSON.parse,
     * 所以裸词用例由 T6 单独覆盖; 这里只验证「解析失败重试一次」与「两次失败跳过」。 */
    const c1 = [{ id: "c1", title: "t1", text: "正文一" }];
    const sums = await sb.DISTILL_PLOT.summarizeChunks(c1, [], {}, { checkpoint: {} });
    t("T8a 第一次解析失败会重试一次并成功", sums.length === 1 && sums[0].events.length === 1 && n === 2);
    const c2 = [{ id: "c2", title: "t2", text: "正文二" }, { id: "c3", title: "t3", text: "正文三" }];
    const sums2 = await sb.DISTILL_PLOT.summarizeChunks(c2, [], {}, { checkpoint: {} });
    t("T8b 两次都失败只跳过该块, 不抛异常", sums2.length === 0 && n === 6);
  }

  /* T9: 世界书实体抽取优先用 checkpoint["wb_ent_"+id] (抽取顺带产出), 不再逐块调 LLM */
  {
    const mem = new Map();
    const localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)),
      removeItem: k => mem.delete(k), clear: () => mem.clear(), key: () => null, get length() { return mem.size; } };
    let calls = 0;
    const sb = { localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
      parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set,
      DISTILL_LLM: { chat: async (msgs) => { calls++; return { content: JSON.stringify({ rules: [], locations: [], factions: [] }) }; } } };
    const ctx = vm.createContext(sb); sb.window = sb; sb.globalThis = sb;
    vm.runInContext(fs.readFileSync(WWW + "/rp/distill_worldbook.js", "utf8"), ctx, { filename: "distill_worldbook.js" });
    const chunks = [{ id: "c1", text: "听雨轩在城南深处。铜钥匙很旧。" }, { id: "c2", text: "苏清禾在渡口丢了铜钥匙。" }];
    const ck = { "wb_ent_c1": { locations: [{ name: "听雨轩", desc: "茶馆", evidence: "听雨轩在城南深处" }], items: [] },
                 "wb_ent_c2": { locations: [], items: [{ name: "铜钥匙", desc: "旧钥匙", status: "遗失", evidence: "苏清禾在渡口丢了铜钥匙" }] } };
    const wb = await sb.DISTILL_WORLDBOOK.extractWorldbookFull([], [], chunks, { checkpoint: ck });
    t("T9a 有 wb_ent 缓存时不再逐块调 LLM (只调 1 次 worldbook 规则)", calls === 1);
    t("T9b 缓存实体照样过证据门并进入世界书", (wb.locations || []).length === 1 && wb.locations[0].name === "听雨轩" && (wb.items || []).length === 1);
  }

  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
