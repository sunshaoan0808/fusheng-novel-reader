/* Chat HUD polish: stale async shuffle must not resurrect an option card after the message changed. */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { appSource } = require("./lib_appsrc.js");
const src = appSource(WWW);
let pass = 0, fail = 0;
const t = (name, cond) => cond ? pass++ : (fail++, console.log("FAIL:", name));

function extract(src, name){
  const re = new RegExp("(?:function\\s+" + name + "|(?:let|const|var)\\s+" + name + "\\s*=\\s*function)\\s*\\(");
  const m = src.match(re); if(!m) throw new Error("not found: " + name);
  const j = src.indexOf("{", m.index); let depth = 0;
  for(let i = j; i < src.length; i++){
    if(src[i] === "{") depth++;
    else if(src[i] === "}" && --depth === 0) return src.slice(m.index, i + 1);
  }
  throw new Error("unbalanced: " + name);
}
function extractAssign(src, name){
  const re = new RegExp("window\\." + name + "\\s*=\\s*(async\\s+function\\s*\\()");
  const m = src.match(re); if(!m) throw new Error("not found: window." + name);
  const start = m.index + m[0].length - m[1].length;
  const j = src.indexOf("{", start); let depth = 0;
  for(let i = j; i < src.length; i++){
    if(src[i] === "{") depth++;
    else if(src[i] === "}" && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error("unbalanced: " + name);
}

const state = { hist: [], pending: [], saves: 0, toasts: [] };
const ctx = { console, window: {}, __optShuffleBusy: null };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx);
vm.runInContext("var esc = escH;", ctx);
["parseOptCard", "parseSuotCard", "parsePlainOptCard", "parseOptionsCard", "parseRoleplayCard", "parseAnyOptCard", "optShuffleApplyContent"]
  .forEach(n => vm.runInContext(extract(src, n), ctx));
ctx.chatHistKey = () => "k";
ctx.getHist = () => state.hist;
ctx.saveHist = (k, h) => { state.hist = h; state.saves++; };
ctx.getCfg = () => ({key:"k", base:"https://llm.test", model:"m"});
ctx.getRpCfg = () => ({temperature: 0.9});
ctx.rpToast = msg => state.toasts.push(String(msg));
ctx.renderChat = () => {};
ctx.RP_NET = { complete: () => new Promise((resolve, reject) => state.pending.push({resolve, reject})) };
ctx.optShuffleMessages = () => [{role:"user", content:"prompt"}];
vm.runInContext("var shuffleOpts = " + extractAssign(src, "shuffleOpts") + ";", ctx);

state.hist = [{role:"assistant", mid:"m1", content:"正文。\n\n<small>请选择：\n1. 旧甲\n2. 旧乙\n</small>"}];
const p = ctx.shuffleOpts(0, {disabled:false, textContent:"换一批", isConnected:true});
state.hist[0].content = "用户刚刚编辑过的正文，已经没有选项卡。";
state.pending[0].resolve("<small>请选择：\n1. 新甲\n2. 新乙\n</small>");

p.then(() => {
  t("异步期间消息被修改时不写回新选项", state.saves === 0);
  t("异步期间消息内容不被覆盖", state.hist[0].content === "用户刚刚编辑过的正文，已经没有选项卡。");
  t("异步竞态给出失败提示", state.toasts.some(x => x.indexOf("失败") >= 0));
  console.log(`\\nchathud: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
}).catch(err => { console.error(err); process.exit(1); });
