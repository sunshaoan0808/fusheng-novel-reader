/* RP_OUTLINE 纯函数回归：解析/序列化/游标投影/注入/二值判定/草稿应用。 */
const store = new Map();
globalThis.localStorage = {
  getItem: k => store.has(k) ? store.get(k) : null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k)
};
const O = require("../www/rp/outline.js");

let pass = 0, fail = 0;
const t = (n, ok) => { if(ok) pass++; else { fail++; console.log("FAIL:", n); } };

const raw = "<outline_widget>\n" +
  "Beat: 9月2日午后|机场重逢|主线|母子线|母亲在到达口认出你\n" +
  "Scene: 抵达口人来人往，林若澄犹豫后上前接过行李。\nSubtext: 十二年没接过的手。\nThink: 让重逢从尴尬开始。\n" +
  "Beat: 9月3日|第一顿晚饭|主线|继父线|继父试探你的来意\n" +
  "Scene: 餐桌上，继父问起这些年的生活。\nSubtext: 碗筷声比话多。\nThink: 建立家庭张力。\n" +
  "</outline_widget>";
const beats = O.parseOutline(raw);
t("解析 Beat/Scene/Subtext/Think", beats.length === 2 && beats[0].title === "机场重逢" && beats[0].type === "主线"
  && beats[0].line === "母子线" && beats[0].outcome === "母亲在到达口认出你" && beats[0].scene.indexOf("林若澄") >= 0
  && beats[0].subtext === "十二年没接过的手。" && beats[1].think.indexOf("张力") >= 0);
t("Beat 四栏兼容 type·line 拆分", O.parseOutline("<outline_widget>\nBeat: 明天|试探|主线·母子线|结果\nScene: 场景\n</outline_widget>")[0].line === "母子线");
const ser = O.serializeOutline(beats);
t("序列化可回读", O.parseOutline(ser).length === 2 && O.parseOutline(ser)[1].title === "第一顿晚饭");

const scope = O.scopeKey("imported", "outline_test");
t("草稿可应用并落盘", !!O.applyDraft(scope, raw) && O.load(scope).beats.length === 2);
t("游标 clamp", O.clampCursor(99, 2) === 2 && O.clampCursor(-3, 2) === 1 && O.clampCursor(1, 0) === 0);
const p1 = O.project(beats, 1);
t("project 只给 current/next", p1.current.title === "机场重逢" && p1.next.title === "第一顿晚饭");
const p2 = O.project(beats, 2);
t("最后一节点 next=null", p2.current.title === "第一顿晚饭" && p2.next === null);
const inj = O.buildInjection(p1);
t("注入只含当前+下一节点且带软约束", inj.indexOf("机场重逢") >= 0 && inj.indexOf("第一顿晚饭") >= 0
  && inj.indexOf("不规定故事推进速度") >= 0 && inj.indexOf("切勿直接引用或点破") >= 0);
t("最后节点收束提示", O.buildInjection(p2).indexOf("最后一个节点") >= 0);
t("推进游标", O.advance(scope) === 2 && O.advance(scope) === 2);
t("重定位", O.relocate(scope, 1) === 1);
t("推进判定解析", O.parseDecision("推进") === "推进" && O.parseDecision("未推进。") === "未推进"
  && O.parseDecision("没推进") === "未推进" && O.parseDecision("不知道") === null);
const jp = O.buildJudgePrompt(beats[0], beats[1], "最近正文");
t("judge prompt 带两个节点与二值要求", jp.indexOf("机场重逢") >= 0 && jp.indexOf("第一顿晚饭") >= 0 && jp.indexOf("推进 或 未推进") >= 0);
const cp = O.buildCreationPrompt({ name: "十二年的冬夏", worldbook: [{ title: "母亲", content: "林若澄" }] }, "正文");
t("creation prompt 要求 outline_widget 且不续写", cp.indexOf("<outline_widget>") >= 0 && cp.indexOf("不续写正文") >= 0 && cp.indexOf("林若澄") >= 0);
t("不完整节点不进注入", O.buildInjection(O.project([{ title: "只有标题" }], 1)) === "");
O.clear(scope);
t("clear 清空", O.load(scope) === null);

console.log(`outline: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
