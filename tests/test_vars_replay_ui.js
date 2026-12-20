/* AIRP B2: 状态重放下钻（任意轮查看/对比）+ 编辑/回溯/重生后重放落盘。
 * 纯函数 diffVars + app 页 openVarReplay/varReplayRound/varReplayCompare + syncVarReplayForChat。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log("ok -", name); }
  catch (e) { fail++; console.log("FAIL -", name, "\n     ", e.message); }
};
const patch = ops => "<UpdateVariable><JSONPatch>" + JSON.stringify(ops) + "</JSONPatch></UpdateVariable>";

/* ---------- 1. 纯函数 diffVars（在 vars.js 沙箱） ---------- */
const store = {};
const vctx = { console, localStorage: {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
} };
vctx.globalThis = vctx;
vm.createContext(vctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/vars.js", "utf8"), vctx);
const V = vctx.RP_VARS;

t("diffVars 返回 nested 新增/修改/删除路径及前后值", () => {
  assert.strictEqual(typeof V.diffVars, "function", "diffVars exported");
  const a = { 角色状态: { 母亲: { 亲密度: 5, 心情: "平静" }, 好感: 10 }, 旧字段: 1 };
  const b = { 角色状态: { 母亲: { 亲密度: 20, 心情: "平静" }, 好感: 10 }, 新字段: 2 };
  const d = V.diffVars(a, b);
  assert.strictEqual(d.changes.length, 3, JSON.stringify(d.changes));
  const by = Object.fromEntries(d.changes.map(c => [c.path, c]));
  assert.deepStrictEqual([by["角色状态.母亲.亲密度"].before, by["角色状态.母亲.亲密度"].after], [5, 20]);
  assert.strictEqual(by["角色状态.母亲.亲密度"].kind, "changed");
  assert.strictEqual(by["旧字段"].kind, "removed");
  assert.strictEqual(by["新字段"].kind, "added");
  assert.strictEqual(d.changed, 3);
  assert.strictEqual(V.diffVars(a, a).changes.length, 0);
});

/* ---------- 2. app_character 页面沙箱（载入真实 app_character.js） ---------- */
function fakeEl(reg){
  const el = {
    id: "", className: "", innerHTML: "", textContent: "", onclick: null, style: {},
    children: [],
    setAttribute(){}, removeAttribute(){}, addEventListener(){}, removeEventListener(){},
    appendChild(c){ this.children.push(c); if(reg && c && c.id) reg[c.id] = c; return c; },
    querySelector(){ return fakeEl(reg); }, querySelectorAll(){ return []; },
    classList: { add(){}, remove(){}, contains: ()=>true, toggle(){} },
    focus(){}, scrollIntoView(){},
  };
  return el;
}
function makeApp(history, card, initStore){
  const elreg = {}, mem = new Map(Object.entries(initStore || {}));
  const rec = { back: [], titles: [], subs: [], toasts: [] };
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: k => mem.delete(k), clear: () => mem.clear()
  };
  let currentHist = history;
  const sb = {
    console, Date, Math, JSON, RegExp, Object, Array, String, Number, Boolean,
    parseInt, parseFloat, encodeURIComponent, decodeURIComponent, isNaN,
    Promise, Map, Set, Error, TypeError,
    setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
    requestAnimationFrame: undefined, localStorage, scrollTo(){},
    document: {
      getElementById: id => (elreg[id] || null),
      createElement: () => fakeEl(elreg),
      addEventListener(){},
      body: { appendChild(c){ if(c && c.id) elreg[c.id] = c; }, classList: { add(){}, remove(){} }, children: [] }
    },
    window: null,
    esc: s => String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;"),
    jq: s => String(s == null ? "" : s).replace(/'/g, "\\'"),
    icon: () => "", titleEl: { innerHTML: "", textContent: "" }, subEl: { innerHTML: "", textContent: "" },
    view: { innerHTML: "", querySelector: () => null },
    __scrollKeepBegin: () => null, __scrollKeepEnd(){},
    uiMessage: (a, b) => rec.toasts.push(a + " " + (b || "")),
    openAnimated(){}, closeAnimated(){}, uiConfirm: async () => true,
    startChat(){}, chatKey: (r, n) => `nd_chat_${r}_${n}`,
    getHist: () => currentHist, getHistSafe: () => currentHist, saveHist: () => {},
    charHeroHTML: () => "",
    RP: { findCard: () => card },
    RP_PROMPT: { renderFields: () => "", LAYERS: { identity: [], core: [], speech: [], appearance: [], background: [] }, LABELS: {}, estTokens: () => 0 },
    isRealRun: () => false, runReady: () => true, guardRun: (r, repl) => { rec.back.push(repl); return true; },
    CHAT: { mode: "single", runId: "r1", name: "阿茶" },
    chatHistKey: () => "nd_chat_r1_阿茶",
  };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  elreg["view"] = sb.view;
  vm.runInContext(fs.readFileSync(WWW + "/rp/vars.js", "utf8"), sb, { filename: "vars.js" });
  vm.runInContext(fs.readFileSync(WWW + "/js/app_character.js", "utf8"), sb, { filename: "app_character.js" });
  sb.setHist = h => { currentHist = h; };
  return { sb, rec, mem, setHist: h => { currentHist = h; } };
}

const INIT_WB = [{ title: "[InitVar]", content: "角色状态:\n  母亲:\n    亲密度: 5\n  继父:\n    好感度: 10\n    怀疑度: 0" }];
const card = { name: "阿茶", fields: {}, worldbook: INIT_WB };
const hist = [
  { mid: "u1", role: "user", content: "第一句" },
  { mid: "a1", role: "assistant", content: "第一答" + patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 20 }]) },
  { mid: "u2", role: "user", content: "第二句" },
  { mid: "a2", role: "assistant", content: "第二答" + patch([{ op: "delta", path: "/角色状态/继父/怀疑度", value: 3 }]) },
  { mid: "u3", role: "user", content: "第三句" },
  { mid: "a3", role: "assistant", content: "第三答" + patch([{ op: "delta", path: "/角色状态/母亲/亲密度", value: 5 }]) }
];

t("重放页时间线：初始 + 每轮账本，展示变化值与任意轮入口", () => {
  const { sb } = makeApp(hist, card);
  sb.openVarReplay("r1", "阿茶");
  const html = sb.view.innerHTML;
  assert(html.includes("状态重放"), "页标题/入口");
  assert(html.includes("第1轮") && html.includes("第2轮") && html.includes("第3轮"), "三轮账本");
  assert(html.includes("角色状态.母亲.亲密度"), "变化路径");
  assert(html.includes("20") && html.includes("25"), "变化前后值");
  assert(html.includes("初始"), "初始轮");
  assert(html.includes("varReplayRound('r1','阿茶'"), "任意轮查看入口");
  assert(html.includes("varReplayCompare('r1','阿茶'"), "任意轮对比入口");
});

t("任意轮查看：第1轮/第3轮快照各自准确且互不污染", () => {
  const { sb } = makeApp(hist, card);
  sb.varReplayRound("r1", "阿茶", 1);
  let html = sb.view.innerHTML;
  assert(html.includes("第 1 轮") || html.includes("第1轮"), "轮次标题");
  assert(html.includes("亲密度：20"), "第1轮亲密度=20");
  assert(!html.includes("亲密度：25"), "第1轮不提前出现第3轮值");
  assert(html.includes("怀疑度：0"), "第1轮怀疑度仍为0");
  sb.varReplayRound("r1", "阿茶", 3);
  html = sb.view.innerHTML;
  assert(html.includes("亲密度：25"), "第3轮亲密度=25");
  assert(html.includes("怀疑度：3"), "第3轮怀疑度=3");
});

t("任意轮对比：第1轮 vs 第3轮只列真实差异（含 delta 结果）", () => {
  const { sb } = makeApp(hist, card);
  sb.varReplayCompare("r1", "阿茶", 1, 3);
  let html = sb.view.innerHTML;
  assert(html.includes("第1轮") && html.includes("第3轮"), "对比双方标题");
  assert(html.includes("角色状态.母亲.亲密度"), "变化路径");
  assert(html.includes("20") && html.includes("25"), "前后值");
  assert(html.includes("角色状态.继父.怀疑度") && html.includes("<code>changed</code>"), "修改字段标记");
  assert(!html.includes("角色状态.继父.好感度"), "无变化的字段不进 diff");
  sb.varReplayCompare("r1", "阿茶", 2, 2);
  html = sb.view.innerHTML;
  assert(html.includes("无差异") || html.includes("一致"), "相同轮次空差异提示");
});

t("空态：无历史 patch 时仍给初始状态与明确空态提示，不崩", () => {
  const { sb } = makeApp([{ mid: "a0", role: "assistant", content: "没有变量补丁" }], card);
  sb.openVarReplay("r1", "阿茶");
  assert(sb.view.innerHTML.includes("状态重放"), "空态仍渲染页面");
  assert(sb.view.innerHTML.includes("第1轮") || sb.view.innerHTML.includes("暂无"), "有空态或账本");
  sb.varReplayCompare("r1", "阿茶", 0, 1);
  assert(sb.view.innerHTML.includes("无差异") || sb.view.innerHTML.includes("一致"), "空态对比不崩");
});

t("编辑首轮补丁后重放落盘：第3轮值随第1轮改动重算（零 LLM）", () => {
  const cfg = { name: "阿茶", fields: {}, worldbook: INIT_WB, tavernStructure: { varSchema: null } };
  const { sb, mem } = makeApp(hist, cfg);
  sb.syncVarReplayForChat("nd_chat_r1_阿茶");
  let saved = JSON.parse(mem.get("nd_rp_vars_v1::r1::阿茶"));
  assert.strictEqual(saved.角色状态.母亲.亲密度, 25, "初始重放=25");
  assert.strictEqual(saved.角色状态.继父.怀疑度, 3, "初始重放怀疑度=3");
  /* 编辑第1轮：亲密度 replace 20 -> 50 */
  const edited = hist.map(m => m.mid === "a1" ? { ...m, content: "改写第一答" + patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 50 }]) } : m);
  sb.setHist(edited);
  sb.syncVarReplayForChat("nd_chat_r1_阿茶");
  saved = JSON.parse(mem.get("nd_rp_vars_v1::r1::阿茶"));
  assert.strictEqual(saved.角色状态.母亲.亲密度, 55, "编辑第1轮后第3轮=50+5=55");
  /* 回溯截到第1轮后重放：不应保留后面轮次污染 */
  sb.setHist(hist.slice(0, 2));
  sb.syncVarReplayForChat("nd_chat_r1_阿茶");
  saved = JSON.parse(mem.get("nd_rp_vars_v1::r1::阿茶"));
  assert.strictEqual(saved.角色状态.母亲.亲密度, 20, "回溯到第1轮后=20");
  assert.strictEqual(saved.角色状态.继父.怀疑度, 0, "回溯后不提前污染怀疑度");
});

t("公共入口接线：编辑/回溯/重生/删除路径都调用 syncVarReplayForChat（缺失时守卫不崩）", () => {
  const msgmenu = fs.readFileSync(WWW + "/js/app_msgmenu.js", "utf8");
  const saves = fs.readFileSync(WWW + "/js/app_saves.js", "utf8");
  const plot = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
  assert(msgmenu.includes("syncVarReplayForChat"), "消息编辑接入重放");
  assert(saves.includes("syncVarReplayForChat"), "回溯接入重放");
  assert(plot.includes("syncVarReplayForChat"), "重生/重试接入重放");
  const ch = fs.readFileSync(WWW + "/js/app_character.js", "utf8");
  assert(ch.includes("openVarReplay(") && ch.includes("状态重放"), "角色详情页有状态重放入口");
});

console.log(`vars_replay_ui: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
