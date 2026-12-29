/* 剧情计划 (2026-12-02): 用户与小助手商量好的剧情走向, 钉在某个聊天上,
 * 此后每一轮生成都把计划注入系统提示, 直到改版或清除。
 * 与 Push Story 的区别: Push 是一次性推进指令; 计划是持续性的导演备忘。
 * 存储: localStorage nd_plotplan_v1 = { <chatId>: {text, ts} }
 * chatId 口径与 Push Story 一致: 单聊/群聊 = chatKey(runId, name), 穿越 = nd_travchat_<travId>。 */
var RP_PLOTPLAN = (function(){
"use strict";
var KEY = "nd_plotplan_v1";
function all(){
  var raw = localStorage.getItem(KEY);
  if(raw === null) return {};
  var o = JSON.parse(raw);
  if(!o || typeof o !== 'object' || Array.isArray(o)) throw Error('剧情计划表异常');
  return o;
}
function saveAll(o){
  try{ localStorage.setItem(KEY, JSON.stringify(o)); return true; }catch(e){ return false; }
}
function get(id){
  try{ return getStrict(id); }catch(e){ return null; }
}
function getStrict(id){
  if(!id) return null;
  var p = all()[id];
  return (p && p.text) ? p : null;
}
function set(id, text){
  if(!id) return false;
  try{
    var o = all();
    o[id] = {text: String(text || ""), ts: Date.now()};
    return saveAll(o);
  }catch(e){ return false; }
}
function clear(id){
  if(!id) return false;
  try{
    var o = all();
    delete o[id];
    return saveAll(o);
  }catch(e){ return false; }
}
/* 每轮生成前注入 (不消耗, 持续生效) */
function injectPrompt(id){
  var p = get(id);
  if(!p) return "";
  return "【剧情计划·用户与助手商定，必须遵循】\n" + p.text + "\n" +
    "（按这个走向推进接下来的剧情；不要提前泄露计划里没到的后续，用户临场的新指令优先于计划。）";
}
return {get: get, getStrict: getStrict, set: set, clear: clear, injectPrompt: injectPrompt, KEY: KEY};
})();
