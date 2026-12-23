"use strict";
/* 小助手全量实测生产 bug 回归（2026-12-15）
 * 覆盖报告 B01-B09：tools_list 目录截断 / forget_memory 读回一致性 /
 * drop_bag_item 错误对象序列化 / delete_stage 身份与复核 / search_worldbook
 * 自建触发词 / distill_start|upgrade 拒绝反馈 / image_generate|portrait 未验活报成功。
 * 运行：node tests/test_asst_fulltest_bugs.js（可用 ROOT 指向旧代码做红验证） */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = process.env.ROOT || path.resolve(__dirname, "..");
const WWW = fs.existsSync(path.join(ROOT, "assets/www")) ? "assets/www" : "www";
const rp = f => fs.readFileSync(path.join(ROOT, WWW, "rp", f), "utf8");

let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) { pass++; console.log("  ok " + name); }
  else { fail++; console.log("  FAIL " + name + (extra ? " :: " + extra : "")); }
};

function mkEl() {
  return { innerHTML: "", textContent: "", value: "", style: {}, dataset: {},
    classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } },
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
    setAttribute(){}, getAttribute(){ return null; }, closest(){ return null; },
    scrollTo(){}, focus(){} };
}

const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
  key: i => Object.keys(store)[i] || null,
  get length(){ return Object.keys(store).length; },
};
const els = {};
const document = {
  body: mkEl(), head: mkEl(), documentElement: mkEl(),
  getElementById: id => els[id] || (els[id] = mkEl()),
  querySelector: sel => { const m = String(sel).match(/^#([\w-]+)$/); return m ? (els[m[1]] || (els[m[1]] = mkEl())) : null; },
  querySelectorAll: () => [], createElement: () => mkEl(),
  addEventListener(){}, removeEventListener(){},
};
let loreStore = [];
let staleMem = null;
const ctx = {
  localStorage, document,
  console: { log(){}, warn(){}, error(){}, info(){} },
  alert(){}, confirm(){ return true; }, prompt(){ return null; },
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  requestAnimationFrame: () => 0,
  fetch: () => Promise.reject(new Error("no net")),
  navigator: { userAgent: "node" },
  addEventListener(){}, scrollTo(){},
  Date, Math, JSON, RegExp, Object, Array, String, Number, Boolean,
  parseInt, parseFloat, Promise, Map, Set, Error,
  __DATA__: {
    index: [{ id: "jiumeng", title: "旧梦怪诞" }],
    runs: { jiumeng: { run_id: "jiumeng", novel: "旧梦怪诞", characters: ["林远"], worldbook: [], relations: [], arcs: [], openings: {} } },
    rp_cards: {},
  },
  RP_LAZY: { ensureGroup: () => Promise.resolve(), groupReady: () => true },
  getLore: () => loreStore,
  saveLore: (rid, arr) => { loreStore = arr; },
  getRpCfg: () => ({}), saveRpCfg: () => {},
  CHAT: { mode: "single", runId: "jiumeng", name: "林远" },
  chatHistKey: () => "nd_chat_jiumeng_林远",
  getHist: () => [],
};
ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
vm.createContext(ctx);
["scope.js", "plotrun.js", "wcoverride.js", "bagquest.js"].forEach(f => {
  vm.runInContext(rp(f), ctx, { filename: f });
});
const WC = {
  name: "旧梦怪诞",
  directorDefinitions: [{
    title: "测试蓝图",
    stages: [
      { id: "s1", title: "第一幕", description: "开幕", nodeIds: ["n1"] },
      { id: "s2", title: "第二幕", description: "收束", nodeIds: [] },
    ],
    nodes: [{ id: "n1", stageId: "s1", title: "节点一", intent: "意图", actorIds: [], sourceRefs: [] }],
  }],
};
ctx.__WC = WC;
ctx.__WORLDCARD_jiumeng = WC;
ctx.getWorldcard = id => (id === "jiumeng" ? ctx.RP_WCOVERRIDE.merged(id, WC) : null);
["theme.js", "classics.js", "toolreg.js", "commands.js", "tools_ext.js", "assistant.js"].forEach(f => {
  vm.runInContext(rp(f), ctx, { filename: f });
});
const A = ctx.ASSISTANT, OV = ctx.RP_WCOVERRIDE;
const CTX = { runId: "jiumeng", charName: "林远", chatId: "nd_chat_jiumeng_林远", snapshot: "测试", hooks: {} };
const CFG = { key: "sk-test", base: "https://llm.test/v1", model: "m" };

function lastToolOut(hist, name) {
  const pref = "[工具结果·" + name + "]";
  for (let i = hist.length - 1; i >= 0; i--) {
    const c = String(hist[i].content || "");
    if (c.indexOf(pref) === 0) return c.slice(pref.length).trim();
  }
  return null;
}
async function invokeRead(name, args) {
  A.clearHistory();
  let step = 0;
  const callChat = async () => step++ === 0
    ? '<tool>' + JSON.stringify({ name, args: args || {} }) + '</tool>' : "完成。";
  await A.chat("测试 " + name, CFG, callChat, CTX, {});
  const hist = A.getHistory();
  return { out: lastToolOut(hist, name), hist: hist.map(m => String(m.content || "")) };
}
async function invokeWrite(name, args, opts) {
  opts = opts || {};
  A.clearHistory();
  const queue = (opts.preReads || []).map(p => ({ name: p.name, args: p.args || {} }));
  queue.push({ name, args: args || {} });
  let step = 0;
  const callChat = async () => step < queue.length
    ? '<tool>' + JSON.stringify(queue[step++]) + '</tool>' : "完成。";
  const r = await A.chat("测试 " + name, CFG, callChat, CTX, {});
  let refusal = null;
  if (r.pending) {
    if (opts.double) refusal = await A.execPending({}, callChat, CTX, {});
    await A.execPending({}, callChat, CTX, {}, { double: !!opts.double });
  }
  const hist = A.getHistory();
  return { pending: r.pending, out: lastToolOut(hist, name), hist: hist.map(m => String(m.content || "")), refusal };
}

(async () => {
  /* B01 tools_list 目录不被 2400 截断，记忆域工具在投喂结果里 */
  {
    const r = await invokeRead("tools_list", {});
    const toolMsg = r.hist.filter(m => m.indexOf("[工具结果·tools_list]") === 0).pop() || "";
    t("B01 tools_list 投喂结果含 memory_add_fact 且非残目录",
      /memory_add_fact/.test(toolMsg) && /共 116 个工具/.test(toolMsg) && toolMsg.length > 6000,
      "len=" + toolMsg.length + " tail=" + toolMsg.slice(-60));
  }

  /* B02 forget_memory：存储缓存落后于 localStorage 时也读到最新值，复核按目标消失判 */
  {
    store["nd_asst_memory_v1"] = JSON.stringify(["alpha 条目", "beta 条目"]);
    staleMem = store["nd_asst_memory_v1"];
    ctx.RP_STORE = {
      getSync: k => (k === "nd_asst_memory_v1" ? staleMem : null),
      cacheSet: () => {}, syncBig: () => {}, removeItemAsync: () => {},
    };
    const r = await invokeWrite("forget_memory", { text: "alpha" });
    const mem = A.memLoad();
    t("B02 forget_memory 后同步读回不含目标且复核如实确认",
      mem.length === 1 && mem[0] === "beta 条目" && /已回读确认忘掉/.test(String(r.out)),
      "mem=" + JSON.stringify(mem) + " out=" + String(r.out).slice(0, 120));
    delete ctx.RP_STORE;
  }

  /* B03 命令层 {err} 不再序列化成 [object Object] */
  {
    const r = await invokeWrite("drop_bag_item", { name: "不存在" });
    t("B03 drop_bag_item 空行囊错误可读且不是 [object Object]",
      r.out && r.out.indexOf("[object Object]") < 0 && /行囊|空的/.test(r.out),
      "out=" + String(r.out).slice(0, 120));
    ctx.RP_BAGQ.addItem(ctx.chatHistKey(), "测试玉佩", 1, "");
    const r2 = await invokeWrite("drop_bag_item", { name: "测试玉佩" });
    t("B03 drop_bag_item 成功文案仍正常", /已从行囊移除/.test(String(r2.out)) && ctx.RP_BAGQ.bag(ctx.chatHistKey()).length === 0,
      "out=" + String(r2.out).slice(0, 120));
  }

  /* B04 delete_stage：改名+隐藏后按新标题定位同一幕删除；复核按固定 id，失败不得假成功 */
  {
    const pre = [{ name: "list_custom_stages", args: { runId: "jiumeng" } }];
    await invokeWrite("add_stage", { title: "测试自建幕", description: "描述", runId: "jiumeng", nodes: ["节点一"] }, { preReads: pre });
    await invokeWrite("edit_stage", { stage: "测试自建幕", title: "测试自建幕改", description: "改后描述", runId: "jiumeng" }, { preReads: pre });
    const hideR = await invokeWrite("hide_stage", { stage: "测试自建幕改", hide: true, runId: "jiumeng" }, { preReads: pre });
    t("B04 hide_stage 改名后复核按有效标题认到同一幕",
      /已隐藏/.test(String(hideR.out)) && /复核：已回读确认（已隐藏）/.test(String(hideR.out)),
      "out=" + String(hideR.out).slice(0, 160));
    const id0 = OV.load("jiumeng").addedStages[0] && OV.load("jiumeng").addedStages[0].id;
    const delR = await invokeWrite("delete_stage", { stage: "测试自建幕改", runId: "jiumeng" }, { preReads: pre, double: true });
    const ovAfter = OV.load("jiumeng");
    t("B04 隐藏+改名的自建幕可删除，返回已删除且复核确认",
      /已删除/.test(String(delR.out)) && /复核：已回读确认删除/.test(String(delR.out)) && ovAfter.addedStages.length === 0,
      "out=" + String(delR.out).slice(0, 180) + " added=" + ovAfter.addedStages.map(s => s.title));
    t("B04 删除的是同一 id（节点一并清掉）", !!id0 && !ovAfter.addedNodes.some(n => n.stageId === id0));
    const missR = await invokeWrite("delete_stage", { stage: "不存在的幕", runId: "jiumeng" }, { preReads: pre, double: true });
    t("B04 目标不存在时如实报失败，不出现已回读确认删除",
      /找不到/.test(String(missR.out)) && !/已回读确认删除/.test(String(missR.out)),
      "out=" + String(missR.out).slice(0, 180));
  }

  /* B05 search_worldbook 检索自建条目触发词 keys/key */
  {
    loreStore = [{ title: "测试世界书条目", keys: ["测试关键词"], key: ["测试关键词"], content: "测试世界书内容" }];
    const r = await invokeRead("search_worldbook", { keyword: "测试关键词", runId: "jiumeng" });
    t("B05 search_worldbook 命中自建条目触发词", /测试世界书条目/.test(String(r.out)),
      "out=" + String(r.out).slice(0, 140));
  }

  /* B06/B07 蒸馏入口拒绝必须回传给调用方，不能泛化成已调用入口 */
  {
    ctx.DISTILL_UI = {
      startDistill: async () => ({ ok: false, reason: "请至少选一个角色" }),
      startUpgrade: async () => ({ ok: false, reason: "补蒸要读原文：先回蒸馏页上传《测试书》的 .txt" }),
    };
    const s = await A._tools.distill_start.run({}, CTX);
    t("B06 distill_start 回传界面拒绝原因且不报已调用入口",
      s && typeof s === "object" && /请至少选一个角色/.test(String(s.err || "")) && !/已调用蒸馏启动入口/.test(String(s)),
      "out=" + JSON.stringify(s));
    store["nd_package_index"] = JSON.stringify([{ id: "pkg_t1" }]);
    store["nd_package_pkg_t1_meta"] = JSON.stringify({
      id: "pkg_t1", novel: "测试书", characters: [{ name: "测试角色" }], distillModes: { "测试角色": "batch" },
    });
    const u = await A._tools.distill_upgrade.run({ name: "测试角色", pkgId: "pkg_t1" }, CTX);
    t("B07 distill_upgrade 回传缺原文拒绝且不报已调用补蒸入口",
      u && typeof u === "object" && /补蒸要读原文/.test(String(u.err || "")) && !/调用精蒸补蒸入口/.test(String(u)),
      "out=" + JSON.stringify(u));
    /* 兼容旧桩：入口无返回值时仍回执成功文案（既有 phase2 测试口径） */
    ctx.DISTILL_UI.startDistill = async () => undefined;
    const legacy = await A._tools.distill_start.run({}, CTX);
    t("B06 入口返回 undefined 时仍给成功回执（兼容旧入口/桩）",
      typeof legacy === "string" && /蒸馏启动入口/.test(legacy), "out=" + String(legacy));
  }

  /* B08/B09 生图未验活不得报已生成；验活通过才报成功 */
  {
    let probes = 0, probeOk = false;
    ctx.RP_SCENEIMG = {
      generate: async () => "https://image.pollinations.ai/prompt/test",
      probeImage: async () => { probes++; return probeOk; },
    };
    const gFail = await A._tools.image_generate.run({ prompt: "测试画面" }, CTX);
    t("B08 image_generate 图片加载失败报失败且不报已生成",
      /生图失败/.test(String(gFail)) && !/图已生成/.test(String(gFail)) && probes >= 1,
      "out=" + String(gFail));
    ctx.RP = { findCard: (r, n) => (n === "林黛玉" ? { name: "林黛玉", fields: { appearance_feature: "眉目含愁", voice_dressing: "月白裙" } } : null) };
    const pFail = await A._tools.image_portrait.run({ name: "林黛玉", runId: "jiumeng" }, CTX);
    t("B09 image_portrait 图片加载失败报失败且不报已生成",
      /立绘生成失败/.test(String(pFail)) && !/立绘已生成/.test(String(pFail)),
      "out=" + String(pFail));
    probeOk = true;
    const gOk = await A._tools.image_generate.run({ prompt: "测试画面" }, CTX);
    const pOk = await A._tools.image_portrait.run({ name: "林黛玉", runId: "jiumeng" }, CTX);
    t("B08/B09 图片验活通过才报已生成", /图已生成/.test(String(gOk)) && /立绘已生成/.test(String(pOk)),
      "g=" + String(gOk) + " p=" + String(pOk));
  }

  console.log(fail ? ("ASST FULLTEST BUGS FAIL x" + fail + " (pass " + pass + ")") : ("ASST FULLTEST BUGS ALL PASS (" + pass + ")"));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR", e && e.stack || e); process.exit(1); });
