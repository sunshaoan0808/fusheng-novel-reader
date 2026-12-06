/* 统计型反 slop (2026-12-02): 补 soul_detone 的统计层。
 * detone 管「单条回复里的机械句式」(prompt 规则 + 确定性清洗)；本模块管
 * 「跨回复的复读」：口头禅短语在本次会话里反复出现、整句与前文重复。
 * 做法：每条 AI 回复落盘后 observe() 计数；下一次发送前 noteFor() 若发现
 * 某短语累计到 3 的倍数、或有整句复读，生成一条一次性文风提醒，经
 * extraPrompt 压尾给模型（消费即焚，不重复唠叨）。纯本地统计，零 LLM。
 * 存储 nd_slopstat_v1：按会话键（chatHistKey）分桶，上限 20 个会话、
 * 每会话句子表上限 240 条，超限淘汰最旧。 */
var RP_SLOPSTAT = (function(){
"use strict";

var KEY = "nd_slopstat_v1";
var WATCHLIST = ["嘴角微微上扬","嘴角勾起一抹","勾起一抹","眼中闪过一丝","眼底闪过一丝",
  "闪过一抹","一丝笑意","一抹弧度","深吸一口气","空气仿佛凝固","时间仿佛静止",
  "心中一动","心头一震","眉头微皱","微微一愣","不由自主地","嘴角噙着笑","似笑非笑",
  "意味深长地看","定定地看","久久没有说话","轻轻笑了一声","缓缓开口"];

function load(){
  try{ var d = JSON.parse(localStorage.getItem(KEY) || "{}"); return (d && typeof d === "object") ? d : {}; }
  catch(e){ return {}; }
}
function save(all){
  try{
    var keys = Object.keys(all).sort(function(a, b){ return (all[b].updatedAt || 0) - (all[a].updatedAt || 0); });
    keys.slice(20).forEach(function(k){ delete all[k]; });
    localStorage.setItem(KEY, JSON.stringify(all));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function bucket(all, key){
  var b = all[key];
  if(!b){ b = all[key] = { phrases: {}, noted: {}, sents: {}, repSents: [], turns: 0, updatedAt: 0 }; }
  b.phrases = b.phrases || {}; b.noted = b.noted || {}; b.sents = b.sents || {};
  b.repSents = b.repSents || [];
  return b;
}
function plainText(s){
  s = String(s == null ? "" : s);
  var cut = s.indexOf("【剧情选项】");
  if(cut >= 0) s = s.slice(0, cut);
  return s.replace(/<[^>]*>/g, "").replace(/[*#>`]/g, "");
}
function sentencesOf(text){
  return plainText(text).split(/[。！？…\n]+/).map(function(x){
    return x.replace(/[\s“”‘’「」『』（）()，、；：·—-]/g, "").trim();
  }).filter(function(x){ return x.length >= 10 && x.length <= 60; });
}

function observe(key, text){
  if(!key || !text) return;
  var all = load(), b = bucket(all, key);
  b.turns++; b.updatedAt = Date.now();
  var body = plainText(text);
  WATCHLIST.forEach(function(p){
    var c = 0, i = 0;
    while((i = body.indexOf(p, i)) >= 0){ c++; i += p.length; }
    if(c) b.phrases[p] = (b.phrases[p] || 0) + c;
  });
  sentencesOf(text).forEach(function(s){
    if(b.sents[s]){ if(b.repSents.indexOf(s) < 0 && b.repSents.length < 3) b.repSents.push(s); }
    b.sents[s] = (b.sents[s] || 0) + 1;
  });
  var sk = Object.keys(b.sents);
  if(sk.length > 240){ sk.slice(0, sk.length - 240).forEach(function(s){ delete b.sents[s]; }); }
  save(all);
}

function noteFor(key){
  if(!key) return "";
  var all = load(), b = all[key];
  if(!b) return "";
  var hot = [];
  Object.keys(b.phrases || {}).forEach(function(p){
    var c = b.phrases[p];
    if(c >= 3 && c % 3 === 0 && (b.noted || {})[p] !== c) hot.push({ p: p, c: c });
  });
  hot.sort(function(a, z){ return z.c - a.c; });
  hot = hot.filter(function(h, i){
    return !hot.some(function(o, j){ return j !== i && o.p.indexOf(h.p) >= 0; });
  }).slice(0, 2);
  var reps = (b.repSents || []).slice(0, 2);
  if(!hot.length && !reps.length) return "";
  hot.forEach(function(h){ b.noted[h.p] = h.c; });
  b.repSents = [];
  save(all);
  var parts = [];
  hot.forEach(function(h){ parts.push("「" + h.p + "」在本次对话已出现 " + h.c + " 次，换一种写法"); });
  reps.forEach(function(s){ parts.push("整句「" + s.slice(0, 18) + "…」与前文重复，避免复读"); });
  return "【文风提醒（系统统计）】" + parts.join("；") + "。";
}

function stats(key){
  var all = load(), b = all[key];
  if(!b) return { turns: 0, phrases: {}, repeats: 0 };
  return { turns: b.turns || 0, phrases: b.phrases || {},
    repeats: Object.keys(b.sents || {}).filter(function(s){ return b.sents[s] > 1; }).length };
}
function reset(key){
  var all = load(); delete all[key]; save(all);
}

return { observe: observe, noteFor: noteFor, stats: stats, reset: reset, WATCHLIST: WATCHLIST };
})();
