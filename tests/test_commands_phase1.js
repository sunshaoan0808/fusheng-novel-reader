/* 小助手命令层一期回归 (2026-12-08)
 * 覆盖：注册表合并、get_config 不回明文 Key、set_config 三个 scope 的写回与
 * getCfg 生效值、聊天消息操作、开聊、平行存档，以及写命令 summary 齐备。
 * 运行：node tests/test_commands_phase1.js
 */
const fs = require("fs");
const vm = require("vm");

let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : (fail++, console.log("FAIL:", name)); };

const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
  key: i => Object.keys(store)[i] || null,
  get length(){ return Object.keys(store).length; },
};
function mkEl(){
  return {innerHTML: "", textContent: "", value: "", style: {}, dataset: {},
    classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
    setAttribute(){}, getAttribute(){ return null; }, closest(){ return null; },
    scrollTo(){}, focus(){}};
}
const els = {};
const document = {
  body: mkEl(), head: mkEl(), documentElement: mkEl(),
  getElementById: id => els[id] || (els[id] = mkEl()),
  querySelector: sel => { const m = String(sel).match(/^#([\w-]+)$/); return m ? (els[m[1]] || (els[m[1]] = mkEl())) : null; },
  querySelectorAll: () => [],
  createElement: () => mkEl(),
  addEventListener(){}, removeEventListener(){},
};

const ctx = {
  localStorage, document,
  console: {log(){}, warn(){}, error(){}, info(){}},
  alert(){}, confirm(){ return true; }, prompt(){ return null; },
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  requestAnimationFrame: () => 0,
  fetch: () => Promise.reject(new Error("no net")),
  navigator: {userAgent: "node"},
  addEventListener(){}, scrollTo(){},
};
ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
vm.createContext(ctx);

const WWW = "www";
function run(file){ vm.runInContext(fs.readFileSync(WWW + "/" + file, "utf8"), ctx, {filename: file}); }

/* 真实模块：多厂家指派 + 平行存档；app 侧的配置/历史/发送用同语义桩 */
run("rp/llm_roles.js");
run("js/app_saves.js");

vm.runInContext(`
  /* ---- getCfg 桩：与 js/app_chat_core.js 同一条解析顺序（chat 指派优先） ---- */
  function getCfg(){
    var c = {};
    try{ c = JSON.parse(localStorage.getItem("nd_api_cfg_v1") || "{}") || {}; }catch(e){ c = {}; }
    try{
      if(typeof LLM_ROLES !== "undefined"){
        var ch = LLM_ROLES.resolve("chat");
        if(ch){ c.base = ch.base; c.key = ch.key; if(ch.model) c.model = ch.model; }
      }
    }catch(e){}
    return c;
  }
  function saveCfg(c){ localStorage.setItem("nd_api_cfg_v1", JSON.stringify(c)); }
  function getRpCfg(){
    var d = {maxContext:32768, respTokens:2000, summaryModel:"", temperature:0.9, topP:1,
      ooc:true, preset:"classic", optCards:false, optCount:4, optMood:"none",
      ttsAuto:false, ttsMode:"all", typewriter:true, worldsim:true, wsPerMsg:3,
      wsStepMin:30, wsWxAuto:true, wsWxEvery:5, temporal:true, leanmem:true, apex:true,
      memCycle:10, memPoolRatio:"50/30/20", memWindowN:60, ppaMode:"key", ppaModel:"",
      director:true, directorTier:"sentinel", directorStyle:"slowburn", directorEvery:5,
      directorStale:8, directorModel:""};
    var s = {};
    try{ s = JSON.parse(localStorage.getItem("nd_rp_cfg_v1") || "{}") || {}; }catch(e){ s = {}; }
    for(var k in s) d[k] = s[k];
    return d;
  }
  function saveRpCfg(c){ localStorage.setItem("nd_rp_cfg_v1", JSON.stringify(c)); }
  function chatHistKey(){ return "nd_chat_" + CHAT.runId + "_" + CHAT.name; }
  function getHist(k){
    try{ return JSON.parse(localStorage.getItem(k) || "[]") || []; }catch(e){ return []; }
  }
  function saveHist(k, h){ localStorage.setItem(k, JSON.stringify(h)); }
  function renderChat(){ window.__render = (window.__render || 0) + 1; }
  function sendChatText(tx){ window.__sent = tx; return Promise.resolve(); }
  function regenMsg(){ window.__regen = (window.__regen || 0) + 1; return Promise.resolve(); }
  function startChat(runId, name){ window.__started = [runId, name]; }
  function closeAssistant(){ window.__closed = true; }
  function getPlot(){ return null; }
  function savePlot(){}
  function achvUnlock(){}
  function showChat(){ window.__shown = true; }
  var RP_WRITER = {findCustom: function(){ return null; }};
  var RP_MEM = {get: function(){ return {}; }, save: function(){}};
  CHAT = {mode:"single", runId:"r1", name:"林黛玉", members:[]};
`, ctx);

/* 命令层 + 助手（顺序同 index.html：commands.js 在 assistant.js 之前） */
run("rp/commands.js");
run("rp/assistant.js");

const CMD = ctx.RP_COMMANDS;
const ASST = ctx.ASSISTANT;

function call(id, args){
  return CMD.get(id).run(args || {}, {});
}
function callSync(id, args){
  const r = call(id, args);
  if(r && typeof r.then === "function") throw new Error(id + " 是异步命令，测试需 await");
  return r;
}

(async () => {
  /* ---------- 注册表与合并 ---------- */
  const ids = ["get_config", "set_config", "chat_send", "chat_regen", "chat_edit_message",
    "chat_delete_message", "open_chat", "list_saves", "create_save", "load_save", "delete_save"];
  ids.forEach(id => t("注册表含 " + id, !!CMD.get(id)));
  ids.forEach(id => t("assistant.TOOLS 已合并 " + id, !!ASST._tools[id]));
  t("旧工具原样保留（list_books/get_character/navigate）",
    !!ASST._tools.list_books && !!ASST._tools.get_character && !!ASST._tools.navigate);
  t("旧 46 + 新 11 = 57 个工具", Object.keys(ASST._tools).length === 57);
  t("get_config/list_saves 是只读", CMD.get("get_config").ro === 1 && CMD.get("list_saves").ro === 1);
  t("写命令均非只读", ["set_config", "chat_send", "chat_regen", "chat_edit_message",
    "chat_delete_message", "open_chat", "create_save", "load_save", "delete_save"]
    .every(id => !CMD.get(id).ro));
  t("写命令均有 summary", ["set_config", "chat_send", "chat_regen", "chat_edit_message",
    "chat_delete_message", "open_chat", "create_save", "load_save", "delete_save"]
    .every(id => typeof CMD.get(id).summary === "function"));
  t("assistant 合并函数可被二期调用", typeof ASST._mergeCommands === "function");

  /* ---------- get_config ---------- */
  const SECRET = "sk-secret-123456";
  store["nd_api_cfg_v1"] = JSON.stringify({base: "https://api.example.com/v1", key: SECRET,
    model: "model-a", asstBackup: "model-b"});
  let out = callSync("get_config", {});
  t("get_config 回端点 host", out.indexOf("api.example.com") >= 0);
  t("get_config 回当前模型", out.indexOf("model-a") >= 0);
  t("get_config 回备用模型", out.indexOf("model-b") >= 0);
  t("get_config 回 RP 参数（temperature）", out.indexOf("temperature：0.9") >= 0);
  t("get_config 回四用途指派", out.indexOf("对话：") >= 0 && out.indexOf("蒸馏：") >= 0 &&
    out.indexOf("生图：") >= 0 && out.indexOf("TTS 朗读：") >= 0);
  t("get_config Key 只回掩码", out.indexOf("sk-***56") >= 0);
  t("get_config 绝不回明文 Key", out.indexOf(SECRET) < 0);

  /* ---------- set_config: rp ---------- */
  out = callSync("set_config", {scope: "rp", key: "temperature", value: 0.5});
  t("set_config rp 写回 getRpCfg", vm.runInContext("getRpCfg().temperature", ctx) === 0.5);
  t("set_config rp 回执含旧值→新值", out.indexOf("0.9") >= 0 && out.indexOf("0.5") >= 0);
  out = callSync("set_config", {scope: "rp", key: "ooc", value: false});
  t("set_config rp 布尔解析", vm.runInContext("getRpCfg().ooc", ctx) === false);
  out = callSync("set_config", {scope: "rp", key: "no_such_key", value: 1});
  t("set_config rp 未知 key 拒绝", out.indexOf("不允许改 key") >= 0);
  t("set_config rp 拒绝后未乱写", vm.runInContext("('no_such_key' in getRpCfg())", ctx) === false);

  /* ---------- set_config: api（未指派 chat） ---------- */
  vm.runInContext('LLM_ROLES.setRole("chat", null, "");', ctx);
  store["nd_api_cfg_v1"] = JSON.stringify({base: "https://api.example.com/v1",
    key: SECRET, model: "old-model"});
  out = callSync("set_config", {scope: "api", key: "model", value: "new-model"});
  t("api.model 未指派时写 nd_api_cfg_v1", JSON.parse(store["nd_api_cfg_v1"]).model === "new-model");
  t("api.model 改完 getCfg 生效值变化", vm.runInContext("getCfg().model", ctx) === "new-model");
  t("api.model 回执说明写入层", out.indexOf("旧表单 model") >= 0);
  out = callSync("set_config", {scope: "api", key: "key", value: "sk-new-key-999888"});
  t("api.key 写回 nd_api_cfg_v1", JSON.parse(store["nd_api_cfg_v1"]).key === "sk-new-key-999888");
  t("api.key 回执只回掩码", out.indexOf("sk-new-key-999888") < 0 && out.indexOf("sk-***88") >= 0);
  out = callSync("set_config", {scope: "api", key: "nope", value: 1});
  t("api 未知 key 拒绝并给白名单", out.indexOf("不允许改 key") >= 0 && out.indexOf("base") >= 0);

  /* ---------- set_config: api.model（已有 chat 指派 → 改指派） ---------- */
  const pid = vm.runInContext('LLM_ROLES.addProvider({name:"P", base:"https://p.example/v1", key:"sk-provider-xyz", models:["rm1"]})', ctx);
  vm.runInContext('LLM_ROLES.setRole("chat", ' + JSON.stringify(pid) + ', "rm1");', ctx);
  store["nd_api_cfg_v1"] = JSON.stringify({base: "https://api.example.com/v1",
    key: SECRET, model: "legacy-model"});
  out = callSync("set_config", {scope: "api", key: "model", value: "rm2"});
  t("已有 chat 指派时改指派模型", vm.runInContext('LLM_ROLES.getRoles().chat.model', ctx) === "rm2");
  t("指派改完 getCfg 生效值变化", vm.runInContext("getCfg().model", ctx) === "rm2");
  t("改对话选择同步 nd_api_cfg_v1.model", JSON.parse(store["nd_api_cfg_v1"]).model === "rm2");
  out = callSync("get_config", {});
  t("get_config 指派厂家 Key 也只回掩码", out.indexOf("sk-provider-xyz") < 0);

  /* ---------- set_config: role ---------- */
  out = callSync("set_config", {scope: "role", key: "image", value: {pid: pid, model: "img-1"}});
  t("role scope 走 LLM_ROLES.setRole", vm.runInContext('LLM_ROLES.getRoles().image.model', ctx) === "img-1");
  out = callSync("set_config", {scope: "role", key: "chat", value: {pid: pid, model: "rm3"}});
  t("role scope 改 chat 后 getCfg 生效", vm.runInContext("getCfg().model", ctx) === "rm3");

  /* ---------- 聊天消息操作 ---------- */
  const HKEY = "nd_chat_r1_林黛玉";
  store[HKEY] = JSON.stringify([
    {role: "user", content: "你好"},
    {role: "assistant", content: "你好呀"},
    {role: "user", content: "今天天气如何"},
    {role: "assistant", content: "晴空万里"},
  ]);
  await call("chat_send", {text: "再说一句"});
  t("chat_send 走 sendChatText", ctx.__sent === "再说一句");
  await call("chat_regen", {});
  t("chat_regen 调 regenMsg", ctx.__regen === 1);
  out = callSync("chat_edit_message", {which: "last_ai", text: "改后的AI回复"});
  let h = JSON.parse(store[HKEY]);
  t("chat_edit_message which=last_ai 改最后 AI", h[3].content === "改后的AI回复");
  out = callSync("chat_edit_message", {index: 0, text: "改后的用户问"});
  h = JSON.parse(store[HKEY]);
  t("chat_edit_message index=0 改用户消息", h[0].content === "改后的用户问");
  out = callSync("chat_edit_message", {index: 99, text: "x"});
  t("chat_edit_message index 越界拒绝", out.indexOf("越界") >= 0);
  out = callSync("chat_delete_message", {which: "last_ai"});
  h = JSON.parse(store[HKEY]);
  t("chat_delete_message which=last_ai 删除最后 AI", h.length === 3 && h[2].role === "user");
  out = callSync("chat_delete_message", {index: 0});
  h = JSON.parse(store[HKEY]);
  t("chat_delete_message index=0 删除首条", h.length === 2 && h[0].role === "assistant");

  /* ---------- open_chat ---------- */
  ctx.__DATA__ = {index: [{run_id: "r1", novel: "红楼梦", characters: ["林黛玉"]}],
    runs: {r1: {run_id: "r1", characters: ["林黛玉"]}}, rp_cards: {}};
  out = callSync("open_chat", {name: "林黛玉"});
  t("open_chat 按角色名解析 runId", ctx.__started && ctx.__started[0] === "r1" && ctx.__started[1] === "林黛玉");
  t("open_chat 真调 startChat（不是 navigate）", ctx.__started && ctx.__started.length === 2);
  t("open_chat 关闭助手面板", ctx.__closed === true);
  out = callSync("open_chat", {name: "不存在的人"});
  t("open_chat 找不到角色给错误", out.indexOf("找不到角色") >= 0);

  /* ---------- 平行存档 ---------- */
  store[HKEY] = JSON.stringify([{role: "user", content: "u1"}, {role: "assistant", content: "a1"}]);
  out = callSync("create_save", {name: "存档A"});
  let saves = vm.runInContext("getSaves()", ctx);
  t("create_save 写入存档存储", saves.length === 1 && saves[0].name === "存档A" &&
    saves[0].history.length === 2);
  out = callSync("list_saves", {});
  t("list_saves 列出存档", out.indexOf("存档A") >= 0 && out.indexOf("2 条") >= 0);
  store[HKEY] = JSON.stringify([{role: "user", content: "后来改过"}]);
  out = callSync("load_save", {name: "存档A"});
  h = JSON.parse(store[HKEY]);
  t("load_save 恢复存档历史", h.length === 2 && h[0].content === "u1");
  out = callSync("delete_save", {name: "存档A"});
  saves = vm.runInContext("getSaves()", ctx);
  t("delete_save 删除存档", saves.length === 0);

  for(const send of [() => false, async () => false]){
    const oldSend = ctx.sendChatText;
    ctx.sendChatText = send;
    const direct = await call("chat_send", {text: "未被接受"});
    const asst = ctx.ASSISTANT, scope = {runId:"r1"}, calls = [];
    const proposal = await asst.chat("发送消息", {key:"fixture"}, async () => '<tool>{"name":"chat_send","args":{"text":"未被接受"}}</tool>', scope, {});
    const result = await asst.execPending({}, null, scope, {onToolFail: () => calls.push("fail"), onTool: () => calls.push("ok")}, {actionId: proposal.pending.id});
    t("chat_send false 返回错误、确认后也不报成功", !!direct.err && calls.join() === "fail" && /未接受/.test(result.text));
    ctx.sendChatText = oldSend;
  }
  /* ---------- 静态守卫：execPending 会 await 异步写命令 ---------- */
  const asstSrc = fs.readFileSync(WWW + "/rp/assistant.js", "utf8");
  t("execPending 对写命令 await", /out = await tool\.run\(p\.args/.test(asstSrc));
  const idxHtml = fs.readFileSync(WWW + "/index.html", "utf8");
  /* PF-6：commands/assistant 进 assistant 懒加载组，组内序 commands 先于 assistant */
  const lazyC = fs.readFileSync(WWW + "/rp/lazy.js", "utf8");
  t("assistant 懒加载组内先 commands.js 再 assistant.js（index 不静态引入）",
    idxHtml.indexOf('src="rp/commands.js"') === -1 &&
    lazyC.indexOf('"rp/commands.js"') >= 0 &&
    lazyC.indexOf('"rp/commands.js"') < lazyC.indexOf('"rp/assistant.js"'));

  console.log(`commands_phase1: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR", e && e.stack || e); process.exit(1); });
