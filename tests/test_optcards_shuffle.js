/* 剧情选项卡「换一批」运行时（2026-12-13）
 * 用户追加需求：点一次重新生成一批新选项，可一直换；不消耗剧情轮次、不进历史；
 * 生成中防重复点击；失败可重试。
 * 本文件在 vm 里跑真实的 shuffleOpts：
 *   - 只替换同一条 AI 消息里的选项块，历史条数不变、不调用 sendChatText；
 *   - 生成中第二次点击被锁住（只发一次请求）；
 *   - 模型返回不成卡 / 请求失败 -> 提示重试且按钮恢复；
 *   - 用户消息不提供换一批。
 * 负例优先：修复前无 shuffleOpts，本文件应红。
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { appSource } = require("./lib_appsrc.js");
const appSrc = appSource(WWW);
const plotSrc = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
const chatSrc = fs.readFileSync(WWW + "/rp/chat.js", "utf8");

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function extract(src, name){
  const re = new RegExp("(?:function\\s+" + name + "|(?:let|const|var)\\s+" + name + "\\s*=\\s*function)\\s*\\(");
  const m = src.match(re);
  if(!m) throw new Error("not found: " + name);
  const j = src.indexOf("{", m.index);
  let depth = 0;
  for(let k = j; k < src.length; k++){
    if(src[k] === "{") depth++;
    else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k + 1); }
  }
  throw new Error("unbalanced: " + name);
}
/* window.shuffleOpts = async function(...){...}; */
function extractAssign(src, name){
  const re = new RegExp("window\\." + name + "\\s*=\\s*(async\\s+function\\s*\\()");
  const m = src.match(re);
  if(!m) throw new Error("not found: window." + name);
  const start = m.index + m[0].length - m[1].length;
  const j = src.indexOf("{", start);
  let depth = 0;
  for(let k = j; k < src.length; k++){
    if(src[k] === "{") depth++;
    else if(src[k] === "}"){ depth--; if(!depth) return src.slice(start, k + 1); }
  }
  throw new Error("unbalanced: window." + name);
}

const ctx = { console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx);
vm.runInContext("var esc = escH;", ctx);
["parseOptCard", "parseSuotCard", "parsePlainOptCard", "parseAnyOptCard",
 "optShuffleApplyContent"].forEach((n) => vm.runInContext(extract(appSrc, n), ctx));

const em = chatSrc.match(/var OPT_NUM_EMOJI = ([^;]+);/);
const cnm = chatSrc.match(/var OPT_NUM_CN = ([^;]+);/);
const mm = chatSrc.match(/var OPT_MOODS = (\{[\s\S]*?\n\});/);
vm.runInContext("var OPT_NUM_EMOJI = " + em[1] + ";", ctx);
vm.runInContext("var OPT_NUM_CN = " + cnm[1] + ";", ctx);
vm.runInContext("var OPT_MOODS = " + mm[1] + ";", ctx);
vm.runInContext(extract(chatSrc, "optCardsInstr"), ctx);
vm.runInContext(extract(plotSrc, "optShuffleMessages"), ctx);

const state = {
  hist: [], toasts: [], saveCalls: 0, renderCalls: 0, sendCalls: 0,
  completeCalls: 0, completeArgs: null, pending: [],
};
ctx.window = ctx;
ctx.__optShuffleBusy = null;
ctx.chatHistKey = () => "nd_chat_test";
ctx.getHist = () => state.hist;
ctx.saveHist = (k, h) => { state.hist = h; state.saveCalls++; };
ctx.getCfg = () => ({ base:"https://llm.test/v1", key:"k", model:"m" });
ctx.getRpCfg = () => ({ optMood:"none", temperature:0.9 });
ctx.rpToast = (m) => state.toasts.push(String(m));
ctx.renderChat = () => { state.renderCalls++; };
ctx.sendChatText = () => { state.sendCalls++; };
ctx.RP_NET = { complete: function(){
  state.completeCalls++;
  state.completeArgs = arguments;
  return new Promise((res, rej) => state.pending.push({ res, rej }));
}};
vm.runInContext("var shuffleOpts = " + extractAssign(appSrc, "shuffleOpts") + ";", ctx);
const btn = () => ({ disabled:false, textContent:"🎲 换一批", isConnected:true });
const reset = () => {
  state.hist = [{ role:"assistant", mid:"m1", content:"正文还在。\n\n<small>请选择：\n1️⃣ 旧甲\n2️⃣ 旧乙\n</small>" }];
  state.toasts = []; state.saveCalls = 0; state.renderCalls = 0; state.sendCalls = 0;
  state.completeCalls = 0; state.completeArgs = null; state.pending = [];
};

(async () => {
  /* 成功 + 并发锁 */
  reset();
  const b1 = btn();
  const p1 = ctx.shuffleOpts(0, b1);
  const p2 = ctx.shuffleOpts(0, b1); /* 生成中连点 */
  await Promise.resolve();
  t("生成中第二次点击被锁住（只有一次请求）", state.completeCalls === 1);
  t("生成中按钮禁用且改文案", b1.disabled === true && b1.textContent.indexOf("换一批中") >= 0);
  t("换一批请求带 optshuffle 标记", state.completeArgs[4] && state.completeArgs[4].tag === "optshuffle");
  t("换一批 prompt 含上一批选项", String(state.completeArgs[1][1].content).indexOf("旧甲") >= 0
    && String(state.completeArgs[1][1].content).indexOf("【换一批】") >= 0);

  state.pending[0].res("<small>请选择：\n1️⃣ 新甲\n2️⃣ 新乙\n</small>");
  await p1; await p2;
  t("成功后替换旧选项", state.hist[0].content.indexOf("新甲") >= 0
    && state.hist[0].content.indexOf("旧甲") < 0 && state.hist[0].content.indexOf("正文还在。") === 0);
  t("换一批不新增历史条数", state.hist.length === 1);
  t("换一批不调用发送管线（不消耗剧情轮次）", state.sendCalls === 0);
  t("成功后保存并重渲染", state.saveCalls === 1 && state.renderCalls === 1);
  t("结束后按钮恢复", b1.disabled === false && b1.textContent.indexOf("换一批") >= 0);
  t("结束后释放锁", ctx.__optShuffleBusy === null);

  /* 失败可重试 */
  reset();
  const b2 = btn();
  const pf = ctx.shuffleOpts(0, b2);
  await Promise.resolve();
  state.pending[0].rej(new Error("接口 500"));
  await pf;
  t("失败给出重试提示", state.toasts.some(x => x.indexOf("失败") >= 0 && x.indexOf("重试") >= 0));
  t("失败后按钮恢复可重试", b2.disabled === false && state.hist[0].content.indexOf("旧甲") >= 0);
  t("失败后释放锁", ctx.__optShuffleBusy === null);

  /* 模型返回不成卡：按失败处理，不写坏历史 */
  reset();
  const b3 = btn();
  const pn = ctx.shuffleOpts(0, b3);
  await Promise.resolve();
  state.pending[0].res("好的，这是新选项：随便聊聊吧");
  await pn;
  t("模型没按格式返回时按失败处理", state.toasts.some(x => x.indexOf("失败") >= 0)
    && state.hist[0].content.indexOf("旧甲") >= 0 && state.saveCalls === 0);

  /* 非 assistant / 无卡片：直接忽略，不发请求 */
  reset();
  state.hist = [{ role:"user", content:"你好" }];
  await ctx.shuffleOpts(0, btn());
  t("用户消息不提供换一批", state.completeCalls === 0);

  console.log(`\noptcards_shuffle: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
