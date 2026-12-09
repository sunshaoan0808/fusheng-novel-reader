/* 小助手命令层二期（蒸馏域）回归 (2026-12-08)
 * 覆盖：6 条蒸馏命令注册/合并、只读/写命令标记、summary 齐备；
 * distill_status 的会话/准备/无任务三态；distill_candidates 的名单字段；
 * distill_set_grade 写回剧本包 distillModes + 准备状态 charModes 并读回；
 * distill_discover 走真实 DISTILL_DISCOVER.discover（DISTILL_LLM.chat 打桩，
 * 绝不真跑 LLM）并写回准备状态；distill_start/distill_upgrade 接通后
 * 委托 DISTILL_UI.startDistill/startUpgrade（桩记调用）与入口缺失时的结构化报错。
 * 运行：node tests/test_commands_phase2.js
 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");

let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : (fail++, console.log("FAIL:", name)); };

/* ---------- 沙盒 ---------- */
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

const TEXT = "林黛玉说道：“你好。”薛宝钗笑道：“好。”林黛玉说道：“走吧。”" +
  "薛宝钗笑道：“走。”林黛玉说道：“再见。”薛宝钗笑道：“再见。”";

const ctx = {
  localStorage, document,
  console: {log(){}, warn(){}, error(){}, info(){}},
  alert(){}, confirm(){ return true; }, prompt(){ return null; },
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  requestAnimationFrame: () => 0,
  fetch: () => Promise.reject(new Error("no net")),
  navigator: {userAgent: "node"},
  addEventListener(){}, scrollTo(){},
  Date, Math, JSON, RegExp, Object, Array, String, Number, Boolean,
  parseInt, parseFloat, Promise, Map, Set, Error,
};
ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
vm.createContext(ctx);

/* ---------- 依赖桩 ---------- */
/* 二期命令的注册门槛：真实 App 由 index.html 先加载 rp/lazy.js */
ctx.RP_LAZY = { ensureGroup: () => Promise.resolve(), groupReady: () => true };

/* 原著文本桩：distill_discover 从 RP_ORIG 取“当前已载入的待蒸文本” */
let origRegistry = [{ id: "up1", title: "测试书" }];
ctx.RP_ORIG = {
  registry: () => origRegistry,
  ensure: id => Promise.resolve(id === "up1"
    ? { title: "测试书", chapters: [{ x: TEXT }] }
    : null),
};

/* 角色发现内部调用的 LLM：只回固定 JSON，绝不联网 */
let llmCalls = 0;
ctx.DISTILL_LLM = {
  chat: async function(msgs){
    llmCalls++;
    const payload = JSON.parse(msgs[1].content);
    if(payload.candidates){
      const names = payload.candidates.map(c => c.name);
      const out = [];
      if(names.indexOf("林黛玉") >= 0) out.push({name: "林黛玉", aliases: [], importance: 9, reason: "主角"});
      if(names.indexOf("薛宝钗") >= 0) out.push({name: "薛宝钗", aliases: [], importance: 7, reason: "配角"});
      return {content: JSON.stringify({characters: out})};
    }
    if(payload.characters){
      /* 名单去重轮：原样返回，不合并 */
      return {content: JSON.stringify({characters: payload.characters})};
    }
    return {content: JSON.stringify({yes: false})};
  }
};

/* 蒸馏界面导出桩：三个纯函数 + start/upgrade 真入口（接通后 commands.js 委托调用） */
const uiCalls = {startDistill: 0, startUpgrade: []};
ctx.DISTILL_UI = {
  startDistill: async () => { uiCalls.startDistill++; },
  startUpgrade: async (pkgId, name) => { uiCalls.startUpgrade.push([pkgId, name]); },
  defaultPickCount: (total, saved, fallback) => {
    let n = parseInt(saved, 10);
    if(!(n > 0)) n = parseInt(fallback, 10);
    if(!(n > 0)) n = 12;
    return Math.max(0, Math.min(n, total || 0));
  },
  selectionRestore: (discovered, savedSel, fallbackN) => {
    const out = {};
    if(!savedSel || typeof savedSel !== "object"){
      discovered.forEach((c, i) => { out[c.name] = i < fallbackN; });
      return out;
    }
    let any = false;
    discovered.forEach(c => { const v = savedSel[c.name] === true; out[c.name] = v; if(v) any = true; });
    if(any) return out;
    discovered.forEach((c, i) => { out[c.name] = i < fallbackN; });
    return out;
  },
  defaultCharModes: discovered => {
    const out = {};
    discovered.forEach(c => { out[c.name] = (c.importance || 0) >= 7 ? "full" : "batch"; });
    return out;
  },
};

/* ---------- 加载真实模块 ---------- */
["distill_package.js", "distill_discover.js", "commands.js", "assistant.js"]
  .forEach(f => vm.runInContext(rp(f), ctx, {filename: f}));

const CMD = ctx.RP_COMMANDS;
const ASST = ctx.ASSISTANT;
const PKG = ctx.DISTILL_PACKAGE;

function call(id, args){
  const c = CMD.get(id);
  if(!c) throw new Error("命令不存在: " + id);
  return c.run(args || {}, {});
}
async function callA(id, args){ return await call(id, args); }

function hash(s){
  s = String(s == null ? "" : s);
  let h = 5381;
  for(let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
const PREP_KEY = "nd_distill_prep_" + hash("测试书");

(async () => {
  /* ---------- 注册表 ---------- */
  const ids = ["distill_status", "distill_candidates", "distill_discover",
    "distill_set_grade", "distill_start", "distill_upgrade"];
  ids.forEach(id => t("注册表含 " + id, !!CMD.get(id)));
  ids.forEach(id => t("assistant.TOOLS 已合并 " + id, !!ASST._tools[id]));
  t("一期命令仍在（get_config/set_config/open_chat）",
    !!CMD.get("get_config") && !!CMD.get("set_config") && !!CMD.get("open_chat"));
  t("工具总数 46 旧 + 11 一期 + 6 二期 + 18 三期 = 81", Object.keys(ASST._tools).length === 81);
  t("status/candidates 只读", CMD.get("distill_status").ro === 1 && CMD.get("distill_candidates").ro === 1);
  t("四条写命令均非只读", ["distill_discover", "distill_set_grade", "distill_start", "distill_upgrade"]
    .every(id => !CMD.get(id).ro));
  t("四条写命令均有 summary", ["distill_discover", "distill_set_grade", "distill_start", "distill_upgrade"]
    .every(id => typeof CMD.get(id).summary === "function"));
  t("start/upgrade desc 已接通（指向 DISTILL_UI 真入口）",
    CMD.get("distill_start").desc.indexOf("未接通") < 0 &&
    CMD.get("distill_start").desc.indexOf("DISTILL_UI.startDistill") >= 0 &&
    CMD.get("distill_upgrade").desc.indexOf("未接通") < 0 &&
    CMD.get("distill_upgrade").desc.indexOf("DISTILL_UI.startUpgrade") >= 0);

  /* ---------- 种子：一个剧本包 + 准备状态 + 未完成会话 ---------- */
  const pkg = PKG.createPackage("测试书");
  pkg.characters = [
    {name: "林黛玉", aliases: [], importance: 9, count: 10},
    {name: "薛宝钗", aliases: [], importance: 7, count: 5},
  ];
  pkg.distillModes = {林黛玉: "full", 薛宝钗: "batch"};
  PKG.updatePackage(pkg);
  store[PREP_KEY] = JSON.stringify({
    fileName: "测试书", textLen: TEXT.length, step: 2, depth: "full",
    discovered: pkg.characters,
    selected: {林黛玉: true, 薛宝钗: false},
    charModes: {林黛玉: "full", 薛宝钗: "batch"},
    plan: null, pkgId: pkg.id, ts: 1000,
  });
  store["nd_distill_sessions"] = JSON.stringify({
    [pkg.id]: {
      fileName: "测试书", chars: ["林黛玉", "薛宝钗"], depth: "full",
      pkgId: pkg.id, ckptKey: "nd_distill_ckpt_x",
      done: ["林黛玉"], charModes: {林黛玉: "full", 薛宝钗: "batch"}, ts: 2000,
    },
  });

  /* ---------- distill_status ---------- */
  let out = await callA("distill_status");
  t("status 有书名", out.indexOf("《测试书》") >= 0);
  t("status 有 runId/包ID", out.indexOf(pkg.id) >= 0);
  t("status 有阶段", out.indexOf("阶段：未完成") >= 0);
  t("status 有已选人数与分级", out.indexOf("已选角色：2 人") >= 0 &&
    out.indexOf("精蒸 1") >= 0 && out.indexOf("粗蒸 1") >= 0);
  t("status 有进度 done/total", out.indexOf("1/2") >= 0);

  /* ---------- distill_candidates ---------- */
  out = await callA("distill_candidates");
  t("candidates 列出林黛玉", out.indexOf("林黛玉") >= 0);
  t("candidates 列出薛宝钗", out.indexOf("薛宝钗") >= 0);
  t("candidates 有提及次数", out.indexOf("提及 10 次") >= 0 && out.indexOf("提及 5 次") >= 0);
  t("candidates 有戏份分", out.indexOf("戏份 ★9") >= 0 && out.indexOf("戏份 ★7") >= 0);
  t("candidates 有精/粗分级", out.indexOf("精蒸（full）") >= 0 && out.indexOf("粗蒸（sketch）") >= 0);
  t("candidates 有已选/未选", out.indexOf("已选") >= 0 && out.indexOf("未选") >= 0);

  /* ---------- distill_set_grade ---------- */
  out = await callA("distill_set_grade", {name: "薛宝钗", grade: "sketch"});
  t("set_grade 回执带读回", out.indexOf("读回：粗蒸（sketch）") >= 0);
  let p2 = PKG.getPackage(pkg.id);
  t("set_grade 写回剧本包 distillModes", p2.distillModes["薛宝钗"] === "batch");
  let prep2 = JSON.parse(store[PREP_KEY]);
  t("set_grade 写回准备状态 charModes", prep2.charModes["薛宝钗"] === "batch");
  let sess2 = JSON.parse(store["nd_distill_sessions"]);
  t("set_grade 写回未完成会话 charModes", sess2[pkg.id].charModes["薛宝钗"] === "batch");
  out = await callA("distill_set_grade", {name: "薛宝钗", grade: "full"});
  p2 = PKG.getPackage(pkg.id);
  t("set_grade 可改回精蒸", p2.distillModes["薛宝钗"] === "full");
  out = await callA("distill_set_grade", {name: "不存在的人", grade: "full"});
  t("set_grade 未知角色拒绝", out.indexOf("找不到角色") >= 0);
  out = await callA("distill_set_grade", {name: "薛宝钗", grade: "nope"});
  t("set_grade 非法档位拒绝", out.indexOf("grade 只能是") >= 0);

  /* ---------- distill_discover（真实入口 + LLM 桩） ---------- */
  out = await callA("distill_discover");
  t("discover 走真实入口并返回结果", out.indexOf("已对《测试书》跑完角色发现") >= 0);
  t("discover 返回发现人数", out.indexOf("发现 2 人") >= 0);
  t("discover 调用了桩 LLM（未真跑）", llmCalls > 0);
  const prep3 = JSON.parse(store[PREP_KEY]);
  const names = prep3.discovered.map(c => c.name);
  t("discover 写回准备状态（含林黛玉/薛宝钗）",
    names.indexOf("林黛玉") >= 0 && names.indexOf("薛宝钗") >= 0);
  t("discover 写回默认选择与分级",
    prep3.selected["林黛玉"] === true && prep3.charModes["薛宝钗"] === "full");

  /* 没有已载入文本时明确报错 */
  const savedReg = origRegistry;
  origRegistry = [];
  out = await callA("distill_discover");
  t("discover 无文本时明确报错", out.indexOf("没有已载入的待蒸文本") >= 0);
  origRegistry = savedReg;

  /* ---------- distill_start / distill_upgrade（已接通，委托真入口） ---------- */
  out = await callA("distill_start");
  t("start 调用到 DISTILL_UI.startDistill", uiCalls.startDistill === 1);
  t("start 返回回执而非错误", typeof out === "string" && out.indexOf("蒸馏启动入口") >= 0);

  /* upgrade 只对粗蒸档有效：把包内薛宝钗直接设回粗蒸（夹具直写）。
   * 不走 distill_set_grade：上面刚跑过 discover，新 prep 已按设计与旧包脱钩
   * （pkgId=null，见 commands.js distillPersistDiscovered 注释），
   * set_grade 只会写进新 prep、动不到这个既有包——那正是生产语义。 */
  const pkgU = PKG.getPackage(pkg.id);
  pkgU.distillModes["薛宝钗"] = "batch";
  PKG.updatePackage(pkgU);
  out = await callA("distill_upgrade", {name: "薛宝钗"});
  t("upgrade 调用到 DISTILL_UI.startUpgrade", uiCalls.startUpgrade.length === 1);
  t("upgrade 参数映射正确（pkg.id + name）",
    uiCalls.startUpgrade[0] && uiCalls.startUpgrade[0][0] === pkg.id &&
    uiCalls.startUpgrade[0][1] === "薛宝钗");
  t("upgrade 返回回执而非错误", typeof out === "string" && out.indexOf("精蒸补蒸入口") >= 0);

  /* 参数/状态不合法：结构化错误，不抛崩 */
  out = await callA("distill_upgrade", {});
  t("upgrade 缺 name 返回 {err}", !!out && typeof out.err === "string" && out.err.indexOf("name") >= 0);
  out = await callA("distill_upgrade", {name: "不存在的人"});
  t("upgrade 未知角色返回 {err}", !!out && out.err && out.err.indexOf("找不到角色") >= 0);
  out = await callA("distill_upgrade", {name: "林黛玉"});
  t("upgrade 已是精蒸档返回 {err}", !!out && out.err && out.err.indexOf("已经是精蒸档") >= 0);
  t("非法调用不触达真入口", uiCalls.startUpgrade.length === 1);

  /* 入口缺失：返回结构化错误而非抛崩 */
  const sd = ctx.DISTILL_UI.startDistill, su = ctx.DISTILL_UI.startUpgrade;
  delete ctx.DISTILL_UI.startDistill;
  delete ctx.DISTILL_UI.startUpgrade;
  out = await callA("distill_start");
  t("start 入口缺失返回 {err}", !!out && out.err && out.err.indexOf("startDistill 不可用") >= 0);
  out = await callA("distill_upgrade", {name: "薛宝钗"});
  t("upgrade 入口缺失返回 {err}", !!out && out.err && out.err.indexOf("startUpgrade 不可用") >= 0);
  ctx.DISTILL_UI.startDistill = sd;
  ctx.DISTILL_UI.startUpgrade = su;

  /* ---------- 无任务三态 ---------- */
  Object.keys(store).forEach(k => { delete store[k]; });
  out = await callA("distill_status");
  t("status 无任务时明确说无", out.indexOf("当前没有蒸馏任务") >= 0);

  console.log(`commands_phase2: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR", e && e.stack || e); process.exit(1); });
