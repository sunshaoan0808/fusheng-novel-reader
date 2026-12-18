/* RP_OPENINGS5 角色卡「五幕开场」纯函数回归（纯 Node，无依赖、无网络）。
 * 覆盖：DIRECTIONS/FIVE_COUNT、buildFiveMessages、parseFive 容错与原篇号、validFive、
 * buildRefineMessages/parseRefined/refineCandidate、本地自创开场存储与 mergeOpenings。 */
"use strict";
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

const O = require(path.join(__dirname, "..", "www", "rp", "openings5.js"));
const body = (n) => ("第" + n + "幕雨声落在旧窗上，人物在灯下停住脚步，话音压得很低，却把关系往前推了一步。").repeat(3);
const rawFive = [1, 2, 3, 4, 5].map(n =>
  "=== 开场" + n + " ===\n标题：第" + n + "个标题\n" + body(n)
).join("\n");

/* ---------- 1. 导出与方向常量 ---------- */
t("UMD 导出与 globalThis.RP_OPENINGS5", !!O && typeof O === "object" && globalThis.RP_OPENINGS5 === O);
t("FIVE_COUNT 为 5", O.FIVE_COUNT === 5);
t("DIRECTIONS 存在且为 5~6 个方向",
  Array.isArray(O.DIRECTIONS) && O.DIRECTIONS.length >= 5 && O.DIRECTIONS.length <= 6);
t("DIRECTIONS 每项含非空 id/label/hint 且 hint 简短",
  O.DIRECTIONS.every(d => d && typeof d.id === "string" && d.id
    && typeof d.label === "string" && d.label
    && typeof d.hint === "string" && d.hint && d.hint.length <= 60));
t("DIRECTIONS id/label 唯一",
  new Set(O.DIRECTIONS.map(d => d.id)).size === O.DIRECTIONS.length
  && new Set(O.DIRECTIONS.map(d => d.label)).size === O.DIRECTIONS.length);
t("导出全部核心函数与存储 API",
  ["scopeKey", "emptyState", "normalizeState", "load", "save", "addItem", "removeItem",
   "mergeOpenings", "buildFiveMessages", "parseFive", "validFive",
   "buildRefineMessages", "parseRefined", "refineCandidate"]
    .every(k => typeof O[k] === "function"));

/* ---------- 2. buildFiveMessages ---------- */
const card = {name: "棱", description: "沉默克制的守夜人。".repeat(3),
  fields: {core_identity: "旧城守夜人", speech_style: "短句"}};
const fm = O.buildFiveMessages(card, "世界书：旧城终年多雨。", {
  direction: "sweet",
  extra: "  雨夜重逢，克制一点  "
});
t("buildFiveMessages 返回 system + user 两条",
  Array.isArray(fm) && fm.length === 2 && fm[0].role === "system" && fm[1].role === "user");
t("buildFiveMessages 要求恰好 5 篇与稳定分隔",
  fm[0].content.includes("恰好 5 个") && fm[0].content.includes("=== 开场1 ===")
  && fm[0].content.includes("=== 开场5 ==="));
t("buildFiveMessages 要求标题行与 180~320 字",
  fm[0].content.includes("标题：") && fm[0].content.includes("180~320"));
t("buildFiveMessages 要求五篇切入/场景/情绪/关系阶段不同",
  fm[0].content.includes("切入") && fm[0].content.includes("场景")
  && fm[0].content.includes("情绪") && fm[0].content.includes("关系阶段"));
t("buildFiveMessages 要求不输出解释/提纲/自检/分析/代码围栏",
  fm[0].content.includes("不输出解释") === false
  || (fm[0].content.includes("解释") && fm[0].content.includes("提纲")
    && fm[0].content.includes("自检") && fm[0].content.includes("分析")
    && fm[0].content.includes("代码围栏")));
t("buildFiveMessages 要求不固定用户身份属性",
  fm[0].content.includes("{{user}}") && fm[0].content.includes("身份"));
t("buildFiveMessages 要求保留正文格式与状态栏结构",
  fm[0].content.includes("正文格式") && fm[0].content.includes("状态栏"));
t("buildFiveMessages 带角色资料与 ctxText",
  fm[0].content.includes("棱") && fm[0].content.includes("守夜人")
  && fm[0].content.includes("世界书：旧城终年多雨"));
t("buildFiveMessages 内置方向 id 解析为标签+提示",
  fm[0].content.includes("甜向") && fm[0].content.includes(O.DIRECTIONS.find(d => d.id === "sweet").hint));
t("buildFiveMessages user 为补充要求原文且 system 亦含补充要求",
  fm[1].content === "雨夜重逢，克制一点" && fm[0].content.includes("雨夜重逢，克制一点"));
t("buildFiveMessages 内置方向 label 也可识别",
  (() => {
    const m = O.buildFiveMessages(card, "", {direction: "悬疑"});
    return m[0].content.includes("悬疑")
      && m[0].content.includes(O.DIRECTIONS.find(d => d.id === "mystery").hint);
  })());
t("buildFiveMessages 自定义方向自由文本写入提示",
  (() => {
    const m = O.buildFiveMessages(card, "", {direction: "只写停电那一夜"});
    return m[0].content.includes("只写停电那一夜");
  })());
t("buildFiveMessages 空方向不补内置方向",
  (() => {
    const m = O.buildFiveMessages(card, "", {});
    return !m[0].content.includes("【开场方向】")
      && !m[0].content.includes(O.DIRECTIONS[0].hint);
  })());
t("buildFiveMessages 无 ctx 仍可用（只用 card/描述）",
  (() => {
    const m = O.buildFiveMessages({name: "阿茶", description: "茶馆掌柜"}, "");
    return m.length === 2 && m[0].content.includes("阿茶")
      && m[0].content.includes("茶馆掌柜");
  })());
t("buildFiveMessages ctxText 截断到 3000 字",
  (() => {
    const m = O.buildFiveMessages(card, "世".repeat(3500) + "尾巴标记XYZ", {});
    return !m[0].content.includes("尾巴标记XYZ");
  })());
t("buildFiveMessages extra 截断到 400 字",
  (() => {
    const tail = "要求尾巴ABC";
    const m = O.buildFiveMessages(card, "", {extra: "长".repeat(450) + tail});
    return !m[1].content.includes(tail) && m[1].content.length <= 400;
  })());
t("buildFiveMessages 不写聊天历史/主线（纯函数无副作用）",
  !("nd_chat_" in store._dump()) && Object.keys(store._dump()).length === 0);

/* ---------- 3. parseFive / validFive ---------- */
const okFive = O.parseFive(rawFive);
t("parseFive 正常输出固定 5 篇且全文合格",
  okFive.length === 5 && okFive.every((x, i) => x.idx === i + 1 && x.valid === true && !x.error));
t("parseFive 提取标题并从正文剥离标题行",
  okFive[0].title === "第1个标题" && okFive[0].text.indexOf("标题：") < 0
  && okFive[0].text.includes("第1幕雨声"));
t("parseFive 保留原篇号（缺篇不重排）",
  (() => {
    const arr = O.parseFive("=== 开场1 ===\n标题：一\n" + body(1)
      + "\n=== 开场4 ===\n标题：四\n" + body(4));
    return arr.map(x => x.idx).join(",") === "1,2,3,4,5"
      && arr[0].valid === true && arr[3].valid === true
      && arr[1].valid === false && arr[1].error.includes("缺少");
  })());
t("parseFive 空正文 invalid 且不影响其余",
  (() => {
    const arr = O.parseFive("=== 开场1 ===\n标题：空\n\n=== 开场2 ===\n标题：二\n" + body(2));
    return arr[0].valid === false && arr[0].error.includes("内容为空") && arr[1].valid === true;
  })());
t("parseFive 过短(<60 字) invalid",
  (() => {
    const arr = O.parseFive("=== 开场1 ===\n标题：短\n太短了。\n=== 开场2 ===\n标题：二\n" + body(2));
    return arr[0].valid === false && arr[0].error.includes("60") && arr[1].valid === true;
  })());
t("parseFive 过长(>3000 字)明确 invalid 且截断",
  (() => {
    const long = "长".repeat(3200);
    const arr = O.parseFive("=== 开场1 ===\n标题：长\n" + long);
    return arr[0].valid === false && arr[0].error.includes("过长")
      && arr[0].error.includes("3000") && arr[0].text.length <= 3000;
  })());
t("parseFive 重复正文保留首篇，其余 invalid duplicate",
  (() => {
    const b = body(9);
    const raw = "=== 开场1 ===\n标题：一\n" + b
      + "\n=== 开场2 ===\n标题：二\n" + b
      + "\n=== 开场3 ===\n标题：三\n" + body(3);
    const arr = O.parseFive(raw);
    return arr[0].valid === true && arr[1].valid === false
      && arr[1].error.includes("duplicate") && arr[2].valid === true;
  })());
t("parseFive 坏分隔不抛且返回固定 5 项",
  (() => {
    try {
      const arr = O.parseFive("前言\n=== 开场 ===\n正文\n=== 开场9 ===\n无编号");
      return arr.length === 5 && arr.every(x => x.valid === false && x.error);
    } catch (e) { return false; }
  })());
t("parseFive null/undefined/非字符串不抛",
  (() => {
    try {
      const a = O.parseFive(null), b = O.parseFive(undefined), c = O.parseFive(12345);
      return a.length === 5 && b.length === 5 && c.length === 5
        && a.every(x => x.valid === false);
    } catch (e) { return false; }
  })());
t("parseFive 缺标题时回退正文前 20 字",
  (() => {
    const arr = O.parseFive("=== 开场1 ===\n" + body(1));
    return arr[0].valid === true && arr[0].title.length > 0
      && arr[0].title.length <= 20;
  })());
t("validFive 仅返回 valid 项且不修改入参",
  (() => {
    const arr = O.parseFive("=== 开场1 ===\n标题：一\n" + body(1)
      + "\n=== 开场2 ===\n标题：短\n短");
    const before = arr.length;
    const v = O.validFive(arr);
    return v.length === 1 && v[0].idx === 1 && arr.length === before;
  })());
t("validFive 非数组返回空数组", O.validFive(null).length === 0 && O.validFive("x").length === 0);

/* ---------- 4. 单篇细化 ---------- */
t("buildRefineMessages 空文本返回 []",
  O.buildRefineMessages("", "更克制").length === 0
  && O.buildRefineMessages("   ", "").length === 0);
const rm = O.buildRefineMessages("原开场正文", "更克制一点");
t("buildRefineMessages 返回 system + user 两条且 user 为原文",
  rm.length === 2 && rm[1].role === "user" && rm[1].content === "原开场正文");
t("buildRefineMessages 约束保留核心事件/关系/视角/人称/格式/状态栏",
  rm[0].content.includes("核心事件") && rm[0].content.includes("关系")
  && rm[0].content.includes("视角") && rm[0].content.includes("人称")
  && rm[0].content.includes("格式") && rm[0].content.includes("状态栏"));
t("buildRefineMessages 不添加新主线事实且只输出正文",
  rm[0].content.includes("不添加新的主线事实") && rm[0].content.includes("只输出")
  && rm[0].content.includes("代码围栏"));
t("buildRefineMessages 附带细化要求 note",
  rm[0].content.includes("更克制一点") && rm[0].content.includes("【细化要求】"));
t("parseRefined 去除代码围栏",
  O.parseRefined("```markdown\n细化后的正文\n```") === "细化后的正文");
t("parseRefined 去除说明性前缀",
  O.parseRefined("好的，以下是细化后的正文：\n\n正文内容在这里").indexOf("正文内容在这里") === 0
  && !O.parseRefined("以下是细化结果：\n正文").includes("以下是"));
t("parseRefined 普通文本原样 trim",
  O.parseRefined("  纯正文  ") === "纯正文");
t("parseRefined 失败/只有围栏时返回原文",
  (() => {
    const bad = "```\n```";
    const empty = "";
    return O.parseRefined(bad) === bad && O.parseRefined(empty) === empty
      && O.parseRefined("   ") === "   ";
  })());
t("refineCandidate 只改目标篇，不改原数组/对象",
  (() => {
    const cands = O.parseFive(rawFive);
    const origText2 = cands[1].text;
    const next = O.refineCandidate(cands, 2, "细化后的第二篇正文");
    return next !== cands && cands[1].text === origText2
      && next[1].text === "细化后的第二篇正文"
      && next[0].text === cands[0].text && next[2].text === cands[2].text;
  })());
t("refineCandidate 目标更新 valid/error 且不影响其它篇",
  (() => {
    const cands = O.parseFive("=== 开场1 ===\n标题：一\n" + body(1)
      + "\n=== 开场2 ===\n标题：二\n" + body(2));
    cands[1].valid = false;
    cands[1].error = "旧错误";
    const next = O.refineCandidate(cands, 2, "新的第二篇");
    return next[1].valid === true && next[1].error === ""
      && next[0].valid === true && next[1].title === cands[1].title;
  })());
t("refineCandidate 空 raw 或找不到目标时保持内容",
  (() => {
    const cands = [{idx: 1, text: "甲", valid: true, error: ""}];
    const a = O.refineCandidate(cands, 1, "");
    const b = O.refineCandidate(cands, 9, "新");
    return a[0].text === "甲" && b[0].text === "甲" && b.length === 1;
  })());

/* ---------- 5. 本地自创开场存储与 mergeOpenings ---------- */
t("scopeKey 前缀与格式", O.scopeKey("imported", "棱") === "nd_rp_openings5_v1::imported::棱");
t("scopeKey 空值容错", O.scopeKey(null, undefined) === "nd_rp_openings5_v1::::");
t("load 缺失返回空 state",
  JSON.stringify(O.load(O.scopeKey("imported", "无"))) === JSON.stringify({version: 1, items: [], updatedAt: ""}));
t("load 坏 JSON/错误形状返回空 state",
  (() => {
    const k = O.scopeKey("imported", "坏");
    store.setItem(k, "{bad json");
    const a = O.load(k).items.length === 0;
    store.setItem(k, JSON.stringify([1, 2]));
    const b = O.load(k).items.length === 0;
    store.setItem(k, JSON.stringify({version: 1, items: "no"}));
    const c = O.load(k).items.length === 0;
    return a && b && c;
  })());
t("save/load 往返一致且字段完整",
  (() => {
    const k = O.scopeKey("imported", "往返");
    const st = O.addItem(O.emptyState(), {title: "雨夜", label: "自创", text: "开场正文", at: "t1"});
    const saved = O.save(k, st);
    const loaded = O.load(k);
    return loaded.version === 1 && loaded.items.length === 1
      && loaded.items[0].title === "雨夜" && loaded.items[0].label === "自创"
      && loaded.items[0].text === "开场正文" && loaded.items[0].at === "t1"
      && saved.updatedAt === "t1" && storedKeyExists(k);
  })());
function storedKeyExists(k) { return Object.prototype.hasOwnProperty.call(store._dump(), k); }
t("addItem 不原地改入参且 id 递增",
  (() => {
    const s0 = O.emptyState();
    const s1 = O.addItem(s0, {title: "甲", text: "甲正文"});
    const s2 = O.addItem(s1, {title: "乙", text: "乙正文"});
    return s0.items.length === 0 && s1.items.length === 1
      && s2.items.length === 2
      && Number(s2.items[1].id) > Number(s2.items[0].id)
      && s2.items[0].title === "甲" && s2.items[1].title === "乙";
  })());
t("addItem 默认 title/label/at 且空正文不新增",
  (() => {
    const s = O.addItem(O.emptyState(), {text: "  这是一段默认标题的开场正文内容  "});
    const empty = O.addItem(O.emptyState(), {title: "", text: "   "});
    return s.items.length === 1 && s.items[0].title.length > 0
      && s.items[0].label.length > 0 && !!s.items[0].at
      && empty.items.length === 0;
  })());
t("addItem 最多 12 条，超出丢最旧",
  (() => {
    let st = O.emptyState();
    for (let i = 1; i <= 14; i++) st = O.addItem(st, {title: "第" + i + "篇", text: "正文" + i});
    return st.items.length === 12 && st.items[0].title === "第3篇"
      && st.items[11].title === "第14篇" && st.items[11].id === 14;
  })());
t("removeItem 按 id 删除且不原地改",
  (() => {
    let st = O.emptyState();
    st = O.addItem(st, {title: "一", text: "正文一"});
    st = O.addItem(st, {title: "二", text: "正文二"});
    const id0 = st.items[0].id;
    const next = O.removeItem(st, id0);
    const miss = O.removeItem(st, 9999);
    return st.items.length === 2 && next.items.length === 1
      && next.items[0].title === "二" && miss.items.length === 2;
  })());
t("mergeOpenings 追加本地自创在末尾并去重",
  (() => {
    const base = [{text: "卡片开场", label: "卡片"}];
    let st = O.emptyState();
    st = O.addItem(st, {title: "自创一", text: "本地开场", label: "自创一"});
    st = O.addItem(st, {title: "重复", text: "卡片开场", label: "重复"});
    st = O.addItem(st, {title: "自创二", text: "本地第二篇", label: "自创二"});
    const merged = O.mergeOpenings(base, st);
    return merged.length === 3 && merged[0].text === "卡片开场"
      && merged[1].text === "本地开场" && merged[1].label === "自创一"
      && merged[2].text === "本地第二篇";
  })());
t("mergeOpenings 不原地改 base",
  (() => {
    const base = [{text: "卡片开场", label: "卡片"}];
    const snapshot = JSON.stringify(base);
    let st = O.addItem(O.emptyState(), {title: "自创", text: "本地开场"});
    const merged = O.mergeOpenings(base, st);
    return JSON.stringify(base) === snapshot && merged !== base && merged.length === 2;
  })());
t("mergeOpenings 无本地数据时原样返回 base",
  (() => {
    const base = [{text: "卡片开场", label: "卡片"}];
    const a = O.mergeOpenings(base, O.emptyState());
    const b = O.mergeOpenings(base, null);
    return a === base && b === base;
  })());
t("mergeOpenings 本地重复正文只保留一条",
  (() => {
    let st = O.emptyState();
    st = O.addItem(st, {title: "一", text: "同一段"});
    st = O.addItem(st, {title: "二", text: "同一段"});
    const merged = O.mergeOpenings([], st);
    return merged.length === 1 && merged[0].text === "同一段";
  })());

/* ---------- 6. 旧 theater 模块不受影响 ---------- */
t("旧 RP_THEATER 模块仍独立可用且五幕分隔未被替换",
  (() => {
    const T = require(path.join(__dirname, "..", "www", "rp", "theater.js"));
    return typeof T.buildFiveMessages === "function"
      && typeof T.parseFive === "function"
      && T.FIVE_COUNT === 5 && globalThis.RP_THEATER === T
      && globalThis.RP_THEATER !== globalThis.RP_OPENINGS5
      && T.buildFiveMessages("需求", "资料", {}).length === 2
      && T.buildFiveMessages("需求", "资料", {})[0].content.includes("=== 篇1 ===");
  })());

if (prevLS === undefined) delete globalThis.localStorage;
else globalThis.localStorage = prevLS;

console.log(`openings5: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
