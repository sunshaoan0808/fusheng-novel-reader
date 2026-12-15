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

  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
