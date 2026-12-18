/* 主题包六件套（样板期 2026-12-18）：框架 + 纹理/形态 CSS + 壁纸/头像资产 + 小助手换装。
 * M1 框架：THEME_PACKS 注册、applyPack 换装（data-pack/data-logo/懒加载 CSS）、
 *          壁纸优先级（用户自定义 > 包壁纸 > 主题渐变）、URL 白名单放行包路径。
 * M2/M3/M4 断言随里程碑增量追加。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

/* ---- 极简 DOM/localStorage 桩：只喂 rp/theme.js + rp/classics.js ---- */
function mkEl(){
  const el = {innerHTML: "", textContent: "", attrs: {}, parentNode: null,
    style: {setProperty(){}, removeProperty(){}},
    setAttribute(k, v){ this.attrs[k] = String(v); if(k === "id") els[String(v)] = this; },
    getAttribute(k){ return (k in this.attrs) ? this.attrs[k] : null; },
    removeAttribute(k){ delete this.attrs[k]; },
    appendChild(c){ c.parentNode = this; },
    removeChild(c){ c.parentNode = null; },
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    addEventListener(){}, classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}};
  /* 真 DOM 的 id 属性赋值会反映到 attribute；这里同步登记查找表 */
  Object.defineProperty(el, "id", {set(v){ el.attrs.id = String(v); if(v) els[String(v)] = el; }, get(){ return el.attrs.id || null; }});
  return el;
}
const els = {};
const created = [];
const lsMap = {};
const ls = {getItem: k => (k in lsMap ? lsMap[k] : null),
  setItem: (k, v) => { lsMap[k] = String(v); },
  removeItem: k => { delete lsMap[k]; }};
const document = {
  documentElement: mkEl(),
  head: mkEl(),
  getElementById(id){ return els[id] || null; }, /* 真实口径：没有就是没有，不凭空造（2026-11-23 教训） */
  createElement(tag){ const el = mkEl(); created.push(el); return el; },
  querySelector(){ return null; }, querySelectorAll(){ return []; },
  addEventListener(){}, dispatchEvent(){ return true; }
};
document.body = mkEl();
const ctx = {localStorage: ls, document, console,
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){}};
ctx.window = ctx; ctx.globalThis = ctx; ctx.Event = function(n){ this.type = n; };
vm.createContext(ctx);
for(const f of ["rp/theme.js", "rp/classics.js"]){
  vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
}
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const run = code => vm.runInContext(code, ctx);

/* ================= M1 框架 ================= */
const PACKS = run("RP_THEME.THEME_PACKS");
t("四套样板主题包已注册", !!PACKS && ["nixiao", "xiuchen", "tieqiong", "suzhou"]
  .every(id => PACKS[id] && PACKS[id].css === "assets/themes/" + id + "/theme.css"));
t("包 CSS 路径不带引号/括号等危险字符", ["nixiao", "xiuchen", "tieqiong", "suzhou"]
  .every(id => /^[\w./-]+$/.test(PACKS[id].css)));

t("默认墨夜不是包主题", run("RP_THEME.packOf('moye')") === null);
t("霓宵是包主题", (run("RP_THEME.packOf('nixiao')") || {}).logo === "nixiao");

/* applyPack 换装：data-pack/data-logo + 懒加载当前主题段 link */
run("RP_THEME.apply('nixiao')");
t("切霓宵后 html 带 data-pack=nixiao", document.documentElement.getAttribute("data-pack") === "nixiao");
t("切霓宵后 html 带 data-logo=nixiao", document.documentElement.getAttribute("data-logo") === "nixiao");
t("切霓宵后懒加载挂上包 CSS link", els["themepackCss"] && els["themepackCss"].getAttribute("href") === "assets/themes/nixiao/theme.css");
t("包 CSS link 挂进 head", els["themepackCss"] && els["themepackCss"].parentNode === document.head);

run("RP_THEME.apply('xiuchen')");
t("切锈尘后 data-pack 换锈尘", document.documentElement.getAttribute("data-pack") === "xiuchen");
t("锈尘复用同一个 link 只换 href", els["themepackCss"] && els["themepackCss"].getAttribute("href") === "assets/themes/xiuchen/theme.css");
t("link 没有重复增多", created.filter(e => e.attrs.id === "themepackCss" || e === els["themepackCss"]).length <= 1);

run("RP_THEME.apply('moye')");
t("切回墨夜摘除 data-pack", document.documentElement.getAttribute("data-pack") === null);
t("切回墨夜摘除 data-logo", document.documentElement.getAttribute("data-logo") === null);
t("切回墨夜摘除包 CSS link", !els["themepackCss"] || els["themepackCss"].parentNode === null);

/* 壁纸优先级：包壁纸 > 主题渐变；bgMode=custom 时用户自定义图最优先 */
run("RP_THEME.apply('nixiao')");
t("包主题未登记 wall 时 effectiveWp 不产 image（资产未入包不指向空文件）",
  run("RP_THEME.effectiveWp().kind") !== "image" || !!run("RP_THEME.effectiveWp().url"));
t("bgMode=custom 时包壁纸不覆盖用户图", run("RP_THEME.setBgMode('custom'); RP_THEME.effectiveWp().kind") === "upload");
run("RP_THEME.setBgMode('theme')");
t("bgMode 回 theme 后回落跟随主题", run("RP_THEME.getBgMode()") === "theme");

/* URL 白名单：主题包路径放行 + 目录穿越拒绝 */
t("safeWpUrl 放行主题包壁纸路径",
  run("RP_THEME.safeWpUrl('assets/themes/nixiao/wall.webp')") === "assets/themes/nixiao/wall.webp");
t("safeWpUrl 拒绝主题包目录穿越",
  run("RP_THEME.safeWpUrl('assets/themes/../..//cfg/x')") === "");
t("safeWpUrl 拒绝包路径带引号",
  run("RP_THEME.safeWpUrl('assets/themes/na/\"me/x.webp')") === "");
t("safeWpUrl 仍拒绝任意相对路径",
  run("RP_THEME.safeWpUrl('other/dir/x.webp')") === "");

/* 自定义主题（基底霓宵）不得吃到包形态：applyPack 只认非 custom */
run("RP_THEME.apply('nixiao')");
run("var __ct = RP_THEME.saveCustom('测试自定义', {base:'nixiao'})");
run("RP_THEME.apply(__ct.id)");
t("自定义主题（基底霓宵）不挂 data-pack", document.documentElement.getAttribute("data-pack") === null);
t("自定义主题不懒加载包 CSS", !els["themepackCss"] || els["themepackCss"].parentNode === null);
run("RP_THEME.apply('moye')");

console.log(`\n${pass}/${pass + fail} themepack checks passed`);
process.exit(fail ? 1 : 0);
