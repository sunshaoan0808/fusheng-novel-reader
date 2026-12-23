/* RP_LINES 事件线生命周期单测（纯 Node，自建 localStorage mock）。 */
const fs = require("fs"), path = require("path");
const rootDir = path.resolve(__dirname, "..");
const WWW = fs.existsSync(path.join(rootDir, "assets/www")) ? path.join(rootDir, "assets/www") : path.join(rootDir, "www");
const store = {};
globalThis.localStorage = {
  getItem: k => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
  clear: () => { Object.keys(store).forEach(k => delete store[k]); }
};
const L = require(path.join(WWW, "rp", "lines.js"));
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* ── 模块导出 ── */
t("UMD 导出与 globalThis 一致", !!L && globalThis.RP_LINES === L);
t("STAGES 五阶段", JSON.stringify(L.STAGES) === JSON.stringify(["起线", "延展", "成形", "收束", "淡出"]));
t("全部函数已导出",
  ["scopeKey", "load", "save", "clear", "parseLineWidget", "parseLines", "serializeLines",
    "nextStage", "isTerminal", "advanceStage", "validateLine", "normalizeLine", "auditEvolution",
    "applyLines", "activeLines", "pinnedLines", "stalledLines", "sortedForInjection", "summarize"]
    .every(k => typeof L[k] === "function"));

/* ── parseLineWidget ── */
{
  const raw = [
    "<line_widget>",
    "**Line:** 雨夜来信｜起线｜第一章｜player｜false",
    "Desc: 主角收到一封信",
    "Next: 等主角拆信",
    "Line: 旧宅钟声|延展|第二章|world|true|true",
    "Desc: 钟声每夜响",
    "Next: 等钟声停下",
    "</line_widget>",
    "<line_widget>",
    "- Line: 暗河交易|成形||world|false|false",
    "Desc: 交易将成",
    "Next: 收网",
    "</line_widget>"
  ].join("\n");
  const res = L.parseLineWidget(raw);
  t("多块多行解析出 3 条", res.items.length === 3 && res.rejected.length === 0);
  t("全角竖线 + 粗体 + 缺 pin 默认 false",
    res.items[0].name === "雨夜来信" && res.items[0].stage === "起线" &&
    res.items[0].when === "第一章" && res.items[0].agency === "player" &&
    res.items[0].stall === false && res.items[0].pin === false &&
    res.items[0].desc === "主角收到一封信" && res.items[0].next === "等主角拆信");
  t("stall/pin 与 when 字段", res.items[1].stall === true && res.items[1].pin === true &&
    res.items[1].when === "第二章" && res.items[1].agency === "world");
  t("缺 when 容错为空串", res.items[2].when === "" && res.items[2].agency === "world" &&
    res.items[2].stage === "成形" && res.items[2].pin === false);
  t("parseLines 是快捷函数", L.parseLines(raw).length === 3);
  t("缺失 pin 的 5 栏 Line 可解析", (() => {
    const one = L.parseLineWidget("<line_widget>\nLine: 五栏|起线|现在|player|false\nDesc: x\nNext: y\n</line_widget>");
    return one.items.length === 1 && one.items[0].pin === false;
  })());

  const bad = L.parseLineWidget([
    "<line_widget>",
    "Line: 坏阶段|乱写|x|player|false|false",
    "Line: 坏机构|起线|x|god|false|false",
    "Line: 坏停顿|起线|x|world|maybe|false",
    "Line: 重复线|起线|a|player|false|false",
    "Line: 重复线|延展|b|world|false|false",
    "Line: 缺阶段",
    "Line: |起线|x|player|false|false",
    "</line_widget>"
  ].join("\n"));
  t("非法 stage/agency/stall/重复/缺字段进 rejected",
    bad.items.length === 1 && bad.items[0].name === "重复线" && bad.items[0].stage === "起线" &&
    bad.rejected.length === 6);
  t("rejected 带 line 与 reason",
    bad.rejected.every(r => typeof r.line === "string" && typeof r.reason === "string") &&
    bad.rejected.some(r => /stage/i.test(r.reason)) &&
    bad.rejected.some(r => /agency/i.test(r.reason)) &&
    bad.rejected.some(r => /stall/i.test(r.reason)) &&
    bad.rejected.some(r => /duplicate/i.test(r.reason)));
  t("无 widget 普通文本返回空", L.parseLineWidget("普通文本").items.length === 0);
  t("空输入返回空", L.parseLines("").length === 0 && L.parseLines(null).length === 0);
}

/* ── serializeLines 回读一致 ── */
{
  const raw = [
    "<line_widget>",
    "Line: 阴云|起线|初秋|player|false|false",
    "Desc: 天边压着乌云",
    "Next: 等下雨",
    "Line: 雨落|延展|初秋夜|world|false|true",
    "Desc: 雨终于落下",
    "Next: 看谁先躲雨",
    "</line_widget>"
  ].join("\n");
  const items = L.parseLines(raw);
  const text = L.serializeLines(items);
  t("serialize 输出规范 widget", text.indexOf("<line_widget>") === 0 &&
    text.lastIndexOf("</line_widget>") === text.length - "</line_widget>".length &&
    text.indexOf("Line: 阴云|起线|初秋|player|false|false") >= 0);
  const back = L.parseLines(text);
  t("serialize -> parse 字段一致", JSON.stringify(back) === JSON.stringify(items));
  t("serialize 空列表返回空串", L.serializeLines([]) === "" && L.serializeLines(null) === "");
  t("serialize 转义竖线不破坏字段", (() => {
    const it = Object.assign({}, items[0], {name: "带|竖线", desc: "描述"});
    const backOne = L.parseLines(L.serializeLines([it]));
    return backOne.length === 1 && backOne[0].stage === "起线" && backOne[0].desc === "描述";
  })());
}

/* ── normalize / validate ── */
{
  const n = L.normalizeLine({name: " 测试线 ", stage: "延展", stall: "true", pin: "true"});
  t("normalize 去空白并补默认字段",
    n.name === "测试线" && n.stage === "延展" && n.when === "" && n.agency === "world" &&
    n.desc === "" && n.next === "" && n.restore === "" && n.adult === false &&
    n.ticketId === "" && n.sourceLineId === "" && n.createdAt === "" && n.updatedAt === "" &&
    n.stall === true && n.pin === true && n.id === "");
  t("normalize 保留未知字段", L.normalize({name: "x", stage: "起线", foo: 1}).foo === 1);
  const base = {name: "线", stage: "起线", agency: "player", stall: false, pin: false, next: "下一步"};
  t("validate 合法线 ok", L.validateLine(base).ok === true);
  t("validate name 空与超 30 字",
    !L.validateLine(Object.assign({}, base, {name: ""})).ok &&
    L.validateLine(Object.assign({}, base, {name: "线".repeat(30)})).ok &&
    !L.validateLine(Object.assign({}, base, {name: "线".repeat(31)})).ok);
  t("validate name 错误带字段名",
    L.validateLine(Object.assign({}, base, {name: "线".repeat(31)})).errors.includes("name"));
  t("validate stage/agency 非法带字段名", (() => {
    const r = L.validateLine(Object.assign({}, base, {stage: "乱", agency: "god"}));
    return !r.ok && r.errors.includes("stage") && r.errors.includes("agency");
  })());
  t("validate stall=true 需 restore", (() => {
    const r1 = L.validateLine(Object.assign({}, base, {stall: true}));
    const r2 = L.validateLine(Object.assign({}, base, {stall: true, restore: "等雨停"}));
    return !r1.ok && r1.errors.includes("restore") && r2.ok;
  })());
  t("validate non-terminal 允许 next 空？不，要求 next",
    !L.validateLine(Object.assign({}, base, {next: ""})).ok &&
    L.validateLine(Object.assign({}, base, {next: ""})).errors.includes("next"));
  t("validate terminal 允许 next 空",
    L.validateLine(Object.assign({}, base, {stage: "收束", next: ""})).ok &&
    L.validateLine(Object.assign({}, base, {stage: "淡出", next: ""})).ok);
  t("validate pin 必须布尔", (() => {
    const r = L.validateLine(Object.assign({}, base, {pin: "yes"}));
    return !r.ok && r.errors.includes("pin");
  })());
}

/* ── 生命周期 ── */
{
  t("nextStage 逐级与末端 null",
    L.nextStage("起线") === "延展" && L.nextStage("延展") === "成形" &&
    L.nextStage("成形") === "收束" && L.nextStage("收束") === "淡出" &&
    L.nextStage("淡出") === null && L.nextStage("乱") === null);
  t("isTerminal 收束/淡出", L.isTerminal("收束") && L.isTerminal("淡出") &&
    !L.isTerminal("起线") && !L.isTerminal("延展") && !L.isTerminal("成形"));
  const item = {
    id: "E1", name: "雨夜来信", stage: "起线", desc: "d", next: "n", when: "",
    agency: "player", stall: false, restore: "", pin: false, adult: false,
    ticketId: "", sourceLineId: "", createdAt: "2024-01-01", updatedAt: "2024-01-01"
  };
  const noEv = L.advanceStage(item, {});
  t("advanceStage 无 evidence 返回原对象且不改", noEv === item && item.stage === "起线");
  t("advanceStage evidence 空串/false 不推进",
    L.advanceStage(item, {evidence: ""}) === item &&
    L.advanceStage(item, {evidence: false}) === item &&
    L.advanceStage(item, {evidence: "   "}) === item);
  const evTrue = L.advanceStage(item, {evidence: true, now: "2024-01-02"});
  t("advanceStage evidence=true 前进一步且返回新对象",
    evTrue !== item && evTrue.stage === "延展" && item.stage === "起线" &&
    evTrue.updatedAt === "2024-01-02");
  const evText = L.advanceStage(item, {evidence: "正文里她拆开了信"});
  t("advanceStage evidence 文本前进一步", evText !== item && evText.stage === "延展" && evText.name === "雨夜来信");
  const term = Object.assign({}, item, {stage: "收束"});
  t("advanceStage terminal 不前进", L.advanceStage(term, {evidence: true}) === term && term.stage === "收束");
  const faded = Object.assign({}, item, {stage: "淡出"});
  t("advanceStage 淡出不前进", L.advanceStage(faded, {evidence: "x"}) === faded);
}

/* ── auditEvolution ── */
{
  const prev = [
    {id: "E1", name: "雨夜来信", stage: "起线", agency: "player", stall: false, pin: false, ticketId: ""},
    {id: "E2", name: "旧宅钟声", stage: "延展", agency: "world", stall: false, pin: false, ticketId: "T1"},
    {id: "E3", name: "已收束线", stage: "收束", agency: "world", stall: false, pin: false, ticketId: ""}
  ];
  const ok = L.auditEvolution(prev, [
    {name: "雨夜来信", stage: "延展", agency: "player", stall: false, pin: false, next: "拆信"},
    {name: "旧宅钟声", stage: "成形", agency: "world", stall: false, pin: false, next: "钟停"}
  ]);
  t("audit 正常推进 ok 且旧 terminal 可消失",
    ok.ok === true && ok.items.length === 2 && ok.items[0].stage === "延展" &&
    ok.items[1].stage === "成形");
  t("audit 旧 active 线消失失败", (() => {
    const r = L.auditEvolution(prev, [{name: "雨夜来信", stage: "延展", agency: "player", stall: false, pin: false, next: "拆信"}]);
    return r.ok === false && /旧宅钟声|消失/.test(r.reason);
  })());
  t("audit 旧 active 推进为 terminal 可保留", (() => {
    const r = L.auditEvolution(prev, [
      {name: "雨夜来信", stage: "延展", agency: "player", stall: false, pin: false, next: "拆信"},
      {name: "旧宅钟声", stage: "收束", agency: "world", stall: false, pin: false, next: ""}
    ]);
    return r.ok === true && r.items.some(x => x.name === "旧宅钟声" && x.stage === "收束");
  })());
  t("audit 重复 name 失败", (() => {
    const r = L.auditEvolution([], [
      {name: "同名", stage: "起线", agency: "world", stall: false, pin: false, next: "a"},
      {name: "同名", stage: "延展", agency: "world", stall: false, pin: false, next: "b"}
    ]);
    return r.ok === false && /重复/.test(r.reason);
  })());
  t("audit 空 name 失败", !L.auditEvolution([], [{name: "", stage: "起线", agency: "world", stall: false, pin: false, next: "a"}]).ok);
  t("audit 非法 stage 失败", !L.auditEvolution([], [{name: "x", stage: "乱", agency: "world", stall: false, pin: false, next: "a"}]).ok);
  t("audit 降级 stage 失败", (() => {
    const r = L.auditEvolution([{name: "降级线", stage: "成形", agency: "world", stall: false, pin: false, next: "a"}],
      [{name: "降级线", stage: "起线", agency: "world", stall: false, pin: false, next: "b"}]);
    return r.ok === false && /降级/.test(r.reason);
  })());
  t("audit ticketId 被改失败", (() => {
    const r = L.auditEvolution(
      [{name: "旧宅钟声", stage: "延展", agency: "world", stall: false, pin: false, ticketId: "T1"}],
      [{name: "旧宅钟声", stage: "成形", agency: "world", stall: false, pin: false, ticketId: "T2", next: "y"}]);
    return r.ok === false && /ticketId/.test(r.reason);
  })());
  t("audit 生成省略 ticketId 时继承旧值", (() => {
    const r = L.auditEvolution(
      [{name: "旧宅钟声", stage: "延展", agency: "world", stall: false, pin: false, ticketId: "T1"}],
      [{name: "旧宅钟声", stage: "成形", agency: "world", stall: false, pin: false, next: "y"}]);
    return r.ok === true && r.items[0].ticketId === "T1";
  })());
  t("audit 凭空新增 ticketId 失败", (() => {
    const r = L.auditEvolution(
      [{name: "无票线", stage: "延展", agency: "world", stall: false, pin: false}],
      [{name: "无票线", stage: "成形", agency: "world", stall: false, pin: false, ticketId: "T9", next: "y"}]);
    return r.ok === false && /ticketId/.test(r.reason);
  })());
  t("audit 可新增旧账本没有的线", (() => {
    const r = L.auditEvolution(prev, [
      {name: "新线", stage: "起线", agency: "world", stall: false, pin: false, next: "a"},
      {name: "雨夜来信", stage: "延展", agency: "player", stall: false, pin: false, next: "拆信"},
      {name: "旧宅钟声", stage: "成形", agency: "world", stall: false, pin: false, next: "钟停"}
    ]);
    return r.ok === true && r.items.length === 3;
  })());
}

/* ── applyLines ── */
{
  const led0 = {version: 1, items: [], updatedAt: ""};
  const parsed = [
    {name: "甲线", stage: "起线", desc: "初始", next: "等选择", when: "", agency: "player", stall: false, restore: "", pin: false, adult: false},
    {name: "乙线", stage: "延展", desc: "乙初始", next: "推进", when: "第二天", agency: "world", stall: false, restore: "", pin: true, adult: false}
  ];
  const led1 = L.applyLines(led0, parsed, {today: "2024-01-10"});
  t("applyLines 新增 id 从 E1 递增", led1.items.length === 2 &&
    led1.items[0].id === "E1" && led1.items[1].id === "E2");
  t("applyLines 不原地改账本与输入项",
    led0.items.length === 0 && parsed[0].id === undefined &&
    led1.items[0].createdAt === "2024-01-10" && led1.items[0].updatedAt === "2024-01-10");
  const updated = L.applyLines(led1, [
    {name: "甲线", stage: "延展", desc: "更新描述", next: "更新下一步", when: "", agency: "player", stall: false, restore: "", pin: false, adult: false}
  ], {today: "2024-01-11"});
  t("applyLines 同名 active 更新 desc/next/stage 并保留 id",
    updated.items.length === 2 && updated.items[0].id === "E1" &&
    updated.items[0].stage === "延展" && updated.items[0].desc === "更新描述" &&
    updated.items[0].next === "更新下一步" && updated.items[0].createdAt === "2024-01-10");
  t("applyLines 不原地改旧账本", led1.items[0].stage === "起线" && led1.items[0].desc === "初始");
  const pinnedKeep = L.applyLines(led1, [
    {name: "乙线", stage: "成形", desc: "乙更新", next: "再推进", when: "", agency: "world", stall: false, restore: "", pin: false, adult: false}
  ], {today: "2024-01-11"});
  t("applyLines 旧 pin=true 保留", pinnedKeep.items[1].id === "E2" && pinnedKeep.items[1].pin === true &&
    pinnedKeep.items[1].stage === "成形");
  t("applyLines 新线 id 继续递增", (() => {
    const r = L.applyLines(pinnedKeep, [
      {name: "丙线", stage: "起线", desc: "", next: "n", when: "", agency: "world", stall: false, restore: "", pin: false, adult: false}
    ], {today: "2024-01-12"});
    return r.items.length === 3 && r.items[2].id === "E3";
  })());
  const termLed = {
    version: 1, updatedAt: "",
    items: [
      {id: "E5", name: "旧收束线", stage: "收束", desc: "旧", next: "", when: "", agency: "world",
        stall: false, restore: "", pin: false, adult: false, ticketId: "", sourceLineId: "",
        createdAt: "2024-01-01", updatedAt: "2024-01-01"},
      {id: "E6", name: "钉住旧线", stage: "淡出", desc: "钉", next: "", when: "", agency: "world",
        stall: false, restore: "", pin: true, adult: false, ticketId: "", sourceLineId: "",
        createdAt: "2024-01-01", updatedAt: "2024-01-01"}
    ]
  };
  const revived = L.applyLines(termLed, [
    {name: "旧收束线", stage: "起线", desc: "新", next: "新一步", when: "", agency: "player", stall: false, restore: "", pin: false, adult: false}
  ], {today: "2024-01-13"});
  t("applyLines terminal 旧线不被误合并，新开 E7",
    revived.items.length === 3 &&
    revived.items[0].id === "E5" && revived.items[0].stage === "收束" && revived.items[0].desc === "旧" &&
    revived.items[2].id === "E7" && revived.items[2].name === "旧收束线" && revived.items[2].stage === "起线");
  t("applyLines 钉住的 terminal 旧线保留", revived.items.some(x => x.id === "E6" && x.pin === true && x.stage === "淡出"));
  t("applyLines 忽略非法 stage 项", (() => {
    const r = L.applyLines(led0, [{name: "坏", stage: "乱", agency: "world", stall: false, pin: false, next: "n"}], {today: "2024-01-14"});
    return r.items.length === 0;
  })());
}

/* ── 查询与摘要 ── */
{
  const led = {
    version: 1, updatedAt: "",
    items: [
      {id: "E1", name: "起线旧的", stage: "起线", desc: "d1", next: "n1", when: "", agency: "player",
        stall: false, restore: "", pin: false, adult: false, ticketId: "", sourceLineId: "",
        createdAt: "2024-01-01", updatedAt: "2024-01-01"},
      {id: "E2", name: "成形新的", stage: "成形", desc: "d2", next: "n2", when: "", agency: "world",
        stall: false, restore: "", pin: true, adult: false, ticketId: "", sourceLineId: "",
        createdAt: "2024-01-01", updatedAt: "2024-01-03"},
      {id: "E3", name: "延展停顿", stage: "延展", desc: "d3", next: "雨停", when: "", agency: "world",
        stall: true, restore: "雨停后", pin: false, adult: false, ticketId: "", sourceLineId: "",
        createdAt: "2024-01-01", updatedAt: "2024-01-02"},
      {id: "E4", name: "成形旧的", stage: "成形", desc: "d4", next: "n4", when: "", agency: "world",
        stall: false, restore: "", pin: false, adult: false, ticketId: "", sourceLineId: "",
        createdAt: "2024-01-01", updatedAt: "2024-01-02"},
      {id: "E5", name: "已收束", stage: "收束", desc: "d5", next: "", when: "", agency: "world",
        stall: false, restore: "", pin: true, adult: false, ticketId: "", sourceLineId: "",
        createdAt: "2024-01-01", updatedAt: "2024-01-04"},
      {id: "E6", name: "已淡出", stage: "淡出", desc: "d6", next: "", when: "", agency: "world",
        stall: false, restore: "", pin: false, adult: false, ticketId: "", sourceLineId: "",
        createdAt: "2024-01-01", updatedAt: "2024-01-04"}
    ]
  };
  t("activeLines 排除收束/淡出", L.activeLines(led).length === 4 &&
    L.activeLines(led).every(x => x.stage !== "收束" && x.stage !== "淡出"));
  t("pinnedLines 选 pin=true", L.pinnedLines(led).length === 2 &&
    L.pinnedLines(led).every(x => x.pin === true));
  t("stalledLines 选 stall=true", L.stalledLines(led).length === 1 && L.stalledLines(led)[0].id === "E3");
  const sorted = L.sortedForInjection(led);
  t("sortedForInjection 按 stage 权重再按最近更新",
    sorted.length === 4 && sorted[0].id === "E2" && sorted[1].id === "E4" &&
    sorted[2].id === "E3" && sorted[3].id === "E1");
  t("sortedForInjection 限制条数（对象/数字）",
    L.sortedForInjection(led, {limit: 2}).length === 2 &&
    L.sortedForInjection(led, {limit: 2})[0].id === "E2" &&
    L.sortedForInjection(led, 1).length === 1 &&
    L.sortedForInjection(led, 0).length === 0);
  t("sortedForInjection 默认条数上限", (() => {
    const many = {version: 1, updatedAt: "", items: []};
    for(let i = 1; i <= 12; i++) many.items.push({id: "E" + i, name: "线" + i, stage: "起线", updatedAt: "2024-01-01"});
    return L.sortedForInjection(many).length === L.DEFAULT_INJECT_LIMIT;
  })());
  const sum = L.summarize(led);
  t("summarize 含编号/名称/阶段/agency/desc/next",
    sum.indexOf("[E1] 起线旧的（起线；player；stall:false；d1；n1）") >= 0 &&
    sum.indexOf("[E2] 成形新的（成形；world；stall:false；d2；n2）") >= 0);
  t("summarize 含 stall 恢复条件并排除 terminal",
    sum.indexOf("stall:true/雨停后") >= 0 && sum.indexOf("已收束") < 0 && sum.indexOf("已淡出") < 0);
  const cut = L.summarize(led, 30);
  t("summarize 超长截断", cut.length <= 30 && cut.charAt(cut.length - 1) === "…");
  t("summarize 空账本空串、maxChars=0 为空",
    L.summarize({version: 1, items: [], updatedAt: ""}, 50) === "" &&
    L.summarize(led, 0) === "");
}

/* ── 持久化 ── */
{
  const scope = L.scopeKey("run1", "默认");
  t("scopeKey 前缀与格式", scope === "nd_rp_lines_v1::run1::默认" &&
    L.scopeKey(null, null) === "nd_rp_lines_v1::::");
  const led = {
    version: 1, updatedAt: "2024-01-01T00:00:00.000Z",
    items: [{id: "E1", name: "甲线", stage: "起线", desc: "d", next: "n", when: "", agency: "player",
      stall: false, restore: "", pin: false, adult: false, ticketId: "", sourceLineId: "",
      createdAt: "2024-01-01", updatedAt: "2024-01-01"}]
  };
  L.save(scope, led);
  const loaded = L.load(scope);
  t("save/load 往返", loaded.version === 1 && loaded.updatedAt === led.updatedAt &&
    loaded.items.length === 1 && loaded.items[0].name === "甲线" &&
    loaded.items[0].id === "E1");
  L.clear(scope);
  t("clear 后 load 空账本", L.load(scope).items.length === 0 && L.load(scope).version === 1);
  const badScope = L.scopeKey("runX", "损坏");
  localStorage.setItem(badScope, "{bad json");
  let threw = false, broken;
  try{ broken = L.load(badScope); }catch(e){ threw = true; }
  t("损坏 JSON load 不抛且返回空账本",
    !threw && broken && broken.version === 1 && Array.isArray(broken.items) && broken.items.length === 0);
  localStorage.setItem(badScope, "[]");
  t("非对象账本 load 返回空账本", L.load(badScope).items.length === 0);
}

/* ── 静态约束 ── */
{
  const src = fs.readFileSync(path.join(WWW, "rp", "lines.js"), "utf8");
  const tokens = [["fe", "tch"].join(""), ["doc", "ument"].join(""), ["set", "Timeout"].join(""), ["set", "Interval"].join("")];
  t("静态无网络/DOM/定时器", tokens.every(w => !new RegExp("\\b" + w + "\\b").test(src)));
  t("不依赖 require 外的模块/无 fetch 调用", src.indexOf("XMLHttpRequest") < 0 && src.indexOf("module.exports = api") >= 0);
}

console.log(`lines: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
