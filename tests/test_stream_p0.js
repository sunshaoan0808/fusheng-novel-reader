/* P0 流式三条回归：
 * 1) 半截流（无 finish_reason 且无 [DONE]）/ 坏块 / error 事件不得当成功返回；
 * 2) 流式与带外部 signal 的非流式都有内部超时；
 * 3) 续写/OOC 阶段 abort 必须向上传播，不返回半截成功、不保存迟到回复。 */
const fs = require("fs"), path = require("path"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const enc = new TextEncoder();

function netCtx(fetchImpl, cfgTimeoutMs){
  const store = {};
  const ctx = { console, JSON, Math, Date, Object, Array, String, Number, RegExp, Promise,
    parseInt, parseFloat, isFinite, isNaN, setTimeout, clearTimeout,
    TextDecoder, TextEncoder, AbortController, AbortSignal, Error, TypeError,
    localStorage: { getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    window: {}, fetch: (u, o) => String(u).indexOf('build-info.json') >= 0 ? Promise.resolve({ json: async () => ({}) }) : fetchImpl(u, o) };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(WWW, "rp/ailog.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(WWW, "rp/chat.js"), "utf8"), ctx);
  ctx.__NET = vm.runInContext("RP_NET", ctx);
  ctx.__CFG = { base: "https://gw.example/v1", key: "k", model: "m", timeoutMs: cfgTimeoutMs || 300000 };
  return ctx;
}
function sseResponse(blocks){
  const payload = blocks.join("");
  let sent = false;
  return { ok: true, status: 200, body: { getReader: () => ({ read: async () => {
    if(sent) return { done: true };
    sent = true;
    return { done: false, value: enc.encode(payload) };
  } }) } };
}
function abortErr(){ const e = new Error("The operation was aborted"); e.name = "AbortError"; return e; }
function waitAbort(sig){ return new Promise((_, rej) => {
  const guard = setTimeout(() => rej(new Error("请求挂起未收束")), 300);
  if(sig && sig.aborted){ clearTimeout(guard); return rej(abortErr()); }
  if(sig) sig.addEventListener("abort", () => { clearTimeout(guard); rej(abortErr()); });
}); }

(async () => {
  /* 1a. 无 finish_reason / 无 [DONE] 的短半截流必须失败 */
  {
    const ctx = netCtx(async () => sseResponse([
      'data: {"choices":[{"delta":{"content":"只写了一半"}}]}\n\n',
    ]));
    let out = null, err = null, toks = "";
    try { out = await ctx.__NET.stream(ctx.__CFG, [{role:"user",content:"hi"}], {}, x => { toks += x; }); }
    catch(e){ err = e; }
    t("半截流不返回成功文本", !out && !!err && /流式|中断|结束/.test(String(err.message)));
    t("半截流已吐 token 仍拒绝", toks === "只写了一半");
  }
  /* 1b. JSON 坏块必须失败 */
  {
    const ctx = netCtx(async () => sseResponse([
      'data: {"choices":[{"delta":{"content":"前"}}]}\n\n',
      'data: {broken-json\n\n',
      'data: [DONE]\n\n',
    ]));
    let out = null, err = null;
    try { out = await ctx.__NET.stream(ctx.__CFG, [{role:"user",content:"hi"}], {}, () => {}); }
    catch(e){ err = e; }
    t("流式 JSON 坏块判损坏不静默跳过", !out && !!err);
  }
  /* 1c. HTTP 200 里的 error 事件必须失败 */
  {
    const ctx = netCtx(async () => sseResponse([
      'event: error\ndata: {"error":{"message":"upstream died"}}\n\n',
    ]));
    let out = null, err = null;
    try { out = await ctx.__NET.stream(ctx.__CFG, [{role:"user",content:"hi"}], {}, () => {}); }
    catch(e){ err = e; }
    t("SSE event:error / data.error 被识别为失败", !out && !!err && /upstream died/.test(String(err.message)));
  }
  /* 1d. 正常 finish_reason=stop + [DONE] 照常返回；多行 data 兼容 */
  {
    const ctx = netCtx(async () => sseResponse([
      'data: {"choices":[{"delta":{"content":"你好"},\n',
      'data: "finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n',
    ]));
    let out = null, err = null;
    try { out = await ctx.__NET.stream(ctx.__CFG, [{role:"user",content:"hi"}], {}, () => {}); }
    catch(e){ err = e; }
    t("正常流式完成照常返回（含多行 data）", out === "你好" && !err);
  }
  /* 2a. 无外部 signal 时流式超时（cfg.timeoutMs 小） */
  {
    let sawAbort = false;
    const ctx = netCtx((url, opt) => {
      if(opt && opt.signal) opt.signal.addEventListener("abort", () => { sawAbort = true; });
      return waitAbort(opt && opt.signal);
    }, 40);
    const t0 = Date.now(); let err = null, out = null;
    try { out = await ctx.__NET.stream(ctx.__CFG, [{role:"user",content:"hi"}], {}, () => {}); }
    catch(e){ err = e; }
    t("流式僵死连接被超时打断", !out && !!err && Date.now() - t0 < 2000 && /接口超时/.test(String(err.message)));
    t("流式超时确实 abort 底层请求", sawAbort);
  }
  /* 2b. 带外部 signal 时非流式仍保留内部超时 */
  {
    let sawAbort = false;
    const ctx = netCtx((url, opt) => {
      if(opt && opt.signal) opt.signal.addEventListener("abort", () => { sawAbort = true; });
      return waitAbort(opt && opt.signal);
    }, 40);
    const ac = new AbortController();
    const t0 = Date.now(); let err = null, out = null;
    try { out = await ctx.__NET.complete(ctx.__CFG, [{role:"user",content:"hi"}], 0.8, null, {signal: ac.signal}); }
    catch(e){ err = e; }
    t("带外部 signal 的非流式仍会被内部超时打断", !out && !!err && Date.now() - t0 < 2000 && /接口超时/.test(String(err.message)));
    t("外部 signal 未触发时不误报取消", !ac.signal.aborted && sawAbort);
  }
  /* 3a. 续写阶段外部 abort 必须向上抛，不能吞掉后返回半截正文 */
  {
    const ac = new AbortController();
    let call = 0;
    const ctx = netCtx((url, opt) => {
      call++;
      const body = JSON.parse(opt.body);
      if(body.stream){
        return Promise.resolve(sseResponse([
          'data: {"choices":[{"delta":{"content":"这是被截断的半截正文"},"finish_reason":"length"}]}\n\n',
          'data: [DONE]\n\n',
        ]));
      }
      setTimeout(() => ac.abort(), 10);
      return waitAbort(opt && opt.signal);
    }, 5000);
    let out = null, err = null;
    try { out = await ctx.__NET.stream(ctx.__CFG, [{role:"user",content:"hi"}], {signal: ac.signal}, () => {}); }
    catch(e){ err = e; }
    t("续写阶段 abort 不被 catch 吞掉", !out && !!err && err.name === "AbortError");
    t("续写阶段确实发出了续写请求", call === 2);
  }
  /* 3b. 单聊 OOC 阶段取消：不保存迟到重写结果 */
  {
    const sb = { console, JSON, Math, Date, Object, Array, String, Number, RegExp, Promise,
      parseInt, parseFloat, isFinite, isNaN, setTimeout, clearTimeout, setInterval, clearInterval,
      TextDecoder, TextEncoder, AbortController, AbortSignal, URL, Map, Set, WeakMap, Symbol, Error, TypeError,
      localStorage: (() => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null,
        setItem: (k,v) => m.set(k,String(v)), removeItem: k => m.delete(k) }; })(),
      navigator: { userAgent: "test" }, location: { href: "http://localhost/" } };
    const ac = new AbortController();
    let oocCall = 0, streamAbort = null;
    sb.fetch = async (url, opt) => {
      if(String(url).indexOf('build-info.json') >= 0) return { json: async () => ({}) };
      const b = opt && opt.body ? JSON.parse(opt.body) : {};
      if(b.stream){
        return sseResponse([
          'data: {"choices":[{"delta":{"content":"你站起身来走了出去。"},"finish_reason":"stop"}]}\n\n',
          'data: [DONE]\n\n',
        ]);
      }
      oocCall++;
      streamAbort = opt && opt.signal;
      setTimeout(() => ac.abort(), 10);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve({ ok: true, status: 200,
          json: async () => ({ choices: [{ message: { content: "重写后的台词" }, finish_reason: "stop" }] }) }), 60);
        if(opt && opt.signal) opt.signal.addEventListener("abort", () => {
          clearTimeout(timer); reject(abortErr());
        });
      });
    };
    vm.createContext(sb); sb.window = sb; sb.globalThis = sb; sb.self = sb;
    const files = ["rp/escutil.js", "data.js", "data/run_qinganlu.js",
      "rp/lorebook.js", "rp/prompt.js", "rp/preset.js", "rp/persona.js",
      "rp/warn.js", "rp/memory.js", "rp/apex.js", "rp/tasks.js", "rp/ooc.js"];
    for(const f of files) vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), sb, { filename: f });
    /* 强制 OOC 命中一次，重写返回 null */
    vm.runInContext("var __hit = 0; RP_OOC.check = function(s){ if(s && s.indexOf('重写后的台词') >= 0) return null; return { id:'user-action', reason:'替用户行动' }; };", sb);
    vm.runInContext(fs.readFileSync(path.join(WWW, "rp/chat.js"), "utf8"), sb, { filename: "rp/chat.js" });
    const RP = vm.runInContext("RP", sb);
    const CFG = { base: "http://x/v1", key: "k", model: "m", maxContext: 8192, summaryModel: "" };
    const r = await RP.send("qinganlu", "凌安", "你好", {
      cfg: CFG, history: [], temperature: 0.9, maxTokens: 2000,
      budget: { maxContext: 8192, response: 2000, preset: "classic" },
      onToken: () => {}, signal: ac.signal,
    });
    t("单聊 OOC 重写透传本轮 signal", oocCall === 1 && !!streamAbort);
    t("OOC 阶段取消返回 aborted 且不落 assistant 消息", r && r.aborted === true &&
      !(r.history || []).some(m => m.role === "assistant" && /重写后的台词/.test(String(m.content || ""))));
  }
  console.log(`stream_p0: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("FATAL", e && e.stack || e); process.exit(1); });
