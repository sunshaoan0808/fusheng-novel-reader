/* DISTILL_LLM 400 处置回归 (2026-11-28):
 * - 非 2xx 时错误信息带上接口返回正文片段 (不再只有干巴巴的 HTTP 400)
 * - 400 且带 temperature 时, 自动去掉 temperature 重试一次并能成功
 * - 401 等鉴权错误不重试、立即冒泡 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function makeSb(fetchImpl) {
  const mem = new Map();
  mem.set("nd_distill_llm", JSON.stringify({ baseUrl: "https://x.test/v1", key: "k", model: "deepseek-v4.1-flash-free" }));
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
const okResp = () => ({ ok: true, status: 200,
  text: async () => "",
  json: async () => ({ choices: [{ message: { content: "好的" }, finish_reason: "stop" }] }) });
const errResp = (status, body) => ({ ok: false, status,
  text: async () => body, json: async () => ({}) });

(async function () {
  /* A: 400(temperature) -> 去温重试成功 */
  {
    const bodies = [];
    let n = 0;
    const sb = makeSb(async (url, init) => {
      bodies.push(JSON.parse(init.body));
      n++;
      return n === 1 ? errResp(400, '{"error":{"message":"temperature is not supported for this model"}}') : okResp();
    });
    const r = await sb.DISTILL_LLM.chat([{ role: "user", content: "hi" }]);
    t("A 去温重试后成功", r.content === "好的");
    t("A 共两次请求", bodies.length === 2);
    t("A 首请求带 temperature", bodies[0].temperature === 0.7);
    t("A 重试请求无 temperature", !("temperature" in bodies[1]));
  }
  /* B: 持续 400 -> 冒泡且带正文原因 */
  {
    let n = 0;
    const sb = makeSb(async () => { n++; return errResp(400, '{"error":{"message":"bad request: unknown field"}}'); });
    let err = null;
    try { await sb.DISTILL_LLM.chat([{ role: "user", content: "hi" }]); } catch (e) { err = e; }
    t("B 最终失败冒泡", !!err);
    t("B 错误带正文原因", !!err && err.message.includes("unknown field"));
    t("B 错误带状态码", !!err && err.message.includes("HTTP 400"));
    t("B 只重试一次 (2 次请求)", n === 2);
  }
  /* C: 401 不重试 */
  {
    let n = 0;
    const sb = makeSb(async () => { n++; return errResp(401, '{"error":{"message":"invalid api key"}}'); });
    let err = null;
    try { await sb.DISTILL_LLM.chat([{ role: "user", content: "hi" }]); } catch (e) { err = e; }
    t("C 401 冒泡", !!err && !!err.status && err.status === 401);
    /* F-H1（安全审计 P2）: 401/403 的响应体常回显掩码 Key 前缀/账户/组织信息，
     * 只在 hint 里给结论，不附上游响应体。*/
    t("C 401 不附上游响应体（F-H1）",
      !!err && err.message.indexOf("invalid api key") < 0 && err.message.indexOf("HTTP 401") >= 0
      && err.message.indexOf("未授权") >= 0);
    t("C 401 只请求一次", n === 1);
  }
  /* D: 分阶段计数 (审计 #17): calls/requests/retries 按 stage 归槽 */
  {
    const sb = makeSb(async () => okResp());
    const L = sb.DISTILL_LLM;
    if(L.resetStats) L.resetStats();
    await L.chat([{ role: "user", content: "a" }], { stage: "extract" });
    await L.chat([{ role: "user", content: "b" }], { stage: "synth" });
    const st = L.getStats() || {};
    const by = st.byStage || {};
    t("D 分阶段 extract calls=1", !!(by.extract && by.extract.calls === 1));
    t("D 分阶段 synth requests=1", !!(by.synth && by.synth.requests === 1));
    t("D 总请求/调用累计", st.requests === 2 && st.calls === 2);
    const f = L.fmtStageStats || (() => "");
    t("D fmtStageStats 含抽取 1/1", f(0).indexOf("抽取 1/1") >= 0);
    if(L.resetStats) L.resetStats();
    const st2 = L.getStats() || {};
    t("D reset 清空分阶段与请求数", Object.keys(st2.byStage || {}).length === 0 && st2.requests === 0);
  }
  /* E: 传输重试可见 (审计 #17): 一次 500 后成功 = 2 请求 1 重试 0 失败 */
  {
    let n = 0;
    const sb = makeSb(async () => { n++; return n === 1 ? errResp(500, "boom") : okResp(); });
    const L = sb.DISTILL_LLM;
    if(L.resetStats) L.resetStats();
    await L.chat([{ role: "user", content: "x" }], { stage: "extract" });
    const st = L.getStats() || {};
    const by = (st.byStage || {}).extract || {};
    t("E 重试计数 requests=2/retries=1", st.requests === 2 && st.retries === 1 &&
      by.requests === 2 && by.retries === 1);
    t("E 成功轮不计错误", st.errors === 0 && by.errors === 0);
    const fmtS = L.fmtStats || (() => "");
    t("E fmtStats 显示重试", fmtS().indexOf("重试 1") >= 0);
  }
  console.log("distill_llm_400: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR:", e && e.stack || e); process.exit(1); });
