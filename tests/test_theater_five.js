/* 小剧场「五幕开场」纯函数回归（纯 Node，无依赖、无网络）。
 * 覆盖：DIRECTIONS/FIVE_COUNT、buildFiveMessages 方向与格式约束、parseFive 容错与原篇号、
 * validFive、buildRefineMessages/parseRefined、refineCandidate、旧 API 回归。 */
"use strict";
const path = require("path");

let pass = 0, fail = 0;
const t = (name, ok) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name); }
};

const T = require(path.join(__dirname, "..", "www", "rp", "theater.js"));
const body = (n) => ("第" + n + "篇雨声落在旧窗上，人物在灯下停住脚步，对话压得很低。").repeat(4);

/* ---------- 1. 常量与内置方向 ---------- */
t("FIVE_COUNT 为 5", T.FIVE_COUNT === 5);
t("DIRECTIONS 存在且为 5~6 个方向", Array.isArray(T.DIRECTIONS) && T.DIRECTIONS.length >= 5 && T.DIRECTIONS.length <= 6);
t("DIRECTIONS 每项含非空 id/label/hint 且 hint 不长",
  T.DIRECTIONS.every(d => d && typeof d.id === "string" && d.id
    && typeof d.label === "string" && d.label
    && typeof d.hint === "string" && d.hint && d.hint.length <= 60));
t("DIRECTIONS id/label 唯一",
  (() => {
    const ids = T.DIRECTIONS.map(d => d.id);
    const labels = T.DIRECTIONS.map(d => d.label);
    return new Set(ids).size === ids.length && new Set(labels).size === labels.length;
  })());
t("导出五幕与细化函数",
  ["buildFiveMessages", "parseFive", "validFive", "buildRefineMessages", "parseRefined", "refineCandidate"]
    .every(k => typeof T[k] === "function"));

/* ---------- 2. buildFiveMessages ---------- */
t("buildFiveMessages 无输入返回 []",
  T.buildFiveMessages("", "资料").length === 0
  && T.buildFiveMessages("   \n\t ", "资料").length === 0
  && T.buildFiveMessages(null, "资料").length === 0
  && T.buildFiveMessages(undefined, "资料").length === 0);
const fm = T.buildFiveMessages("  雨夜重逢的 if 线  ", "角色：棱\n简介：克制", {style: "短句", direction: "mystery"});
t("buildFiveMessages 返回 system + user 两条",
  fm.length === 2 && fm[0].role === "system" && fm[1].role === "user");
t("buildFiveMessages user 为 trim 后需求文本", fm[1].content === "雨夜重逢的 if 线");
t("buildFiveMessages 复用旧系统约束",
  fm[0].content.includes("独立小剧场")
  && fm[0].content.includes("if 线")
  && fm[0].content.includes("番外")
  && fm[0].content.includes("不当作主线事实")
  && fm[0].content.includes("不写入主聊天记忆")
  && fm[0].content.includes("不改现有剧情")
  && fm[0].content.includes("动作")
  && fm[0].content.includes("感官")
  && fm[0].content.includes("对话")
  && fm[0].content.includes("不要复述设定原文"));
t("buildFiveMessages 要求恰好 5 篇与稳定分隔",
  fm[0].content.includes("恰好 5 篇")
  && fm[0].content.includes("=== 篇1 ===")
  && fm[0].content.includes("=== 篇5 ==="));
t("buildFiveMessages 限制字数/互不重复/不同走向与无解释",
  fm[0].content.includes("120~220")
  && fm[0].content.includes("互不重复")
  && fm[0].content.includes("切入")
  && fm[0].content.includes("走向")
  && fm[0].content.includes("张力")
  && fm[0].content.includes("不输出解释")
  && fm[0].content.includes("提纲")
  && fm[0].content.includes("自检")
  && fm[0].content.includes("分析")
  && fm[0].content.includes("代码围栏"));
t("buildFiveMessages 提示不要固定 {{user}} 身份", fm[0].content.includes("{{user}}") && fm[0].content.includes("身份"));
t("buildFiveMessages 携带上下文与风格",
  fm[0].content.includes("当前设定与上下文")
  && fm[0].content.includes("角色：棱")
  && fm[0].content.includes("简介：克制")
  && fm[0].content.includes("【风格要求】")
  && fm[0].content.includes("短句"));
t("buildFiveMessages 无上下文不塞空上下文块",
  (() => {
    const m = T.buildFiveMessages("需求", "");
    return m.length === 2 && !m[0].content.includes("当前设定与上下文");
  })());
t("buildFiveMessages 内置方向 id 解析为标签+提示",
  fm[0].content.includes("【剧情方向】")
  && fm[0].content.includes("悬疑")
  && fm[0].content.includes(T.DIRECTIONS.find(d => d.id === "mystery").hint));
t("buildFiveMessages 内置方向 label 也可识别",
  (() => {
    const m = T.buildFiveMessages("需求", "", {direction: "日常"});
    return m[0].content.includes("【剧情方向】")
      && m[0].content.includes("日常")
      && m[0].content.includes(T.DIRECTIONS.find(d => d.id === "daily").hint);
  })());
t("buildFiveMessages 自定义方向自由文本写入提示",
  (() => {
    const m = T.buildFiveMessages("需求", "", {direction: "只写停电那一夜"});
    return m[0].content.includes("【剧情方向】") && m[0].content.includes("只写停电那一夜");
  })());
t("buildFiveMessages 空方向不补内置方向",
  (() => {
    const a = T.buildFiveMessages("需求", "", {});
    const b = T.buildFiveMessages("需求", "", {direction: "   "});
    const c = T.buildFiveMessages("需求", "");
    return !a[0].content.includes("【剧情方向】")
      && !b[0].content.includes("【剧情方向】")
      && a[0].content === b[0].content && b[0].content === c[0].content;
  })());
t("buildFiveMessages 忽略 opts.face 不注入 fsstage-data",
  (() => {
    const old = globalThis.RP_THEATER_FACE;
    globalThis.RP_THEATER_FACE = {
      validateFace() { return {ok: true}; },
      normalizeFace(x) { return x; },
      buildFacePrompt() { return "FACESENTINEL-fsstage-data"; }
    };
    const m = T.buildFiveMessages("需求", "", {face: true, direction: "daily"});
    globalThis.RP_THEATER_FACE = old;
    if (old === undefined) delete globalThis.RP_THEATER_FACE;
    return !m[0].content.includes("FACESENTINEL") && !m[0].content.includes("fsstage-data");
  })());
t("buildFiveMessages 纯函数不改 opts/上下文",
  (() => {
    const opts = {style: "短句", direction: "twist", face: true};
    const before = JSON.stringify(opts);
    T.buildFiveMessages("需求", "资料", opts);
    return JSON.stringify(opts) === before;
  })());

/* ---------- 3. parseFive ---------- */
function rawFive(sepFn, titleFn, lenFn) {
  let s = "";
  for (let i = 1; i <= 5; i++) {
    s += (sepFn ? sepFn(i) : "=== 篇" + i + " ===\n");
    if (titleFn) s += titleFn(i) + "\n";
    s += (lenFn ? lenFn(i) : body(i)) + "\n";
  }
  return s;
}
const normalRaw = rawFive(null, i => "标题：小剧场" + i, i => body(i));
const pf = T.parseFive(normalRaw);
t("parseFive 正常解析为 5 篇且保持顺序",
  Array.isArray(pf) && pf.length === 5 && pf.map(c => c.idx).join(",") === "1,2,3,4,5");
t("parseFive 正常篇全部 valid 且 error 为空",
  pf.every(c => c.valid === true && c.error === ""));
t("parseFive 提取标题并移除标题行",
  pf[0].title === "小剧场1"
  && pf[4].title === "小剧场5"
  && !pf[0].content.includes("标题：")
  && pf[0].content.includes("第1篇"));
t("parseFive 每篇内容保留正文", pf[2].content.includes("第3篇") && pf[2].content.length >= 60);

const missing = rawFive(i => i === 3 ? "" : "=== 篇" + i + " ===\n", null, i => body(i));
const pm = T.parseFive(missing);
t("parseFive 缺第 3 篇仍返回 5 个原篇号",
  pm.length === 5 && pm.map(c => c.idx).join(",") === "1,2,3,4,5");
t("parseFive 缺篇保留其余合格结果",
  pm[0].valid && pm[1].valid && pm[3].valid && pm[4].valid);
t("parseFive 缺篇 idx 3 标 invalid 且给原因",
  pm[2].valid === false && /缺少/.test(pm[2].error));

const shortRaw = rawFive(null, null, i => i === 2 ? "短".repeat(20) : body(i));
const ps = T.parseFive(shortRaw);
t("parseFive 过短篇 invalid 并注明 60 字阈值",
  ps[1].valid === false && /过短|60/.test(ps[1].error)
  && ps[0].valid && ps[2].valid && ps[3].valid && ps[4].valid);
t("parseFive 恰好 60 字视为合格",
  (() => {
    const p = T.parseFive("=== 篇1 ===\n" + "字".repeat(60));
    return p[0].valid === true && p[0].error === "";
  })());
t("parseFive 空篇 invalid",
  (() => {
    const p = T.parseFive("=== 篇1 ===\n   \n=== 篇2 ===\n" + body(2));
    return p[0].valid === false && /空/.test(p[0].error) && p[1].valid === true;
  })());
t("parseFive 重复内容只留首篇，其余 invalid duplicate 且保留原篇号",
  (() => {
    const dup = "=== 篇1 ===\n" + body(1)
      + "\n=== 篇2 ===\n" + body(2)
      + "\n=== 篇3 ===\n" + body(1)
      + "\n=== 篇4 ===\n" + body(4)
      + "\n=== 篇5 ===\n" + body(1);
    const p = T.parseFive(dup);
    return p.length === 5
      && p[0].valid === true
      && p[1].valid === true
      && p[2].valid === false && /重复/.test(p[2].error) && p[2].idx === 3
      && p[3].valid === true
      && p[4].valid === false && /重复/.test(p[4].error) && p[4].idx === 5;
  })());
t("parseFive 超长截断到 4000 字仍合格",
  (() => {
    const p = T.parseFive("=== 篇1 ===\n" + "长".repeat(5200));
    return p[0].valid === true && p[0].content.length === T.FIVE_MAX_CHARS
      && p[0].content.length <= 4000;
  })());
t("parseFive 坏分隔/无分隔全 invalid 且不抛",
  (() => {
    let ok = true;
    let p = null;
    try { p = T.parseFive("没有分篇标记的一段正文".repeat(20)); } catch (e) { ok = false; }
    return ok && p && p.length === 5 && p.every(c => c.valid === false && c.error);
  })());
t("parseFive null/数字/对象输入不抛并返回 5 项",
  (() => {
    let ok = true;
    for (const v of [null, undefined, 123, {}, [], ""]) {
      try {
        const p = T.parseFive(v);
        if (!Array.isArray(p) || p.length !== 5 || p.some(c => c.valid !== false)) ok = false;
      } catch (e) { ok = false; }
    }
    return ok;
  })());
t("parseFive 容错分篇标记空格与代码围栏",
  (() => {
    const raw = "```\n=== 篇 1 ===\n标题：甲\n" + body(1)
      + "\n==篇2==\n" + body(2)
      + "\n=== 篇3 ===\n" + body(3)
      + "\n=== 篇4 ===\n" + body(4)
      + "\n=== 篇5 ===\n" + body(5) + "\n```";
    const p = T.parseFive(raw);
    return p[0].valid && p[0].title === "甲"
      && p[1].valid && !p[1].content.includes("```")
      && p[4].valid && !p[4].content.includes("```");
  })());
t("parseFive 无标题时回退生成非空 title",
  (() => {
    const p = T.parseFive("=== 篇1 ===\n" + body(1));
    return p[0].valid && p[0].title.length > 0 && p[0].title.length <= 20;
  })());
t("parseFive 用《标题》首行可提取标题",
  (() => {
    const p = T.parseFive("=== 篇1 ===\n《雨夜》\n" + body(1));
    return p[0].title === "雨夜" && p[0].valid && !p[0].content.includes("《雨夜》");
  })());

/* ---------- 4. validFive ---------- */
t("validFive 只保留 valid 项且不改入参",
  (() => {
    const before = JSON.stringify(pm);
    const v = T.validFive(pm);
    return v.length === 4 && v.every(c => c.valid === true)
      && v.map(c => c.idx).join(",") === "1,2,4,5"
      && JSON.stringify(pm) === before && v !== pm;
  })());
t("validFive 非数组/空输入返回 []",
  T.validFive(null).length === 0 && T.validFive([]).length === 0
  && T.validFive([null, {}, {valid: false}]).length === 0);

/* ---------- 5. buildRefineMessages / parseRefined ---------- */
t("buildRefineMessages 空文本返回 []",
  T.buildRefineMessages("", "要求").length === 0
  && T.buildRefineMessages("   ", "").length === 0);
const rm = T.buildRefineMessages("  给定正文  ", "保留雨夜，只压缩心理描写");
t("buildRefineMessages 返回 system+user，user 为原文",
  rm.length === 2 && rm[0].role === "system" && rm[1].role === "user"
  && rm[1].content === "给定正文");
t("buildRefineMessages 要求只细化单篇并保留核心要素",
  rm[0].content.includes("只细化给定的这一篇")
  && rm[0].content.includes("核心事件")
  && rm[0].content.includes("人物关系")
  && rm[0].content.includes("视角")
  && rm[0].content.includes("人称")
  && rm[0].content.includes("正文格式")
  && rm[0].content.includes("不添加新的主线事实")
  && rm[0].content.includes("只输出细化后的正文")
  && rm[0].content.includes("解释")
  && rm[0].content.includes("提纲")
  && rm[0].content.includes("自检")
  && rm[0].content.includes("分析")
  && rm[0].content.includes("代码围栏"));
t("buildRefineMessages 附带细化要求且超长截断、总指令≤500 字",
  (() => {
    const longNote = "克制".repeat(400) + "请求尾巴";
    const m = T.buildRefineMessages("原文", longNote);
    const sys = m[0].content;
    return rm[0].content.includes("保留雨夜，只压缩心理描写")
      && sys.includes("【细化要求】")
      && sys.length <= 500
      && !sys.includes("请求尾巴");
  })());

t("parseRefined 普通正文原样清理返回",
  T.parseRefined("  新正文\n第二段  ") === "新正文\n第二段");
t("parseRefined 去除代码围栏并保留正文",
  (() => {
    const a = T.parseRefined("```\n雨声停了。\n```");
    const b = T.parseRefined("```text\n雨声停了。\n```");
    return a === "雨声停了。" && b === "雨声停了。";
  })());
t("parseRefined 去除前置说明语并保留正文",
  (() => {
    const a = T.parseRefined("好的，以下是细化后的正文：\n雨声停了。");
    const b = T.parseRefined("细化正文：雨声停了。");
    return a === "雨声停了。" && b === "雨声停了。";
  })());
t("parseRefined 围栏+说明混合时不丢正文",
  (() => {
    const out = T.parseRefined("以下是细化结果：\n```\n她推门而入。\n```");
    return out === "她推门而入。";
  })());
t("parseRefined 失败返回原文不抛",
  (() => {
    let ok = true;
    let out = null;
    try { out = T.parseRefined("```\n```"); } catch (e) { ok = false; }
    return ok && typeof out === "string" && out.includes("```")
      && T.parseRefined("") === ""
      && T.parseRefined(null) === "";
  })());
t("parseRefined 不丢长正文",
  (() => {
    const text = "雨声落在旧窗上，人物在灯下停住脚步。".repeat(20);
    return T.parseRefined(text) === text;
  })());

/* ---------- 6. refineCandidate ---------- */
const baseCands = pf;
const baseSnap = JSON.stringify(baseCands);
const refined = T.refineCandidate(baseCands, 3, "  第3篇细化后的正文  ");
t("refineCandidate 只替换目标篇 content 并标 valid",
  refined[2].content === "第3篇细化后的正文"
  && refined[2].valid === true && refined[2].error === "");
t("refineCandidate 保留目标篇 idx/title 及其他篇",
  refined[2].idx === 3 && refined[2].title === pf[2].title
  && refined[0].content === pf[0].content
  && refined[1].content === pf[1].content
  && refined[3].content === pf[3].content);
t("refineCandidate 不原地改入参且返回新数组",
  JSON.stringify(baseCands) === baseSnap && refined !== baseCands
  && refined[2] !== baseCands[2]);
t("refineCandidate 可把原 invalid 篇细化为 valid",
  (() => {
    const next = T.refineCandidate(pm, 3, body(3));
    return next[2].idx === 3 && next[2].valid === true && next[2].error === ""
      && next[2].content === body(3) && next[0].valid === true;
  })());
t("refineCandidate 目标不存在/空正文不改内容",
  (() => {
    const a = T.refineCandidate(pf, 99, "新");
    const b = T.refineCandidate(pf, 2, "   ");
    return a.length === 5 && a.every((c, i) => c.content === pf[i].content)
      && b[1].content === pf[1].content && JSON.stringify(baseCands) === baseSnap;
  })());
t("refineCandidate null 候选返回 []", T.refineCandidate(null, 1, "新").length === 0);

/* ---------- 7. 旧 API 回归 ---------- */
t("旧 CANDIDATE_COUNT 保持 1,2,3",
  Array.isArray(T.CANDIDATE_COUNT) && T.CANDIDATE_COUNT.join(",") === "1,2,3");
t("normalizeCandidateCount 支持 5 且旧 1/2/3 语义不变",
  T.normalizeCandidateCount(1) === 1
  && T.normalizeCandidateCount(2) === 2
  && T.normalizeCandidateCount(3) === 3
  && T.normalizeCandidateCount(5) === 5
  && T.normalizeCandidateCount("5") === 5
  && T.normalizeCandidateCount(0) === 1
  && T.normalizeCandidateCount(9) === 3);
t("旧 buildMessages 不混入五幕段落与方向块",
  (() => {
    const m = T.buildMessages("需求", "资料", {style: "短句", variant: 2});
    return m.length === 2
      && m[0].content.includes("独立小剧场")
      && m[0].content.includes("换一种展开方式")
      && !m[0].content.includes("五幕一次生成")
      && !m[0].content.includes("【剧情方向】");
  })());
t("旧 makeCandidates/pickCandidate/addPiece 仍可用",
  (() => {
    const cands = T.makeCandidates([{title: "甲", content: "正文甲", prompt: "需求"}], "需求", "t");
    const picked = T.pickCandidate(cands, 1);
    const st = T.addPiece(T.emptyState(), {
      title: picked.title, prompt: picked.prompt, content: picked.content, at: "t"
    });
    return cands.length === 1 && picked.content === "正文甲"
      && st.items.length === 1 && st.items[0].id === "T1";
  })());

console.log(`theater_five: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
