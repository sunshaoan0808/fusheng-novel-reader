/* 酒馆卡内嵌 HTML 面板降级（RP_TAVERN_SKIN）：
 * 酒馆卡常把状态栏/选项/主页写成 fenced HTML + 内联脚本；按安全边界不执行脚本，
 * 这里只做静态提取 + 折叠展示，避免把整段 HTML 当代码块糊在聊天里。
 * 同时识别「【主页】」这类由 HTML 菜单替换的占位开场，供开场选择器跳过。 */
(function(root){
"use strict";
function __skinTextEsc(s){
  var t = String(s == null ? "" : s);
  if(typeof root !== "undefined" && root && typeof root.escH === "function") return root.escH(t);
  return t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}
function decodeEntities(s){
  return String(s || "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x([0-9a-f]+);/gi, function(_, h){ try{ return String.fromCharCode(parseInt(h, 16)); }catch(e){ return ""; } }).replace(/&#(\d+);/g, function(_, n){ try{ return String.fromCharCode(parseInt(n, 10)); }catch(e){ return ""; } });
}
function stripTags(html){
  var s = String(html || "");
  s = s.replace(/<script\b[\s\S]*?<\/script\s*>/gi, " ").replace(/<style\b[\s\S]*?<\/style\s*>/gi, " ");
  s = s.replace(/<!--[\s\S]*?-->/g, " ");
  s = s.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, "\n");
  s = s.replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);
  s = s.replace(/[ \t\f]+/g, " ").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return s;
}
function htmlKind(html){
  var s = String(html || "");
  if(/switchToOpening\s*\(|开启故事|角色简介/i.test(s)) return "menu";
  if(/StatusPlaceHolder|状态栏|心理防线|掌控值|抵抗值/i.test(s)) return "status";
  if(/<options\b|快速回复选项|roleplay_options/i.test(s)) return "options";
  return "html";
}
var LABEL = { menu: "酒馆卡主页", status: "酒馆卡状态栏", options: "酒馆卡选项面板", html: "酒馆卡内嵌 HTML" };
function blockHtml(kind, text){
  return '<details class="zone-fold tp-skin" data-tavern-skin="' + __skinTextEsc(kind) + '" style="margin:8px 0;padding:6px 9px;border-left:2px solid var(--gold-soft,#b79a63);background:rgba(0,0,0,.04);border-radius:6px">'
    + '<summary style="cursor:pointer;font-size:calc(12px * var(--fs));opacity:.8">🃏 ' + __skinTextEsc(LABEL[kind] || LABEL.html) + '（内嵌页面 · 不执行卡内脚本）</summary>'
    + '<div class="zone-body" style="white-space:pre-wrap;font-size:calc(13px * var(--fs));opacity:.86;margin-top:6px">' + __skinTextEsc(text) + '</div></details>';
}
/* 把文本中的 fenced HTML（```html ... ``` 或 ``` 后紧跟 <!DOCTYPE html>）替换成占位符。
 * 返回 {text, blocks:[html]}；未命中时原样返回。 */
function subMacros(t, opts){
  t = String(t == null ? "" : t);
  if(!opts) return t;
  var un = String(opts.userName || "你"), cn = String(opts.charName || "");
  return t.replace(/\{\{\s*user\s*\}\}/gi, un).replace(/\{\{\s*char\s*\}\}/gi, cn || "角色");
}
function prepare(text, opts){
  var s = String(text == null ? "" : text);
  if(s.indexOf("```") < 0) return { text: s, blocks: [] };
  var blocks = [], out = "", last = 0, idx = 0;
  var re = /```(?:html)?[ \t]*\r?\n([\s\S]*?)```/gi;
  var m;
  while((m = re.exec(s))){
    var inner = m[1] || "";
    if(!/<(?:!doctype\s+html|html|body|style|div|section)\b/i.test(inner) || inner.length < 60) continue;
    out += s.slice(last, m.index);
    var kind = htmlKind(inner);
    var txt = subMacros(stripTags(inner), opts).slice(0, 600);
    if(!txt) txt = "（卡内页面只有脚本/样式，无静态文本）";
    out += "@@TAVERNSKIN" + idx + "@@";
    blocks.push(blockHtml(kind, txt));
    idx++;
    last = re.lastIndex;
  }
  out += s.slice(last);
  /* 酒馆卡 replaceString 可能被导入上限截断，结尾 ``` 丢失；只要开围栏后是
   * HTML 文档，也按内嵌面板折叠，避免半个 HTML 当代码块露出。 */
  (function(){
    var whole = out;
    var om = /```(?:html)?[ \t]*\r?\n([\s\S]*)$/i.exec(whole);
    if(!om) return;
    var inner = om[1] || "";
    if(!/<(?:!doctype\s+html|html|body|style|div|section)\b/i.test(inner) || inner.length < 60) return;
    var kind = htmlKind(inner);
    var txt = subMacros(stripTags(inner), opts).slice(0, 600);
    if(!txt) txt = "（卡内页面只有脚本/样式，无静态文本）";
    out = whole.slice(0, om.index) + "@@TAVERNSKIN" + blocks.length + "@@";
    blocks.push(blockHtml(kind, txt));
  })();
  if(!blocks.length) return { text: s, blocks: [] };
  return { text: out.replace(/\n{3,}/g, "\n\n").trim(), blocks: blocks };
}
/* 判断卡片首句是否为「HTML 菜单占位」：短括号占位（如【主页】）+ 有 alt 开场 + 有匹配该句的 HTML 替换正则。 */
function isHtmlMenuPlaceholder(greeting, card){
  var g = String(greeting == null ? "" : greeting).trim();
  if(!g || g.length > 24) return false;
  if(!/^【[^】]{1,12}】$/.test(g)) return false;
  var alts = (card && Array.isArray(card.altGreetings)) ? card.altGreetings : [];
  if(alts.length < 1) return false;
  var rs = (card && Array.isArray(card.regexScripts)) ? card.regexScripts : [];
  for(var i = 0; i < rs.length; i++){
    var r = rs[i]; if(!r || r.disabled) continue;
    var find = String(r.findRegex || "");
    if(find.indexOf(g) < 0) continue;
    var rep = String(r.replaceString || "");
    if(/```(?:html)?|\<!DOCTYPE html\>|\<html\b/i.test(rep) && rep.length > 300) return true;
  }
  return false;
}
var api = { prepare: prepare, subMacros: subMacros, stripTags: stripTags, htmlKind: htmlKind, isHtmlMenuPlaceholder: isHtmlMenuPlaceholder };
if(root) root.RP_TAVERN_SKIN = api;
if(typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
