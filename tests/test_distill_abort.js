/* 中止必须立刻生效 (2026-11-28 真机实报: 点中止+确认, 蒸馏没停):
 * 旧实现只立 aborted 旗, 在飞的 LLM 调用要等 120s 超时×3 重试耗完才停。
 * 修法: 每 run 一个 AbortController, 信号透传到 DISTILL_LLM.chat,
 * 信号到 → 在飞 fetch 立刻断 + 不重试 + 界面立刻显示「正在中止…」。 */
const fs = require("fs"), vm = require("vm"), path = require("path");
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log("  FAIL", m)); };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

(async () => {
  /* ── 功能: 挂起的请求被 signal 立刻掐断且不重试 ── */
  let fetchCalls = 0;
  const store = { nd_distill_llm: JSON.stringify({ baseUrl: "https://llm.test/v1", key: "sk-t", model: "m1" }) };
  const ctx = {
    console, setTimeout, clearTimeout, AbortController,
    localStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } },
    fetch: (url, opts) => new Promise((_, rej) => {
      fetchCalls++;
      opts.signal.addEventListener("abort", () => {
        const e = new Error("The operation was aborted"); e.name = "AbortError"; rej(e);
      });
    }),
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(R("www/rp/distill_llm.js"), ctx);
  const L = ctx.DISTILL_LLM;
  ok(!!L, "DISTILL_LLM 可加载");

  const ac = new AbortController();
  let settled = null;
  const p = L.chat([{ role: "user", content: "x" }], { signal: ac.signal })
    .then(() => { settled = "resolved"; }, (e) => { settled = e; });
  setTimeout(() => ac.abort(), 60);
  const raced = await Promise.race([p, new Promise((r) => setTimeout(() => r("TIMEOUT"), 4000))]);
  ok(raced !== "TIMEOUT" && settled && settled.message === "已中止",
     "signal 到达后请求立刻以「已中止」失败 (实际: " + (raced === "TIMEOUT" ? "4s 未停" : settled && settled.message) + ")");
  ok(fetchCalls === 1, "中止后不重试 (fetch 次数=" + fetchCalls + ")");

  const ac2 = new AbortController(); ac2.abort();
  let e2 = null;
  try { await L.chat([{ role: "user", content: "x" }], { signal: ac2.signal }); } catch (e) { e2 = e; }
  ok(e2 && e2.message === "已中止" && fetchCalls === 1, "信号已中止时新调用直接拒绝, 不发请求");

  /* ── 接线: core 透传 + ui 建控制器/掐断/反馈 ── */
  const core = R("www/rp/distill_core.js");
  ok(core.includes("signal: opts.abortSignal"), "core: runChain 把 abortSignal 透传给 distillOneFull");
  ok(core.includes("{maxTokens: 16000, signal: opts.signal, stage: \"profile\"}"), "core: distillOneFull 把 signal 交给 chat");
  const ui = R("www/rp/distill_ui.js");
  ok((ui.match(/run\.ac = \(typeof AbortController/g) || []).length === 3, "ui: 三个开跑入口（整本/重蒸/精蒸补蒸）都给 run 建 AbortController");
  ok((ui.match(/abortSignal: run\.ac \? run\.ac\.signal : undefined/g) || []).length === 3, "ui: 整本、重蒸与补蒸都把 signal 传进 distillNovel");
  const ab = ui.slice(ui.indexOf("function abortDistill"), ui.indexOf("function abortDistill") + 1200);
  ok(ab.includes("run.ac.abort()"), "ui: abortDistill 立刻掐断在飞请求");
  ok(ab.includes("正在中止"), "ui: abortDistill 立刻给出「正在中止…」反馈");
  const rd = ui.slice(ui.indexOf("function renderDistill"), ui.indexOf("function renderDistill") + 2600);
  ok(rd.includes("run.aborted") && rd.includes("正在中止"), "ui: 详情页中止中显示停止态而非可点的暂停/中止按钮");

  console.log(`test_distill_abort: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("  FAIL 异常", e && e.message); process.exit(1); });
