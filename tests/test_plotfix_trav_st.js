/* P0-1 回归：穿越 + ST 预设路径不得丢世界状态 / 长期记忆 / 在场 cast，
 * 且 charPers 必须带穿越版叙事者人称短指令（不写主角动作/表情/心理、
 * “我”只在角色台词、旁白第三人称）。
 * 旧代码：travParts 不接 st/ctx，ST 分支只 push travPost()，本文件应红。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkStore(){
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; },
  };
}
function mkCtx(){
  const ctx = {console, JSON, Math, Date, localStorage: mkStore(),
    RP_GROUP: {memberBrief: c => c.name + "：" + String(((c.fields || {}).core_identity) || "").slice(0, 20)},
    RP: {findCard: () => null}};
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.__DATA__ = {
    runs: {r1: {run_id: "r1", novel: "红楼梦", worldbook: [],
      rp_cards: [{name: "贾宝玉", fields: {core_identity: "衔玉而生的荣府公子"}},
        {name: "林黛玉", fields: {core_identity: "寄居荣府的扬州姑娘"}}]}},
    rp_cards: {r1: [{name: "贾宝玉", fields: {core_identity: "衔玉而生的荣府公子"}},
      {name: "林黛玉", fields: {core_identity: "寄居荣府的扬州姑娘"}}]},
  };
  vm.createContext(ctx);
  ["rp/prompt.js", "rp/preset.js", "rp/preset_builtin.js", "rp/cardimport.js", "rp/traverse.js"]
    .forEach(f => vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f}));
  return ctx;
}
const PRESET = {
  id: "t_plotfix", name: "P0-1 测试预设",
  prompts: [
    {name: "总则", role: "system", content: "总则内容", marker: false, enabled: true},
    {name: "角色", role: "system", content: "", marker: true, identifier: "charDescription", enabled: true},
    {name: "性格", role: "system", content: "", marker: true, identifier: "charPersonality", enabled: true},
    {name: "场景", role: "system", content: "", marker: true, identifier: "scenario", enabled: true},
    {name: "历史", role: "system", content: "", marker: true, identifier: "chatHistory", enabled: true},
  ],
};
const PRESET_NO_CD = {
  id: "t_plotfix_nocd", name: "无 charDescription 预设",
  prompts: [
    {name: "总则", role: "system", content: "总则内容", marker: false, enabled: true},
    {name: "历史", role: "system", content: "", marker: true, identifier: "chatHistory", enabled: true},
  ],
};

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* ---------- 1) 魂穿卡片世界：状态 / 记忆 / 人称 ---------- */
(function(){
  const ctx = mkCtx();
  vm.runInContext(`RP_CARDIMPORT.add({id:"c1", name:"林黛玉", scenario:"大观园",
    fields:{core_identity:"林如海之女", core_traits:"敏感多思"},
    tags:["敏感"], worldbook:[]})`, ctx);
  const T = vm.runInContext("RP_TRAVERSE", ctx);
  const trav = {id: "t1", mode: "soul", worldKind: "card", worldId: "c1",
    charName: "林黛玉", anchorTitle: "初入贾府"};
  T.saveState("t1", {date: "乾隆十五年三月十二日", loc: "潇湘馆",
    progress: "初进贾府", items: ["手帕"], favor: {}, flags: {}});
  ctx.__TRAV = trav;
  ctx.__P = PRESET;
  const b = vm.runInContext(`RP_TRAVERSE.buildMessages(__TRAV, {
    history: [{role:"user", content:"你好"}],
    memory: "玩家曾与黛玉在花冢前葬花。",
    worldbook: []
  }, {maxContext: 32768, stPreset: __P})`, ctx);
  const all = b.messages.map(m => m.content).join("\n");

  t("ST 路径确实生效", b.stats && b.stats.stPreset === "P0-1 测试预设");
  t("注入当前世界状态", all.indexOf("「当前世界状态」") >= 0 && all.indexOf("乾隆十五年三月十二日") >= 0);
  t("注入剧情进度", all.indexOf("剧情进度：初进贾府") >= 0);
  t("注入随身物品", all.indexOf("随身物品：手帕") >= 0);
  t("注入长期记忆", all.indexOf("「长期记忆」") >= 0 && all.indexOf("花冢前葬花") >= 0);
  t("charPers 带叙事者人称约定", all.indexOf("叙事绝不描写玩家本人的身体动作、表情、心理活动") >= 0);
  t("人称约定含「我」只在台词/旁白第三人称",
    all.indexOf("“我”只准出现在角色台词里") >= 0 && all.indexOf("旁白里在场角色一律用名字或第三人称指代") >= 0);
})();

/* ---------- 2) 肉身穿越书籍世界：在场 cast 不得丢 ---------- */
(function(){
  const ctx = mkCtx();
  const T = vm.runInContext("RP_TRAVERSE", ctx);
  T.saveIdentity({id: "i1", name: "沈默", gender: "男", age: "二十",
    origin: "江南", traits: "内敛", talent: "过目不忘", situation: "投亲", modern: false});
  const trav = {id: "t2", mode: "body", worldKind: "book", worldId: "r1",
    charName: "", identityId: "i1", anchorTitle: "初入荣府"};
  T.saveState("t2", {date: "乾隆十五年", loc: "荣国府",
    progress: "", items: [], favor: {}, flags: {}});
  ctx.__TRAV2 = trav; ctx.__P2 = PRESET;
  const b = vm.runInContext(`RP_TRAVERSE.buildMessages(__TRAV2, {
    history: [{role:"user", content:"贾宝玉和林黛玉正在荣国府等候。"}], memory: "", worldbook: []
  }, {maxContext: 32768, stPreset: __P2})`, ctx);
  const all = b.messages.map(m => m.content).join("\n");
  t("书籍世界注入在场人物", all.indexOf("「在场人物」") >= 0);
  t("在场人物含同书角色", all.indexOf("贾宝玉") >= 0 && all.indexOf("林黛玉") >= 0);
  t("肉身路径也有叙事者人称约定", all.indexOf("叙事绝不描写玩家本人的身体动作、表情、心理活动") >= 0);
})();

/* ---------- 3) 预设缺 charDescription 时三段仍不得丢（合成 marker 兜底） ---------- */
(function(){
  const ctx = mkCtx();
  vm.runInContext(`RP_CARDIMPORT.add({id:"c1", name:"林黛玉", scenario:"大观园",
    fields:{core_identity:"林如海之女"}, tags:[], worldbook:[]})`, ctx);
  const T = vm.runInContext("RP_TRAVERSE", ctx);
  const trav = {id: "t3", mode: "soul", worldKind: "card", worldId: "c1",
    charName: "林黛玉", anchorTitle: "初入贾府"};
  T.saveState("t3", {date: "乾隆十五年", loc: "潇湘馆", progress: "初进贾府",
    items: ["手帕"], favor: {}, flags: {}});
  ctx.__TRAV3 = trav; ctx.__P3 = PRESET_NO_CD;
  const b = vm.runInContext(`RP_TRAVERSE.buildMessages(__TRAV3, {
    history: [], memory: "旧事一桩。", worldbook: []
  }, {maxContext: 32768, stPreset: __P3})`, ctx);
  const all = b.messages.map(m => m.content).join("\n");
  t("无 charDescription 仍注入世界状态", all.indexOf("「当前世界状态」") >= 0);
  t("无 charDescription 仍注入长期记忆", all.indexOf("「长期记忆」") >= 0);
  t("无 charDescription 仍注入叙事者约定", all.indexOf("叙事绝不描写玩家本人的身体动作") >= 0);
})();

console.log(`plotfix_trav_st: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
