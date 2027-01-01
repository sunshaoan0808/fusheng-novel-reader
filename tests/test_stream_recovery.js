/* P0 流式中断自动恢复验收：
 * 1) RP_NET.stream 出错时把已输出的半截正文挂到 error.partial；
 * 2) 穿越 sendTraverse 收到带 partial 的中断后，自动非流式续写一次并拼接，
 *    不重复已有正文、不重复用户消息、消息带 autoRetry 标记；
 * 3) 续写也失败时保留半截正文，不落 ghost 错误；
 * 4) 401/402 等不可重试错误不触发续写，仍走原失败路径；
 * 5) 流式读取空闲超时能打断僵死 reader。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const src = p => fs.readFileSync(p, "utf8");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function extractFn(s, name){
  const m = s.match(new RegExp("(?:async\\s+)?function\\s+" + name + "\\s*\\("));
  if(!m) throw new Error("not found: " + name);
  let j = s.indexOf("{", m.index), depth = 0;
  for(let k = j; k < s.length; k++){
    if(s[k] === "{") depth++;
    else if(s[k] === "}"){ depth--; if(!depth) return s.slice(m.index, k + 1); }
  }
  throw new Error("unclosed: " + name);
}

(async () => {
  /* ---------- 1. 传输层：中断错误携带 partial；空闲超时 ---------- */
  const enc = new TextEncoder();
  const netCtx = { console, JSON, Math, Date, Object, Array, String, Number, RegExp, Error,
    parseInt, parseFloat, isFinite, setTimeout, clearTimeout, TextDecoder, TextEncoder, AbortController,
    localStorage: { getItem: () => null, setItem(){}, removeItem(){} }, window: {} };
  netCtx.globalThis = netCtx; vm.createContext(netCtx);
  let reads = 0;
  netCtx.fetch = async () => ({ ok: true, body: { getReader: () => ({ read: async () => {
    reads++;
    if(reads === 1) return { done: false, value: enc.encode('data: {"choices":[{"delta":{"content":"半截正文"}}]}\n\n') };
    throw new Error("terminated");
  } }) } });
  vm.runInContext(src(WWW + "/rp/ailog.js"), netCtx);
  vm.runInContext(src(WWW + "/rp/chat.js"), netCtx);
  const NET = vm.runInContext("RP_NET", netCtx);
  let err1 = null;
  try{ await NET.stream({ base: "https://x/v1", key: "k", model: "m" }, [{ role: "user", content: "q" }], { temperature: 0.8 }, () => {}); }
  catch(e){ err1 = e; }
  t("流式中断错误带 partial", !!err1 && err1.partial === "半截正文");

  let timedOut = null;
  netCtx.fetch = (url, opt) => Promise.resolve({ ok: true, body: { getReader: () => ({ read: () => new Promise((res, rej) => {
    if(opt && opt.signal) opt.signal.addEventListener("abort", () => { const e = new Error("aborted"); e.name = "AbortError"; rej(e); });
  }) }) } });
  try{ await NET.stream({ base: "https://x/v1", key: "k", model: "m", streamIdleMs: 25 }, [{ role: "user", content: "q" }], { temperature: 0.8 }, () => {}); }
  catch(e){ timedOut = e; }
  t("流式读取空闲超时打断僵死连接", !!timedOut && timedOut.timedOut === true && /流式读取超时/.test(timedOut.message));

  /* ---------- 2. sendTraverse：半截中断 -> 非流式续写并拼接 ---------- */
  const chatSrc = src(WWW + "/rp/chat.js");
  function makeHost(streamFn, completeFn){
    const trav = { id: "t1", mode: "soul", worldKind: "book", worldId: "r1",
      worldName: "清安录", anchorTitle: "北桥", charName: "凌清寒" };
    const calls = [];
    const ctx = { console, Date, setTimeout, clearTimeout, JSON, Math, Object, Array, String, Number, RegExp, Error,
      parseInt, parseFloat, isFinite,
      localStorage: { getItem: () => null, setItem(){}, removeItem(){} },
      RP_TRAVERSE: {
        get: id => id === "t1" ? trav : null,
        travCard: () => null,
        buildMessages: (tv, cfg, b) => ({ messages: [{ role: "system", content: "" }, ...(cfg.history || [])], preview: "", stats: {} }),
        parseWsBlock: t2 => ({ patch: null, clean: t2 }),
        getState: () => ({}), saveState(){}, mergeState: s => s,
      },
      RP_NET: {
        stream: async (cfg, ms, o, onToken) => { calls.push("stream"); return await streamFn(onToken, calls); },
        complete: async (cfg, ms) => { calls.push("complete"); return await completeFn(ms, calls); },
      },
      RP_MEM: { maybeAnalyze: async() => {}, renderBudgeted: () => ({ text: "" }), renderPrompt: () => "", get: () => ({}) },
      RP_TASKS: { renderPrompt: () => "" }, userLore: () => [], mapHistory: h => h,
      newMsg: (role, content) => ({ role, content, ts: Date.now() }),
      tagUserMsg: m => m, applyRegex: r => r, getRegex: () => [], travRegexName: () => "",
      cardTempOf: (c, t2) => t2,
      errNotice: c => ({ role: "assistant", content: c, ghost: true, ts: Date.now() }),
      errTextFor: e => "⚠️ " + (e && e.message || e),
      selfcheckSeparatePrepare: () => {},
    };
    vm.createContext(ctx);
    vm.runInContext(extractFn(chatSrc, "sendTraverse"), ctx);
    return { ctx, calls, send: vm.runInContext("sendTraverse", ctx) };
  }

  {
    let contMessages = null;
    const h1 = makeHost(
      (onToken) => {
        onToken("夜色沉下来，");
        const e = new Error("terminated"); e.partial = "夜色沉下来，"; throw e;
      },
      (ms) => { contMessages = ms; return "她关上了窗，屋里只剩灯火。"; }
    );
    const hist = [];
    const tokens = [];
    const r = await h1.send("t1", "走近她", { history: hist, cfg: {}, stream: true, onToken: t2 => tokens.push(t2) });
    const last = r.history[r.history.length - 1];
    t("中断后续写拼接为完整正文", last && last.role === "assistant" && last.content === "夜色沉下来，她关上了窗，屋里只剩灯火。");
    t("续写请求带半截 assistant 与续写指令", Array.isArray(contMessages) && contMessages.some(m => m.role === "assistant" && m.content === "夜色沉下来，") && contMessages.some(m => /从断点继续写完/.test(m.content || "")));
    t("续写补完 token 被追加给 UI", tokens.join("") === "夜色沉下来，她关上了窗，屋里只剩灯火。");
    t("消息带 autoRetry 标记", last && last.autoRetry === true);
    t("流式中断+续写只请求一次 complete", h1.calls.filter(x => x === "complete").length === 1);
    t("用户消息不重复", r.history.filter(m => m.role === "user" && m.content === "走近她").length === 1);
  }

  /* ---------- 3. 续写失败：保留半截正文，不落 ghost ---------- */
  {
    const h2 = makeHost(
      (onToken) => { onToken("她抬手挡住风，"); const e = new Error("network down"); e.partial = "她抬手挡住风，"; throw e; },
      () => { throw new Error("continuation failed"); }
    );
    const r = await h2.send("t1", "继续", { history: [], cfg: {}, stream: true });
    const last = r.history[r.history.length - 1];
    t("续写失败仍保留半截正文", last && last.role === "assistant" && last.content === "她抬手挡住风，" && last.autoRetry === true);
    t("续写失败不落 ghost 错误", !r.history.some(m => m.ghost));
  }

  /* ---------- 4. 不可重试状态码不续写 ---------- */
  {
    const h3 = makeHost(
      async () => { const e = new Error("接口返回 401"); e.status = 401; throw e; },
      async () => "不应被请求"
    );
    const r = await h3.send("t1", "你好", { history: [], cfg: {}, stream: true });
    t("401 不触发非流式续写", h3.calls.filter(x => x === "complete").length === 0);
    t("401 仍返回失败并落 ghost", r.failed === true && r.history.some(m => m.ghost));
  }

  /* ---------- 5. 单聊路径也接上同一套恢复 ---------- */
  const sendSrc = extractFn(chatSrc, "send");
  t("单聊 send 也有 autoRetry 续写", /autoRetry/.test(sendSrc) && /从断点继续写完/.test(sendSrc) && /am\.autoRetry = true/.test(sendSrc));
  const prefs = src(WWW + "/js/app_prefs.js");
  t("UI 名牌渲染续写标记", prefs.includes("m.autoRetry") && prefs.includes("retrytag"));

  console.log(`test_stream_recovery: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("FATAL", e && e.stack || e); process.exit(1); });
