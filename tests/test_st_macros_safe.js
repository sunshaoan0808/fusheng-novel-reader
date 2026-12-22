/* P2 ST 宏安全实现回归：白名单替换，不 eval / 不递归 / 有界。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
function mkStore(){ const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; }
const ctx = { console, JSON, Math, Date, RegExp, String, Number, Object, Array, isFinite, parseInt, parseFloat,
  localStorage: mkStore(), setTimeout, clearTimeout };
ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/prompt.js", "utf8"), ctx, { filename: "prompt.js" });
vm.runInContext(fs.readFileSync(WWW + "/rp/vars.js", "utf8"), ctx, { filename: "vars.js" });
const P = vm.runInContext("RP_PROMPT", ctx);

t("char / user / char1 大小写与空格", P.subMacros("{{char}}|{{ user }}|{{CHAR1}}", "林清寒", "我") === "林清寒|我|林清寒");
t("newline / trim / 注释宏", P.subMacros("甲{{newline}}乙 {{trim}} 丙{{// 隐藏注释}}丁", "x", "y") === "甲\n乙丙丁");
t("日期时间宏（传 opts.now 可复现）", (() => {
  const d = new Date(2026, 11, 22, 9, 5, 0);
  const out = P.subMacros("{{isodate}} {{isotime}} {{weekday}} {{date}} {{time}}", "x", "y", { now: d });
  return out === "2026-12-22 09:05 星期二 2026-12-22 09:05";
})());
t("random / pick 结果在选项内且确定性", (() => {
  const s = "{{random::甲,乙,丙}}|{{pick::甲,乙,丙}}";
  const a = P.subMacros(s, "x", "y"), b = P.subMacros(s, "x", "y");
  const vals = a.split("|");
  return a === b && vals.every(v => ["甲","乙","丙"].indexOf(v) >= 0);
})());
t("空 random 不炸；选项数量有上限", (() => {
  const out = P.subMacros("{{random::}}", "x", "y");
  const many = Array.from({length: 100}, (_, i) => "v" + i).join(",");
  const got = P.subMacros("{{random::" + many + "}}", "x", "y");
  return out === "" && many.split(",").indexOf(got) >= 0;
})());
t("roll 有界（2d6+3 ∈ 5..15）且非法格式保留", (() => {
  const v = Number(P.subMacros("{{roll:2d6+3}}", "x", "y"));
  const bad = P.subMacros("{{roll:banana}}", "x", "y");
  return v >= 5 && v <= 15 && bad === "{{roll:banana}}";
})());
t("getvar 读取点路径 / stat_data 前缀 / 原型键拒绝", (() => {
  const opts = { vars: { 角色状态: { 母亲: { 亲密度: 85 } } } };
  const a = P.subMacros("{{getvar::角色状态.母亲.亲密度}}", "x", "y", opts);
  const b = P.subMacros("{{getvar::stat_data.角色状态.母亲.亲密度}}", "x", "y", opts);
  const c = P.subMacros("{{getvar::__proto__.polluted}}", "x", "y", opts);
  return a === "85" && b === "85" && c === "";
})());
t("format_message_variable::stat_data 可展开且限长", (() => {
  const out = P.subMacros("{{format_message_variable::stat_data}}", "x", "y", { vars: { 角色状态: { 母亲: { 亲密度: 85 } } } });
  return out.indexOf('"亲密度": 85') >= 0 && out.indexOf("format_message_variable") < 0;
})());
t("未知宏不执行；构造器注入保持字面量", (() => {
  ctx.__pwned = false;
  const s = "{{constructor.constructor('globalThis.__pwned=true')()}} {{unknown.foo}}";
  const out = P.subMacros(s, "x", "y");
  return out === s && ctx.__pwned === false;
})());
t("char/user 值不二次展开（防宏注入）", P.subMacros("{{char}}", "{{user}}", "我") === "{{user}}");
t("超长输入截断，不无限展开", (() => {
  const out = P.subMacros("{{char}}" + "x".repeat(350000), "角色", "我");
  return out.length <= 300000 && out.indexOf("角色") === 0;
})());

console.log(`test_st_macros_safe: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
