/* 行囊与任务（2026-12-02 缺口 #4 补件）：给自由聊天补「玩家自己的账本」。
 * - 任务日志：玩家自记的目标（北极星），未完成的会注入对话提示，AI 知道你在做什么。
 * - 通用背包：单聊/群聊的随身物品（穿越模式用世界状态自带的物品，不走这里），
 *   注入对话提示，AI 知道你带着什么。
 * 纯本地存储 nd_bagq_v1，按会话键（chatHistKey）分桶，上限 20 个会话。
 * 注入行有长度上限，避免账本挤占上下文。 */
var RP_BAGQ = (function(){
"use strict";

var KEY = "nd_bagq_v1";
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
function bucket(all, key, create){
  var b = all[key];
  if(!b && create){ b = all[key] = { bag: [], quests: [], updatedAt: 0 }; }
  if(b){ b.bag = Array.isArray(b.bag) ? b.bag : []; b.quests = Array.isArray(b.quests) ? b.quests : []; }
  return b || { bag: [], quests: [] };
}
function touch(all, key){ var b = bucket(all, key, true); b.updatedAt = Date.now(); save(all); return b; }

/* ---------- 任务 ---------- */
function quests(key){ return bucket(load(), key, false).quests.slice(); }
function addQuest(key, title){
  title = String(title || "").trim().slice(0, 60);
  if(!key || !title) return null;
  var all = load(), b = touch(all, key);
  var q = { id: "q" + Date.now().toString(36) + Math.floor(Math.random() * 1e4), title: title, done: false, ts: Date.now() };
  b.quests.push(q); save(all);
  return q;
}
function setQuestDone(key, id, done){
  var all = load(), b = bucket(all, key, false);
  var q = b.quests.filter(function(x){ return x.id === id; })[0];
  if(!q) return false;
  q.done = !!done; touch(all, key); save(all); return true;
}
function delQuest(key, id){
  var all = load(), b = bucket(all, key, false);
  var n0 = b.quests.length;
  b.quests = b.quests.filter(function(x){ return x.id !== id; });
  if(b.quests.length === n0) return false;
  touch(all, key); save(all); return true;
}
/* ---------- 背包 ---------- */
function bag(key){ return bucket(load(), key, false).bag.slice(); }
function addItem(key, name, n, note){
  name = String(name || "").trim().slice(0, 30);
  if(!key || !name) return null;
  var all = load(), b = touch(all, key);
  var it = { id: "i" + Date.now().toString(36) + Math.floor(Math.random() * 1e4),
    name: name, n: Math.max(1, Math.min(999, parseInt(n, 10) || 1)), note: String(note || "").trim().slice(0, 40) };
  b.bag.push(it); save(all);
  return it;
}
function delItem(key, id){
  var all = load(), b = bucket(all, key, false);
  var n0 = b.bag.length;
  b.bag = b.bag.filter(function(x){ return x.id !== id; });
  if(b.bag.length === n0) return false;
  touch(all, key); save(all); return true;
}
/* ---------- 注入行 ---------- */
function questLine(key){
  var act = quests(key).filter(function(q){ return !q.done; }).slice(0, 5);
  if(!act.length) return "";
  return "【当前任务】" + act.map(function(q, i){ return (i + 1) + "、" + q.title; }).join("；");
}
function bagLine(key){
  var items = bag(key).slice(0, 8);
  if(!items.length) return "";
  return "【随身物品】" + items.map(function(it){
    return it.name + (it.n > 1 ? "×" + it.n : "") + (it.note ? "（" + it.note + "）" : "");
  }).join("、");
}
function promptBlock(key){
  return [questLine(key), bagLine(key)].filter(Boolean).join("\n");
}

return { quests: quests, addQuest: addQuest, setQuestDone: setQuestDone, delQuest: delQuest,
  bag: bag, addItem: addItem, delItem: delItem,
  questLine: questLine, bagLine: bagLine, promptBlock: promptBlock };
})();
