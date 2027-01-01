/* 浮生 · app 分段 18：浮生小助手、统一聊天设置面板、Prompt 诊断、角色召回通知、heartbeat
 * v41 从 app.js 原样迁出（原 app.js 第 6134–6645 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* ===== 浮生小助手 UI (2026-10-07) ===== */
/* PF-6：引擎 rp/commands.js+rp/assistant.js 已移出首屏（约 209KB）；
 * openAssistant 先 ensureGroup("assistant") 再开抽屉，ASSISTANT 未就绪不拼 UI。 */
window.openAssistant = ()=>{
  if(typeof ASSISTANT === "undefined" && typeof RP_LAZY !== "undefined" && RP_LAZY.ensureGroup){
    RP_LAZY.ensureGroup("assistant").then(function(){ window.openAssistant(); }).catch(function(e){
      try{ if(typeof toast === "function") toast("小助手加载失败：" + (e && e.message || e)); }catch(ignore){}
    });
    return;
  }
  openAssistantNow();
};
/* ---------- 主题包十件套⑦（2026-12-19 一期）：抽屉头部主题立绘欢迎横幅 ----------
 * 仅包主题且跟随主题开、未自设经典人设时渲染（ND_CLASSICS.themeAsst），自设人设绝不覆盖；
 * standee.webp 右侧叠入羽化溶入卡底，可折叠（记 localStorage），资产缺失时 onerror 整条隐藏。 */
const ASST_BANNER_FOLD_KEY = "nd_asst_banner_fold_v1";
function asstStandeeHTML(){
  try{
    if(typeof RP_THEME === "undefined" || typeof ND_CLASSICS === "undefined") return "";
    const tid = RP_THEME.get();
    const pk = RP_THEME.THEME_PACKS && RP_THEME.THEME_PACKS[tid];
    if(!pk || !pk.standee) return "";
    const asst = ND_CLASSICS.themeAsst ? ND_CLASSICS.themeAsst() : null;
    if(!asst || asst.theme !== tid) return "";
    const short = (ND_CLASSICS.THEME_ASST[tid] && ND_CLASSICS.THEME_ASST[tid].card) || asst.greeting;
    let folded = false;
    try{ folded = localStorage.getItem(ASST_BANNER_FOLD_KEY) === "1"; }catch(e){}
    return `<button type="button" class="asst-standee${folded ? " fold" : ""}" onclick="asstToggleBanner()" aria-label="收起或展开欢迎横幅">`
      + `<span class="asst-standee-tx"><b>AI · ${esc(asst.name)}</b><span>${esc(short)}</span></span>`
      + `<img src="${esc(pk.standee)}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.classList.add('off')">`
      + `</button>`;
  }catch(e){ return ""; }
}
window.asstToggleBanner = function(){
  let folded = false;
  try{
    folded = localStorage.getItem(ASST_BANNER_FOLD_KEY) === "1";
    localStorage.setItem(ASST_BANNER_FOLD_KEY, folded ? "0" : "1");
  }catch(e){}
  const el = document.querySelector(".asst-standee");
  if(el) el.classList.toggle("fold", !folded);
};
function openAssistantNow(){
  if(document.getElementById("asst_win")) return;
  /* P0-3：抽屉原先只有自己一层，右侧 12px 亮缝直接露出底层页面，观感像错位。
     补一层遮罩压暗，抽屉才有"浮起来"的层次。 */
  var sc = document.createElement("div");
  sc.id = "asst_scrim";
  sc.__motionClose = ()=>closeAssistant();
  sc.onclick = function(){ closeAssistant(); };
  document.body.appendChild(sc); mountModal(sc);
  var w = document.createElement("div");
  w.id = "asst_win";
  w.setAttribute("role","dialog");
  w.setAttribute("aria-modal","true");
  w.setAttribute("aria-label", asstCurName());
const standee = asstStandeeHTML();
  w.innerHTML = `<div class="asst_head"><span class="asst_brand"><span id="asst_brand_logo" class="asst_brand_logo" data-al="idle" aria-hidden="true">${icon("asst-logo",22)}</span>${esc(asstCurName())}</span>
    <span><button class="btn ghost" style="padding:4px 10px" onclick="asstToggleCtx()"
      aria-label="查看助手上下文">👁 上下文</button>
    <button class="btn ghost" style="padding:4px 10px" onclick="asstClearHistory()"
      aria-label="清空助手对话">🗑 清空</button>
    <button class="btn ghost" style="padding:4px 10px" onclick="closeAssistant()"
      aria-label="关闭小助手">✕</button></span></div>
    <div class="asst_tools"><button type="button" class="asst_tool" onclick="closeAssistant();if(typeof openBgmPanel==='function')openBgmPanel()">🎵 背景音乐</button><button type="button" class="asst_tool" onclick="asstOpenPComments()">💬 段评设置</button><button type="button" class="asst_tool" onclick="asstOpenTheater()">🎭 小剧场</button><button type="button" class="asst_tool" id="asst_tool_theaterlight">🎬 轻量剧场</button><button type="button" class="asst_tool" onclick="asstOpenAdult()">🎫 成人票</button></div>
    <div id="asst_bgm_slot" class="asst_bgm_slot"></div>
    <div class="asst_sessions" id="asst_sessions"></div>
    <div class="asst_ctx" id="asst_ctx" style="display:none"></div>
    <div class="asst_msgs" id="asst_msgs"></div>
    <div class="asst_chips" id="asst_chips"></div>
    <div class="asst_input">
      <input id="asst_in" placeholder="问我功能用法，或让我帮你创建东西…"
        onkeydown="if(event.key==='Enter'&&!event.isComposing&&event.keyCode!==229)sendAssistant()">
      <button id="asst_stop" style="display:none" onclick="asstStopRun()">停止</button>
      <button onclick="sendAssistant()">发送</button>
    </div>`;
  try{ const head = w.querySelector(".asst_head"); if(head && standee) head.insertAdjacentHTML("afterend", standee); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  w.__motionClose = ()=>closeAssistant();
  document.body.appendChild(w); mountModal(w);
  asstImmAttach();
  try{ if(typeof window.bgmAssistantMount === "function") window.bgmAssistantMount(); }catch(e){}
  try{
    var tlb = document.getElementById("asst_tool_theaterlight");
    if(tlb) tlb.addEventListener("click", function(){ closeAssistant(); if(window.TheaterLightUI) TheaterLightUI.open(); });
  }catch(e){}
  renderAsstChips();
  try{ if(window.asstLogoBind) asstLogoBind(); if(window.asstLogoState) asstLogoState("idle"); }catch(e){}
  /* 重开面板回放当前会话历史（2026-12-03 修「记录没了」）：有旧对话先回放，空的才打招呼 */
  asstRenderHistory();
  setTimeout(function(){ var i = document.getElementById("asst_in"); if(i && w.classList.contains("on")) i.focus(); }, 100);
};
/* 旁聊多会话（2026-12-15）：会话栏 + 当前会话历史回放。
 * 引擎负责会话表与各自落盘（ASSISTANT.listSessions/newSession/switchSession），
 * 这里只做 UI：切换/新建后清空消息区并按当前会话 displayHistory 重放。 */
var ASST_GREETING = "你好！我是浮生小助手。现在我能查数据、分析剧情走向、替你操作 App：问我这幕还剩什么、哪条伏笔没收，或者让我切导演风格、加世界书、建角色卡——写操作都会先出改动单等你确认。";
/* 主题小助手（M4）：名字/问候语按当前主题包解析，用户自设经典人设时由 classics.themeAsst() 返回 null 回落原版。
 * 所有调用点都有 typeof 守卫，老页/测试桩无 classics.js 也不报错。 */
function asstCurName(){
  try{ if(typeof ND_CLASSICS !== "undefined" && ND_CLASSICS.displayName) return ND_CLASSICS.displayName(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "浮生小助手";
}
function asstCurGreeting(){
  try{
    if(typeof ND_CLASSICS !== "undefined" && ND_CLASSICS.themeAsst){
      var a = ND_CLASSICS.themeAsst();
      if(a && a.greeting) return a.greeting;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return ASST_GREETING;
}
function refreshAsstIdentity(){
  var w = document.getElementById("asst_win"); if(!w) return;
  try{
    var oldStandee = w.querySelector(".asst-standee");
    if(oldStandee) oldStandee.remove();
    var head = w.querySelector(".asst_head"), standee = asstStandeeHTML();
    if(head && standee) head.insertAdjacentHTML("afterend", standee);
    w.setAttribute("aria-label", asstCurName());
    var b = w.querySelector(".asst_brand");
    if(b && b.lastChild){ /* 保留 logo span，只换文字节点 */ }
    if(b){
      var lg = b.querySelector("#asst_brand_logo");
      b.innerHTML = (lg ? lg.outerHTML : "") + esc(asstCurName());
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
try{ if(typeof document !== "undefined" && document.addEventListener) document.addEventListener("themepackchange", refreshAsstIdentity); }catch(e){}
function asstRenderSessions(){
  var box = document.getElementById("asst_sessions"); if(!box) return;
  if(typeof ASSISTANT === "undefined" || typeof ASSISTANT.listSessions !== "function"){ box.innerHTML = ""; return; }
  var escT = (typeof escH === "function") ? escH : function(x){ return String(x == null ? "" : x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); };
  var jqT = function(x){ return escT(String(x == null ? "" : x).replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\r/g, "\\r").replace(/\n/g, "\\n").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")).replace(/'/g, "&#39;"); };
  var list = [];
  try{ list = ASSISTANT.listSessions() || []; }catch(e){ list = []; }
  box.innerHTML = list.map(function(s){
    return '<button class="asst_sess' + (s.active ? ' on' : '') + '" onclick="asstSwitchSession(\'' + jqT(s.id) + '\')" title="' + escT(s.title || "") + '">' + escT(s.title || "新会话") + '</button>';
  }).join("") + '<button class="asst_sess asst_sess_new" onclick="asstNewSession()" aria-label="新建旁聊会话">＋ 新会话</button>';
}
function asstRenderHistory(){
  var box = document.getElementById("asst_msgs"); if(box) box.innerHTML = "";
  var pc = document.getElementById("asst_plan_card"); if(pc) pc.remove();
  var cp = document.getElementById("asst_ctx"); if(cp){ cp.style.display = "none"; cp.innerHTML = ""; }
  var dh = [];
  try{ dh = ASSISTANT.displayHistory(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(dh.length) dh.forEach(function(x){ asstSay(x.text, !!x.me); });
  else asstSay(asstCurGreeting(), false);
  try{
    var pl = ASSISTANT.getPlan();
    if(pl && pl.steps.some(function(x){ return x.status !== "done" && x.status !== "skip"; })) asstPlanRender(pl);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(__asstBusy){
    asstSetStopVisible(true);
    if(box && __asstThink) box.appendChild(__asstThink);
  }else{
    var pending = ASSISTANT._pending && ASSISTANT._pending();
    if(pending) asstConfirmCard(pending);
    else if(__asstAsk) asstAskCard(__asstAsk);
  }
  if(box) __asstQueue.forEach(function(q){ if(q.el) box.appendChild(q.el); });
  asstRenderSessions();
}
window.asstNewSession = ()=>{
  if(__asstBusy){ try{ asstSay("上一条还在处理中，等它回复完再新建会话。", false); }catch(e){ console.warn('[fusheng]', e && e.message || e); } return; }
  try{ ASSISTANT.newSession(); }catch(e){ console.warn('[fusheng]', e && e.message || e); return; }
  asstClearQueue(); __asstAsk = null;
  asstRenderHistory();
};
window.asstSwitchSession = (id)=>{
  if(__asstBusy){ try{ asstSay("上一条还在处理中，等它回复完再切换会话。", false); }catch(e){ console.warn('[fusheng]', e && e.message || e); } return; }
  var ok = false;
  try{ ok = ASSISTANT.switchSession(id); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(ok){ asstClearQueue(); __asstAsk = null; asstRenderHistory(); }
};
// Closing hides the drawer; the active request and its stop handle survive reopening.
window.closeAssistant = ()=>{
  __asstImm = null;
  try{ if(window.asstLogoState) asstLogoState("idle"); }catch(e){}
  var w = document.getElementById("asst_win"); if(w) unmountModal(w);
  var s = document.getElementById("asst_scrim"); if(s) unmountModal(s);
  var f = document.getElementById("asst_fab"); if(f){ f.style.pointerEvents = ""; }
};
/* 小助手内直达段评配置：先关助手，再走现有档案页定位（无聊天时退回 imported） */
window.asstOpenPComments = ()=>{
  var rid = (typeof CHAT !== "undefined" && CHAT && CHAT.runId) ? CHAT.runId : "imported";
  var nm = (typeof CHAT !== "undefined" && CHAT && CHAT.name) ? CHAT.name : "";
  try{ closeAssistant(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(typeof window.openPCommentsQuick === "function") window.openPCommentsQuick(rid, nm);
};
/* 小助手直达成人票设置：打开当前角色档案页并滚到成人票面板。 */
window.asstOpenAdult = ()=>{
  var rid = (typeof CHAT !== "undefined" && CHAT && CHAT.runId) ? CHAT.runId : "";
  var nm = (typeof CHAT !== "undefined" && CHAT && CHAT.name) ? CHAT.name : "";
  if(!nm && typeof CHAT !== "undefined" && CHAT && CHAT.mode === "group" && Array.isArray(CHAT.members) && CHAT.members.length) nm = CHAT.members[0];
  try{ closeAssistant(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!nm || !rid || rid === "imported"){
    try{ if(typeof rpToast === "function") rpToast("请先进入一个角色聊天，或到角色档案页设置成人票"); }catch(e){}
    return;
  }
  var go = function(){
    try{
      if(typeof openCardArchive === "function") openCardArchive(rid, nm);
      setTimeout(function(){
        try{ var el = document.getElementById("adultPanel"); if(el && el.scrollIntoView) el.scrollIntoView({behavior:"smooth", block:"start"}); }catch(e){}
      }, 220);
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  };
  try{
    if(typeof isRealRun === "function" && isRealRun(rid) && typeof runReady === "function" && !runReady(rid)
       && typeof RP_LAZY !== "undefined" && RP_LAZY && typeof RP_LAZY.ensureRun === "function"){
      RP_LAZY.ensureRun(rid).then(go, go);
      return;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  go();
};
/* 小助手直达小剧场：当前聊天直接开角色档案页；不在聊天里/群聊时给角色选择器。 */
window.asstOpenTheater = ()=>{
  var rid = (typeof CHAT !== "undefined" && CHAT && CHAT.runId) ? CHAT.runId : "";
  var nm = (typeof CHAT !== "undefined" && CHAT && CHAT.name) ? CHAT.name : "";
  if(!nm && typeof CHAT !== "undefined" && CHAT && CHAT.mode === "group" && Array.isArray(CHAT.members) && CHAT.members.length) nm = CHAT.members[0];
  try{ closeAssistant(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(nm && rid && rid !== "imported"){
    window.__theaterOpenFor(rid, nm);
    return;
  }
  window.__theaterChooser();
};
window.__theaterScroll = ()=>{
  setTimeout(function(){
    try{
      var el = document.getElementById("theaterPanel");
      if(el && el.scrollIntoView) el.scrollIntoView({behavior:"smooth", block:"start"});
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }, 180);
};
window.__theaterOpenFor = (rid, nm)=>{
  var go = function(){
    try{
      if(typeof openCardArchive === "function") openCardArchive(rid, nm);
      window.__theaterScroll();
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  };
  try{
    if(typeof isRealRun === "function" && isRealRun(rid) && typeof runReady === "function" && !runReady(rid)
       && typeof RP_LAZY !== "undefined" && RP_LAZY && typeof RP_LAZY.ensureRun === "function"){
      RP_LAZY.ensureRun(rid).then(go, go);
      return;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  go();
};
window.__theaterChooser = ()=>{
  try{
    var old = document.getElementById("theaterPick");
    if(old && old.parentNode) old.parentNode.removeChild(old);
    var ov = document.createElement("div"); ov.id = "theaterPick"; ov.className = "pcs-overlay";
    var scrim = document.createElement("div"); scrim.className = "pcs-scrim";
    var sheet = document.createElement("div"); sheet.className = "pcs-sheet";
    sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-label", "选择小剧场角色");
    var top = document.createElement("div"); top.className = "pcs-top";
    var tt = document.createElement("strong"); tt.textContent = "🎭 小剧场 · 选择角色";
    var x = document.createElement("button"); x.type = "button"; x.className = "pcs-x"; x.textContent = "✕"; x.setAttribute("aria-label", "关闭");
    top.appendChild(tt); top.appendChild(x);
    var body = document.createElement("div"); body.className = "pcs-body";
    var close = ()=>{ if(ov.parentNode) ov.parentNode.removeChild(ov); };
    x.addEventListener("click", close); scrim.addEventListener("click", close);
    var idx = (window.__DATA__ && Array.isArray(window.__DATA__.index)) ? window.__DATA__.index : [];
    if(!idx.length){
      var em = document.createElement("div"); em.className = "hint"; em.textContent = "还没有角色卡，先导入或创建一本书。"; body.appendChild(em);
    }
    idx.forEach(function(run){
      if(!run || !Array.isArray(run.characters) || !run.characters.length) return;
      var h = document.createElement("h3"); h.className = "bgm-h3"; h.textContent = run.novel || run.run_id || "未命名";
      body.appendChild(h);
      var wrap = document.createElement("div"); wrap.className = "btnrow"; wrap.style.flexWrap = "wrap";
      run.characters.forEach(function(ch){
        if(!ch) return;
        var b = document.createElement("button"); b.type = "button"; b.className = "btn ghost sm"; b.textContent = String(ch);
        b.addEventListener("click", function(){ close(); window.__theaterOpenFor(run.run_id, String(ch)); });
        wrap.appendChild(b);
      });
      body.appendChild(wrap);
    });
    sheet.appendChild(top); sheet.appendChild(body); ov.appendChild(scrim); ov.appendChild(sheet);
    document.body.appendChild(ov);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
/* Escape 关抽屉：guard 一下 document（部分内嵌环境/测试桩没有 addEventListener） */
try{
  if(document && typeof document.addEventListener === "function"){
    document.addEventListener("keydown", function(e){
      if(e.key === "Escape" && document.getElementById("asst_win")) closeAssistant();
    });
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
function renderAsstChips(){
  var c = document.getElementById("asst_chips"); if(!c) return;
  c.innerHTML = ASSISTANT.chips().map(function(ch){
    return `<button class="asst_chip" onclick="asstChip('${jq(ch.text)}')">${esc(ch.label)}</button>`;
  }).join("");
}
window.asstChip = (text)=>{
  var i = document.getElementById("asst_in"); if(i) i.value = text;
  sendAssistant();
};
/* 小助手答复排版（2026-12-03 真机实报「完全没有排版」）：先转义再套轻量结构——
 * 段落、列点、【小标题】、加粗、行内代码，杜绝整坨纯文本。 */
function asstFmt(text){
  var esc = (typeof escH === "function") ? escH : function(x){ return String(x == null ? "" : x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); };
  var inline = function(t){
    return t.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, '<span class="amd-code">$1</span>');
  };
  var isLi = function(ln){ return /^\s*[-•·]\s+/.test(ln) || /^\s*\d+[.、)]\s+/.test(ln); };
  var isH = function(ln){ var t = ln.trim(); return /^【[^】]{1,24}】/.test(t) || /^#{1,3}\s+/.test(t); };
  var html = [];
  String(text == null ? "" : text).split(/\n{2,}/).forEach(function(block){
    var lines = block.split("\n"), i = 0;
    while(i < lines.length){
      var ln = lines[i];
      if(isLi(ln)){
        var items = [];
        while(i < lines.length && isLi(lines[i])){ items.push(lines[i].replace(/^\s*(?:[-•·]|\d+[.、)])\s+/, "")); i++; }
        html.push('<div class="amd-ul">' + items.map(function(it){ return '<div class="amd-li">' + inline(esc(it)) + "</div>"; }).join("") + "</div>");
      } else if(isH(ln)){
        html.push('<div class="amd-h">' + inline(esc(ln.trim().replace(/^#{1,3}\s+/, ""))) + "</div>"); i++;
      } else if(!ln.trim()){
        i++;
      } else {
        var para = [];
        while(i < lines.length && lines[i].trim() && !isLi(lines[i]) && !isH(lines[i])){ para.push(lines[i]); i++; }
        if(para.length) html.push('<p class="amd-p">' + para.map(function(x){ return inline(esc(x)); }).join("<br>") + "</p>");
        else i++;
      }
    }
  });
  return html.join("");
}
function asstSay(text, isUser){
  var box = document.getElementById("asst_msgs"); if(!box) return null;
  var d = document.createElement("div");
  d.className = "asst_msg " + (isUser ? "user" : "ai");
  if(isUser) d.textContent = text;
  else d.innerHTML = asstFmt(text);
  box.appendChild(d);
  box.scrollTop = box.scrollHeight;
  return d;
}
/* ===== 浮生小助手 Agent UI (2026-12-02): 上下文快照 + 工具留痕 + 改动单确认 ===== */
function asstSnapshot(ctx){
  var parts = [];
  try{
    var run = ctx.runId ? (((window.__DATA__||{}).runs||{})[ctx.runId]||{}) : null;
    if(ctx.mode) parts.push("模式：" + ctx.mode);
    if(run && run.novel) parts.push("当前书：《" + run.novel + "》(runId=" + ctx.runId + ")");
    else if(ctx.runId) parts.push("runId=" + ctx.runId);
    if(ctx.worldName) parts.push("世界：" + ctx.worldName);
    if(ctx.charName) parts.push("当前角色：" + ctx.charName);
    if(ctx.travMode) parts.push("穿越方式：" + ctx.travMode);
    if(ctx.stageTitle) parts.push("当前幕：《" + ctx.stageTitle + "》进度 " + ctx.stageDone + "/" + ctx.stageTotal);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return parts.length ? parts.join("；") : "（在首页/书架，没有进入具体书或聊天）";
}
function asstOnChatPage(){
  // Some subpages (e.g. lore editor) keep NAV but remove the chat view.
  return typeof NAV !== "undefined" && NAV === "chat" &&
    (typeof document === "undefined" || !document.body || document.body.classList.contains("chatmode"));
}
function asstCtx(){
  var ctx = {hooks: {injectNote: asstInjectNote, navigate: asstNavigate, undoInject: asstUndoInject}};
  try{
    if(asstOnChatPage() && typeof CHAT !== "undefined" && CHAT){
      ctx.mode = CHAT.mode || "single";
      ctx.runId = CHAT.runId || null;
      ctx.charName = CHAT.name || null;
      if(CHAT.mode === "traverse" && CHAT.travId && typeof RP_TRAVERSE !== "undefined"){
        var t = RP_TRAVERSE.get(CHAT.travId);
        if(t){
          ctx.travId = t.id; ctx.travMode = t.mode; ctx.worldName = t.worldName || "";
          ctx.plotrunId = t.plotrunId || null;
          if(t.worldKind) ctx.worldKind = t.worldKind;
          if(t.worldId) ctx.worldId = t.worldId;
          if(t.charName) ctx.charName = t.charName;
          if(t.worldKind === "book" && t.worldId) ctx.runId = t.worldId;
        }
      }
      if(CHAT.mode !== "traverse" && CHAT.runId && !ctx.worldKind){
        if(CHAT.runId === "imported"){
          ctx.worldKind = "card";
          var wid = "";
          if(CHAT.name && typeof RP_CARDIMPORT !== "undefined" && RP_CARDIMPORT.find){
            var ic = RP_CARDIMPORT.find(CHAT.name);
            if(ic && ic.id != null) wid = String(ic.id);
          }
          if(!wid && Array.isArray(CHAT.members)) wid = CHAT.members.slice().sort().join("|");
          ctx.worldId = wid || CHAT.name || "imported";
          if(typeof chatKey === "function" && CHAT.name)
            ctx.chatId = chatKey(CHAT.runId, CHAT.name);
        }else{
          ctx.worldKind = "book";
          ctx.worldId = String(CHAT.runId);
        }
      }
      if(ctx.runId && CHAT.mode === "group" && typeof chatHistKey === "function")
        ctx.chatId = chatHistKey();
      else if(ctx.runId && CHAT.mode !== "traverse" && typeof chatKey === "function")
        ctx.chatId = chatKey(ctx.runId, CHAT.name);
      if(ctx.runId && typeof RP_PLOTRUN !== "undefined"){
        var st = ctx.plotrunId ? RP_PLOTRUN.load(ctx.plotrunId) : null;
        var stages = [];
        try{ stages = RP_PLOTRUN.listStages(ctx.runId); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        if(!st){
          for(var i = 0; i < stages.length; i++)
            if(stages[i].resumable){ st = RP_PLOTRUN.load(stages[i].plotrunId); break; }
        }
        if(st){
          ctx.plotrunId = st.id;
          var idx = -1;
          for(var j = 0; j < stages.length; j++) if(stages[j].id === st.stageId) idx = j;
          if(idx >= 0){
            ctx.stageTitle = stages[idx].title; ctx.stageDone = stages[idx].done; ctx.stageTotal = stages[idx].total;
            var mx = 0;
            try{
              var wc = getWorldcard(ctx.runId);
              var dd = wc && wc.directorDefinitions && wc.directorDefinitions[0];
              (dd.nodes || []).forEach(function(n){
                if(n.stageId !== st.stageId) return;
                (n.sourceRefs || []).forEach(function(rf){
                  var m = String(rf).match(/ch(\d+)/); if(m) mx = Math.max(mx, +m[1]);
                });
              });
            }catch(e){ console.warn('[fusheng]', e && e.message || e); }
            ctx.spoiler = {stageIdx: idx, chunkMax: mx || null};
          }
        }
      }
    }else if(typeof NAV !== "undefined" && (NAV === "book" || (NAV === "product" &&
      typeof tabs !== "undefined" && !tabs.classList.contains("hidden"))) &&
      typeof RUN !== "undefined" && RUN && typeof isRealRun === "function" && isRealRun(RUN.run_id)){
      ctx.runId = ctx.worldId = RUN.run_id;
      ctx.worldKind = "book";
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  ctx.snapshot = asstSnapshot(ctx);
  return ctx;
}
function asstInjectNote(text){
  if(!asstOnChatPage()) throw new Error("当前不在聊天里");
  var k = (typeof chatHistKey === "function") ? chatHistKey() : null;
  if(!k) throw new Error("当前不在聊天里");
  var h = getHist(k) || [];
  h.push({role: "assistant", content: "【导演】" + text, ts: Date.now()});
  var saved = saveHist(k, h);
  if(saved && (saved.ok === false || saved.durableSaved === false)){
    throw new Error("聊天记录保存失败" + (saved.error ? "：" + saved.error : ""));
  }
  if(typeof renderChat === "function") renderChat();
}
function asstUndoInject(text){
  if(!asstOnChatPage()) throw new Error("当前不在聊天里");
  var k = (typeof chatHistKey === "function") ? chatHistKey() : null;
  if(!k) return;
  var h = getHist(k) || [];
  for(var i = h.length - 1; i >= 0; i--){
    var c = String(h[i].content || "");
    if(c.indexOf("【导演】") === 0 && (!text || c.slice(4) === text)){
      h.splice(i, 1);
      var saved = saveHist(k, h);
      if(saved && (saved.ok === false || saved.durableSaved === false)){
        throw new Error("聊天记录保存失败" + (saved.error ? "：" + saved.error : ""));
      }
      if(typeof renderChat === "function") renderChat();
      return;
    }
  }
}
function asstNavigate(a){
  try{
    if(a.page === "chat" && a.runId && a.name) chatWith(a.runId, a.name);
    else if(a.page === "detail" && a.runId && a.name) charDetail(a.runId, a.name);
    else if(a.page === "writer") showWriter();
    else if(a.page === "traverse") showTraverse();
    else if(a.page === "lore" && a.runId) loreEditor(a.runId);
    else if(a.page === "distill") setNav("distill");
    else if(a.page === "create") setNav("create");
    else if(a.page === "settings") setNav("settings");
    closeAssistant();
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function asstToolLine(name, summary, isFail){
  var box = document.getElementById("asst_msgs"); if(!box) return;
  var d = document.createElement("div");
  d.className = "asst_tool" + (isFail ? " fail" : "");
  d.textContent = "🔧 " + name + (summary && summary !== name ? " · " + summary : "");
  box.appendChild(d); box.scrollTop = box.scrollHeight;
}
/* 确认策略 (2026-12-15 feat/assistant-cli-all)：
 *   confirm（普通写操作）：改动单点一次「执行」。
 *   double（危险操作：删除/清空类，不可自动撤销）：第一次点变成「⚠ 再次确认执行」，
 *   第二次点才真正执行；引擎 execPending 只认带 double 标记的调用，UI 之外的路径一律拒绝。 */
function asstIsDanger(p){ return !!(p && p.confirm === "double"); }
function asstConfirmCard(p){
  var box = document.getElementById("asst_msgs"); if(!box) return;
  /* P0-15 清理残留卡：新提案出现后只保留当前确认卡；引擎仍按 actionId 拒绝旧回调。 */
  try{
    var olds = box.querySelectorAll ? box.querySelectorAll(".asst_confirm") : [];
    for(var oi = 0; oi < olds.length; oi++){
      var oc = olds[oi];
      if(typeof oc.remove === "function") oc.remove();
      else if(oc.parentNode) oc.parentNode.removeChild(oc);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var d = document.createElement("div");
  d.className = "asst_confirm" + (asstIsDanger(p) ? " danger" : "");
  var t = document.createElement("div");
  t.className = "asst_confirm_t";
  t.textContent = (asstIsDanger(p) ? "⚠ 危险操作 · " : "改动单 · ") + p.summary;
  if(asstIsDanger(p)){
    var warn = document.createElement("div");
    warn.className = "asst_confirm_warn";
    warn.textContent = "这一步不可自动撤销（删除/清空的数据找不回来）。需要再点一次确认才会执行。";
    d.appendChild(warn);
  }
  (p.diffs || []).forEach(function(df){
    var dr = document.createElement("div");
    dr.className = "asst_diff";
    var kk = document.createElement("span"); kk.className = "asst_diff_k"; kk.textContent = df.k;
    var fr = document.createElement("span"); fr.className = "asst_diff_from"; fr.textContent = df.from;
    var ar = document.createElement("span"); ar.textContent = " → ";
    var to = document.createElement("span"); to.className = "asst_diff_to"; to.textContent = df.to;
    dr.appendChild(kk); dr.appendChild(fr); dr.appendChild(ar); dr.appendChild(to);
    d.appendChild(dr);
  });
  var row = document.createElement("div");
  row.className = "asst_confirm_row";
  var ok = document.createElement("button");
  ok.className = "btn" + (asstIsDanger(p) ? " danger" : ""); ok.textContent = asstIsDanger(p) ? "执行…" : "执行";
  var doubleOk = false;
  ok.onclick = function(){
    if(asstIsDanger(p) && !doubleOk){
      doubleOk = true;
      ok.textContent = "⚠ 再次确认执行";
      ok.classList.add("danger");
      return;
    }
    asstExecPending(d, doubleOk, p.id);
  };
  var no = document.createElement("button");
  no.className = "btn ghost"; no.textContent = "取消";
  no.onclick = function(){
    var cancelRet = (ASSISTANT && typeof ASSISTANT.cancelPending === "function") ? ASSISTANT.cancelPending(p.id) : false;
    d.remove();
    if(cancelRet === false) asstSay("这张改动单已失效，未改动当前待办。", false);
    else { asstSay("已取消，没动它。", false); asstDrainQueue(); }
  };
  row.appendChild(ok); row.appendChild(no);
  d.appendChild(t); d.appendChild(row);
  box.appendChild(d); box.scrollTop = box.scrollHeight;
}
function asstRun(r){
  if(r && r.text) asstSay(r.text, false);
  if(r && r.pending) asstConfirmCard(r.pending);
  if(r && r.ask) asstAskCard(r.ask);
  if(r && r.undoLabel) asstUndoRow(r.undoLabel);
  if(r && r.plan) asstPlanRender(r.plan);
  /* 空结果兜底：什么都没渲染出来时明确提示，绝不静默消失 */
  if(!r || (!r.text && !r.pending && !r.ask && !r.undoLabel && !r.plan))
    asstSay("模型没有返回内容，请重试。", false);
}
function asstAskCard(ask){
  var box = document.getElementById("asst_msgs"); if(!box) return;
  var d = document.createElement("div");
  d.className = "asst_ask";
  var q = document.createElement("div");
  q.className = "asst_ask_q";
  q.textContent = "❓ " + ask.question;
  d.appendChild(q);
  (ask.options || []).forEach(function(op){
    var b = document.createElement("button");
    b.className = "btn ghost asst_ask_op";
    b.textContent = op + (ask.recommend && op === ask.recommend ? "（推荐）" : "");
    b.onclick = function(){
      var inp = document.getElementById("asst_in");
      if(inp){ inp.value = op; inp.focus(); }
    };
    d.appendChild(b);
  });
  var hint = document.createElement("div");
  hint.className = "asst_ask_hint";
  hint.textContent = "点选只会填入输入框，检查后再发送，也可以直接打字回复。";
  d.appendChild(hint);
  box.appendChild(d); box.scrollTop = box.scrollHeight;
}
function asstUndoRow(label){
  var box = document.getElementById("asst_msgs"); if(!box) return;
  var d = document.createElement("div");
  d.className = "asst_undo";
  var t = document.createElement("span");
  t.textContent = "这次改动可以撤销：";
  var b = document.createElement("button");
  b.className = "btn ghost";
  b.textContent = "↩ 撤销「" + label + "」";
  b.onclick = function(){
    var done = ASSISTANT.undoLast();
    d.remove();
    asstSay(done ? "已撤销：" + done + "，恢复到改之前。" : "撤销失败了（可能已经过了太久或页面状态变了）。", false);
  };
  d.appendChild(t); d.appendChild(b);
  box.appendChild(d); box.scrollTop = box.scrollHeight;
}
function asstPlanRender(plan){
  var box = document.getElementById("asst_msgs"); if(!box) return;
  var d = document.getElementById("asst_plan_card");
  if(!plan){ if(d) d.remove(); return; }
  if(!d){
    d = document.createElement("div");
    d.id = "asst_plan_card";
    d.className = "asst_plan";
  }
  box.appendChild(d);
  d.innerHTML = "";
  var done = plan.steps.filter(function(x){ return x.status === "done"; }).length;
  var t = document.createElement("div");
  t.className = "asst_plan_t";
  t.textContent = "📋 计划 " + done + "/" + plan.steps.length;
  d.appendChild(t);
  plan.steps.forEach(function(x){
    var r = document.createElement("div");
    r.className = "asst_plan_row st_" + x.status;
    r.textContent = (x.status === "done" ? "✓ " : x.status === "doing" ? "▶ " : x.status === "skip" ? "↷ " : "· ") + x.text;
    d.appendChild(r);
  });
  var row = document.createElement("div");
  row.className = "asst_confirm_row";
  if(done < plan.steps.length){
    var go = document.createElement("button");
    go.className = "btn ghost"; go.textContent = "继续执行";
    go.onclick = function(){
      var inp = document.getElementById("asst_in");
      if(inp){ inp.value = "继续"; window.sendAssistant(); }
    };
    row.appendChild(go);
  }
  var clr = document.createElement("button");
  clr.className = "btn ghost"; clr.textContent = "清除计划";
  clr.onclick = function(){ ASSISTANT.clearPlan(); d.remove(); };
  row.appendChild(clr);
  d.appendChild(row);
  box.scrollTop = box.scrollHeight;
}
window.asstToggleCtx = ()=>{
  var p = document.getElementById("asst_ctx"); if(!p) return;
  if(p.style.display !== "none"){ p.style.display = "none"; return; }
  p.innerHTML = "";
  try{
    ASSISTANT.getContextView(asstCtx()).forEach(function(line){
      var d = document.createElement("div");
      d.textContent = line;
      p.appendChild(d);
    });
  }catch(e){
    p.textContent = "上下文读取失败。";
  }
  p.style.display = "block";
};
/* 清空助手对话（2026-12-03 审计补入口）：引擎 clearHistory 早就有，UI 一直没接。
 * 语义保持引擎原样：convo 清空、落盘记录删除、readDone 归零；已执行改动的
 * 撤销记录是另一个键，不受影响。清完面板消息区一并清空并给 toast 确认。 */
window.asstClearHistory = async ()=>{
  if(!(await uiConfirm("清空助手对话", "清空小助手的全部对话记录？（已执行过的改动和撤销记录不受影响）", "清空"))) return;
  try{ ASSISTANT.clearHistory(asstCtx()); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  asstClearQueue(); __asstAsk = null;
  var box = document.getElementById("asst_msgs"); if(box) box.innerHTML = "";
  var pc = document.getElementById("asst_plan_card"); if(pc) pc.remove();
  var cp = document.getElementById("asst_ctx"); if(cp){ cp.style.display = "none"; cp.innerHTML = ""; }
  if(typeof rpToast === "function") rpToast("已清空助手对话");
  asstRenderSessions();
  asstSay("对话已清空，咱们重新开始。想问什么直接说。", false);
};
/* 小助手模型主备（2026-12-03 第一档③）：设置页可给助手单独配主模型（asstModel，
 * 空=跟随聊天模型）与备用模型（asstBackup）。每轮先走主模型；主模型报错或返回
 * 空转（无文本无工具）时，本轮自动切备用并给用户一行提示，下一轮重新先试主模型。 */
/* 二档停止键：当前运行的 hooks 在创建时登记停止函数，按钮只管触发 */
var __asstStopFn = null;
window.asstStopRun = ()=>{ asstClearQueue(); if(__asstStopFn) __asstStopFn(); };
function asstSetStopVisible(v){
  var b = document.getElementById("asst_stop");
  if(b) b.style.display = v ? "" : "none";
  /* 一轮生成开始时若正沉浸, 先恢复: 停止键必须随时可达 */
  if(v && __asstImm && __asstImm.on) asstImmSet(false);
}
/* ===== 小助手面板沉浸式 (2026-12-04 真机实报: 滑动可以只显示正文) =====
 * 口径照搬聊天页沉浸的定版语义 (多次真机坑换来的):
 * - 进面板默认全显示; 程序化滚动 (进场回放历史/落底/新消息跟随) 不触发收起;
 * - 第一次真实滚动手势 (wheel 或触摸拖动 >10px) 之后才武装;
 * - 收起只发生在向上滑进历史 (累计上滑 >24px 且离底 >140px) 时;
 * - 恢复只有两条路: 真滑到底, 或点按正文; 停滑绝不自恢复 —— 点按呼出在
 *   决策时刻看最近一次 scroll 事件 (<600ms 视为止滑, 不呼出), 不用触摸快照;
 * - 生成中不收起 (停止键随时可达); 一轮开始若正沉浸先恢复 (asstSetStopVisible);
 * - 收起让 chrome 退出 flex 布局（display:none，即时切换），msgs 阅读区扩大；
 *   切换后同步做滚动锚点补偿，并把程序化滚动与用户滚动区分开，避免补偿触发的
 *   scroll 事件被当成上滑而反复进出沉浸（2026-12-15 滑到底闪烁修复）。 */
var __asstImm = null;
function asstImmEls(){
  var w = document.getElementById("asst_win"); if(!w) return null;
  var els = [];
  var hd = w.querySelector(".asst_head"); if(hd) els.push(hd);
  var ss = document.getElementById("asst_sessions"); if(ss) els.push(ss);
  var cx = document.getElementById("asst_ctx");
  if(cx && cx.style.display !== "none") els.push(cx);
  var ch = document.getElementById("asst_chips"); if(ch) els.push(ch);
  var ip = w.querySelector(".asst_input"); if(ip) els.push(ip);
  return { msgs: document.getElementById("asst_msgs"), els: els };
}
function asstImmSet(on){
  var S = __asstImm; if(!S || S.on === on) return;
  var info = asstImmEls(); if(!info || !info.msgs) return;
  /* chrome 收起/展开会改变消息区的 top 与可见高度。切换前记下视口锚点，
   * 切换后同步补偿 scrollTop：收起/展开时保持当前首行在屏幕上的位置不跳；
   * 从沉浸滑到底恢复 chrome 时则贴底，避免底部正文被新露出的输入区挡住。 */
  var beforeTop = info.msgs.getBoundingClientRect().top;
  var beforeST = info.msgs.scrollTop;
  var beforeDist = Math.max(0, info.msgs.scrollHeight - info.msgs.clientHeight - beforeST);
  S.on = on;
  info.els.forEach(function(el){
    el.classList.toggle("asst-chrome-away", on);
    el.inert = on;
  });
  /* display:none 即时回流（无 display 过渡延迟）；读一次布局后得到新 top。 */
  info.msgs.offsetHeight;
  var afterTop = info.msgs.getBoundingClientRect().top;
  var maxST = Math.max(0, info.msgs.scrollHeight - info.msgs.clientHeight);
  var targetST = (!on && beforeDist < 24)
    ? maxST
    : beforeST + afterTop - beforeTop;
  if(targetST < 0) targetST = 0;
  if(targetST > maxST) targetST = maxST;
  if(Math.abs(info.msgs.scrollTop - targetST) > 1){
    /* 标记这次滚动是程序化补偿：紧随其后的 scroll 事件只同步 lastST，
     * 不计入 upAcc，否则会被误判成用户上滑，立刻再次收起造成闪烁。 */
    S.progST = targetST;
    info.msgs.scrollTop = targetST;
    S.progST = info.msgs.scrollTop;
    S.lastST = info.msgs.scrollTop;
  }else{
    S.progST = null;
    S.lastST = info.msgs.scrollTop;
  }
  S.upAcc = 0;
}
function asstImmInteractive(t){
  var box = document.getElementById("asst_msgs");
  var el = t, hops = 0;
  while(el && hops < 8){
    if(el === box) return false;
    var tag = el.tagName || "";
    if(tag === "BUTTON" || tag === "A" || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if(el.getAttribute && el.getAttribute("onclick")) return true;
    el = el.parentNode || el.parentElement || null; hops++;
  }
  return false;
}
function asstImmAttach(){
  var box = document.getElementById("asst_msgs"); if(!box) return;
  var S = __asstImm = { on: false, armed: false, lastST: box.scrollTop, lastEvtAt: 0,
                        upAcc: 0, tX: 0, tY: 0, tAt: 0, tMoved: 0, tST: 0, progST: null };
  box.addEventListener("scroll", function(){
    var st = box.scrollTop;
    var dist = Math.max(0, box.scrollHeight - box.clientHeight - st);
    S.lastEvtAt = Date.now();
    /* 沉浸切换的锚点补偿会改 scrollTop；对应 scroll 事件只认账 lastST，
     * 不参与上滑累计/进出沉浸判定。 */
    if(S.progST !== null){
      if(Math.abs(st - S.progST) <= 1){
        S.progST = null;
        S.lastST = st;
        return;
      }
      S.progST = null;
    }
    var prevST = S.lastST;
    if(st < prevST) S.upAcc += (prevST - st); else if(st > prevST) S.upAcc = 0;
    if(S.armed && !__asstBusy){
      if(!S.on && S.upAcc > 24 && dist > 140) asstImmSet(true);
      else if(S.on && dist < 24 && st > prevST) asstImmSet(false);
    }
    /* asstImmSet 内部可能已经写入补偿后的 lastST，别用旧事件的 st 覆盖。 */
    if(S.progST === null) S.lastST = st;
  }, { passive: true });
  box.addEventListener("wheel", function(){ S.armed = true; }, { passive: true });
  box.addEventListener("touchstart", function(e){
    var t = e.changedTouches[0]; if(!t) return;
    S.tX = t.clientX; S.tY = t.clientY; S.tAt = Date.now(); S.tMoved = 0; S.tST = box.scrollTop;
  }, { passive: true });
  box.addEventListener("touchmove", function(e){
    var t = e.changedTouches[0]; if(!t) return;
    S.tMoved = Math.max(S.tMoved, Math.hypot(t.clientX - S.tX, t.clientY - S.tY));
    if(S.tMoved > 10) S.armed = true;
  }, { passive: true });
  box.addEventListener("touchend", function(e){
    if(!S.on) return;
    var t = e.changedTouches[0]; if(!t) return;
    var moved = Math.max(S.tMoved, Math.hypot(t.clientX - S.tX, t.clientY - S.tY));
    if(moved > 12 || Date.now() - S.tAt > 400) return;  /* 拖动/长按, 不是点按 */
    if(asstImmInteractive(e.target)) return;            /* 点在按钮/链接上不介入 */
    if(Date.now() - S.lastEvtAt < 600) return;          /* 决策时刻: 刚滚过 = 止滑 */
    if(Math.abs(box.scrollTop - S.tST) > 8) return;     /* 触摸期间内容还在滚 */
    asstImmSet(false);
  }, { passive: true });
}
function asstHooks(think){
  var down = false;  /* 本轮已切备用 */
  var ctrl = (typeof AbortController === "function") ? new AbortController() : null;
  var stopped = false;
  var stopFns = [];
  __asstStopFn = function(){
    if(stopped) return;
    stopped = true;
    if(ctrl) try{ ctrl.abort(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    /* 长任务工具（如蒸馏）靠 onStop 收到停止信号；复制后清空，保证每个回调只触发一次 */
    var fs = stopFns.slice(); stopFns.length = 0;
    fs.forEach(function(fn){ try{ fn(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } });
  };
  function onStop(fn){
    if(typeof fn !== "function") return;
    if(stopped){ try{ fn(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } return; }
    stopFns.push(fn);
  }
  function sig(){ return ctrl ? {signal: ctrl.signal} : undefined; }
  function withModel(c, m){ var cc = {}; for(var k in c) cc[k] = c[k]; if(typeof LLM !== "undefined") Object.assign(cc,LLM.resolve(down ? "assistBackup" : "assist")); cc.model = m; return cc; }
  function primaryOf(c){ if(typeof LLM !== "undefined") return LLM.resolve("assist").model; return (c && c.asstModel) || (c && c.model) || ""; }
  function backupOf(c){
    if(typeof LLM !== "undefined" && LLM.hasAssistBackup && !LLM.hasAssistBackup()) return "";
    var target = typeof LLM !== "undefined" ? LLM.resolve("assistBackup") : {model:c && c.asstBackup};
    var model = String(target.model || "").trim();
    return !target.follow && model !== String(primaryOf(c) || "").trim() ? model : "";
  }
  function cancelled(e){ return stopped || (e && e.name === "AbortError" && !e.__stalled); }
  function note(c, stalled){ try{ asstSay(stalled ? "主模型长时间无响应，已切换到备用模型（" + backupOf(c) + "）继续。" : "主模型响应异常，已切换到备用模型（" + backupOf(c) + "）继续。", false); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
  /* 卡死看门狗（2026-12-03 晚，评估 Q2 定性后加）：RP_NET 自带 300 秒超时，
   * 主模型沉默卡死时用户要干等 300 秒才轮得到备用。每次调用单独配一个
   * AbortController（与本轮停止键联动），STALL_MS 内毫无产出就掐掉，
   * 由外层既有的切备用路径接手。流式以「已吐字」为产出：吐过字不掐，
   * 长生成有进度条和停止键兜底。__ASST_STALL_MS 可由测试覆盖。 */
  function stallMs(){ return (typeof window !== "undefined" && window.__ASST_STALL_MS) || 90000; }
  function attempt(makeCall, progOf){
    return new Promise(function(resolve, reject){
      var cc = (typeof AbortController === "function") ? new AbortController() : null;
      var settled = false, stalled = false;
      function onTurnAbort(){ if(cc) try{ cc.abort(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
      if(ctrl && ctrl.signal){
        if(ctrl.signal.aborted) onTurnAbort();
        else ctrl.signal.addEventListener("abort", onTurnAbort, {once: true});
      }
      /* 赛跑语义：不指望底层 promise 被 abort 后一定拒绝（completeTools 曾把
       * abort 吞掉偷偷重发）——到点且进度没变就由本层判卡死、直接拒绝，
       * 底层请求尽力掐掉，迟到的结果由 settled 守卫丢弃。流式按块计数：
       * 还在吐字就续命一个周期，停住才判死。 */
      var lastProg = progOf ? progOf() : 0;
      var timer = null;
      function cleanup(){
        clearTimeout(timer);
        if(ctrl && ctrl.signal) ctrl.signal.removeEventListener("abort", onTurnAbort);
      }
      function arm(){
        timer = setTimeout(function(){
          if(settled) return;
          var p = progOf ? progOf() : 0;
          if(p !== lastProg){ lastProg = p; arm(); return; }
          stalled = true; onTurnAbort();
          settled = true;
          cleanup();
          var e = new Error("主模型长时间无响应");
          e.__stalled = true;
          reject(e);
        }, stallMs());
      }
      arm();
      var sg = cc ? {signal: cc.signal} : undefined;
      Promise.resolve().then(function(){ return makeCall(sg); }).then(function(r){ if(settled) return; settled = true; cleanup(); resolve(r); },
        function(e){ if(settled) return; settled = true; cleanup(); try{ e.__stalled = stalled || e.__stalled; }catch(_){ console.warn('[fusheng]', _ && _.message || _); } reject(e); });
    });
  }
  function isEmpty(r){ return !r || (emptyText(r.text) && (!r.calls || !r.calls.length)); }
  /* 空答复统一口径（2026-12-03 晚）：三条调用路径都把「回空」视为失败——
   * 有备用先切备用，备用也空（或没备用）就抛 EMPTY_MSG，由 UI 明确提示，
   * 绝不让空文本一路传到面板静默消失。 */
  var EMPTY_MSG = "模型没有返回内容，请重试";
  function emptyText(r){ var text = String(r == null ? "" : r).trim(); return !text || text === "(空回复)"; }
  function callChat(c, ms, t){
    var b = backupOf(c), use = (down && b) ? b : primaryOf(c);
    if(typeof LLM !== "undefined") c=Object.assign({},c,LLM.resolve(down && b ? "assistBackup" : "assist"));
    function once(m){ if(typeof LLM !== "undefined") c=Object.assign({},c,LLM.resolve(down ? "assistBackup" : "assist")); return attempt(function(sg){ return RP_NET.complete(withModel(c, m), ms, t, null, sg); }); }
    function noEmpty(r){ if(emptyText(r)) throw new Error(EMPTY_MSG); return r; }
    return once(use).then(function(r){
      if(!emptyText(r)) return r;
      if(b && !down && !stopped){ down = true; note(c); return once(b).then(noEmpty); }
      throw new Error(EMPTY_MSG);
    }, function(e){
      if(cancelled(e)) throw e;
      if(b && !down){ down = true; note(c, e && e.__stalled); return once(b).then(noEmpty); }
      throw e;
    });
  }
  /* 流式（二档⑤）：逐块回调 onChunk，返回全文。主模型零字失败才切备用；
   * 已经吐字再断，交给引擎回退非流式，不在这里重发免得重复。 */
  function callChatStream(c, ms, t, onChunk){
    var b = backupOf(c), use = (down && b) ? b : primaryOf(c);
    if(typeof LLM !== "undefined") c=Object.assign({},c,LLM.resolve(down && b ? "assistBackup" : "assist"));
    var got = false, gotN = 0;
    var wrap = function(ch){ got = true; gotN++; onChunk(ch); };
    function once(m){
      return attempt(function(sg){
        return RP_NET.stream(withModel(c, m), ms, {temperature: t, signal: sg ? sg.signal : undefined}, wrap);
      }, function(){ return gotN; }).then(function(text){
        if(emptyText(text)) throw new Error(EMPTY_MSG);
        return text;
      });
    }
    return once(use).catch(function(e){
      if(got || !b || down || cancelled(e)) throw e;
      down = true; note(c, e && e.__stalled);
      return once(b);
    });
  }
  function callChatEx(c, ms, t, tools){
    var b = backupOf(c), use = (down && b) ? b : primaryOf(c);
    if(typeof LLM !== "undefined") c=Object.assign({},c,LLM.resolve(down && b ? "assistBackup" : "assist"));
    function once(m){
      return attempt(function(sg){ return RP_NET.completeTools(withModel(c, m), ms, t, tools, sg); }).then(function(r){
        if(isEmpty(r)) throw new Error(EMPTY_MSG);
        return r;
      });
    }
    return once(use).catch(function(e){
      if(!b || down || cancelled(e)) throw e;
      down = true; note(c, e && e.__stalled);
      return once(b);
    });
  }
  return {onSay: function(t){ asstSay(t, false); },
    onTool: function(name, label){ asstToolLine(name, label); if(think) think.textContent = "正在查证…"; },
    onToolFail: function(name, label){ asstToolLine(name, label, true); if(think) think.textContent = "执行失败"; },
    onStep: function(n, cap){ if(think) think.textContent = "正在查证（第 " + n + " 步）…"; },
    onToken: function(txt){ if(think && txt) think.textContent = txt; if(txt){ try{ if(window.asstLogoState) asstLogoState("speak"); }catch(e){} } },
    shouldStop: function(){ return stopped; },
    onStop: onStop,
    onPlan: asstPlanRender, callChat: callChat,
    callChatStream: (typeof RP_NET !== "undefined" && RP_NET.stream) ? callChatStream : null,
    callChatEx: (typeof RP_NET !== "undefined" && RP_NET.completeTools) ? callChatEx : null};
}
/* 在飞守卫（2026-12-03 晚）：引擎的 convo/pendingAction 是模块级单例，
 * 两轮并发会互相踩状态、__asstStopFn 也会被后一轮覆盖。一轮没结束时
 * 再发送/再执行一律忽略并给一句轻提示；结束（成功/失败/停止）后在
 * finally 里可靠释放。sendAssistant 与 asstExecPending 共用同一把锁。
 * 2026-12-15：执行中允许继续输入——消息进排队队列（带 queued 气泡），
 * 确认或澄清期间暂停，停止时丢弃。 */
var __asstBusy = false;
var __asstAsk = null, __asstThink = null;
function asstClearQueue(){
  __asstQueue.splice(0).forEach(function(q){ if(q.el) q.el.remove(); });
}
var __asstQueue = [];
function asstQueueAdd(text, inp){
  var el = null;
  var box = document.getElementById("asst_msgs");
  if(box){
    el = document.createElement("div");
    el.className = "asst_msg user queued";
    el.textContent = text;
    box.appendChild(el);
    box.scrollTop = box.scrollHeight;
  }
  __asstQueue.push({text: text, el: el});
  if(inp) inp.value = "";
}
function asstDrainQueue(r){
  if(r && r.stopped){ asstClearQueue(); return; }
  if((r && (r.pending || r.ask || r.pendingKept)) || __asstAsk || (ASSISTANT.hasPending && ASSISTANT.hasPending())) return;
  if(__asstBusy || !__asstQueue.length) return;
  var item = __asstQueue.shift();
  if(!item) return;
  if(item.el && item.el.classList) item.el.classList.remove("queued");
  asstSendText(item.text, null, item.el).catch(function(e){ console.warn('[fusheng]', e && e.message || e); });
}
function asstModelCfg(){
  var chat = typeof getCfg === "function" ? getCfg() : {};
  var role = typeof LLM !== "undefined" ? LLM.resolve("assist") : null;
  if(!role) return chat;
  // Treat the resolved endpoint and credential as a pair, including an empty key.
  return Object.assign({}, chat, role, {key: role.key || "", keyBase: role.keyBase || role.base || ""});
}
async function asstSendText(text, inp, existingEl){
  if(__asstBusy){ asstQueueAdd(text, inp); return; }
  __asstBusy = true;
  try{ if(window.asstLogoState) asstLogoState("think"); }catch(e){}
  if(inp) inp.value = "";
  if(existingEl){
    if(existingEl.classList) existingEl.classList.remove("queued");
  }else{
    asstSay(text, true);
  }
  __asstAsk = null;
  var think = __asstThink = asstSay("想一想…", false);
  var hk2 = asstHooks(think);
  var cfg = asstModelCfg();
  var ctx = asstCtx();
  try{
    if(ctx.runId && typeof RP_LAZY !== "undefined" && RP_LAZY.ensureRunFs)
      await RP_LAZY.ensureRunFs(ctx.runId);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  asstSetStopVisible(true);
  try{
    var r = await ASSISTANT.chat(text, cfg, hk2.callChat, ctx, hk2);
    if(think) think.remove();
    asstRun(r);
  }catch(e){
    if(think) think.remove();
    asstSay("出错了：" + e.message, false);
  }finally{
    __asstBusy = false;
    asstSetStopVisible(false);
    try{ if(window.asstLogoState) asstLogoState("done"); }catch(e){}
    try{ asstRenderSessions(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    asstFinishQueue(r);
  }
}
function asstFinishQueue(r){
  __asstStopFn = __asstThink = null;
  __asstAsk = r && r.ask;
  asstDrainQueue(r);
}
window.asstExecPending = async (cardEl, doubleOk, actionId)=>{
  if(__asstBusy){ try{ asstSay("上一条还在处理中，等它回复完再执行。", false); }catch(e){ console.warn('[fusheng]', e && e.message || e); } return; }
  if(cardEl) cardEl.remove();
  __asstBusy = true;
  try{ if(window.asstLogoState) asstLogoState("think"); }catch(e){}
  var think = __asstThink = asstSay("执行中…", false);
  var cfg = asstModelCfg();
  asstSetStopVisible(true);
  try{
    var hk = asstHooks(think);
    var r = await ASSISTANT.execPending(cfg, hk.callChat, asstCtx(), hk, {double: !!doubleOk, actionId: actionId});
    if(think) think.remove();
    asstRun(r);
    if(r && r.pendingKept) asstConfirmCard(ASSISTANT._pending());   /* 没带二次确认：改动单重画，仍需二次确认 */
  }catch(e){
    if(think) think.remove();
    asstSay("执行出错了：" + e.message, false);
  }finally{
    __asstBusy = false;
    asstSetStopVisible(false);
    try{ if(window.asstLogoState) asstLogoState("done"); }catch(e){}
    try{ asstRenderSessions(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    asstFinishQueue(r);
  }
};
window.sendAssistant = async ()=>{
  var inp = document.getElementById("asst_in"); if(!inp) return;
  var text = inp.value.trim(); if(!text) return;
  if(__asstBusy){ asstQueueAdd(text, inp); return; }
  return asstSendText(text, inp, null);
};
/* ===== 统一聊天设置面板 (2026-10-07, 借鉴 Marinara Chat Settings) =====
 * 单聊天的所有主要配置一处搞定：Agent 开关、生成参数、世界状态 */
window.showChatSettings = ()=>{
  var runId = CHAT.runId, name = CHAT.name;
  /* 群聊用 chatKey(runId, members.join(","))，与 saveChatParams/saveChatSoulProfile/
   * stPresetChatId/SOUL 门禁同口径；旧实现用 chatKey(runId, CHAT.name)（群聊 name=null），
   * 导致面板看不到刚保存的温度/Soul 覆盖。 */
  var chatId = soulChatId();
  var wsChatId = (typeof simChatKey === "function") ? simChatKey() : chatId;
  var v = document.getElementById("view");

  // Agent 开关状态
  var lkOn = (typeof AGENT_LOREKEEPER !== "undefined") ? AGENT_LOREKEEPER.isEnabled() : true;
  var ctOn = (typeof AGENT_CONTINUITY !== "undefined") ? AGENT_CONTINUITY.isEnabled() : true;
  var ceOff = false;
  try{ ceOff = localStorage.getItem("nd_cardevo_off") === "1"; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var rdOff = false;
  try{ rdOff = localStorage.getItem("nd_reldyn_off") === "1"; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var pushMode = (typeof AGENT_PUSHSTORY !== "undefined") ? AGENT_PUSHSTORY.getMode(chatId) : null;

  // 生成参数 (per-chat)
  var tp = "", mt = "";
  try{
    tp = localStorage.getItem("nd_temp_" + chatId) || "";
    mt = localStorage.getItem("nd_maxtok_" + chatId) || "";
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }

  // ST 预设 (per-chat 覆盖; 键 nd_stpreset_<chatId>)
  var stpHtml = "";
  try{
    if(typeof RP_PRESET !== "undefined" && typeof RP_PRESET.list === "function"){
      var stChatId = (typeof stPresetChatId === "function") ? stPresetChatId() : chatId;
      var stOv = "";
      try{ stOv = stChatId ? (localStorage.getItem("nd_stpreset_" + stChatId) || "") : ""; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      var gCfg = (typeof getRpCfg === "function") ? getRpCfg() : {};
      var gP = gCfg.stPreset ? RP_PRESET.get(gCfg.stPreset) : null;
      var stOpts = RP_PRESET.list().map(function(p){
        return '<option value="' + esc(p.id) + '"' + (p.id === stOv ? " selected" : "") + '>' + esc(p.name) + (p.builtin ? "（内置）" : "") + '</option>';
      }).join("");
      stpHtml = '<div class="card" style="margin-bottom:8px"><div style="font-weight:600;font-size:calc(13px * var(--fs));margin-bottom:8px">🎭 本聊天预设</div>'
        + '<div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-bottom:6px">仅本次聊天生效；留空跟随全局设置。</div>'
        + '<div style="display:flex;gap:8px;align-items:center">'
        + '<select id="cs_stpreset" style="flex:1;padding:6px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:inherit">'
        + '<option value=""' + (!stOv ? " selected" : "") + '>跟随全局' + (gP ? '（' + esc(gP.name) + '）' : '（当前未绑定）') + '</option>'
        + stOpts + '</select>'
        + '<button class="btn" style="font-size:calc(12px * var(--fs))" onclick="saveChatStPreset()">保存</button>'
        + '</div></div>';
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }

  // 世界状态
  var wsHtml = "";
  try{
    if(typeof RP_WORLDSIM !== "undefined" && RP_WORLDSIM.enabled()){
      var st = RP_WORLDSIM.ensure(wsChatId, {novel: (((window.__DATA__||{}).runs||{})[runId]||{}).novel});
      var p = RP_WORLDSIM.curPlace(st);
      wsHtml = `<div class="card" style="margin-bottom:8px"><div style="font-weight:600;font-size:calc(13px * var(--fs));margin-bottom:8px">🌍 世界状态</div>
        <div style="font-size:calc(13px * var(--fs));margin-bottom:4px">时间：${esc(RP_WORLDSIM.fmtTime(st))}</div>
        <div style="font-size:calc(13px * var(--fs));margin-bottom:4px">天气：${esc(RP_WORLDSIM.weatherName(st.wx))} · 地点：${esc(p.name)}</div>
        ${(st.present && st.present.length) ? `<div style="font-size:calc(13px * var(--fs));margin-bottom:4px">在场：${esc(st.present.join("、"))}</div>` : ""}
        <div class="btnrow" style="margin-top:8px">
          <button class="btn" style="font-size:calc(12px * var(--fs))" onclick="wsAdjustTimePrompt()">⏰ 调时间</button>
          <button class="btn" style="font-size:calc(12px * var(--fs))" onclick="wsSetPlacePrompt()">📍 换地点</button>
        </div></div>`;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }

  // 角色变化三期: 人生阶段选段(卡上有 stages 才出现; 单聊限定)
  var stageHtml = "";
  try{
    if(name && typeof RP_STAGE !== "undefined" && typeof findCard !== "undefined"){
      var scard = findCard(runId, name);
      var sstages = RP_STAGE.stagesOf(scard);
      if(sstages.length >= 2){
        var ssel = RP_STAGE.getSel(runId, name);
        /* 走剧本整改三: 未手动选段时, 章节进度自动推导阶段 (手动优先) */
        var sauto = "", schi = -1;
        try{
          if(!ssel && typeof getChapterIdx === "function"){
            schi = getChapterIdx();
            var srun = (window.__DATA__.runs || {})[runId] || {};
            sauto = RP_STAGE.autoStageId(scard, srun.sections || [], schi);
          }
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        var sdefLabel = sauto ? ("跟随章节进度（自动 → " + sauto + "）") : "全书综合（默认）";
        var sstate = ssel ? ("当前：手动选段「" + ssel + "」生效中，章节推进不会改变它。")
          : (sauto ? ("当前：未手动选段，已按章节进度自动定位到「" + sauto + "」（第" + (schi + 1) + "章）；在章节进度里推进章节，阶段会跟着切换。")
          : "当前：全书综合人设（未设章节进度时不自动切段）。");
        stageHtml = `<div class="card" style="margin-bottom:8px"><div style="font-weight:600;font-size:calc(13px * var(--fs));margin-bottom:8px">🕰️ 人生阶段（本次聊天扮演哪个阶段）</div>
      <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-bottom:6px">选定后按该阶段的外貌、目标与关系扮演，且不会知道后续阶段才发生的事；不选则按全书综合人设。</div>
      <div style="font-size:calc(12px * var(--fs));color:var(--gold);margin-bottom:6px">${esc(sstate)}</div>
      <div style="display:flex;gap:8px;align-items:center">
        <select id="cs_stage_sel" style="flex:1;padding:6px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:inherit">
          <option value="" ${!ssel ? "selected" : ""}>${esc(sdefLabel)}</option>
          ${sstages.map(s=>`<option value="${esc(s.stage_id)}" ${ssel===s.stage_id ? "selected" : ""}>${esc(s.stage_id)} · ${esc(s.age_range || "")}</option>`).join("")}
        </select>
        <button class="btn" style="font-size:calc(12px * var(--fs))" onclick="saveChatStage()">保存</button>
      </div></div>`;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }

  // Soul 模型覆盖：已存覆盖但对应 profile 已不存在时也要回显，不能让面板假装"不覆盖"
  var soulOptsHtml = "";
  if(typeof RP_SOUL_CFG !== "undefined"){
    try{
      var soulOv = RP_SOUL_CFG.getChatOverride(chatId) || "";
      var soulList = RP_SOUL_CFG.list() || [];
      soulOptsHtml = soulList.map(function(p){
        return `<option value="${esc(p.name)}" ${soulOv===p.name?"selected":""}>${esc(p.name)} · ${esc(p.model||"")}</option>`;
      }).join("");
      if(soulOv && !soulList.some(function(p){ return p.name === soulOv; })){
        soulOptsHtml += `<option value="${esc(soulOv)}" selected>${esc(soulOv)} · （配置已不存在）</option>`;
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }

  /* Soul 调试/性能卡片各自容错，任何一个抛错都不能拖垮整个设置面板 */
  var soulDebugHtml = "", soulPerfHtml = "", soulFallbackHtml = "";
  if(typeof RP_SOUL_CFG !== "undefined"){
    try{ soulDebugHtml = `<div id="soul_debug_wrap" style="margin-bottom:8px">${RP_SOUL_CFG.debugHTML()}</div>`; }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{ soulPerfHtml = `<div id="soul_perf_wrap" style="margin-bottom:8px">${RP_SOUL_CFG.perfHTML()}${RP_SOUL_CFG.costHTML()}</div>`; }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{ soulFallbackHtml = `<div style="margin-bottom:8px">${RP_SOUL_CFG.fallbackHTML()}${RP_SOUL_CFG.promptPreviewHTML()}</div>`; }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }

  var html = `<h2 class="sec">🎛️ 聊天设置</h2>
    <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-bottom:12px">本次聊天的专属配置，不影响其他聊天</div>

    <div class="card" style="margin-bottom:8px"><div style="font-weight:600;font-size:calc(13px * var(--fs));margin-bottom:8px">🤖 AI 助手</div>
      ${asstToggle("📚 Lorebook Keeper", "聊天自动提炼世界书", lkOn, "toggleLK")}
      ${asstToggle("🔍 Continuity Checker", "检查逻辑矛盾", ctOn, "toggleCT")}
      ${asstToggle("📝 角色卡审计", "建议角色成长更新", !ceOff, "toggleCE")}
      ${asstToggle("🔗 关系动态", "聊天中关系演变", !rdOff, "toggleRD")}
      ${asstToggle("🎬 导演档（走原著线）", "开=自由档（节点间隙可原创小事件）/关=原著档（只走蓝图）", (function(){ try{ return typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN.directorMode() === "free"; }catch(e){ return false; } })(), "toggleDirectorMode")}
      ${asstToggle("💌 NPC 主动消息", "关系够深时，角色会在你回来时主动发消息（仅 App 内、每天至多一条）", (function(){ try{ return typeof RP_AMBIENT === "undefined" || RP_AMBIENT.enabled(); }catch(e){ return true; } })(), "toggleAmbient")}
      ${typeof RP_SOUL_ORCH!=="undefined" ? asstToggle("👥 Soul 多智能体", "多角色并行独立回应", (function(){ try{ return localStorage.getItem("nd_soulmode_off_"+soulChatId())!=="1"; }catch(e){ return true; } })(), "toggleSoulMode") : ""}
      <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0">
        <div><div style="font-size:calc(13px * var(--fs))">🚀 Push Story</div>
        <div style="font-size:calc(11px * var(--fs));color:var(--ink-faint)">${pushMode ? "已武装（" + (pushMode === "natural" ? "顺推" : "意外") + "），下条回复生效" : "一键推进剧情"}</div></div>
        <button class="btn" style="font-size:calc(12px * var(--fs));padding:4px 10px" onclick="togglePushStory(event);showChatSettings();">${pushMode ? "解除" : "武装"}</button>
      </div>
    </div>

    <div class="card" style="margin-bottom:8px"><div style="font-weight:600;font-size:calc(13px * var(--fs));margin-bottom:8px">${icon("settings", 14)} 生成参数（本次聊天）</div>
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">
        <span style="font-size:calc(13px * var(--fs))">温度</span>
        <input id="cs_temp" type="number" step="0.1" min="0" max="2" value="${esc(tp)}" placeholder="默认"
          style="width:80px;padding:6px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:inherit">
        <span style="font-size:calc(13px * var(--fs))">最大token</span>
        <input id="cs_maxtok" type="number" step="100" min="100" value="${esc(mt)}" placeholder="默认"
          style="width:90px;padding:6px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:inherit">
        <button class="btn" style="font-size:calc(12px * var(--fs))" onclick="saveChatParams()">保存</button>
      </div>
      <div style="font-size:calc(11px * var(--fs));color:var(--ink-faint)">留空用全局设置。温度越高越发散，0-2。</div>
    </div>

    ${stpHtml}

    ${typeof RP_SOUL_CFG!=="undefined" ? `<div class="card" style="margin-bottom:8px"><div style="font-weight:600;font-size:calc(13px * var(--fs));margin-bottom:8px">🔌 Soul 模型（本次聊天覆盖）</div>
      <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-bottom:6px">覆盖角色卡上的绑定，仅本次聊天有效</div>
      <div style="display:flex;gap:8px;align-items:center">
        <select id="cs_soul_profile" class="soulctl" style="flex:1;padding:6px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:inherit">
          <option value="">不覆盖（用角色绑定）</option>
          ${soulOptsHtml}
        </select>
        <button class="btn soulctl" onclick="saveChatSoulProfile()">保存</button>
      </div></div>` : ""}

    ${wsHtml}

    ${stageHtml}

    ${soulDebugHtml}
    ${soulPerfHtml}
    ${soulFallbackHtml}

    <div class="card" style="margin-bottom:8px"><div style="font-weight:600;font-size:calc(13px * var(--fs));margin-bottom:8px">🔗 快捷入口</div>
      <div class="btnrow">
        <button class="btn" style="font-size:calc(12px * var(--fs))" onclick="showRelManager()">关系管理</button>
        ${CHAT.mode!=="group" && typeof RP_EMOTION!=="undefined"?`<button class="btn" onclick="RP_EMOTION.show()">当前情绪</button>`:""}
        ${CHAT.mode!=="group" && typeof RP_EPISTEMIC!=="undefined"?`<button class="btn" onclick="RP_EPISTEMIC.show()">认知图</button>`:""}
        <button class="btn" style="font-size:calc(12px * var(--fs))" onclick="showCardEvo()">卡更新建议</button>
        <button class="btn" style="font-size:calc(12px * var(--fs))" onclick="loreEditor('${jq(CHAT.runId)}','chat')">世界书</button>
        <button class="btn" style="font-size:calc(12px * var(--fs))" onclick="openBgmPanel()">🎵 背景音乐</button>
      </div>
    </div>

    <button class="btn" onclick="showChat()">返回聊天</button>`;
  v.innerHTML = html;
};
function asstToggle(name, desc, on, fn){
  return `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0">
    <div><div style="font-size:calc(13px * var(--fs))">${name}</div>
    <div style="font-size:calc(11px * var(--fs));color:var(--ink-faint)">${desc}</div></div>
    <button class="btn${on ? " primary" : ""}" style="font-size:calc(12px * var(--fs));padding:4px 14px" onclick="${fn}();showChatSettings();">${on ? "开" : "关"}</button>
  </div>`;
}
window.saveChatStage = ()=>{
  var s = document.getElementById("cs_stage_sel");
  if(!s || typeof RP_STAGE === "undefined") return;
  RP_STAGE.setSel(CHAT.runId, CHAT.name, s.value || "");
  showChatSettings();
};
window.toggleLK = ()=>{ AGENT_LOREKEEPER.setEnabled(!AGENT_LOREKEEPER.isEnabled()); };
window.toggleCT = ()=>{ AGENT_CONTINUITY.setEnabled(!AGENT_CONTINUITY.isEnabled()); };
window.toggleCE = ()=>{ AGENT_CARDEVO.setEnabled(localStorage.getItem("nd_cardevo_off") === "1"); };
window.toggleRD = ()=>{ AGENT_RELATIONS.setEnabled(localStorage.getItem("nd_reldyn_off") === "1"); };
window.toggleDirectorMode = ()=>{ if(typeof RP_PLOTRUN !== "undefined") RP_PLOTRUN.setDirectorMode(RP_PLOTRUN.directorMode() === "free" ? "canon" : "free"); };
window.toggleAmbient = ()=>{ if(typeof RP_AMBIENT !== "undefined") RP_AMBIENT.setEnabled(!RP_AMBIENT.enabled()); };
/* Soul 开关的 chatId 必须与 chat.js sendGroup 里门禁用的 _sChatId 一致:
 * chatKey(runId, members.join(",")), 而不是 chatKey(runId, CHAT.name)
 * (群聊时 CHAT.name 为 null, 曾导致开关写错 key, 门禁永远读不到)。
 * 2026-10-13 修。 */
function soulChatId(){
  var nm = (CHAT.mode === "group" && CHAT.members && CHAT.members.length) ? CHAT.members.join(",") : CHAT.name;
  return (typeof chatKey !== "undefined") ? chatKey(CHAT.runId, nm) : (CHAT.runId + "|" + nm);
}
window.toggleSoulMode = ()=>{
  var chatId = soulChatId();
  try{
    var wasOff = localStorage.getItem("nd_soulmode_off_" + chatId) === "1";
    if(typeof RP_SOUL_ORCH !== "undefined") RP_SOUL_ORCH.setSoulMode(chatId, wasOff);
    if(wasOff && typeof RP_SOUL_CFG !== "undefined") RP_SOUL_CFG.maybeShowGuide(chatId);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.saveChatParams = ()=>{
  var chatId = soulChatId();
  var tpEl = document.getElementById("cs_temp"), mtEl = document.getElementById("cs_maxtok");
  if(!tpEl && !mtEl) return;
  var ok = true, err = null;
  try{
    if(tpEl){
      var tp = tpEl.value;
      if(tp) localStorage.setItem("nd_temp_" + chatId, tp); else localStorage.removeItem("nd_temp_" + chatId);
    }
    if(mtEl){
      var mt = mtEl.value;
      if(mt) localStorage.setItem("nd_maxtok_" + chatId, mt); else localStorage.removeItem("nd_maxtok_" + chatId);
    }
  }catch(e){ ok = false; err = e; console.warn('[fusheng]', e && e.message || e); }
  if(!ok){
    rpToast((typeof isQuotaErr === "function" && isQuotaErr(err)) ? "存储空间已满，聊天参数未保存" : "聊天参数保存失败");
    return;
  }
  rpToast("已保存");
};
/* 2026-12-06 第一步: 本聊天 ST 预设绑定。空值 = 删除覆盖、跟随全局。 */
window.saveChatStPreset = ()=>{
  var sel = document.getElementById("cs_stpreset");
  if(!sel) return;
  var id = sel.value || "";
  var cid = (typeof stPresetChatId === "function") ? stPresetChatId() : null;
  if(!cid){ rpToast("当前不在可绑定的聊天中，无法保存本聊天预设。"); return; }
  var ok = true, err = null;
  try{
    if(id) localStorage.setItem("nd_stpreset_" + cid, id);
    else localStorage.removeItem("nd_stpreset_" + cid);
  }catch(e){ ok = false; err = e; console.warn('[fusheng]', e && e.message || e); }
  if(!ok){
    rpToast((typeof isQuotaErr === "function" && isQuotaErr(err)) ? "存储空间已满，本聊天预设未保存" : "本聊天预设保存失败");
    return;
  }
  var nm = "";
  try{ var p = (typeof RP_PRESET !== "undefined" && id) ? RP_PRESET.get(id) : null; nm = p ? p.name : ""; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  rpToast(id ? "本聊天预设已设为「" + (nm || id) + "」" : "已恢复跟随全局预设");
  showChatSettings();
};
window.saveChatSoulProfile = ()=>{
  var chatId = soulChatId();
  var sel = document.getElementById("cs_soul_profile");
  if(!sel) return;
  var v = sel.value;
  var ok = true, err = null;
  try{
    if(typeof RP_SOUL_CFG !== "undefined") RP_SOUL_CFG.setChatOverride(chatId, v);
    var now = "";
    try{ now = localStorage.getItem("nd_soul_profile_" + chatId) || ""; }
    catch(e){ ok = false; err = e; }
    if(ok && now !== v){ ok = false; err = new Error("write verify failed"); }
  }catch(e){ ok = false; err = e; console.warn('[fusheng]', e && e.message || e); }
  if(!ok){
    rpToast((typeof isQuotaErr === "function" && isQuotaErr(err)) ? "存储空间已满，Soul 模型覆盖未保存" : "Soul 模型覆盖保存失败");
    return;
  }
  rpToast(v ? "已覆盖为「" + v + "」" : "已清除覆盖");
};
window.wsAdjustTimePrompt = async ()=>{
  var m = await uiPrompt("推进时间", "推进多少分钟？（如 30）", "30");
  if(!m) return;
  var chatId = (typeof simChatKey === "function") ? simChatKey() : ((typeof chatKey !== "undefined") ? chatKey(CHAT.runId, CHAT.name) : (CHAT.runId + "|" + CHAT.name));
  try{ RP_WORLDSIM.adjustTime(chatId, parseInt(m) || 0, {}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  showChatSettings();
};
window.wsSetPlacePrompt = async ()=>{
  var p = await uiPrompt("移动地点", "去哪里？", "");
  if(!p) return;
  var chatId = (typeof simChatKey === "function") ? simChatKey() : ((typeof chatKey !== "undefined") ? chatKey(CHAT.runId, CHAT.name) : (CHAT.runId + "|" + CHAT.name));
  try{ RP_WORLDSIM.moveTo(chatId, p, {}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  showChatSettings();
};
window.showSystem = ()=>{
if(!LAST_SYSTEM){ rpToast("先发一句话，引擎组装好人设 prompt 后这里才能预览。"); return; }
__backAction = ()=>showChat();
titleEl.textContent = "人设 prompt 预览"; subEl.textContent = CHAT.name||"";
view.innerHTML = `<button class="back" onclick="showChat()">${icon("back")} 返回聊天</button>
<pre style="white-space:pre-wrap;font-size:calc(13px * var(--fs));background:var(--card2);color:var(--ink-dim);border:1px solid var(--line);border-radius:10px;padding:12px">${esc(LAST_SYSTEM)}</pre>`;
window.scrollTo(0,0);
};

/* ============ P0-5 Prompt 诊断 (简洁版: 分段条 + 列表, 非极客面板) ============ */
function promptDiagAssembly(){
try{
const lp = window.__LAST_PROMPT__;
if(lp && lp.assembly && typeof lp.assembly === "object") return lp.assembly;
if(typeof RP_PROMPT !== "undefined" && RP_PROMPT){
if(typeof RP_PROMPT.getLastAssembly === "function") return RP_PROMPT.getLastAssembly();
if(RP_PROMPT.lastAssembly) return RP_PROMPT.lastAssembly;
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return null;
}
function recordLastPrompt(stats){
window.__LAST_PROMPT__ = {stats: stats || null,
hasWorldsim: !!(stats && stats.hasWorldsim), hasDirector: !!(stats && stats.hasDirector),
memPools: (stats && stats.memPools) || null,
assembly: promptDiagAssembly()};
}
const DIAG_SEG_LABELS = {identity:"身份", persona:"玩家人设", narrator:"叙事者模式", core:"核心人设",
memory:"长期记忆", speech:"说话方式", appearance:"外貌与举止", examples:"对话示例", background:"背景", relations:"人物关系", lore:"世界书",
charDesc:"角色描述(ST)", charPers:"叙事者+说话方式(ST)", scenario:"背景(ST)", loreBefore:"世界书(前)", scene:"当前场景",
ooc:"OOC 纠错", tags:"行为标签", sysprompt:"卡片系统提示", flair:"文风档"};
const DIAG_POOL_LABELS = {important:"重要池（铁律/置顶/画像库/心境）", recent:"近期池（事件库）", similar:"长远池（记录库/往事）", memory:"记忆正文", legacy:"旧版记忆"};
/* 人设保真行 (Persistent Personas? 方法论落地): 只展示机制状态, 不编造偏离度分数。
 * 铁律/弧光 = 本轮 prompt 是否真实注入了对应段; 末尾纠偏恒为 ✓ (prompt 末位 system 必有);
 * 二遍对齐 = 上次对齐距今轮数与是否改动 (localStorage 记录, 如实呈现)。 */
const ppaFidelityText = ()=>{
try{
let key = null;
if(CHAT.mode === "group") key = groupKey(CHAT.runId, CHAT.members||[]);
else if(CHAT.mode === "traverse") key = "nd_travchat_" + CHAT.travId;
else key = chatKey(CHAT.runId, CHAT.name);
const raw = (typeof RP_PPA !== "undefined") ? RP_PPA.lastAlign(key) : null;
if(!raw) return "未运行";
const cur = getHistSafe(chatHistKey()).length;
const n = Math.max(0, cur - (raw.len||0));
return (n === 0 ? "本轮" : n + " 轮前") + (raw.changed ? " · 已修正" : " · 无修改");
}catch(e){ return "未运行"; }
};
window.promptBpToggle = (kind)=>{
const bp = RP_PROMPT.blueprint();
RP_PROMPT.setBlueprintSeg(kind, bp[kind] === false);
promptDiag();
};
window.promptBpRestore = (i)=>{
if(RP_PROMPT.restoreBlueprint(i)){ rpToast("已恢复该版本蓝图"); promptDiag(); }
};
/* AIRP A2: 本轮请求装配下钻面板（A1 lastAssembly 只读消费） */
const DIAG_WB_REASONS = {matched:"命中",disabled:"已停用","condition-failed":"条件未满足",
"no-primary-hit":"主词未命中","secondary-failed":"辅词不符","budget-exceeded":"超预算",
"hit-limit":"命中上限","probability-rejected":"概率未中","group-filtered":"分组过滤",
"knower-filtered":"知情人隔离","sealed-future":"后续幕封存","director-only":"导演全知隔离","secret-card":"角色底牌隔离"};
const DIAG_MEM_REASONS = {selected:"入选","budget-exceeded":"超预算","perspective-filtered":"视角隔离",
"source-invalid":"出处失效","sealed-future":"后续幕封存","director-only":"导演全知隔离","secret-card":"角色底牌隔离",
"superseded":"已被替代","resolved-stale":"已解决旧事","expired":"已过期","irrelevant":"当前无关",
"episodic-conflict":"情景原话优先",deleted:"已删除",pending:"待确认"};
const DIAG_KNOW_LAYERS = {direct:"亲历", heard:"听闻", rumor:"传闻", director:"导演全知"};
const DIAG_AUDIT_REASONS = {"permission-none":"禁止可见/写入","permission-readonly":"只读禁改",
"out-of-range":"越界拒绝","delta-exceeded":"单轮超幅","missing-evidence":"缺本轮证据",
"fabricated-evidence":"伪造证据","stage-gate":"阶段门限","clamped-to-policy":"按规裁定","accepted":"校验通过"};
const DIAG_HIST_REASONS = {"pair-kept":"成对保留",kept:"保留","pair-over-budget":"成对超预算",
"over-budget":"超预算","budget-exhausted":"预算耗尽"};
const DIAG_SEG_REASONS = {"over-budget":"超预算"};
function promptDiagReason(map, code){
const c = String(code == null ? "" : code);
return (map && map[c] ? map[c] + " " : "") + "<code>" + esc(c || "—") + "</code>";
}
function promptDiagEmpty(msg){
return `<div class="card"><div class="empty">${esc(msg)}</div></div>`;
}
function promptDiagPlotDecision(asm){
const d = asm && asm.plotDecision;
if(!d) return `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">剧情判定</div><div class="empty">本轮暂无剧情节点判定</div></div>`;
const status = d.status === "diverged" ? "偏离·软拉回" : d.status === "choice_card" ? "偏离·交回选择权"
  : d.status === "aside" ? "暂离主线·保留锚点" : d.status === "branch" ? "用户改命·已认账"
  : d.ok ? (d.status === "forced" ? "死锁保险放行" : "允许推进") : "等待玩家行动";
const missing = Array.isArray(d.missing) && d.missing.length
  ? d.missing.map(x=>esc(x)).join("；") : "—";
let evidence = "—";
try{ evidence = esc(JSON.stringify(d.evidence || {}, null, 2)); }catch(e){ evidence = "—"; }
const dc = d.directorControl || {};
const a = dc.anchor || {};
const ledger = Array.isArray(dc.divergenceLedger) ? dc.divergenceLedger : [];
const anchorText = a.nodeId ? `<div class="kv">主线锚点：${esc(a.stageTitle || a.stageId || "")} · ${esc(a.nodeTitle || a.nodeId)} · 目标：${esc(a.goal || "未记录")} · 未兑现钩子：${esc((a.unfulfilledHooks || []).join("、") || "无")}</div>` : "";
const ledgerText = ledger.length ? `<div class="kv">偏离账：${ledger.map(x=>esc((x.status||"") + " / " + (x.disposition||"") + " / " + (x.evidence||""))).join("；")}</div>` : "";
return `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">剧情判定</div>`
+ `<div class="storow"><span>结果</span><span>${esc(status)}</span></div>`
+ `<div class="storow"><span>理由</span><span>${promptDiagReason({}, d.reason)}</span></div>`
+ anchorText + ledgerText + `<div class="kv">缺失条件：${missing}</div>`
+ `<pre style="white-space:pre-wrap;font-size:calc(12px * var(--fs));background:var(--card2);color:var(--ink-dim);border:1px solid var(--line);border-radius:8px;padding:8px;margin:6px 0 0">证据：${evidence}</pre></div>`;
}
function promptDiagOverview(asm, s, lp){
const segs = (asm && Array.isArray(asm.segments)) ? asm.segments : [];
const wbRows = (asm && Array.isArray(asm.worldbookDiagnostics)) ? asm.worldbookDiagnostics : [];
const memRows = (asm && Array.isArray(asm.memoryRows)) ? asm.memoryRows : [];
const b = (asm && asm.budget) || {};
const t = (asm && asm.totals) || {};
const maxCtx = b.maxCtx != null ? b.maxCtx : (s.maxCtx != null ? s.maxCtx : "—");
const response = b.response != null ? b.response : "—";
const priming = b.priming != null ? b.priming : "—";
const avail = b.avail != null ? b.avail : (s.avail != null ? s.avail : "—");
const sysTok = b.sysTokens != null ? b.sysTokens : s.sysTokens;
const histTok = b.histTokens != null ? b.histTokens : s.histTokens;
const hKeep = (asm && Array.isArray(asm.historyKeep)) ? asm.historyKeep : [];
const hDrop = (asm && Array.isArray(asm.historyDrop)) ? asm.historyDrop : [];
const segRows = asm ? segs.map(sg=>{
const inc = sg && sg.included !== false;
const reason = (sg && sg.reason) ? ` · ${promptDiagReason(DIAG_SEG_REASONS, sg.reason)}` : "";
return `<div class="storow"><span>${esc(DIAG_SEG_LABELS[sg.kind] || sg.kind || "?")} <span class="meta">${esc(sg.sourcePath || "")}</span></span>`
+ `<span>${Number(sg.tokens) || 0} tok · ${inc ? "已注入" : "已裁剪"}${reason}</span></div>`;
}).join("") : "";
const dropRows = hDrop.map(h=>
`<div class="storow"><span>history#${esc(h.index)} · ${esc(h.role || "")}</span>`
+ `<span>${Number(h.tokens) || 0} tok · ${promptDiagReason(DIAG_HIST_REASONS, h.reason)}${h.pairProtected ? " · 成对保护" : ""}</span></div>`
).join("");
const kfFiltered = (asm && asm.knowledgeFilter && Array.isArray(asm.knowledgeFilter.filtered)) ? asm.knowledgeFilter.filtered : [];
const auditAll = (typeof RP_ADJUDICATE !== "undefined" && RP_ADJUDICATE && typeof RP_ADJUDICATE.getAuditLog === "function") ? RP_ADJUDICATE.getAuditLog() : [];
const nav = `<div class="btnrow">`
+ `<button class="btn ghost" onclick="promptDiag('segments')">逐条正文（${segs.length}）</button>`
+ `<button class="btn ghost" onclick="promptDiag('worldbook')">世界书诊断（${wbRows.length}）</button>`
+ `<button class="btn ghost" onclick="promptDiag('memory')">记忆诊断（${memRows.length}）</button>`
+ `<button class="btn ghost" onclick="promptDiag('knowledge')">所知与权限审计（${kfFiltered.length + auditAll.length}）</button>`
+ `<button class="btn ghost" onclick="promptDiag('history')">历史裁剪（${hDrop.length}）</button></div>`;
if(!asm){
return `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">本轮请求装配 · 总览</div>`
+ `<div class="meta">输入上限 ${esc(maxCtx)} · 可用预算 ${esc(avail)} tokens</div>`
+ `<div class="empty">本轮暂无请求装配快照（发送一条消息后重试）</div>${nav}</div>`
+ promptDiagPlotDecision(asm);
}
return `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">本轮请求装配 · 总览</div>`
+ `<div class="meta">输入上限 ${esc(maxCtx)} · 输出预留 ${esc(response)} · 引导预留 ${esc(priming)} · 可用预算 ${esc(avail)} tokens</div>`
+ promptDiagPlotDecision(asm)
+ `<div class="storow"><span>系统段合计</span><span>${esc(sysTok)} tok</span></div>`
+ `<div class="storow"><span>聊天历史</span><span>${esc(histTok)} tok · 保留 ${hKeep.length} 条 · 裁剪 ${hDrop.length} 条</span></div>`
+ `<div class="storow"><span>出站消息</span><span>${esc(t.messageCount != null ? t.messageCount : "—")} 条 · ${esc(t.messagesTokens != null ? t.messagesTokens : "—")} tok</span></div>`
+ `<div class="storow"><span>预设 / ST 预设</span><span>${esc((asm.preset || s.preset || "—"))}${asm.stPreset ? " / " + esc(asm.stPreset) : ""}</span></div>`
+ nav
+ `<div class="name" style="font-size:calc(12px * var(--fs));margin-top:8px">各段 token / 裁剪</div>`
+ (segRows || `<div class="empty">本轮无分段装配数据</div>`)
+ `<div class="name" style="font-size:calc(12px * var(--fs));margin-top:8px">历史裁剪</div>`
+ (hDrop.length ? dropRows : `<div class="empty">本轮无历史裁剪</div>`)
+ `</div>`;
}
function promptDiagSegments(asm){
if(!asm) return promptDiagEmpty("本轮暂无请求装配快照（发送一条消息后重试）");
const segs = Array.isArray(asm.segments) ? asm.segments : [];
if(!segs.length) return promptDiagEmpty("本轮无分段装配数据");
const rows = segs.map(sg=>{
const inc = sg && sg.included !== false;
const reason = (sg && sg.reason) ? ` · 原因码 ${promptDiagReason(DIAG_SEG_REASONS, sg.reason)}` : "";
return `<div class="card"><div class="storow"><span>${esc(DIAG_SEG_LABELS[sg.kind] || sg.kind || "?")} · 来源 <span class="meta">${esc(sg.sourcePath || "（无来源路径）")}</span></span>`
+ `<span>${Number(sg.tokens) || 0} tok · ${inc ? "已注入" : "已裁剪"}${reason}</span></div>`
+ `<pre style="white-space:pre-wrap;font-size:calc(12px * var(--fs));background:var(--card2);color:var(--ink-dim);border:1px solid var(--line);border-radius:8px;padding:8px;margin:6px 0 0">${esc(sg.text == null ? "" : sg.text)}</pre></div>`;
}).join("");
return `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">逐条原始正文与来源路径</div>`
+ `<div class="meta">共 ${segs.length} 段 · 已注入 ${segs.filter(x=>x.included !== false).length} 段 · 已裁剪 ${segs.filter(x=>x.included === false).length} 段</div></div>`
+ rows;
}
function promptDiagWorldbook(asm){
if(!asm) return promptDiagEmpty("本轮暂无请求装配快照（发送一条消息后重试）");
const rows = Array.isArray(asm.worldbookDiagnostics) ? asm.worldbookDiagnostics : [];
if(!rows.length) return promptDiagEmpty("本轮无世界书诊断数据（未配置世界书或没有条目）");
const items = rows.map(d=>{
const hits = Array.isArray(d.hits) && d.hits.length ? d.hits : []
.concat(Array.isArray(d.primaryHits) ? d.primaryHits : []);
const detail = d.reasonDetail ? `（${esc(d.reasonDetail)}）` : "";
const label = d.name || d.title || d.id || "条目";
return `<div class="storow"><span>${esc(label)} <span class="meta">来源 ${esc(d.sourcePath || ("lorebook#" + (d.id != null ? d.id : "?")))}</span></span>`
+ `<span>${promptDiagReason(DIAG_WB_REASONS, d.reason)}${detail} · ${d.selected ? "入选" : "未入选"} · ${Number(d.tokens) || 0} tok</span></div>`
+ (hits.length ? `<div class="kv">命中词：${esc([...new Set(hits)].join("、"))}</div>` : "");
}).join("");
return `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">世界书诊断表</div>`
+ `<div class="meta">共 ${rows.length} 条 · 入选 ${rows.filter(x=>x.selected).length} 条</div>`
+ (typeof loreDryRun === "function" && CHAT && CHAT.runId
  ? `<div class="meta">真假不符时，拿本轮输入直接试跑同一套触发内核：<button class="btn ghost" style="padding:2px 10px;font-size:calc(12px * var(--fs))" onclick="promptDiagToDryRun()">去试跑</button></div>`
  : "")
+ items + `</div>`;
}
/* AIRP C: 从诊断页跳到世界书试跑，拿本轮最后一条 user 消息当样例。 */
window.promptDiagToDryRun = ()=>{
const lp = window.__LAST_PROMPT__;
if(!lp || !lp.stats){ rpToast("先发一句话，引擎组装好 prompt 后这里才能试跑。"); return; }
let sample = "";
try{
const h = getHistSafe(chatHistKey());
for(let i = h.length - 1; i >= 0; i--){
if(h[i] && h[i].role === "user" && String(h[i].content || "").trim()){ sample = String(h[i].content); break; }
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(typeof loreDryRun !== "function"){ rpToast("世界书模块未加载"); return; }
loreDryRun(CHAT.runId, sample);
};
function promptDiagMemory(asm){
if(!asm) return promptDiagEmpty("本轮暂无请求装配快照（发送一条消息后重试）");
const rows = Array.isArray(asm.memoryRows) ? asm.memoryRows : [];
if(!rows.length) return promptDiagEmpty("本轮无记忆诊断数据（本轮未注入记忆）");
const items = rows.map((r, ix)=>{
const pool = DIAG_POOL_LABELS[r.pool] || r.pool || "记忆";
const src = r.sourcePath || (r.id != null ? ("memory#" + (r.pool || "row") + ":" + r.id) : ("memory#row" + ix));
const layerLbl = r.knowledgeLayer ? (DIAG_KNOW_LAYERS[r.knowledgeLayer] || r.knowledgeLayer) : "";
const kMeta = layerLbl ? (" · " + layerLbl + (r.knowledgeSource ? "(" + r.knowledgeSource + ")" : "")) : "";
const gate = r.gate || {};
const gateMeta = gate.expression ? ` · 闸：${esc(gate.expression)}${gate.relevance != null ? " · 相关度 " + esc(gate.relevance) : ""}` : "";
const conflictMeta = r.conflict ? ` · ${esc(r.conflict)}` : "";
const trackMeta = r.track ? ` · ${r.track === "episodic" ? "情景轨" : (r.track === "summary" ? "摘要轨" : esc(r.track))}` : "";
return `<div class="card"><div class="storow"><span>${esc(pool)} <span class="meta">来源 ${esc(src)}${esc(kMeta)}${trackMeta}</span></span>`
+ `<span>${promptDiagReason(DIAG_MEM_REASONS, r.reason)} · ${r.selected ? "入选" : "淘汰"} · ${Number(r.tokens) || 0} tok${gateMeta}${conflictMeta}</span></div>`
+ `<div class="kv" style="white-space:pre-wrap">${esc(r.text == null ? "" : r.text)}</div></div>`;
}).join("");
return `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">记忆诊断表</div>`
+ `<div class="meta">共 ${rows.length} 条 · 入选 ${rows.filter(x=>x.selected).length} 条 · 淘汰 ${rows.filter(x=>!x.selected).length} 条</div></div>`
+ items;
}
function promptDiagHistory(asm){
if(!asm) return promptDiagEmpty("本轮暂无请求装配快照（发送一条消息后重试）");
const keep = Array.isArray(asm.historyKeep) ? asm.historyKeep : [];
const drop = Array.isArray(asm.historyDrop) ? asm.historyDrop : [];
if(!keep.length && !drop.length) return promptDiagEmpty("本轮无历史装配数据（没有聊天历史）");
const row = (h, kept)=>
`<div class="storow"><span>history#${esc(h.index)} · ${esc(h.role || "")} <span class="meta">${esc(kept ? "已保留" : "已裁剪")}</span></span>`
+ `<span>${Number(h.tokens) || 0} tok · ${promptDiagReason(DIAG_HIST_REASONS, h.reason)}${h.pairProtected ? " · 成对保护" : ""}</span></div>`;
return `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">历史裁剪</div>`
+ `<div class="meta">保留 ${keep.length} 条 · 裁剪 ${drop.length} 条</div>`
+ keep.map(h=>row(h, true)).join("")
+ drop.map(h=>row(h, false)).join("")
+ `</div>`;
}
function promptDiagKnowledge(asm){
const kf = (asm && asm.knowledgeFilter) || {perspective: null, filtered: [], annotated: []};
const p = kf.perspective || {};
const chars = Array.isArray(p.characterIds) && p.characterIds.length ? p.characterIds.join("、") : "（未指定）";
const stageStr = typeof p.stageIdx === "number" ? ("第 " + (p.stageIdx + 1) + " 幕") : "不限";
const filtered = Array.isArray(kf.filtered) ? kf.filtered : [];
const annotated = Array.isArray(kf.annotated) ? kf.annotated : [];
const audit = (typeof RP_ADJUDICATE !== "undefined" && RP_ADJUDICATE && typeof RP_ADJUDICATE.getAuditLog === "function")
  ? RP_ADJUDICATE.getAuditLog().slice(-30).reverse() : [];
const fRows = filtered.map(x=>
  `<div class="storow"><span>${esc(x.kind || "条目")} · ${esc(x.label || x.id || "")}</span>`
  + `<span>${promptDiagReason(DIAG_MEM_REASONS, x.reason)}</span></div>`
).join("");
const aRows = annotated.map(x=>
  `<div class="storow"><span>${esc(x.kind || "条目")} · ${esc(x.label || x.id || "")}</span>`
  + `<span>${esc(DIAG_KNOW_LAYERS[x.layer] || x.layer || "")}${x.source ? " · 来源：" + esc(x.source) : ""}</span></div>`
).join("");
const auRows = audit.map(x=>
  `<div class="card"><div class="storow"><span>${esc(x.path || "?")} <span class="meta">${esc(x.access || "")} · ${esc(x.channel || "")}</span></span>`
  + `<span>${esc(x.decision === "rejected" ? "已拒绝" : (x.decision === "clamped" ? "已裁定" : "已通过"))} · ${promptDiagReason(DIAG_AUDIT_REASONS, x.reason)}</span></div>`
  + `<div class="kv">${esc(x.detail || "")}${x.evidence ? " · 证据：" + esc(x.evidence) : ""}</div></div>`
).join("");
return `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">当前视角与所知分层</div>`
+ `<div class="storow"><span>视角角色</span><span>${esc(chars)}</span></div>`
+ `<div class="storow"><span>当前幕封存线</span><span>${esc(stageStr)}</span></div>`
+ `<div class="name" style="font-size:calc(12px * var(--fs));margin-top:8px">本轮视角拦截（${filtered.length}）</div>`
+ (fRows || `<div class="empty">本轮无被视角/封存拦截的条目</div>`)
+ `<div class="name" style="font-size:calc(12px * var(--fs));margin-top:8px">听闻/传闻来源标注（${annotated.length}）</div>`
+ (aRows || `<div class="empty">本轮无听闻/传闻标注条目</div>`)
+ `</div>`
+ `<div class="card"><div class="storow"><span class="name" style="font-size:calc(14px * var(--fs))">状态字段权限审计留痕（${audit.length}）</span>`
+ (audit.length ? `<button class="btn ghost" style="padding:2px 10px;font-size:calc(12px * var(--fs))" onclick="promptDiagClearAudit()">清空留痕</button>` : "")
+ `</div><div class="meta">三档权限：none（不可见/禁写）· read（只读）· restricted-write（须范围/幅度/本轮证据校验）</div>`
+ (auRows || `<div class="empty">暂无字段权限校验留痕</div>`)
+ `</div>`;
}
window.promptDiagClearAudit = ()=>{
if(typeof RP_ADJUDICATE !== "undefined" && RP_ADJUDICATE && typeof RP_ADJUDICATE.clearAuditLog === "function"){
  RP_ADJUDICATE.clearAuditLog();
  rpToast("已清空字段权限审计留痕");
}
promptDiag("knowledge");
};
window.promptDiag = (sub)=>{
const lp = window.__LAST_PROMPT__;
if(!lp || !lp.stats){ rpToast("先发一句话，引擎组装好 prompt 后这里才能诊断。"); return; }
const s = lp.stats;
const asm = promptDiagAssembly();
const mode = (typeof sub === "string" && sub) ? sub : "overview";
if(mode === "segments" || mode === "worldbook" || mode === "memory" || mode === "knowledge" || mode === "history"){
const titles = {segments:"逐条正文", worldbook:"世界书诊断", memory:"记忆诊断", knowledge:"所知与权限审计", history:"历史裁剪"};
__backAction = ()=>promptDiag();
titleEl.innerHTML = icon("chart") + " Prompt 诊断 · " + esc(titles[mode] || mode);
subEl.textContent = CHAT.name || "";
/* body 由已审安全 HTML 出口 promptDiag* 构建（内部字段全 esc），直接内联分派便于扫描器识别为 B 类 */
view.innerHTML = `<button class="back" onclick="promptDiag()">${icon("back")} 返回总览</button>`
+ (mode === "segments" ? promptDiagSegments(asm)
  : mode === "worldbook" ? promptDiagWorldbook(asm)
  : mode === "memory" ? promptDiagMemory(asm)
  : mode === "knowledge" ? promptDiagKnowledge(asm)
  : promptDiagHistory(asm))
+ `<div style="height:40px"></div>`;
window.scrollTo(0,0);
return;
}
const sysPct = Math.min(100, (s.sysTokens || 0) / Math.max(1, s.avail || 1) * 100);
const histPct = Math.min(100, (s.histTokens || 0) / Math.max(1, s.avail || 1) * 100);
const segRows = Object.keys(s.segTokens || {}).map(k=>
`<div class="storow"><span>${DIAG_SEG_LABELS[k] || k}</span><span>${s.segTokens[k]} tok</span></div>`).join("");
const poolRows = Object.keys(lp.memPools || {}).filter(k=>k in DIAG_POOL_LABELS).map(k=>{
const p = lp.memPools[k];
return `<div class="storow"><span>${DIAG_POOL_LABELS[k] || k}</span><span>${p.tokens} tok · ${p.items} 条${p.dropped ? ` · 丢弃 ${p.dropped}` : ""}${p.source ? ` · ${p.source}` : ""}${p.adjudicated ? ` · 冲突已消解${p.adjudReason ? "(" + esc(p.adjudReason) + ")" : ""}` : ""}</span></div>`;
}).join("");
const dropped = (s.droppedSegs || []).map(k=>DIAG_SEG_LABELS[k] || k).join("、");
/* v41: LAST_SYSTEM 是顶层 let，不在 window 上；以前读 window.LAST_SYSTEM 恒为空，铁律/弧光注入恒显示「未注入」 */
/* 蓝图编辑（#19）：可关段开关 + 版本快照/diff/恢复。段内容是内部常量与 esc 包裹的用户无关文本。 */
const BP_LABELS = {lore: "世界书", relations: "人物关系", examples: "对话示例", background: "背景",
appearance: "外貌与举止", speech: "说话方式", memory: "长期记忆", arc: "人物弧光", tags: "行为标签", flair: "风格指令"};
const bpNow = (typeof RP_PROMPT !== "undefined" && RP_PROMPT.blueprint) ? RP_PROMPT.blueprint() : {};
const bpRows = (typeof RP_PROMPT !== "undefined" && RP_PROMPT.blueprintKinds)
? RP_PROMPT.blueprintKinds.map(k=>{
  const off = bpNow[k] === false;
  return `<div class="storow"><span>${BP_LABELS[k] || k}</span><span>${off ? "已关" : "开启中"} `
  + `<button class="btn ghost" onclick="promptBpToggle(${jq(k)})">${off ? "开启" : "关闭"}</button></span></div>`;
}).join("") : "";
const bpHist = (typeof RP_PROMPT !== "undefined" && RP_PROMPT.blueprintHist) ? RP_PROMPT.blueprintHist() : [];
const bpVerRows = bpHist.map((v, i)=>{
  const d = RP_PROMPT.bpDiff(v.map, bpNow);
  const when = new Date(v.ts).toLocaleString("zh-CN", {month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit"});
  return `<div class="storow"><span>v${i + 1} · ${when}</span><span>${d.length ? esc(d.join("；")) : "与当前相同"} `
  + `<button class="btn ghost" onclick="promptBpRestore(${jq(i)})">恢复此版</button></span></div>`;
}).join("");
const bpSection = (bpRows || bpVerRows)
? `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">蓝图编辑（关掉的段不再注入）</div>${bpRows}`
+ (bpVerRows ? `<div class="name" style="font-size:calc(12px * var(--fs));margin-top:8px">版本（与当前的差异）</div>${bpVerRows}` : "")
+ `<div class="hint">身份/核心人设等功能段不可关。改动从下一条消息起生效。</div></div>` : "";
const sysPreview = String((typeof LAST_SYSTEM !== "undefined" && LAST_SYSTEM) || "");
const fidelityRows =
`<div class="storow"><span>铁律注入</span><span>${sysPreview.indexOf("【铁律记忆】")>=0?"✓ 已注入":"✗ 未注入"}</span></div>`+
`<div class="storow"><span>人物弧光注入</span><span>${sysPreview.indexOf("【人物弧光】")>=0?"✓ 已注入":"✗ 未注入"}</span></div>`+
`<div class="storow"><span>末尾纠偏指令</span><span>✓ 常驻</span></div>`+
`<div class="storow"><span>二遍对齐 PPA</span><span>${ppaFidelityText()}</span></div>`;
__backAction = ()=>showChat();
titleEl.innerHTML = icon("chart") + " Prompt 诊断"; subEl.textContent = CHAT.name || "";
view.innerHTML = `<button class="back" onclick="showChat()">${icon("back")} 返回聊天</button>
` + promptDiagOverview(asm, s, lp) + `
<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">预设：${esc(s.preset || "")}</div>
<div class="meta">上下文 ${s.maxCtx ?? "—"} · 可用预算 ${s.avail ?? "—"} tokens</div>
<div class="storbar"><div class="storbar-fg" style="transform:scaleX(${(sysPct.toFixed(1))/100})"></div></div>
<div class="storow"><span>系统段（含人设/记忆/世界书）</span><span>${s.sysTokens} tok</span></div>
<div class="storow"><span>聊天历史（保留 ${s.histKept ?? "—"} 条）</span><span>${s.histTokens ?? "—"} tok${s.histDropped ? ` · 丢弃最早 ${s.histDropped} 条` : ""}</span></div></div>
<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">各段 token</div>${segRows || '<div class="empty">无</div>'}</div>
<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">记忆三池</div>${poolRows || '<div class="empty">本轮未注入记忆</div>'}
<div class="storow"><span>世界模拟注入</span><span>${lp.hasWorldsim ? "有" : "无"}</span></div>
<div class="storow"><span>导演指令注入</span><span>${lp.hasDirector ? "有" : "无"}</span></div></div>
<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">人设保真</div>${fidelityRows}</div>
<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">丢弃情况</div>
<div class="kv">${dropped ? "整段丢弃：" + esc(dropped) : "无整段丢弃"}</div>
${(s.loreHits && s.loreHits.length) ? `<div class="kv" style="margin-top:6px">世界书命中：${s.loreHits.map(esc).join("、")}</div>` : ""}</div>
<div style="height:40px"></div>` + bpSection;
window.scrollTo(0,0);
};

/* ============ Tier3-24: 角色召回本地通知（对标 Talkie 角色口吻推送）============
 * 只做本地通知，不做推送。触发时机保守：App 从后台回到前台（原生 onResume 回调
 * __onAppResumed，或冷启动）且距上次聊天超过 X 小时，发一条本地通知。
 * 真发动作走原生 JsBridge.notifyLocal；浏览器预览时无桥接，不真发。 */
const NOTIFY_KEY = "nd_notify_cfg";
const parseNotifyCfg = (raw)=>{
const base = {on:false, hours:6, template:"{{npc_name}}：你回来了，{{username}}！", lastFired:0};
if(raw === null) return base;
const parsed = JSON.parse(raw);
if(!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid notification settings");
if(Object.prototype.hasOwnProperty.call(parsed, "lastFired") &&
   (!Number.isFinite(parsed.lastFired) || parsed.lastFired < 0)) throw new Error("Invalid notification cooldown");
const c = Object.assign({}, base, parsed);
if(typeof c.on !== "boolean") c.on = !!c.on;
if(!(typeof c.hours === "number" && isFinite(c.hours) && c.hours >= 1)) c.hours = 6;
if(typeof c.template !== "string") c.template = base.template;
return c;
};
const readNotifyCfgStrict = ()=>{
const raw = localStorage.getItem(NOTIFY_KEY);
return {raw, cfg: parseNotifyCfg(raw)};
};
const getNotifyCfg = ()=>{
try{ return readNotifyCfgStrict().cfg; }
catch(e){ return parseNotifyCfg(null); }
};
/* P2-14: 写入失败不能让"保存设置"流程抛异常跑到一半（配额满很常见） */
const saveNotifyCfg = (c)=>{ try{ localStorage.setItem(NOTIFY_KEY, JSON.stringify(c)); return true; }
catch(e){ rpToastOnce(isQuotaErr(e) ? "存储空间已满，通知设置未保存" : "通知设置保存失败"); return false; } };
/* 模板渲染：{{npc_name}} / {{username}}（参考 Talkie：{{npc_name}}: You're back, {{username}}!） */
function renderNotifyText(tpl, npcName, username){
return String(tpl||"")
.replace(/\{\{\s*npc_name\s*\}\}/g, String(npcName||"TA"))
.replace(/\{\{\s*username\s*\}\}/g, String(username||""));
}
/* 最近一次聊天活动：优先读轻量索引（v37），索引缺失/失效时才全量扫描。
 * 旧实现每次 onResume 都遍历全部 localStorage 键并 JSON.parse 每段聊天历史，
 * 多条长聊天时冷启动会多花数百毫秒主线程时间。 */
const LASTCHAT_IDX_KEY = "nd_lastchat_idx";
function lastChatIdentity(k){
  k = String(k || '');
  if(k.indexOf('nd_group_v2:') === 0){
    try{ const p = JSON.parse(decodeURIComponent(k.slice(12))); if(Array.isArray(p) && typeof p[0] === 'string' && Array.isArray(p[1]) && p[1].length) return {runId:p[0], name:p[1].join('、'), members:p[1], group:true}; }catch(e){}
    return null;
  }
  const group = k.indexOf('nd_group_') === 0, prefix = group ? 'nd_group_' : 'nd_chat_';
  if(k.indexOf(prefix) !== 0) return null;
  const data = window.__DATA__ || {};
  const runs = Array.from(new Set(['custom','imported'].concat(Object.keys(data.runs || {}), (data.index || []).map(r=>r.run_id), typeof CHAT !== 'undefined' && CHAT ? [CHAT.runId] : []))).filter(Boolean).sort((a,b)=>b.length-a.length);
  const run = runs.find(r=>k.indexOf(prefix+r+'_') === 0);
  if(!run) return null; /* 不猜含下划线身份，未知书籍待索引加载后再识别。 */
  const tail = k.slice(prefix.length+run.length+1);
  const members = group ? tail.replace(/__/g,'\u0000').split('_').map(n=>n.replace(/\u0000/g,'_')) : [];
  return {runId:run, name:group ? members.join('、') : tail, members:members, group:group};
}
function lastChatRaw(k){
  const raw = localStorage.getItem(k);
  if(raw != null) return raw;
  return typeof RP_STORE !== 'undefined' && RP_STORE.getSync ? RP_STORE.getSync(k) : null;
}
function histFp(raw){ raw = String(raw == null ? "" : raw); return raw.length + ":" + raw.slice(-24); }
function lastChatInfo(){
/* 快路径：索引由 saveHist 维护，不需要解析任何聊天历史。
 * 历史可能被整体替换（导入/存档恢复/清空），所以用"长度+尾部"指纹校验，
 * 失配就回退全量扫描并重写索引（自愈）。 */
try{
const idx = JSON.parse(localStorage.getItem(LASTCHAT_IDX_KEY) || "null");
if(idx && idx.key && typeof idx.ts === "number"){
const raw = lastChatRaw(idx.key);
const identity = lastChatIdentity(idx.key);
if(identity && raw != null && idx.fp === histFp(raw)){
return Object.assign({key:idx.key, ts:idx.ts}, identity);
}
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
let best = null;
const n = localStorage.length;
for(let i=0;i<n;i++){
const k = localStorage.key(i);
if(!k) continue;
const identity = lastChatIdentity(k);
if(!identity) continue;
let h = null;
try{ h = JSON.parse(localStorage.getItem(k)||"[]"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(!Array.isArray(h) || !h.length) continue;
const last = h[h.length-1];
const ts = (last && last.ts) || 0;
if(!ts || (best && ts <= best.ts)) continue;
best = Object.assign({key:k, ts:ts}, identity);
}
/* 扫描结果回写索引，下一次走快路径 */
if(best){ try{ best.fp = histFp(localStorage.getItem(best.key)); localStorage.setItem(LASTCHAT_IDX_KEY, JSON.stringify(best)); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
return best;
}
/* saveHist 写历史时同步维护索引（O(1)，不解析全量历史）。
 * 单独成函数：tests/test_gethist_fallback.js 按源码段抽取 saveHist 执行，
 * 用 typeof 守卫保证抽取环境下不报错。 */
function lastChatIndexUpdate(k, h, rawStr){
try{
if(!k || (k.indexOf("nd_chat_") !== 0 && k.indexOf("nd_group_") !== 0)) return;
const last = h && h.length ? h[h.length-1] : null;
const ts = (last && last.ts) || 0;
if(!ts){
/* 历史被清空：若索引指向本条，删掉索引，避免召回通知用到空会话 */
let cur = null;
try{ cur = JSON.parse(localStorage.getItem(LASTCHAT_IDX_KEY)||"null"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(cur && cur.key === k) localStorage.removeItem(LASTCHAT_IDX_KEY);
return;
}
let cur = null;
try{ cur = JSON.parse(localStorage.getItem(LASTCHAT_IDX_KEY)||"null"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(cur && cur.key !== k && (cur.ts||0) >= ts) return; /* 别的会话更新，不覆盖 */
const identity = lastChatIdentity(k);
if(!identity) return;
localStorage.setItem(LASTCHAT_IDX_KEY, JSON.stringify(Object.assign({key:k, ts:ts, fp:histFp(rawStr != null ? rawStr : JSON.stringify(h))}, identity)));
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function usernameOf(){
try{
const p = (typeof RP_PERSONA!=="undefined") ? RP_PERSONA.getGlobal() : null;
return (p && p.name) || "";
}catch(e){ return ""; }
}
window.maybeRecallNotify = ()=>{
try{
const raw = localStorage.getItem(NOTIFY_KEY);
const cfg = parseNotifyCfg(raw);
if(!cfg || !cfg.on) return false;
const bridge = (typeof window!=="undefined") ? window.Android : null;
const last = lastChatInfo();
if(!last) return false;
const now = Date.now(), gap = Math.max(1, cfg.hours||6) * 3600 * 1000;
if(now - last.ts < gap) return false;
if(now - (cfg.lastFired||0) < gap) return false; /* 同一窗口只发一次 */
const text = renderNotifyText(cfg.template, last.name, usernameOf());
/* 冷却落盘后才调用桥，避免桥同步重入时再次发送。 */
cfg.lastFired = now;
const reserved = JSON.stringify(cfg);
if(!saveNotifyCfg(cfg)) return false;
try{ if(bridge.notifyLocal(String(last.name||"TA"), text) !== true) throw Error('notification not delivered'); }
catch(e){
  /* 只撤销本次占位；若桥调用期间配置有更新（或回读失败），不写旧值。 */
  try{ if(localStorage.getItem(NOTIFY_KEY) === reserved) localStorage.setItem(NOTIFY_KEY, raw); }
  catch(err){ console.warn('[fusheng]', err && err.message || err); }
  return false;
}
return true;
}catch(e){ return false; }
};
/* 原生 onResume 回调入口 */
window.__onAppResumed = ()=>{ maybeRecallNotify(); };
window.saveNotifyUI = ()=>{
const c = (()=>{
  let raw;
  try{ raw = localStorage.getItem(NOTIFY_KEY); }
  catch(e){ try{ rpToastOnce("通知设置读取失败，请重试"); }catch(err){} return null; }
  try{ return parseNotifyCfg(raw); }
  catch(e){ try{ rpToastOnce("通知设置格式损坏，未保存"); }catch(err){} return null; }
})();
if(!c) return;
const onEl = document.getElementById("r_notify_on");
if(onEl) c.on = !!onEl.checked;
const hh = parseInt(((document.getElementById("r_notify_hours")||{}).value||""), 10);
c.hours = (hh>=1 && hh<=168) ? hh : 6;
const t = ((document.getElementById("r_notify_tpl")||{}).value||"").trim();
if(t) c.template = t;
if(saveNotifyCfg(c) === false) return;
/* UI-⑦: 保存成功统一清脏标记 + 轻提示（不再用 alert 打断） */
if(typeof settingsClearDirty === "function") settingsClearDirty("btn_save_notify");
if(typeof settingsToast === "function") settingsToast("已保存"); else rpToast("已保存");
};

/* ============ Tier3-25: 可编辑 heartbeat 主动消息（执行面，保守：仅前台） ============ */
function hbCheapModel(){
try{
const hb = (typeof RP_HB!=="undefined") ? RP_HB.getCfg() : {};
const rc = (typeof getRpCfg==="function") ? getRpCfg() : {};
return ((hb.model||"").trim()) || rc.summaryModel || "";
}catch(e){ return ""; }
}
/* 心跳目标聊天：优先当前聊天，否则最近一次有记录的聊天 */
function hbTargetChat(){
try{
if(typeof CHAT!=="undefined" && CHAT && (CHAT.name || CHAT.mode==="group") && typeof chatHistKey==="function"){
const k = chatHistKey(); const h = (typeof getHist==="function") ? getHistSafe(k) : [];
if(h && h.length){
  const members = CHAT.mode === 'group' ? (CHAT.members || []).filter(n=>typeof RP_GROUP === 'undefined' || !RP_GROUP.isMuted(CHAT.runId,n)) : [];
  if(CHAT.mode === 'group' && !members.length) return null;
  return {key:k, runId:CHAT.runId||"", name: CHAT.mode==='group' ? members[0] : CHAT.name, speaker:CHAT.mode==='group' ? members[0] : ''};
}
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
const last = (typeof lastChatInfo==="function") ? lastChatInfo() : null;
if(!last) return null;
const identity = lastChatIdentity(last.key);
if(!identity) return null;
const speaker = identity.group ? identity.members.filter(n=>typeof RP_GROUP === 'undefined' || !RP_GROUP.isMuted(identity.runId,n))[0] : '';
if(identity.group && !speaker) return null;
return {key:last.key, runId:identity.runId, name:speaker || identity.name, speaker:speaker};
}
/* 心跳素材：约定/未完话头/场景线都从现有只读档案里取；不新增采集。 */
function hbHeartbeatMaterial(key, runId, name){
  try{
    if(typeof RP_RELARCHIVE !== "undefined" && RP_RELARCHIVE && typeof RP_RELARCHIVE.heartbeatMaterials === "function")
      return RP_RELARCHIVE.heartbeatMaterials(runId, name, getHistSafe(key));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return {promises: [], continuation: "", scene: ""};
}
/* 主动消息投递：写回它被检查的那段会话（target.key），不跟当前 CHAT 走。
 * 当前不在那段会话时只落盘，不抢渲；60 秒内同一句不重复落。
 * P0-10：带 hbReminderId 写入；只有 saveHist 确认 durableSaved 后才 ack
 * 提醒账本，历史写失败不算送达。同 reminderId 已在历史里时只补 ack。 */
function hbDeliver(target, r){
  try{
    if(!target || !target.key || !r || !r.ok || !r.need || !r.message) return false;
    /* P0-13: 目标会话正在流式生成时不投递，避免流末整段 saveHist 把心跳消息覆盖掉 */
    var __sameChat = (typeof chatHistKey === "function" && chatHistKey() === target.key);
    if(__sameChat && ((typeof STREAMING !== "undefined" && STREAMING)
      || (typeof document !== "undefined" && document.getElementById && document.getElementById("live")))) return false;
    /* 投递会整段写回，不能把读取失败当成空会话。 */
    var h = getHist(target.key);
    if(!Array.isArray(h)) return false;
    var text = String(r.message).slice(0, 300);
    var rid = String(r.reminderId || "");
    /* 已存但上次 ack 失败的场景：消息里有 hbReminderId，补 ack 后直接返回，不重发。 */
    if(rid){
      var already = h.filter(function(m){ return m && !m.unsaved && (m.hbReminderId === rid || m.hbMessageId === rid); })[0];
      if(already){
        try{
          if(typeof ND_STUDY !== "undefined" && ND_STUDY && typeof ND_STUDY.ackReminder === "function")
            ND_STUDY.ackReminder(rid, {messageId:already.hbMessageId || r.messageId, now:Date.now(), taskId:r.taskId, tutor:r.tutor});
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        return true;
      }
    }
    var last = h[h.length - 1];
    if(last && last.role === "assistant" && last.proactive
      && String(last.content || "") === text && Date.now() - (parseInt(last.ts, 10) || 0) < 60000) return false;
    var msg = {role: "assistant", content: text, proactive: true, ts: Date.now(),
      hbType: r.type || "", hbDie: parseInt(r.die, 10) || 0};
    if(target.speaker) msg.speaker = target.speaker;
    else if(String(target.key).indexOf('nd_group_v2:') === 0){
      try{ var identity = JSON.parse(decodeURIComponent(target.key.slice('nd_group_v2:'.length))); msg.speaker = identity[1][0]; }catch(e){ return false; }
    }
    if(rid){ msg.hbReminderId = rid; msg.hbMessageId = String(r.messageId || ("msg-" + rid)); }
    if(r.taskId) msg.hbTaskId = String(r.taskId);
    if(r.tutor) msg.hbTutor = r.tutor;
    if(r.study && ((parseInt(r.study.due, 10) || 0) > 0
      || (r.study.unfinished && r.study.unfinished.id)
      || (r.study.habit && r.study.habit.id))) msg.studyEntry = r.study;
    h.push(msg);
    var saved = saveHist(target.key, h);
    var durable = !saved || saved.durableSaved !== false;
    if(!durable){
      /* 历史没落盘：标记 unsaved（内存里可继续看，但不算送达、不补 ack）。 */
      msg.unsaved = true;
      return false;
    }
    if(rid){
      try{
        if(typeof ND_STUDY !== "undefined" && ND_STUDY && typeof ND_STUDY.ackReminder === "function")
          ND_STUDY.ackReminder(rid, {messageId:msg.hbMessageId, now:Date.now(), taskId:r.taskId, tutor:r.tutor});
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }
    if(typeof RP_HB !== 'undefined' && RP_HB.markDelivered) RP_HB.markDelivered(r.logId);
    if(typeof chatHistKey === "function" && chatHistKey() === target.key && typeof renderChat === "function")
      renderChat(true);
    return true;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
}
window.hbDeliver = hbDeliver;
window.hbHeartbeatMaterial = hbHeartbeatMaterial;
/* 从聊天键反推 runId（最近聊天索引只有 key/name）。 */
function hbRunIdOfKey(key){
  var identity = lastChatIdentity(key);
  return identity ? identity.runId : "";
}
function renderHbLog(){
const box = document.getElementById("hb_log"); if(!box || typeof RP_HB==="undefined") return;
const c = RP_HB.getCfg();
const rows = (c.log||[]).slice().reverse().map(e=>{
const t = new Date(e.ts).toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
const die = parseInt(e.die,10)||0;
const ty = (e.type && RP_HB.TYPE_NAMES) ? (RP_HB.TYPE_NAMES[e.type]||"") : "";
const state = e.skipped==="dice" ? "骰子说先不打扰"
  : (e.send === true ? "主动消息 · " + (ty||"问候") : e.candidate ? "候选消息 · 尚未确认投递" : "无需打扰");
return `<div class="storow"><span>${t} · ${esc(state)}${parseInt(die,10)?` · 骰子 ${parseInt(die,10)}/10`:""}</span><span>${esc(String(e.message||"").slice(0,24))}</span></div>`;
}).join("");
box.innerHTML = (rows ? `<div class="kv" style="margin:8px 0 4px">最近心跳记录</div>` + rows
: `<div class="hint">还没有心跳记录。</div>`)
+ (c.enabled ? `<div class="kv">已启用 · ${esc((RP_HB.FREQS[c.freq]||RP_HB.FREQS.mid).name)}（约每 ${RP_HB.intervalOf(c.freq)} 轮掷一次）· 距上次 ${parseInt(c.roundsSince,10)||0} 轮</div>` : "");
}
window.saveHbUI = ()=>{
if(typeof RP_HB==="undefined"){ rpToast("心跳模块未加载"); return; }
const failed = ()=> (typeof settingsToast === "function" ? settingsToast : rpToast)("心跳设置保存失败，请重试");
const c = RP_HB.readCfgForUpdate();
if(!c) return failed();
const onEl = document.getElementById("r_hb_on");
if(onEl) c.enabled = !!onEl.checked;
c.freq = ((document.getElementById("r_hb_freq")||{}).value)||"mid";
if(!RP_HB.FREQS[c.freq]) c.freq = "mid";
c.model = (((document.getElementById("r_hb_model")||{}).value)||"").trim();
const items = (((document.getElementById("r_hb_items")||{}).value)||"").split(/\n/).map(s=>s.trim()).filter(Boolean);
if(items.length) c.items = items;
if(!RP_HB.saveCfg(c)) return failed();
renderHbLog();
/* UI-⑦: 保存成功统一清脏标记 + 轻提示（不再用 alert 打断） */
if(typeof settingsClearDirty === "function") settingsClearDirty("btn_save_hb");
if(typeof settingsToast === "function") settingsToast("已保存"); else rpToast("已保存");
};
let HB_TOAST_TIMER = null;
function hbToast(msg){
let el = document.getElementById("hbToast");
if(!el){ el = document.createElement("div"); el.id = "hbToast"; el.className = "achv-toast"; document.body.appendChild(el); }
el.textContent = String(msg == null ? "" : msg);
openAnimated(el, "show");
if(HB_TOAST_TIMER) clearTimeout(HB_TOAST_TIMER);
HB_TOAST_TIMER = setTimeout(()=>closeAnimated(el, "show"), 3200);
}
window.hbCheckOnce = async ()=>{
if(typeof RP_HB==="undefined"){ rpToast("心跳模块未加载"); return; }
const cfg = (typeof getCfg==="function") ? getCfg() : {};
if(!cfg.key || !cfg.base || !cfg.model || typeof RP_NET==="undefined"){ llmNeedCfg("chat"); return; }
const target = hbTargetChat();
if(!target || !target.key){ rpToast("还没有任何聊天记录，先去聊几句再掷骰子。"); return; }
const model = hbCheapModel() || cfg.model;
if(!(await uiConfirm("掷一次骰子", "先掷 d10：1-3 这次不打扰；掷中才用「" + esc(model||"默认模型") + "」生成一条主动消息并放回「" + esc(target.name) + "」的聊天里。", "掷骰子"))) return;
try{
const __hbLockMap = (typeof window !== "undefined") ? (window.__hbInFlight || (window.__hbInFlight = {})) : {};
if(__hbLockMap[target.key]){ rpToast("该会话心跳检查进行中，请稍候"); return; }
__hbLockMap[target.key] = 1;
try{
const mat = hbHeartbeatMaterial(target.key, target.runId, target.name);
const r = await RP_HB.runCheck({charName: target.name, roleName: target.name, hist: getHistSafe(target.key), model: model,
dice: true, material: mat, sceneText: mat.scene,
complete: (c2, ms, t)=> RP_NET.complete(Object.assign({}, cfg, c2 || {}, {model:(c2&&c2.model)||model}), ms, t)});
try{ renderHbLog(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(!r.ok){ rpToast("掷骰失败：" + (r.error||"未知错误")); return; }
if(!r.send){
  rpToast(r.skipped==="dice" ? ("骰子 " + (parseInt(r.die,10)||0) + "/10：这次先不打扰。") : "这次 TA 选择不说。");
  return;
}
const ok = hbDeliver(target, r);
try{ renderHbLog(); }catch(e){}
rpToast("骰子 " + (parseInt(r.die,10)||0) + "/10 · " + esc((RP_HB.TYPE_NAMES[r.type]||"问候"))
  + (ok ? "：消息已放回「" + esc(target.name) + "」的聊天里，打开就能看到。" : "：这条没能写回聊天（存储可能已满）。"));
}finally{ try{ delete __hbLockMap[target.key]; }catch(e){} }
}catch(e){ rpToast("掷骰失败：" + e.message); }
};
/* 每轮用户消息后调用：轮次到达则在前台掷一次骰子（fire-and-forget，不阻塞聊天）。
 * 掷中才生成，并把消息写回这次检查所在的会话；不跟之后切换的 CHAT 走。 */
function hbAfterSend(){
try{
if(typeof RP_HB==="undefined") return;
const hb = RP_HB.getCfg();
if(!hb.enabled) return;
hb.roundsSince = (hb.roundsSince||0) + 1;
if(hb.roundsSince < RP_HB.intervalOf(hb.freq)){ RP_HB.saveCfg(hb); return; }
RP_HB.saveCfg(hb);
const cfg = (typeof getCfg==="function") ? getCfg() : {};
if(!cfg.key || !cfg.base || !cfg.model || typeof RP_NET==="undefined") return;
const target = hbTargetChat();
if(!target || !target.key) return;
const model = hbCheapModel() || cfg.model;
const __hbLockMap = (typeof window !== "undefined") ? (window.__hbInFlight || (window.__hbInFlight = {})) : {};
if(__hbLockMap[target.key]) return;
__hbLockMap[target.key] = 1;
const __hbRelease = ()=>{ try{ delete __hbLockMap[target.key]; }catch(e){} };
const mat = hbHeartbeatMaterial(target.key, target.runId, target.name);
let __hbP = null;
try{
__hbP = RP_HB.runCheck({charName: target.name, roleName: target.name, hist: getHistSafe(target.key), model: model,
dice: true, material: mat, sceneText: mat.scene,
complete: (c2, ms, t)=> RP_NET.complete(Object.assign({}, cfg, c2 || {}, {model:(c2&&c2.model)||model}), ms, t)});
}catch(e){ __hbRelease(); throw e; }
__hbP.then(r=>{
__hbRelease();
if(!r || !r.ok || !r.send) return;
const ok = hbDeliver(target, r);
if(ok && typeof chatHistKey === "function" && chatHistKey() !== target.key)
  hbToast("💓 骰子 " + (parseInt(r.die,10)||0) + "/10：已把一条主动消息放回「" + esc(target.name) + "」的聊天里");
})
.catch(()=>{ __hbRelease(); });
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

/* 场景自动配图设置卡（2026-12-15）：设置页 RP 引擎基础段插入，入口由 app.js 调这里拼 HTML；
 * 初始化/保存字段仍在 app.js 与既有 RP 设置保存流程同口径。 */
function sceneAutoSettingsHTML(){
return `<div class="field"><label><input id="r_sceneauto" type="checkbox" style="width:auto"> 场景自动配图（AI 正文落定后自动为场景卡生成配图，生成中显示占位，失败静默重试；来源见上方「生图来源」）</label></div>
<div class="field"><label>场景自动配图频率</label>
<select id="r_sceneautomode"><option value="scene">每幕（出现场景卡就配）</option><option value="turns">每 N 轮配一次</option></select></div>
<div class="field"><label>每 N 轮配一次（频率选「每 N 轮」时生效，1-50）</label>
<input id="r_sceneautoevery" type="number" min="1" max="50" step="1" value="3"></div>`;
}
