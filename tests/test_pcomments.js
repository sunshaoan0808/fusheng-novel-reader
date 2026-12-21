/* RP_PCOMMENTS 纯逻辑回归：配置容错/提示词约束/隐藏块解析剥离/清洗截断/锚点定位/导出。 */
"use strict";
const assert = require("assert");
const path = require("path");

const P = require(path.join(__dirname, "..", "www", "rp", "pcomments.js"));
let pass = 0, fail = 0;
function t(name, fn){
  try{ fn(); pass++; }
  catch(e){ fail++; console.log("FAIL:", name, "-", (e && e.message) || e); }
}

function mkLS(){
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    _m: m
  };
}
const ls = mkLS();
try{ global.localStorage = ls; }catch(e){ Object.defineProperty(global, "localStorage", {value: ls, configurable: true}); }

function block(data){
  return "\n\n<!-- <rppc-data>" + (typeof data === "string" ? data : JSON.stringify(data)) + "</rppc-data> -->";
}
function item(over){
  return Object.assign({
    quote: "这是一段足够长的原文锚点",
    occurrence: 1,
    heat: 42,
    comments: [{
      name: "读者甲", text: "这段写得好", likes: 3, downvotes: 1,
      replies: [{name: "读者乙", text: "同感", likes: 2}]
    }]
  }, over || {});
}

/* ---------- 1. 配置 ---------- */
t("默认配置关闭且四项为默认值", () => {
  const c = P.normalizeCfg(null);
  assert.strictEqual(c.enabled, false);
  assert.strictEqual(c.density, "normal");
  assert.strictEqual(c.theme, "jj");
  assert.strictEqual(c.markSize, "md");
});
t("缺省 localStorage 时 loadCfg 回落默认不抛", () => {
  const old = global.localStorage;
  try{
    delete global.localStorage;
    const c = P.loadCfg();
    assert.deepStrictEqual(c, {enabled: false, density: "normal", theme: "jj", markSize: "md"});
  }finally{ global.localStorage = old; }
});
t("坏 JSON 回落默认", () => {
  ls._m[P.CFG_KEY] = "{bad json";
  const c = P.loadCfg();
  assert.strictEqual(c.enabled, false);
  assert.strictEqual(c.theme, "jj");
});
t("未知/错误值回落默认（enabled 只认 true）", () => {
  const c = P.normalizeCfg({enabled: "true", density: "x", theme: "neon", markSize: "xxl"});
  assert.strictEqual(c.enabled, false);
  assert.strictEqual(c.density, "normal");
  assert.strictEqual(c.theme, "jj");
  assert.strictEqual(c.markSize, "md");
});
t("normalizeCfg 接受 JSON 字符串并忽略未知字段", () => {
  const c = P.normalizeCfg('{"enabled":true,"density":"dense","theme":"night","markSize":"lg","extra":1}');
  assert.deepStrictEqual(c, {enabled: true, density: "dense", theme: "night", markSize: "lg"});
});
t("saveCfg 落盘到 nd_rp_pcomments_cfg_v1 并可 loadCfg 读回", () => {
  const saved = P.saveCfg({enabled: true, density: "sparse", theme: "blue", markSize: "sm"});
  assert.strictEqual(saved.enabled, true);
  assert.ok(ls._m[P.CFG_KEY] && ls._m[P.CFG_KEY].indexOf('"enabled":true') >= 0);
  const back = P.loadCfg();
  assert.deepStrictEqual(back, saved);
});
t("saveCfg 容错坏值后仍返回合法配置", () => {
  const c = P.saveCfg({enabled: true, density: "bad", theme: "bad", markSize: "bad"});
  assert.strictEqual(c.density, "normal");
  assert.strictEqual(c.theme, "jj");
  assert.strictEqual(c.markSize, "md");
});

/* ---------- 2. 提示词 ---------- */
t("buildPrompt 长度 ≤ 900 字", () => {
  ls._m[P.CFG_KEY] = JSON.stringify({enabled: true, density: "normal", theme: "jj", markSize: "md"});
  const s = P.buildPrompt();
  assert.ok(typeof s === "string" && s.length > 100 && s.length <= 900, "长度 " + s.length);
});
t("buildPrompt 说明末尾恰好一个隐藏块格式", () => {
  const s = P.buildPrompt();
  assert.ok(s.indexOf("<!-- <rppc-data>") >= 0);
  assert.ok(s.indexOf("</rppc-data> -->") >= 0);
  assert.ok(s.indexOf("末尾") >= 0 || s.indexOf("结束之后") >= 0);
  assert.ok(s.indexOf("恰好一个") >= 0);
});
t("buildPrompt 含完整 JSON schema 字段", () => {
  const s = P.buildPrompt();
  ["items", "quote", "occurrence", "heat", "comments", "name", "text", "likes", "downvotes", "replies"].forEach(k => {
    assert.ok(s.indexOf('"' + k + '"') >= 0, "缺 " + k);
  });
});
t("buildPrompt 含 quote/occurrence/数量/防剧透/输出边界约束", () => {
  const s = P.buildPrompt();
  assert.ok(/12[~\-–]40/.test(s));
  assert.ok(/不改字|不省略号/.test(s));
  assert.ok(/不跨段/.test(s));
  assert.ok(/occurrence/.test(s) && /第几次出现/.test(s));
  assert.ok(/2[~\-–]5/.test(s) && /0[~\-–]7/.test(s));
  assert.ok(/读到该自然段末尾/.test(s));
  assert.ok(/剧透/.test(s));
  assert.ok(/读者口吻/.test(s));
  assert.ok(/不评价模型/.test(s));
  assert.ok(/HTML/.test(s) && /链接/.test(s) && /脚本/.test(s));
  assert.ok(/items 可为空/.test(s));
});
t("buildPrompt 按密度给出 2–4 / 3–6 / 5–8 数量", () => {
  ["sparse", "normal", "dense"].forEach((den, i) => {
    ls._m[P.CFG_KEY] = JSON.stringify({enabled: true, density: den, theme: "jj", markSize: "md"});
    const s = P.buildPrompt();
    assert.ok(s.indexOf(P.DENSITY[den][0] + "~" + P.DENSITY[den][1]) >= 0, den);
    assert.ok(s.length <= 900);
  });
});
t("DENSITY/THEMES/MARK_SIZES 枚举齐全", () => {
  assert.deepStrictEqual(P.DENSITIES, ["sparse", "normal", "dense"]);
  assert.deepStrictEqual(P.THEMES, ["jj", "auto", "blue", "pink", "green", "day", "night", "glass"]);
  assert.deepStrictEqual(P.MARK_SIZES, ["sm", "md", "lg"]);
});

/* ---------- 3. parse ---------- */
t("parse 正常读取完整隐藏块", () => {
  const raw = "正文第一段。\n\n正文第二段很长的原文锚点。" + block({items: [item()]});
  const r = P.parse(raw);
  assert.strictEqual(r.found, true);
  assert.strictEqual(r.error, "");
  assert.strictEqual(r.data.items.length, 1);
  assert.strictEqual(r.data.items[0].quote, item().quote);
  assert.strictEqual(r.data.items[0].comments[0].text, "这段写得好");
  assert.strictEqual(r.data.items[0].comments[0].replies[0].text, "同感");
});
t("parse 支持标签前后空白与多个块取最后一个", () => {
  const a = "正文A" + block({items: [item({quote: "第一块的锚点文字"})]});
  const b = "正文B\n<!--\n  <rppc-data>" + JSON.stringify({items: [item({quote: "最后一块的锚点文字"})]}) +
    "</rppc-data>  \n-->";
  const r = P.parse(a + "\n" + b);
  assert.strictEqual(r.found, true);
  assert.strictEqual(r.data.items[0].quote, "最后一块的锚点文字");
});
t("parse 未闭合块返回 found=false/data=null 不抛", () => {
  const r = P.parse("正文\n<!-- <rppc-data>{\"items\":[]}");
  assert.strictEqual(r.found, false);
  assert.strictEqual(r.data, null);
});
t("parse 坏 JSON 返回 found=true/data=null/error", () => {
  const r = P.parse("正文" + block("{not json"));
  assert.strictEqual(r.found, true);
  assert.strictEqual(r.data, null);
  assert.ok(r.error);
});
t("parse 顶层非对象/items 非数组判无效", () => {
  assert.strictEqual(P.parse(block("[]")).data, null);
  assert.strictEqual(P.parse(block('"str"')).data, null);
  assert.strictEqual(P.parse(block({items: "no"})).data, null);
  assert.strictEqual(P.parse(block({foo: 1})).data, null);
});
t("parse 非字符串输入不抛", () => {
  [null, undefined, 123, {}, []].forEach(v => {
    const r = P.parse(v);
    assert.strictEqual(r.data, null);
    assert.strictEqual(r.found, false);
  });
});
t("parse 空 items 仍是合法 data", () => {
  const r = P.parse("正文" + block({items: []}));
  assert.strictEqual(r.found, true);
  assert.strictEqual(r.error, "");
  assert.deepStrictEqual(r.data, {items: []});
});
t("parse 丢弃未知字段，只保留 schema 字段", () => {
  const raw = block({items: [item({foo: "x", comments: [{name: "甲", text: "好", likes: 1, downvotes: 2, extra: 9, replies: [{name: "乙", text: "嗯", likes: 1, zzz: 1}]}]})], extra: 1});
  const r = P.parse(raw);
  assert.strictEqual(r.data.items[0].foo, undefined);
  assert.strictEqual(r.data.items[0].comments[0].extra, undefined);
  assert.strictEqual(r.data.items[0].comments[0].replies[0].zzz, undefined);
  assert.deepStrictEqual(Object.keys(r.data.items[0]).sort(), ["comments", "heat", "occurrence", "quote"]);
});
t("parse 清掉控制字符", () => {
  const it = item({quote: "原文\u0000锚点\u0007文字", comments: [{name: "读\u0001者", text: "评\u0002论", likes: 0, downvotes: 0, replies: []}]});
  const r = P.parse(block({items: [it]}));
  const s = JSON.stringify(r.data);
  assert.ok(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s));
  assert.ok(r.data.items[0].quote.indexOf("\u0000") < 0);
});
t("parse 超长字段截断：quote80/name24/text180/replyText120", () => {
  const longQuote = "甲".repeat(100);
  const it = {
    quote: longQuote, occurrence: 1, heat: 10,
    comments: [{name: "名".repeat(40), text: "字".repeat(240), likes: 0, downvotes: 0,
      replies: [{name: "回".repeat(40), text: "答".repeat(200), likes: 1}]}]
  };
  const r = P.parse(block({items: [it]}));
  const x = r.data.items[0];
  assert.strictEqual(x.quote.length, 80);
  assert.strictEqual(x.comments[0].name.length, 24);
  assert.strictEqual(x.comments[0].text.length, 180);
  assert.strictEqual(x.comments[0].replies[0].name.length, 24);
  assert.strictEqual(x.comments[0].replies[0].text.length, 120);
});
t("parse 超限钳制：items≤8/comments≤6/replies≤8/occurrence/heat", () => {
  const manyReplies = [];
  for(let i = 0; i < 12; i++) manyReplies.push({name: "r" + i, text: "回复" + i, likes: i});
  const manyComments = [];
  for(let i = 0; i < 10; i++) manyComments.push({name: "c" + i, text: "评论" + i, likes: 0, downvotes: 0, replies: manyReplies.slice()});
  const items = [];
  for(let i = 0; i < 12; i++) items.push({quote: "锚点文字第" + i + "段足够长", occurrence: 99, heat: 999, comments: manyComments.slice()});
  const r = P.parse(block({items}));
  assert.ok(r.data.items.length <= 8 && r.data.items.length > 0);
  assert.strictEqual(r.data.items[0].occurrence, 20);
  assert.strictEqual(r.data.items[0].heat, 100);
  assert.strictEqual(r.data.items[0].comments.length, 6);
  assert.strictEqual(r.data.items[0].comments[0].replies.length, 8);
  const low = P.parse(block({items: [item({occurrence: -3, heat: -9})]}));
  assert.strictEqual(low.data.items[0].occurrence, 1);
  assert.strictEqual(low.data.items[0].heat, 0);
});
t("parse 拒绝 __proto__/constructor/prototype 键", () => {
  const raw = '<!-- <rppc-data>{"items":[{"quote":"足够长的锚点文字","__proto__":{"polluted":true}}]}</rppc-data> -->';
  const r = P.parse(raw);
  assert.strictEqual(r.data, null);
  assert.strictEqual(r.error, "invalid-data");
  assert.strictEqual(({}).polluted, undefined);
  assert.strictEqual(P.parse('<!-- <rppc-data>{"items":[{"quote":"足够长的锚点文字","constructor":1}]}</rppc-data> -->').data, null);
  assert.strictEqual(P.parse('<!-- <rppc-data>{"items":[{"quote":"足够长的锚点文字","prototype":1}]}</rppc-data> -->').data, null);
});
t("parse 总序列化 ≤12000", () => {
  const items = [];
  for(let i = 0; i < 8; i++){
    const cs = [];
    for(let c = 0; c < 6; c++){
      const rs = [];
      for(let r = 0; r < 8; r++) rs.push({name: "回".repeat(24), text: "答".repeat(120), likes: 999});
      cs.push({name: "评".repeat(24), text: "论".repeat(180), likes: 1, downvotes: 1, replies: rs});
    }
    items.push({quote: "锚".repeat(80), occurrence: 1, heat: 50, comments: cs});
  }
  const r = P.parse(block({items}));
  assert.ok(r.data && r.data.items.length > 0);
  assert.ok(JSON.stringify(r.data).length <= 12000);
});
t("parse 丢弃缺 quote/过短 quote/空 text 评论", () => {
  const r = P.parse(block({items: [
    {quote: "abc", comments: [{name: "a", text: "x"}]},
    {quote: "足够长的锚点文字", comments: [{name: "a", text: ""}, {name: "b", text: "有效"}]}
  ]}));
  assert.strictEqual(r.data.items.length, 1);
  assert.strictEqual(r.data.items[0].quote, "足够长的锚点文字");
  assert.strictEqual(r.data.items[0].comments.length, 1);
});

/* ---------- 4. normalizeData ---------- */
t("normalizeData 不修改原对象（冻结输入也可）", () => {
  const src = {items: [item({quote: "原文锚点足够长"})]};
  const snap = JSON.stringify(src);
  function deepFreeze(o){
    if(o && typeof o === "object"){
      Object.keys(o).forEach(k => deepFreeze(o[k]));
      Object.freeze(o);
    }
    return o;
  }
  deepFreeze(src);
  const out = P.normalizeData(src);
  assert.ok(out && out.items.length === 1);
  assert.strictEqual(JSON.stringify(src), snap);
  assert.notStrictEqual(out, src);
  assert.notStrictEqual(out.items[0], src.items[0]);
});
t("normalizeData 非法输入返回 null 不抛", () => {
  [null, undefined, 1, "bad", [], {items: null}, {items: {}}].forEach(v => {
    assert.strictEqual(P.normalizeData(v), null);
  });
});
t("normalizeData 拒绝三类危险键且不接受数组项", () => {
  assert.strictEqual(P.normalizeData({items: [{quote: "足够长的锚点文字", constructor: 1}]}), null);
  assert.strictEqual(P.normalizeData({items: [{quote: "足够长的锚点文字", prototype: 1}]}), null);
  const parsed = JSON.parse('{"items":[{"quote":"足够长的锚点文字","__proto__":{"x":1}}]}');
  assert.strictEqual(P.normalizeData(parsed), null);
  const r = P.normalizeData({items: ["notobj", {quote: "足够长的锚点文字", comments: []}]});
  assert.strictEqual(r.items.length, 1);
});

/* ---------- 5. strip ---------- */
t("strip 完整删除隐藏块及块前多余空行/尾随换行", () => {
  const raw = "第一段。\n\n第二段。\n\n<!-- <rppc-data>" + JSON.stringify({items: [item()]}) + "</rppc-data> -->\n";
  const r = P.strip(raw);
  assert.strictEqual(r.changed, true);
  assert.strictEqual(r.text, "第一段。\n\n第二段。");
});
t("strip 删除行内完整块", () => {
  const raw = "前文<!-- <rppc-data>{\"items\":[]}</rppc-data> -->后文";
  const r = P.strip(raw);
  assert.strictEqual(r.changed, true);
  assert.strictEqual(r.text, "前文后文");
});
t("strip 未闭合块不改正文", () => {
  const raw = "正文\n<!-- <rppc-data>{\"items\":[]}";
  const r = P.strip(raw);
  assert.strictEqual(r.changed, false);
  assert.strictEqual(r.text, raw);
});
t("strip 坏 JSON 块不改正文", () => {
  const raw = "正文" + block("{bad");
  const r = P.strip(raw);
  assert.strictEqual(r.changed, false);
  assert.strictEqual(r.text, raw);
});
t("strip 顶层无效块不改正文", () => {
  const raw = "正文" + block({items: "bad"});
  const r = P.strip(raw);
  assert.strictEqual(r.changed, false);
  assert.strictEqual(r.text, raw);
});
t("strip 普通正文原样返回", () => {
  const raw = "这是一段没有隐藏块的普通正文。\n第二行。";
  const r = P.strip(raw);
  assert.strictEqual(r.changed, false);
  assert.strictEqual(r.text, raw);
  assert.strictEqual(P.strip(null).changed, false);
});
t("strip 空 items 的合法块也剥离", () => {
  const raw = "正文\n\n<!-- <rppc-data>{\"items\":[]}</rppc-data> -->";
  const r = P.strip(raw);
  assert.strictEqual(r.changed, true);
  assert.strictEqual(r.text, "正文");
});

/* ---------- 6. anchor ---------- */
t("anchor 单次命中返回 ok/start/end/para", () => {
  const text = "第一段开头。\n第二段有一句重复的台词。\n\n第三段也有一句重复的台词。";
  const r = P.anchor([{quote: "重复的台词", occurrence: 1}], text);
  const it = r.items[0];
  assert.strictEqual(it.ok, true);
  assert.strictEqual(it.start, text.indexOf("重复的台词"));
  assert.strictEqual(it.end, it.start + "重复的台词".length);
  assert.strictEqual(it.para, 1);
});
t("anchor 重复 quote 按 occurrence 定位第二次与空行分段下标", () => {
  const text = "第一段开头。\n第二段有一句重复的台词。\n\n第三段也有一句重复的台词。";
  const r = P.anchor([{quote: "重复的台词", occurrence: 2}], text);
  const it = r.items[0];
  assert.strictEqual(it.ok, true);
  assert.strictEqual(it.start, text.lastIndexOf("重复的台词"));
  assert.strictEqual(it.para, 2);
});
t("anchor 找不到/occurrence 越界返回 ok=false", () => {
  const text = "第一段。\n第二段。";
  assert.strictEqual(P.anchor([{quote: "不存在", occurrence: 1}], text).items[0].ok, false);
  assert.strictEqual(P.anchor([{quote: "第一段", occurrence: 2}], text).items[0].ok, false);
  assert.strictEqual(P.anchor([{quote: "第一段", occurrence: 99}], text).items[0].ok, false);
});
t("anchor 默认 occurrence=1 且多 items 混合返回", () => {
  const text = "重复句子。\n重复句子。";
  const r = P.anchor([{quote: "重复句子"}, {quote: "无此句"}, {quote: "重复句子", occurrence: 2}], text);
  assert.strictEqual(r.items.length, 3);
  assert.strictEqual(r.items[0].ok, true);
  assert.strictEqual(r.items[0].start, 0);
  assert.strictEqual(r.items[1].ok, false);
  assert.strictEqual(r.items[2].ok, true);
  assert.strictEqual(r.items[2].start, 6);
});
t("anchor 不修改输入 item 且不改写 quote", () => {
  const src = [{quote: "第一段", occurrence: 1}];
  const snap = JSON.stringify(src);
  const r = P.anchor(src, "第一段。\n第二段。");
  assert.strictEqual(JSON.stringify(src), snap);
  assert.strictEqual(r.items[0].quote, "第一段");
});
t("anchor 非法输入不抛", () => {
  assert.strictEqual(P.anchor(null, "x").items.length, 0);
  assert.strictEqual(P.anchor([null, 1, {quote: ""}], "x").items.every(x => x.ok === false), true);
});

/* ---------- 7. summary / labels / exports ---------- */
t("summary 统计 items/主评/楼中楼/赞/踩", () => {
  const d = P.normalizeData({items: [item()]});
  const s = P.summary(d);
  assert.strictEqual(s.items, 1);
  assert.strictEqual(s.comments, 1);
  assert.strictEqual(s.replies, 1);
  assert.strictEqual(s.likes, 5);
  assert.strictEqual(s.downvotes, 1);
  assert.strictEqual(s.total, 2);
});
t("summary 空/非法数据返回零值", () => {
  assert.deepStrictEqual(P.summary(null), {items: 0, comments: 0, replies: 0, likes: 0, downvotes: 0, total: 0});
  assert.strictEqual(P.summary({items: []}).total, 0);
});
t("configLabels 返回中文选项标签", () => {
  const l = P.configLabels();
  assert.strictEqual(l.density.sparse, "稀疏（2–4 段）");
  assert.strictEqual(l.theme.jj, "晋江");
  assert.strictEqual(l.themes.night, "夜间");
  assert.strictEqual(l.densities.dense, "密集（5–8 段）");
  assert.strictEqual(l.markSize.lg, "大");
  assert.strictEqual(l.markSizes.sm, "小");
});
t("模块导出全部 API", () => {
  ["loadCfg", "saveCfg", "normalizeCfg", "buildPrompt", "parse", "strip", "normalizeData",
   "anchor", "configLabels", "summary"].forEach(k => assert.strictEqual(typeof P[k], "function", k));
  assert.strictEqual(P.CFG_KEY, "nd_rp_pcomments_cfg_v1");
  assert.strictEqual(typeof globalThis.RP_PCOMMENTS, "object");
});

console.log(`pcomments: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
