/* RP_ADULT：成人票（模式/票序/提示词），仅限成年人且双方自愿的成人向内容。
 * 借鉴 SevenDaysCal 的「票」机制，独立实现；不保存任何成人正文，不改聊天历史。
 * 配置：nd_rp_adult_cfg_v1 = {mode:"off"|"mixed"|"dominant", updatedAt}。
 */
var RP_ADULT = (function(){
  "use strict";
  var CFG_KEY = "nd_rp_adult_cfg_v1";
  var MODES = ["off", "mixed", "dominant"];
  var TARGET = { off: 0, mixed: 0.3, dominant: 0.7 };
  var PLAN_LEN = 14;
  var LABELS = { off: "关闭", mixed: "混合（约 30% 成人票）", dominant: "主导（约 70% 成人票）" };
  function _ls(){ try{ return (typeof localStorage !== "undefined" && localStorage) ? localStorage : null; }catch(e){ return null; } }
  function _nowIso(){ return new Date().toISOString(); }
  function normalizeMode(m){ m = String(m || "").trim(); return MODES.indexOf(m) >= 0 ? m : "off"; }
  function normalizeCfg(raw){
    var src = (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
    return { mode: normalizeMode(src.mode), updatedAt: (typeof src.updatedAt === "string" && src.updatedAt) ? src.updatedAt : "" };
  }
  function loadCfg(){
    var ls = _ls();
    try{
      var raw = ls ? ls.getItem(CFG_KEY) : null;
      return normalizeCfg(raw ? JSON.parse(raw) : null);
    }catch(e){ return normalizeCfg(null); }
  }
  function saveCfg(cfg){
    var out = normalizeCfg(cfg);
    out.updatedAt = _nowIso();
    try{ var ls = _ls(); if(ls) ls.setItem(CFG_KEY, JSON.stringify(out)); }catch(e){}
    return out;
  }
  function adultCount(mode, count){
    mode = normalizeMode(mode);
    count = Math.max(1, Math.min(60, parseInt(count, 10) || PLAN_LEN));
    if(mode === "off") return 0;
    var n = Math.round(count * TARGET[mode]);
    return Math.max(1, Math.min(count, n));
  }
  /* 生成固定 14 轮票序；成人票均匀分布，便于界面预览与每轮确定性取票。 */
  function ticketPlan(mode, count){
    mode = normalizeMode(mode);
    count = Math.max(1, Math.min(60, parseInt(count, 10) || PLAN_LEN));
    var n = adultCount(mode, count);
    var out = [];
    for(var i = 0; i < count; i++){
      var isAdult = false;
      if(n > 0) isAdult = Math.floor((i + 1) * n / count) > Math.floor(i * n / count);
      out.push({
        id: "ADULT-TICKET-" + (i < 9 ? "0" : "") + (i + 1),
        index: i + 1,
        pool: isAdult ? "adult" : "daily",
        adult: isAdult
      });
    }
    return out;
  }
  function ticketAt(mode, index, count){
    var plan = ticketPlan(mode, count || PLAN_LEN);
    if(!plan.length) return null;
    var i = parseInt(index, 10);
    if(!isFinite(i) || i < 0) i = 0;
    return plan[i % plan.length];
  }
  function assistantTurns(history){
    if(!Array.isArray(history)) return 0;
    var n = 0;
    for(var i = 0; i < history.length; i++){
      var m = history[i];
      if(m && m.role === "assistant" && !m.ghost) n++;
    }
    return n;
  }
  function ticketForHistory(mode, history){
    return ticketAt(mode, assistantTurns(history));
  }
  function buildPrompt(mode, ticket){
    mode = normalizeMode(mode);
    if(mode === "off") return "";
    var t = ticket || ticketAt(mode, 0);
    var lines = [
      "【成人票模式 · 仅限成年人】",
      "本场为成年角色之间的成人向角色扮演。所有参与者必须均为成年人且明确、持续自愿；角色可随时拒绝、暂停或停止。禁止未成年人、非自愿、强迫或无法表示同意的情形。亲密内容由剧情、关系阶段与角色意愿自然决定，不强制推进，也不因票型跳过正常剧情。",
      "本轮票型：" + t.id + "（" + (t.adult ? "成人票" : "普通票") + "）。",
      t.adult
        ? "成人票：若场景、关系阶段与双方意愿已具备，可自然描写成年人之间的亲密、情欲张力与进一步互动；保持人物性格与边界。"
        : "普通票：本轮以日常、情感张力或留白为主，不主动升级到明确成人行为；可保留暧昧与暗示。"
    ];
    return lines.join("\n");
  }
  function buildPromptForHistory(mode, history){
    return buildPrompt(mode, ticketForHistory(mode, history));
  }
  function planSummary(mode, count){
    mode = normalizeMode(mode);
    var plan = ticketPlan(mode, count || PLAN_LEN);
    var adults = plan.filter(function(t){ return t.adult; }).length;
    return {
      mode: mode,
      count: plan.length,
      adultCount: adults,
      plan: plan,
      text: plan.map(function(t){ return t.adult ? "成人" : "普通"; }).join(" ")
    };
  }
  var api = {
    CFG_KEY: CFG_KEY, MODES: MODES, PLAN_LEN: PLAN_LEN, LABELS: LABELS,
    normalizeMode: normalizeMode, normalizeCfg: normalizeCfg,
    loadCfg: loadCfg, saveCfg: saveCfg,
    adultCount: adultCount, ticketPlan: ticketPlan, ticketAt: ticketAt,
    assistantTurns: assistantTurns, ticketForHistory: ticketForHistory,
    buildPrompt: buildPrompt, buildPromptForHistory: buildPromptForHistory,
    planSummary: planSummary
  };
  return api;
})();
if(typeof window !== "undefined") window.RP_ADULT = RP_ADULT;
if(typeof module !== "undefined" && module.exports) module.exports = RP_ADULT;
