/* chatrecfix 回归：历史读守卫要等待 warmCache，超时后才报错，并区分错误类型。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const app = fs.readFileSync("www/app.js", "utf8");
const group = fs.readFileSync("www/js/app_group.js", "utf8");
function extractFunction(src, name){
  const re = new RegExp("(?:async\\s+)?function\\s+" + name + "\\s*\\(");
  const m = re.exec(src);
  if(!m) throw new Error("not found: " + name);
  let i = src.indexOf("{", m.index), depth = 0;
  for(let j = i; j < src.length; j++){
    if(src[j] === "{") depth++;
    else if(src[j] === "}" && --depth === 0) return src.slice(m.index, j + 1);
  }
  throw new Error("unterminated: " + name);
}
const kind = extractFunction(group, "chatHistErrorKind");
const helper = extractFunction(group, "readChatHistWithWarmup");
const text = extractFunction(group, "chatHistReadErrorText");
const ctx = {
  console,
  setTimeout,
  clearTimeout,
  window: {},
  getHist: ()=>{ throw new Error("HIST_NOT_WARMED"); },
  RP_STORE: { warmCache: ()=>Promise.resolve() },
};
vm.createContext(ctx);
vm.runInContext(kind + "\n" + helper + "\n" + text, ctx);
const run = (code)=>vm.runInContext(code, ctx);

(async()=>{
  let pass = 0, fail = 0;
  const t = (name, condition)=> condition ? pass++ : (fail++, console.log("FAIL:", name));
  t("群聊守卫等待 warmCache", group.includes("const __ghRead = await readChatHistWithWarmup(k)"));
  t("穿越守卫等待 warmCache", app.includes("const __thRead = await readChatHistWithWarmup(k)"));
  t("两处守卫失败都不调用 saveHist", !/const __(?:gh|th)Read[\\s\\S]{0,500}if\(!__\w+Read\.ok\)[\\s\\S]{0,500}saveHist/.test(group + app));

  let attempts = 0, writes = 0;
  ctx.window.__rpWarmCachePromise = new Promise(resolve=>setTimeout(resolve, 25));
  ctx.getHist = ()=>{
    attempts++;
    if(attempts === 1) throw new Error("HIST_NOT_WARMED");
    return [{content:"旧历史"}];
  };
  let result = await run("readChatHistWithWarmup('nd_chat_r1_林黛玉', {maxWait: 200})");
  t("预热未完成时等待后读到历史", result.ok && result.history[0].content === "旧历史" && attempts >= 2);
  t("预热等待路径不写历史", writes === 0);

  ctx.getHist = ()=>{ throw new Error("HIST_PARSE_FAIL"); };
  result = await run("readChatHistWithWarmup('k', {maxWait: 20})");
  t("JSON 损坏分类", !result.ok && result.kind === "parse" && run("chatHistReadErrorText({message:'HIST_PARSE_FAIL'})").includes("JSON 解析失败"));

  ctx.getHist = ()=>{ const e = new Error("quota"); e.name = "QuotaExceededError"; throw e; };
  result = await run("readChatHistWithWarmup('k', {maxWait: 20})");
  t("配额错误分类", !result.ok && result.kind === "quota" && run("chatHistReadErrorText({name:'QuotaExceededError', message:'quota'})").includes("存储空间不足"));

  ctx.getHist = ()=>{ throw new Error("device unavailable"); };
  result = await run("readChatHistWithWarmup('k', {maxWait: 20})");
  t("未知存储错误分类", !result.ok && result.kind === "unknown" && run("chatHistReadErrorText({message:'device unavailable'})").includes("存储读取异常"));

  ctx.window.__rpWarmCachePromise = new Promise(()=>{});
  ctx.getHist = ()=>{ throw new Error("HIST_NOT_WARMED"); };
  result = await run("readChatHistWithWarmup('k', {maxWait: 35, interval: 5})");
  t("预热超时才报错", !result.ok && result.kind === "warmup");
  t("预热超时不写历史", writes === 0);

  console.log(`chatrecfix: pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
})().catch(e=>{ console.error(e.stack || e); process.exit(1); });
