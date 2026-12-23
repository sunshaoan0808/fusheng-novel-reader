/* 浮生暖系 UI 回归 (2026-10-15) */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const els = {};
const created = [];
function mkEl(){ return {innerHTML: "", style: {}, classList: {add(){}, remove(){}, toggle(){}},
  appendChild(){}, remove(){}, querySelector(){ return null; }, focus(){}}; }
const bodyEl = mkEl();
bodyEl.appendChild = function (c) { (this.children = this.children || []).push(c); };
const document = {
  body: bodyEl, createElement: () => { const e = mkEl(); created.push(e); return e; },
  getElementById: id => els[id] || null,
  querySelector: () => null,
};
const ctx = {console, localStorage, document, requestAnimationFrame: fn => fn(), setTimeout, clearTimeout};
ctx.window = ctx; ctx.globalThis = ctx;
ctx.__DATA__ = {runs: {r1: {novel: "重获新生"}}};
vm.createContext(ctx);
/* mock 依赖 */
ctx.RP = {findCard: (runId, name) => name === "夜" ? {name: "夜", fields: {core_identity: "故事主角", age_stage: "14岁左右",
  appearance_feature: "眉眼冷淡的少年", carry_style: "行事利落", habit_action: "思考时轻叩桌角"}} : null};
ctx.RP_SOUL = {
  getSoul: card => card ? {persona: {core_traits: [{trait: "冷静"}, {trait: "警惕"}]},
    soul_md: "说话简短", background: {},
    memory: {long_term: {facts: ["线索A"], emotional: [], by_perspective: {"夜": ["线索B"]}}}} : null,
};
ctx.RP_SOUL_UX = {getAvatar: () => "🌙", statusText: () => "安静"};
vm.runInContext(fs.readFileSync(WWW + "/rp/soul_warm.js", "utf8"), ctx, {filename: "rp/soul_warm.js"});
const W = ctx.RP_SOUL_WARM;

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

t("hasSoul: 有 soul 卡", W.hasSoul("r1", "夜") === true);
t("hasSoul: 无 soul 卡", W.hasSoul("r1", "路人") === false);

const chead = W.cheadHTML("r1", "夜", "重获新生");
t("头卡: 名字", chead.indexOf("夜") >= 0);
t("头卡: 故事角色 tag", chead.indexOf("故事角色") >= 0);
t("头卡: 角色档案按钮", chead.indexOf("角色档案") >= 0);
t("头卡: 好感 meter", chead.indexOf("sw-meter") >= 0);
t("头卡: 无 [object Object]", chead.indexOf("[object Object]") < 0);

const chips = W.quickChipsHTML("r1", "夜");
t("chips: 三个快捷", (chips.match(/sw-chip/g) || []).length === 3);

const tr = W.trustInfo("r1", "夜");
t("好感: 百分比合法", tr.pct >= 0 && tr.pct <= 100);
t("好感: 有标签", typeof tr.label === "string" && tr.label.length > 0);

W.openSoulProfile("r1", "夜");
t("档案: root 已挂载", (ctx.document.body.children || []).some(c => c && c.id === "sw_profile_root" && /角色档案/.test(c.innerHTML || "")));
/* P2: 外貌与举止节 —— sheet 是 createElement 出来挂 body 的, 抓最后一个 created */
function lastSheetHtml() {
  return created.length ? (created[created.length - 1].innerHTML || "") : "";
}
const sheetHtml = lastSheetHtml();
t("档案: 外貌节标题", sheetHtml.indexOf("外貌与举止") >= 0);
t("档案: 外貌节正文(appearance_feature)", sheetHtml.indexOf("眉眼冷淡的少年") >= 0);
t("档案: 外貌节副行(举止+习惯)", sheetHtml.indexOf("行事利落；思考时轻叩桌角") >= 0);
t("档案: 无外貌字段的卡不出该节",
  (() => { ctx.RP.findCard = (r, n) => n === "夜" ? {name: "夜", fields: {core_identity: "x"}} : null;
    W.openSoulProfile("r1", "夜"); const h2 = lastSheetHtml();
    W.closeSoulProfile(); return h2.indexOf("外貌与举止") < 0; })());
ctx.RP.findCard = (r, n) => n === "夜" ? {name: "夜", fields: {core_identity: "故事主角", age_stage: "14岁左右",
  appearance_feature: "眉眼冷淡的少年", carry_style: "行事利落", habit_action: "思考时轻叩桌角"}} : null;
W.closeSoulProfile();

/* CSS 存在且关键类齐 */
const css = fs.readFileSync(WWW + "/rp/soul_warm.css", "utf8");
[".sw-chead", ".sw-sheet", ".sw-chip", ".sw-meter", ".sw-trait", ".sw-clues"].forEach(c => {
  t("CSS: " + c, css.indexOf(c) >= 0);
});
const html = fs.readFileSync(WWW + "/index.html", "utf8");
t("index: 引入 soul_warm.css", html.indexOf("soul_warm.css") >= 0);
t("index: 引入 soul_warm.js", html.indexOf("soul_warm.js") >= 0);

console.log("\nPASS: " + pass + " FAIL: " + fail);
process.exit(fail ? 1 : 0);
