/* RP_VARS：InitVar + JSON Patch + EJS-lite 世界书条件回归。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const store = {};
const ctx = { console, localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } } };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/vars.js", "utf8"), ctx);
const V = ctx.RP_VARS;
let pass = 0, fail = 0;
const t = (n, ok) => { if (ok) pass++; else { fail++; console.log("FAIL:", n); } };

const initText = `角色状态:
  母亲:
    亲密度: 5
    愧疚感: 200
    心理状态: 对儿子充满愧疚
  继父:
    好感度: 10
    怀疑度: 0
关系状态:
  婚姻状态:
    母亲对继父感情: 80
    性生活频率: 频繁
世界状态:
  时间:
    当前时间: 13:00
    当前日期: 2025年9月2日`;
const init = V.parseInitYaml(initText);
t("parseInitYaml: 嵌套 + 数字/字符串", init.角色状态.母亲.亲密度 === 5 && init.角色状态.母亲.愧疚感 === 200
  && init.角色状态.继父.好感度 === 10 && init.关系状态.婚姻状态.性生活频率 === "频繁" && init.世界状态.时间.当前时间 === "13:00");
t("initFromWorldbook: 识别 [InitVar] 条目", (() => {
  const wb = [{ title: "[InitVar]初始化", content: initText }, { title: "其他", content: "角色状态:\n  x: 1" }];
  const v = V.initFromWorldbook(wb);
  return v.角色状态 && v.角色状态.母亲.亲密度 === 5;
})());

const scope = V.scopeKey("imported", "十二年的冬夏");
V.save(scope, init);
const patch = [{ op: "replace", path: "/角色状态/母亲/亲密度", value: 85 },
  { op: "add", path: "/角色状态/继父/怀疑度", value: 30 }];
const r = V.applyPatch(V.load(scope), patch);
t("applyPatch: replace/add", r.applied === 2 && r.doc.角色状态.母亲.亲密度 === 85 && r.doc.角色状态.继父.怀疑度 === 30);
const r2 = V.applyPatch(r.doc, [{ op: "replace", path: "/stat_data/角色状态/母亲/愧疚感", value: 120 }]);
t("applyPatch: /stat_data 前缀兼容", r2.doc.角色状态.母亲.愧疚感 === 120);

const tpl = `<%_ if (getvar('stat_data.角色状态.母亲.亲密度') < 40) { _%>疏离期<%_ } else if (getvar('stat_data.角色状态.母亲.亲密度') < 81) { _%>补偿期<%_ } else if (getvar('stat_data.角色状态.母亲.亲密度') < 121) { _%>动摇期<%_ } else { _%>越界期<%_ } _%>`;
t("renderEjs: 5 → 疏离期", V.renderEjs(tpl, init) === "疏离期");
t("renderEjs: 85 → 动摇期", V.renderEjs(tpl, r2.doc) === "动摇期");
t("renderEjs: 等值/与或", V.renderEjs("<%_ if (getvar('x') === 'a' || getvar('y') === 2) { _%>Y<%_ } else { _%>N<%_ } _%>", {x: "b", y: 2}) === "Y");
t("renderEjs: <%= getvar %> 输出", V.renderEjs("好感度: <%= getvar('stat_data.角色状态.继父.好感度') %>", init) === "好感度: 10");
t("renderEjs: undefined 比较进入 else", V.renderEjs("<%_ if (getvar('nope') === undefined) { _%>U<%_ } else { _%>D<%_ } _%>", {}) === "U");

const reply = `<UpdateVariable>
<Analysis>test</Analysis>
<JSONPatch>
[
  { "op": "replace", "path": "/角色状态/母亲/亲密度", "value": 85 }
]
</JSONPatch>
</UpdateVariable>`;
const ar = V.applyReply(reply, { runId: "imported", name: "十二年的冬夏" });
t("applyReply: 更新落盘", ar.changed && V.load(scope).角色状态.母亲.亲密度 === 85);
const wb = [{ title: "母亲阶段", content: tpl }];
const evald = V.renderWorldbook(wb, V.load(scope));
t("renderWorldbook: 只留命中分支且无 EJS 残留", evald[0].content === "动摇期" && !/<%/.test(evald[0].content));
const wbMacro = V.renderWorldbook([{title:"变量指令", content:"{{format_message_variable::stat_data}}"}], {角色状态:{母亲:{亲密度:85}}});
t("renderWorldbook: 展开 format_message_variable 宏", wbMacro[0].content.indexOf('"亲密度": 85') >= 0 && wbMacro[0].content.indexOf("format_message_variable") < 0);

/* 变量规则 + 阶段 + 结局路线推断 */
const ruleText = `变量更新规则:
  角色状态:
    母亲:
      亲密度:
        type: number
        category:
          0~39: 疏离期，保持距离
          40~80: 补偿期，过度关心
          81~120: 动摇期，自我欺骗
          121~160: 越界期，发生越界
          161~200: 沉沦期，接受关系
    继父:
      好感度:
        type: number
        category:
          0~59: 礼貌期
          60~119: 接纳期
          120~169: 亲近期
          170~200: 信赖期
      怀疑度:
        type: number
        category:
          0~50: 信任期
          51~100: 困惑期
          101~150: 动摇期
          151~180: 转移期
          181~200: 平行期`;
const rules = V.parseVarRules([{ title: "变量更新规则", content: ruleText }]);
t("parseVarRules: 解析 3 个变量区间", rules.length === 3 && V.stageOf("角色状态.母亲.亲密度", 85, rules) === "动摇期"
  && V.stageOf("角色状态.继父.怀疑度", 160, rules) === "转移期" && V.stageOf("角色状态.继父.好感度", 200, rules) === "信赖期");
const v0 = { 角色状态: { 母亲: { 亲密度: 5 }, 继父: { 好感度: 10, 怀疑度: 0 } } };
t("inferRoute: 初始 → 日常修复线", V.inferRoute(v0, rules).name === "日常修复线" && V.inferRoute(v0, rules).final === false);
const v1 = { 角色状态: { 母亲: { 亲密度: 130 }, 继父: { 好感度: 130, 怀疑度: 70 } } };
t("inferRoute: 高亲密+高好感+低怀疑 → 特殊家庭", V.inferRoute(v1, rules).name === "沉默的特殊家庭" && V.inferRoute(v1, rules).final === true);
const v2 = { 角色状态: { 母亲: { 亲密度: 130 }, 继父: { 好感度: 40, 怀疑度: 160 } } };
t("inferRoute: 高怀疑+低好感 → 家庭破裂线", V.inferRoute(v2, rules).name === "家庭破裂线" && V.inferRoute(v2, rules).final === true);
const an = V.analyze(v1, [{ title: "变量更新规则", content: ruleText }]);
t("analyze: 返回 stages 与 route", an.stages.length === 3 && an.route && an.route.name === "沉默的特殊家庭");

/* routeNotice: 路线变化才提示一次 */
const wbr = [{ title: "变量更新规则", content: ruleText }];
const sc = V.scopeKey("imported", "route_test");
const n0 = V.routeNotice(v0, wbr, sc);
t("routeNotice: 初始路线提示一次", !!n0 && n0.kind === "ending" && n0.text.indexOf("日常修复线") >= 0);
t("routeNotice: 同路线不重复提示", V.routeNotice(v0, wbr, sc) === null);
const n1 = V.routeNotice(v2, wbr, sc);
t("routeNotice: 进入终局路线", !!n1 && n1.text.indexOf("家庭破裂线") >= 0);

/* 蒸馏打通：bootstrap + 好感镜像 + 剧情幕路线 */
ctx.RP_WIRING = { favorOf: () => 25 };
ctx.RP_PLOTRUN = {
  listStages: () => [
    { id: "s1", title: "初入京城", done: 2, total: 5, finished: true },
    { id: "s2", title: "大观园", done: 1, total: 4, finished: false }
  ],
  bookEnding: () => null
};
const boot = V.bootstrapForRun("red", { name: "林黛玉" });
t("bootstrapForRun: 角色好感 + 当前幕", boot.角色状态.林黛玉.好感 === 25 && boot.世界状态.剧情阶段.当前幕 === "大观园" && boot.世界状态.剧情阶段.进度 === "1/4");
const sc2 = V.scopeKey("red", "林黛玉");
V.save(sc2, {});
V.mirrorFavor(sc2, [{ name: "林黛玉", total: 42 }]);
t("mirrorFavor: 好感镜像到 stat_data", V.load(sc2).角色状态.林黛玉.好感 === 42);
const pr = V.analyze(V.load(sc2), [], "red");
t("plotRoute: 蒸馏无变量时用当前幕做路线", pr.route && pr.route.name.indexOf("第2幕：大观园") >= 0 && pr.route.final === false && pr.route.note.indexOf("RP_PLOTRUN") >= 0);
const prEnd = V.analyze(V.load(sc2), [], "red");
ctx.RP_PLOTRUN.bookEnding = () => ({ totalStages: 2 });
t("plotRoute: 完本后 final=true", V.analyze(V.load(sc2), [], "red").route.final === true);

/* MVU schema: 规则文字写 0-200、Zod clamp 0-100 时以 schema 为准 */
const schemaM = { bounds: { "角色状态.继父.好感度": {min:0,max:100}, "角色状态.继父.怀疑度": {min:0,max:100} } };
const vSchema = { 角色状态: { 母亲: { 亲密度: 130 }, 继父: { 好感度: 25, 怀疑度: 80 } } };
t("inferRoute: 有 schema 时按 0-100 clamp 上限判定(80 >= 75)", V.inferRoute(vSchema, rules, schemaM).name === "家庭破裂线");
t("inferRoute: 无 schema 时按规则 0-200 判定为日常修复", V.inferRoute(vSchema, rules).name === "日常修复线");
const clamped = V.clampVars({ 角色状态: { 继父: { 好感度: 150, 怀疑度: -5 } } }, schemaM);
t("clampVars: 越界值夹到 bounds", clamped.角色状态.继父.好感度 === 100 && clamped.角色状态.继父.怀疑度 === 0);

/* 枚举校验：非法枚举值按包含关系映射回 schema 允许值 */
const enumSchema = { enums: { "关系状态.母子关系.实际关系": ["普通母子","暧昧","越界","情人"], "关系状态.婚姻状态.性生活频率": ["频繁","正常","减少","几乎没有"] } };
const ed = V.coerceEnums({ 关系状态: { 母子关系: { 实际关系: "暧昧期" }, 婚姻状态: { 性生活频率: "减少" } } }, enumSchema);
t("coerceEnums: 暧昧期 -> 暧昧, 合法值不动", ed.关系状态.母子关系.实际关系 === "暧昧" && ed.关系状态.婚姻状态.性生活频率 === "减少");
const ed2 = V.coerceEnums({ 关系状态: { 婚姻状态: { 性生活频率: "几乎没有" } } }, enumSchema);
t("coerceEnums: 精确合法值保留", ed2.关系状态.婚姻状态.性生活频率 === "几乎没有");

console.log(`vars_ejs: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
