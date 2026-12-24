const assert = require("assert");
const A = require("../www/rp/ending_anchor.js");

let n = 0;
function t(name, fn){ fn(); n++; console.log("ok -", name); }

const baseState = {
  completedNodeIds: ["n1", "n2"],
  flags: { rescued: true, betrayed: false },
  values: { trust: 72, route: "canon" },
};

const eq = (a, b, msg) => assert.deepStrictEqual(a, b, msg);

t("模块暴露独立锚点 API", () => {
  assert.strictEqual(typeof A.normalizeAnchor, "function");
  assert.strictEqual(typeof A.evaluateAnchor, "function");
  assert.strictEqual(typeof A.rankAnchors, "function");
  assert.strictEqual(typeof A.defaultAnchors, "function");
});

t("条件原语正反例与未知引用", () => {
  assert.strictEqual(A.evaluateCondition({type:"node", nodeId:"n1"}, baseState), true);
  assert.strictEqual(A.evaluateCondition({type:"node", nodeId:"missing"}, baseState), false);
  assert.strictEqual(A.evaluateCondition({type:"flag", key:"rescued", value:true}, baseState), true);
  assert.strictEqual(A.evaluateCondition({type:"flag", key:"rescued", value:false}, baseState), false);
  assert.strictEqual(A.evaluateCondition({type:"value", path:"values.trust", op:">=", value:70}, baseState), true);
  assert.strictEqual(A.evaluateCondition({type:"value", path:"values.unknown", op:">=", value:0}, baseState), false);
});

t("hardAll/hardAny/hardNone 求值", () => {
  const result = A.evaluateAnchor({id:"a", conditions:{
    hardAll:[{type:"node", nodeId:"n1"}],
    hardAny:[{type:"flag", key:"missing", value:true}, {type:"flag", key:"rescued", value:true}],
    hardNone:[{type:"flag", key:"betrayed", value:true}],
  }}, baseState);
  assert.strictEqual(result.hardPass, true);
  assert.strictEqual(result.qualified, true);
  assert.strictEqual(result.status, "qualified");
  const vetoed = A.evaluateAnchor({id:"b", conditions:{
    hardAll:[], hardAny:[], hardNone:[{type:"flag", key:"rescued", value:true}],
  }}, baseState);
  assert.strictEqual(vetoed.hardPass, false);
  assert.strictEqual(vetoed.qualified, false);
  assert.strictEqual(vetoed.reasons.some(x => x.code === "hard_none_hit"), true);
});

t("空 hardAny 不制造阻塞，未知 hardAll 不会误判", () => {
  assert.strictEqual(A.evaluateAnchor({id:"empty", conditions:{}}, baseState).qualified, true);
  assert.strictEqual(A.evaluateAnchor({id:"unknown", conditions:{hardAll:[{type:"flag", key:"nope", value:true}]}}, baseState).qualified, false);
});

t("soft 条件只提供确定性占位统计", () => {
  const result = A.evaluateAnchor({id:"soft", conditions:{
    hardAll:[], soft:[
      {type:"flag", key:"rescued", value:true},
      {type:"flag", key:"unknown", value:true},
    ],
  }}, baseState);
  assert.strictEqual(result.qualified, true);
  assert.strictEqual(result.soft.matched, 1);
  assert.strictEqual(result.soft.total, 2);
  assert.strictEqual(result.soft.ratio, 0.5);
});

t("状态机要求玩家确认后才 settled", () => {
  const q = {id:"a", status:"qualified"};
  eq(A.transition(q, {type:"confirm"}), {status:"qualified", settled:false, requiresConfirmation:true});
  eq(A.transition(q, {type:"confirm", confirmed:true}), {status:"settled", settled:true, requiresConfirmation:false});
  eq(A.transition({id:"a", status:"candidate"}, {type:"qualify"}), {status:"qualified", settled:false, requiresConfirmation:false});
  eq(A.transition({id:"a", status:"settled"}, {type:"confirm"}), {status:"settled", settled:true, requiresConfirmation:false});
});

t("多锚点排序百次一致且 id 作为最终平局键", () => {
  const anchors = [
    {id:"z", priority:1, conditions:{hardAll:[{type:"node", nodeId:"n1"}]}},
    {id:"a", priority:1, conditions:{hardAll:[{type:"node", nodeId:"n1"}]}},
    {id:"open", priority:-1, conditions:{}},
  ];
  const expected = A.rankAnchors(anchors, baseState).map(x => x.id);
  for(let i = 0; i < 100; i++) assert.deepStrictEqual(A.rankAnchors(anchors, baseState).map(x => x.id), expected);
  assert.deepStrictEqual(expected, ["a", "z", "open"]);
});

t("序列化往返保持规范化锚点不变", () => {
  const anchor = A.normalizeAnchor({id:"round", direction:"canon", conditions:{hardAll:[{type:"node", nodeId:"n1"}]}});
  eq(A.deserialize(A.serialize(anchor)), anchor);
});

t("默认骨架为三个方向加开放兜底", () => {
  const anchors = A.defaultAnchors();
  assert.strictEqual(anchors.length, 4);
  assert.deepStrictEqual(anchors.map(x => x.direction), ["canon", "relationship", "branch", "open"]);
  assert.strictEqual(anchors[3].fallback, true);
  assert(anchors.every(x => Array.isArray(x.conditions.hardAll)
    && Array.isArray(x.conditions.hardAny)
    && Array.isArray(x.conditions.hardNone)
    && Array.isArray(x.conditions.soft)));
});

console.log("PASS:", n, "项");
