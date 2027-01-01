/* app_character.js 打磨回归 (polish/character-qwen)
 * 逐项对应报告 /home/hatch/workspace/dispatch/character-polish-report.md。
 * 口径: 整段载入 www/js/app_character.js 进 vm 沙箱, 外部依赖(RP/DOM/storage)全部打桩。 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if(cond){ pass++; console.log("  ok:", name); }
  else { fail++; console.log("  FAIL:", name, extra !== undefined ? JSON.stringify(extra) : ""); }
};

/* ---------- 沙箱 ---------- */
function fakeEl(reg){
  const el = {
    id: "", className: "", innerHTML: "", onclick: null, style: {},
    children: [],
    setAttribute(){}, removeAttribute(){}, addEventListener(){}, removeEventListener(){},
    appendChild(c){ this.children.push(c); if(reg && c && c.id) reg[c.id] = c; return c; },
    querySelector(){ return fakeEl(reg); },
    querySelectorAll(){ return []; },
    classList: { add(){}, remove(){}, contains: ()=>true, toggle(){} },
    focus(){}, scrollIntoView(){},
  };
  return el;
}
function makeSandbox(){
  const elreg = {};
  const mem = new Map();
  const rec = { uiMessages: [], startChat: [], renders: [], guardReplays: [] };
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { if(localStorage.__fail) throw new Error("QuotaExceededError"); mem.set(k, String(v)); },
    removeItem: k => mem.delete(k),
    clear: () => mem.clear(),
    __fail: false,
  };
  const sb = {
    console, Date, Math, JSON, RegExp, Object, Array, String, Number, Boolean,
    parseInt, parseFloat, encodeURIComponent, decodeURIComponent, isNaN,
    Promise, Map, Set, Error, TypeError,
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    requestAnimationFrame: undefined,
    localStorage,
    document: {
      getElementById: id => (elreg[id] || null),
      createElement: () => fakeEl(elreg),
      addEventListener: () => {},
      body: { appendChild(c){ if(c && c.id) elreg[c.id] = c; this.children.push(c); }, classList: { add(){}, remove(){} }, children: [] },
    },
    window: null, // 下面指向 sb
    /* --- app 全局桩 --- */
    esc: s => String(s == null ? "" : s),
    jq: s => String(s == null ? "" : s).replace(/'/g, "\\'"),
    icon: () => "",
    titleEl: { innerHTML: "", textContent: "" },
    subEl: { innerHTML: "", textContent: "" },
    view: { innerHTML: "", querySelector: () => null },
    __scrollKeepBegin: (k) => { rec.renders.push(k); return null; },
    __scrollKeepEnd: () => {},
    uiMessage: (a, b) => { rec.uiMessages.push(a); },
    openAnimated: () => {}, closeAnimated: () => {},
    uiConfirm: async () => true,
    startChat: (r, n) => { rec.startChat.push([r, n]); },
    chatKey: (r, n) => `nd_chat_${r}_${n}`,
    getHist: () => [],
    saveHist: () => {},
    charHeroHTML: () => "",
    RP: { findCard: (r, n) => ({ name: n, fields: {} }) },
    RP_PROMPT: { renderFields: () => "", LAYERS: { identity: [], core: [], speech: [], appearance: [], background: [] }, LABELS: {}, estTokens: () => 0 },
    isRealRun: () => false,
    runReady: () => true,
    guardRun: (runId, replay) => { rec.guardReplays.push(replay); return true; },
  };
  vm.createContext(sb);
  elreg["view"] = sb.view; /* showCardEvo/showRelManager 走 getElementById("view") */
  sb.window = sb; sb.globalThis = sb;
  vm.runInContext(fs.readFileSync(path.join(WWW, "js", "app_character.js"), "utf8"), sb, { filename: "app_character.js" });
  return { sb, rec, elreg, localStorage, mem };
}
const runIn = (sb, expr) => vm.runInContext(expr, sb);

/* ---------- #1 cardOpenings: 坏 openings 条目不得变成 "[object Object]" 上屏 ---------- */
{
  const { sb } = makeSandbox();
  sb.RP = { findCard: () => ({ greeting: "G0", altGreetings: ["G1"] }) };
  sb.__DATA__ = { runs: { r1: { openings: { 林冲: [{}, "好开场", { text: "有标签", situation: "雪夜", }, 42, "", null] } } } };
  const ops = runIn(sb, "cardOpenings(\"r1\",\"林冲\")").map(o => o.text);
  t("#1 无 text 的对象/数字/空值条目不上屏, 字符串与 {text} 正常收",
    JSON.stringify(ops) === JSON.stringify(["G0", "G1", "好开场", "有标签"]), ops);
}

/* ---------- #2 openSheet: prefRankOpeningOrder 返回越界/坏下标不得炸面板 ---------- */
{
  const { sb, elreg } = makeSandbox();
  sb.RP = { findCard: () => ({ greeting: "G0", altGreetings: ["G1"] }) };
  sb.prefRankOpeningOrder = () => [99, "x", 0];
  let threw = null;
  try{ runIn(sb, "openSheet(true, \"r1\", \"林冲\")"); }catch(e){ threw = e.message; }
  t("#2 坏排序下标不打崩开场面板", threw === null, threw);
  const html = (elreg["opensheet"] || {}).innerHTML || "";
  t("#2 坏下标回落后两个开场仍全部在列",
    html.indexOf("G0") >= 0 && html.indexOf("G1") >= 0 && (html.match(/opitem/g) || []).length >= 2, html.slice(0, 200));
}

/* ---------- #3 chatWithOpening: 清史写失败必须中止并提示, 不得带病进聊 ---------- */
{
  const { sb, rec } = makeSandbox();
  sb.getHist = () => [{ role: "ai", content: "开场" }]; // 无用户消息 → 不走备份分支
  sb.saveHist = () => { throw new Error("QuotaExceeded"); };
  let threw = null;
  try{ runIn(sb, "chatWithOpening(\"r1\",\"林冲\",2)").catch(e => { threw = e.message; }); }catch(e){ threw = e.message; }
  t("#3 saveHist 失败: 不进聊天", rec.startChat.length === 0 && threw === null, { startChat: rec.startChat, threw });
  t("#3 saveHist 失败: 给出可见提示", rec.uiMessages.some(m => String(m).indexOf("失败") >= 0), rec.uiMessages);
  t("#3 saveHist 失败: 不残留 pendingOpening", sb.__pendingOpening === undefined, sb.__pendingOpening);
}
{
  const { sb, rec } = makeSandbox();
  sb.getHist = () => [];
  sb.saveHist = () => {};
  runIn(sb, "chatWithOpening(\"r1\",\"林冲\",2)");
  // 同步段已 startChat(async 函数在首个 await 前同步执行; 无进度时不 await)
  t("#3 正常路径仍进聊天且 pendingOpening 生效",
    rec.startChat.length === 1 && sb.__pendingOpening === 2, { startChat: rec.startChat, p: sb.__pendingOpening });
}

/* ---------- #4 charDetail: 数据加载重放不得覆盖更新的导航(竞态) ---------- */
{
  const { sb, rec } = makeSandbox();
  const ready = { runA: false, runB: true, runC: false };
  sb.isRealRun = r => r.indexOf("run") === 0;
  sb.runReady = r => !!ready[r];
  rec.renders.length = 0;
  runIn(sb, "charDetail(\"runA\",\"A\")");        // 未就绪 → guardRun 挂重放
  runIn(sb, "charDetail(\"runB\",\"B\")");        // 就绪 → 直接渲染 B
  t("#4 挂起期无重复渲染", JSON.stringify(rec.renders) === JSON.stringify(["detail|runB|B"]), rec.renders);
  ready.runA = true;
  rec.guardReplays[0]();                          // 慢数据到达, 重放旧请求
  t("#4 过期重放被丢弃(不再覆盖 B)", !rec.renders.some(k => k.indexOf("runA") >= 0), rec.renders);
  runIn(sb, "charDetail(\"runC\",\"C\")");
  ready.runC = true;
  rec.guardReplays[1]();                          // 无后续导航 → 重放应正常渲染
  t("#4 未过期重放正常渲染", rec.renders.some(k => k.indexOf("runC") >= 0), rec.renders);
}

/* ---------- #5 acceptCardEvo: 存储写失败必须可见, 不得静默吞 ---------- */
{
  const { sb, rec, localStorage } = makeSandbox();
  sb.CHAT = { runId: "r1", name: "林冲" };
  vm.runInContext(fs.readFileSync(path.join(WWW, "rp", "agent_cardevo.js"), "utf8"), sb);
  const poolKey = "nd_cardevo_r1_林冲";
  sb.localStorage.setItem(poolKey, JSON.stringify([{field:"personality",newVal:"新的性格",status:"pending"}]));
  localStorage.__fail = true;
  runIn(sb, "acceptCardEvo(0)");
  t("#5 写入失败给出可见提示(不再静默丢建议)",
    rec.uiMessages.some(m => String(m).indexOf("失败") >= 0), rec.uiMessages);
  localStorage.__fail = false;
  rec.uiMessages.length = 0;
  runIn(sb, "acceptCardEvo(0)");
  t("#5 正常提交到聊天消费的建议池，不再写无消费者的字段副本", rec.uiMessages.length === 0 && sb.AGENT_CARDEVO.getSuggestions("r1", "林冲")[0].status === "accepted" && sb.localStorage.getItem("nd_cardfield_r1_%E6%9E%97%E5%86%B2_personality") === null,
    rec.uiMessages);
}

/* ---------- #6 cardTags: role_tags 为 JSON 数组串时不得产出脏标签 ---------- */
{
  const { sb } = makeSandbox();
  const tags = runIn(sb, "cardTags({fields:{role_tags:'[\\u0022马军头领\\u0022,\\u0022豹子头\\u0022]'}})");
  t("#6 JSON 数组串拆出干净标签",
    JSON.stringify(tags) === JSON.stringify(["马军头领", "豹子头"]), tags);
  const tags2 = runIn(sb, "cardTags({fields:{role_tags:'甲、乙；丙'}})");
  t("#6 普通分隔串口径不变", JSON.stringify(tags2) === JSON.stringify(["甲", "乙", "丙"]), tags2);
  const tags3 = runIn(sb, "cardTags({fields:{faction_position:'马军五虎将之一', story_role:'', core_identity:''}})");
  t("#6 身份字段规则优先仍生效", JSON.stringify(tags3) === JSON.stringify(["马军头领"]), tags3);
}

console.log(`test_character: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
