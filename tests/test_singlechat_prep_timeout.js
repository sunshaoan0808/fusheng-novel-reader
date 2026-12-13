/* 单聊审计 P1-8 回归：记忆/APEX/自定义任务的发送前置调用没有超时与取消。
 * 旧行为：记忆分析挂起时，send 在第一处 await 永久等待（默认网络截止 300s），
 *         聊天请求根本不发出，停止按钮也取消不了。
 * 新行为：统一 withSoftTimeout（30s/20s）并透传本轮 abort signal；超时按失败
 *         处理，继续本轮聊天。
 * 测试用同步触发的假 setTimeout 模拟「到点」；旧代码没有 withSoftTimeout，
 * send 会挂住，因此 p1-8 红。
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const realSetTimeout = setTimeout;

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* 假定时器：>=1000ms 的等待立即触发（模拟软超时到点）；短等待走真实定时器 */
function fastTimeout(fn, ms){
  if(ms >= 1000){ fn(); return 0; }
  return realSetTimeout(fn, ms);
}

function mkCtx(){
  const ls = {getItem: () => null, setItem: () => {}, removeItem: () => {}};
  const ctx = {console, localStorage: ls, setTimeout: fastTimeout, clearTimeout,
    JSON, Math, Date, Object, Array, String, Number, RegExp, parseInt, parseFloat,
    AbortController};
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.__DATA__ = {runs: {r1: {novel: "测试", worldbook: [], relations: [], rp_cards: [{name: "阿绫", fields: {}}]}}};
  ctx.window.__DATA__ = ctx.__DATA__;

  const state = {completeCalls: [], streamCalls: 0, mode: "hang"};
  ctx.__state = state;
  ctx.RP_NET = {
    complete: async (cfg, msgs, temp, mo, extra) => { state.completeCalls.push(extra || null); return "ok"; },
    stream: async (cfg, msgs, opt, onToken) => { state.streamCalls++; if(onToken) onToken("好"); return "你好"; },
  };
  ctx.RP_MEM = {
    maybeAnalyze: async (r, n, h, cfg, callChat) => {
      if(state.mode === "hang") return new Promise(() => {});
      if(state.mode === "call"){ await callChat({}, [{role:"user",content:"x"}], 0); return {analyzed: true}; }
      return {analyzed: false};
    },
    renderBudgeted: () => ({text: "", pools: null, hits: null}),
    renderPrompt: () => "",
    get: () => ({}),
  };
  ctx.RP_TASKS = {
    maybeRun: async () => { if(state.mode === "hang") return new Promise(() => {}); return null; },
    renderPrompt: () => "",
  };
  ctx.RP_APEX = {
    on: () => true,
    apexFor: async () => { if(state.mode === "hang") return new Promise(() => {}); return null; },
  };
  ctx.RP_TEMPORAL = {
    retrieveTemporal: async () => { if(state.mode === "hang") return new Promise(() => {}); return null; },
  };
  ctx.RP_PERSONA = {renderText: () => "", resolve: () => ({name: "阿哲"})};
  ctx.RP_OOC = {check: () => null};
  ctx.applyRegex = s => s;
  ctx.getRegex = () => null;
  ctx.userLore = () => [];
  return ctx;
}

(async () => {
  const ctx = mkCtx();
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/prompt.js", "utf8"), ctx, {filename: "prompt.js"});
  let chatSrc = fs.readFileSync(WWW + "/rp/chat.js", "utf8");
  {
    const start = chatSrc.indexOf("const RP_NET = (function(){");
    if(start < 0) throw new Error("RP_NET block not found");
    let j = chatSrc.indexOf("{", start), depth = 0, k = j;
    for(; k < chatSrc.length; k++){
      if(chatSrc[k] === "{") depth++;
      else if(chatSrc[k] === "}"){ depth--; if(!depth) break; }
    }
    const end = chatSrc.indexOf(")();", k) + ")();".length;
    chatSrc = chatSrc.slice(0, start) + "const RP_NET = __STUB_NET__;" + chatSrc.slice(end);
  }
  ctx.__STUB_NET__ = ctx.RP_NET;
  vm.runInContext(chatSrc, ctx, {filename: "chat.js"});
  const E = code => vm.runInContext(code, ctx);

  /* 1) 四类前置调用全部挂起：发送必须仍能完成，聊天流照常发出 */
  ctx.__SIG_CTL = new AbortController();
  ctx.__SIG = ctx.__SIG_CTL.signal;
  const sendP = E(`(async()=>{
    const r = await RP.send("r1", "阿绫", "你在么？", {
      cfg:{}, history:[], budget:{maxContext:8192, response:512},
      signal: globalThis.__SIG, oocOn:false, wireZones:false
    });
    return {len: r.history ? r.history.length : -1,
            tail: r.history && r.history[r.history.length-1] && r.history[r.history.length-1].content};
  })()`);
  const raced = await Promise.race([
    sendP,
    new Promise(res => realSetTimeout(() => res("HANG"), 2000)),
  ]);
  t("记忆/APEX/任务挂起时 send 不被阻塞", raced !== "HANG");
  t("超时后聊天流仍发出", ctx.__state.streamCalls >= 1);
  t("最终历史含用户消息与回复",
    raced !== "HANG" && raced.len >= 2 && raced.tail === "你好");

  /* 2) 外部 signal 必须透传到前置 complete 调用（停止按钮可取消） */
  ctx.__state.mode = "call";
  ctx.__state.completeCalls.length = 0;
  const ext = new AbortController();
  ctx.__SIG2 = ext.signal;
  await E(`RP.send("r1", "阿绫", "再来", {
    cfg:{}, history:[], budget:{maxContext:8192, response:512},
    signal: globalThis.__SIG2, oocOn:false, wireZones:false
  })`);
  const seen = ctx.__state.completeCalls.map(e => e && e.signal).filter(Boolean);
  ext.abort();
  t("前置调用拿到可取消 signal",
    seen.length > 0 && seen.every(s => s === ext.signal || s.aborted));

  console.log(`\nsinglechat_prep_timeout: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR", e && e.stack || e); process.exit(1); });
