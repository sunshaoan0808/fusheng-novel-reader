/* 浮生 · app 分段 33：小剧场「交互面」自有 DOM 渲染器（2026-12-19 新增，非迁移）
 * 入口：globalThis.TheaterFaceUI.open({face, scope, pieceId, title})。
 * 只用 document.createElement + textContent/value 渲染受控 JSON schema；
 * 不解析 HTML/URL，不执行任何脚本；状态经 RP_THEATER_FACE.applyAction/saveFaceState 持久化；
 * 无内联 onclick（addEventListener），关闭按钮/Esc/点遮罩关闭；不写聊天历史。 */
(function(){
  "use strict";
  var MODAL_ID = "tfaceModal";
  var current = null;

  function _faceApi(){
    try{
      if(typeof RP_THEATER_FACE !== "undefined" && RP_THEATER_FACE) return RP_THEATER_FACE;
      if(typeof globalThis !== "undefined" && globalThis && globalThis.RP_THEATER_FACE)
        return globalThis.RP_THEATER_FACE;
    }catch(e){}
    return null;
  }
  function _doc(){
    try{ return (typeof document !== "undefined" && document) ? document : null; }catch(e){ return null; }
  }
  function _el(tag, cls, text){
    var d = _doc();
    var el = d.createElement(tag);
    if(cls) el.className = cls;
    if(text != null) el.textContent = String(text);
    return el;
  }
  function _btn(label, cls){
    var b = _el("button", cls || "btn ghost sm", label);
    b.type = "button";
    return b;
  }
  function _clear(el){
    if(!el) return;
    while(el.firstChild) el.removeChild(el.firstChild);
  }
  function _addClass(el, cls){
    if(!el) return;
    if(el.classList && typeof el.classList.add === "function"){
      try{ el.classList.add(cls); return; }catch(e){}
    }
    var cur = String(el.className || "");
    var parts = cur ? cur.split(/\s+/) : [];
    if(parts.indexOf(cls) < 0){ parts.push(cls); el.className = parts.join(" "); }
  }
  function _setAttr(el, k, v){
    if(el && typeof el.setAttribute === "function"){
      try{ el.setAttribute(k, String(v)); }catch(e){}
    }
  }
  function _pathParts(p){
    var s = String(p == null ? "" : p);
    if(!/^\d+(?:\.\d+)?$/.test(s)) return null;
    var raw = s.split(".");
    var out = [];
    for(var i = 0; i < raw.length; i++){
      var n = parseInt(raw[i], 10);
      if(!isFinite(n) || String(n) !== raw[i]) return null;
      out.push(n);
    }
    return out;
  }
  function _blockByPath(face, path){
    var parts = _pathParts(path);
    if(!parts || !face || !Array.isArray(face.blocks)) return null;
    if(parts.length === 1) return face.blocks[parts[0]] || null;
    var top = face.blocks[parts[0]];
    if(!top || top.type !== "tabs" || !Array.isArray(top.tabs)) return null;
    var flat = [];
    for(var t = 0; t < top.tabs.length; t++){
      var tbs = (top.tabs[t] && Array.isArray(top.tabs[t].blocks)) ? top.tabs[t].blocks : [];
      for(var j = 0; j < tbs.length; j++) flat.push(tbs[j]);
    }
    return flat[parts[1]] || null;
  }
  function _tabOffset(tabBlock, tabIndex){
    var off = 0;
    for(var i = 0; i < tabIndex && i < tabBlock.tabs.length; i++){
      var t = tabBlock.tabs[i];
      off += (t && Array.isArray(t.blocks)) ? t.blocks.length : 0;
    }
    return off;
  }
  function _renderBlock(ctx, block, path){
    if(!block || typeof block !== "object") return _el("div", "tface-empty", "无法显示的块");
    if(block.type === "text"){
      return _el("p", "tface-text", block.text || "");
    }
    if(block.type === "reveal"){
      var box = _el("div", "tface-block tface-reveal");
      var revealed = !!(ctx.state && ctx.state.revealed && ctx.state.revealed[path] === true);
      var btn = _btn("", "tface-btn tface-reveal-btn");
      if(revealed) _addClass(btn, "on");
      _setAttr(btn, "aria-expanded", revealed ? "true" : "false");
      btn.textContent = (revealed ? "▾ " : "▸ ") + String(block.label || "");
      btn.addEventListener("click", function(){
        ctx.dispatch({type: "reveal", path: path}, path);
      });
      box.appendChild(btn);
      if(revealed){
        var body = _el("div", "tface-reveal-body tface-text", block.text || "");
        box.appendChild(body);
      }
      return box;
    }
    if(block.type === "choice"){
      var cbox = _el("div", "tface-block tface-choice");
      var opts = Array.isArray(block.options) ? block.options : [];
      var sel = Number(ctx.state && ctx.state.selected ? ctx.state.selected[path] : -1);
      if(!isFinite(sel) || Math.floor(sel) !== sel) sel = -1;
      for(var i = 0; i < opts.length; i++){
        (function(idx){
          var op = opts[idx] || {};
          var ob = _btn("", "tface-option");
          var on = idx === sel;
          if(on){
            _addClass(ob, "on");
            _addClass(ob, "selected");
          }
          _setAttr(ob, "aria-pressed", on ? "true" : "false");
          ob.textContent = (on ? "✓ " : "") + String(op.label || "");
          ob.addEventListener("click", function(){
            ctx.dispatch({type: "choice", path: path, option: idx}, path);
          });
          cbox.appendChild(ob);
        })(i);
      }
      if(sel >= 0 && sel < opts.length){
        var chosen = opts[sel] || {};
        cbox.appendChild(_el("div", "tface-choice-text tface-text", chosen.text || ""));
      }
      return cbox;
    }
    if(block.type === "tabs"){
      var tbox = _el("div", "tface-block tface-tabs");
      var tabs = Array.isArray(block.tabs) ? block.tabs : [];
      var cur = Number(ctx.state && ctx.state.tabs ? ctx.state.tabs[path] : 0);
      if(!isFinite(cur) || Math.floor(cur) !== cur || cur < 0 || cur >= tabs.length) cur = 0;
      var bar = _el("div", "tface-tabbar");
      _setAttr(bar, "role", "tablist");
      for(var ti = 0; ti < tabs.length; ti++){
        (function(idx){
          var tab = tabs[idx] || {};
          var tb = _btn("", "tface-tab");
          if(idx === cur){
            _addClass(tb, "on");
            _addClass(tb, "active");
          }
          _setAttr(tb, "role", "tab");
          _setAttr(tb, "aria-selected", idx === cur ? "true" : "false");
          tb.textContent = String(tab.label || "");
          tb.addEventListener("click", function(){
            ctx.dispatch({type: "tab", path: path, index: idx}, path);
          });
          bar.appendChild(tb);
        })(ti);
      }
      tbox.appendChild(bar);
      var body = _el("div", "tface-tabbody");
      tbox.appendChild(body);
      if(tabs.length){
        var active = tabs[cur] || {};
        var inner = Array.isArray(active.blocks) ? active.blocks : [];
        var off = _tabOffset(block, cur);
        for(var bi = 0; bi < inner.length; bi++){
          var ip = path + "." + String(off + bi);
          _renderInto(body, ctx, inner[bi], ip);
        }
      }
      return tbox;
    }
    return _el("div", "tface-empty", "暂不支持的内容");
  }
  function _renderInto(parent, ctx, block, path){
    var el = _renderBlock(ctx, block, path);
    if(el) parent.appendChild(el);
    if(el && ctx && ctx.nodes) ctx.nodes[path] = el;
    return el;
  }
  function _renderAll(ctx){
    if(!ctx || !ctx.body) return;
    _clear(ctx.body);
    ctx.nodes = {};
    var blocks = (ctx.face && Array.isArray(ctx.face.blocks)) ? ctx.face.blocks : [];
    if(!blocks.length){
      ctx.body.appendChild(_el("div", "tface-empty", "这个交互面暂无可显示内容。"));
      return;
    }
    for(var i = 0; i < blocks.length; i++){
      _renderInto(ctx.body, ctx, blocks[i], String(i));
    }
  }
  function close(){
    if(!current) return;
    var cur = current;
    current = null;
    try{
      if(cur.keyHandler && cur.doc && typeof cur.doc.removeEventListener === "function")
        cur.doc.removeEventListener("keydown", cur.keyHandler);
    }catch(e){}
    try{
      if(cur.overlay && cur.overlay.parentNode) cur.overlay.parentNode.removeChild(cur.overlay);
      else if(cur.overlay && typeof cur.overlay.remove === "function") cur.overlay.remove();
    }catch(e){}
  }
  function open(opts){
    var d = _doc();
    if(!d || typeof d.createElement !== "function") return null;
    try{ close(); }catch(e){}
    var o = (opts && typeof opts === "object") ? opts : {};
    var F = _faceApi();
    var face = {version: 1, title: "", blocks: []};
    var state = {tabs: {}, revealed: {}, selected: {}};
    if(F){
      try{ face = F.normalizeFace(o.face); }catch(e){ face = {version: 1, title: "", blocks: []}; }
      try{
        state = F.loadFaceState(o.scope, o.pieceId, face);
      }catch(e){
        try{ state = F.initialState(face); }catch(e2){ state = {tabs: {}, revealed: {}, selected: {}}; }
      }
    }
    var heading = String(o.title || (face && face.title) || "小剧场交互面");
    var overlay = _el("div", "viewer tface-overlay");
    overlay.id = MODAL_ID;
    _setAttr(overlay, "role", "dialog");
    _setAttr(overlay, "aria-modal", "true");
    _setAttr(overlay, "aria-label", heading);
    var box = _el("div", "vbox tface-box");
    var head = _el("div", "vhead tface-head");
    head.appendChild(_el("span", "tface-title", heading));
    var closeBtn = _btn("✕", "tface-close");
    _setAttr(closeBtn, "aria-label", "关闭交互面");
    closeBtn.addEventListener("click", function(){ close(); });
    head.appendChild(closeBtn);
    box.appendChild(head);
    var body = _el("div", "tface-body");
    box.appendChild(body);
    overlay.appendChild(box);
    overlay.addEventListener("click", function(ev){
      if(ev && ev.target === overlay) close();
    });
    var ctx = {
      face: face,
      state: state,
      scope: o.scope,
      pieceId: o.pieceId,
      body: body,
      nodes: {},
      doc: d,
      overlay: overlay
    };
    ctx.dispatch = function(action, path){
      try{
        if(!F) return;
        var next = F.applyAction(ctx.state, ctx.face, action);
        ctx.state = next;
        try{
          var saved = F.saveFaceState(ctx.scope, ctx.pieceId, next);
          if(saved && typeof saved === "object") ctx.state = saved;
        }catch(e){}
        var oldEl = ctx.nodes[path];
        var block = _blockByPath(ctx.face, path);
        if(oldEl && oldEl.parentNode && block){
          var newEl = _renderBlock(ctx, block, path);
          oldEl.parentNode.replaceChild(newEl, oldEl);
          ctx.nodes[path] = newEl;
        }else{
          _renderAll(ctx);
        }
      }catch(e){
        try{ console.warn("[fusheng]", (e && e.message) || e); }catch(_){}
      }
    };
    _renderAll(ctx);
    var keyHandler = function(ev){
      if(!ev) return;
      if(ev.key === "Escape" || ev.key === "Esc" || ev.keyCode === 27) close();
    };
    try{
      if(typeof d.addEventListener === "function"){
        d.addEventListener("keydown", keyHandler);
        ctx.keyHandler = keyHandler;
      }
    }catch(e){}
    var host = d.body || d.documentElement;
    if(host && typeof host.appendChild === "function") host.appendChild(overlay);
    current = ctx;
    return overlay;
  }

  var ui = {open: open, close: close};
  try{
    if(typeof globalThis !== "undefined") globalThis.TheaterFaceUI = ui;
    if(typeof window !== "undefined" && window) window.TheaterFaceUI = ui;
  }catch(e){}
  if(typeof module !== "undefined" && module.exports) module.exports = ui;
})();
