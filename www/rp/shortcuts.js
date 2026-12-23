/* 本地快捷指令（RP_SHORTCUTS）：以 / 开头的命令在客户端执行，不写入聊天历史、
 * 不进入模型 prompt、不调用 LLM。只提供无副作用或显式本地状态动作。 */
(function(root){
"use strict";
var LIST = [
  { id: "help", aliases: ["帮助", "?"], desc: "/help — 查看可用本地快捷指令", run: function(){
      return "本地快捷指令（不写聊天、不进 prompt）：\n"
        + "/help — 本帮助\n/status — 查看当前聊天/穿越世界状态\n/time [天数] — 推进穿越世界时间（默认 1 天）\n"
        + "以 / 开头且未命中的文本仍按普通消息发送。";
    } },
  { id: "status", aliases: ["状态"], desc: "/status — 查看当前聊天/世界状态", run: function(ctx){
      var L = [];
      ctx = ctx || {};
      if(ctx.mode) L.push("模式：" + ctx.mode);
      if(ctx.name) L.push("角色：" + ctx.name);
      var trav = ctx.trav || null;
      if(trav && typeof trav === "object"){
        try{
          var wt = (typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE.worldTickFor)
            ? RP_TRAVERSE.worldTickFor(trav) : (trav.worldTick || null);
          if(wt){
            if(wt.clock && wt.clock.day != null) L.push("世界日：" + wt.clock.day);
            if(wt.events) {
              var evs = Object.keys(wt.events).length || (Array.isArray(wt.events) ? wt.events.length : 0);
              L.push("事件数：" + evs);
            }
            if(trav.plotrunId) L.push("plotrun：" + trav.plotrunId);
          }
        }catch(e){ L.push("世界状态读取受限"); }
      } else if(ctx.mode === "traverse"){ L.push("（尚未读取到穿越世界状态）"); }
      return L.length ? L.join("\n") : "当前没有可显示的状态。";
    } },
  { id: "time", aliases: ["推进", "advance"], desc: "/time [天数] — 推进穿越世界时间", run: function(ctx, arg){
      ctx = ctx || {};
      var n = Math.max(1, Math.min(30, parseInt(String(arg || "1").replace(/[^0-9]/g, ""), 10) || 1));
      if(!ctx.trav) return "当前不在穿越世界，无法推进时间。";
      if(typeof RP_TRAVERSE === "undefined" || typeof RP_TRAVERSE.advanceWorldDay !== "function")
        return "世界推进模块不可用。";
      var r = null;
      try{ r = RP_TRAVERSE.advanceWorldDay(ctx.trav, n, "shortcut", {}); }catch(e){ return "推进失败：" + (e && e.message || e); }
      var day = "";
      try{ var t2 = RP_TRAVERSE.get && RP_TRAVERSE.get(ctx.trav.id); var wt = t2 && (RP_TRAVERSE.worldTickFor ? RP_TRAVERSE.worldTickFor(t2) : t2.worldTick); if(wt && wt.clock) day = "（世界日 " + wt.clock.day + "）"; }catch(e){}
      return "已推进 " + n + " 天" + day + "。" + (r && r.changed ? "事件状态有变化。" : "");
    } }
];
function norm(text){
  var s = String(text == null ? "" : text).trim();
  if(!s || (s.charAt(0) !== "/" && s.charAt(0) !== "／")) return null;
  s = s.slice(1).trim();
  if(!s) return null;
  var i = s.search(/\s/);
  var cmd = (i < 0 ? s : s.slice(0, i)).toLowerCase();
  var arg = i < 0 ? "" : s.slice(i + 1).trim();
  return { cmd: cmd, arg: arg };
}
function find(cmd){
  cmd = String(cmd || "").toLowerCase();
  for(var i = 0; i < LIST.length; i++){
    var c = LIST[i];
    if(c.id.toLowerCase() === cmd) return c;
    if(c.aliases && c.aliases.some(function(a){ return String(a).toLowerCase() === cmd; })) return c;
  }
  return null;
}
function parse(text){
  var p = norm(text); if(!p) return null;
  var c = find(p.cmd); if(!c) return null;
  return { id: c.id, arg: p.arg, raw: text };
}
/* 尝试执行本地指令；命中返回 true 并调用 toast（可选），未命中返回 false（按普通消息发送）。 */
function tryRun(text, ctx, toastFn){
  var p = parse(text);
  if(!p) return false;
  var c = find(p.id);
  var out = "";
  try{ out = c.run(ctx || {}, p.arg) || ""; }catch(e){ out = "快捷指令执行失败：" + (e && e.message || e); }
  if(out && typeof toastFn === "function") toastFn(out);
  else if(out && typeof root !== "undefined" && root && typeof root.rpToast === "function") root.rpToast(out);
  return true;
}
function register(cmd){ if(cmd && cmd.id && !find(cmd.id)) LIST.push(cmd); return true; }
function list(){ return LIST.map(function(c){ return {id:c.id, desc:c.desc}; }); }
var api = { parse: parse, tryRun: tryRun, register: register, list: list };
if(root) root.RP_SHORTCUTS = api;
if(typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
