/* 回归：小助手 open_chat 不得把当前聊天重开成空会话（2026-12-12 真机 bug）
 *
 * 真机场景：用户正在与「凌清寒」聊天（已有 9 条 + 钉好的剧情计划），小助手为了
 * 发消息调用 open_chat → cmdOpenChat 无条件 startChat 真开聊：
 *   - 单聊里同角色重进会重置 CHAT 现场（视角/场景等）；
 *   - 穿越里同角色会被切到单聊的空 key（历史/计划都挂在 nd_travchat_ 上），
 *     看起来就是"换了空新会话，无存档可回滚"。
 *
 * 本测试覆盖三层修复：
 *   1) cmdOpenChat 同角色 + 同 runId + 当前正在聊天页 → no-op，不调 startChat；
 *   2) startChat 续聊语义：同聊天保留现场、换聊天先 abort、已有历史清掉残留待开场；
 *   3) 小助手提示词 / open_chat 工具描述明确"已在聊天中直接 chat_send"。
 *
 * 运行：node tests/test_openchat_resume.js
 */
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : (fail++, console.log("FAIL:", name)); };

/* ---------------- 通用 VM 小工具 ---------------- */
function mkStore(){
  const s = {};
  return {
    raw: s,
    getItem: k => (k in s ? s[k] : null),
    setItem: (k, v) => { s[k] = String(v); },
    removeItem: k => { delete s[k]; },
    key: i => Object.keys(s)[i] || null,
    get length(){ return Object.keys(s).length; },
  };
}
function mkEl(){
  return {innerHTML:"", textContent:"", value:"", style:{}, dataset:{},
    classList:{add(){},remove(){},toggle(){},contains(){return false;}},
    querySelector(){return null;}, querySelectorAll(){return [];},
    addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
    setAttribute(){}, getAttribute(){return null;}, closest(){return null;},
    scrollTo(){}, focus(){}};
}
/* 从源码里按花括号配对抠出一个函数（template ${} 的花括号成对，不影响配对） */
function pickFn(src, name){
  const i = src.indexOf("function " + name + "(");
  if(i < 0) throw new Error("not found: function " + name);
  let d = src.indexOf("{", i), lvl = 0, j = d;
  for(; j < src.length; j++){
    if(src[j] === "{") lvl++;
    else if(src[j] === "}"){ lvl--; if(!lvl) break; }
  }
  return src.slice(i, j + 1) + "\n";
}

/* ================= 第一层：cmdOpenChat 守卫 ================= */
function testCmdGuard(){
  const store = mkStore();
  const els = {};
  const document = {
    body: mkEl(), head: mkEl(), documentElement: mkEl(),
    getElementById: id => els[id] || (els[id] = mkEl()),
    querySelector: () => null, querySelectorAll: () => [],
    createElement: () => mkEl(),
    addEventListener(){}, removeEventListener(){},
  };
  const ctx = {
    localStorage: store, document,
    console: {log(){}, warn(){}, error(){}, info(){}},
    setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
    requestAnimationFrame: () => 0,
    fetch: () => Promise.reject(new Error("no net")),
    navigator: {userAgent: "node"},
    addEventListener(){}, scrollTo(){},
    __started: [],
    __closed: 0,
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);

  /* 真实聊天现场：NAV 在聊天页，CHAT 指向 凌清寒；历史 9 条；计划钉在同 key 上 */
  const HKEY = "nd_chat_qinganlu_凌清寒";
  store.setItem(HKEY, JSON.stringify(Array.from({length: 9}, (_, i) => ({
    role: i % 2 ? "assistant" : "user", content: "第" + (i + 1) + "条",
  }))));
  store.setItem("nd_plotplan_v1", JSON.stringify({
    [HKEY]: {text: "先查账册，再夜探后山", ts: 1},
  }));

  vm.runInContext(`
    var NAV = "chat";
    var CHAT = {mode:"single", runId:"qinganlu", name:"凌清寒", members:[], scenario:"s1"};
    function chatKey(r,n){ return "nd_chat_" + r + "_" + n; }
    function chatHistKey(){ return chatKey(CHAT.runId, CHAT.name); }
    function getHist(k){ try{ return JSON.parse(localStorage.getItem(k) || "[]") || []; }catch(e){ return []; } }
    function saveHist(k,h){ localStorage.setItem(k, JSON.stringify(h)); }
    function renderChat(){ window.__render = (window.__render || 0) + 1; }
    function closeAssistant(){ window.__closed++; }
    function startChat(runId, name){
      window.__started.push([runId, name]);
      CHAT = {mode:"single", runId, name, members:[], forcedSpeaker:null};
      /* 模拟旧实现最坏情况：目标 key 无历史 → 新开场（覆盖感） */
      var k = chatKey(runId, name);
      if(!getHist(k).length) saveHist(k, [{role:"assistant", content:"（新开场）"}]);
    }
    function chatWith(){ window.__chatWith = (window.__chatWith || 0) + 1; }
    var RP_WRITER = {findCustom: function(){ return null; }};
    var RP_MEM = {get: function(){ return {}; }, save: function(){}};
  `, ctx);

  ctx.__DATA__ = {
    index: [{run_id: "qinganlu", novel: "清安录", characters: ["凌安", "凌清寒", "墨屠", "楚灵均", "苏清婉", "苏清鸢"]}],
    runs: {qinganlu: {run_id: "qinganlu", characters: ["凌安", "凌清寒", "墨屠", "楚灵均", "苏清婉", "苏清鸢"]}},
    rp_cards: {},
  };

  vm.runInContext(fs.readFileSync(path.join(WWW, "rp/commands.js"), "utf8"), ctx, {filename: "rp/commands.js"});
  const CMD = ctx.RP_COMMANDS;
  const open = (args) => CMD.get("open_chat").run(args, {});

  /* --- 同角色同 runId：必须 no-op --- */
  let out = open({name: "凌清寒"});
  t("同角色 open_chat 返回已在该聊天中", /已在该聊天中/.test(out));
  t("同角色 open_chat 不调 startChat", ctx.__started.length === 0);
  t("同角色 open_chat 不关助手面板", ctx.__closed === 0);
  t("同角色 open_chat 历史 9 条原样", ctx.getHist(HKEY).length === 9);
  t("同角色 open_chat 现场字段保留", ctx.CHAT.scenario === "s1");
  let plans = JSON.parse(store.getItem("nd_plotplan_v1"));
  t("同角色 open_chat 剧情计划仍钉在原聊天", !!plans[HKEY] && plans[HKEY].text.indexOf("夜探后山") >= 0);

  /* --- 不同角色：照常切换 --- */
  out = open({name: "苏清婉"});
  t("不同角色 open_chat 正常切换", ctx.__started.length === 1 &&
    ctx.__started[0][0] === "qinganlu" && ctx.__started[0][1] === "苏清婉");
  t("不同角色 open_chat 返回已打开", /已打开/.test(out));

  /* --- 同名角色在别的 runId 另有一份（自创卡/导入卡 vs 蒸馏卡）：只给名字时按当前聊天算 --- */
  const CK = "nd_chat_custom_凌清寒";
  store.setItem(CK, JSON.stringify([{role:"user",content:"自创卡历史"}]));
  vm.runInContext(`
    CHAT = {mode:"single", runId:"custom", name:"凌清寒", members:[], scenario:"s2"};
    window.__started.length = 0;
  `, ctx);
  out = open({name: "凌清寒"});
  t("同名不同 runId 只给名字时不切换", /已在该聊天中/.test(out) && ctx.__started.length === 0);
  t("同名不同 runId 提示另有一份", /另有一份/.test(out));
  t("同名不同 runId 当前历史原样", ctx.getHist(CK).length === 1 && ctx.CHAT.runId === "custom");
  out = open({name: "凌清寒", runId: "qinganlu"});
  t("明确指定 runId 才允许切换", ctx.__started.length === 1 && ctx.__started[0][0] === "qinganlu");

  /* --- 穿越会话里正在扮演/对话同一角色：不得切成单聊空会话 --- */
  vm.runInContext(`
    CHAT = {mode:"traverse", travId:"t1"};
    var RP_TRAVERSE = {get: function(id){ return id === "t1"
      ? {id:"t1", worldKind:"book", worldId:"qinganlu", charName:"凌清寒"} : null; }};
    window.__started.length = 0;
  `, ctx);
  out = open({name: "凌清寒"});
  t("穿越同角色 open_chat 返回已在该聊天中", /已在该聊天中/.test(out));
  t("穿越同角色 open_chat 不切单聊", ctx.__started.length === 0);
  t("穿越同角色 open_chat 不改 CHAT.mode", ctx.CHAT.mode === "traverse");
}

/* ================= 第二层：startChat 续聊语义 ================= */
function testStartChat(){
  const src = fs.readFileSync(path.join(WWW, "js/app_msgmenu.js"), "utf8");
  const startSrc = pickFn(src, "startChat");
  const store = mkStore();
  const ctx = {
    localStorage: store,
    console: {log(){}, warn(){}, error(){}, info(){}},
    setTimeout: () => 0, clearTimeout(){},
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(`
    var NAV = "";
    var LAST_STATS = {old:true};
    var CHAT = {mode:"single", runId:"r1", name:"甲", members:[], scenario:"s1", pushStory:true};
    var greet = 0, render = 0, abort = 0;
    function chatKey(r,n){ return "nd_chat_" + r + "_" + n; }
    function getHist(k){ try{ return JSON.parse(localStorage.getItem(k) || "[]") || []; }catch(e){ return []; } }
    function saveHist(k,h){ localStorage.setItem(k, JSON.stringify(h)); }
    function loadPov(){ CHAT.pov = "player"; CHAT.person = "second"; }
    function abortStreaming(){ abort++; }
    function showChat(){
      render++;
      var k = chatKey(CHAT.runId, CHAT.name);
      if(!getHist(k).length){
        greet++;
        saveHist(k, [{role:"assistant", content:"（新开场）"}]);
      }
    }
    function setNav(n){ NAV = n; if(n === "chat") showChat(); }
    ${startSrc}
  `, ctx, {filename: "startChat"});

  const K_A = "nd_chat_r1_甲";
  store.setItem(K_A, JSON.stringify(Array.from({length: 9}, (_, i) => ({role: i % 2 ? "assistant" : "user", content: "a" + i}))));
  store.setItem("nd_plotplan_v1", JSON.stringify({[K_A]: {text: "计划A", ts: 1}}));

  /* 1) 同聊天再进：续聊，不重置现场、不重写历史、不新开场 */
  ctx.startChat("r1", "甲");
  t("同聊天再进不 abort 在飞流", ctx.abort === 0);
  t("同聊天再进保留 CHAT.scenario", ctx.CHAT.scenario === "s1");
  t("同聊天再进保留 CHAT.pushStory", ctx.CHAT.pushStory === true);
  t("同聊天再进历史仍 9 条", ctx.getHist(K_A).length === 9);
  t("同聊天再进不生成新开场", ctx.greet === 0);
  t("同聊天再进仍渲染聊天页", ctx.render >= 1 && ctx.NAV === "chat");
  t("同聊天再进仍写 nd_chat_last", store.getItem("nd_chat_last") === "r1|甲");

  /* 2) 切到无历史的新角色：先 abort，再开新聊天（确实无历史才新开场） */
  ctx.startChat("r1", "乙");
  t("切换角色先 abort 在飞流", ctx.abort === 1);
  t("切换角色 CHAT 指向新角色", ctx.CHAT.name === "乙");
  t("无历史新角色才生成开场", ctx.greet === 1);

  /* 3) 切回来：历史还在，且不生成新开场 */
  ctx.startChat("r1", "甲");
  t("切回来先 abort 在飞流", ctx.abort === 2);
  t("切回来 CHAT 指向甲", ctx.CHAT.name === "甲");
  t("切回来历史仍 9 条", ctx.getHist(K_A).length === 9);
  t("切回来不生成新开场", ctx.greet === 1);
  const plans = JSON.parse(store.getItem("nd_plotplan_v1"));
  t("切回来剧情计划仍钉在原聊天", !!plans[K_A] && plans[K_A].text === "计划A");

  /* 4) 无历史目标保留待开场（详情页选开场靠它），有历史目标清掉残留待开场 */
  ctx.window.__pendingOpening = 2;
  ctx.startChat("r1", "丙");
  t("无历史目标保留 __pendingOpening", ctx.window.__pendingOpening === 2);
  ctx.window.__pendingOpening = 5;
  ctx.startChat("r1", "甲");
  t("有历史目标清掉残留 __pendingOpening", ctx.window.__pendingOpening === null);
}

/* ================= 第三层：提示词与工具描述 ================= */
function testPromptText(){
  const asst = fs.readFileSync(path.join(WWW, "rp/assistant.js"), "utf8");
  const cmds = fs.readFileSync(path.join(WWW, "rp/commands.js"), "utf8");
  t("提示词要求已在聊天中直接 chat_send", /不要先\s*open_chat/.test(asst) && /chat_send/.test(asst));
  const m = cmds.match(/id:\s*"open_chat"[\s\S]{0,500}?desc:\s*"([^"]*)"/);
  t("open_chat 描述注明同角色 no-op", !!m && /no-op|已在该聊天中/.test(m[1]));
  t("open_chat 描述指引发消息用 chat_send", !!m && /chat_send/.test(m[1]));
}

testCmdGuard();
testStartChat();
testPromptText();
console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
