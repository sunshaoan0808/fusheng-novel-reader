/* Unified reader over existing configuration keys. No storage migration. */
var LLM = (function(){
"use strict";
function read(k, fallback){ try{ return JSON.parse(localStorage.getItem(k) || "null") || fallback; }catch(e){ return fallback; } }
function assigned(role){
  if(typeof LLM_ROLES === "undefined") return null;
  if(typeof LLM_ROLES.getRoles !== "function") return LLM_ROLES.resolve(role);
  var a = LLM_ROLES.getRoles()[role];
  if(!a || !a.pid) return null;
  var p = LLM_ROLES.providerById(a.pid) || {};
  return {base:p.base || "", key:p.key || "", model:a.model || "", connName:p.name || "", provider:p.name || "", source:"role"};
}
function pair(custom, parent){
  return {base:custom.base || parent.base || "", key:custom.base ? (custom.key || "") : (parent.key || ""), model:custom.model || parent.model || "", source:custom.base ? "custom" : parent.source};
}
function resolve(role, ctx){
  role = role || "chat"; ctx = ctx || {};
  var old = read("nd_api_cfg_v1", {}), chat = assigned("chat") || {base:old.base || "",key:old.key || "",model:old.model || "",source:"legacy"};
  var r = assigned(role);
  if(!r){
    r = Object.assign({}, chat);
    if(role === "distill") { var d=read("nd_distill_llm",{}); r=pair({base:d.baseUrl,key:d.key,model:d.model},chat); }
    if(role === "image") r=pair({base:old.imgBase,key:old.imgKey,model:old.imgModel},chat);
    if(role === "tts") r.model=old.ttsModel || chat.model;
    var rp=read("nd_rp_cfg_v1",{});
    var models={assist:old.asstModel,assistBackup:old.asstBackup,summary:rp.summaryModel,director:rp.directorModel,ppa:rp.ppaModel,heartbeat:read("nd_hb_cfg",{}).model,diag:(function(){try{return localStorage.getItem("nd_ailog_model") || "";}catch(e){return "";}})()};
    if(models[role]) r.model=models[role];
  }
  function binding(value){
    if(typeof value === "string") return read("nd_api_profiles",[]).filter(function(p){return p.name===value;})[0];
    return value;
  }
  var chatBinding=binding(ctx.chat), soulBinding=binding(ctx.soul || ctx.profile);
  if(chatBinding && typeof chatBinding === "object") r=pair(chatBinding,r);
  if(soulBinding && typeof soulBinding === "object") r=pair(soulBinding,r);
  r.role=role; r.connName=r.connName || r.provider || "";
  return r;
}
function syncChat(c){
  if(typeof LLM_ROLES === "undefined") return true;
  var pid=LLM_ROLES.addProvider({name:"对话连接",base:c.base,key:c.key,models:read("nd_models",[])});
  return LLM_ROLES.setRole("chat",pid,c.model);
}
function config(){ return Object.assign({},read("nd_api_cfg_v1",{}),resolve("chat")); }
return {resolve:resolve,syncChat:syncChat,config:config};
})();
function llmNeedCfg(role){
  var names={chat:"对话",distill:"小说整理",assist:"小助手",tts:"朗读",image:"配图",summary:"记忆摘要",director:"导演",ppa:"剧情推进",heartbeat:"心跳",diag:"诊断"};
  var msg="还没设置" + (names[role] || "对话") + "模型";
  var action={label:"去设置",text:"去设置",onClick:function(){ if(typeof setNav === "function") setNav("settings","api"); }};
  if(typeof rpToast === "function") rpToast(msg,action);
  return msg + "，请去设置补地址、Key 和模型";
}
