/* ST 预设全 LLM 路径审计回归（2026-12-15）
 * 目标：所有角色扮演/开场 LLM 入口在调用方未传 budget.stPreset 时都回退 resolveStPreset()，
 * 且各 App 调用点显式传入预算。覆盖：
 *   1) RP.send / RP.regenerate / RP.sendGroup / RP.sendGroupHost / RP.greeting 缺 budget 回退预设；
 *   2) RP_TRAVERSE.genOpening 显式 budget 与缺 budget 回退均走 buildMessages 预设组装；
 *   3) App 调用点（群聊开场 / 穿越开场 / 群聊主持重复提交）透传 stPreset 预算。
 * 旧代码：send/regenerate/sendGroup/sendGroupHost/greeting 无回退、genOpening 裸 user 消息，本文件应红。
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const PRESET = {
  id: "st_audit", name: "审计预设", params: {},
  prompts: [
    { name: "头部破甲", role: "system", content: "【审计预设头标记】", marker: false,
      identifier: "", enabled: true, group: "", injection_position: "", injection_depth: null, pos: 0 },
    { name: "角色", role: "system", content: "", marker: true, identifier: "charDescription",
      enabled: true, group: "定位标记", injection_position: "", injection_depth: null, pos: 1 },
    { name: "历史", role: "system", content: "", marker: true, identifier: "chatHistory",
      enabled: true, group: "定位标记", injection_position: "", injection_depth: null, pos: 2 },
    { name: "尾部破甲", role: "system", content: "【审计预设尾标记】", marker: false,
      identifier: "", enabled: true, group: "", injection_position: "", injection_depth: null, pos: 3 },
  ],
};
const MARK_A = "【审计预设头标记】";
const MARK_B = "【审计预设尾标记】";

function mkEl(){
  return { innerHTML: "", textContent: "", value: "", checked: false,
    classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } },
    style: {}, dataset: {},
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
    setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){},
    closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
    getBoundingClientRect(){ return { left:0, top:0, right:0, bottom:0, width:0, height:0 }; } };
}
function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}

function mkChatCtx(){
  const els = {};
  const document = { body: mkEl(),
    getElementById: id => els[id] || (els[id] = mkEl()),
    querySelector: sel => { const m = String(sel).match(/^#([\w-]+)$/); return m ? (els[m[1]] || (els[m[1]] = mkEl())) : null; },
    querySelectorAll: () => [], createElement: () => mkEl() };
  const ctx = { console, JSON, Math, Date, Object, Array, String, Number, RegExp, Promise,
    parseInt, parseFloat, isFinite, isNaN, setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
    localStorage: mkStore(), document, alert(){}, confirm(){ return true; }, prompt(){ return null; },
    fetch: () => Promise.reject(new Error("no net")), scrollTo(){}, devicePixelRatio: 2 };
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.RP_MEM = {maybeAnalyze: async () => {}, setMemStatus: () => {}, get: () => ({}), renderPrompt: () => "", renderBudgeted: () => ({text: ""})};
  ctx.RP_TASKS = {maybeRun: async () => {}, renderPrompt: () => ""};
  ctx.RP_PERSONA = {renderText: () => "", resolve: () => ({name: "玩家"})};
  ctx.RP_GROUP = {
    memberBrief: c => c.name + "：" + String((c.fields || {}).core_identity || ""),
    groupPostInstructions: () => "【群聊规则】",
    findMentionedNpc: () => [], isMuted: () => false,
    mutedMapFor: () => ({}), talkMapFor: () => ({}),
    getOrder: () => "natural", planSpeakers: () => ["阿茶"], nextInList: () => null, MAX_SPEAKERS: 3,
  };
  ctx.RP_OOC = {check: () => null};
  ctx.applyRegex = s => s;
  ctx.getRegex = () => null;
  ctx.userLore = () => [];
  ctx.resolveStPreset = () => PRESET;
  ctx.__req = [];
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "rp/lorebook.js", "rp/prompt.js",
      "rp/preset.js", "rp/chat.js", "rp/group_host.js"]){
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  }
  vm.runInContext("window.__DATA__ = {index:[], runs:{r1:{run_id:'r1', novel:'茶馆', worldbook:[], relations:[], rp_cards:[{name:'阿茶',fields:{core_identity:'茶馆老板',core_traits:'沉稳',speech_style:'简短'}},{name:'阿哲',fields:{core_identity:'游学书生'}}]}}, rp_cards:{}};", ctx);
  vm.runInContext("window.__DATA__.rp_cards = {r1: window.__DATA__.runs.r1.rp_cards};", ctx);
  vm.runInContext(`
    RP_NET.complete = async function(cfg, ms){ globalThis.__req.push(ms); return "模型回复"; };
    RP_NET.stream = async function(cfg, ms, opts, onToken){ globalThis.__req.push(ms); if(onToken) onToken("模型回复"); return "模型回复"; };
  `, ctx);
  return ctx;
}
const allText = ms => (ms || []).map(m => String(m && m.content || "")).join("\n");

(async () => {
  /* 1) RP.greeting 缺 budget -> 回退 resolveStPreset */
  {
    const ctx = mkChatCtx();
    const g = await vm.runInContext("RP.greeting('r1','阿茶',{key:'k',base:'b',model:'m'},'茶馆')", ctx);
    const req = allText(ctx.__req[0]);
    t("greeting 缺 budget 返回文本", g === "模型回复");
    t("greeting 缺 budget 注入预设头/尾", req.includes(MARK_A) && req.includes(MARK_B));
  }
  /* 2) RP.send 缺 budget -> 回退 */
  {
    const ctx = mkChatCtx();
    await vm.runInContext("RP.send('r1','阿茶','你好',{cfg:{},history:[],onToken:function(){}})", ctx);
    const req = allText(ctx.__req[0]);
    t("send 缺 budget 注入预设头/尾", req.includes(MARK_A) && req.includes(MARK_B));
  }
  /* 3) RP.regenerate 缺 budget -> 回退 */
  {
    const ctx = mkChatCtx();
    const h = [{role:"user",content:"你好"},{role:"assistant",content:"旧回复"}];
    await vm.runInContext("RP.regenerate('r1','阿茶',{cfg:{},history:__h,onToken:function(){}})", Object.assign(ctx, {__h: h}));
    const req = allText(ctx.__req[0]);
    t("regenerate 缺 budget 注入预设头/尾", req.includes(MARK_A) && req.includes(MARK_B));
  }
  /* 4) RP.sendGroup 缺 budget -> 回退 */
  {
    const ctx = mkChatCtx();
    await vm.runInContext("RP.sendGroup('r1',['阿茶','阿哲'],['阿茶'],'大家好',{cfg:{},history:[],stream:false,onToken:function(){}})", ctx);
    const req = allText(ctx.__req[0]);
    t("sendGroup 缺 budget 注入预设头/尾", req.includes(MARK_A) && req.includes(MARK_B));
  }
  /* 5) RP.sendGroupHost 缺 budget -> 回退 */
  {
    const ctx = mkChatCtx();
    const r = await vm.runInContext("RP.sendGroupHost('r1',['阿茶','阿哲'],'阿茶','大家好',{cfg:{},history:[],stream:false,eventId:'e1',onToken:function(){}})", ctx);
    const req = allText(ctx.__req[0]);
    t("sendGroupHost 缺 budget 成功生成", r && !r.failed && ctx.__req.length === 1);
    t("sendGroupHost 缺 budget 注入预设头/尾", req.includes(MARK_A) && req.includes(MARK_B));
  }

  /* 6) 穿越开场 genOpening：显式 budget / 缺 budget 回退 + chatHistory 槽位顺序 */
  function mkTraverseCtx(){
    const ctx = { console, JSON, Math, Date, localStorage: mkStore(),
      RP_GROUP: { memberBrief: c => c.name + "：" + String(((c.fields || {}).core_identity) || "").slice(0, 20) },
      RP: { findCard: () => null } };
    ctx.window = ctx; ctx.globalThis = ctx;
    ctx.__DATA__ = {
      runs: { r1: { run_id: "r1", novel: "红楼梦", worldbook: [],
        rp_cards: [{ name: "贾宝玉", fields: { core_identity: "衔玉而生的荣府公子" } }] } },
      rp_cards: { r1: [{ name: "贾宝玉", fields: { core_identity: "衔玉而生的荣府公子" } }] },
    };
    vm.createContext(ctx);
    ["rp/lorebook.js", "rp/prompt.js", "rp/preset.js", "rp/traverse.js"]
      .forEach(f => vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f }));
    return ctx;
  }
  const trav = { id: "t_audit_1", mode: "body", worldKind: "book", worldId: "r1",
    worldName: "《红楼梦》", anchorTitle: "初入荣府", oocRemind: true };
  {
    const ctx = mkTraverseCtx();
    const T = vm.runInContext("RP_TRAVERSE", ctx);
    const cap = [];
    await T.genOpening(trav, { base: "b", key: "k", model: "m" },
      async (c, ms) => { cap.push(ms); return "夜雨敲窗。\n<ws>{\"loc\":\"荣国府\"}</ws>"; },
      { budget: { maxContext: 16384, stPreset: PRESET } });
    const req = allText(cap[0]);
    t("genOpening 显式 budget 注入预设头/尾", req.includes(MARK_A) && req.includes(MARK_B));
    const iInstr = req.indexOf("写一段 150 字内的开场");
    t("genOpening 预设尾部排在开场指令之后", iInstr >= 0 && req.indexOf(MARK_B) > iInstr);
  }
  {
    const ctx = mkTraverseCtx();
    ctx.resolveStPreset = () => PRESET;
    const T = vm.runInContext("RP_TRAVERSE", ctx);
    const cap = [];
    await T.genOpening(trav, { base: "b", key: "k", model: "m" },
      async (c, ms) => { cap.push(ms); return "开场正文\n<ws>{\"loc\":\"荣国府\"}</ws>"; });
    const req = allText(cap[0]);
    t("genOpening 缺 budget 回退 resolveStPreset", req.includes(MARK_A) && req.includes(MARK_B));
  }

  /* 7) App 调用点接线（静态） */
  {
    const group = fs.readFileSync(WWW + "/js/app_group.js", "utf8");
    t("群聊开场调用点传 budget + stPreset",
      /RP\.greeting\(CHAT\.runId, sp, cfg, run\.novel, \{budget:\{[^}]*stPreset:resolveStPreset\(\)/.test(group));
    const app = fs.readFileSync(WWW + "/app.js", "utf8");
    t("穿越开场调用点传 budget + stPreset",
      /RP_TRAVERSE\.genOpening\(trav, cfg,[\s\S]{0,260}stPreset: resolveStPreset\(\)/.test(app));
    const plot = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
    t("群聊主持重复提交调用点传 budget + stPreset",
      /RP\.sendGroupHost\(CHAT\.runId, CHAT\.members, null, text,[\s\S]{0,180}stPreset: resolveStPreset\(\)/.test(plot));
    const chat = fs.readFileSync(WWW + "/rp/chat.js", "utf8");
    const fbCount = (chat.match(/typeof resolveStPreset === "function"/g) || []).length;
    t("chat.js 各入口均含 resolveStPreset 回退(>=6处)", fbCount >= 6, fbCount);
  }

  console.log(`\npreset_audit: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("ERR", e && e.stack || e); process.exit(1); });
