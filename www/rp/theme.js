/* 命名主题（P2）：中式意象命名色板，纯本地，默认墨夜（当前视觉，不擅自改全局）
 * - CSS 侧用 [data-theme="..."] 覆盖 :root 变量；JS 只负责切换 + 持久化。
 * - 硬编码色值较多的地方已抽成 --topbar-bg / --glow 变量跟随主题。
 */
var RP_THEME = (function(){
"use strict";
var KEY = "nd_theme_v1";
var THEMES = [
  {id:"moye", name:"墨夜", wp:{kind:"auto"}, desc:"默认 · 暗夜底 + 琥珀金，沉浸的原点",
   vars:{
    "--bg":"#12100d","--bg2":"#171411","--card":"#1d1915","--card2":"#23201b",
    "--line":"#2d2720","--line-soft":"#242019",
    "--ink":"#ece4d3","--ink-dim":"#b3a88f","--ink-faint":"#9a917e",
    "--on-gold":"#1c1407","--gold":"#d4a24e","--gold-deep":"#ad7f2f","--gold-soft":"#f2ddab",
    "--red":"#d07864","--green":"#8fb573","--warn":"#e0a84a",
    "--topbar-bg":"#12100d","--glow":"#1e1913","--nav-bg":"rgba(23,20,17,.92)",
    "--shadow":"0 6px 24px rgba(0,0,0,.45)","--shadow-s":"0 2px 10px rgba(0,0,0,.28)"
   }},
  {id:"songyan", name:"松烟", wp:{kind:"gradient", id:"daiqing"}, desc:"松烟入墨 · 青黑底 + 石青，冷峻书卷气",
   vars:{
    "--bg":"#0e1418","--bg2":"#121a20","--card":"#162026","--card2":"#1b2830",
    "--line":"#28363f","--line-soft":"#202b33",
    "--ink":"#e3e9ea","--ink-dim":"#a7b5b9","--ink-faint":"#87959a",
    "--on-gold":"#1c1407","--gold":"#7fb0a5","--gold-deep":"#64988d","--gold-soft":"#c2ded5",
    "--red":"#c98a7e","--green":"#93b586","--warn":"#d9ab5c",
    "--topbar-bg":"#0e1418","--glow":"#14202a","--nav-bg":"rgba(18,26,32,.92)",
    "--shadow":"0 6px 24px rgba(0,0,0,.5)","--shadow-s":"0 2px 10px rgba(0,0,0,.32)"
   }},
  {id:"jiangxia", name:"绛霞", wp:{kind:"gradient", id:"zitan"}, desc:"暮色绛紫 · 黛紫底 + 绛红，浓烈戏剧感",
   vars:{
    "--bg":"#161114","--bg2":"#1b1418","--card":"#211920","--card2":"#271e26",
    "--line":"#392b33","--line-soft":"#2e232b",
    "--ink":"#f0e6e2","--ink-dim":"#bda7a2","--ink-faint":"#9a827f",
    "--on-gold":"#1c1407","--gold":"#d08a7e","--gold-deep":"#b27a70","--gold-soft":"#f2c6b8",
    "--red":"#d07864","--green":"#9db383","--warn":"#dfa652",
    "--topbar-bg":"#161114","--glow":"#241a20","--nav-bg":"rgba(27,20,24,.92)",
    "--shadow":"0 6px 24px rgba(0,0,0,.5)","--shadow-s":"0 2px 10px rgba(0,0,0,.32)"
   }},
  {id:"qingming", name:"青冥", wp:{kind:"gradient", id:"qingmingwp"}, desc:"深靛蓝夜空 + 月白银蓝，清冷辽远",
   vars:{
    "--bg":"#0c1120","--bg2":"#101728","--card":"#151e33","--card2":"#1b2742",
    "--line":"#2a3a5c","--line-soft":"#212f4c",
    "--ink":"#e6ecf7","--ink-dim":"#aebdd6","--ink-faint":"#93a5c2",
    "--on-gold":"#0d1526","--gold":"#93b8ec","--gold-deep":"#7ea3dd","--gold-soft":"#c9dcf8",
    "--red":"#e08d7d","--green":"#8fc49a","--warn":"#e3b45e",
    "--topbar-bg":"#0c1120","--glow":"#16233f","--nav-bg":"rgba(16,23,40,.92)",
    "--shadow":"0 6px 24px rgba(0,0,0,.5)","--shadow-s":"0 2px 10px rgba(0,0,0,.32)"
   }},
  {id:"zhuying", name:"竹影", wp:{kind:"gradient", id:"zhuyingwp"}, desc:"深竹青 + 翠玉，夜林听风",
   vars:{
    "--bg":"#0b1410","--bg2":"#0f1b15","--card":"#14231b","--card2":"#1a2d22",
    "--line":"#2b4636","--line-soft":"#223a2c",
    "--ink":"#e4f0e6","--ink-dim":"#a9c2ae","--ink-faint":"#8fae97",
    "--on-gold":"#0c1a12","--gold":"#7fc79b","--gold-deep":"#67b184","--gold-soft":"#bfe6cf",
    "--red":"#dd8f7c","--green":"#a8cc7a","--warn":"#dfb45c",
    "--topbar-bg":"#0b1410","--glow":"#16301f","--nav-bg":"rgba(15,27,21,.92)",
    "--shadow":"0 6px 24px rgba(0,0,0,.5)","--shadow-s":"0 2px 10px rgba(0,0,0,.32)"
   }},
  {id:"ziwei", name:"紫微", wp:{kind:"gradient", id:"ziweiwp"}, desc:"深紫夜 + 紫藤星光，神秘华贵",
   vars:{
    "--bg":"#130f22","--bg2":"#181331","--card":"#1f193d","--card2":"#28204e",
    "--line":"#3d3270","--line-soft":"#312861",
    "--ink":"#ece8fa","--ink-dim":"#bdb2dd","--ink-faint":"#a294c9",
    "--on-gold":"#170f2e","--gold":"#b39df0","--gold-deep":"#9d84e0","--gold-soft":"#d9ccfa",
    "--red":"#e08d9d","--green":"#8fc49a","--warn":"#e3b45e",
    "--topbar-bg":"#130f22","--glow":"#241a4a","--nav-bg":"rgba(24,19,49,.92)",
    "--shadow":"0 6px 24px rgba(0,0,0,.5)","--shadow-s":"0 2px 10px rgba(0,0,0,.32)"
   }},
  {id:"xuanmo", name:"玄墨", wp:{kind:"gradient", id:"xuanmo"}, desc:"纯黑灰 + 银白，无彩极简，OLED 省电",
   vars:{
    "--bg":"#0a0a0b","--bg2":"#101012","--card":"#161618","--card2":"#1d1d20",
    "--line":"#2e2e33","--line-soft":"#242428",
    "--ink":"#f0f0ee","--ink-dim":"#b8b8b4","--ink-faint":"#9c9c98",
    "--on-gold":"#141414","--gold":"#d8d8d2","--gold-deep":"#bdbdb6","--gold-soft":"#f4f4f0",
    "--red":"#d98a7a","--green":"#93b586","--warn":"#d9ab5c",
    "--topbar-bg":"#0a0a0b","--glow":"#1a1a1c","--nav-bg":"rgba(16,16,18,.92)",
    "--shadow":"0 6px 24px rgba(0,0,0,.55)","--shadow-s":"0 2px 10px rgba(0,0,0,.36)"
   }},
  {id:"nixiao", name:"霓宵", wp:{kind:"gradient", id:"nixiaowp"}, desc:"赛博夜城 · 深黑蓝底 + 霓虹青品红，冷冽电子夜色",
   vars:{
    "--bg":"#070b14","--bg2":"#0b101d","--card":"#101728","--card2":"#162038",
    "--line":"#243456","--line-soft":"#1c2944",
    "--ink":"#e6f4ff","--ink-dim":"#a2c0d9","--ink-faint":"#88a7c2",
    "--on-gold":"#06131a","--gold":"#38dce3","--gold-deep":"#28b7c4","--gold-soft":"#9ef4f8",
    "--red":"#ff6b9d","--green":"#58dfa8","--warn":"#f0c44d",
    "--topbar-bg":"#070b14","--glow":"#1c1232","--nav-bg":"rgba(11,16,29,.92)",
    "--shadow":"0 6px 24px rgba(0,0,0,.55)","--shadow-s":"0 2px 10px rgba(0,0,0,.38)"
   }},
  {id:"xiuchen", name:"锈尘", wp:{kind:"gradient", id:"xiuchenwp"}, desc:"废土荒原 · 焦褐沙尘 + 锈橙军绿，粗粝末世质感",
   vars:{
    "--bg":"#13100d","--bg2":"#191511","--card":"#211b16","--card2":"#29221b",
    "--line":"#3e3328","--line-soft":"#31281f",
    "--ink":"#ebe2d3","--ink-dim":"#bdb29e","--ink-faint":"#a89d89",
    "--on-gold":"#1c1209","--gold":"#d98d57","--gold-deep":"#c77d48","--gold-soft":"#f0be96",
    "--red":"#e0796a","--green":"#96b27a","--warn":"#dfb352",
    "--topbar-bg":"#13100d","--glow":"#261d14","--nav-bg":"rgba(25,21,17,.93)",
    "--shadow":"0 6px 24px rgba(0,0,0,.55)","--shadow-s":"0 2px 10px rgba(0,0,0,.36)"
   }},
  {id:"tieqiong", name:"铁穹", wp:{kind:"gradient", id:"tieqiongwp"}, desc:"重装机甲 · 冷灰蓝钢板 + 警示橙黄，硬朗工业舱感",
   vars:{
    "--bg":"#0d1218","--bg2":"#121922","--card":"#18212c","--card2":"#1f2b38",
    "--line":"#324356","--line-soft":"#273545",
    "--ink":"#e7eef5","--ink-dim":"#aec0d2","--ink-faint":"#96a9bd",
    "--on-gold":"#141008","--gold":"#eb9138","--gold-deep":"#db832b","--gold-soft":"#f5cb5c",
    "--red":"#ea776d","--green":"#75c799","--warn":"#f2c94c",
    "--topbar-bg":"#0d1218","--glow":"#1b2938","--nav-bg":"rgba(18,25,34,.93)",
    "--shadow":"0 6px 24px rgba(0,0,0,.55)","--shadow-s":"0 2px 10px rgba(0,0,0,.36)"
   }},
  {id:"xuanzhi", name:"宣纸", light:true, wp:{kind:"gradient", id:"paper"}, desc:"日间 · 米纸底 + 墨字，白天读长文不刺眼",
   vars:{
    "--bg":"#f6f1e3","--bg2":"#f0e8d5","--card":"#fffaf0","--card2":"#faf3e2",
    "--line":"#ded2b8","--line-soft":"#e9e0c9",
    "--ink":"#2f2a21","--ink-dim":"#6d6350","--ink-faint":"#706855",
    "--on-gold":"#fff8ea","--gold":"#846320","--gold-deep":"#84621b","--gold-soft":"#7c5c14",
    "--red":"#ad483b","--green":"#54703a","--warn":"#8a5a12",
    "--topbar-bg":"#f6f1e3","--glow":"#fff6da","--nav-bg":"rgba(250,245,232,.94)",
    "--shadow":"0 6px 24px rgba(122,100,52,.16)","--shadow-s":"0 2px 10px rgba(122,100,52,.12)"
   }},
  {id:"qingci", name:"青瓷", light:true, wp:{kind:"gradient", id:"celadon"}, desc:"日间 · 淡青釉面 + 深青，清润安静",
   vars:{
    "--bg":"#ebf1ea","--bg2":"#e2ebdf","--card":"#fbfdf9","--card2":"#f3f7f1",
    "--line":"#ccd9c9","--line-soft":"#dde7da",
    "--ink":"#26332a","--ink-dim":"#5a6c5e","--ink-faint":"#5e6c59",
    "--on-gold":"#fff8ea","--gold":"#4c7059","--gold-deep":"#487159","--gold-soft":"#3c5f4b",
    "--red":"#aa4b3b","--green":"#4c713f","--warn":"#855812",
    "--topbar-bg":"#ebf1ea","--glow":"#f4faf0","--nav-bg":"rgba(243,248,241,.94)",
    "--shadow":"0 6px 24px rgba(70,100,80,.16)","--shadow-s":"0 2px 10px rgba(70,100,80,.12)"
   }},
  {id:"tianqing", name:"天青", light:true, wp:{kind:"gradient", id:"skyqing"}, desc:"日间 · 雨过天青 + 黛蓝，通透清凉",
   vars:{
    "--bg":"#eaf0f4","--bg2":"#dfe9ef","--card":"#fcfeff","--card2":"#f2f7fa",
    "--line":"#c9d8e1","--line-soft":"#dae5ec",
    "--ink":"#24333e","--ink-dim":"#536b79","--ink-faint":"#546a77",
    "--on-gold":"#fff8ea","--gold":"#426d87","--gold-deep":"#3c6884","--gold-soft":"#2f546c",
    "--red":"#aa4b3b","--green":"#4c704d","--warn":"#855812",
    "--topbar-bg":"#eaf0f4","--glow":"#f2f9ff","--nav-bg":"rgba(241,247,250,.94)",
    "--shadow":"0 6px 24px rgba(60,90,110,.16)","--shadow-s":"0 2px 10px rgba(60,90,110,.12)"
   }},
  {id:"taoyao", name:"桃夭", light:true, wp:{kind:"gradient", id:"taohong"}, desc:"日间 · 淡桃粉 + 绛色，温柔明媚",
   vars:{
    "--bg":"#faf0ea","--bg2":"#f5e4da","--card":"#fffaf6","--card2":"#fdf2ec",
    "--line":"#ecd3c6","--line-soft":"#f3e0d4",
    "--ink":"#392b26","--ink-dim":"#7b6256","--ink-faint":"#786358",
    "--on-gold":"#fff8ea","--gold":"#a0503a","--gold-deep":"#a04e3a","--gold-soft":"#86402f",
    "--red":"#b23c30","--green":"#586f42","--warn":"#8a5510",
    "--topbar-bg":"#faf0ea","--glow":"#fff3e4","--nav-bg":"rgba(252,244,238,.94)",
    "--shadow":"0 6px 24px rgba(140,90,70,.16)","--shadow-s":"0 2px 10px rgba(140,90,70,.12)"
   }},
  {id:"qiuxiang", name:"秋香", light:true, wp:{kind:"gradient", id:"qiuxiangwp"}, desc:"日间 · 明人秋香色 + 橄榄金，古雅暖意",
   vars:{
    "--bg":"#f3f0da","--bg2":"#ece8c8","--card":"#fdfbee","--card2":"#f8f5e2",
    "--line":"#ddd8ae","--line-soft":"#e7e3c2",
    "--ink":"#32301e","--ink-dim":"#6c6947","--ink-faint":"#6b684b",
    "--on-gold":"#fff8ea","--gold":"#6e6a29","--gold-deep":"#6e6a24","--gold-soft":"#5f5c1e",
    "--red":"#ab483a","--green":"#596f2e","--warn":"#855410",
    "--topbar-bg":"#f3f0da","--glow":"#fdfbe8","--nav-bg":"rgba(249,247,233,.94)",
    "--shadow":"0 6px 24px rgba(110,105,55,.16)","--shadow-s":"0 2px 10px rgba(110,105,55,.12)"
   }},
  {id:"suzhou", name:"素昼", light:true, wp:{kind:"gradient", id:"suzhouwp"}, desc:"现代极简 · 中性灰白底 + 克制钴蓝，通透轻盈 App 感",
   vars:{
    "--bg":"#f5f6f8","--bg2":"#eceef2","--card":"#ffffff","--card2":"#f0f2f5",
    "--line":"#dce0e8","--line-soft":"#e6e9ef",
    "--ink":"#1c212b","--ink-dim":"#505a6a","--ink-faint":"#596373",
    "--on-gold":"#ffffff","--gold":"#2b5bc0","--gold-deep":"#234da6","--gold-soft":"#1d4291",
    "--red":"#b83737","--green":"#2c7046","--warn":"#8c5708",
    "--topbar-bg":"#f5f6f8","--glow":"#ffffff","--nav-bg":"rgba(255,255,255,.94)",
    "--shadow":"0 8px 28px rgba(15,23,42,.08)","--shadow-s":"0 2px 10px rgba(15,23,42,.06)"
   }},
];
/* P1-5：每套皮肤从自身既有色板派生语义值，不添加主题外颜色。
 * 压图背景恒为深scrim，因此亮字沿用现有hero-ink，不随日间墨字翻转。 */
THEMES.forEach(function(d){
  d.vars["--muted-on-card"] = d.vars["--ink-dim"];
  d.vars["--ink-on-accent"] = d.vars["--on-gold"];
  d.vars["--ink-on-image"] = "var(--hero-ink)";
});
/* ============ 主题壁纸（2026-10-25 用户拍板：壁纸跟随主题） ============
 * 每套主题带自己的壁纸 wp：auto=不介入（卡背景/默认山水图照旧）、gradient=渐变、image=内置图。
 * 用户上传的图不再默认压过一切：它只是「自定义」背景来源，选用后才生效（见 getBgMode）。
 * 渐变表深色四款（玄墨/黛青/赭金/紫檀）源自旧 RP_APPEAR 壁纸表，2026-12-03 外观
 * 归一后这里是唯一登记处（旧 style.css body[data-wallpaper] 规则已删，存量选择
 * 由 rp/appearance.js 的 migrateAppearToTheme 迁为自定义主题快照），另加日间浅色五款。 */
var WP_GRADIENTS = {
  xuanmo:    {name:"玄墨",   css:"linear-gradient(160deg,#14161c 0%,#1b1e28 45%,#12141a 100%)"},
  daiqing:   {name:"黛青",   css:"linear-gradient(160deg,#12211f 0%,#16302b 50%,#101c1a 100%)"},
  zhejin:    {name:"赭金",   css:"linear-gradient(160deg,#241b10 0%,#2e2113 50%,#1d150c 100%)"},
  zitan:     {name:"紫檀",   css:"linear-gradient(160deg,#221418 0%,#2c1a22 50%,#1a1114 100%)"},
  qingmingwp:{name:"青冥夜", css:"linear-gradient(160deg,#0d1428 0%,#16233f 50%,#0a0f1e 100%)"},
  zhuyingwp: {name:"竹影深", css:"linear-gradient(160deg,#0c1712 0%,#17301f 50%,#0a130e 100%)"},
  ziweiwp:   {name:"紫微垣", css:"linear-gradient(160deg,#16102b 0%,#261b4d 50%,#110c21 100%)"},
  nixiaowp:  {name:"霓宵雨", css:"linear-gradient(155deg,#070b16 0%,#121530 48%,#1e1028 100%)"},
  xiuchenwp: {name:"锈尘荒", css:"linear-gradient(160deg,#16110d 0%,#261d15 48%,#1b1f18 100%)"},
  tieqiongwp:{name:"铁穹舱", css:"linear-gradient(155deg,#0d131a 0%,#192431 50%,#101822 100%)"},
  paper:     {name:"宣纸纹", css:"linear-gradient(160deg,#f7f2e4 0%,#efe6cf 55%,#f3ecd9 100%)"},
  celadon:   {name:"青瓷釉", css:"linear-gradient(160deg,#edf3ec 0%,#dfeadb 55%,#e7efe3 100%)"},
  skyqing:   {name:"天青冻", css:"linear-gradient(160deg,#ecf2f6 0%,#d9e6ee 55%,#e4edf3 100%)"},
  taohong:   {name:"桃红雾", css:"linear-gradient(160deg,#fbf1ec 0%,#f6ded2 55%,#f9e9e1 100%)"},
  qiuxiangwp:{name:"秋香雾", css:"linear-gradient(160deg,#f5f2dc 0%,#eae4ba 55%,#f1edd2 100%)"},
  suzhouwp:  {name:"素昼灰", css:"linear-gradient(160deg,#f7f8fa 0%,#eceff4 55%,#f3f5f8 100%)"}
};
function wallpaperLabel(spec){
  if(!spec || spec.kind === "auto") return "跟随角色卡";
  if(spec.kind === "upload") return "自定义图";
  if(spec.kind === "image") return "内置图";
  if(spec.kind === "gradient") return (WP_GRADIENTS[spec.id] || {}).name || "渐变";
  return "";
}
/* 背景来源：theme=跟随当前主题壁纸；custom=用全局上传图（自定义壁纸） */
var BGKEY = "nd_bg_src_v1";
function getBgMode(){
  try{ return localStorage.getItem(BGKEY) === "custom" ? "custom" : "theme"; }catch(e){ return "theme"; }
}
function setBgMode(m){
  var next = m === "custom" ? "custom" : "theme";
  try{ localStorage.setItem(BGKEY, next); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); return null; }
  return getBgMode() === next ? next : null;
}
/* ============ 自定义主题：用户命名的「色板基底 + 壁纸 + 字体」快照 ============ */
var CKEY = "nd_custom_themes_v1";
/* P2 F-W2: 自定义主题里的壁纸 URL 白名单。CKEY 在 localStorage，可被备份恢复/本地篡改写入，
 * 而 themeCardsHTML / effectiveWp 会把这个 url 拼进 CSS url("…")。
 * 只放行：上传图 data:image base64 / 内置图 bg·xxx / 主题包图 assets/themes/<id>/<file> /
 * https 绝对地址；且一律不许含引号、
 * 右括号、反斜杠、空白与控制字符。非法值在读出时就丢掉（wp 回落 auto），不进 CSS。
 * 审计修正(2026-12-18)：路径段收紧——禁段首点、连续点、尾点，堵 `bg/../x` 与
 * `assets/themes/../cfg` 这类一级目录穿越（旧段 `[A-Za-z0-9._-]+` 会放行 `..`）。 */
var WP_SEG = "(?![._])(?:[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*)";
var WP_URL_RE = new RegExp("^(?:data:image\\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+|bg\\/" + WP_SEG + "|assets\\/themes\\/" + WP_SEG + "\\/" + WP_SEG + "|https:\\\/\\/[A-Za-z0-9._~:\\/?#\\[\\]@!$&*+,;=%-]+)$");
function safeWpUrl(u){
  if(u == null) return "";
  var s = String(u);
  if(!s || s.length > 12 * 1024 * 1024) return "";
  return WP_URL_RE.test(s) ? s : "";
}
/* 归一化壁纸条目：gradient 要求登记过的 id；image 要求 url 过白名单；upload 不带 url（用全局图）。 */
function sanitizeWp(wp){
  if(!wp || typeof wp !== "object" || Array.isArray(wp)) return {kind:"auto"};
  if(wp.kind === "gradient") return WP_GRADIENTS[wp.id] ? {kind:"gradient", id:String(wp.id)} : {kind:"auto"};
  if(wp.kind === "image"){ var u = safeWpUrl(wp.url); return u ? {kind:"image", url:u} : {kind:"auto"}; }
  if(wp.kind === "upload"){
    var u2 = safeWpUrl(wp.url);
    return u2 ? {kind:"upload", url:u2} : {kind:"upload"};
  }
  return {kind:"auto"};
}
function readCustom(){
  var raw = localStorage.getItem(CKEY);
  var arr = raw === null ? [] : JSON.parse(raw);
  if(!Array.isArray(arr)) throw new Error("Invalid custom theme list");
  return arr;
}
function validCustom(c){ return c && typeof c.id === "string" && c.id && typeof c.name === "string" && c.name; }
function readCustomForWrite(){
  var arr = readCustom();
  if(!arr.every(validCustom)) throw new Error("Invalid custom theme entry");
  return arr;
}
function listCustom(){
  try{ return readCustom().filter(validCustom).map(function(c){
    c.wp = sanitizeWp(c.wp); /* 展示只使用安全壁纸规格 */
    return c;
  }); }catch(e){ return []; }
}
function customById(id, arr){
  arr = arr || listCustom();
  for(var i = 0; i < arr.length; i++) if(arr[i].id === id) return arr[i];
  return null;
}
function themeFailure(reason, error){
  if(error) console.warn('[fusheng]', error && error.message || error);
  return {ok:false, reason:reason};
}
/* 修改操作返回 {ok,value} 或 {ok:false,reason}；不得用展示层的空列表兜底。 */
function saveCustomResult(name, snap){
  var arr;
  try{
    arr = readCustomForWrite();
    if(!snap){
      var d = def(localStorage.getItem(KEY), 0, arr);
      var bgMode = !d.custom && localStorage.getItem(BGKEY) === "custom" ? "custom" : "theme";
      snap = {base:d.custom ? d.base : d.id, wp:wallpaperFor(d, bgMode), font:fontDef(localStorage.getItem(FKEY)).id};
    }
  }catch(e){ return themeFailure("read", e); }
  return insertCustom(arr, name, snap);
}
function insertCustom(arr, name, snap, legacyKey){
  var now = Date.now(), id = "ct" + now.toString(36), suffix = 0;
  while(customById(id, arr)) id = "ct" + now.toString(36) + "-" + (++suffix);
  var entry = {id:id, name:String(name || "我的主题"), base:snap.base || "moye",
    wp:sanitizeWp(snap.wp), font:snap.font || "", ts:now};
  if(legacyKey) entry.legacyAppearance = legacyKey;
  if(arr.length >= 24) return themeFailure("limit");
  arr.unshift(entry);
  try{ localStorage.setItem(CKEY, JSON.stringify(arr)); }
  catch(e){ return themeFailure("write", e); }
  return {ok:true, value:entry};
}
/* 迁移快照的来源与列表同次提交；活动键或字体失败后可以找回同一条。 */
function prepareLegacyWallpaper(name, wp, font, legacyKey){
  var arr, d, entry;
  try{
    arr = readCustomForWrite();
    d = def(localStorage.getItem(KEY), 0, arr);
  }catch(e){ return themeFailure("read", e); }
  function matches(spec){ return spec && spec.kind === "gradient" && spec.id === wp; }
  entry = arr.find(function(c){ return c.legacyAppearance === legacyKey && matches(c.wp); });
  if(!entry){
    /* 用户已有相同壁纸时不新建条目，也不改写用户主题记录。 */
    if(d.custom && matches(d.wp)) return {ok:true, value:{id:d.id, select:false, font:font}};
    var result = insertCustom(arr, name, {
      base:d.custom ? d.base : d.id, wp:{kind:"gradient", id:wp}, font:font || (d.custom ? d.font : "")
    }, legacyKey);
    if(!result.ok) return result;
    entry = result.value;
  }
  return {ok:true, value:{id:entry.id, select:true, font:entry.font ? fontDef(entry.font).id : ""}};
}
function confirmLegacyAppearance(id, wp, font){
  try{
    if(id){
      var entry = customById(id, readCustomForWrite());
      if(!entry || !entry.wp || entry.wp.kind !== "gradient" || entry.wp.id !== wp || localStorage.getItem(KEY) !== id) return false;
    }
    return !font || localStorage.getItem(FKEY) === font;
  }catch(e){ themeFailure("read", e); return false; }
}
function removeCustomResult(id){
  var before, after, active;
  try{
    before = readCustomForWrite();
    active = localStorage.getItem(KEY) === id;
    after = before.filter(function(c){ return c.id !== id; });
  }catch(e){ return themeFailure("read", e); }
  if(after.length === before.length) return themeFailure("missing");
  try{ localStorage.setItem(CKEY, JSON.stringify(after)); }
  catch(e){ return themeFailure("write", e); }
  if(active){
    try{ localStorage.setItem(KEY, "moye"); }
    catch(e){
      try{ localStorage.setItem(CKEY, JSON.stringify(before)); }
      catch(rollbackError){
        renderTheme(def("moye")); /* 连回滚也拒写：与 get() 的回落值保持一致 */
        var partial = themeFailure("partial", rollbackError);
        partial.changed = true;
        return partial;
      }
      return themeFailure("write", e);
    }
    renderTheme(def("moye"));
  }
  return {ok:true, value:after};
}
function saveCustom(name, snap){
  var result = saveCustomResult(name, snap);
  return result.ok ? result.value : null;
}
function removeCustom(id){
  var result = removeCustomResult(id);
  return result.ok ? result.value : null;
}
/* ============ 主题包六件套（样板期 2026-12-18，视觉以用户拍板预览图为准）============
 * 每套主题包 = 纹理+组件形态 CSS（懒加载，只载当前主题）+ 专属壁纸 + Logo 字效类 +
 * 小助手预置（头像/名字/口吻，M4 落内容）。切换主题时 applyPack 统一换装：
 * - <link id="themepackCss"> 只挂当前主题段、动态注入（pf6 静态 script 门禁不涨）；
 * - 壁纸走 effectiveWp()（bgMode=custom 时用户自定义图优先，包壁纸不覆盖用户图）；
 * - data-logo 驱动 Logo 字效（CSS 文字特效 + 小助手 SVG 换色，零图片）；
 * - wall/avatar 字段只在资产真实入包后登记（M3 已入包：wall.webp/avatar.webp/wall-thumb.webp）。 */
var PACK_DIR = "assets/themes/";
/* 十件套资产登记（2026-12-19 一期）：在原六件套上加 hero（首页场景头图 720x400）、
 * standee（小助手半身立绘 480x640）、cardPreview（设置页精选预览 400x240）。
 * 全部落 assets/themes/<id>/ 内，天然过 WP_URL_RE 段级白名单；
 * 资产未入包的套不允许登记该字段（空串=不渲染对应槽位，不指向空文件）。 */
var THEME_PACKS = {
  nixiao:   { logo:"nixiao",   css:PACK_DIR + "nixiao/theme.css",
              wall:PACK_DIR + "nixiao/wall.webp", thumb:PACK_DIR + "nixiao/wall-thumb.webp",
              avatar:PACK_DIR + "nixiao/avatar.webp",
              hero:PACK_DIR + "nixiao/hero.webp", standee:PACK_DIR + "nixiao/standee.webp",
              cardPreview:PACK_DIR + "nixiao/card-preview.webp" },
  xiuchen:  { logo:"xiuchen",  css:PACK_DIR + "xiuchen/theme.css",
              wall:PACK_DIR + "xiuchen/wall.webp", thumb:PACK_DIR + "xiuchen/wall-thumb.webp",
              avatar:PACK_DIR + "xiuchen/avatar.webp",
              hero:PACK_DIR + "xiuchen/hero.webp", standee:PACK_DIR + "xiuchen/standee.webp",
              cardPreview:PACK_DIR + "xiuchen/card-preview.webp" },
  tieqiong: { logo:"tieqiong", css:PACK_DIR + "tieqiong/theme.css",
              wall:PACK_DIR + "tieqiong/wall.webp", thumb:PACK_DIR + "tieqiong/wall-thumb.webp",
              avatar:PACK_DIR + "tieqiong/avatar.webp",
              hero:PACK_DIR + "tieqiong/hero.webp", standee:PACK_DIR + "tieqiong/standee.webp",
              cardPreview:PACK_DIR + "tieqiong/card-preview.webp" },
  suzhou:   { logo:"suzhou",   css:PACK_DIR + "suzhou/theme.css",
              wall:PACK_DIR + "suzhou/wall.webp", thumb:PACK_DIR + "suzhou/wall-thumb.webp",
              avatar:PACK_DIR + "suzhou/avatar.webp",
              hero:PACK_DIR + "suzhou/hero.webp", standee:PACK_DIR + "suzhou/standee.webp",
              cardPreview:PACK_DIR + "suzhou/card-preview.webp" }
};
function packOf(id){
  var d = def(id == null ? get() : id);
  return (!d.custom && THEME_PACKS[d.id]) ? THEME_PACKS[d.id] : null;
}
var __packCssReadyHook = false;
function ensurePackCss(href){
  var el = document.getElementById("themepackCss");
  if(el && el.getAttribute("href") !== href) el.setAttribute("href", href);
  if(!el){
    el = document.createElement("link");
    el.id = "themepackCss"; el.rel = "stylesheet"; el.setAttribute("href", href);
  }
  if(!el.parentNode && document.readyState === "loading" && document.addEventListener){
    if(!__packCssReadyHook){
      __packCssReadyHook = true;
      document.addEventListener("DOMContentLoaded", function onPackCssReady(){
        document.removeEventListener("DOMContentLoaded", onPackCssReady);
        __packCssReadyHook = false;
        var current = packOf(get());
        if(current) ensurePackCss(current.css);
        reorderPackCss();
      });
    }
    return;
  }
  if(!el.parentNode){
    var h = document.head || document.getElementsByTagName("head")[0];
    if(h && h.appendChild) h.appendChild(el);
  }
}
/* 冷启动 link 插在全部基底 CSS 之后；DOM 未解析完时先挂 head 末尾，再将动态新增样式表置于主题 link 之前。 */
function reorderPackCss(){
  var el = document.getElementById("themepackCss"), h = document.head;
  if(!el || !h || el.parentNode !== h) return;
  var lastCss = null, children = h.children || [];
  for(var i = 0; i < children.length; i++){
    var c = children[i];
    if(c === el) continue;
    if(c.tagName === "LINK" && /stylesheet/i.test(c.rel || "")) lastCss = c;
    else if(c.tagName === "STYLE") lastCss = c;
  }
  if(lastCss && el.previousElementSibling !== lastCss) h.insertBefore(el, lastCss.nextSibling);
}
function removePackCss(){
  var el = document.getElementById("themepackCss");
  if(el && el.parentNode && el.parentNode.removeChild) el.parentNode.removeChild(el);
}
/* --pack-wall 会被主题段 CSS（assets/themes/<id>/theme.css）里的 var() 消费，相对 URL 会按
 * theme.css 所在目录解析，曾拼出 assets/themes/<id>/assets/themes/<id>/wall.webp 404。
 * 这里统一解析成绝对 URL（file:// 与 http(s) 均可），ceremony 测试桩无 baseURI 时保持原值。 */
function packWallUrl(u){
  if(!u) return "";
  try{
    if(typeof document !== "undefined" && document.baseURI && typeof URL === "function")
      return new URL(u, document.baseURI).href;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return u;
}
/* 换装：data-pack/data-logo 属性 + 包级 CSS 变量 + 懒加载当前主题段；广播 themepackchange */
function applyPack(d){
  var root = document.documentElement;
  var p = (!d.custom && THEME_PACKS[d.id]) ? THEME_PACKS[d.id] : null;
  if(p){
    root.setAttribute("data-pack", d.id);
    if(p.logo) root.setAttribute("data-logo", p.logo); else root.removeAttribute("data-logo");
    root.style.setProperty("--pack-wall", p.wall ? ("url(\"" + packWallUrl(p.wall) + "\")") : "none");
    if(p.avatar){
      root.style.setProperty("--asst-avatar", "url(\"" + p.avatar + "\")");
      root.setAttribute("data-asst-avatar", d.id);
    } else {
      root.style.setProperty("--asst-avatar", "none");
      root.removeAttribute("data-asst-avatar");
    }
    ensurePackCss(p.css);
    reorderPackCss();
  } else {
    /* 自定义主题 / 非包主题：整包摘除，不残留上一套的形态 */
    root.removeAttribute("data-pack");
    root.removeAttribute("data-logo");
    root.removeAttribute("data-asst-avatar");
    root.style.setProperty("--pack-wall", "none");
    root.style.setProperty("--asst-avatar", "none");
    removePackCss();
  }
  try{ if(document.dispatchEvent) document.dispatchEvent(new Event("themepackchange")); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return p ? d.id : "";
}
function get(){
  try{
    var id = localStorage.getItem(KEY);
    if(id && (THEMES.some(function(t){ return t.id === id; }) || customById(id))) return id;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "moye";
}
function def(id, _depth, arr){
  for(var i = 0; i < THEMES.length; i++) if(THEMES[i].id === id) return THEMES[i];
  if(!id || (_depth || 0) > 2) return THEMES[0]; /* P2 F-TH1 base 互指防无限递归 */
  var c = customById(id, arr);
  if(c){
    /* base 只允许内置主题，自定义互指直接回落默认 */
    var b = THEMES.some(function(t){ return t.id === c.base; }) ? def(c.base, (_depth || 0) + 1) : THEMES[0];
    return {id:c.id, name:c.name, desc:"自定义主题", light:!!b.light, vars:b.vars,
            wp:sanitizeWp(c.wp), font:c.font || "", custom:true, base:b.id};
  }
  return THEMES[0];
}
/* 当前实际生效的壁纸规格：自定义主题用自己的；内置主题看背景来源；
 * 主题包壁纸（kind:image）优先于主题默认渐变，用户自定义图（bgMode=custom）仍最优先 */
function effectiveWp(){
  return wallpaperFor(def(get()), getBgMode());
}
function wallpaperFor(d, bgMode){
  if(d.custom) return d.wp || {kind:"auto"};
  if(bgMode === "custom") return {kind:"upload"};
  var p = THEME_PACKS[d.id];
  if(p && p.wall) return {kind:"image", url:p.wall, pack:true};
  return d.wp || {kind:"auto"};
}
function renderTheme(d){
  var id = d.id;
  var root = document.documentElement;
  root.setAttribute("data-theme", d.custom ? d.base : id);
  var __bd = d.custom ? def(d.base) : d;
  if(__bd && __bd.light) root.setAttribute("data-light", "1"); else if(typeof root.removeAttribute === "function") root.removeAttribute("data-light");
  var vars = d.vars, k;
  for(k in vars){ if(Object.prototype.hasOwnProperty.call(vars, k)) root.style.setProperty(k, vars[k]); }
  root.style.setProperty("--muted-on-card", vars["--ink-dim"]);
  root.style.setProperty("--ink-on-accent", vars["--on-gold"]);
  root.style.setProperty("--ink-on-image", "var(--hero-ink)");
  try{ applyPack(d); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 原生部件跟随主题: color-scheme 让滚动条/表单控件按明暗渲染,
   * theme-color 让系统顶栏与页面底色一致; 明暗按 --bg 亮度判定。 */
  try{
    var bgm = /^#([0-9a-f]{6})$/i.exec(vars["--bg"] || "");
    if(bgm){
      var n = parseInt(bgm[1], 16);
      var lum = (0.2126 * (n >> 16 & 255) + 0.7152 * (n >> 8 & 255) + 0.0722 * (n & 255)) / 255;
      root.style.colorScheme = lum < 0.5 ? "dark" : "light";
      var meta = document.querySelector('meta[name="theme-color"]');
      if(meta) meta.setAttribute("content", vars["--bg"]);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function selectTheme(id){
  var d, previous, f;
  try{
    d = THEMES.some(function(t){ return t.id === id; }) ? def(id) : def(id, 0, readCustomForWrite());
    if(d.id !== id) return themeFailure("missing");
    if(d.custom && d.font){ previous = localStorage.getItem(KEY); f = fontDef(d.font); }
  }catch(e){ return themeFailure("read", e); }
  try{ localStorage.setItem(KEY, d.id); }
  catch(e){ return themeFailure("write", e); }
  if(f){
    try{ localStorage.setItem(FKEY, f.id); }
    catch(e){
      try{ if(previous === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, previous); }
      catch(rollbackError){
        renderTheme(d);
        var partial = themeFailure("partial", rollbackError);
        partial.changed = true;
        return partial;
      }
      return themeFailure("write", e);
    }
  }
  if(f) renderFont(f);
  renderTheme(d);
  /* 切主题不覆盖用户已选的「自定义壁纸」来源（bgMode=custom 保持）。 */
  return {ok:true, value:d.id};
}
function apply(id){
  var result = selectTheme(id);
  if(!result.ok && result.reason === "missing") result = selectTheme("moye");
  return result.ok ? result.value : null;
}
/* ============ 字体组（内置开源字体，@font-face 在 style.css） ============
 * 每组 = 标题衬线（--serif）+ 正文（--sans）的搭配；切换写 CSS 变量 + 持久化。
 * 字体子集口径与既有思源宋体一致：GB2312 常用字 + latin 片，woff2 内置离线可用。
 * 授权均为 SIL OFL 1.1，可随 App 分发，明细见 www/fonts/LICENSES.md。 */
var FKEY = "nd_fontset_v1";
var SANS_SYS = '-apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
var FONTSETS = [
  {id:"default", name:"默认", desc:"系统黑体正文 + 思源宋体标题",
   serif:'"Noto Serif SC","Songti SC",serif', sans:SANS_SYS},
  {id:"wenkai", name:"文楷", desc:"霞鹜文楷全文 · 楷体书卷气，长读舒适",
   serif:'"LXGW WenKai","Noto Serif SC","Songti SC",serif',
   sans:'"LXGW WenKai","PingFang SC","Microsoft YaHei",sans-serif'},
  {id:"songti", name:"宋体", desc:"思源宋体全文 · 正式排版感（含 400 正文重）",
   serif:'"Noto Serif SC","Songti SC",serif', sans:'"Noto Serif SC","Songti SC",serif'},
  {id:"maobi", name:"毛笔", desc:"马善政毛笔体标题 + 系统黑体正文",
   serif:'"Ma Shan Zheng","Noto Serif SC","Songti SC",serif', sans:SANS_SYS},
  {id:"deyi", name:"得意", desc:"得意黑标题（斜体海报感）+ 系统黑体正文",
   serif:'"Smiley Sans","Noto Serif SC",sans-serif', sans:SANS_SYS},
];
function fontDef(id){
  for(var i = 0; i < FONTSETS.length; i++) if(FONTSETS[i].id === id) return FONTSETS[i];
  return FONTSETS[0];
}
function getFont(){
  try{
    var id = localStorage.getItem(FKEY);
    if(id && FONTSETS.some(function(f){ return f.id === id; })) return id;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "default";
}
function renderFont(f){
  var root = document.documentElement;
  root.style.setProperty("--serif", f.serif);
  root.style.setProperty("--sans", f.sans);
}
function selectFont(id){
  var f = fontDef(id);
  try{ localStorage.setItem(FKEY, f.id); }
  catch(e){ return themeFailure("write", e); }
  renderFont(f);
  return {ok:true, value:f.id};
}
function applyFont(id){
  var result = selectFont(id);
  return result.ok ? result.value : null;
}
function init(){
  /* 首屏仅回放；一次读失败不能用默认值覆盖盘上的主题或字体。 */
  try{ renderTheme(def(get())); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ renderFont(fontDef(getFont())); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
return {THEMES: THEMES, get: get, def: def, apply: apply, init: init,
        WP_GRADIENTS: WP_GRADIENTS, wallpaperLabel: wallpaperLabel,
        getBgMode: getBgMode, setBgMode: setBgMode, effectiveWp: effectiveWp,
        listCustom: listCustom, saveCustom: saveCustom, removeCustom: removeCustom,
        saveCustomResult: saveCustomResult, removeCustomResult: removeCustomResult,
        selectTheme: selectTheme, selectFont: selectFont,
        prepareLegacyWallpaper: prepareLegacyWallpaper, confirmLegacyAppearance: confirmLegacyAppearance,
        safeWpUrl: safeWpUrl, sanitizeWp: sanitizeWp,
        FONTSETS: FONTSETS, getFont: getFont, fontDef: fontDef, applyFont: applyFont,
        THEME_PACKS: THEME_PACKS, packOf: packOf, applyPack: applyPack};
})();

/* 2026-12-09 修复：RP_TSHADOW / RP_MSGSTYLE 原误置于 RP_THEME 的 IIFE 内部，
 * 作用域困住、全局不可见——设置页两组选择器自 2026-11-23 起恒为空、点选无效，
 * 功能靠出厂默认（无框/柔）在跑。现移回顶层，与文件头注释的模块划分一致。 */
/* ============ 文字阴影（2026-11-23 用户要求可控） ============
 * 三档: off 关 / soft 柔(默认, 即原有效果) / strong 浓。
 * 只写 <html data-tshadow>, 具体影值在 ui42.css 的覆盖层里按档生效。 */
var RP_TSHADOW = (function(){
"use strict";
var KEY = "nd_tshadow_v1";
var LEVELS = [
  {id:"off", name:"关", desc:"不要任何文字阴影，字面最干净"},
  {id:"soft", name:"柔", desc:"默认 · 薄影托底，压壁纸时帮一把可读性"},
  {id:"strong", name:"浓", desc:"阴影加重，复杂壁纸上旁白/标题更跳得出来"},
];
function def(id){ for(var i = 0; i < LEVELS.length; i++) if(LEVELS[i].id === id) return LEVELS[i]; return LEVELS[1]; }
function get(){
  try{ var v = localStorage.getItem(KEY); if(v && def(v).id === v) return v; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "soft";
}
function apply(id, persist){
  var d = def(id);
  if(persist){ try{ localStorage.setItem(KEY, d.id); }catch(e){ console.warn('[fusheng]', e && e.message || e); return null; } }
  try{ document.documentElement.setAttribute("data-tshadow", d.id); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return d.id;
}
try{ apply(get(), false); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
return {LEVELS: LEVELS, get: get, apply: apply, def: def};
})();
/* ============ 对话样式（2026-11-23 用户拍板「丙」：三式可切换，默认无框） ============
 * frameless 无框(默认): 角色消息去框, 文字直接落在场景上(猫箱/Character.AI 路);
 * glass 毛玻璃: 半透明 + 背景模糊, 框融进壁纸(SillyTavern 路);
 * bubble 气泡: 原有金边气泡(基线 CSS 即此式, 本模块不加覆盖)。
 * 只写 <html data-msgstyle>, 覆盖层在 ui42.css。 */
var RP_MSGSTYLE = (function(){
"use strict";
var KEY = "nd_msgstyle_v1";
var LEVELS = [
  {id:"frameless", name:"无框", desc:"默认 · 角色的话直接落在场景上，只有名牌和文字，像读小说"},
  {id:"glass", name:"毛玻璃", desc:"半透明模糊，框还在但融进壁纸里"},
  {id:"bubble", name:"气泡", desc:"经典金边气泡，区分最分明"},
];
function def(id){ for(var i = 0; i < LEVELS.length; i++) if(LEVELS[i].id === id) return LEVELS[i]; return LEVELS[0]; }
function get(){
  try{ var v = localStorage.getItem(KEY); if(v && def(v).id === v) return v; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "frameless";
}
function apply(id, persist){
  var d = def(id);
  if(persist){ try{ localStorage.setItem(KEY, d.id); }catch(e){ console.warn('[fusheng]', e && e.message || e); return null; } }
  try{ document.documentElement.setAttribute("data-msgstyle", d.id); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return d.id;
}
try{ apply(get(), false); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
return {LEVELS: LEVELS, get: get, apply: apply, def: def};
})();
var RP_FONT = {SETS: RP_THEME.FONTSETS, get: RP_THEME.getFont, def: RP_THEME.fontDef, apply: RP_THEME.applyFont};

/* ============ 动效（2026-10-25 用户要求：几组可选 + 可调速） ============
 * 预设组决定「哪些动效在跑」，速度档决定「跑多快」：CSS 侧关键动画/过渡时长
 * 统一写成 calc(时长 * var(--anim-mult))，JS 只切 html[data-motion] 与 --anim-mult。
 * 本脚本在 head 执行，模块加载即应用持久化状态，进页无动效闪烁。 */
var RP_MOTION = (function(){
"use strict";
var KEY = "nd_motion_v1";
var PRESETS = [
  {id:"still", name:"静止", desc:"关掉全部动效，页面切换瞬时完成"},
  {id:"soft",  name:"柔和", desc:"默认 · 页面轻淡入、最新消息浮现、背景慢呼吸"},
  {id:"fluid", name:"灵动", desc:"进聊天时最近消息依次浮现，卡片错落入场"},
  {id:"vivid", name:"绚烂", desc:"灵动之上 · 页面缩放淡入、背景呼吸更明显、消息带轻缩放"}
];
/* 2026-11-24 动效调校重标定: 旧标定把 CSS 里写好的原始时长当作「快」(1.0),
 * 默认「标准」却是 1.8 —— 全场动效常年以 1.8 倍慢放, 真机观感黏滞廉价。
 * 新标定: 标准 = 1.0 (CSS 原始时长即设计意图), 慢/快在其两侧对称取档。
 * 存量只存速度 id, 重标定对所有人自动生效。 */
var SPEEDS = [
  {id:"slow", name:"慢",   mult:1.4},
  {id:"std",  name:"标准", mult:1},
  {id:"fast", name:"快",   mult:0.7},
  {id:"turbo",name:"极快", mult:0.45}
];
function presetDef(id){ for(var i = 0; i < PRESETS.length; i++) if(PRESETS[i].id === id) return PRESETS[i]; return PRESETS[1]; }
function speedDef(id){ for(var i = 0; i < SPEEDS.length; i++) if(SPEEDS[i].id === id) return SPEEDS[i]; return SPEEDS[1]; }
function defaultMotion(){
  /* 没存过：系统要求减少动态时默认静止，否则柔和 */
  var still = false;
  try{ still = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return {preset: still ? "still" : "soft", speed:"std"};
}
function loadStrict(){
  var raw = localStorage.getItem(KEY);
  if(raw == null || raw === "") return defaultMotion();
  var o = JSON.parse(raw);
  if(!o || typeof o !== "object" || Array.isArray(o) || presetDef(o.preset).id !== o.preset)
    throw new Error("动效配置格式损坏");
  return {preset:o.preset, speed:speedDef(o.speed).id};
}
function load(){ try{ return loadStrict(); }catch(e){ console.warn('[fusheng]', e && e.message || e); return defaultMotion(); } }
function apply(o, persist){
  var p = presetDef(o && o.preset), s = speedDef(o && o.speed);
  if(persist){
    try{ localStorage.setItem(KEY, JSON.stringify({preset:p.id, speed:s.id})); }
    catch(e){ console.warn('[fusheng]', e && e.message || e); return null; }
  }
  try{
    var root = document.documentElement;
    if(root){
      root.setAttribute("data-motion", p.id);
      if(typeof Event !== "undefined" && document.dispatchEvent) document.dispatchEvent(new Event("motionchange"));
      if(root.dataset) root.dataset.motion = p.id;
      if(root.style && root.style.setProperty) root.style.setProperty("--anim-mult", String(s.mult));
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return {preset:p.id, speed:s.id};
}
function get(){ return load(); }
function setPreset(id){ var o; try{ o = loadStrict(); }catch(e){ console.warn('[fusheng]', e && e.message || e); return null; } o.preset = presetDef(id).id; return apply(o, true); }
function setSpeed(id){ var o; try{ o = loadStrict(); }catch(e){ console.warn('[fusheng]', e && e.message || e); return null; } o.speed = speedDef(id).id; return apply(o, true); }
try{ apply(load(), false); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
return {PRESETS: PRESETS, SPEEDS: SPEEDS, get: get, apply: apply,
        setPreset: setPreset, setSpeed: setSpeed, presetDef: presetDef, speedDef: speedDef};
})();
