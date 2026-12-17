/* 可选「思考强度」快速档回归（纯 Node，零依赖）：
 *  - getRpCfg 默认 reasoningEffort=""，旧配置缺字段合并后仍为 ""
 *  - RP_NET.buildRequest：空值完全不出现 reasoning_effort key；
 *    low/medium/high 正确出现且只出现一次；opts/cfg 都可注入
 *  - 普通 send / regenerate / 补生成 / 换一批 路径的 opts 透传（注入 stub）
 *  - 设置页 select id/选项/加载/保存字段静态断言
 */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.resolve(__dirname, "..");
const WWW = fs.existsSync(path.join(ROOT, "assets/www")) ? path.join(ROOT, "assets/www") : path.join(ROOT, "www");

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function mkStore(seed){
  const m = {};
  if(seed) for(const k in seed) m[k] = String(seed[k]);
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length() { return Object.keys(m).length; },
  };
}
function extractFn(src, name){
  const re = new RegExp("(?:async\\s+)?function\\s+" + name + "\\s*\\(");
  const m = src.match(re);
  if(!m) throw new Error("not found: " + name);
  let j = src.indexOf("{", m.index), depth = 0;
  for(let k = j; k < src.length; k++){
    if(src[k] === "{") depth++;
    else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k + 1); }
  }
  throw new Error("unbalanced: " + name);
}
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

/* ================= 1. 配置默认值与旧配置合并 ================= */
{
  const coreSrc = fs.readFileSync(path.join(WWW, "js/app_chat_core.js"), "utf8");
  function loadCore(seed){
    const store = mkStore(seed ? { nd_rp_cfg_v1: JSON.stringify(seed) } : null);
    const ctx = { console, JSON, Math, Date, localStorage: store,
      setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){},
      rpToastOnce: () => {} };
    ctx.window = ctx; ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(coreSrc, ctx, { filename: "app_chat_core.js" });
    return { ctx, store };
  }
  const fresh = loadCore(null);
  t("默认配置 reasoningEffort 为空串",
    vm.runInContext("getRpCfg().reasoningEffort", fresh.ctx) === "");
  t("默认配置对象显式包含 reasoningEffort 键",
    vm.runInContext("Object.prototype.hasOwnProperty.call(getRpCfg(), 'reasoningEffort')", fresh.ctx) === true);

  const old = loadCore({ temperature: 0.8, respTokens: 2000 });
  t("旧配置缺字段合并后 reasoningEffort 为空串",
    vm.runInContext("getRpCfg().reasoningEffort", old.ctx) === "" &&
    vm.runInContext("getRpCfg().temperature", old.ctx) === 0.8);

  vm.runInContext("var _rc = getRpCfg(); _rc.reasoningEffort = 'low'; saveRpCfg(_rc);", old.ctx);
  t("reasoningEffort 保存后可读回",
    vm.runInContext("getRpCfg().reasoningEffort", old.ctx) === "low" &&
    JSON.parse(old.store.getItem("nd_rp_cfg_v1")).reasoningEffort === "low");
}

/* ================= 2. buildRequest / 请求体 ================= */
const chatSrc = fs.readFileSync(path.join(WWW, "rp/chat.js"), "utf8");
const netCtx = {
  console, JSON, Math, Date, setTimeout, clearTimeout,
  localStorage: mkStore(null),
  window: { __DATA__: { runs: { r1: { novel: "测试", worldbook: [], relations: [] } } } },
  RP_MEM: { maybeAnalyze: async () => {}, renderPrompt: () => "", get: () => ({}) },
  RP_TASKS: { maybeRun: async () => {}, renderPrompt: () => "" },
  RP_PERSONA: { renderText: () => "", resolve: () => ({}) },
  RP_OOC: { check: () => null },
  RP_PROMPT: { buildMessages: () => ({ messages: [{ role: "system", content: "" }], preview: "", stats: {} }) },
  applyRegex: s => s, getRegex: () => null,
};
netCtx.window.RP_NET = null;
netCtx.globalThis = netCtx;
vm.createContext(netCtx);
vm.runInContext(chatSrc, netCtx, { filename: "rp/chat.js" });

const NET = vm.runInContext("RP_NET", netCtx);
const RP = vm.runInContext("RP", netCtx);
const adapter = NET.adapterFor();
const baseCfg = { base: "https://gw.test/v1", key: "k", model: "deepseek-v4.1-flash" };
const msgs = [{ role: "user", content: "hi" }];
const build = (extraCfg, opts) =>
  adapter.buildRequest(Object.assign({}, baseCfg, extraCfg || {}), msgs, opts || {});

{
  const qPlain = build({}, { temperature: 0.9, maxTokens: 2000, stream: true });
  t("默认空值：请求体没有 reasoning_effort key",
    !Object.prototype.hasOwnProperty.call(qPlain.body, "reasoning_effort") &&
    JSON.stringify(qPlain.body).indexOf("reasoning_effort") < 0);
  t("默认空值：JSON 请求体与改造前完全一致",
    JSON.stringify(qPlain.body) === JSON.stringify({
      model: "deepseek-v4.1-flash", messages: msgs, temperature: 0.9,
      max_tokens: 2000, stream: true
    }));
  t("opts 显式空串：不出现 reasoning_effort",
    !Object.prototype.hasOwnProperty.call(build({}, { reasoningEffort: "" }).body, "reasoning_effort"));
  t("空值不向 /chat/completions body 注入字段",
    JSON.stringify(build({}, { reasoningEffort: "" }).body).indexOf("reasoning_effort") === -1);
}

for(const val of ["low", "medium", "high"]){
  const q = build({}, { reasoningEffort: val, temperature: 0.9 });
  const js = JSON.stringify(q.body);
  t("opts.reasoningEffort=" + val + " 正确写入请求体", q.body.reasoning_effort === val);
  t("opts.reasoningEffort=" + val + " 只出现一次",
    (js.match(/reasoning_effort/g) || []).length === 1 &&
    Object.keys(q.body).filter(k => k === "reasoning_effort").length === 1);
}
{
  const qCfg = build({ reasoningEffort: "medium" }, {});
  t("cfg.reasoningEffort 也可透传", qCfg.body.reasoning_effort === "medium");
  const qBoth = build({ reasoningEffort: "low" }, { reasoningEffort: "high" });
  t("opts 优先且同时给 opts/cfg 也不重复发两份",
    qBoth.body.reasoning_effort === "high" &&
    (JSON.stringify(qBoth.body).match(/reasoning_effort/g) || []).length === 1);
  /* 兜底注入：未显式传 opts/cfg 时，RP_NET 读取当前 getRpCfg（覆盖 director/soul 等统一下沉路径） */
  netCtx.getRpCfg = () => ({ reasoningEffort: "low" });
  const qGlobal = build({}, {});
  t("未显式传时读取 getRpCfg().reasoningEffort", qGlobal.body.reasoning_effort === "low");
  netCtx.getRpCfg = () => ({ reasoningEffort: "" });
  t("getRpCfg 为空时空值仍不发送字段",
    !Object.prototype.hasOwnProperty.call(build({}, {}).body, "reasoning_effort"));
  delete netCtx.getRpCfg;
}

/* ================= 3. 调用路径 opts 透传（可注入 stub） ================= */
(async () => {
  /* 3.1 普通 send + regenerate：替换 RP_NET 方法为可观测 stub */
  let streamOpts = null, completeExtra = null;
  NET.stream = async (cfg, messages, opts, onToken) => {
    streamOpts = opts;
    if(onToken) onToken("新回复");
    return "新回复";
  };
  NET.complete = async (cfg, messages, temp, model, extra) => {
    completeExtra = extra;
    return "补生成结果";
  };

  const sendRes = await RP.send("r1", "阿绫", "玩家消息", {
    cfg: baseCfg, history: [], reasoningEffort: "low",
    temperature: 0.9, topP: 1, maxTokens: 1000,
    oocOn: false, onToken: () => {},
  });
  t("普通 send 透传 opts.reasoningEffort",
    !!(streamOpts && streamOpts.reasoningEffort === "low") &&
    !!(sendRes && Array.isArray(sendRes.history)));

  const regenHist = [
    { role: "user", content: "玩家消息" },
    { role: "assistant", content: "旧回复", candidates: ["旧回复"], ci: 0 },
  ];
  streamOpts = null;
  const regenRes = await RP.regenerate("r1", "阿绫", {
    cfg: baseCfg, history: regenHist, reasoningEffort: "high",
    temperature: 0.9, topP: 1, maxTokens: 1000,
    oocOn: false, onToken: () => {},
  });
  t("regenerate 透传 opts.reasoningEffort",
    !!(streamOpts && streamOpts.reasoningEffort === "high") &&
    !!(regenRes && Array.isArray(regenRes.history)));

  /* 3.2 补生成（app_plotline supplementOptCards） */
  const plotSrc = fs.readFileSync(path.join(WWW, "js/app_plotline.js"), "utf8");
  let optfillExtra = null;
  const fillCtx = {
    console,
    getCfg: () => ({ base: "https://x/v1", key: "k", model: "m" }),
    getRpCfg: () => ({ reasoningEffort: "medium" }),
    RP_NET: { complete: async (cfg, messages, temp, model, extra) => {
      optfillExtra = extra;
      return "<small>\n请选择：\n1. 甲\n2. 乙\n</small>";
    }},
    optSupplementMessages: () => [{ role: "user", content: "补选项" }],
    parseAnyOptCard: () => null,
    getHistSafe: () => [],
    saveHist: () => {},
    chatHistKey: () => "k",
    renderChat: () => {},
  };
  vm.createContext(fillCtx);
  vm.runInContext(extractFn(plotSrc, "supplementOptCards"), fillCtx);
  await fillCtx.supplementOptCards("k", "m1", "正文", 4, "none", "native", false);
  t("补生成 opts 透传 reasoningEffort",
    !!(optfillExtra && optfillExtra.reasoningEffort === "medium" && optfillExtra.tag === "optfill"));

  /* 3.3 换一批（app_chat_hud shuffleOpts） */
  const hudSrc = fs.readFileSync(path.join(WWW, "js/app_chat_hud.js"), "utf8");
  let shuffleExtra = null;
  let hist = [{ role: "assistant", mid: "m1", content: "正文\n\n<small>1. 旧甲\n2. 旧乙</small>" }];
  const shuffleCtx = {
    console,
    chatHistKey: () => "k",
    getHist: () => hist,
    saveHist: (k, h) => { hist = h; },
    getCfg: () => ({ base: "https://x/v1", key: "k", model: "m" }),
    getRpCfg: () => ({ reasoningEffort: "low", temperature: 0.9, optMood: "none", optPack: "native" }),
    rpToast: () => {},
    renderChat: () => {},
    parseAnyOptCard: s => s === "新选项块"
      ? { options: ["新甲", "新乙"], full: "新选项块" }
      : { options: ["旧甲", "旧乙"], full: "旧选项块" },
    optShuffleMessages: () => [{ role: "user", content: "换一批" }],
    optShuffleApplyContent: () => "新选项块",
    RP_NET: { complete: async (cfg, messages, temp, model, extra) => {
      shuffleExtra = extra;
      return "新选项块";
    }},
  };
  shuffleCtx.window = shuffleCtx;
  vm.createContext(shuffleCtx);
  vm.runInContext("var __optShuffleBusy = null;", shuffleCtx);
  vm.runInContext("var shuffleOpts = " + extractAssign(hudSrc, "shuffleOpts") + ";", shuffleCtx);
  await shuffleCtx.shuffleOpts(0, null);
  t("换一批 opts 透传 reasoningEffort",
    !!(shuffleExtra && shuffleExtra.reasoningEffort === "low" && shuffleExtra.tag === "optshuffle"));

  /* ================= 4. 设置页静态断言 ================= */
  const appSrc = fs.readFileSync(path.join(WWW, "app.js"), "utf8");
  t("设置页有思考强度 select",
    /<select id="r_reasoning">/.test(appSrc) && /思考强度/.test(appSrc));
  t("select 四个选项值与文案齐全",
    /<option value="">默认（不设）<\/option>/.test(appSrc) &&
    /<option value="low">低（更快）<\/option>/.test(appSrc) &&
    /<option value="medium">中<\/option>/.test(appSrc) &&
    /<option value="high">高<\/option>/.test(appSrc));
  t("设置加载回填 r_reasoning",
    /getElementById\("r_reasoning"\)\.value = rc\.reasoningEffort/.test(appSrc));
  t("saveRpCfgUI 保存 reasoningEffort 字段",
    /reasoningEffort:\(\$\("#r_reasoning"\)\?\$\("#r_reasoning"\)\.value:""\)/.test(appSrc));
  t("设置页 select 靠近回复长度/温度采样区",
    appSrc.indexOf('id="r_reasoning"') > appSrc.indexOf('id="r_resp"') &&
    appSrc.indexOf('id="r_reasoning"') > appSrc.indexOf('id="r_temp"'));
  t("app.js 行数仍低于 3000 硬闸",
    fs.readFileSync(path.join(WWW, "app.js"), "utf8").split("\n").length < 3000);

  console.log(`\ntest_reasoning_effort: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
