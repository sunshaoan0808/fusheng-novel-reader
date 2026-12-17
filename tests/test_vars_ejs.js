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

console.log(`vars_ejs: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
