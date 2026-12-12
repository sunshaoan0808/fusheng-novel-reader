/* 浮生暖系 UI (2026-10-15): 参考「故事馆」暖奶油设计语言
 * 角色头卡 / 角色档案底 sheet / 快捷 chips, 仅 soul 卡生效 */

var RP_SOUL_WARM = (function(){
"use strict";

/* 2026-10-18 转义收敛：三件套不再私复制，统一走全局 escutil.js（escH/jq）。
   原私有 jq 漏转 & < > 与 \n \r——角色名/卡片字段含换行时拼进 onclick 的
   JS 字符串会语法错误（2026-10-18 收敛时发现）。测试沙盒未加载 escutil.js
   时退到同语义私有实现，保证沙盒与浏览器行为一致、无分叉。 */
var toStr = function(s){ return String(s == null ? "" : s); };
var escH = (typeof window!=="undefined" && window.escH) || function(s){
  return toStr(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
    .replace(/"/g,"&quot;").replace(/'/g,"&#39;");
};
var jq = (typeof window!=="undefined" && window.jq) || function(s){
  return toStr(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
    .replace(/\\/g,"\\\\").replace(/'/g,"\\'").replace(/"/g,"&quot;")
    .replace(/\n/g,"\\n").replace(/\r/g,"\\r");
};

function getCard(runId, name){
  try{
    if(typeof RP !== "undefined" && RP.findCard) return RP.findCard(runId, name);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
function getSoul(runId, name){
  try{
    var card = getCard(runId, name);
    if(card && typeof RP_SOUL !== "undefined") return RP_SOUL.getSoul(card) || null;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
/* 本聊天是否为 soul 卡 */
function hasSoul(runId, name){ return !!getSoul(runId, name); }

function avatarHTML(name, cls){
  var av = "🎭";
  try{ if(typeof RP_SOUL_UX !== "undefined") av = RP_SOUL_UX.getAvatar(name); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "<div class=\"" + (cls || "sw-avatar") + "\">" + escH(av) + "</div>";
}

/* 好感度: 按记忆沉淀推导, 诚实标注为估算 */
function trustInfo(runId, name){
  var facts = 0;
  try{
    var soul = getSoul(runId, name);
    var lt = soul && soul.memory && soul.memory.long_term;
    if(lt){
      facts += (lt.facts || []).length + (lt.emotional || []).length;
      var bp = lt.by_perspective || {};
      Object.keys(bp).forEach(function(k){ facts += (bp[k] || []).length; });
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var pct = Math.min(96, 8 + facts * 3);
  var label = pct < 20 ? "初识" : pct < 45 ? "开始信任" : pct < 75 ? "信任" : "亲密无间";
  return {pct: pct, label: label, facts: facts};
}

function statusLine(runId, name){
  try{
    if(typeof RP_SOUL_UX !== "undefined"){
      var st = RP_SOUL_UX.statusText(name);
      if(st) return st;
      return "今天看起来安静一些。";
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "";
}

/* 沉浸式出生盖章：#sw_chead/#sw_quick 由 applySoulWarm 在 attachHeadHide 之后
 * 才创建(迟出生)，出生瞬间不在 setBars 名单里——若当前已是沉浸态，先按
 * __barsVisible 把显隐盖上(同 renderSimBar 的做法)，之后的切换由 setBars
 * 现查收编接管。观察器只在 applySoulWarm 调用前后短暂挂载，两个元素都
 * 盖过章即自卸，不常驻(流式渲染期 DOM 变动频繁，常驻观察太费)。 */
var __swObs = null;
function stampSwBirth(){
  var a = document.getElementById("sw_chead"), b = document.getElementById("sw_quick");
  var disp = (typeof window !== "undefined" && window.__barsVisible === false) ? "none" : "";
  if(a) a.style.display = disp;
  if(b) b.style.display = disp;
  return !!(a && b);
}
function armSwBirthWatch(){
  try{
    if(typeof MutationObserver === "undefined" || !document.body || __swObs) return;
    var obs = new MutationObserver(function(){
      if(stampSwBirth()){ obs.disconnect(); if(__swObs === obs) __swObs = null; }
    });
    __swObs = obs;
    obs.observe(document.body, {childList: true, subtree: true});
    /* 元素已在 DOM(装晚了)时直接盖章收工 */
    if(stampSwBirth()){ obs.disconnect(); if(__swObs === obs) __swObs = null; }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

/* 角色头卡 (放在 chathead 下方) */
function cheadHTML(runId, name, novel){
  armSwBirthWatch();
  var t = trustInfo(runId, name);
  return "" +
  "<div class=\"sw-chead\">" +
    avatarHTML(name) +
    "<div class=\"sw-chead-main\">" +
      "<div class=\"sw-chead-top\">" +
        "<span class=\"sw-name\">" + escH(name) + "</span>" +
        "<span class=\"sw-tag\">故事角色</span>" +
        "<button class=\"sw-profile-btn\" onclick=\"RP_SOUL_WARM.openSoulProfile('" + jq(runId) + "','" + jq(name) + "')\">🗂 角色档案</button>" +
      "</div>" +
      "<div class=\"sw-trust\"><span class=\"sw-trust-label\">♡ " + escH(t.label) + "</span>" +
      "<div class=\"sw-meter\"><i style=\"width:" + t.pct + "%\"></i></div></div>" +
      "<div class=\"sw-status\">" + escH(statusLine(runId, name)) + "</div>" +
    "</div>" +
  "</div>";
}

/* 快捷 chips */
function quickChipsHTML(runId, name){
  armSwBirthWatch();
  var novel = "";
  try{ novel = (((window.__DATA__ || {}).runs || {})[runId] || {}).novel || ""; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var chips = ["问他今天怎么样", novel ? ("聊聊" + novel + "的事") : "聊聊最近的事", "安慰他"];
  return "<div class=\"sw-quick\">" + chips.map(function(c){
    return "<button class=\"sw-chip\" onclick=\"RP_SOUL_WARM.fillInput('" + jq(c) + "')\">" + escH(c) + "</button>";
  }).join("") + "</div>";
}
function fillInput(text){
  try{
    /* 真实输入框是 <input id="chat_in"> 且没有 type 属性：旧选择器的
     * input[type=text] 与 #chatinput 全落空，chips 点了毫无反应(2026-12-03 盘点)。 */
    var inp = document.querySelector("#chat_in, .chatbar input, .chatbar textarea");
    if(inp){ inp.value = text; inp.focus(); }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

/* ---------- 角色档案底 sheet ---------- */
function field(card, k){ try{ return (card.fields || {})[k] || ""; }catch(e){ return ""; } }
function traitNames(soul){
  try{
    var ts = (soul.persona || {}).core_traits || [];
    return ts.map(function(t){ return typeof t === "string" ? t : (t.trait || ""); }).filter(Boolean).slice(0, 8);
  }catch(e){ return []; }
}
function memFacts(runId, name){
  var out = [];
  try{
    var soul = getSoul(runId, name);
    var lt = soul && soul.memory && soul.memory.long_term;
    if(!lt) return out;
    var bp = (lt.by_perspective || {})[name] || [];
    out = bp.concat(lt.facts || []).slice(-6).reverse();
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return out;
}

function openSoulProfile(runId, name){
  closeSoulProfile();
  var card = getCard(runId, name), soul = getSoul(runId, name);
  var F = function(k){ return field(card, k); };
  var t = trustInfo(runId, name);
  var traits = traitNames(soul);
  if(!traits.length && F("core_traits")){
    traits = String(F("core_traits")).split(/[,，、;；]/).map(function(x){ return x.trim(); }).filter(Boolean).slice(0, 8);
  }
  var style = F("temperament_type") || (soul && soul.soul_md ? String(soul.soul_md).slice(0, 90) : "");
  /* P2: 外貌与举止节。档案是给人看的全量存档, 取扁平值(分阶段行是 prompt 的事);
   * 主取 appearance_feature, 缺省 visual_identity; 举止/习惯动作作副行。 */
  var appear = F("appearance_feature") || F("visual_identity") || "";
  var bearing = [F("carry_style"), F("habit_action")].filter(Boolean).join("；");
  var facts = memFacts(runId, name);
  var novel = "";
  try{ novel = (((window.__DATA__ || {}).runs || {})[runId] || {}).novel || ""; }catch(e){ console.warn('[fusheng]', e && e.message || e); }

  var html =
  "<div class=\"sw-scrim\" id=\"sw_scrim\" onclick=\"RP_SOUL_WARM.closeSoulProfile()\"></div>" +
  "<div class=\"sw-sheet\" id=\"sw_sheet\" role=\"dialog\" aria-label=\"角色档案\">" +
    "<div class=\"sw-sheet-head\">🗂 角色档案" +
      "<button class=\"x\" onclick=\"RP_SOUL_WARM.closeSoulProfile()\">✕</button></div>" +
    "<div class=\"sw-sheet-body\">" +
      "<div class=\"sw-sheet-hero\">" + avatarHTML(name) +
        "<div><div class=\"sw-name\" style=\"font-size:22px\">" + escH(name) + "</div>" +
        "<div class=\"sw-status\">" + (novel ? "来自《" + escH(novel) + "》" : "故事角色") + "</div>" +
        "<div class=\"sw-hero-tags\"><span class=\"sw-hero-tag\">♡ " + escH(t.label) + "</span>" +
        (F("temperament_type") ? "<span class=\"sw-hero-tag ghost\">" + escH(F("temperament_type")) + "</span>" : "") +
        "</div></div>" +
      "</div>" +
      "<div class=\"sw-sec\"><div class=\"sw-sec-t\">📋 基础信息</div><div class=\"sw-kv\">" +
        "<div><span>姓名：</span>" + escH(name) + "</div>" +
        "<div><span>身份：</span>" + escH(F("core_identity") || F("story_role") || "故事角色") + "</div>" +
        "<div><span>年龄：</span>" + escH(F("age_stage") || "—") + "</div>" +
        "<div><span>性别：</span>" + escH(F("gender") || "—") + "</div>" +
      "</div></div>" +
      (traits.length ? "<div class=\"sw-sec\"><div class=\"sw-sec-t\">🧬 性格特点</div><div class=\"sw-traits\">" +
        traits.map(function(x){ return "<span class=\"sw-trait\">" + escH(x) + "</span>"; }).join("") +
      "</div></div>" : "") +
      (appear ? "<div class=\"sw-sec\"><div class=\"sw-sec-t\">🪞 外貌与举止</div><div class=\"sw-para\">" +
        escH(appear) +
        (bearing ? "<div style=\"opacity:.65;margin-top:4px\">" + escH(bearing) + "</div>" : "") +
      "</div></div>" : "") +
      (style ? "<div class=\"sw-sec\"><div class=\"sw-sec-t\">💬 说话风格</div><div class=\"sw-para\">" + escH(style) + "</div></div>" : "") +
      "<div class=\"sw-sec\"><div class=\"sw-sec-t\">♡ 和我的关系</div>" +
        "<div class=\"sw-trust\"><span class=\"sw-trust-label\">目前：" + escH(t.label) + "</span>" +
        "<div class=\"sw-meter\"><i style=\"width:" + t.pct + "%\"></i></div></div></div>" +
      (facts.length ? "<div class=\"sw-sec\"><div class=\"sw-sec-t\">🔎 已知线索</div><ul class=\"sw-clues\">" +
        facts.map(function(f){ return "<li>" + escH(String(f).slice(0, 60)) + "</li>"; }).join("") +
      "</ul></div>" : "") +
    "</div>" +
    "<div class=\"sw-sheet-foot\">" +
      "<button class=\"sw-btn ghost\" onclick=\"RP_SOUL_WARM.closeSoulProfile()\">关闭</button>" +
      "<button class=\"sw-btn primary\" onclick=\"RP_SOUL_WARM.closeSoulProfile()\">开始聊天</button>" +
    "</div>" +
  "</div>";
  var d = document.createElement("div");
  d.id = "sw_profile_root";
  d.className = "soulwarm"; /* 变量作用域: sheet 挂 body 下, 需自带 soulwarm */
  d.innerHTML = html;
  document.body.appendChild(d);
  d.__motionClose = closeSoulProfile;
  if(typeof mountModal === "function") mountModal(d);
  else { var s = document.getElementById("sw_scrim"), sh = document.getElementById("sw_sheet"); if(s) s.classList.add("on"); if(sh) sh.classList.add("on"); }
}
function closeSoulProfile(){
  var root = document.getElementById("sw_profile_root");
  if(root){ if(typeof unmountModal === "function") unmountModal(root); else root.remove(); }
}

return {
  hasSoul: hasSoul,
  cheadHTML: cheadHTML,
  quickChipsHTML: quickChipsHTML,
  fillInput: fillInput,
  openSoulProfile: openSoulProfile,
  closeSoulProfile: closeSoulProfile,
  trustInfo: trustInfo
};
})();
if(typeof window !== "undefined") window.RP_SOUL_WARM = RP_SOUL_WARM;
if(typeof module !== "undefined") module.exports = RP_SOUL_WARM;
