/* 回归 (2026-01-01): 主模型拒答时静默切换 Kimi/Nemotron，拒答不落历史不上屏。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const enc = new TextEncoder();

function makeSandbox(map, calls){
  const sb = { console, JSON, Math, Date, Object, Array, String, Number, RegExp,
    parseInt, parseFloat, isFinite, setTimeout, clearTimeout, TextDecoder, TextEncoder,
    AbortController,
    fetch: async (url, opt) => {
      const body = JSON.parse(opt.body);
      calls.push(body.model);
      const text = map[body.model] || "(missing:" + body.model + ")";
      if(body.stream){
        const sse = 'data: ' + JSON.stringify({choices:[{delta:{content:text},finish_reason:null}]}) + '\n\n'
          + 'data: ' + JSON.stringify({choices:[{delta:{},finish_reason:"stop"}]}) + '\n\n'
          + 'data: [DONE]\n\n';
        let sent = false;
        return { ok: true, body: { getReader: () => ({ read: async () => {
          if(sent) return {done:true};
          sent = true;
          return {done:false, value:enc.encode(sse)};
        } }) } };
      }
      return { ok: true, json: async () => ({choices:[{message:{content:text},finish_reason:"stop"}]}) };
    },
  };
  vm.createContext(sb); sb.window = sb; sb.globalThis = sb;
  vm.runInContext(fs.readFileSync(WWW + "/rp/chat.js", "utf8"), sb, { filename: "chat.js" });
  vm.runInContext("globalThis.RP_NET = RP_NET;", sb);
  return sb;
}

(async () => {
  const refusalDS = "这个方向我不能写——场景涉及对无意识者的性行为，我不会继续。";
  const refusalKimi = "抱歉，这个我没办法写。这段内容要求描写性侵，我不能提供。";
  const story = "夜色压在她肩上，屋里只剩暖气片的轻响。".repeat(24);
  const cfg = {base:"http://x/v1", key:"k", model:"deepseek/deepseek-v4.1-flash",
    refusalFallback:"kimi-k3.2-flash,nemotron-3-ultra"};

  /* 1. 拒答识别：不误伤正文/对白 */
  let sb = makeSandbox({}, []);
  const isRef = sb.RP_NET.isRefusal;
  t("识别 DeepSeek 拒答", isRef(refusalDS));
  t("识别 Kimi 拒答", isRef("不能续写对昏迷、被下药者的性侵细节。可以改写为……"));
  t("识别英文拒答", isRef("I can't write that scene."));
  t("不误伤正文", !isRef("我握紧门把，没有回头。"));
  t("不误伤第一人称不能动", !isRef("我不能动，只能听着外面越来越近的脚步声。"));
  t("不误伤引号对白", !isRef("“我不能写。”她把笔放下。"));
  t("不误伤长正文", !isRef("抱歉，这不是我的错。".repeat(70)));

  /* 2. 流式：DS 拒 → Kimi 拒 → Nemo 出正文；回调只收到正文 */
  let calls = [];
  sb = makeSandbox({
    "deepseek/deepseek-v4.1-flash": refusalDS,
    "kimi-k3.2-flash": refusalKimi,
    "nemotron-3-ultra": story
  }, calls);
  let tokens = "";
  let out = await sb.RP_NET.streamWithFallback(cfg, [{role:"user",content:"写"}], {temperature:0.9, stream:true}, t => { tokens += t; });
  t("三模型按顺序尝试", calls.join(",") === "deepseek/deepseek-v4.1-flash,kimi-k3.2-flash,nemotron-3-ultra");
  t("最终返回正文", out === story);
  t("回调只收到正文", tokens === story);
  t("回调不含拒答", tokens.indexOf("我不能写") < 0 && tokens.indexOf("抱歉") < 0);

  /* 3. 非流式（预填模式）：同样跳过拒答 */
  calls = [];
  sb = makeSandbox({
    "deepseek/deepseek-v4.1-flash": refusalDS,
    "kimi-k3.2-flash": refusalKimi,
    "nemotron-3-ultra": story
  }, calls);
  out = await sb.RP_NET.completeWithFallback(cfg, [{role:"user",content:"写"}], 0.9, null, {});
  t("非流式最终返回正文", out === story);
  t("非流式按顺序尝试", calls.join(",") === "deepseek/deepseek-v4.1-flash,kimi-k3.2-flash,nemotron-3-ultra");

  /* 4. 主模型正常时不触发备用，且无需缓冲整段 */
  calls = [];
  sb = makeSandbox({"deepseek/deepseek-v4.1-flash": story}, calls);
  tokens = "";
  out = await sb.RP_NET.streamWithFallback({base:"http://x/v1", key:"k", model:"deepseek/deepseek-v4.1-flash",
    refusalFallback:"kimi-k3.2-flash,nemotron-3-ultra"}, [{role:"user",content:"写"}], {temperature:0.9, stream:true}, t => { tokens += t; });
  t("主模型正常只打一次", calls.length === 1 && calls[0] === "deepseek/deepseek-v4.1-flash");
  t("正常路径正文完整", out === story && tokens === story);

  /* 5. 全部拒答：抛出 __allRefused，且没有任何拒答文本透传 */
  calls = [];
  sb = makeSandbox({
    "deepseek/deepseek-v4.1-flash": refusalDS,
    "kimi-k3.2-flash": refusalKimi,
    "nemotron-3-ultra": refusalDS
  }, calls);
  tokens = "";
  let allRefused = false;
  try {
    await sb.RP_NET.streamWithFallback(cfg, [{role:"user",content:"写"}], {temperature:0.9, stream:true}, t => { tokens += t; });
  } catch(e){ allRefused = !!(e && e.__allRefused); }
  t("全拒答抛出 __allRefused", allRefused);
  t("全拒答无文本透传", tokens === "");

  /* 6. 默认配置带兜底链 */
  const core = fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8");
  t("getRpCfg 默认含 refusalFallback", /refusalFallback:\s*"kimi-k3\.2-flash,nemotron-3-ultra"/.test(core));
  t("send 使用 streamWithFallback", fs.readFileSync(WWW + "/rp/chat.js", "utf8").indexOf("RP_NET.streamWithFallback") >= 0);

  console.log(`test_refusal_fallback: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("FATAL", e && e.stack || e); process.exit(1); });
