/* 浮生 · 原著线 Plotending 结局候选/结算 overlay（P2）
 * 依赖 rp/plotending.js（RP_PLOTENDING）与 rp/plotendingruntime.js（RP_PLOTENDINGRUNTIME）、
 * rp/storyruntime.js（RP_STORYRUNTIME）与试点 authoring。
 * 入口自注入穿越聊天工具条 .cb-tools（找不到时回退 .chead-main），仅在 traverse 且
 * pilot authoring / runtime / plotendingruntime 可用时显示；默认不自动打开。
 * 只读展示 buildPlan/candidates；仅用户点击「结算此结局」时才调用 settle，
 * 结算成功后只展示 prompt/status；零模型调用、零网络、不写聊天、不改 state。
 * 所有动态文本只用 textContent / DOM API 渲染，不拼接 HTML、无内联 onclick。 */
(function(root){
  "use strict";

  var OVERLAY_ID = "plotendingOverlay";
  var ENTRY_ID = "plotendingEntryBtn";
  var STYLE_ID = "plotendingStyle";
  var CUR = null;
  var MO = null;

  var CSS = [
    ".pe-overlay{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(8,7,6,.62);box-sizing:border-box}",
    ".pe-panel{width:min(460px,100%);max-height:86vh;overflow:auto;border-radius:18px;padding:14px;box-sizing:border-box;",
    "background:var(--card,#221f1b);color:var(--fg,#efe7d8);border:1px solid var(--line,rgba(200,169,106,.32));",
    "box-shadow:0 18px 48px rgba(0,0,0,.46);font-family:inherit}",
    ".pe-head{display:flex;align-items:center;gap:8px;padding-bottom:10px;border-bottom:1px solid var(--line,rgba(200,169,106,.24))}",
    ".pe-title{font-size:14px;font-weight:700;letter-spacing:.04em;flex:1 1 auto}",
    ".pe-close{border:0;background:transparent;color:inherit;font-size:16px;line-height:1;padding:4px 6px;border-radius:8px;cursor:pointer}",
    ".pe-sec{border:1px solid var(--line,rgba(200,169,106,.24));border-radius:12px;padding:10px 11px;margin:10px 0 0}",
    ".pe-sec-title{font-size:12px;font-weight:700;letter-spacing:.06em;opacity:.9;margin:0 0 8px}",
    ".pe-summary{font-size:11px;opacity:.74;line-height:1.5;margin:0 0 7px;overflow-wrap:anywhere}",
    ".pe-empty{font-size:12px;opacity:.64;padding:4px 0}",
    ".pe-list{display:flex;flex-direction:column;gap:6px}",
    ".pe-row{border:1px solid var(--line,rgba(200,169,106,.24));border-radius:10px;padding:8px 9px;font-size:12px;line-height:1.5}",
    ".pe-row-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:3px}",
    ".pe-row-title{flex:1 1 auto;min-width:0;font-weight:700;overflow-wrap:anywhere}",
    ".pe-state{font-size:10px;border:1px solid var(--line,rgba(200,169,106,.32));border-radius:999px;padding:2px 7px;white-space:nowrap;opacity:.82}",
    ".pe-line{font-size:11px;opacity:.82;line-height:1.5;overflow-wrap:anywhere;margin:2px 0}",
    ".pe-muted{opacity:.68}",
    ".pe-cand-title{font-size:13px;font-weight:700;line-height:1.45;overflow-wrap:anywhere;margin:0 0 4px}",
    ".pe-cand-summary{font-size:12px;line-height:1.55;overflow-wrap:anywhere;margin:0 0 4px}",
    ".pe-cand-basis{font-size:11px;opacity:.68;line-height:1.5;overflow-wrap:anywhere;margin:0 0 6px}",
    ".pe-settle-btn{border:1px solid var(--gold,rgba(200,169,106,.46));border-radius:8px;background:rgba(200,169,106,.1);",
    "color:inherit;font:inherit;font-size:12px;padding:6px 9px;cursor:pointer;white-space:nowrap}",
    ".pe-result{margin-top:8px;padding:8px 9px;border-radius:8px;background:rgba(200,169,106,.06);",
    "border:1px solid var(--line,rgba(200,169,106,.24));font-size:12px;line-height:1.55;overflow-wrap:anywhere}",
    ".pe-result-err{color:#f3a08a;border-color:rgba(243,160,138,.42)}",
    ".pe-status{font-size:11px;opacity:.82;margin-bottom:5px}",
    ".pe-prompt{font-size:11px;line-height:1.55;opacity:.84;white-space:pre-wrap;overflow-wrap:anywhere;margin:0;font-family:inherit}",
    ".pe-entry{white-space:nowrap}"
  ].join("");

  function _doc(){
    try{ return (typeof document !== "undefined" && document) ? document : null; }catch(e){ return null; }
  }
  function _win(){
    try{
      if(typeof window !== "undefined" && window) return window;
      if(root) return root;
    }catch(e){ /* ignore */ }
    return null;
  }
  function _global(name){
    try{ if(root && root[name]) return root[name]; }catch(e){ /* ignore */ }
    try{
      var w = _win();
      if(w && w[name]) return w[name];
    }catch(e){ /* ignore */ }
    try{ if(typeof globalThis !== "undefined" && globalThis[name]) return globalThis[name]; }catch(e){ /* ignore */ }
    return null;
  }
  function _chat(){
    try{ if(typeof CHAT !== "undefined" && CHAT) return CHAT; }catch(e){ /* ignore */ }
    try{
      var w = _win();
      if(w && w.CHAT) return w.CHAT;
    }catch(e){ /* ignore */ }
    return null;
  }
  function _authoring(){
    try{ if(typeof __FS_STORY_PILOT_AUTHORING__ !== "undefined" && __FS_STORY_PILOT_AUTHORING__) return __FS_STORY_PILOT_AUTHORING__; }catch(e){ /* ignore */ }
    try{ if(root && root.__FS_STORY_PILOT_AUTHORING__) return root.__FS_STORY_PILOT_AUTHORING__; }catch(e){ /* ignore */ }
    try{
      var w = _win();
      if(w && w.__FS_STORY_PILOT_AUTHORING__) return w.__FS_STORY_PILOT_AUTHORING__;
    }catch(e){ /* ignore */ }
    return null;
  }
  function _runtime(){ return _global("RP_STORYRUNTIME"); }
  function _plotendingRuntime(){ return _global("RP_PLOTENDINGRUNTIME"); }
  function _sessionId(){
    var c = _chat();
    if(!c || c.mode !== "traverse") return "";
    var id = (c.travId != null) ? c.travId : "";
    if(!id && c.trav && c.trav.id != null) id = c.trav.id;
    return id == null ? "" : String(id).trim();
  }
  function _hasApi(P){
    return !!(P
      && typeof P.buildPlan === "function"
      && typeof P.candidates === "function"
      && typeof P.settle === "function"
      && typeof P.prompt === "function"
      && typeof P.status === "function");
  }
  function _available(){
    var sid = _sessionId();
    if(!sid) return false;
    var R = _runtime(), P = _plotendingRuntime(), A = _authoring();
    return !!(R && typeof R.open === "function" && _hasApi(P) && A);
  }

  /* 转义辅助（等价全局 esc；本项目文本节点统一用 textContent 渲染）。 */
  function _esc(v){
    var s;
    if(v === null || v === undefined) s = "";
    else { try{ s = String(v); }catch(e){ s = ""; } }
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function _txt(v){
    if(v === null || v === undefined) return "";
    try{ return String(v); }catch(e){ return ""; }
  }
  function _clip(v, n){
    var s = _txt(v);
    var limit = (typeof n === "number" && n > 0) ? n : 300;
    return s.length > limit ? s.slice(0, limit) + "…" : s;
  }
  function _el(tag, cls, text){
    var d = _doc();
    var el = d.createElement(tag);
    if(cls) el.className = cls;
    if(text != null) el.textContent = _txt(text);
    return el;
  }
  function _btn(label, cls){
    var b = _el("button", cls || "pe-btn", label);
    b.type = "button";
    return b;
  }
  function _clear(el){
    if(!el) return;
    while(el.firstChild && typeof el.removeChild === "function") el.removeChild(el.firstChild);
  }
  function _attach(el, type, fn){
    if(el && typeof el.addEventListener === "function") el.addEventListener(type, fn);
  }
  function _setAttr(el, k, v){
    if(el && typeof el.setAttribute === "function"){
      try{ el.setAttribute(k, String(v)); }catch(e){ /* ignore */ }
    }
  }

  function _ensureStyle(d){
    try{
      if(typeof d.getElementById === "function" && d.getElementById(STYLE_ID)) return;
      var st = d.createElement("style");
      st.id = STYLE_ID;
      st.textContent = CSS;
      var host = d.head || d.body || d.documentElement;
      if(host && typeof host.appendChild === "function") host.appendChild(st);
    }catch(e){ /* ignore */ }
  }

  function close(){
    if(!CUR) return false;
    var c = CUR;
    CUR = null;
    try{
      if(c.doc && c.keyHandler && typeof c.doc.removeEventListener === "function"){
        c.doc.removeEventListener("keydown", c.keyHandler);
      }
    }catch(e){ /* ignore */ }
    try{
      if(c.overlay && c.overlay.parentNode
        && typeof c.overlay.parentNode.removeChild === "function"){
        c.overlay.parentNode.removeChild(c.overlay);
      }else if(c.overlay && typeof c.overlay.remove === "function"){
        c.overlay.remove();
      }
    }catch(e){ /* ignore */ }
    return true;
  }

  function _statusLabel(status){
    var s = _txt(status);
    if(s === "invalidated") return "已失效";
    if(s === "replaced") return "已替代";
    if(s === "at_risk") return "动摇";
    if(s === "canon") return "原著";
    return s || "重排";
  }

  function _renderPlan(sec, planRes){
    var ok = !!(planRes && planRes.ok === true);
    var plan = (ok && planRes && Array.isArray(planRes.plan)) ? planRes.plan : [];
    var line = "";
    if(ok && _txt(planRes.chapter_id)){
      line = "当前章：" + _clip(planRes.chapter_id, 120) + " · 重排计划 " + plan.length + " 项";
    }else if(!ok && planRes && _txt(planRes.code)){
      line = "当前章计划不可用（" + _clip(planRes.code, 60) + "）";
    }else{
      line = "重排计划 0 项";
    }
    sec.appendChild(_el("div", "pe-summary", line));
    if(!plan.length){
      sec.appendChild(_el("div", "pe-empty", "暂无重排计划"));
      return;
    }
    var list = _el("div", "pe-list");
    for(var i = 0; i < plan.length; i++){
      var item = plan[i];
      if(!item || typeof item !== "object") continue;
      var row = _el("div", "pe-row");
      _setAttr(row, "data-plan-event", _clip(item.eventId, 120));
      var head = _el("div", "pe-row-head");
      var orig = (item.original && typeof item.original === "object") ? item.original : {};
      var repl = (item.replacement && typeof item.replacement === "object") ? item.replacement : {};
      head.appendChild(_el("span", "pe-row-title",
        _clip(_txt(orig.title) || _txt(item.eventId) || "未命名事件", 120)));
      head.appendChild(_el("span", "pe-state", _statusLabel(item.status)));
      row.appendChild(head);
      if(_txt(repl.title)){
        row.appendChild(_el("div", "pe-line", "重排为：" + _clip(repl.title, 120)));
      }
      if(_txt(repl.reason)){
        row.appendChild(_el("div", "pe-line pe-muted", "原因：" + _clip(repl.reason, 180)));
      }
      list.appendChild(row);
    }
    if(!list.firstChild){
      sec.appendChild(_el("div", "pe-empty", "暂无重排计划"));
    }else{
      sec.appendChild(list);
    }
  }

  function _renderResult(ctx, ok, text, promptText){
    if(!ctx || !ctx.resultEl) return;
    var box = ctx.resultEl;
    _clear(box);
    box.className = "pe-result" + (ok ? "" : " pe-result-err");
    if(!ok){
      box.appendChild(_el("div", "pe-line", text));
      return;
    }
    if(_txt(text)) box.appendChild(_el("div", "pe-status", text));
    if(_txt(promptText)){
      var pre = _el("pre", "pe-prompt");
      /* textContent 在 DOM 层转义 prompt 文本，不解析任何标签。 */
      pre.textContent = _txt(promptText);
      box.appendChild(pre);
    }
  }

  function _settleCandidate(ctx, candidate){
    try{
      if(!ctx) return false;
      var RP_PLOTENDINGRUNTIME = _plotendingRuntime();
      if(!_hasApi(RP_PLOTENDINGRUNTIME)){
        _renderResult(ctx, false, "结算失败：模块不可用", "");
        return false;
      }
      var opts = { runId: ctx.sid };
      var res = null;
      try{ res = RP_PLOTENDINGRUNTIME.settle(ctx.story, ctx.state, candidate, opts); }catch(e){ res = null; }
      if(!res || res.ok !== true){
        var code = (res && _txt(res.code)) ? _clip(res.code, 60) : "未知错误";
        _renderResult(ctx, false, "结算失败：" + code, "");
        return false;
      }
      var promptText = "";
      try{ promptText = RP_PLOTENDINGRUNTIME.prompt(ctx.story, ctx.state, opts) || ""; }catch(e){ promptText = ""; }
      var st = null;
      try{ st = RP_PLOTENDINGRUNTIME.status(ctx.story, ctx.state, opts); }catch(e){ st = null; }
      var statusLine = "已结算结局";
      if(st && st.hasSettled === true){
        var title = _clip(st.title, 80);
        var eid = _clip(st.endingId, 80);
        statusLine = "已结算：" + (title || eid || "分支结局");
        if(eid && title) statusLine += "（" + eid + "）";
      }else if(res.settled && typeof res.settled === "object" && _txt(res.settled.title)){
        statusLine = "已结算：" + _clip(res.settled.title, 80);
      }
      _renderResult(ctx, true, statusLine, _txt(promptText));
      return true;
    }catch(e){
      try{ _renderResult(ctx, false, "结算失败", ""); }catch(e2){ /* ignore */ }
      return false;
    }
  }

  function _candidateRow(c, ctx){
    var row = _el("div", "pe-row");
    _setAttr(row, "data-candidate-id", _clip(c.id, 80));
    var title = _txt(c.title) || _txt(c.id) || "未命名结局";
    row.appendChild(_el("div", "pe-cand-title", _clip(title, 80)));
    if(_txt(c.tone)){
      row.appendChild(_el("div", "pe-cand-basis", "基调：" + _clip(c.tone, 24)));
    }
    if(_txt(c.summary)){
      row.appendChild(_el("div", "pe-cand-summary", "说明：" + _clip(c.summary, 200)));
    }
    if(_txt(c.basis)){
      row.appendChild(_el("div", "pe-cand-basis", "依据：" + _clip(c.basis, 220)));
    }
    var btn = _btn("结算此结局", "pe-settle-btn");
    _setAttr(btn, "data-candidate-id", _clip(c.id, 80));
    _attach(btn, "click", function(ev){
      if(ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
      _settleCandidate(ctx, c);
    });
    row.appendChild(btn);
    return row;
  }

  function _renderCandidates(sec, cands, ctx){
    if(!Array.isArray(cands) || !cands.length){
      sec.appendChild(_el("div", "pe-empty", "暂无结局候选"));
      return;
    }
    var list = _el("div", "pe-list");
    for(var i = 0; i < cands.length; i++){
      var c = cands[i];
      if(!c || typeof c !== "object") continue;
      list.appendChild(_candidateRow(c, ctx));
    }
    if(!list.firstChild) sec.appendChild(_el("div", "pe-empty", "暂无结局候选"));
    else sec.appendChild(list);
  }

  function _render(d, sid, opened, planRes, cands){
    var overlay = _el("div", "pe-overlay");
    overlay.id = OVERLAY_ID;
    _setAttr(overlay, "role", "dialog");
    _setAttr(overlay, "aria-modal", "true");
    _setAttr(overlay, "aria-label", "原著线结局");
    var panel = _el("div", "pe-panel");
    overlay.appendChild(panel);

    var head = _el("div", "pe-head");
    head.appendChild(_el("span", "pe-title", "🎭 原著线结局"));
    var closeBtn = _btn("✕", "pe-close");
    _setAttr(closeBtn, "aria-label", "关闭原著线结局");
    head.appendChild(closeBtn);
    panel.appendChild(head);

    var ctx = {
      doc: d,
      overlay: overlay,
      closeBtn: closeBtn,
      sid: sid,
      story: opened.story,
      state: opened.state
    };

    var planSec = _el("section", "pe-sec");
    planSec.appendChild(_el("h3", "pe-sec-title", "结局计划"));
    _renderPlan(planSec, planRes);
    panel.appendChild(planSec);

    var candSec = _el("section", "pe-sec");
    candSec.appendChild(_el("h3", "pe-sec-title", "结局候选"));
    candSec.appendChild(_el("div", "pe-summary", "选择一个候选后点击「结算此结局」；不会自动选择或自动结算。"));
    _renderCandidates(candSec, cands, ctx);
    var result = _el("div", "pe-result");
    result.id = "plotendingResult";
    ctx.resultEl = result;
    candSec.appendChild(result);
    panel.appendChild(candSec);

    return ctx;
  }

  function openPlotending(){
    try{
      var d = _doc();
      if(!d || typeof d.createElement !== "function") return null;
      if(!_available()){ close(); return null; }
      var RP_STORYRUNTIME = _runtime(), RP_PLOTENDINGRUNTIME = _plotendingRuntime();
      var A = _authoring(), sid = _sessionId();
      var opened = null;
      try{ opened = RP_STORYRUNTIME.open(sid, A); }catch(e){ opened = null; }
      if(!opened || opened.ok !== true || !opened.story || !opened.state) return null;
      var planRes = null;
      try{ planRes = RP_PLOTENDINGRUNTIME.buildPlan(opened.story, opened.state, { runId: sid }); }catch(e){ planRes = null; }
      var cands = [];
      try{ cands = RP_PLOTENDINGRUNTIME.candidates(opened.story, opened.state, { runId: sid }); }catch(e){ cands = []; }
      if(!Array.isArray(cands)) cands = [];
      close();
      _ensureStyle(d);
      var ctx = _render(d, sid, opened, planRes, cands);
      if(!ctx || !ctx.overlay) return null;
      ctx.keyHandler = function(ev){
        if(!ev) return;
        if(ev.key === "Escape" || ev.key === "Esc" || ev.keyCode === 27) close();
      };
      _attach(ctx.closeBtn, "click", function(){ close(); });
      _attach(ctx.overlay, "click", function(ev){
        if(ev && ev.target === ctx.overlay) close();
      });
      try{
        if(typeof d.addEventListener === "function") d.addEventListener("keydown", ctx.keyHandler);
      }catch(e){ /* ignore */ }
      var host = d.body || d.documentElement;
      if(!host || typeof host.appendChild !== "function") return null;
      host.appendChild(ctx.overlay);
      CUR = ctx;
      return ctx.overlay;
    }catch(e){ return null; }
  }

  function _removeEntry(d){
    try{
      if(!d || typeof d.getElementById !== "function") return;
      var el = d.getElementById(ENTRY_ID);
      if(!el) return;
      if(el.parentNode && typeof el.parentNode.removeChild === "function"){
        el.parentNode.removeChild(el);
      }else if(typeof el.remove === "function"){
        el.remove();
      }
    }catch(e){ /* ignore */ }
  }
  function _findHost(d){
    var sels = [".cb-tools", ".chead-main"];
    for(var i = 0; i < sels.length; i++){
      try{
        if(typeof d.querySelector === "function"){
          var hit = d.querySelector(sels[i]);
          if(hit) return hit;
        }
      }catch(e){ /* ignore */ }
    }
    return null;
  }
  function ensureEntry(){
    try{
      var d = _doc();
      if(!d) return false;
      if(!_available()){ _removeEntry(d); return false; }
      var host = _findHost(d);
      if(!host) return false;
      var existing = (typeof d.getElementById === "function") ? d.getElementById(ENTRY_ID) : null;
      if(existing && existing.parentNode === host) return true;
      if(existing) _removeEntry(d);
      var btn = _btn("🎭 原著结局", "cb-tool pe-entry");
      btn.id = ENTRY_ID;
      _setAttr(btn, "data-plotending-entry", "1");
      _setAttr(btn, "title", "查看原著线结局候选");
      _attach(btn, "click", function(ev){
        if(ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
        openPlotending();
      });
      if(typeof host.appendChild === "function"){
        host.appendChild(btn);
        return true;
      }
    }catch(e){ /* ignore */ }
    return false;
  }

  function _watchEntry(){
    try{ ensureEntry(); }catch(e){ /* ignore */ }
    try{
      var d = _doc();
      if(!d) return;
      if(typeof d.addEventListener === "function"){
        d.addEventListener("DOMContentLoaded", function(){
          try{ ensureEntry(); }catch(e){ /* ignore */ }
        });
        d.addEventListener("click", function(){
          try{
            if(typeof setTimeout === "function"){
              setTimeout(function(){ try{ ensureEntry(); }catch(e){ /* ignore */ } }, 0);
            }else{ ensureEntry(); }
          }catch(e){ /* ignore */ }
        }, true);
      }
      if(!MO && typeof MutationObserver === "function"){
        var target = d.body || d.documentElement;
        if(target){
          MO = new MutationObserver(function(){
            try{ ensureEntry(); }catch(e){ /* ignore */ }
          });
          if(MO && typeof MO.observe === "function"){
            MO.observe(target, { childList: true, subtree: true });
          }
        }
      }
    }catch(e){ /* ignore */ }
  }

  var api = {
    open: openPlotending,
    openPlotending: openPlotending,
    close: close,
    closePlotending: close,
    isOpen: function(){ return !!CUR; },
    ensureEntry: ensureEntry,
    isAvailable: _available,
    esc: _esc
  };
  try{
    if(typeof globalThis !== "undefined"){
      globalThis.openPlotending = openPlotending;
      globalThis.closePlotending = close;
      globalThis.PlotendingUI = api;
    }
    var w = _win();
    if(w && w !== root){
      w.openPlotending = openPlotending;
      w.closePlotending = close;
      w.PlotendingUI = api;
    }
    if(root){
      root.openPlotending = openPlotending;
      root.closePlotending = close;
      root.PlotendingUI = api;
    }
  }catch(e){ /* ignore */ }
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  _watchEntry();
})(typeof globalThis !== "undefined" ? globalThis : null);
