/* 段评扩展到小剧场 / 角色卡五幕开场 / 开场带入聊天 回归（纯 Node）。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const P = require(path.join(ROOT, "www", "rp", "pcomments.js"));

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
global.RP_PCOMMENTS = P;

const T = require(path.join(ROOT, "www", "rp", "theater.js"));
const O = require(path.join(ROOT, "www", "rp", "openings5.js"));
const ac = fs.readFileSync(path.join(ROOT, "www", "js", "app_character.js"), "utf8");
const chatCore = fs.readFileSync(path.join(ROOT, "www", "js", "app_chat_core.js"), "utf8");

function pcData(quote){
  return {items: [{quote: quote || "正文内容足够长", occurrence: 1, heat: 50,
    comments: [{name: "读者甲", text: "这段写得好", likes: 3,
      replies: [{name: "读者乙", text: "同感", likes: 1}]}]}]};
}
function pcBlock(data){
  return "\n\n<!-- <rppc-data>" + JSON.stringify(data || pcData()) + "</rppc-data> -->";
}
function setEnabled(on){
  P.saveCfg({enabled: !!on, density: "normal", theme: "jj", markSize: "md"});
}
const longBody = "这是一段足够长的正文内容，用来通过小剧场与五幕开场的六十字校验门槛，同时包含可供段评锚定的原文，确保字数与锚点都满足要求。" ;
const longBody2 = "另一段足够长的正文内容，用来通过小剧场与五幕开场的六十字校验门槛，同时包含可供段评锚定的原文，确保字数与锚点都满足要求。" ;

/* ---------- 1. 关闭时零变化 ---------- */
setEnabled(false);
t("小剧场 buildMessages 关闭段评不含段评提示", () => {
  const m = T.buildMessages("雨夜重逢", "角色：棱");
  assert.ok(m.length === 2);
  assert.ok(!m[0].content.includes("rppc-data"));
});
t("小剧场 buildFiveMessages 关闭段评不含段评提示", () => {
  const m = T.buildFiveMessages("雨夜重逢", "角色：棱", {direction: "mystery"});
  assert.ok(m.length === 2);
  assert.ok(!m[0].content.includes("rppc-data"));
});
t("开场 buildFiveMessages 关闭段评不含段评提示", () => {
  const m = O.buildFiveMessages({name: "小萌", text: "设定"}, "背景", {});
  assert.ok(m.length === 2);
  assert.ok(!m[0].content.includes("rppc-data"));
});
t("关闭时段评候选处理原样返回且不加 pcomments", () => {
  const r = T.applyCommentsToCandidate({content: "正文" + pcBlock()}, "正文" + pcBlock());
  assert.strictEqual(r.content, "正文" + pcBlock());
  assert.ok(!("pcomments" in r));
});
t("关闭时段评开场候选处理原样返回且不加 pcomments", () => {
  const r = O.applyCommentsToCandidate({text: "正文" + pcBlock()}, "正文" + pcBlock());
  assert.strictEqual(r.text, "正文" + pcBlock());
  assert.ok(!("pcomments" in r));
});

/* ---------- 2. 开启：提示词附加 ---------- */
setEnabled(true);
t("开启后小剧场 buildMessages 追加段评提示", () => {
  const m = T.buildMessages("雨夜重逢", "角色：棱");
  assert.ok(m[0].content.includes("rppc-data"));
  assert.ok(m[1].content === "雨夜重逢");
});
t("开启后小剧场 buildFiveMessages 追加段评提示", () => {
  const m = T.buildFiveMessages("雨夜重逢", "角色：棱");
  assert.ok(m[0].content.includes("rppc-data"));
});
t("开启后开场 buildFiveMessages 追加段评提示", () => {
  const m = O.buildFiveMessages({name: "小萌", text: "设定"}, "背景", {});
  assert.ok(m[0].content.includes("rppc-data"));
});
t("段评提示位于原提示之后", () => {
  const m = T.buildMessages("雨夜重逢", "角色：棱");
  assert.ok(m[0].content.lastIndexOf("rppc-data") > m[0].content.indexOf("【"));
});

/* ---------- 3. 开启：小剧场 applyCommentsToCandidate ---------- */
t("小剧场候选解析并剥离段评块", () => {
  const raw = longBody + pcBlock();
  const r = T.applyCommentsToCandidate({content: raw, idx: 1}, raw);
  assert.strictEqual(r.content, longBody);
  assert.ok(r.pcomments && r.pcomments.items && r.pcomments.items.length === 1);
  assert.strictEqual(r.idx, 1);
});
t("小剧场候选无隐藏块时 pcomments 为 null", () => {
  const r = T.applyCommentsToCandidate({content: longBody}, longBody);
  assert.strictEqual(r.content, longBody);
  assert.strictEqual(r.pcomments, null);
});
t("小剧场候选段评块损坏时容错", () => {
  const raw = longBody + "\n<!-- <rppc-data>{bad</rppc-data> -->";
  const r = T.applyCommentsToCandidate({content: raw}, raw);
  assert.ok(typeof r.content === "string");
  assert.strictEqual(r.pcomments, null);
});
t("小剧场候选 pcomments 超长时丢弃", () => {
  const big = {items: [{quote: "x", comments: [{name: "甲", text: "字".repeat(13000)}]}]};
  const r = T.applyCommentsToCandidate({content: longBody + pcBlock(big)}, longBody + pcBlock(big));
  assert.ok(!r.pcomments || !r.pcomments.items.length);
});
t("小剧场候选不改原对象", () => {
  const src = {content: longBody + pcBlock(), idx: 2};
  const r = T.applyCommentsToCandidate(src, src.content);
  assert.ok(src.content.includes("rppc-data"));
  assert.ok(!("pcomments" in src));
  assert.ok(r.content === longBody);
});

/* ---------- 4. 开启：小剧场五幕与 piece ---------- */
const fiveRaw = [1,2,3,4,5].map(i =>
  "=== 篇" + i + " ===\n标题：第" + i + "篇\n" + (i === 2 ? longBody2 : longBody + "第" + i + "篇") + (i === 2 ? pcBlock() : "")
).join("\n");
const parsed5 = T.parseFive(fiveRaw);
t("小剧场 parseFive 返回 5 篇且全部 valid", () => {
  assert.strictEqual(parsed5.length, 5);
  assert.ok(parsed5.every(x => x.valid));
});
t("小剧场 parseFive 第 2 篇保留并剥离段评", () => {
  assert.ok(parsed5[1].pcomments && parsed5[1].pcomments.items.length === 1);
  assert.ok(!parsed5[1].content.includes("rppc-data"));
  assert.ok(parsed5[1].content.includes("另一段"));
});
t("小剧场 parseFive 其它篇无 pcomments", () => {
  assert.ok(!parsed5[0].pcomments);
  assert.ok(!parsed5[4].pcomments);
});
t("小剧场 pickCandidate 保留 pcomments", () => {
  const p = T.pickCandidate(parsed5, 2);
  assert.ok(p && p.pcomments && p.pcomments.items.length === 1);
});
t("小剧场 pickCandidate 无 pcomments 时不加字段", () => {
  const p = T.pickCandidate(parsed5, 1);
  assert.ok(!p.pcomments);
});
const st0 = T.normalizeState({});
t("小剧场 addPiece 保存 piece.pcomments", () => {
  const st = T.addPiece(st0, {content: longBody, prompt: "需求", pcomments: pcData()});
  assert.strictEqual(st.items.length, 1);
  assert.ok(st.items[0].pcomments && st.items[0].pcomments.items.length === 1);
});
t("小剧场 makePiece 丢弃无 items 的 pcomments", () => {
  const p = T.makePiece({content: longBody, pcomments: {items: []}});
  assert.ok(!p.pcomments);
});
t("小剧场 normalizeState 读回 pcomments", () => {
  const st = T.normalizeState({items: [{id: "T1", content: longBody, pcomments: pcData(), at: ""}]});
  assert.ok(st.items[0].pcomments && st.items[0].pcomments.items.length === 1);
});

/* ---------- 5. 开启：开场 parseFive / addItem / mergeOpenings ---------- */
const openRaw = [1,2,3,4,5].map(i =>
  "=== 开场" + i + " ===\n标题：开场" + i + "\n" + (i === 3 ? longBody2 : longBody + "开场" + i) + (i === 3 ? pcBlock() : "")
).join("\n");
const op5 = O.parseFive(openRaw);
t("开场 parseFive 返回 5 篇且全部 valid", () => {
  assert.strictEqual(op5.length, 5);
  assert.ok(op5.every(x => x.valid));
});
t("开场 parseFive 第 3 篇保留并剥离段评", () => {
  assert.ok(op5[2].pcomments && op5[2].pcomments.items.length === 1);
  assert.ok(!op5[2].text.includes("rppc-data"));
  assert.ok(op5[2].text.includes("另一段"));
});
t("开场 parseFive 其它篇无 pcomments", () => {
  assert.ok(!op5[0].pcomments);
  assert.ok(!op5[4].pcomments);
});
t("开场 applyCommentsToCandidate 解析 text 字段", () => {
  const raw = longBody + pcBlock();
  const r = O.applyCommentsToCandidate({text: raw, idx: 1}, raw);
  assert.strictEqual(r.text, longBody);
  assert.ok(r.pcomments && r.pcomments.items.length === 1);
});
t("开场 addItem 保存 pcomments 且 loadState 读回", () => {
  const st0op = O.normalizeState({});
  const st = O.addItem(st0op, {text: longBody, title: "自创", pcomments: pcData()});
  assert.ok(st.items[0].pcomments && st.items[0].pcomments.items.length === 1);
  const back = O.normalizeState(st);
  assert.ok(back.items[0].pcomments && back.items[0].pcomments.items.length === 1);
});
t("开场 mergeOpenings 合并本地项并保留 pcomments", () => {
  const st = O.normalizeState({items: [{id: 1, text: longBody, label: "自创", pcomments: pcData(), at: ""}]});
  const merged = O.mergeOpenings([{text: "原卡", label: "原卡"}], st);
  assert.strictEqual(merged.length, 2);
  const hit = merged.find(x => x.text === longBody);
  assert.ok(hit && hit.pcomments && hit.pcomments.items.length === 1);
});
t("开场 mergeOpenings 无 pcomments 项不加字段", () => {
  const st = O.normalizeState({items: [{id: 1, text: longBody, label: "自创", at: ""}]});
  const merged = O.mergeOpenings([], st);
  assert.ok(!("pcomments" in merged[0]));
});
t("开场 mergeOpenings 相同正文去重", () => {
  const st = O.normalizeState({items: [{id: 1, text: longBody, label: "自创", pcomments: pcData(), at: ""}]});
  const merged = O.mergeOpenings([{text: longBody, label: "原卡"}], st);
  assert.strictEqual(merged.length, 1);
});

/* ---------- 6. 细化：清掉旧段评 ---------- */
t("小剧场 refineCandidate 清空旧 pcomments", () => {
  const cands = [{idx: 1, content: longBody, valid: true, pcomments: pcData()}];
  const out = T.refineCandidate(cands, 1, longBody);
  assert.ok(out[0].pcomments == null);
});
t("小剧场 refineCandidate 不改其它候选", () => {
  const cands = [{idx: 1, content: longBody, valid: true, pcomments: pcData()},
    {idx: 2, content: longBody2, valid: true, pcomments: pcData()}];
  const out = T.refineCandidate(cands, 1, longBody);
  assert.ok(out[1].pcomments && out[1].pcomments.items.length === 1);
});
t("小剧场 buildRefineMessages 开启时要求不要输出段评块", () => {
  const m = T.buildRefineMessages(longBody, "更克制");
  assert.ok(m[0].content.includes("段评隐藏块"));
});
t("小剧场 buildRefineMessages 关闭时不含段评", () => {
  setEnabled(false);
  try{
    const m = T.buildRefineMessages(longBody, "更克制");
    assert.ok(!m[0].content.includes("段评隐藏块"));
  }finally{ setEnabled(true); }
});
t("开场 refineCandidate 清空旧 pcomments", () => {
  const cands = [{idx: 1, text: longBody, valid: true, pcomments: pcData()}];
  const out = O.refineCandidate(cands, 1, longBody);
  assert.ok(out[0].pcomments == null);
});
t("开场 buildRefineMessages 开启时要求不要输出段评块", () => {
  const m = O.buildRefineMessages(longBody, "更克制");
  assert.ok(m[0].content.includes("段评隐藏块"));
});
t("开场 refineCandidate 缺 idx 时保持原样", () => {
  const cands = [{idx: 1, text: longBody, valid: true, pcomments: pcData()}];
  const out = O.refineCandidate(cands, 9, longBody);
  assert.ok(out[0].pcomments);
});

/* ---------- 7. 静态接线 ---------- */
t("app_character 有 decorateScenePcommentsEl 并复用 RP_PCOMMENTS_UI.decorate", () => {
  assert.ok(ac.includes("function decorateScenePcommentsEl"));
  assert.ok(ac.includes("RP_PCOMMENTS_UI.decorate(el, {content:"));
});
t("小剧场候选正文带 data-theater-pc-idx 挂钩", () => {
  assert.ok(ac.includes("data-theater-pc-idx="));
});
t("小剧场已保存作品带 data-theater-pc-id 挂钩", () => {
  assert.ok(ac.includes("data-theater-pc-id="));
});
t("开场候选带 data-op5-pc-idx 挂钩", () => {
  assert.ok(ac.includes("data-op5-pc-idx="));
});
t("开场本地项带 data-op5-pc-id 挂钩", () => {
  assert.ok(ac.includes("data-op5-pc-id="));
});
t("面板渲染后调用装饰函数", () => {
  assert.ok(ac.includes("theaterDecorateCandPcomments("));
  assert.ok(ac.includes("theaterDecorateListPcomments("));
  assert.ok(ac.includes("openings5DecoratePcomments("));
  assert.ok(ac.includes("openings5DecorateLocalPcomments("));
});
t("开场聊天首条消息携带 pcomments", () => {
  assert.ok(chatCore.includes("_openMsg.pcomments = _ops[_po].pcomments"));
  assert.ok(chatCore.includes("saveHist(k, [_openMsg])"));
});
t("开场采用时把 picked.pcomments 传给 addItem", () => {
  assert.ok(ac.includes("pcomments: picked.pcomments || null"));
});
t("小剧场采用时把 picked.pcomments 传给 addPiece", () => {
  assert.ok(ac.includes("pcomments: picked.pcomments || null"));
});
t("未引入内联 onclick 新入口", () => {
  const idx = ac.indexOf("decorateScenePcommentsEl");
  assert.ok(idx > 0);
  assert.ok(!ac.slice(idx, idx + 5000).includes("onclick="));
});

console.log("pcomments_scenes: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
