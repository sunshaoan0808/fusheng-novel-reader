/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* RP_THEATER「小剧场 · 棱」独立番外工作台回归（纯 Node，无依赖、无网络）。
 * 覆盖：UMD/globalThis 导出、scopeKey/load 损坏容错/save/clear、buildContext 截断/空、
 * buildMessages 空输入/系统约束/上下文/风格、makePiece 默认标题与 trim、
 * addPiece id 递增/上限 60/不原地改/removePiece、normalizeState、静态面板接线与脚本数。 */
"use strict";
const fs = require("fs");
const path = require("path");

let pass = 0, fail = 0;
const t = (name, ok) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name); }
};

function mkStore() {
  const m = {};
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v) { m[k] = String(v); },
    removeItem(k) { delete m[k]; },
    clear() { for (const k in m) delete m[k]; },
    _dump() { return m; }
  };
}
const store = mkStore();
const prevLS = globalThis.localStorage;
globalThis.localStorage = store;

const T = require(path.join(__dirname, "..", "www", "rp", "theater.js"));
const DEFAULT_STATE = JSON.stringify({version: 1, items: [], updatedAt: ""});

/* ---------- 1. 导出与存储 ---------- */
t("导出函数与 globalThis.RP_THEATER",
  typeof T.scopeKey === "function"
  && typeof T.load === "function"
  && typeof T.save === "function"
  && typeof T.clear === "function"
  && typeof T.buildContext === "function"
  && typeof T.buildMessages === "function"
  && typeof T.makePiece === "function"
  && typeof T.addPiece === "function"
  && typeof T.removePiece === "function"
  && typeof T.normalizeState === "function"
  && globalThis.RP_THEATER === T);
t("scopeKey 前缀与格式", T.scopeKey("imported", "棱") === "nd_rp_theater_v1::imported::棱");
t("scopeKey 空值容错", T.scopeKey(null, undefined) === "nd_rp_theater_v1::::");
t("load 缺失返回默认 state", JSON.stringify(T.load(T.scopeKey("imported", "甲"))) === DEFAULT_STATE);
t("load 损坏 JSON 返回默认 state",
  (() => {
    const k = T.scopeKey("imported", "坏");
    store.setItem(k, "{not json");
    return JSON.stringify(T.load(k)) === DEFAULT_STATE;
  })());
t("load 非对象/数组/缺 items 返回默认 state",
  (() => {
    const k = T.scopeKey("imported", "坏2");
    store.setItem(k, JSON.stringify([1, 2, 3]));
    const a = JSON.stringify(T.load(k)) === DEFAULT_STATE;
    store.setItem(k, JSON.stringify({version: 1, items: "no", updatedAt: ""}));
    const b = JSON.stringify(T.load(k)) === DEFAULT_STATE;
    return a && b;
  })());
t("load 过滤非法条目并清洗字段",
  (() => {
    const k = T.scopeKey("imported", "清洗");
    store.setItem(k, JSON.stringify({version: 1, updatedAt: "t0", items: [
      {id: "T2", title: " 标题 ", prompt: " 需求 ", content: " 正文 ", at: " t1 "},
      {id: "bad", title: "", prompt: "只有需求", content: "   "},
      {id: "T3", title: "", prompt: "", content: ""},
      "not-object"
    ]}));
    const v = T.load(k);
    return v.version === 1 && v.updatedAt === "t0" && v.items.length === 2
      && v.items[0].id === "T2" && v.items[0].title === "标题"
      && v.items[0].prompt === "需求" && v.items[0].content === "正文"
      && v.items[0].at === "t1"
      && v.items[1].id === "T3" && v.items[1].title === "只有需求";
  })());
t("save/load 往返一致",
  (() => {
    const k = T.scopeKey("custom", "乙");
    const st = T.addPiece(T.emptyState(), {title: "篇", prompt: "写点", content: "正文", at: "2026-12-18T00:00:00.000Z"});
    T.save(k, st);
    return JSON.stringify(T.load(k)) === JSON.stringify(st);
  })());
t("clear 删除 key 后 load 回默认",
  (() => {
    const k = T.scopeKey("custom", "乙");
    T.clear(k);
    return store.getItem(k) === null && JSON.stringify(T.load(k)) === DEFAULT_STATE;
  })());
t("localStorage 异常时 load/save/clear 不抛错",
  (() => {
    const old = globalThis.localStorage;
    globalThis.localStorage = {
      getItem() { throw new Error("boom"); },
      setItem() { throw new Error("boom"); },
      removeItem() { throw new Error("boom"); }
    };
    let ok = true;
    try {
      ok = JSON.stringify(T.load("x")) === DEFAULT_STATE;
      T.save("x", T.emptyState());
      T.clear("x");
    } catch (e) { ok = false; }
    globalThis.localStorage = old;
    return ok;
  })());

/* ---------- 2. buildContext ---------- */
const cardBase = {
  name: "棱",
  description: "独立小剧场角色。".repeat(120) + "描述尾巴",
  apiKey: "sk-SECRET-KEY",
  key: "SECRET2",
  worldbook: Array.from({length: 12}, (_, i) => ({
    title: "条目" + (i + 1),
    content: "内容" + (i + 1)
  }))
};
const ctx = T.buildContext(cardBase, "最近正文内容");
t("buildContext 含角色名", ctx.includes("角色：棱"));
t("buildContext 描述截断 800 字内且不含尾巴",
  (() => {
    const line = ctx.split("\n").find(x => x.indexOf("简介：") === 0) || "";
    return line.length <= 3 + 800 && line.includes("独立小剧场角色") && !line.includes("描述尾巴");
  })());
t("buildContext 世界书只取前 10 条", ctx.includes("条目10") && !ctx.includes("条目11"));
t("buildContext 不含 API key", !ctx.includes("sk-SECRET-KEY") && !ctx.includes("SECRET2"));
t("buildContext 世界书块截断共 3000 字内",
  (() => {
    const wbCard = {
      name: "长书",
      worldbook: Array.from({length: 10}, (_, i) => ({
        title: "书" + i,
        content: "长".repeat(700)
      }))
    };
    const out = T.buildContext(wbCard);
    const start = out.indexOf("世界书：\n");
    const end = out.indexOf("\n最近正文：", start);
    const block = out.slice(start + 5, end >= 0 ? end : out.length);
    return start >= 0 && block.length <= 3000 && !out.includes("长".repeat(5000));
  })());
t("buildContext recentText 截断 1500 字内且保留最近尾巴",
  (() => {
    const recent = "旧".repeat(2000) + "最新尾巴";
    const out = T.buildContext({name: "棱"}, recent);
    const idx = out.indexOf("最近正文：\n");
    const tail = idx >= 0 ? out.slice(idx + 6) : "";
    return idx >= 0 && tail.length <= 1500 && tail.includes("最新尾巴") && !tail.includes("旧".repeat(1500));
  })());
t("buildContext 无 worldbook 不输出世界书空块",
  (() => {
    const out = T.buildContext({name: "棱", description: "简介"}, "");
    return out.includes("角色：棱") && out.includes("简介：简介") && !out.includes("世界书");
  })());
t("buildContext 空卡/空正文返回空字符串",
  T.buildContext(null) === "" && T.buildContext({}) === "" && T.buildContext({worldbook: []}, "") === "");
t("buildContext 纯函数不改入参",
  (() => {
    const before = JSON.stringify(cardBase);
    T.buildContext(cardBase, "正文");
    return JSON.stringify(cardBase) === before;
  })());

/* ---------- 3. buildMessages ---------- */
const msgs = T.buildMessages("  写一个雨夜重逢的 if 线番外  ", "角色：棱\n简介：克制", {style: "短句，湿润"});
t("buildMessages 空输入返回空数组",
  T.buildMessages("", "资料").length === 0
  && T.buildMessages("   \n\t ", "资料").length === 0
  && T.buildMessages(null, "资料").length === 0);
t("buildMessages 返回 system + user 两条",
  msgs.length === 2 && msgs[0].role === "system" && msgs[1].role === "user");
t("buildMessages system 约束关键词齐全",
  msgs[0].content.includes("独立小剧场")
  && msgs[0].content.includes("if 线")
  && msgs[0].content.includes("番外")
  && msgs[0].content.includes("不当作主线事实")
  && msgs[0].content.includes("不写入主聊天记忆")
  && msgs[0].content.includes("不改现有剧情")
  && msgs[0].content.includes("遵照用户需求与设定合理创作")
  && msgs[0].content.includes("直接给正文")
  && msgs[0].content.includes("不加解释")
  && msgs[0].content.includes("标题")
  && msgs[0].content.includes("代码围栏")
  && msgs[0].content.includes("动作")
  && msgs[0].content.includes("感官")
  && msgs[0].content.includes("对话")
  && msgs[0].content.includes("篇幅按需求")
  && msgs[0].content.includes("自然收束")
  && msgs[0].content.includes("不要复述设定原文"));
t("buildMessages 附上下文且 user 消息为需求文本",
  msgs[0].content.includes("角色：棱")
  && msgs[0].content.includes("简介：克制")
  && msgs[1].content === "写一个雨夜重逢的 if 线番外");
t("buildMessages 无上下文时不塞空上下文块",
  (() => {
    const m = T.buildMessages("需求", "");
    return m.length === 2 && !m[0].content.includes("当前设定与上下文");
  })());
t("buildMessages opts.style 追加且截断 ≤200 字",
  (() => {
    const longStyle = "克制".repeat(150) + "风格尾巴";
    const m = T.buildMessages("需求", "", {style: longStyle});
    const idx = m[0].content.indexOf("【风格要求】");
    const seg = idx >= 0 ? m[0].content.slice(idx + 6).trim() : "";
    return idx >= 0 && seg.length <= 200 && seg.includes("克制") && !seg.includes("风格尾巴");
  })());
t("buildMessages 纯函数不改 opts",
  (() => {
    const opts = {style: "短句"};
    const before = JSON.stringify(opts);
    T.buildMessages("需求", "资料", opts);
    return JSON.stringify(opts) === before;
  })());
t("buildMessages opts.variant 追加候选差异化短句且不改 opts",
  (() => {
    const opts = {style: "短句", variant: 2};
    const before = JSON.stringify(opts);
    const m = T.buildMessages("需求", "资料", opts);
    return m[0].content.includes("换一种展开方式，避免与其它候选雷同")
      && JSON.stringify(opts) === before;
  })());
t("buildMessages 无 variant 时保持单候选旧输出不变",
  (() => {
    const a = T.buildMessages("需求", "资料", {style: "短句"});
    const b = T.buildMessages("需求", "资料", {style: "短句", variant: 0});
    return a[0].content === b[0].content
      && !a[0].content.includes("候选差异化");
  })());
t("buildMessages variant 为 false/空串不追加",
  (() => {
    const base = T.buildMessages("需求", "", {}).toString();
    const f = T.buildMessages("需求", "", {variant: false});
    const e = T.buildMessages("需求", "", {variant: ""});
    return base === f.toString() && !e[0].content.includes("候选差异化");
  })());

/* ---------- 4. makePiece / addPiece / removePiece / normalizeState ---------- */
const piece = T.makePiece({title: "  自定义  ", prompt: "  需求文本  ", content: "  正文内容  ", at: "t1"});
t("makePiece trim 字段并保留 at",
  piece.title === "自定义" && piece.prompt === "需求文本"
  && piece.content === "正文内容" && piece.at === "t1");
t("makePiece title 默认取 prompt 前 20 字",
  (() => {
    const longPrompt = "一二三四五六七八九十一二三四五六七八九十多出来";
    const p = T.makePiece({prompt: longPrompt, content: "正文", at: "t"});
    return p.title === longPrompt.slice(0, 20) && p.title.length === 20;
  })());
const baseState = T.addPiece(T.emptyState(), {prompt: "第一篇需求", content: "第一篇正文", at: "t1"});
const added = T.addPiece(baseState, {title: "第二篇", prompt: "第二篇需求", content: "第二篇正文", at: "t2"});
t("addPiece 返回新 state 且不原地改",
  baseState.items.length === 1 && added.items.length === 2
  && baseState.items[0].id === "T1" && added.items[0].id === "T1"
  && added.items[1].id === "T2" && added.items[1].title === "第二篇"
  && added.updatedAt === "t2" && added !== baseState);
t("addPiece 默认标题取 prompt 前 20 字",
  added.items[0].title === "第一篇需求");
t("addPiece id 基于现有最大编号递增",
  (() => {
    const st = {version: 1, updatedAt: "", items: [
      {id: "T2", title: "a", prompt: "", content: "a", at: "t"},
      {id: "T7", title: "b", prompt: "", content: "b", at: "t"}
    ]};
    const next = T.addPiece(st, {prompt: "新", content: "新正文", at: "t3"});
    return next.items.length === 3 && next.items[2].id === "T8";
  })());
t("addPiece 上限 60 条丢最旧",
  (() => {
    let st = T.emptyState();
    for (let i = 0; i < 60; i++) st = T.addPiece(st, {prompt: "p" + i, content: "c" + i, at: "t" + i});
    const next = T.addPiece(st, {prompt: "p60", content: "c60", at: "t60"});
    return st.items.length === 60 && next.items.length === 60
      && next.items[0].id === "T2" && next.items[0].content === "c1"
      && next.items[59].id === "T61" && next.items[59].content === "c60";
  })());
t("addPiece 拒绝空条目返回规范化新 state",
  (() => {
    const next = T.addPiece(baseState, {});
    return next.items.length === 1 && next !== baseState;
  })());
t("removePiece 按 id 删除且不原地改",
  (() => {
    const before = JSON.stringify(added);
    const next = T.removePiece(added, "T1");
    return next.items.length === 1 && next.items[0].id === "T2"
      && JSON.stringify(added) === before && next !== added;
  })());
t("removePiece 删除不存在 id 保持条目不变",
  (() => {
    const next = T.removePiece(added, "T99");
    return next.items.length === 2 && next.items[0].id === "T1";
  })());
t("normalizeState 容错默认与字段清理",
  (() => {
    const d = T.normalizeState(null);
    const d2 = T.normalizeState("bad");
    const d3 = T.normalizeState({version: 9, items: "x", updatedAt: 3});
    return JSON.stringify(d) === DEFAULT_STATE
      && JSON.stringify(d2) === DEFAULT_STATE
      && d3.version === 1 && Array.isArray(d3.items)
      && d3.items.length === 0 && d3.updatedAt === "3";
  })());
t("normalizeState 超过 60 条截尾保留最新",
  (() => {
    const st = T.normalizeState({version: 1, updatedAt: "", items:
      Array.from({length: 65}, (_, i) => ({id: "T" + (i + 1), prompt: "p" + i, content: "c" + i, at: "t" + i}))});
    return st.items.length === 60 && st.items[0].id === "T6"
      && st.items[59].id === "T65";
  })());

/* ---------- 4b. 候选纯函数 ---------- */
t("导出 CANDIDATE_COUNT 含 1/2/3 与候选函数",
  Array.isArray(T.CANDIDATE_COUNT)
  && T.CANDIDATE_COUNT.join(",") === "1,2,3"
  && typeof T.normalizeCandidateCount === "function"
  && typeof T.makeCandidates === "function"
  && typeof T.pickCandidate === "function");
t("normalizeCandidateCount 默认 1",
  T.normalizeCandidateCount(undefined) === 1
  && T.normalizeCandidateCount(null) === 1
  && T.normalizeCandidateCount("") === 1
  && T.normalizeCandidateCount("abc") === 1
  && T.normalizeCandidateCount(NaN) === 1);
t("normalizeCandidateCount clamp 1..3",
  T.normalizeCandidateCount(0) === 1
  && T.normalizeCandidateCount(-9) === 1
  && T.normalizeCandidateCount(1) === 1
  && T.normalizeCandidateCount(2) === 2
  && T.normalizeCandidateCount(3) === 3
  && T.normalizeCandidateCount(9) === 3);
t("normalizeCandidateCount 解析字符串与小数",
  T.normalizeCandidateCount("2") === 2
  && T.normalizeCandidateCount("3") === 3
  && T.normalizeCandidateCount(" 2 ") === 2
  && T.normalizeCandidateCount(2.9) === 2);
const rawCands = [
  {title: "甲", content: "  第一版正文  "},
  "  第二版正文  ",
  {title: "坏", content: "", error: "超时"},
  {title: "空", content: "   "},
  {content: "(空回复)"},
  {content: "被否", ok: false}
];
const rawCandsSnapshot = JSON.stringify(rawCands);
const cands = T.makeCandidates(rawCands, "  雨夜重逢的需求  ", "2026-12-18T01:02:03.000Z");
t("makeCandidates 过滤空/失败/ok:false 且接受字符串",
  cands.length === 2
  && cands[0].content === "第一版正文"
  && cands[1].content === "第二版正文");
t("makeCandidates 输出 idx/title/content/ok/error 与默认标题",
  cands[0].idx === 1 && cands[1].idx === 2
  && cands[0].title === "甲"
  && cands[1].title === "雨夜重逢的需求"
  && cands.every(c => c.ok === true && c.error === ""));
t("makeCandidates 带 prompt 与 at 且不含落盘 id 字段",
  cands.every(c => c.prompt === "雨夜重逢的需求" && c.at === "2026-12-18T01:02:03.000Z")
  && cands.every(c => !Object.prototype.hasOwnProperty.call(c, "id")));
t("makeCandidates 全失败或空输入返回 []",
  T.makeCandidates([], "需求", "t").length === 0
  && T.makeCandidates([null, "", {error: "x"}, {content: "  "}], "需求", "t").length === 0
  && T.makeCandidates(null, "需求", "t").length === 0);
t("makeCandidates 不改入参 results",
  JSON.stringify(rawCands) === rawCandsSnapshot);
t("pickCandidate 按 idx 返回 title/prompt/content",
  (() => {
    const picked = T.pickCandidate(cands, 2);
    return !!picked
      && picked.title === "雨夜重逢的需求"
      && picked.prompt === "雨夜重逢的需求"
      && picked.content === "第二版正文"
      && Object.keys(picked).sort().join(",") === "content,prompt,title";
  })());
t("pickCandidate 不改输入候选数组",
  (() => {
    const before = JSON.stringify(cands);
    T.pickCandidate(cands, 1);
    return JSON.stringify(cands) === before;
  })());
t("pickCandidate 越界/非法/失败候选返回 null",
  T.pickCandidate(cands, 99) === null
  && T.pickCandidate(cands, null) === null
  && T.pickCandidate(cands, "x") === null
  && T.pickCandidate(null, 1) === null
  && T.pickCandidate([{idx: 1, content: "x", ok: false}], 1) === null);
t("makeCandidates + pickCandidate 供 addPiece 只落选中一版",
  (() => {
    const picked = T.pickCandidate(cands, 1);
    const st = T.addPiece(T.emptyState(), {
      title: picked.title, prompt: picked.prompt, content: picked.content,
      at: cands[0].at
    });
    return st.items.length === 1
      && st.items[0].title === "甲"
      && st.items[0].content === "第一版正文"
      && st.items[0].at === "2026-12-18T01:02:03.000Z";
  })());

/* ---------- 5. 静态接线与脚本数 ---------- */
const html = fs.readFileSync(path.join(__dirname, "..", "www", "index.html"), "utf8");
const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
t("index 加载 rp/theater.js 且在 rp/space.js 之后",
  scripts.includes("rp/theater.js")
  && scripts.indexOf("rp/theater.js") > scripts.indexOf("rp/space.js"));
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
t("index 静态脚本数 <= 236（+rp/points.js / +rp/theater_light.js / +rp/worldtick.js）", scripts.length <= 236);
const p1 = fs.readFileSync(path.join(__dirname, "test_p1_media.js"), "utf8");
const pf6 = fs.readFileSync(path.join(__dirname, "test_pf6_lazy_groups.js"), "utf8");
const cal = fs.readFileSync(path.join(__dirname, "test_calendar_wire.js"), "utf8");
t("脚本数门禁同步 236 并注明 +rp/theater.js / +rp/events.js +rp/darklines.js / +rp/imglook.js / +rp/bgm_auto.js / +rp/points.js / +rp/theater_light.js",
  p1.includes("<= 236") && p1.includes("+rp/theater.js") && p1.includes("+rp/events.js") && p1.includes("+rp/darklines.js") && p1.includes("+rp/imglook.js")
  && pf6.includes("<= 236") && pf6.includes("+rp/theater.js") && pf6.includes("+rp/events.js") && pf6.includes("+rp/darklines.js") && pf6.includes("+rp/imglook.js")
  && cal.includes("<= 236") && cal.includes("+rp/theater.js") && cal.includes("+rp/events.js") && cal.includes("+rp/darklines.js") && cal.includes("+rp/imglook.js"));
t("index 不引入远程脚本",
  !/<script[^>]+src=["']\s*https?:/i.test(html));

const ac = fs.readFileSync(path.join(__dirname, "..", "www", "js", "app_character.js"), "utf8");
const panelStart = ac.indexOf("/* ============ 小剧场 · 棱");
const panelEnd = ac.indexOf("window.openCardArchive", panelStart);
const panelBlock = panelStart >= 0 && panelEnd > panelStart ? ac.slice(panelStart, panelEnd) : "";
const archiveStart = ac.indexOf("/* 1k. 2026-12-18 小剧场 · 棱");
const archiveEnd = ac.indexOf("/* 2. 世界书", archiveStart);
const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? ac.slice(archiveStart, archiveEnd) : "";
const combo = panelBlock + "\n" + archiveBlock;
t("档案页有「小剧场 · 棱」面板与输入/风格/生成/清空/列表容器",
  ac.includes("小剧场 · 棱")
  && archiveBlock.includes('id="theaterPanel"')
  && archiveBlock.includes('id="theaterMeta"')
  && archiveBlock.includes('id="theaterList"')
  && archiveBlock.includes('id="theaterInput"')
  && archiveBlock.includes('id="theaterStyle"')
  && archiveBlock.includes('id="theaterSend"')
  && archiveBlock.includes('id="theaterClear"')
  && archiveBlock.includes('id="theaterMsg"')
  && archiveBlock.includes("<textarea")
  && archiveBlock.includes('data-theater-act="send"')
  && archiveBlock.includes('data-theater-act="clear"')
  && archiveBlock.includes("独立番外")
  && archiveBlock.includes("不写主线"));
t("面板在间面板后并绑定 theaterPanelBind",
  ac.indexOf("/* 1j. 2026-12-18 间 · 局外聊天") < archiveStart
  && ac.indexOf("spacePanelBind(runId, nm, card);") >= 0
  && ac.indexOf("spacePanelBind(runId, nm, card);") < ac.indexOf("theaterPanelBind(runId, nm, card);")
  && /function theaterPanelBind\(runId, nm, card\)/.test(panelBlock));
t("面板调用 RP_THEATER.buildContext/buildMessages/addPiece/load/save/clear/removePiece/scopeKey",
  /RP_THEATER\.buildContext\(/.test(panelBlock)
  && /RP_THEATER\.buildMessages\(/.test(panelBlock)
  && /RP_THEATER\.addPiece\(/.test(panelBlock)
  && /RP_THEATER\.load\(/.test(panelBlock)
  && /RP_THEATER\.save\(/.test(panelBlock)
  && /RP_THEATER\.clear\(/.test(panelBlock)
  && /RP_THEATER\.removePiece\(/.test(panelBlock)
  && /RP_THEATER\.scopeKey\(/.test(panelBlock));
t("面板使用小助手配置与 RP_NET.complete 参数",
  panelBlock.includes('RP_LLM.resolve("assist")')
  && panelBlock.includes('LLM.resolve("assist")')
  && panelBlock.includes("RP_LLM.config()")
  && panelBlock.includes("llmNeedCfg(\"assist\")")
  && /RP_NET\.complete\(cfg, msgs, 0\.8, null, \{maxTokens:1500\}\)/.test(panelBlock));
t("面板有 loading/防重复点击与失败提示不抛",
  panelBlock.includes("THEATER_SENDING")
  && panelBlock.includes("sendBtn.disabled = true")
  && panelBlock.includes("finally")
  && panelBlock.includes("catch(e)")
  && panelBlock.includes("小剧场生成失败"));
t("recent 使用现有聊天历史 helper 截最近 6 条/1500 字",
  panelBlock.includes("_recentChatCtx(6, key)")
  && panelBlock.includes("slice(-1500)"));
t("列表显示标题/时间/正文且动态文本走 esc/textContent",
  combo.includes("esc(m.title")
  && combo.includes("esc(m.at)")
  && combo.includes("esc(m.content)")
  && combo.includes("esc(m.id)")
  && archiveBlock.includes("esc(theaterMetaText(theaterInit))")
  && panelBlock.includes("el.textContent = msg || \"\""));
t("面板无内联事件、使用 addEventListener/data-*",
  panelBlock.includes('addEventListener("click"')
  && combo.includes("data-theater-act")
  && !/\bon(?:click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(combo));
t("面板不写 saveHist/getHist/localStorage/主线存储",
  !/\b(?:saveHist|getHist|setHist)\s*\(/.test(panelBlock + archiveBlock)
  && !panelBlock.includes("saveHist") && !panelBlock.includes("getHist")
  && !/localStorage\.setItem\(/.test(panelBlock + archiveBlock)
  && !/setLore|saveLore|RP_LOREBOOK\.save/.test(panelBlock + archiveBlock));
t("清空小剧场有 window.confirm 二次确认",
  /window\.confirm\(/.test(panelBlock) && panelBlock.includes("清空"));
t("面板有候选数 select（1/2/3）与标签订阅保存",
  archiveBlock.includes('id="theaterCandCount"')
  && archiveBlock.includes('<option value="1" selected>1</option>')
  && archiveBlock.includes('<option value="2">2</option>')
  && archiveBlock.includes('<option value="3">3</option>')
  && archiveBlock.includes("候选数")
  && panelBlock.includes("nd_rp_theater_cfg_v1")
  && panelBlock.includes("theaterCandCfgLoad")
  && panelBlock.includes("theaterCandCfgSave")
  && panelBlock.includes('addEventListener("change"')
  && panelBlock.includes("normalizeCandidateCount"));
t("面板多候选生成/loading/失败原因/换一版",
  panelBlock.includes("生成候选 ")
  && panelBlock.includes('labels.join("/")')
  && panelBlock.includes("RP_THEATER.makeCandidates(")
  && panelBlock.includes("模型返回为空")
  && panelBlock.includes("换一版")
  && archiveBlock.includes('id="theaterReroll"')
  && archiveBlock.includes('data-theater-act="reroll"')
  && panelBlock.includes('send(true)'));
t("面板候选卡片/采用按钮走 esc 并调用 pickCandidate+addPiece",
  archiveBlock.includes('id="theaterCandList"')
  && panelBlock.includes("采用这版")
  && panelBlock.includes('data-theater-act="adopt"')
  && panelBlock.includes("RP_THEATER.pickCandidate(")
  && panelBlock.includes("RP_THEATER.addPiece(")
  && panelBlock.includes("theaterPanelRefresh(runId, nm, card, scope);")
  && (() => {
    const a = panelBlock.indexOf("function theaterCandListHTML");
    const b = panelBlock.indexOf("function theaterPanelMsg", a);
    const fn = a >= 0 && b > a ? panelBlock.slice(a, b) : "";
    return fn.includes("esc(String(c.idx))")
      && fn.includes("esc(c.title || \"\")")
      && fn.includes("esc(content)")
      && fn.includes("esc(f.error || \"未知错误\")");
  })());
t("面板不写聊天历史/主线且无新内联事件",
  !/\b(?:saveHist|getHist|setHist)\s*\(/.test(panelBlock + archiveBlock)
  && !/localStorage\.setItem\(/.test(panelBlock + archiveBlock)
  && !/\bon(?:click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(panelBlock + archiveBlock)
  && panelBlock.includes('addEventListener("click"'));

if (prevLS === undefined) delete globalThis.localStorage;
else globalThis.localStorage = prevLS;

console.log(`theater: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
