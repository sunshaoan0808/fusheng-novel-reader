/* 浮生 · Story Map 章节地图 overlay（P1-14 首个 UI 接线，非迁移）
 * 依赖 rp/storymap.js（RP_STORYMAP）与 rp/storyruntime.js（RP_STORYRUNTIME）；
 * 入口自注入穿越聊天工具条 .cb-tools（找不到时回退 .chead-main），仅在 traverse 且
 * RP_STORYRUNTIME / 试点 authoring 可用时显示；默认不自动打开。
 * 只读：零模型调用、零网络、不写聊天记录、不改 state、不改剧情；不新增依赖。
 * 所有动态文本只用 textContent / DOM API 渲染，不拼接 HTML、无内联 onclick。 */
(function(root){
  "use strict";

  var OVERLAY_ID = "storyMapOverlay";
  var ENTRY_ID = "storyMapEntryBtn";
  var STYLE_ID = "storyMapStyle";
  var CUR = null;
  var MO = null;

  var CSS = [
    ".sm-overlay{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(8,7,6,.62);box-sizing:border-box}",
    ".sm-panel{width:min(420px,100%);max-height:86vh;overflow:auto;border-radius:18px;padding:14px;box-sizing:border-box;",
    "background:var(--card,#221f1b);color:var(--fg,#efe7d8);border:1px solid var(--line,rgba(200,169,106,.32));",
    "box-shadow:0 18px 48px rgba(0,0,0,.46);font-family:inherit}",
    ".sm-head{display:flex;align-items:center;gap:8px;padding-bottom:10px;border-bottom:1px solid var(--line,rgba(200,169,106,.24))}",
    ".sm-title{font-size:14px;font-weight:700;letter-spacing:.04em;flex:1 1 auto}",
    ".sm-close{border:0;background:transparent;color:inherit;font-size:16px;line-height:1;padding:4px 6px;border-radius:8px;cursor:pointer}",
    ".sm-summary{font-size:12px;opacity:.86;margin:10px 0;line-height:1.5}",
    ".sm-current{border:1px solid var(--gold,rgba(200,169,106,.46));border-radius:12px;padding:10px 11px;margin:0 0 10px;background:rgba(200,169,106,.08)}",
    ".sm-current-label{font-size:10px;opacity:.68;letter-spacing:.08em;margin-bottom:4px}",
    ".sm-current-title{font-size:13px;font-weight:700;line-height:1.45;overflow-wrap:anywhere}",
    ".sm-current-obj{font-size:12px;opacity:.86;margin-top:5px;line-height:1.5;overflow-wrap:anywhere}",
    ".sm-current-prog{font-size:11px;opacity:.78;margin-top:4px}",
    ".sm-list{display:flex;flex-direction:column;gap:6px}",
    ".sm-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;border:1px solid var(--line,rgba(200,169,106,.24));",
    "border-radius:10px;padding:8px 10px;font-size:12px;line-height:1.45}",
    ".sm-locked{opacity:.62;border-style:dashed}",
    ".sm-current-row{border-color:var(--gold,rgba(200,169,106,.62));background:rgba(200,169,106,.08)}",
    ".sm-complete{opacity:.82}",
    ".sm-order{font-variant-numeric:tabular-nums;opacity:.78;white-space:nowrap}",
    ".sm-row-title{flex:1 1 auto;min-width:0;overflow-wrap:anywhere;font-weight:600}",
    ".sm-state{font-size:10px;border:1px solid var(--line,rgba(200,169,106,.32));border-radius:999px;padding:2px 7px;white-space:nowrap}",
    ".sm-prog{font-size:10px;opacity:.75;white-space:nowrap}",
    ".sm-empty{font-size:12px;opacity:.65;text-align:center;padding:14px 8px;border:1px dashed var(--line,rgba(200,169,106,.32));border-radius:10px}",
    ".sm-entry{white-space:nowrap}"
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
  function _map(){ return _global("RP_STORYMAP"); }
  function _sessionId(){
    var c = _chat();
    if(!c || c.mode !== "traverse") return "";
    var id = (c.travId != null) ? c.travId : "";
    if(!id && c.trav && c.trav.id != null) id = c.trav.id;
    return id == null ? "" : String(id).trim();
  }
  function _available(){
    var sid = _sessionId();
    if(!sid) return false;
    var R = _runtime(), M = _map(), A = _authoring();
    return !!(R && typeof R.open === "function"
      && M && typeof M.build === "function"
      && A);
  }

  /* 转义辅助（等价全局 esc；本项目文本节点主要用 textContent 渲染）。 */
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
  function _num(v){
    var n = Number(v);
    return (typeof n === "number" && isFinite(n)) ? n : 0;
  }
  function _el(tag, cls, text){
    var d = _doc();
    var el = d.createElement(tag);
    if(cls) el.className = cls;
    if(text != null) el.textContent = _txt(text);
    return el;
  }
  function _btn(label, cls){
    var b = _el("button", cls || "sm-btn", label);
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

  function _render(d, built){
    var overlay = _el("div", "sm-overlay");
    overlay.id = OVERLAY_ID;
    _setAttr(overlay, "role", "dialog");
    _setAttr(overlay, "aria-modal", "true");
    _setAttr(overlay, "aria-label", "章节地图");
    var panel = _el("div", "sm-panel");
    overlay.appendChild(panel);

    var head = _el("div", "sm-head");
    head.appendChild(_el("span", "sm-title", "🗺 章节地图"));
    var closeBtn = _btn("✕", "sm-close");
    _setAttr(closeBtn, "aria-label", "关闭章节地图");
    head.appendChild(closeBtn);
    panel.appendChild(head);

    var summary = (built && built.summary && typeof built.summary === "object") ? built.summary : {};
    panel.appendChild(_el("div", "sm-summary",
      "已完成 " + _num(summary.complete) + "/" + _num(summary.total)
      + " 章 · 进度 " + _num(summary.percent) + "%"));

    var chapters = (built && Array.isArray(built.chapters)) ? built.chapters : [];
    var current = null;
    for(var i = 0; i < chapters.length; i++){
      var c = chapters[i];
      if(c && (c.current === true || c.status === "current")){ current = c; break; }
    }
    if(current && current.locked !== true && current.status !== "locked"){
      var curBox = _el("div", "sm-current");
      curBox.appendChild(_el("div", "sm-current-label", "当前章"));
      var curTitle = _txt(current.title) || ("第 " + _txt(current.order) + " 章");
      curBox.appendChild(_el("div", "sm-current-title", curTitle));
      var obj = _txt(current.objective);
      if(obj) curBox.appendChild(_el("div", "sm-current-obj", "目标：" + obj));
      if(current.progress && typeof current.progress === "object"){
        curBox.appendChild(_el("div", "sm-current-prog",
          "必要锚点：完 " + _num(current.progress.completed)
          + "/" + _num(current.progress.required)));
      }
      panel.appendChild(curBox);
    }

    var list = _el("div", "sm-list");
    _setAttr(list, "role", "list");
    for(var j = 0; j < chapters.length; j++){
      var ch = chapters[j];
      if(!ch || typeof ch !== "object") continue;
      var row = _el("div", "sm-row");
      _setAttr(row, "role", "listitem");
      var order = _txt(ch.order);
      var locked = ch.locked === true || ch.status === "locked";
      if(locked){
        row.className += " sm-locked";
        _setAttr(row, "data-status", "locked");
        row.appendChild(_el("span", "sm-order", "第 " + (order || "?") + " 章"));
        row.appendChild(_el("span", "sm-state", "🔒 未解锁"));
      }else{
        var st = (ch.current === true || ch.status === "current") ? "current"
          : ((ch.complete === true || ch.status === "complete") ? "complete" : "available");
        _setAttr(row, "data-status", st);
        if(st === "current") row.className += " sm-current-row";
        if(st === "complete") row.className += " sm-complete";
        row.appendChild(_el("span", "sm-order", "第 " + (order || "?") + " 章"));
        row.appendChild(_el("span", "sm-row-title", _txt(ch.title) || _txt(ch.chapter_id) || "未命名章节"));
        row.appendChild(_el("span", "sm-state",
          st === "current" ? (ch.complete === true ? "当前章 · 已完成" : "当前章")
            : (st === "complete" ? "已完成" : "未完成")));
        if(st === "current" && ch.progress && typeof ch.progress === "object"){
          row.appendChild(_el("span", "sm-prog",
            "锚点 " + _num(ch.progress.completed) + "/" + _num(ch.progress.required)));
        }
      }
      list.appendChild(row);
    }
    if(!list.firstChild){
      list.appendChild(_el("div", "sm-empty", "暂无章节"));
    }
    panel.appendChild(list);
    return { overlay: overlay, closeBtn: closeBtn };
  }

  function openStoryMap(){
    try{
      var d = _doc();
      if(!d || typeof d.createElement !== "function") return null;
      if(!_available()){ close(); return null; }
      var RP_STORYRUNTIME = _runtime(), RP_STORYMAP = _map();
      var A = _authoring(), sid = _sessionId();
      var opened = null;
      try{ opened = RP_STORYRUNTIME.open(sid, A); }catch(e){ opened = null; }
      if(!opened || opened.ok !== true || !opened.story || !opened.state) return null;
      var built = null;
      try{
        built = RP_STORYMAP.build(opened.story, opened.state, { revealLockedTitles: false });
      }catch(e){ built = null; }
      if(!built || built.ok !== true) return null;
      close();
      _ensureStyle(d);
      var parts = _render(d, built);
      var overlay = parts.overlay, closeBtn = parts.closeBtn;
      var ctx = {
        doc: d,
        overlay: overlay,
        keyHandler: function(ev){
          if(!ev) return;
          if(ev.key === "Escape" || ev.key === "Esc" || ev.keyCode === 27) close();
        }
      };
      _attach(closeBtn, "click", function(){ close(); });
      _attach(overlay, "click", function(ev){ if(ev && ev.target === overlay) close(); });
      try{
        if(typeof d.addEventListener === "function") d.addEventListener("keydown", ctx.keyHandler);
      }catch(e){ /* ignore */ }
      var host = d.body || d.documentElement;
      if(!host || typeof host.appendChild !== "function") return null;
      host.appendChild(overlay);
      CUR = ctx;
      return overlay;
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
      var btn = _btn("🗺 章节地图", "cb-tool sm-entry");
      btn.id = ENTRY_ID;
      _setAttr(btn, "data-storymap-entry", "1");
      _setAttr(btn, "title", "查看章节地图");
      _attach(btn, "click", function(ev){
        if(ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
        openStoryMap();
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
    open: openStoryMap,
    openStoryMap: openStoryMap,
    close: close,
    closeStoryMap: close,
    isOpen: function(){ return !!CUR; },
    ensureEntry: ensureEntry,
    isAvailable: _available,
    esc: _esc
  };
  try{
    if(typeof globalThis !== "undefined"){
      globalThis.openStoryMap = openStoryMap;
      globalThis.closeStoryMap = close;
      globalThis.StoryMapUI = api;
    }
    var w = _win();
    if(w && w !== root){
      w.openStoryMap = openStoryMap;
      w.closeStoryMap = close;
      w.StoryMapUI = api;
    }
    if(root){
      root.openStoryMap = openStoryMap;
      root.closeStoryMap = close;
      root.StoryMapUI = api;
    }
  }catch(e){ /* ignore */ }
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  _watchEntry();
})(typeof globalThis !== "undefined" ? globalThis : null);
