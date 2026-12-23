/* RP_THEATER_FACE「小剧场交互面」纯函数回归（纯 Node，无依赖、无网络）。
 * 覆盖：UMD/globalThis 导出、validate 白名单/类型/上限/嵌套/proto 键/不抛、
 * parseFace 多块取最后/未闭合/坏 JSON/脚本文本、stripFace 完整/非法/正文不动、
 * buildFacePrompt 关键词与长度、normalizeFace 不改原、initialState/applyAction 纯函数、
 * 状态存储 key/load/save/clear 容错。 */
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

const F = require(path.join(__dirname, "..", "www", "rp", "theater_face.js"));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function baseFace() {
  return {
    version: 1,
    title: "雨夜交互面",
    blocks: [
      {type: "text", text: "第一段文字"},
      {type: "tabs", tabs: [
        {label: "甲页", blocks: [
          {type: "text", text: "甲页正文"},
          {type: "reveal", label: "线索", text: "甲页隐藏线索"},
          {type: "choice", options: [
            {label: "向左", text: "左边结果"},
            {label: "向右", text: "右边结果"}
          ]}
        ]},
        {label: "乙页", blocks: [{type: "text", text: "乙页正文"}]}
      ]},
      {type: "reveal", label: "顶部展开", text: "顶部隐藏"},
      {type: "choice", options: [{label: "A", text: "A 文本"}, {label: "B", text: "B 文本"}]}
    ]
  };
}
const valid = baseFace();
const validSnap = JSON.stringify(valid);
const wrap = (json) => "<!-- <fsstage-data>" + json + "</fsstage-data> -->";

/* ---------- 1. 导出 ---------- */
t("factory 导出全部 API 并挂 globalThis.RP_THEATER_FACE",
  typeof F.validateFace === "function"
  && typeof F.normalizeFace === "function"
  && typeof F.parseFace === "function"
  && typeof F.stripFace === "function"
  && typeof F.buildFacePrompt === "function"
  && typeof F.initialState === "function"
  && typeof F.applyAction === "function"
  && typeof F.serializeFace === "function"
  && typeof F.faceSummary === "function"
  && typeof F.faceStateKey === "function"
  && typeof F.loadFaceState === "function"
  && typeof F.saveFaceState === "function"
  && typeof F.clearFaceState === "function"
  && globalThis.RP_THEATER_FACE === F);
t("导出上限常量", F.MAX_TITLE === 80 && F.MAX_BLOCKS === 12 && F.MAX_TABS === 4
  && F.MAX_TAB_BLOCKS === 6 && F.MAX_TEXT === 1200 && F.MAX_LABEL === 40
  && F.MAX_OPTIONS === 6 && F.MAX_SERIALIZED === 12000);

/* ---------- 2. validateFace ---------- */
t("validateFace 合法 face 返回 ok", eq(F.validateFace(valid), {ok: true, errors: []}));
t("validateFace 空 blocks 合法", F.validateFace({version: 1, title: "", blocks: []}).ok === true);
t("validateFace 非对象/数组/null 不抛并失败",
  F.validateFace(null).ok === false
  && F.validateFace("x").ok === false
  && F.validateFace([]).ok === false);
t("validateFace version 非 1 失败", F.validateFace({version: 2, title: "", blocks: []}).ok === false);
t("validateFace 未知 type 失败",
  F.validateFace({version: 1, title: "", blocks: [{type: "html", text: "x"}]}).ok === false);
t("validateFace 顶层未知字段失败",
  F.validateFace({version: 1, title: "", blocks: [], css: "x"}).ok === false);
t("validateFace 块内未知字段失败",
  F.validateFace({version: 1, title: "", blocks: [{type: "text", text: "x", url: "http://x"}]}).ok === false);
t("validateFace title 80 字以内合法、81 字失败",
  F.validateFace({version: 1, title: "标".repeat(80), blocks: []}).ok === true
  && F.validateFace({version: 1, title: "标".repeat(81), blocks: []}).ok === false);
t("validateFace 顶层 blocks 最多 12",
  F.validateFace({version: 1, title: "", blocks: Array.from({length: 12}, (_, i) => ({type: "text", text: "t" + i}))}).ok === true
  && F.validateFace({version: 1, title: "", blocks: Array.from({length: 13}, (_, i) => ({type: "text", text: "t" + i}))}).ok === false);
t("validateFace tabs 最多 4 个",
  (() => {
    const mk = (n) => ({version: 1, title: "", blocks: [{type: "tabs", tabs: Array.from({length: n}, (_, i) => ({label: "L" + i, blocks: []}))}]});
    return F.validateFace(mk(4)).ok === true && F.validateFace(mk(5)).ok === false;
  })());
t("validateFace tabs 内 blocks 最多 6 块",
  (() => {
    const mk = (n) => ({version: 1, title: "", blocks: [{type: "tabs", tabs: [{label: "L", blocks: Array.from({length: n}, (_, i) => ({type: "text", text: "t" + i}))}]}]});
    return F.validateFace(mk(6)).ok === true && F.validateFace(mk(7)).ok === false;
  })());
t("validateFace 禁止 tabs 嵌套 tabs",
  F.validateFace({version: 1, title: "", blocks: [{type: "tabs", tabs: [{label: "外", blocks: [
    {type: "tabs", tabs: [{label: "内", blocks: []}]}
  ]}]}]}).ok === false);
t("validateFace text ≤1200",
  F.validateFace({version: 1, title: "", blocks: [{type: "text", text: "字".repeat(1200)}]}).ok === true
  && F.validateFace({version: 1, title: "", blocks: [{type: "text", text: "字".repeat(1201)}]}).ok === false);
t("validateFace label ≤40（reveal/tab/option）",
  (() => {
    const okL = "标".repeat(40), badL = "标".repeat(41);
    const okF = {version: 1, title: "", blocks: [
      {type: "reveal", label: okL, text: "x"},
      {type: "tabs", tabs: [{label: okL, blocks: []}]},
      {type: "choice", options: [{label: okL, text: "x"}]}
    ]};
    const bad1 = {version: 1, title: "", blocks: [{type: "reveal", label: badL, text: "x"}]};
    const bad2 = {version: 1, title: "", blocks: [{type: "tabs", tabs: [{label: badL, blocks: []}]}]};
    const bad3 = {version: 1, title: "", blocks: [{type: "choice", options: [{label: badL, text: "x"}]}]};
    return F.validateFace(okF).ok === true
      && F.validateFace(bad1).ok === false
      && F.validateFace(bad2).ok === false
      && F.validateFace(bad3).ok === false;
  })());
t("validateFace options ≤6",
  (() => {
    const mk = (n) => ({version: 1, title: "", blocks: [{type: "choice", options: Array.from({length: n}, (_, i) => ({label: "O" + i, text: "t" + i}))}]});
    return F.validateFace(mk(6)).ok === true && F.validateFace(mk(7)).ok === false;
  })());
t("validateFace 总序列化 ≤12000",
  (() => {
    const big = {version: 1, title: "", blocks: Array.from({length: 12}, () => ({type: "text", text: "长".repeat(1100)}))};
    return JSON.stringify(big).length > 12000 && F.validateFace(big).ok === false;
  })());
t("validateFace 拒绝 __proto__ 键（JSON.parse 输入）",
  (() => {
    const o = JSON.parse('{"version":1,"title":"","blocks":[],"__proto__":{"polluted":true}}');
    const v = F.validateFace(o);
    return v.ok === false && v.errors.some(e => e.includes("__proto__"));
  })());
t("validateFace 拒绝 constructor / prototype 键",
  (() => {
    const a = {version: 1, title: "", blocks: [], constructor: {x: 1}};
    const b = {version: 1, title: "", blocks: [{type: "text", text: "x", prototype: {y: 1}}]};
    return F.validateFace(a).ok === false && F.validateFace(b).ok === false;
  })());
t("validateFace 深度嵌套未知对象被拒且不抛",
  (() => {
    let deep = {x: 1};
    for (let i = 0; i < 30; i++) deep = {x: deep};
    let res = null, threw = false;
    try { res = F.validateFace({version: 1, title: "", blocks: [], deep}); }
    catch (e) { threw = true; }
    return !threw && res && res.ok === false;
  })());
t("validateFace 允许 <script> 作为纯文本字符串",
  F.validateFace({version: 1, title: "<script>x</script>", blocks: [{type: "text", text: "<script>alert(1)</script>"}]}).ok === true);

/* ---------- 3. parseFace ---------- */
t("parseFace 正常解析并返回归一化 face",
  (() => {
    const r = F.parseFace("正文\n\n" + wrap(JSON.stringify(valid)) + "\n");
    return r.found === true && r.error === "" && !!r.face && r.face.title === "雨夜交互面"
      && r.face.blocks.length === 4;
  })());
t("parseFace 多块取最后一个",
  (() => {
    const f1 = {version: 1, title: "第一个", blocks: [{type: "text", text: "一"}]};
    const f2 = {version: 1, title: "第二个", blocks: [{type: "text", text: "二"}]};
    const r = F.parseFace(wrap(JSON.stringify(f1)) + "\n \n" + wrap(JSON.stringify(f2)));
    return r.found === true && r.face && r.face.title === "第二个"
      && r.face.blocks[0].text === "二";
  })());
t("parseFace 未闭合/不完整块 found=false 且不抛",
  (() => {
    const a = F.parseFace("正文 <!-- <fsstage-data>{\"version\":1");
    const b = F.parseFace("<!-- <fsstage-data>{\"version\":1,\"blocks\":[]} 没有闭合 -->");
    return a.found === false && a.face === null && a.error === ""
      && b.found === false && b.face === null;
  })());
t("parseFace 坏 JSON found=true、face=null、error 非空",
  (() => {
    const r = F.parseFace(wrap("{not json"));
    return r.found === true && r.face === null && typeof r.error === "string" && r.error.length > 0;
  })());
t("parseFace 非法 schema found=true、face=null、error 非空",
  (() => {
    const r = F.parseFace(wrap(JSON.stringify({version: 1, title: "", blocks: [{type: "bad"}]})));
    return r.found === true && r.face === null && r.error.length > 0;
  })());
t("parseFace 脚本字符串作为纯文本保留而非执行",
  (() => {
    const f = {version: 1, title: "脚本", blocks: [{type: "text", text: "<script>alert(1)</script>"}]};
    const r = F.parseFace(wrap(JSON.stringify(f)));
    return r.found === true && r.face && r.face.blocks[0].text === "<script>alert(1)</script>";
  })());
t("parseFace 非字符串/null 输入不抛", (() => {
  const a = F.parseFace(null), b = F.parseFace(undefined), c = F.parseFace(123);
  return a.found === false && b.found === false && c.found === false;
})());

/* ---------- 4. stripFace ---------- */
t("stripFace 移除完整合法块并保留正文",
  (() => {
    const block = wrap(JSON.stringify(valid));
    const r = F.stripFace("正文段落\n\n" + block + "\n");
    return r.changed === true && r.text === "正文段落";
  })());
t("stripFace 行内块只去块体、正文前后原样保留",
  (() => {
    const r = F.stripFace("前文" + wrap(JSON.stringify(valid)) + "后文");
    return r.changed === true && r.text === "前文后文";
  })());
t("stripFace 夹在两段之间保留分隔",
  (() => {
    const r = F.stripFace("A\n\n" + wrap(JSON.stringify(valid)) + "\n\nB");
    return r.changed === true && r.text === "A\n\nB";
  })());
t("stripFace 普通正文无块不变",
  (() => {
    const raw = "只是普通正文\n第二行";
    const r = F.stripFace(raw);
    return r.changed === false && r.text === raw;
  })());
t("stripFace 非法 JSON 块不删",
  (() => {
    const raw = "正文\n" + wrap("{bad json") + "\n尾";
    const r = F.stripFace(raw);
    return r.changed === false && r.text === raw;
  })());
t("stripFace 未闭合块不删",
  (() => {
    const raw = "正文\n<!-- <fsstage-data>{\"version\":1,\"title\":\"\",\"blocks\":[]}";
    const r = F.stripFace(raw);
    return r.changed === false && r.text === raw;
  })());
t("stripFace 多个块只删合法完整块，非法块留正文",
  (() => {
    const good = wrap(JSON.stringify(valid));
    const bad = wrap('{"version":1,"bad":1}');
    const r = F.stripFace("前\n" + good + "\n后\n" + bad);
    return r.changed === true && r.text.startsWith("前\n后")
      && r.text.includes(bad) && !r.text.includes(good);
  })());

/* ---------- 5. buildFacePrompt ---------- */
const prompt = F.buildFacePrompt();
t("buildFacePrompt 为中文短提示且 ≤500 字", typeof prompt === "string"
  && prompt.length > 0 && prompt.length <= 500
  && /[\u4e00-\u9fff]/.test(prompt));
t("buildFacePrompt 含隐藏块/恰好一个/正文后/fsstage-data 关键词",
  prompt.includes("隐藏块") && prompt.includes("恰好一个")
  && prompt.includes("正文结束") && prompt.includes("fsstage-data") && prompt.includes("JSON"));
t("buildFacePrompt 说明四类块且含禁止项",
  ["text", "tabs", "reveal", "choice"].every(k => prompt.includes(k))
  && prompt.includes("不可嵌套 tabs") && prompt.includes("没有合适交互可不写块")
  && prompt.includes("HTML/CSS/JS") && prompt.includes("链接")
  && prompt.includes("只作展示") && prompt.includes("不得混入正文"));

/* ---------- 6. normalizeFace / serialize / summary ---------- */
t("normalizeFace 安全克隆白名单字段且不改原对象",
  (() => {
    const src = {
      version: 9,
      title: "  标题\u0007 ",
      extra: "drop",
      blocks: [
        {type: "text", text: "文\u0001字", url: "http://evil", onclick: "x"},
        {type: "html", text: "drop"},
        {type: "tabs", tabs: [{label: "页", blocks: [
          {type: "text", text: "内"},
          {type: "tabs", tabs: []}
        ], extra: 1}]}
      ]
    };
    const before = JSON.stringify(src);
    const out = F.normalizeFace(src);
    return JSON.stringify(src) === before
      && out.version === 1
      && out.title === "  标题 "
      && out.blocks.length === 2
      && out.blocks[0].text === "文字"
      && !Object.prototype.hasOwnProperty.call(out.blocks[0], "url")
      && !Object.prototype.hasOwnProperty.call(out, "extra")
      && out.blocks[1].tabs[0].blocks.length === 1
      && out.blocks[1].tabs[0].blocks[0].text === "内";
  })());
t("normalizeFace 控制字符清理且不保留危险键",
  (() => {
    const src = JSON.parse('{"version":1,"title":"a\\u0007b","blocks":[{"type":"text","text":"x\\u0000y","__proto__":{"z":1}}]}');
    const out = F.normalizeFace(src);
    return out.title === "ab" && out.blocks[0].text === "xy"
      && !Object.prototype.hasOwnProperty.call(out.blocks[0], "__proto__");
  })());
t("normalizeFace 非对象回落空 face", (() => {
  const a = F.normalizeFace(null), b = F.normalizeFace("x"), c = F.normalizeFace([]);
  return eq(a, {version: 1, title: "", blocks: []}) && eq(b, a) && eq(c, a);
})());
t("serializeFace 输出可解析 JSON 且与归一化一致",
  (() => {
    const s = F.serializeFace(valid);
    return JSON.stringify(JSON.parse(s)) === JSON.stringify(F.normalizeFace(valid));
  })());
t("faceSummary 返回含标题与块数的短摘要",
  (() => {
    const s = F.faceSummary(valid);
    return typeof s === "string" && s.includes("雨夜交互面") && /\d+ 块/.test(s) && s.includes("分页1");
  })());

/* ---------- 7. initialState / applyAction ---------- */
const st0 = F.initialState(valid);
t("initialState 形状与 tabs/reveal/choice 路径（含 tabs 内扁平下标）",
  eq(st0.tabs, {"1": 0})
  && eq(st0.revealed, {"1.1": false, "2": false})
  && eq(st0.selected, {"1.2": -1, "3": -1}));
t("initialState 单 tabs 示例路径 0.1/0.2",
  (() => {
    const f = {version: 1, title: "", blocks: [{type: "tabs", tabs: [{label: "T", blocks: [
      {type: "text", text: "t"},
      {type: "reveal", label: "R", text: "r"},
      {type: "choice", options: [{label: "O", text: "o"}]}
    ]}]}]};
    const s = F.initialState(f);
    return eq(s.tabs, {"0": 0}) && eq(s.revealed, {"0.1": false}) && eq(s.selected, {"0.2": -1});
  })());
t("initialState 空/非法 face 返回空状态不抛",
  eq(F.initialState(null), {tabs: {}, revealed: {}, selected: {}})
  && eq(F.initialState({version: 1, title: "", blocks: []}), {tabs: {}, revealed: {}, selected: {}}));
t("applyAction tab 切换返回新 state 且不改原 state",
  (() => {
    const before = JSON.stringify(st0);
    const n1 = F.applyAction(st0, valid, {type: "tab", path: "1", index: 1});
    return n1.tabs["1"] === 1 && n1 !== st0 && JSON.stringify(st0) === before;
  })());
t("applyAction tab 非法 index/path 忽略并返回原状态克隆",
  (() => {
    const a = F.applyAction(st0, valid, {type: "tab", path: "1", index: 99});
    const b = F.applyAction(st0, valid, {type: "tab", path: "1", index: -1});
    const c = F.applyAction(st0, valid, {type: "tab", path: "1", index: "x"});
    const d = F.applyAction(st0, valid, {type: "tab", path: "9", index: 0});
    const e = F.applyAction(st0, valid, {type: "tab", path: "0", index: 0});
    return eq(a, st0) && eq(b, st0) && eq(c, st0) && eq(d, st0) && eq(e, st0)
      && a !== st0 && b !== st0 && e !== st0;
  })());
t("applyAction reveal 展开/收起 toggle 且不改原 state",
  (() => {
    const before = JSON.stringify(st0);
    const n1 = F.applyAction(st0, valid, {type: "reveal", path: "2"});
    const n2 = F.applyAction(n1, valid, {type: "reveal", path: "2"});
    return n1.revealed["2"] === true && n1.revealed["1.1"] === false
      && n2.revealed["2"] === false && JSON.stringify(st0) === before;
  })());
t("applyAction reveal tabs 内路径可切换",
  (() => {
    const n1 = F.applyAction(st0, valid, {type: "reveal", path: "1.1"});
    return n1.revealed["1.1"] === true;
  })());
t("applyAction reveal 非法路径/类型忽略",
  (() => {
    const a = F.applyAction(st0, valid, {type: "reveal", path: "0"});
    const b = F.applyAction(st0, valid, {type: "reveal", path: "1.9"});
    const c = F.applyAction(st0, valid, {type: "reveal", path: "bad"});
    return eq(a, st0) && eq(b, st0) && eq(c, st0);
  })());
t("applyAction choice 选中/切换选项且不改原 state",
  (() => {
    const before = JSON.stringify(st0);
    const n1 = F.applyAction(st0, valid, {type: "choice", path: "3", option: 1});
    const n2 = F.applyAction(n1, valid, {type: "choice", path: "3", option: 0});
    const n3 = F.applyAction(st0, valid, {type: "choice", path: "1.2", option: 1});
    return n1.selected["3"] === 1 && n2.selected["3"] === 0
      && n3.selected["1.2"] === 1 && JSON.stringify(st0) === before;
  })());
t("applyAction choice 非法 option/路径忽略",
  (() => {
    const a = F.applyAction(st0, valid, {type: "choice", path: "3", option: 9});
    const b = F.applyAction(st0, valid, {type: "choice", path: "3", option: -1});
    const c = F.applyAction(st0, valid, {type: "choice", path: "2", option: 0});
    const d = F.applyAction(st0, valid, {type: "choice", path: "3", option: "x"});
    return eq(a, st0) && eq(b, st0) && eq(c, st0) && eq(d, st0);
  })());
t("applyAction 未知 action/非法入参忽略并克隆",
  (() => {
    const a = F.applyAction(st0, valid, {type: "<script>", path: "0"});
    const b = F.applyAction(st0, valid, null);
    const c = F.applyAction(st0, valid, {type: "tab", path: "1", index: 1, extra: 1});
    return eq(a, st0) && eq(b, st0) && a !== st0 && b !== st0
      && c.tabs["1"] === 1;
  })());
t("applyAction 纯函数不改 face，也不执行任何字符串",
  (() => {
    const before = JSON.stringify(valid);
    F.applyAction(st0, valid, {type: "choice", path: "3", option: 0});
    return JSON.stringify(valid) === before;
  })());

/* ---------- 8. 存储 ---------- */
t("faceStateKey 格式固定且不复用小剧场 key",
  F.faceStateKey("scopeX", "T1") === "nd_rp_theater_face_v1::scopeX::T1"
  && !F.faceStateKey("scopeX", "T1").startsWith("nd_rp_theater_v1::"));
t("faceStateKey 空值容错",
  F.faceStateKey(null, undefined) === "nd_rp_theater_face_v1::::");
t("saveFaceState(key, state) / loadFaceState(key, face) 往返",
  (() => {
    const k = F.faceStateKey("s1", "T1");
    const next = F.applyAction(st0, valid, {type: "reveal", path: "2"});
    const saved = F.saveFaceState(k, next);
    const loaded = F.loadFaceState(k, valid);
    return eq(saved, next) && eq(loaded, next);
  })());
t("saveFaceState(scope, pieceId, state) / loadFaceState(scope, pieceId, face) 往返",
  (() => {
    const next = F.applyAction(st0, valid, {type: "choice", path: "3", option: 1});
    F.saveFaceState("s2", "T9", next);
    return store.getItem("nd_rp_theater_face_v1::s2::T9") !== null
      && eq(F.loadFaceState("s2", "T9", valid), next);
  })());
t("loadFaceState 缺失返回 initialState",
  eq(F.loadFaceState(F.faceStateKey("none", "T1"), valid), st0));
t("loadFaceState 损坏 JSON/非对象回落 initialState",
  (() => {
    const k = F.faceStateKey("bad", "T1");
    store.setItem(k, "{not json");
    const a = F.loadFaceState(k, valid);
    store.setItem(k, JSON.stringify([1, 2]));
    const b = F.loadFaceState(k, valid);
    store.setItem(k, JSON.stringify({tabs: "bad", revealed: 1, selected: "x"}));
    const c = F.loadFaceState(k, valid);
    return eq(a, st0) && eq(b, st0) && eq(c, st0);
  })());
t("loadFaceState 越界/损坏字段回落默认值",
  (() => {
    const k = F.faceStateKey("badfields", "T1");
    store.setItem(k, JSON.stringify({
      tabs: {"1": 99, "0": 5},
      revealed: {"2": "yes", "1.1": true},
      selected: {"3": 99, "1.2": 0}
    }));
    const v = F.loadFaceState(k, valid);
    return v.tabs["1"] === 0 && !Object.prototype.hasOwnProperty.call(v.tabs, "0")
      && v.revealed["2"] === false && v.revealed["1.1"] === true
      && v.selected["3"] === -1 && v.selected["1.2"] === 0;
  })());
t("clearFaceState(key) 删除后 load 回 initialState",
  (() => {
    const k = F.faceStateKey("s1", "T1");
    F.clearFaceState(k);
    return store.getItem(k) === null && eq(F.loadFaceState(k, valid), st0);
  })());
t("clearFaceState(scope, pieceId) 也可用",
  (() => {
    F.saveFaceState("s3", "T2", st0);
    F.clearFaceState("s3", "T2");
    return store.getItem(F.faceStateKey("s3", "T2")) === null;
  })());
t("localStorage 异常时 load/save/clear 不抛且返回安全值",
  (() => {
    const old = globalThis.localStorage;
    globalThis.localStorage = {
      getItem() { throw new Error("boom"); },
      setItem() { throw new Error("boom"); },
      removeItem() { throw new Error("boom"); }
    };
    let ok = true;
    try {
      ok = eq(F.loadFaceState("sX", "T1", valid), st0);
      F.saveFaceState("sX", "T1", st0);
      F.clearFaceState("sX", "T1");
    } catch (e) { ok = false; }
    globalThis.localStorage = old;
    return ok;
  })());
t("saveFaceState 只保留 tabs/revealed/selected 且过滤 proto 键",
  (() => {
    const k = F.faceStateKey("clean", "T1");
    const raw = JSON.parse('{"tabs":{"0":1,"__proto__":{"x":1}},"revealed":{"0":true},"selected":{"0":-1},"extra":1}');
    F.saveFaceState(k, raw);
    const stored = JSON.parse(store.getItem(k));
    return !Object.prototype.hasOwnProperty.call(stored, "extra")
      && eq(Object.keys(stored).sort(), ["revealed", "selected", "tabs"])
      && !Object.prototype.hasOwnProperty.call(stored.tabs, "__proto__");
  })());
t("模块纯函数不改入参 valid（全测试后快照一致）",
  JSON.stringify(valid) === validSnap);

if (prevLS === undefined) delete globalThis.localStorage;
else globalThis.localStorage = prevLS;

console.log(`theater_face: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
