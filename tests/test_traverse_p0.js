/* P0 穿越封存：非 plotrun 不全量注入在场人物，并封存 entryChapter 之后的时间线。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const data = {
  runs: { r1: {
    run_id: "r1", novel: "测试书",
    sections: [
      {title: "开端", chunk_range: ["ch001", "ch002-3"], summary: "早期事件"},
      {title: "未来终局", chunk_range: ["ch009", "ch010"], summary: "未来事件"},
    ],
    worldbook: [
      {title: "早期设定", content: "早期设定[ch001]", constant: true},
      {title: "未来设定", content: "未来设定[ch009]", constant: true},
    ],
  }},
  rp_cards: { r1: [
    {name: "甲", fields: {
      core_identity: "当前人物",
      life_timeline: "已发生事件[ch001]；未来死亡[ch009]",
    }},
    {name: "乙", fields: {core_identity: "未来人物"}},
  ]},
};
const ctx = {console, TextDecoder, localStorage};
ctx.window = {__DATA__: data};
ctx.__DATA__ = data;
ctx.RP = {findCard: (runId, name) => (data.rp_cards[runId] || []).find(c => c.name === name) || null};
ctx.RP_GROUP = {memberBrief: c => c.name + "：" + ((c.fields || {}).core_identity || "")};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/prompt.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/traverse.js", "utf8"), ctx);
const T = vm.runInContext("RP_TRAVERSE", ctx);

let pass = 0, fail = 0;
const t = (name, condition, value) => {
  if (condition) pass++;
  else { fail++; console.log("FAIL:", name, value === undefined ? "" : value); }
};

const trav = T.newSession({mode: "soul", worldKind: "book", worldId: "r1",
  worldName: "《测试书》", charName: "甲", entryChapter: 0});
const cast = T.castBriefs(trav);
t("非plotrun不把全书卡列为在场", !cast.includes("乙"), cast);

const built = T.buildMessages(trav, {
  history: [],
  memory: "",
  worldbook: [{title: "外部未来", content: "外部未来设定[ch009]", constant: true}],
}, {maxContext: 8192});
const prompt = built.messages.map(m => m.content || "").join("\n");
t("保留当前章节世界书", prompt.includes("早期设定"));
t("过滤未来世界书", !prompt.includes("未来设定") && !prompt.includes("外部未来"), prompt);
t("过滤角色未来时间线", !prompt.includes("未来死亡"));

const bgOff = T.buildMessages(trav, {history: [], memory: "", worldbook: [], includeBackground: false}, {maxContext: 8192});
const bgOffPrompt = bgOff.messages.map(m => m.content || "").join("\n");
t("无背景线索时跳过人物背景", !bgOffPrompt.includes("\n【人物背景】") && bgOffPrompt.includes("【核心人设】"), bgOffPrompt);

const lazy = T.buildMessages(trav, {
  history: [], memory: "",
  worldbook: [{title: "外部未来", content: "外部未来设定[ch009]", constant: true}],
  lazyWorldbook: true,
}, {maxContext: 8192});
const lazyPrompt = lazy.messages.map(m => m.content || "").join("\n");
t("工具模式跳过自动世界书注入", !lazyPrompt.includes("早期设定") && !lazyPrompt.includes("外部未来"), lazyPrompt);

const adultOverlap = T.buildMessages(trav, {
  history: [], memory: "", adultCore: true,
  worldbook: [{title: "成年向节奏·拉扯与亲密", content: "成人节奏规则", constant: true}],
}, {maxContext: 8192});
const adultPrompt = adultOverlap.messages.map(m => m.content || "").join("\n");
t("成人核心在场时跳过重复成人世界书", !adultPrompt.includes("成年向节奏·拉扯与亲密") && adultPrompt.includes("早期设定"), adultPrompt);

const dist = T.buildMessages(trav, {
  history: [], memory: "", worldbook: [],
  lazyWorldbook: true,
  distill: "命中 1 条，取前 3（分类均衡）：\n[timeline#1] 旧事：石望舒曾在苏州酒店被灌药。",
}, {maxContext: 8192});
const distPrompt = dist.messages.map(m => m.content || "").join("\n");
t("蒸馏预检索段注入且不被懒世界书跳过", distPrompt.includes("蒸馏资料 · 按需检索") && distPrompt.includes("旧事：石望舒曾在苏州酒店被灌药"), distPrompt);

const sp = T.buildMessages(trav, {
  history: [], memory: "", worldbook: [],
  skillPilot: true,
  skillCatalog: "「可用资料目录 · 常驻只有目录」\n人物：甲",
}, {maxContext: 8192});
const spPrompt = sp.messages.map(m => m.content || "").join("\n");
t("skill 试点注入目录并改用短版人设", spPrompt.includes("可用资料目录 · 常驻只有目录") && spPrompt.includes("核心人设摘要"), spPrompt);


const verifyCtx = {console, JSON, Math, Date, localStorage, window: {__DATA__: data}, __DATA__: data};
vm.createContext(verifyCtx);
vm.runInContext(fs.readFileSync(WWW + "/rp/plotrun.js", "utf8"), verifyCtx);
vm.runInContext(fs.readFileSync(WWW + "/rp/verify.js", "utf8"), verifyCtx);
const V = vm.runInContext("RP_VERIFY", verifyCtx);
const vctx = V.plotContext({worldKind: "book", worldId: "r1", entryChapter: 0});
t("非plotrun生成时间线校验上下文", !!vctx, vctx);
t("校验上下文含未来幕", vctx && vctx.spoilerTerms.some(x => x.indexOf("未来终局") >= 0), vctx);
const hit = vctx && V.hardCheck("未来终局已经发生。", vctx);
t("未来幕输出被硬校验拦截", hit && hit.some(x => x.type === "剧透" && x.severity === "severe"), hit);

console.log("traverse_p0:", pass + " pass,", fail + " fail");
process.exit(fail ? 1 : 0);
