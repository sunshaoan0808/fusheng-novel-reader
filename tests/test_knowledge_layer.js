/* P1 通用防剧透与人物知识层验收：
 * - 任意剧本包用 knowledge 元数据（revealAt / secret / knowers / rewrites / prompts）驱动；
 * - 揭示前遮罩确认句、不把秘密 label/text 注入 prompt；角色按知道/怀疑/不知道约束；
 * - 对象级 revealAt 与 {secret, knower} 过滤（世界书/角色卡/ledger/timeline 同类）；
 * - 《网调》硬编码已迁到数据元数据，第1~4章 / 第5章 / 第28章 / 第29章口径回归。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const win = {};
const ctx = { console, window: win, localStorage: { getItem: () => null, setItem(){}, removeItem(){} },
  JSON, Math, Date, String, Number, Object, Array, RegExp, isFinite };
ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/prompt.js", "utf8"), ctx);
const K = win.RP_KNOWLEDGE;
t("RP_KNOWLEDGE 模块已导出", !!K && K.version === 1);

/* ---------- 1. 通用剧本包：任一 id 都能驱动，无包名判断 ---------- */
const PKG = "pkg_generic_xyz";
const META = {
  version: 1,
  secrets: [
    { id: "holy-grail", label: "骑士甲就是蒙面人", text: "骑士甲的真实身份是蒙面人", revealAt: 2,
      clue: "前两幕只能给线索", pair: ["骑士甲", "蒙面人"],
      knowers: { "骑士甲": { knowAt: 0 }, "国王": { suspectAt: 1, knowAt: 2 } },
      rewrites: [{ before: 2, find: "圣杯日记", replace: "旧日记" }] }
  ],
  prompts: [
    { max: 2, text: "【未揭示】不得确认骑士甲与蒙面人同一人。" },
    { min: 2, text: "【已揭示】可以确认骑士甲就是蒙面人。" }
  ]
};
ctx.DISTILL_PACKAGE = { getPackage: id => id === PKG ? { id: PKG, knowledge: META } : null };

t("揭示前 maskText 遮罩身份确认句", (() => {
  const out = K.maskText(PKG, "骑士甲（蒙面人）已被确认。骑士甲就是蒙面人。", 0);
  return out.indexOf("（蒙面人）") < 0 && out.indexOf("骑士甲就是蒙面人") < 0 && out.indexOf("关联尚未确认") >= 0;
})());
t("揭示前 rewrites 按 before 遮罩", K.maskText(PKG, "圣杯日记", 1) === "旧日记");
t("揭示后停止遮罩", K.maskText(PKG, "骑士甲（蒙面人）", 2).indexOf("（蒙面人）") >= 0 && K.maskText(PKG, "圣杯日记", 2) === "圣杯日记");
t("角色状态 知道/怀疑/不知道 按幕计算", (() => {
  const s0 = K.secretStates(PKG, 0)[0].states, s1 = K.secretStates(PKG, 1)[0].states, s2 = K.secretStates(PKG, 2)[0].states;
  return s0["骑士甲"] === "know" && s0["国王"] === "unknown" &&
         s1["国王"] === "suspect" && s2["国王"] === "know";
})());
t("揭示前 prompt 不含秘密标签/正文", (() => {
  const p = K.promptRule(PKG, 0);
  return p.indexOf("骑士甲就是蒙面人") < 0 && p.indexOf("真实身份是蒙面人") < 0 && p.indexOf("未揭示") >= 0 && p.indexOf("国王：不知道") >= 0;
})());
t("揭示后 prompt 注入揭示口径与角色状态", (() => {
  const p = K.promptRule(PKG, 2);
  return p.indexOf("已揭示") >= 0 && p.indexOf("国王：知道") >= 0;
})());
t("对象 revealAt 未到阶段过滤（世界书/ledger/timeline 通用）", (() => {
  const data = [
    { title: "公开", content: "人人都知道" },
    { title: "后期真相", content: "结局秘密", revealAt: 3 },
    { title: "带引用", content: "中期秘密", revealAt: 2 }
  ];
  const a = K.filterValue(PKG, data, 0), b = K.filterValue(PKG, data, 2);
  return a.length === 1 && a[0].title === "公开" && b.length === 2;
})());
t("对象 {secret, knower} 只对已知道者可见", (() => {
  const obj = { note: "国王视角", secret: "holy-grail", knower: "国王" };
  return K.filterValue(PKG, [obj], 0).length === 0 && K.filterValue(PKG, [obj], 2).length === 1;
})());
t("字符串子字段也走揭示前遮罩", (() => {
  const out = K.filterValue(PKG, [{ content: "骑士甲就是蒙面人" }], 0)[0].content;
  return out.indexOf("骑士甲就是蒙面人") < 0;
})());

/* ---------- 2. 《网调》元数据迁移回归 ---------- */
vm.runInContext(fs.readFileSync(WWW + "/data/distill_pkg_wangdiao.js", "utf8"), ctx);
const WD = "distill_pkg_mxvli5hy_nbdh";
t("网调知识元数据已随包数据加载", !!K.metaFor(WD) && Array.isArray(K.metaFor(WD).secrets) && K.metaFor(WD).secrets.length === 2);
t("第1~4章遮罩「沈清鸢就是冰蝶」", (() => {
  const out = K.maskText(WD, "沈渊确认沈清鸢就是冰蝶，沈清鸢（冰蝶）在加密软件里。", 2);
  return out.indexOf("沈清鸢就是冰蝶") < 0 && out.indexOf("（冰蝶）") < 0;
})());
t("第1章专用改写已迁入数据", K.maskText(WD, "她转身，确认自己网名“冰蝶”，网络里只是冰蝶", 0).indexOf("确认自己网名") < 0);
t("第1~4章 prompt 只给线索与怀疑，不写死确认", (() => {
  const p = K.promptRule(WD, 2);
  return p.indexOf("第1~4章") >= 0 && p.indexOf("确认") >= 0 && p.indexOf("沈清鸢就是冰蝶") < 0;
})());
t("第5章起平移到已确认阶段", (() => {
  const p = K.promptRule(WD, 5);
  return p.indexOf("第5章起") >= 0 && p.indexOf("但沈清鸢不知道") >= 0;
})());
t("第28章认出主人是沈渊", (() => {
  const p31 = K.promptRule(WD, 31), p32 = K.promptRule(WD, 32);
  return p31.indexOf("已经认出") >= 0 && p32.indexOf("已经认出") >= 0 && p32.indexOf("试探") >= 0;
})());
t("第29章小渊试探口径", (() => {
  const p = K.promptRule(WD, 33);
  return p.indexOf("小渊") >= 0 && p.indexOf("认出主人是沈渊") >= 0;
})());
t("网调角色知识状态：沈渊/沈清鸢按阶段变化", (() => {
  const s2 = K.secretStates(WD, 2)[0].states, s5 = K.secretStates(WD, 5)[0].states;
  const m30 = K.secretStates(WD, 30).map(x => x.states), m31 = K.secretStates(WD, 31).map(x => x.states);
  return s2["沈渊"] === "suspect" && s2["沈清鸢"] === "know" &&
         s5["沈渊"] === "know" && m30[1]["沈清鸢"] === "unknown" && m31[1]["沈清鸢"] === "know";
})());

/* ---------- 3. 接线守卫：代码里不再写死包 id/章节；prompt 与数据路径接线 ---------- */
const builtin = fs.readFileSync(WWW + "/rp/distill_builtin.js", "utf8");
const traverse = fs.readFileSync(WWW + "/rp/traverse.js", "utf8");
t("distill_builtin 已移除 _SPOILER_PKG 硬编码", builtin.indexOf("_SPOILER_PKG") < 0 && builtin.indexOf("pkg_mxvli5hy_nbdh") < 0);
t("distill_builtin 走 RP_KNOWLEDGE 遮罩", builtin.indexOf("RP_KNOWLEDGE.maskText") >= 0 && builtin.indexOf("RP_KNOWLEDGE.maskObject") >= 0);
t("traverse 的 plotSpoilerRule 走通用知识层", /function plotSpoilerRule[\s\S]{0,400}RP_KNOWLEDGE\.promptForTrav/.test(traverse));
t("traverse 的 buildMessages 按幕过滤世界书/卡片/记忆", traverse.indexOf("RP_KNOWLEDGE.contextForTrav(trav)") >= 0 &&
  traverse.indexOf("loreEntries = __kc.filter(loreEntries)") >= 0);
t("startup 清单包含 knowledge.js", fs.readFileSync(WWW + "/rp/prompt.js", "utf8").indexOf("var RP_KNOWLEDGE =") >= 0);

console.log(`test_knowledge_layer: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
