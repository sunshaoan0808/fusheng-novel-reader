/* AIRP C: 世界书触发诊断 + 试跑输入预览
 * 1) 内核 RP_LOREBOOK.dryRun: 逐条原因码(命中/停用/条件未满足/知情人隔离/主词未命中/
 *    次级不符/超预算/单轮上限/概率 0/互斥组未选中)、命中词、token 占用、注入正文预览;
 *    试跑必须确定性(不掷骰)且不修改入参。
 * 2) 编辑器页: 试跑输入预览(样例输入 + 预算), 结果含原因文案与注入正文, 不改存储;
 *    列表页回显上次试跑结论。
 * 先红后绿: 首 commit 只含断言, 旧代码全部红(dryRun 未定义)。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

let pass = 0, fail = 0;
const t = (n, fn) => {
  try { fn(); pass++; console.log("ok -", n); }
  catch (e) { fail++; console.log("FAIL -", n, "\n     ", e.message); }
};

/* ================= 内核环境: lorebook + prompt ================= */
function mkKernel(){
  const ctx = { console, JSON, Math, Date, setTimeout, Promise, Map, RegExp, String, Number, Object, Array };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  ["rp/lorebook.js", "rp/prompt.js"].forEach(f =>
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f }));
  return { ctx, L: vm.runInContext("RP_LOREBOOK", ctx), P: vm.runInContext("RP_PROMPT", ctx),
    run: code => vm.runInContext(code, ctx) };
}

const WB = () => ([
  { id: "w_hit", name: "大观园", key: ["大观园"], content: "贾府的园子，亭台楼阁。" },
  { id: "w_off", name: "停用条目", key: ["大观园"], content: "不该出现", enabled: false },
  { id: "w_cond", name: "条件条目", key: ["大观园"], content: "条件没满足", _conditionFailed: true },
  { id: "w_sec", name: "辅词条目", key: ["大观园"], keysecondary: ["夜宴"], selectiveLogic: 0, content: "只有辅词也中才注入" },
  { id: "w_no", name: "无关键", key: ["荣国府"], content: "这条不该命中" }
]);

/* ---- 1. 逐条原因码 ---- */
t("dryRun: 逐条给出 命中/停用/条件未满足/次级不符/主词未命中 原因码", () => {
  const { L } = mkKernel();
  const r = L.dryRun(WB(), "今天我们去了大观园散步", { budget: 900 });
  const by = {}; r.diagnostics.forEach(d => { by[d.id] = d; });
  assert.strictEqual(by.w_hit.reason, "matched", "命中条目应 matched，实为 " + by.w_hit.reason);
  assert.strictEqual(by.w_hit.selected, true);
  assert(by.w_hit.hits.indexOf("大观园") >= 0, "应记录命中词: " + JSON.stringify(by.w_hit.hits));
  assert.strictEqual(by.w_off.reason, "disabled");
  assert.strictEqual(by.w_cond.reason, "condition-failed");
  assert.strictEqual(by.w_sec.reason, "secondary-failed", "实为 " + by.w_sec.reason);
  assert(by.w_sec.primaryHits.indexOf("大观园") >= 0, "辅词不符也要给出已命中的主词");
  assert.strictEqual(by.w_no.reason, "no-primary-hit");
  assert(by.w_hit.tokens > 0 && by.w_no.tokens > 0, "未命中条目也应有 token 估算");
});

/* ---- 2. 知情人视角隔离 ---- */
t("dryRun: 知情人名单不含当前角色 → knower-filtered", () => {
  const { L } = mkKernel();
  const wb = [
    { id: "k1", name: "密室秘密", key: ["密室"], content: "只有苏清禾知道的秘密", knowers: ["苏清禾"] },
    { id: "k2", name: "公开设定", key: ["密室"], content: "人人都知道" }
  ];
  const r = L.dryRun(wb, "去密室看看", { budget: 900, knower: "老杨头" });
  const by = {}; r.diagnostics.forEach(d => { by[d.id] = d; });
  assert.strictEqual(by.k1.reason, "knower-filtered", "实为 " + by.k1.reason);
  assert.strictEqual(by.k2.reason, "matched");
  assert.strictEqual(r.text.indexOf("苏清禾"), -1, "被隔离条目不得进注入正文");
  const r2 = L.dryRun(wb, "去密室看看", { budget: 900, knower: "苏清禾" });
  const by2 = {}; r2.diagnostics.forEach(d => { by2[d.id] = d; });
  assert.strictEqual(by2.k1.reason, "matched", "知情人本人应命中");
});

/* ---- 3. 预算裁剪 + 用量 ---- */
t("dryRun: 超预算条目标 budget-exceeded，返回 used/budget 用量", () => {
  const { L } = mkKernel();
  const wb = [
    { id: "b1", name: "甲", key: ["帮派"], content: "城里有三大帮派，各自把持一条街。" },
    { id: "b2", name: "乙", key: ["帮派"], content: "第二段同样长的设定正文也在这里放着。" }
  ];
  const full = L.dryRun(wb, "说说帮派", { budget: 900 });
  assert.strictEqual(full.diagnostics.filter(d => d.selected).length, 2, "预算充足时两条都进");
  const tight = L.dryRun(wb, "说说帮派", { budget: full.diagnostics[0].tokens });
  const sel = tight.diagnostics.filter(d => d.selected);
  assert.strictEqual(sel.length, 1, "预算只够一条，实为 " + sel.length);
  assert.strictEqual(tight.diagnostics[1].reason, "budget-exceeded", "实为 " + tight.diagnostics[1].reason);
  assert(tight.used > 0 && tight.used <= tight.budget, "used/budget 应可读: " + tight.used + "/" + tight.budget);
  assert.strictEqual(tight.text, "- 《甲》：城里有三大帮派，各自把持一条街。", "正文预览只含入选条目");
});

/* ---- 4. 单轮条数上限 ---- */
t("dryRun: 超过单轮 8 条上限的条目原因码为 hit-limit", () => {
  const { L } = mkKernel();
  const wb = [];
  for (let i = 0; i < 12; i++) wb.push({ id: "h" + i, name: "条目" + i, key: ["贾府"], content: "规则" + i });
  const r = L.dryRun(wb, "贾府来人了", { budget: 9000 });
  const sel = r.diagnostics.filter(d => d.selected);
  assert.strictEqual(sel.length, 8, "单轮最多 8 条，实为 " + sel.length);
  assert.strictEqual(r.diagnostics.filter(d => d.reason === "hit-limit").length, 4, "其余标 hit-limit");
});

/* ---- 5. 概率不掷骰（确定性） ---- */
t("dryRun: 概率 50% 条目照常入选并暴露 probability，0% 标 probability-rejected", () => {
  const { L } = mkKernel();
  const wb = [
    { id: "p50", name: "半概率", key: ["雨天"], content: "概率条目的正文", probability: 50 },
    { id: "p0", name: "零概率", key: ["雨天"], content: "永不触发的正文", probability: 0 }
  ];
  for (let i = 0; i < 20; i++) { /* 掷骰路径若未禁，20 次里几乎必有落空 */
    const r = L.dryRun(wb, "下雨天", { budget: 900 });
    const by = {}; r.diagnostics.forEach(d => { by[d.id] = d; });
    assert.strictEqual(by.p50.selected, true, "试跑不得掷骰: 第 " + i + " 次落空");
    assert.strictEqual(by.p50.probability, 50, "应暴露 probability 供 UI 提示");
    assert.strictEqual(by.p0.reason, "probability-rejected", "实为 " + by.p0.reason);
  }
});

/* ---- 6. 互斥组确定性 ---- */
t("dryRun: 互斥组内按优先级确定性选一条，其余 group-filtered", () => {
  const { L } = mkKernel();
  const wb = [
    { id: "g1", name: "组内甲", key: ["战斗"], content: "甲", inclusionGroup: ["combat"] },
    { id: "g2", name: "组内乙", key: ["战斗"], content: "乙", inclusionGroup: ["combat"] }
  ];
  for (let i = 0; i < 20; i++) {
    const r = L.dryRun(wb, "开始战斗", { budget: 900 });
    const by = {}; r.diagnostics.forEach(d => { by[d.id] = d; });
    assert.strictEqual(by.g1.selected, true, "第 " + i + " 次: 优先级靠前的应稳定选中");
    assert.strictEqual(by.g2.reason, "group-filtered", "实为 " + by.g2.reason);
  }
});

/* ---- 7. 不修改入参 ---- */
t("dryRun: 不改写入参条目（纯试跑）", () => {
  const { L } = mkKernel();
  const wb = WB();
  const before = JSON.stringify(wb);
  L.dryRun(wb, "大观园", { budget: 900 });
  assert.strictEqual(JSON.stringify(wb), before, "试跑污染了入参数组");
});

/* ---- 8. 消息数组输入（按条目 depth 扫描） ---- */
t("dryRun: 传消息数组时按 depth 扫描最近消息", () => {
  const { L } = mkKernel();
  const wb = [{ id: "d1", name: "深扫", key: ["钥匙"], content: "钥匙设定", depth: 2 }];
  const msgs = [{ role: "user", content: "钥匙在这里" }, { role: "assistant", content: "嗯" }, { role: "user", content: "走吧" }];
  const r = L.dryRun(wb, msgs, { budget: 900 });
  assert.strictEqual(r.diagnostics[0].reason, "no-primary-hit", "depth=2 只扫末两条，不该命中第一条");
  const r2 = L.dryRun(wb, msgs, { budget: 900, msgCount: 3 });
  assert.strictEqual(r2.sample.indexOf("钥匙"), 0, "sample 应回显全部样例文本供预览");
});

/* ---- 9. build 旧字段兼容 + 新增用量 ---- */
t("build: 旧返回字段不变并新增 used/budget", () => {
  const { P } = mkKernel();
  const r = P.buildLore(WB(), "大观园", 900);
  assert(typeof r.text === "string" && Array.isArray(r.hits), "旧字段 text/hits 必须保留");
  assert(Array.isArray(r.diagnostics), "diagnostics 保留");
  assert(typeof r.used === "number" && r.budget === 900, "新增 used/budget: " + r.used + "/" + r.budget);
});

/* ---- 10. 预览=真注入（同步闸） ---- */
t("dryRun 与真跑 buildLore 的正文/用量/原因码逐字一致", () => {
  const { P, L } = mkKernel();
  const wb = [
    { id: "a", name: "大观园", key: ["大观园"], content: "贾府的园子" },
    { id: "b", name: "辅词", key: ["大观园"], keysecondary: ["夜宴"], selectiveLogic: 0, content: "辅词不够" },
    { id: "c", name: "停用", key: ["大观园"], content: "停用正文", enabled: false },
    { id: "d", name: "锚定", key: ["大观园"], content: "锚定正文", placement: "personality" }
  ];
  const msgs = [{ role: "user", content: "去大观园" }];
  const real = P.buildLore(wb, msgs, 900, 1);
  const dry = L.dryRun(wb, msgs, { budget: 900 });
  assert.strictEqual(dry.text, real.text, "预览正文与真注入不一致: " + JSON.stringify([dry.text, real.text]));
  assert.strictEqual(dry.used, real.used, "用量不一致");
  /* vm 里的数组与宿主 realm 不同身份, 比较前先字面化 */
  assert.strictEqual(JSON.stringify(dry.placed), JSON.stringify(real.placed), "锚定段不一致");
  assert.strictEqual(dry.selected.map(s => s.id).join(","),
    real.diagnostics.filter(d => d.selected).map(d => d.id).join(","), "入选条目集合不一致");
  assert.strictEqual(dry.diagnostics.map(d => d.id + ":" + d.reason).sort().join("|"),
    real.diagnostics.map(d => d.id + ":" + d.reason).sort().join("|"), "原因码不一致");
});

/* ================= UI 环境: app_lore ================= */
function mkUI(){
  const store = {};
  const toasts = [];
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    clear: () => { for (const k in store) delete store[k]; }
  };
  const els = {};
  const mkEl = id => (els[id] = els[id] || { id, value: "", checked: false, innerHTML: "", textContent: "",
    style: {}, addEventListener(){}, querySelectorAll: () => [],
    classList: { remove(){}, add(){}, contains(){ return false; } } });
  const document = {
    /* 真 DOM 里页面 innerHTML 中的 id 元素可 getElementById 拿到；假环境按需建同名元素。
     * 为防止“元素其实没渲染也能过”，用例里额外断言 page HTML 里确实出现这些 id。 */
    getElementById: id => els[id] || mkEl(id),
    querySelector: s => els[String(s).replace(/^#/, "")] || null,
    createElement: tag => ({ tagName: tag, style: {}, value: "", checked: false, type: "", accept: "",
      files: null, onchange: null, click(){}, appendChild(){}, select(){} }),
    body: { classList: { remove(){}, add(){}, contains(){ return false; } }, appendChild(){}, removeChild(){} },
    execCommand: () => true
  };
  const ctx = {
    console, JSON, Math, Date, parseInt, parseFloat, isFinite, isNaN, String, Number,
    Array, Object, RegExp, Error, Promise, Map, encodeURIComponent, decodeURIComponent,
    localStorage, document, navigator: {},
    setTimeout: fn => { fn(); return 0; }, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
    CHAT: { mode: "single", runId: "r1", name: "阿绫", members: [] },
    __DATA__: { runs: { r1: { novel: "红楼梦" } } },
    getRpCfg: () => ({ maxContext: 8192, respTokens: 512, preset: "classic" }),
    rpToast: m => toasts.push(String(m)), rpToastOnce: m => toasts.push(String(m)),
    isQuotaErr: () => false, icon: () => "◈", jq: s => String(s == null ? "" : s).replace(/'/g, "\\'"),
    downloadJson(){}, uiConfirm: async () => true, achvUnlock(){},
    showChat(){}, setTab(){}, setNav(){},
    __scrollKeepBegin: () => ({}), __scrollKeepEnd(){},
    RP_AIFILL: { btn: () => "" },
    $: s => els[String(s).replace(/^#/, "")] || null,
    FileReader: class { readAsText(){ if (this.onload) this.onload(); } },
    scrollTo(){},
    view: mkEl("__view"), titleEl: mkEl("__title"), subEl: mkEl("__sub")
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  ["rp/escutil.js", "rp/scope.js", "rp/lorebook.js", "rp/prompt.js", "js/app_lore.js"]
    .forEach(f => vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f }));
  vm.runInContext("var esc = escH;", ctx);
  return { ctx, els, mkEl, store, toasts, run: code => vm.runInContext(code, ctx), view: els.__view };
}

const LORE_STORE = [
  { id: "u1", name: "大观园", key: ["大观园"], content: "贾府园子，亭台楼阁", enabled: true, priority: 1 },
  { id: "u2", name: "荣国府", key: ["荣国府"], content: "贾政当家的府邸", enabled: true, priority: 2 },
  { id: "u3", name: "停用", key: ["大观园"], content: "不该注入", enabled: false, priority: 3 }
];

/* ---- 10. 试跑页 ---- */
t("loreDryRun: 渲染样例输入框/预算/试跑按钮", () => {
  const e = mkUI();
  e.store["nd_lore_r1"] = JSON.stringify(LORE_STORE);
  e.run("loreDryRun('r1')");
  const html = e.view.innerHTML;
  assert(html.indexOf("试跑") >= 0, "页面应含『试跑』");
  assert(html.indexOf('id="lr_sample"') >= 0, "应有样例输入框");
  assert(html.indexOf('id="lr_budget"') >= 0, "应有预算输入框");
  assert(html.indexOf('id="lr_out"') >= 0, "应有结果容器");
  assert(html.indexOf("loreDryRunRun('r1')") >= 0, "应有试跑按钮接线");
  assert(html.indexOf("loreDryRunFill('r1')") >= 0, "应有『用最近聊天填充』按钮");
});

/* ---- 11. 试跑结果 ---- */
t("loreDryRunRun: 输出逐条原因 + 命中词 + 注入正文预览", () => {
  const e = mkUI();
  e.store["nd_lore_r1"] = JSON.stringify(LORE_STORE);
  e.run("loreDryRun('r1')");
  e.mkEl("lr_sample").value = "我们去大观园走走";
  e.mkEl("lr_budget").value = "900";
  e.run("loreDryRunRun('r1')");
  const html = e.mkEl("lr_out").innerHTML;
  assert(html.indexOf("命中注入") >= 0, "应展示命中原因: 缺『命中注入』");
  assert(html.indexOf("主词未命中") >= 0, "应展示未命中原因");
  assert(html.indexOf("已停用") >= 0, "应展示停用原因");
  assert(html.indexOf("大观园") >= 0, "应回显命中词/标题");
  assert(html.indexOf("注入正文预览") >= 0, "应有注入正文预览区");
  assert(html.indexOf("- 《大观园》：贾府园子，亭台楼阁") >= 0, "预览正文应与真实注入同形");
  assert(html.indexOf("不该注入") === -1, "停用条目的正文不得出现在预览里");
});

/* ---- 12. 试跑不改存储 ---- */
t("loreDryRunRun: 试跑不写任何存储", () => {
  const e = mkUI();
  e.store["nd_lore_r1"] = JSON.stringify(LORE_STORE);
  const snap = JSON.stringify(e.store);
  e.run("loreDryRun('r1')");
  e.mkEl("lr_sample").value = "大观园";
  e.mkEl("lr_budget").value = "900";
  e.run("loreDryRunRun('r1')");
  assert.strictEqual(JSON.stringify(e.store), snap, "试跑污染了存储: " + JSON.stringify(e.store));
});

/* ---- 13. 空态 ---- */
t("loreDryRunRun: 无条目时空态提示不崩", () => {
  const e = mkUI();
  e.run("loreDryRunRun('r1')");
  const html = e.mkEl("lr_out").innerHTML;
  assert(html.indexOf("还没有世界书条目") >= 0, "空态文案缺失: " + html.slice(0, 200));
});

/* ---- 14. 列表页回显上次试跑结论 ---- */
t("renderLoreList: 试跑后列表回显每条结论", () => {
  const e = mkUI();
  e.store["nd_lore_r1"] = JSON.stringify(LORE_STORE);
  e.run("loreDryRun('r1')");
  e.mkEl("lr_sample").value = "我们去大观园走走";
  e.run("loreDryRunRun('r1')");
  e.run("renderLoreList('r1')");
  const html = e.view.innerHTML;
  assert(html.indexOf("试跑·命中") >= 0, "命中条目应回显『试跑·命中』: " + html.slice(0, 300));
  assert(html.indexOf("主词未命中") >= 0, "未命中条目应回显原因");
  assert(html.indexOf("已停用") >= 0, "停用条目应回显原因");
});

/* ---- 15. 诊断页 → 试跑（带样例） ---- */
t("loreDryRun: 可带预设样例进入（诊断页跳转）", () => {
  const e = mkUI();
  e.store["nd_lore_r1"] = JSON.stringify(LORE_STORE);
  e.run("loreDryRun('r1', '荣国府门前遇见贾政')");
  /* 假 DOM 不解析 textarea 内容, 直接查渲染出的 HTML（真 DOM 下即输入框初值） */
  assert(e.view.innerHTML.indexOf("荣国府门前遇见贾政") >= 0,
    "预填样例未进页面 HTML");
});

/* ---- 16. 列表页入口固定存在（可达性闸） ---- */
t("renderLoreList: 列表页有试跑入口按钮", () => {
  const e = mkUI();
  e.store["nd_lore_r1"] = JSON.stringify(LORE_STORE);
  e.run("renderLoreList('r1')");
  assert(e.view.innerHTML.indexOf("loreDryRun('r1')") >= 0, "列表页缺试跑入口");
});

console.log("\nlore_dryrun: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
