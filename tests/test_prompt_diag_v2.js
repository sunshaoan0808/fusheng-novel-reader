/* AIRP A2: promptDiag 升级「本轮请求装配」下钻面板
 * 假 DOM 验收：总览（输入上限/各段 token/裁剪）→ 逐条原始正文+来源路径 +
 * 世界书/记忆诊断表（消费 lastAssembly），原因码/来源路径/空态断言。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES } = require("./lib_appsrc.js");

function mkClassList(){
  const s = new Set();
  return {
    add(c){ s.add(c); }, remove(c){ s.delete(c); },
    toggle(c, on){ if(on === undefined){ s.has(c) ? s.delete(c) : s.add(c); } else if(on) s.add(c); else s.delete(c); },
    contains(c){ return s.has(c); }
  };
}
function mkEl(id){
  return {
    id: id || "", innerHTML: "", textContent: "", value: "", checked: false,
    style: {}, dataset: {}, disabled: false, children: [],
    classList: mkClassList(),
    addEventListener(){}, removeEventListener(){}, appendChild(c){ this.children.push(c); return c; },
    remove(){}, setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){},
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
    getBoundingClientRect(){ return {top:0,height:0}; }, insertBefore(c){ return c; }
  };
}
const els = {}, toasts = [];
const doc = {
  body: mkEl(), head: mkEl(), documentElement: mkEl(),
  addEventListener(){},
  getElementById: id => els[id] || null,
  querySelector: sel => {
    const m = String(sel).match(/^#([\w-]+)$/);
    if(m) return els[m[1]] || (els[m[1]] = mkEl(m[1]));
    return mkEl("qs");
  },
  querySelectorAll: () => [],
  createElement: () => mkEl()
};
const store = {};
const ls = {
  getItem(k){ return (k in store) ? store[k] : null; },
  setItem(k, v){ store[k] = String(v); },
  removeItem(k){ delete store[k]; },
  key(i){ return Object.keys(store)[i] || null; },
  get length(){ return Object.keys(store).length; }
};
const ctx = {
  localStorage: ls, document: doc, console,
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  requestAnimationFrame: () => 0, fetch: () => Promise.reject(new Error("no net")),
  navigator: { userAgent: "node" }, addEventListener(){}, scrollTo(){},
  alert(){}, confirm(){ return true; }, prompt(){ return null; },
  Image: function(){ return mkEl(); }
};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
const pre = ["data.js", "icons.js", "rp/escutil.js", "rp/lorebook.js", "rp/prompt.js", "rp/persona.js", "rp/memory.js",
  "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js", "rp/group.js", "rp/cardexport.js",
  "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js", "rp/heartbeat.js", "rp/soul_config.js"];
for(const f of pre.concat(APP_FILES(WWW))){
  vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
}
const run = code => vm.runInContext(code, ctx);
ctx.rpToast = m => toasts.push(String(m));

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log("ok -", name); }
  catch (e) { fail++; console.log("FAIL -", name, "\n     ", e.message); }
};
const viewHTML = () => run("view.innerHTML");
const titleHTML = () => run("titleEl.innerHTML");

run('CHAT.mode="single";CHAT.runId="r1";CHAT.name="林远";CHAT.members=[];');

/* 构造真实 A1 快照: 世界书多原因码 + 记忆超预算 + 历史成对裁剪 + 段超预算 */
const WB = [
  { id: "w_match", name: "帮派", key: ["帮派"], content: "城里有三大帮派。", enabled: true },
  { id: "w_big", name: "长设定", key: ["帮派"], content: "长".repeat(300), enabled: true },
  { id: "w_off", name: "停用条目", key: ["帮派"], content: "不该出现", enabled: false },
  { id: "w_nop", name: "主词未中", key: ["不存在的词"], content: "不会触发" },
  { id: "w_sec", name: "辅词不符", key: ["帮派"], keysecondary: ["令牌"],
    selectiveLogic: 0, content: "需要令牌才出现" }
];
const CARD = { name: "林远", fields: { core_traits: "冷静", background: "背".repeat(2500) } };
const HIST = [
  { role: "user", content: "旧".repeat(700) },
  { role: "assistant", content: "旧答" },
  { role: "user", content: "说说帮派的事" },
  { role: "assistant", content: "新答一下" }
];
run(`RP_MEM.save('r1','n1',{short:[
  {id:1,time:'昨天',fact:'甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥'},
  {id:2,time:'前天',fact:'一二三四五六七八九十百千万亿兆京垓秭穰沟涧正载'}
]})`);
const build = run(`RP_PROMPT.buildMessages(${JSON.stringify(CARD)}, {
  novel: "旧梦", worldbook: ${JSON.stringify(WB)}, relations: [],
  history: ${JSON.stringify(HIST)},
  memBudgeted: { runId: "r1", name: "n1" }
}, { maxContext: 1024, response: 512, memBudget: 300 })`);
assert(build && build.lastAssembly, "A1 快照存在");
const asm = JSON.parse(JSON.stringify(build.lastAssembly));
const stats = JSON.parse(JSON.stringify(build.stats));

t("recordLastPrompt 关联 lastAssembly，总览渲染输入上限/各段 token/裁剪", () => {
  run(`recordLastPrompt(${JSON.stringify(stats)})`);
  run("promptDiag()");
  const html = viewHTML();
  assert(html.includes("本轮请求装配 · 总览"), "总览卡片");
  assert(html.includes("输入上限 1024"), "输入上限");
  assert(html.includes("各段 token / 裁剪"), "各段 token/裁剪区");
  assert(html.includes("card.fields→background"), "段来源路径");
  assert(html.includes("over-budget"), "段裁剪原因码");
  assert(html.includes("pair-over-budget"), "历史裁剪原因码");
  assert(html.includes("逐条正文"), "逐条正文入口");
  assert(html.includes("世界书诊断"), "世界书诊断入口");
  assert(html.includes("记忆诊断"), "记忆诊断入口");
  assert(titleHTML().includes("Prompt 诊断"), "页标题");
});

t("逐条正文下钻：原始正文 + 来源路径 + 裁剪原因码", () => {
  run("promptDiag('segments')");
  const html = viewHTML();
  assert(html.includes("逐条原始正文与来源路径"), "正文页标题");
  assert(html.includes("城里有三大帮派"), "保留世界书原始正文");
  assert(html.includes("冷静"), "保留人设段原始正文");
  assert(html.includes("lorebook→lore"), "lore 来源路径");
  assert(html.includes("card.fields→background"), "background 来源路径");
  assert(html.includes("over-budget"), "整段裁剪原因码");
  assert(html.includes("来源"), "来源标注");
});

t("世界书诊断表：六类原因码/来源路径/命中词", () => {
  run("promptDiag('worldbook')");
  const html = viewHTML();
  assert(html.includes("世界书诊断表"), "世界书诊断表标题");
  for(const code of ["matched", "disabled", "budget-exceeded", "no-primary-hit", "secondary-failed"]){
    assert(html.includes("<code>" + code + "</code>"), "原因码 " + code);
  }
  assert(html.includes("lorebook#w_match"), "来源路径 w_match");
  assert(html.includes("lorebook#w_off"), "来源路径 w_off");
  assert(html.includes("命中词：帮派"), "命中词");
  assert(html.includes("入选") && html.includes("未入选"), "入选状态");
});

t("记忆诊断表：入选/淘汰原因码 + 来源路径 + 正文", () => {
  run("promptDiag('memory')");
  const html = viewHTML();
  assert(html.includes("记忆诊断表"), "记忆诊断表标题");
  assert(html.includes("共 2 条 · 入选 1 条 · 淘汰 1 条"), "LeanMem 迁移后不重复产出旧 short 幽灵行");
  assert(html.includes("memory#event3:1"), "旧条目来源路径（LeanMem 迁移后来自 event3）");
  assert(html.includes("memory#event3:2"), "新条目来源路径（LeanMem 迁移后来自 event3）");
  assert(!html.includes("memory#short:1"), "LeanMem 渲染 event3 时不再混入未渲染的 short 重复行");
  assert(html.includes("<code>selected</code>"), "入选原因码");
  assert(html.includes("<code>budget-exceeded</code>"), "淘汰原因码");
  assert(html.includes("甲乙丙丁"), "记忆正文");
  assert(html.includes("淘汰"), "淘汰状态");

  /* 同类来源路径与原因码覆盖：legacy short / iron-only row0 / perspective-filtered */
  run(`(function(){
    var savedLp = window.__LAST_PROMPT__;
    var savedCfg = localStorage.getItem("nd_rp_cfg_v1");
    try{
      localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({leanmem: false}));
      RP_MEM.save("r_leg", "n_leg", {
        short: [
          {id: 1, time: "昨天", fact: "甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥"},
          {id: 2, time: "前天", fact: "一二三四五六七八九十百千万亿兆京垓秭穰沟涧正载"}
        ],
        long: "一段长远往事印象"
      });
      var bLeg = RP_PROMPT.buildMessages(${JSON.stringify(CARD)}, {
        novel: "旧梦", worldbook: [], relations: [],
        history: [{role: "user", content: "你好"}],
        memBudgeted: {runId: "r_leg", name: "n_leg"}
      }, {maxContext: 1024, response: 512, memBudget: 100});
      window.__LAST_PROMPT__ = {stats: bLeg.stats, assembly: bLeg.lastAssembly};
      promptDiag("memory");
      if(view.innerHTML.indexOf("memory#short:1") < 0 || view.innerHTML.indexOf("memory#short:2") < 0)
        throw new Error("关闭 LeanMem 时应产出 memory#short:1/2 来源路径");
      if(view.innerHTML.indexOf("memory#long") < 0)
        throw new Error("long 池应产出 memory#long 来源路径");

      RP_MEM.saveIronLaw("r_iron", "n_iron", "", "铁律：绝不违背誓言");
      var bIron = RP_PROMPT.buildMessages(${JSON.stringify(CARD)}, {
        novel: "旧梦", worldbook: [], relations: [],
        history: [{role: "user", content: "你好"}],
        memBudgeted: {runId: "r_iron", name: "n_iron"}
      }, {maxContext: 1024, response: 512, memBudget: 300});
      window.__LAST_PROMPT__ = {stats: bIron.stats, assembly: bIron.lastAssembly};
      promptDiag("memory");
      if(view.innerHTML.indexOf("memory#row0") < 0 || view.innerHTML.indexOf("绝不违背誓言") < 0)
        throw new Error("仅铁律注入时应回落 memory#row0 展示正文");

      window.__LAST_PROMPT__ = {stats: bIron.stats, assembly: {
        segments: [], worldbookDiagnostics: [], historyKeep: [], historyDrop: [],
        memoryRows: [{id: 9, pool: "important", text: "密事", tokens: 5, selected: false, reason: "perspective-filtered"}],
        budget: {maxCtx: 1024, avail: 512}, totals: {}
      }};
      promptDiag("memory");
      if(view.innerHTML.indexOf("视角隔离") < 0 || view.innerHTML.indexOf("memory#important:9") < 0)
        throw new Error("视角隔离原因码中文标签与缺省来源路径兜底");
    } finally {
      if(savedCfg == null) localStorage.removeItem("nd_rp_cfg_v1"); else localStorage.setItem("nd_rp_cfg_v1", savedCfg);
      window.__LAST_PROMPT__ = savedLp;
    }
  })()`);
});

t("历史裁剪下钻：成对保留/成对超预算原因码", () => {
  run("promptDiag('history')");
  const html = viewHTML();
  assert(html.includes("历史裁剪"), "历史页标题");
  assert(html.includes("history#0") && html.includes("history#3"), "历史索引来源路径");
  assert(html.includes("<code>pair-kept</code>"), "成对保留原因码");
  assert(html.includes("<code>pair-over-budget</code>"), "成对超预算原因码");
});

t("空态：装配数组全空时各下钻页显示空态", () => {
  run(`window.__LAST_PROMPT__ = {stats: {maxCtx: 2048, avail: 1336, sysTokens: 10, histTokens: 0,
    histKept: 0, segTokens: {}, memPools: {}}, hasWorldsim:false, hasDirector:false,
    memPools: null, assembly: {segments: [], worldbookDiagnostics: [], memoryRows: [],
      historyKeep: [], historyDrop: [], budget: {maxCtx:2048, avail:1336}, totals: {}}};`);
  run("promptDiag('segments')");
  assert(viewHTML().includes("本轮无分段装配数据"), "分段空态");
  run("promptDiag('worldbook')");
  assert(viewHTML().includes("本轮无世界书诊断数据"), "世界书空态");
  run("promptDiag('memory')");
  assert(viewHTML().includes("本轮无记忆诊断数据"), "记忆空态");
  run("promptDiag('history')");
  assert(viewHTML().includes("本轮无历史装配数据"), "历史空态");
  run("promptDiag()");
  assert(viewHTML().includes("本轮无分段装配数据") && viewHTML().includes("本轮无历史裁剪"), "总览空态");
});

t("空态：无 lastAssembly 快照时总览/下钻提示暂无快照", () => {
  run(`window.__LAST_PROMPT__ = {stats: {maxCtx: 2048, avail: 1336, sysTokens: 10, histTokens: 0,
    histKept: 0, segTokens: {}, memPools: {}}, hasWorldsim:false, hasDirector:false,
    memPools: null, assembly: null};
    var __origGetAsm = RP_PROMPT.getLastAssembly;
    RP_PROMPT.getLastAssembly = function(){ return null; };`);
  try{
    run("promptDiag()");
    assert(viewHTML().includes("本轮暂无请求装配快照"), "总览无快照空态");
    run("promptDiag('segments')");
    assert(viewHTML().includes("本轮暂无请求装配快照"), "下钻无快照空态");
  } finally {
    run("RP_PROMPT.getLastAssembly = __origGetAsm;");
  }
});

t("无 prompt 时仍提示先发一句话；入口留在聊天抽屉", () => {
  run("window.__LAST_PROMPT__ = null;");
  toasts.length = 0;
  run("promptDiag()");
  assert(toasts.some(m => m.includes("先发一句话")), "无 prompt toast");
  const core = fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8");
  assert(core.includes("promptDiag()") && core.includes("Prompt 诊断"), "聊天抽屉入口保留");
  const cs = fs.readFileSync(WWW + "/js/app_chat_settings.js", "utf8");
  assert(cs.includes("蓝图编辑") && cs.includes("promptBpToggle"), "既有蓝图编辑保留");
});

console.log(`prompt diag v2: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
