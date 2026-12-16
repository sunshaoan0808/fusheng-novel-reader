/* RP_TEMPORAL: Chronos 式时序感知检索 v1（防角色"提前知道剧本"）。
* 故事进度 S（回目）存 nd_storytime_<chatId>；similar 池只取 ch <= S 的事件，
* 以【往事】块注入，并明确告知 AI 不得提及 S 之后的事。无日历/非红楼/关闭时静默跳过。 */
var RP_TEMPORAL = (function(){
"use strict";
/* 日历用 <script> 懒加载（file:// 真机 WebView 里 fetch 不支持 file: 协议，原先 fetch
 * data/event_calendar.json 恒失败——往事注入整段不可用；该文件是 app 里现成的同一份
 * 红楼事件日历，穿越事件选择器 loadEventCal 也用它）。 */
var CAL_SCRIPT = "data/event_calendar_honglou_full.js";
var CAL_GLOBAL = "__EVENTCAL_honglou_full";
var NOVEL = "红楼梦";
var TOP_N = 5;

/* timeline_stage -> 回目映射（近似值，依据通行本回目常识；如实标注近似） */
var STAGE_MAP = [
[/黛玉入府/, 3], /* 第三回：林黛玉进荣国府 */
[/协理宁国府/, 14], /* 第十三回：王熙凤协理宁国府 */
[/家塾/, 9], /* 第九回：宝玉秦钟入家塾 */
[/二进荣国府/, 39], /* 第三十九回：刘姥姥二进荣国府 */
[/诗社/, 37], /* 第三十七回：海棠诗社 */
[/怡红院/, 30], /* 约第三十回前后：宝玉居怡红院（近似） */
[/大观园/, 25] /* 约第二十五回前后：大观园入住（近似） */
];
var DEFAULT_CH = 25;

function clampCh(n){ n = parseInt(n, 10); if(isNaN(n)) return DEFAULT_CH; return Math.max(1, Math.min(120, n));}
function storeKey(chatId){ return "nd_storytime_" + chatId;}

function defaultChapter(card){
try{
var ts = String((card && card.fields && card.fields.timeline_stage) || "");
for(var i = 0; i < STAGE_MAP.length; i++) if(STAGE_MAP[i][0].test(ts)) return STAGE_MAP[i][1];
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return DEFAULT_CH;
}
/* 返回 {chapter, manual} */
function getS(chatId, card){
try{
var raw = localStorage.getItem(storeKey(chatId));
if(raw!= null){
var v = JSON.parse(raw);
if(v && v.chapter!= null) return {chapter: clampCh(v.chapter), manual: true};
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return {chapter: defaultChapter(card), manual: false};
}
function setS(chatId, chapter){
var c = clampCh(chapter);
try{ localStorage.setItem(storeKey(chatId), JSON.stringify({chapter: c}));}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return c;
}
function fmtChapter(ch){ return "第" + ch + "回";}

function enabled(){
try{
if(typeof getRpCfg === "function"){ var c = getRpCfg(); return c.temporal!== false;}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return true;
}

/* 事件字段双形态：内置完整日历（summary/subject/characters/chapter）与测试/旧紧凑
 * 日历（s/sub/c/ch）。统一在读取处兼容，避免为一套字段名复制 3000 条事件。 */
function evCh(ev){ return (ev.chapter != null) ? ev.chapter : ev.ch; }
function evSummary(ev){ return (ev.summary != null) ? ev.summary : ev.s; }
function evSub(ev){ return (ev.subject != null) ? ev.subject : ev.sub; }
function evChars(ev){ return ev.characters || ev.c || []; }

var _cal = null, _loading = null, _failed = false;
/* 失败只降级 + 一次 console.warn（不弹用户提示、不每次发消息重试）：
 * 往事注入是增强项，日历缺失不该变成聊天里的错误刷屏。 */
function loadCalendar(){
if(_cal) return Promise.resolve(_cal);
if(_failed) return Promise.resolve(null);
if(_loading) return _loading;
if(typeof document === "undefined" || !document.createElement) return Promise.resolve(null);
_loading = new Promise(function(resolve){
var cal = null;
try{ cal = (typeof window !== "undefined") ? window[CAL_GLOBAL] : null; }catch(e){ cal = null; }
if(cal && cal.events){ resolve(cal.events); return; }
var s = document.createElement("script");
s.src = CAL_SCRIPT;
s.onload = function(){
  var d = null;
  try{ d = window[CAL_GLOBAL]; }catch(e){ d = null; }
  resolve(d && d.events ? d.events : null);
};
s.onerror = function(){ resolve(null); };
(document.head || document.documentElement).appendChild(s);
}).then(function(events){
_loading = null;
if(events && events.length){ _cal = events; return _cal; }
if(!_failed){ _failed = true; console.warn("[fusheng] 事件日历不可用，往事注入本次降级"); }
return null;
});
return _loading;
}
function calendarFor(novel){
if(novel!== NOVEL) return Promise.resolve(null);
return loadCalendar();
}
/* 测试/诊断用：直接注入日历数据，绕过加载 */
function _setCalendarForTest(arr){ _cal = arr; _failed = false; _loading = null; }

/* 关键词打分：字符 bigram 重叠 + 人名加权；纯 JS，单机零依赖 */
function bigrams(s){
var m = {}, i, b;
s = String(s || "");
for(i = 0; i < s.length - 1; i++){ b = s.substr(i, 2); m[b] = (m[b] || 0) + 1;}
return m;
}
function scoreEvent(ev, textBi, text){
var s = 0, i, c;
var sub = evSub(ev);
var ebi = bigrams((evSummary(ev) || "") + (sub || ""));
for(var b in ebi){ if(textBi[b]) s += Math.min(ebi[b], textBi[b]);}
if(sub && text.indexOf(sub) >= 0) s += 6;
var chars = evChars(ev);
for(i = 0; i < chars.length && i < 5; i++){ c = chars[i]; if(c && text.indexOf(c) >= 0) s += 4;}
return s;
}
function est(s){
try{ if(typeof RP_MEM!== "undefined" && RP_MEM.estTokens) return RP_MEM.estTokens(s);}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return Math.max(1, Math.ceil(String(s || "").length / 1.6));
}

/* 主入口：返回 {chapter, manual, text(完整【往事】块), items, future}；不可用时返回 null（静默跳过） */
async function retrieveTemporal(chatId, card, novel, recentTexts, topN, maxChapter){
if(!enabled()) return null;
var st = getS(chatId, card);
var S = st.chapter;
/* 2026-12-16 章节门: 默认按第1章(截到章节进度切点), 不取之后的时线事件 */
if(typeof maxChapter === "number" && maxChapter > 0) S = Math.min(S, maxChapter);
var cal = await calendarFor(novel);
if(!cal ||!cal.length) return null;
var text = (recentTexts || []).join("\n");
if(!String(text).trim()) return null;
var textBi = bigrams(text);
var scored = [], future = 0, i, ev;
for(i = 0; i < cal.length; i++){
ev = cal[i];
var evc = evCh(ev);
if(typeof maxChapter === "number" && maxChapter > 0 && (evc == null || evc > maxChapter)){ future++; continue;}
if(evc > S){ future++; continue;}
var sc = scoreEvent(ev, textBi, text);
if(sc > 0) scored.push({ev: ev, sc: sc});
}
scored.sort(function(a, b){ return b.sc - a.sc;});
var top = scored.slice(0, topN || TOP_N);
var name = (card && card.name) || "角色";
var head = "【往事】（以下为" + name + "在" + fmtChapter(S) + "及之前已知的事；"
+ fmtChapter(S) + "之后发生的事角色一概不知，叙述中绝不得提及、暗示或预告）";
if(!top.length) return {chapter: S, manual: st.manual, text: "", items: 0, future: future};
var lines = top.map(function(x){
return "（第" + evCh(x.ev) + "回）" + String(evSummary(x.ev)).slice(0, 72);
});
return {chapter: S, manual: st.manual, text: head + "\n" + lines.join("\n"), items: top.length, future: future};
}

/* 人物词汇表（APEX-MEM 人物→事件索引用）：日历 c 数组已归一化的人名去重；未加载时返回空数组 */
function persons(){
  var out = [], seen = {};
  try{
    (_cal || []).forEach(function(ev){
      (evChars(ev)).forEach(function(c){
        c = String(c || "");
        if(c && !seen[c]){ seen[c] = 1; out.push(c); }
      });
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return out;
}

return {
getS: getS, setS: setS, clampCh: clampCh, defaultChapter: defaultChapter,
fmtChapter: fmtChapter, enabled: enabled, persons: persons,
calendarFor: calendarFor, retrieveTemporal: retrieveTemporal,
_setCalendarForTest: _setCalendarForTest, _STAGE_MAP: STAGE_MAP
};
})();
