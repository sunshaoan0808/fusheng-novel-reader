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

/* ================= M2 纹理 + 组件形态 CSS ================= */
const PACK_IDS = ["nixiao", "xiuchen", "tieqiong", "suzhou"];
const COMMON_REQ = [".card", ".setcard", ".btn", ".bubble", ".chatbar", "#topbar", ".daysep", ".ui-empty-icon", ".avatar"];
for(const id of PACK_IDS){
  const css = fs.readFileSync(WWW + "/assets/themes/" + id + "/theme.css", "utf8");
  const live = css.replace(/\/\*[\s\S]*?\*\//g, "");
  t(id + " 包 CSS 作用域限定 data-pack", live.includes('html[data-pack="' + id + '"]'));
  t(id + " 包 CSS 花括号配平", (live.match(/\{/g) || []).length === (live.match(/\}/g) || []).length);
  t(id + " 组件形态九件套齐", COMMON_REQ.every(sel => live.includes(sel)));
  t(id + " 有全局纹理层(body::after)", /body::after\s*\{/.test(live) && /gradient\(/.test(live));
  t(id + " 全局纹理层在文字之下(z-index:-1,禁 overlay 压字)", /body::after\s*\{[^}]*z-index:\s*-1/.test(live) && !/body::after\s*\{[^}]*z-index:\s*var\(--z-overlay\)/.test(live));
  t(id + " 聊天前景装饰层在正文之下(禁 z-float 压正文/底栏)", /chatwrap::after\s*\{[^}]*z-index:\s*-1/.test(live) && !/chatwrap::after\s*\{[^}]*z-index:\s*var\(--z-float\)/.test(live));
  t(id + " 有首页壁纸规则(#app + --pack-wall)", /#app\s*\{[^}]*var\(--pack-wall\)/.test(live));
  t(id + " 无卡片级 backdrop-filter", !/backdrop-filter\s*:/.test(live));
  t(id + " 无 filter:drop-shadow 长列表特效", !/filter\s*:[^;]*drop-shadow/.test(live));
}
const nixiaoCss = fs.readFileSync(WWW + "/assets/themes/nixiao/theme.css", "utf8");
t("霓宵=扫描线+霓虹辉光", /repeating-linear-gradient\(0deg/.test(nixiaoCss) && /rgba\(56,220,227/.test(nixiaoCss));
const xiuchenCss = fs.readFileSync(WWW + "/assets/themes/xiuchen/theme.css", "utf8");
t("锈尘=噪点+粗描边铆钉", /radial-gradient\(1[.\d]*px/.test(xiuchenCss) && /border:2px solid/.test(xiuchenCss) && /radial-gradient\(2\.5px/.test(xiuchenCss));
const tieqiongCss = fs.readFileSync(WWW + "/assets/themes/tieqiong/theme.css", "utf8");
t("铁穹=碳纤网格+切角警示纹", /repeating-linear-gradient\(45deg/.test(tieqiongCss) && /clip-path:polygon/.test(tieqiongCss) && /repeating-linear-gradient\(-45deg/.test(tieqiongCss));
const suzhouCss = fs.readFileSync(WWW + "/assets/themes/suzhou/theme.css", "utf8");
t("素昼=细网格+大圆角玻璃", /repeating-linear-gradient\(0deg[^}]*18px/.test(suzhouCss) && /--r-card:20px/.test(suzhouCss) && /rgba\(255,255,255/.test(suzhouCss));

/* 双源防回归（审计修正②）：四套质感层唯一来源必须是包 theme.css，
 * ui42.css 等基底文件不得再长出第二份（历史上 ui42.css:825-941 曾双源）。 */
const ui42 = fs.readFileSync(WWW + "/ui42.css", "utf8");
t("ui42.css 无 data-pack 选择器", !ui42.includes("data-pack="));
t("ui42.css 无四套包质感残留", ["56,220,227", "255,107,157", "clip-path:polygon",
  "--r-card:20px", "repeating-linear-gradient(45deg", "150,178,122"].every(p => !ui42.includes(p)));

/* ================= M3 壁纸 + 助手头像资产 ================= */
function webpOk(p){
  if(!fs.existsSync(p)) return false;
  const b = fs.readFileSync(p);
  return b.length > 100 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP";
}
let totalAsset = 0;
for(const id of PACK_IDS){
  const dir = WWW + "/assets/themes/" + id;
  const wall = dir + "/wall.webp", av = dir + "/avatar.webp", th = dir + "/wall-thumb.webp";
  const he = dir + "/hero.webp", st = dir + "/standee.webp", cp = dir + "/card-preview.webp";
  /* 预算按审计修正⑤收紧：壁纸 ≤200KB、头像 ≤30KB（M3 旧口径 300KB/80KB） */
  t(id + " 壁纸 webp 存在且 ≤200KB", webpOk(wall) && fs.statSync(wall).size <= 200 * 1024);
  t(id + " 头像 webp 存在且 ≤30KB", webpOk(av) && fs.statSync(av).size <= 30 * 1024);
  t(id + " 缩略图 webp 存在且 ≤12KB", webpOk(th) && fs.statSync(th).size <= 12 * 1024);
  /* 十件套一期新资产：hero ≤60KB、standee ≤90KB（目标75）、card-preview ≤28KB */
  t(id + " 首页头图 webp 存在且 ≤60KB", webpOk(he) && fs.statSync(he).size <= 60 * 1024);
  t(id + " 半身立绘 webp 存在且 ≤90KB", webpOk(st) && fs.statSync(st).size <= 90 * 1024);
  t(id + " 精选预览 webp 存在且 ≤28KB", webpOk(cp) && fs.statSync(cp).size <= 28 * 1024);
  t(id + " 包注册表登记了 wall/avatar", PACKS[id].wall === "assets/themes/" + id + "/wall.webp"
    && PACKS[id].avatar === "assets/themes/" + id + "/avatar.webp"
    && PACKS[id].thumb === "assets/themes/" + id + "/wall-thumb.webp");
  t(id + " 包注册表登记了十件套新资产路径", PACKS[id].hero === "assets/themes/" + id + "/hero.webp"
    && PACKS[id].standee === "assets/themes/" + id + "/standee.webp"
    && PACKS[id].cardPreview === "assets/themes/" + id + "/card-preview.webp");
  totalAsset += fs.statSync(wall).size + fs.statSync(av).size + fs.statSync(th).size
    + fs.statSync(he).size + fs.statSync(st).size + fs.statSync(cp).size;
}
t("四套资产总体积 ≤1.5MB（预算红线内）", totalAsset <= 1.5 * 1024 * 1024);
t("safeWpUrl 放行包壁纸 wall/avatar 路径",
  run("RP_THEME.safeWpUrl('assets/themes/nixiao/wall.webp')") === "assets/themes/nixiao/wall.webp"
  && run("RP_THEME.safeWpUrl('assets/themes/suzhou/avatar.webp')") === "assets/themes/suzhou/avatar.webp");
t("safeWpUrl 放行十件套新资产路径",
  run("RP_THEME.safeWpUrl('assets/themes/tieqiong/hero.webp')") === "assets/themes/tieqiong/hero.webp"
  && run("RP_THEME.safeWpUrl('assets/themes/xiuchen/standee.webp')") === "assets/themes/xiuchen/standee.webp"
  && run("RP_THEME.safeWpUrl('assets/themes/suzhou/card-preview.webp')") === "assets/themes/suzhou/card-preview.webp");

/* 包壁纸生效 + bgMode=custom 不覆盖 */
run("RP_THEME.apply('nixiao')");
t("包主题 effectiveWp 为专属壁纸 image", run("RP_THEME.effectiveWp().kind") === "image"
  && run("RP_THEME.effectiveWp().url") === "assets/themes/nixiao/wall.webp"
  && run("RP_THEME.effectiveWp().pack") === true);
run("RP_THEME.setBgMode('custom'); RP_THEME.apply('tieqiong')");
t("切包主题时 bgMode=custom 不被覆盖", run("RP_THEME.getBgMode()") === "custom"
  && run("RP_THEME.effectiveWp().kind") === "upload");
run("RP_THEME.setBgMode('theme')");

/* 聊天壁纸白名单放行主题包路径 + 主题包壁纸不触发立绘/采样（行为测试在 test_wallpaper.js） */
const coreSrc = fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8");
t("聊天壁纸白名单定义含 assets/themes 放行", /WALL_BUILTIN_RE\s*=/.test(coreSrc)
  && coreSrc.slice(coreSrc.indexOf("WALL_BUILTIN_RE"), coreSrc.indexOf("WALL_BUILTIN_RE") + 400).includes("assets\\\\/themes"));
/* OOM 守卫（审计修正④）：chip 用 wall-thumb + lazy/async，全尺寸图只进预览区 */
const chipZone = coreSrc.slice(coreSrc.indexOf("const chips = RP_THEME.THEMES.map"),
  coreSrc.indexOf("themeWpHTML = `<div class=\"field\""));
t("壁纸 chip 用 wall-thumb 小图", chipZone.includes("pk.thumb") && /loading="lazy"/.test(chipZone)
  && /decoding="async"/.test(chipZone));
t("壁纸 chip 不再对全尺寸壁纸上背景", !chipZone.includes("wallCoverCss(wp.url)"));
t("全尺寸壁纸只在预览区出现一次", (coreSrc.match(/wallCoverCss\(tw?p?\.url\)/g) || []).length === 1);
t("主题包壁纸走 themePack 分支不采样不叠立绘", /r\.themePack/.test(coreSrc) && /!r\.themePack/.test(coreSrc));

/* ================= M4 小助手换装 ================= */
const C = s => run(s);
t("四套主题助手预置名字齐", ["霓", "砂", "穹", "昼"].every(n =>
  Object.values(C("ND_CLASSICS.THEME_ASST")).some(a => a.name === n && a.text && a.greeting)));
run("RP_THEME.apply('nixiao')");
t("切霓宵：主题助手生效为霓", (C("ND_CLASSICS.themeAsst()") || {}).name === "霓"
  && C("ND_CLASSICS.displayName()") === "霓");
t("切锈尘：主题助手自动换砂", (run("RP_THEME.apply('xiuchen')"), C("ND_CLASSICS.themeAsst()") || {}).name === "砂");
t("切铁穹：主题助手自动换穹", (run("RP_THEME.apply('tieqiong')"), C("ND_CLASSICS.themeAsst()") || {}).name === "穹");
t("切素昼：主题助手自动换昼", (run("RP_THEME.apply('suzhou')"), C("ND_CLASSICS.themeAsst()") || {}).name === "昼");
t("切回墨夜：无主题助手回落原版", (run("RP_THEME.apply('moye')"), C("ND_CLASSICS.themeAsst()") === null
  && C("ND_CLASSICS.displayName()") === "浮生小助手"));
run("RP_THEME.apply('nixiao')");
/* 关闭「跟随主题」→ 原版 */
t("关闭跟随主题后不换装", C("ND_CLASSICS.setFollowTheme(false)") === false
  && C("ND_CLASSICS.themeAsst()") === null && C("ND_CLASSICS.displayName()") === "浮生小助手");
C("ND_CLASSICS.setFollowTheme(true)");
/* 用户自设经典人设优先且不被覆盖 */
run("ND_CLASSICS.setPersona({pkgId:'honglou_full', name:'林黛玉', novel:'红楼梦', text:'林妹妹口吻'})");
t("用户自设经典人设不被主题覆盖", C("ND_CLASSICS.themeAsst()") === null
  && C("ND_CLASSICS.persona().name") === "林黛玉"
  && C("ND_CLASSICS.persona().text") === "林妹妹口吻");
run("RP_THEME.apply('tieqiong')");
t("切主题后经典人设仍在", C("ND_CLASSICS.persona().name") === "林黛玉");
run("ND_CLASSICS.clearPersona()");
t("清除经典人设后主题助手恢复", (C("ND_CLASSICS.themeAsst()") || {}).name === "穹");
/* 注入路径：专属主题人设前缀，不污染 nd_classics_persona */
const asstSrc = fs.readFileSync(WWW + "/rp/assistant.js", "utf8");
t("assistant.js 有主题小助手专属注入前缀", asstSrc.includes("当前人设: 主题小助手") && asstSrc.includes("ND_CLASSICS.themeAsst"));
t("assistant.js 主题人设不加《》经典前缀", !/当前人设: 经典收录角色[\s\S]{0,200}themeAsst/.test(asstSrc));
t("主题助手开关键归 nd_asst_ 备份域", /FOLLOW_KEY\s*=\s*"nd_asst_/.test(fs.readFileSync(WWW + "/rp/classics.js", "utf8")));
t("同修讲师只读 ND_CLASSICS.persona（不被主题人设写入）", !/setPersona\([^)]*THEME_ASST/.test(fs.readFileSync(WWW + "/rp/classics.js", "utf8")));
/* 串台回归（审计修正③）：主题助手零落盘、同修讲师快照不认识主题人设 */
run("RP_THEME.apply('moye')"); run("ND_CLASSICS.setFollowTheme(true)"); run("ND_CLASSICS.clearPersona()");
for(const tid of ["nixiao", "xiuchen", "tieqiong", "suzhou"]){
  run("RP_THEME.apply('" + tid + "')");
  C("ND_CLASSICS.themeAsst()"); C("ND_CLASSICS.displayName()");
}
t("四套主题来回切换从不写 nd_classics_persona", lsMap["nd_classics_persona"] === undefined
  && C("ND_CLASSICS.persona()") === null);
t("主题助手文本零落盘（全 localStorage 扫描）", !Object.keys(lsMap).some(k =>
  /赛博少女助手|废土旅人助手|机甲 AI 助手|现代助理/.test(String(lsMap[k]))));
t("study_persona 快照只读 persona 不认识主题助手", !fs.readFileSync(WWW + "/rp/study_persona.js", "utf8").includes("themeAsst"));
/* 设置页开关入口 */
const prefsSrc = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
const appSrc = fs.readFileSync(WWW + "/app.js", "utf8");
t("设置页有「小助手跟随主题」开关", /asstFollowHTML/.test(prefsSrc) && /setAsstFollowThemeUI/.test(prefsSrc)
  && /小助手跟随主题/.test(prefsSrc) && /asstfollowbox/.test(appSrc));
/* 十件套⑨（2026-12-19 一期）：主题包 2 列宽卡用 card-preview 横版预览图，图面零文字标签；
 * 中式色板 3 列分区；过期「十二套」文案已更正 */
t("主题包宽卡用 card-preview 懒加载横图", /cardPreview/.test(prefsSrc) && /packcard/.test(prefsSrc) && /loading="lazy"/.test(prefsSrc));
t("主题包与色板分区展示", /完整主题包/.test(prefsSrc) && /中式色板 · 夜间/.test(prefsSrc) && /中式色板 · 日间/.test(prefsSrc));
t("主题包设置页过期文案已更正", /中式意象色板（十二套：夜间 7 · 日间 5）/.test(appSrc) && /完整主题包（4 套/.test(appSrc));
t("小助手面板名字按主题解析", /asstCurName/.test(fs.readFileSync(WWW + "/js/app_chat_settings.js", "utf8"))
  && /asstCurName/.test(fs.readFileSync(WWW + "/js/app_ui.js", "utf8")));

t("四套包 theme.css 尺寸与纹理守卫", PACK_IDS.every(id => {
  const css = fs.readFileSync(WWW + "/assets/themes/" + id + "/theme.css", "utf8");
  return Buffer.byteLength(css, "utf8") <= 24 * 1024 && !/backdrop-filter\s*:/.test(css);
}));
t("包资产尺寸符合设计规格", PACK_IDS.every(id => {
  const dir = WWW + "/assets/themes/" + id;
  return fs.statSync(dir + "/wall.webp").size <= 200 * 1024
    && fs.statSync(dir + "/wall-thumb.webp").size <= 12 * 1024
    && fs.statSync(dir + "/avatar.webp").size <= 30 * 1024;
}));
/* 添加项核查：动态切包把 link 放到 head 末尾，和冷启动保持同一 CSS 顺序；助手门控与设置预览均需重绘。 */
const themeSrc = fs.readFileSync(WWW + "/rp/theme.js", "utf8");
t("动态主题 CSS 统一移到基底样式表之后", /reorderPackCss/.test(themeSrc) && /insertBefore\(el, lastCss\.nextSibling\)/.test(themeSrc)
  && /DOMContentLoaded/.test(themeSrc));
t("助手头像门控使用 data-asst-theme", /\[data-asst-theme\][^\n]*#tbasst/.test(fs.readFileSync(WWW + "/style.css", "utf8")));
t("切主题同步刷新助手跟随预览", /asstfollowbox/.test(prefsSrc) && /asstFollowHTML\(\)/.test(prefsSrc));

console.log(`\n${pass}/${pass + fail} themepack checks passed`);
process.exit(fail ? 1 : 0);
