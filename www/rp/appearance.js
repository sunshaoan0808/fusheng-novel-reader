/* P2: 记忆转小说风格模板（+ 已退役的旧外观数据层与一次性迁移）
 * 旧「聊天壁纸 / 界面字体」（nd_appear_v1）已于 2026-12-03 外观归一废止：
 * 壁纸与字体全部归 RP_THEME（rp/theme.js），本文件底部 migrateAppearToTheme
 * 在启动早期把存量选择迁过去后清键。此处 WALLPAPERS/FONTS/getAppear/setAppear
 * 只作迁移数据源与既有测试的纯逻辑层保留，生产代码不再据此绘制任何外观。
 */
const RP_APPEAR = (function(){
"use strict";

var APPEAR_KEY = "nd_appear_v1";
var NOVEL_STYLE_KEY = "nd_novel_style";

function lsGet(k){
  try{ if(typeof localStorage === "undefined") return null; return localStorage.getItem(k); }catch(e){ return null; }
}
function lsSet(k, v){
  try{ if(typeof localStorage === "undefined") return; localStorage.setItem(k, v); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

/* ---- 聊天壁纸（已退役）：深色友好的古风渐变；渐变值已归 RP_THEME.WP_GRADIENTS，此表只作迁移数据源 ---- */
var WALLPAPERS = [
  {id: "none",    name: "无（默认）"},
  {id: "xuanmo",  name: "玄墨"},
  {id: "daiqing", name: "黛青"},
  {id: "zhejin",  name: "赭金"},
  {id: "zitan",   name: "紫檀"}
];
function validWallpaper(id){
  return WALLPAPERS.some(function(w){ return w.id === id; }) ? id : "none";
}

/* ---- 字体：系统默认 + 本地 serif/kai fallback 栈（不捆绑字体文件） ---- */
var FONTS = [
  {id: "system", name: "默认（聊天正文宋体，界面黑体）"}, /* v42：聊天正文默认走系统宋体栈，见 ui42.css 第 9 节 */
  {id: "song",   name: "宋体（书卷气）"},
  {id: "kai",    name: "楷体（手写感）"}
];
function validFont(id){
  return FONTS.some(function(f){ return f.id === id; }) ? id : "system";
}

function getAppear(){
  var o = {};
  try{ o = JSON.parse(lsGet(APPEAR_KEY)) || {}; }catch(e){ o = {}; }
  return {wallpaper: validWallpaper(o.wallpaper), font: validFont(o.font)};
}
function setAppear(patch){
  var cur = getAppear();
  if(patch && typeof patch.wallpaper !== "undefined") cur.wallpaper = validWallpaper(patch.wallpaper);
  if(patch && typeof patch.font !== "undefined") cur.font = validFont(patch.font);
  lsSet(APPEAR_KEY, JSON.stringify(cur));
  return cur;
}

/* ---- 记忆转小说风格模板：选择后写入 AI 润色 prompt ---- */
var MEMNOVEL_STYLES = {
  plain: {
    name: "白话直叙",
    desc: "现代白话，平实记录发生的事",
    prompt: "请把下面的记忆素材改写成一篇现代白话短篇小说。要求：语言平实直白，按时间顺序叙述；" +
      "保留原文中的关键事实、对话与情绪，不得虚构重大情节；分章节，每章有小标题。"
  },
  gufeng: {
    name: "古风雅致",
    desc: "文言雅致，章回体",
    prompt: "请把下面的记忆素材改写成一篇古风章回体小说。要求：语言雅致，略带文言韵味，" +
      "用「第某回」分回，每回有回目；保留原文中的关键事实、对话与情绪，不得虚构重大情节；" +
      "人物称谓与时代背景保持一致。"
  },
  drama: {
    name: "戏剧化",
    desc: "强冲突，快节奏",
    prompt: "请把下面的记忆素材改写成一篇戏剧化短篇小说。要求：强化冲突与悬念，开头即入戏，节奏明快；" +
      "用场景切换推进，每场有小标题；保留原文中的关键事实与人物关系，不得虚构重大情节；" +
      "情绪张力拉满，但不煽情过度。"
  }
};
function novelStyleKeys(){ return Object.keys(MEMNOVEL_STYLES); }
function getNovelStyle(){
  var k = lsGet(NOVEL_STYLE_KEY);
  return MEMNOVEL_STYLES[k] ? k : "plain";
}
function setNovelStyle(k){
  if(!MEMNOVEL_STYLES[k]) k = "plain";
  lsSet(NOVEL_STYLE_KEY, k);
  return k;
}
/* 风格写入导出 prompt：素材 + 风格指令 */
function novelStylePrompt(styleKey, material){
  var st = MEMNOVEL_STYLES[styleKey] || MEMNOVEL_STYLES.plain;
  return st.prompt + "\n\n记忆素材如下：\n" + String(material || "");
}

/* ---- 外观归一迁移（2026-12-03 用户拍板）：旧壁纸/字体 → RP_THEME，一次性 ----
 * 落点：旧 4 色渐变与 RP_THEME.WP_GRADIENTS 同名同值（玄墨/黛青/赭金/紫檀本来就是
 * 从旧表抄进主题系统的），迁为一张自定义主题快照——基底=当前主题色板、
 * wp={kind:"gradient", id:旧值}、font=映射后的字体组——与设置页「把当前外观
 * 存为主题」共用严格写入通道。字体 song→songti（思源宋体全文）、
 * kai→wenkai（霞鹜文楷全文）；system 不迁。主题和字体确认后先落完成标记，
 * 再清理旧键；清理失败时仅重试清理，不重放已确认的外观。
 * 本文件在 rp/theme.js 之后、首次 paintChatBg 之前执行。小说风格键独立，不动。 */
var APPEAR_MIG_KEY = "nd_appear_mig_v1";
var APPEAR_FONT_MAP = {song: "songti", kai: "wenkai"};
function migrateAppearToTheme(){
  try{
    if(typeof RP_THEME === "undefined" || !RP_THEME.prepareLegacyWallpaper) return;
    var raw = localStorage.getItem(APPEAR_KEY);
    if(raw === null) return; /* 不存在与读取抛错不是同一结果 */
    var marker = localStorage.getItem(APPEAR_MIG_KEY);
    var done = "v2:" + raw;
    if(marker === done){ localStorage.removeItem(APPEAR_KEY); return; }
    /* 旧版的 "1" 不保证成功。源仍在时重试；源已丢失则没有数据可恢复。 */
    var o = JSON.parse(raw);
    if(!o || typeof o !== "object" || Array.isArray(o) || !("wallpaper" in o || "font" in o) ||
       ("wallpaper" in o && validWallpaper(o.wallpaper) !== o.wallpaper) ||
       ("font" in o && validFont(o.font) !== o.font)) return;
    var wp = o.wallpaper || "none", font = APPEAR_FONT_MAP[o.font] || "", id;
    if(wp !== "none"){
      var gradient = RP_THEME.WP_GRADIENTS[wp];
      if(!gradient) return;
      var prepared = RP_THEME.prepareLegacyWallpaper("旧壁纸 · " + (gradient.name || wp), wp, font,
        wp + ":" + (o.font || "system"));
      if(!prepared.ok) return;
      id = prepared.value.id;
      font = prepared.value.font;
      if(prepared.value.select && !RP_THEME.selectTheme(id).ok) return;
      if(!prepared.value.select && font && !RP_THEME.selectFont(font).ok) return;
    }else if(font && !RP_THEME.selectFont(font).ok){ return; }
    if(!RP_THEME.confirmLegacyAppearance(id, wp, font)) return;
    localStorage.setItem(APPEAR_MIG_KEY, done);
    if(localStorage.getItem(APPEAR_MIG_KEY) === done) localStorage.removeItem(APPEAR_KEY);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

return {
  WALLPAPERS: WALLPAPERS, FONTS: FONTS, MEMNOVEL_STYLES: MEMNOVEL_STYLES,
  validWallpaper: validWallpaper, validFont: validFont,
  getAppear: getAppear, setAppear: setAppear,
  migrateToTheme: migrateAppearToTheme,
  novelStyleKeys: novelStyleKeys, getNovelStyle: getNovelStyle,
  setNovelStyle: setNovelStyle, novelStylePrompt: novelStylePrompt
};
})();

try{ RP_APPEAR.migrateToTheme(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
