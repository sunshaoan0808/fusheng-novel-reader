/* 蒸馏模型配置错误 (model_not_found / unknown provider / invalid model) 回归：
 *  - 400 配置错误自动切兜底模型一次并通知, 后续调用沿用兜底
 *  - 兜底也不可用 / 未配置兜底: 立即 fatalConfig 中止, 不再 3 次退避或逐块跳过
 *  - 429 / 5xx / 普通 400(参数问题) 不触发切换, 维持原重试口径
 *  - 账本抽取遇到 fatalConfig 立即中止整轮, 已落 checkpoint 保留
 * 只用 Node vm, 零依赖。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function makeSb(config, fetchImpl) {
  const mem = new Map();
  mem.set("nd_distill_llm", JSON.stringify(config));
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
    key: i => Array.from(mem.keys())[i] || null,
    get length() { return mem.size; },
    clear: () => mem.clear()
  };
  const sb = { localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
    parseInt, parseFloat, Promise, Map, Set, fetch: fetchImpl,
    /* 测试里把重试退避立即执行, 避免 429 的 10s/20s 等待 */
    setTimeout: (fn) => { try { fn(); } catch (e) {} return 0; }, clearTimeout: () => {} };
  const ctx = vm.createContext(sb);
  sb.window = sb; sb.globalThis = sb;
  vm.runInContext(fs.readFileSync(WWW + "/rp/distill_llm.js", "utf8"), ctx, { filename: "distill_llm.js" });
  return sb;
}
const okResp = (content) => ({ ok: true, status: 200, text: async () => "",
  json: async () => ({ choices: [{ message: { content: content || "好的" }, finish_reason: "stop" }] }) });
const errResp = (status, body) => ({ ok: false, status, text: async () => body, json: async () => ({}) });
const BAD_BODY = '{"error":{"message":"unknown provider for model deepseek-v4.1-flash","code":"model_not_found"}}';

(async function () {
  /* A: 主模型 model_not_found → 切兜底成功, 通知一次, 后续沿用兜底 */
  {
    const reqs = [], notices = [];
    const sb = makeSb({ baseUrl: "https://x.test/v1", key: "k", model: "deepseek-v4.1-flash", fallbackModel: "deepseek-v4.1-flash-free" },
      async (url, init) => {
        const b = JSON.parse(init.body);
        reqs.push(b.model);
        return b.model === "deepseek-v4.1-flash" ? errResp(400, BAD_BODY) : okResp("兜底成功");
      });
    sb.DISTILL_LLM.setNoticeHook(m => notices.push(m));
    const r = await sb.DISTILL_LLM.chat([{ role: "user", content: "hi" }], { stage: "extract" });
    t("A 切兜底后成功", r.content === "兜底成功" && r.model === "deepseek-v4.1-flash-free");
    t("A 只向主模型发 1 次 (不退避/不去温)", reqs.length === 2 && reqs[0] === "deepseek-v4.1-flash" && reqs[1] === "deepseek-v4.1-flash-free");
    t("A 切换通知含主/兜底模型名", notices.length === 1 && notices[0].includes("deepseek-v4.1-flash") && notices[0].includes("deepseek-v4.1-flash-free") && notices[0].includes("已自动切换"));
    const r2 = await sb.DISTILL_LLM.chat([{ role: "user", content: "again" }], { stage: "synth" });
    t("A 本轮后续调用直接走兜底", r2.model === "deepseek-v4.1-flash-free" && reqs.length === 3 && reqs[2] === "deepseek-v4.1-flash-free");
    t("A 只切换一次不重复通知", notices.length === 1);
    /* 新一轮 resetStats 清掉切换态 */
    sb.DISTILL_LLM.resetStats();
    const r3 = await sb.DISTILL_LLM.chat([{ role: "user", content: "new run" }], { stage: "extract" });
    t("A 新一轮重新从主模型开始并可再切一次", r3.content === "兜底成功" && reqs.length === 5 && reqs[3] === "deepseek-v4.1-flash" && reqs[4] === "deepseek-v4.1-flash-free");
  }

  /* B: 兜底也 model_not_found → 立即快速失败 (主 1 + 兜底 1) */
  {
    const reqs = [];
    const sb = makeSb({ baseUrl: "https://x.test/v1", key: "k", model: "bad-a", fallbackModel: "bad-b" },
      async (url, init) => {
        const b = JSON.parse(init.body);
        reqs.push(b.model);
        return errResp(400, JSON.stringify({ error: { message: "unknown provider for model " + b.model, code: "model_not_found" } }));
      });
    let err = null;
    try { await sb.DISTILL_LLM.chat([{ role: "user", content: "hi" }]); } catch (e) { err = e; }
    t("B 兜底也失败快速抛错", !!err && err.fatalConfig === true && err.configError === true);
    t("B 只请求主+兜底各 1 次", reqs.length === 2 && reqs[0] === "bad-a" && reqs[1] === "bad-b");
    t("B 错误含两个模型名", !!err && err.message.includes("bad-a") && err.message.includes("bad-b"));
    t("B 错误含端点原文", !!err && err.message.includes("unknown provider for model bad-b"));
    t("B 错误提示去设置核对模型名", !!err && err.message.includes("设置") && err.message.includes("模型名"));
  }

  /* C: 未配置兜底 → 主模型 1 次即快速失败 */
  {
    let n = 0;
    const sb = makeSb({ baseUrl: "https://x.test/v1", key: "k", model: "missing-model" },
      async () => { n++; return errResp(400, BAD_BODY); });
    let err = null;
    try { await sb.DISTILL_LLM.chat([{ role: "user", content: "hi" }]); } catch (e) { err = e; }
    t("C 无兜底只请求 1 次", n === 1);
    t("C 快速失败带 fatalConfig", !!err && err.fatalConfig === true);
    t("C 错误含模型名/原文/设置提示", !!err && err.message.includes("missing-model") &&
      err.message.includes("unknown provider for model deepseek-v4.1-flash") && err.message.includes("设置"));
  }

  /* C2: 兜底与当前相同 → 视为无可用兜底, 不原地打转 */
  {
    let n = 0;
    const sb = makeSb({ baseUrl: "https://x.test/v1", key: "k", model: "same", fallbackModel: "same" },
      async () => { n++; return errResp(400, '{"error":{"message":"invalid model","code":"invalid_model"}}'); });
    let err = null;
    try { await sb.DISTILL_LLM.chat([{ role: "user", content: "hi" }]); } catch (e) { err = e; }
    t("C2 兜底与当前相同只试 1 次", n === 1 && !!err && err.fatalConfig === true);
  }

  /* D: 瞬时故障/普通 400 不触发切换 */
  {
    const reqs = [], notices = [];
    let n500 = 0, n429 = 0, n400 = 0;
    const sb = makeSb({ baseUrl: "https://x.test/v1", key: "k", model: "primary", fallbackModel: "backup" },
      async (url, init) => {
        const b = JSON.parse(init.body);
        reqs.push(b.model + "|" + (n500 + n429 + n400));
        if (b.model === "primary" && n500 === 0 && reqs.length === 1) {
          n500++; return errResp(500, "boom");
        }
        return okResp("ok");
      });
    sb.DISTILL_LLM.setNoticeHook(m => notices.push(m));
    /* D1: 500 后重试成功, 不切换 */
    let resp = await sb.DISTILL_LLM.chat([{ role: "user", content: "x" }]);
    t("D1 500 重试成功不切兜底", resp.content === "ok" && resp.model === "primary" && notices.length === 0);

    /* D2: 429 后重试成功, 不切换 */
    let n = 0;
    const sb2 = makeSb({ baseUrl: "https://x.test/v1", key: "k", model: "primary", fallbackModel: "backup" },
      async (url, init) => {
        const b = JSON.parse(init.body);
        t("D2 429 期间模型仍是 primary", b.model === "primary");
        n++;
        return n === 1 ? errResp(429, "slow down") : okResp("ok");
      });
    sb2.DISTILL_LLM.setNoticeHook(m => notices.push(m));
    resp = await sb2.DISTILL_LLM.chat([{ role: "user", content: "x" }]);
    t("D2 429 后重试成功不切兜底", resp.content === "ok" && resp.model === "primary" && notices.length === 0 && n === 2);

    /* D3: 普通 400 参数错误仍走现有去温重试, 不切换 */
    let m = 0;
    const sb3 = makeSb({ baseUrl: "https://x.test/v1", key: "k", model: "primary", fallbackModel: "backup" },
      async (url, init) => {
        const b = JSON.parse(init.body);
        m++;
        if (m === 1) { t("D3 普通 400 模型仍 primary", b.model === "primary"); return errResp(400, '{"error":{"message":"unknown field foo"}}'); }
        return okResp("ok");
      });
    sb3.DISTILL_LLM.setNoticeHook(m2 => notices.push(m2));
    resp = await sb3.DISTILL_LLM.chat([{ role: "user", content: "x" }]);
    t("D3 普通 400 去温重试成功不切兜底", resp.content === "ok" && resp.model === "primary" && notices.length === 0 && m === 2);
  }

  /* E: 分类覆盖 unknown provider / invalid model 变体 */
  {
    const L = makeSb({ baseUrl: "https://x.test/v1", key: "k", model: "m" }, async () => okResp()).DISTILL_LLM;
    const e1 = L.mkHttpError(400, '{"error":{"message":"unknown provider for model x"}}');
    const e2 = L.mkHttpError(400, '{"error":{"message":"invalid model name","code":"invalid_model"}}');
    const e3 = L.mkHttpError(400, '{"error":{"message":"model_not_found","code":"model_not_found"}}');
    const e4 = L.mkHttpError(400, '{"error":{"message":"unknown field foo"}}');
    const e5 = L.mkHttpError(429, '{"error":{"message":"model_not_found rate limit"}}');
    t("E unknown provider 判配置错误", e1.configError === true && e1.retryable === false);
    t("E invalid model 判配置错误", e2.configError === true);
    t("E model_not_found 判配置错误", e3.configError === true);
    t("E 普通参数 400 不误判", e4.configError === false);
    t("E 429 不误判配置错误", e5.configError === false && e5.retryable === true);
  }

  /* F: 账本抽取遇 fatalConfig 立即中止整轮, 保留已落 checkpoint */
  {
    const sb = { console, JSON, Object, Array, String, Math, Number, RegExp, Set, Map, Promise,
      setTimeout, clearTimeout, parseInt, parseFloat, isNaN };
    let calls = 0;
    sb.DISTILL_LLM = {
      chat: async () => {
        calls++;
        const e = new Error('模型 "bad" 不存在（配置错误 model_not_found）：HTTP 400: {"error":{"message":"unknown provider for model bad","code":"model_not_found"}}。请去设置核对模型名。');
        e.status = 400; e.code = "model_not_found"; e.configError = true; e.fatalConfig = true; e.retryable = false;
        throw e;
      },
      parseJsonLoose: (s) => { try { return JSON.parse(s); } catch (e) { return null; } }
    };
    const ctx = vm.createContext(sb);
    sb.window = sb; sb.globalThis = sb;
    for (const f of ["distill_prompt_full.js", "distill_crossname.js", "distill_core.js", "distill_ledger.js"])
      vm.runInContext(fs.readFileSync(WWW + "/rp/" + f, "utf8"), ctx, { filename: f });
    const L = sb.DISTILL_LEDGER;
    const chars = ["林黛玉"];
    const chunks = [
      { id: "c0", stage: "early", text: "林黛玉进贾府。" },
      { id: "c1", stage: "early", text: "林黛玉进贾府第二日，黛玉又哭了。" },
      { id: "c2", stage: "early", text: "林黛玉在园中看花。" },
      { id: "c3", stage: "early", text: "林黛玉又去看花。" },
      { id: "c4", stage: "early", text: "林黛玉写诗。" }
    ];
    const cp = { "ledger|c0": { facts: [] } };
    let err = null;
    try {
      await L.distillNovelLedger(chunks, chars, { checkpoint: cp, onProgress: () => {} });
    } catch (e) { err = e; }
    t("F 账本遇配置错误抛错中止整轮", !!err && err.fatalConfig === true);
    t("F 不再逐块重试跑完 (当前块1次+预取上限3, 每块不重试)", calls === 4 && calls < chunks.length * 2);
    t("F 已落 checkpoint 原样保留", !!cp["ledger|c0"] && Array.isArray(cp["ledger|c0"].facts));
    t("F 失败块未落 checkpoint", !cp["ledger|c1"]);
  }

  console.log("test_distill_model_fallback: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR:", e && e.stack || e); process.exit(1); });
