/* 浮生 · app 分段 34：晋江段评式段落评论渲染（RP_PCOMMENTS_UI，2026-12-19 新增，非迁移）
 * 入口：globalThis.RP_PCOMMENTS_UI.decorate(el, m) / openPanel(item) / refreshAll()。
 * 只用 document.createElement + textContent 构建 marker 与面板；评论内容绝不用 HTML 注入；
 * 无内联事件属性（事件委托 + addEventListener）；面板内不发请求、不写聊天历史；
 * 主题/标记大小只在 document.body 或面板加 pc-* class，样式见 style.css。
 * 关闭时 decorate 直接返回：不遍历 DOM、不插 marker、不改正文。 */
(function(root){
  "use strict";
  var PANEL_CLS = "pc-panel";
  var THEMES = ["jj", "auto", "blue", "pink", "green", "day", "night", "glass", "custom"];
  var SIZES = ["sm", "md", "lg"];
  var EMOJIS = ["😀", "😂", "😅", "😏", "😤", "😭", "👍", "👎", "🫠", "🙃"];
  var SCALE_MIN = 0.8;
  var SCALE_MAX = 1.4;
  var DEFAULT_CUSTOM_BG = "#fff8fa";
  var DEFAULT_CUSTOM_ACCENT = "#b24162";
  var COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
  var listenerBound = false;
  var currentPanel = null;
  var currentItem = null;

  function _doc(){
    try{ return (typeof document !== "undefined" && document) ? document : null; }catch(e){ return null; }
  }
  function _api(){
    try{
      if(typeof RP_PCOMMENTS !== "undefined" && RP_PCOMMENTS) return RP_PCOMMENTS;
      if(root && root.RP_PCOMMENTS) return root.RP_PCOMMENTS;
    }catch(e){}
    return null;
  }
  function _cfg(){
    var PC = _api();
    if(PC && typeof PC.loadCfg === "function"){
      try{ return PC.loadCfg(); }catch(e){}
    }
    return {enabled: false, density: "normal", theme: "jj", markSize: "md",
      emoji: false, panelScale: 1, customBg: DEFAULT_CUSTOM_BG, customAccent: DEFAULT_CUSTOM_ACCENT};
  }
  function _isOn(cfg){ return !!(cfg && cfg.enabled === true); }
  function _normTheme(v){ return (typeof v === "string" && THEMES.indexOf(v) >= 0) ? v : "jj"; }
  function _normSize(v){ return (typeof v === "string" && SIZES.indexOf(v) >= 0) ? v : "md"; }
  function _normScale(v){
    var n;
    if(typeof v === "number") n = v;
    else if(typeof v === "string" && v.trim() !== "") n = Number(v);
    else n = NaN;
    if(!isFinite(n)) return 1;
    if(n < SCALE_MIN) n = SCALE_MIN;
    if(n > SCALE_MAX) n = SCALE_MAX;
    return Math.round(n * 100) / 100;
  }
  function _validColor(v){ return (typeof v === "string" && COLOR_RE.test(v)) ? v : ""; }
  function _emoji(v){ return (typeof v === "string" && EMOJIS.indexOf(v) >= 0) ? v : ""; }
  function _setVar(el, name, val){
    if(!el) return;
    try{
      if(el.style && typeof el.style.setProperty === "function"){
        el.style.setProperty(name, String(val));
        return;
      }
    }catch(e){}
    try{
      if(typeof el.getAttribute === "function" && typeof el.setAttribute === "function"){
        var cur = String(el.getAttribute("style") || "");
        var parts = cur ? cur.split(";") : [];
        var kept = [];
        for(var i = 0; i < parts.length; i++){
          var p = parts[i].trim();
          if(!p) continue;
          if(p.indexOf(name + ":") === 0) continue;
          kept.push(p);
        }
        kept.push(name + ":" + String(val));
        el.setAttribute("style", kept.join(";"));
      }
    }catch(e){}
  }
  function _className(el){
    if(!el) return "";
    try{
      if(typeof el.className === "string") return el.className;
      if(el.getAttribute && typeof el.getAttribute === "function") return String(el.getAttribute("class") || "");
    }catch(e){}
    return "";
  }
  function _hasClass(el, cls){
    var s = " " + _className(el) + " ";
    return s.indexOf(" " + cls + " ") >= 0;
  }
  function _make(tag, cls, text){
    var d = _doc();
    if(!d || typeof d.createElement !== "function") return null;
    var el = d.createElement(tag);
    if(!el) return null;
    if(cls) el.className = cls;
    if(text != null) el.textContent = String(text);
    return el;
  }
  function _attr(el, k, v){ if(el && typeof el.setAttribute === "function") el.setAttribute(k, String(v)); }
  function _append(parent, child){
    if(!parent || !child) return child;
    if(typeof parent.appendChild === "function") parent.appendChild(child);
    return child;
  }
  function _removeNode(node){
    if(!node) return;
    try{
      if(node.parentNode && typeof node.parentNode.removeChild === "function") node.parentNode.removeChild(node);
      else if(typeof node.remove === "function") node.remove();
    }catch(e){}
  }
  function _syncBodyClasses(cfg){
    var d = _doc();
    if(!d || !d.body || !d.body.classList) return;
    var cl = d.body.classList;
    try{
      for(var i = 0; i < THEMES.length; i++) cl.remove("pc-theme-" + THEMES[i]);
      for(var j = 0; j < SIZES.length; j++) cl.remove("pc-size-" + SIZES[j]);
      if(_isOn(cfg)){
        cl.add("pc-theme-" + _normTheme(cfg.theme));
        cl.add("pc-size-" + _normSize(cfg.markSize));
      }
    }catch(e){}
  }
  function _countComments(item){
    var cs = (item && Array.isArray(item.comments)) ? item.comments : [];
    var n = 0;
    for(var i = 0; i < cs.length; i++){
      var c = cs[i];
      if(!c || typeof c !== "object") continue;
      n++;
      if(Array.isArray(c.replies)) n += c.replies.length;
    }
    return n;
  }

  function _isTextNode(node){
    if(!node) return false;
    if(node.nodeType === 3) return true;
    return node.nodeValue != null && node.childNodes == null;
  }
  function _isElement(node){
    if(!node) return false;
    if(node.nodeType === 1) return true;
    return typeof node.tagName === "string" && node.nodeType !== 3;
  }
  function _isSkipEl(el){
    var tag = el && el.tagName ? String(el.tagName).toUpperCase() : "";
    if(tag === "SCRIPT" || tag === "STYLE" || tag === "BUTTON" || tag === "TEXTAREA" ||
       tag === "INPUT" || tag === "SELECT" || tag === "OPTION") return true;
    var cls = _className(el);
    return (/[\s]pc-mark[\s]/.test(" " + cls + " ") || /[\s]foldtoggle[\s]/.test(" " + cls + " "));
  }
  function _collectTextNodes(node, out){
    if(!node) return;
    if(_isTextNode(node)){
      var tv = (node.nodeValue != null) ? String(node.nodeValue) : (node.textContent != null ? String(node.textContent) : "");
      if(tv.length) out.push({ node: node, text: tv });
      return;
    }
    if(!_isElement(node) && !node.childNodes) return;
    if(_isElement(node) && _isSkipEl(node)) return;
    if(node.childNodes && node.childNodes.length){
      for(var i = 0; i < node.childNodes.length; i++) _collectTextNodes(node.childNodes[i], out);
      return;
    }
    /* 兼容只有 textContent 的极简桩元素 */
    if(_isElement(node) && node.textContent != null && String(node.textContent).length){
      out.push({ node: node, text: String(node.textContent), pseudo: true });
    }
  }
  function _findEndNode(nodes, quote, occurrence){
    if(!quote) return null;
    var full = "";
    for(var i = 0; i < nodes.length; i++) full += nodes[i].text;
    var occ = (typeof occurrence === "number") ? occurrence : parseInt(occurrence, 10);
    if(!isFinite(occ) || occ < 1) occ = 1;
    occ = Math.floor(occ);
    var idx = -1, from = 0;
    for(var n = 0; n < occ; n++){
      idx = full.indexOf(quote, from);
      if(idx < 0) return null;
      from = idx + 1;
    }
    var endPos = idx + quote.length - 1;
    if(endPos < 0) return null;
    var cum = 0;
    for(var k = 0; k < nodes.length; k++){
      var len = nodes[k].text.length;
      if(endPos >= cum && endPos < cum + len) return nodes[k];
      cum += len;
    }
    return null;
  }
  function _isBlockTag(tag){
    var t = tag ? String(tag).toUpperCase() : "";
    return t === "P" || t === "DIV" || t === "LI" || t === "BLOCKQUOTE" ||
      t === "H1" || t === "H2" || t === "H3" || t === "SECTION" || t === "ARTICLE";
  }
  function _insertAfter(parent, btn, ref){
    try{
      if(parent && typeof parent.insertBefore === "function" && ref && ref.parentNode === parent){
        if(ref.nextSibling !== undefined && ref.nextSibling !== null){
          parent.insertBefore(btn, ref.nextSibling);
          return;
        }
        if(ref.nextSibling === null){
          parent.appendChild(btn);
          return;
        }
      }
    }catch(e){}
    _append(parent, btn);
  }
  function _insertMarker(el, item, index, cfg){
    var container = el;
    try{
      if(el && typeof el.querySelector === "function"){
        var bub = el.querySelector(".bubble");
        if(bub) container = bub;
      }
    }catch(e){ container = el; }
    if(!container || !item || typeof item.quote !== "string" || !item.quote) return false;
    var nodes = [];
    _collectTextNodes(container, nodes);
    if(!nodes.length) return false;
    var seg = _findEndNode(nodes, item.quote, item.occurrence);
    if(!seg) return false;
    var btn = _make("button", "pc-mark", "💬" + String(_countComments(item)));
    if(!btn) return false;
    btn.type = "button";
    _attr(btn, "type", "button");
    _attr(btn, "data-pci", String(index));
    _attr(btn, "aria-label", "查看段评");
    try{ btn.__pcItem = item; }catch(e){}
    try{
      if(typeof btn.addEventListener === "function"){
        btn.addEventListener("click", function(ev){
          if(ev){
            if(typeof ev.preventDefault === "function") ev.preventDefault();
            if(typeof ev.stopPropagation === "function") ev.stopPropagation();
          }
          openPanel(item);
        });
      }
    }catch(e){}
    var block = seg.node;
    if(seg.pseudo || !_isTextNode(seg.node)) block = seg.node;
    else block = seg.node.parentNode;
    if(!block) block = container;
    while(block && block !== container && block.parentNode && block.parentNode !== container && !_isBlockTag(block.tagName)){
      block = block.parentNode;
    }
    if(block === container && _isTextNode(seg.node) && seg.node.parentNode === container){
      _insertAfter(container, btn, seg.node);
    }else{
      _append(block, btn);
    }
    return true;
  }
  function _cleanupMarkers(el){
    if(!el) return;
    try{
      if(typeof el.querySelectorAll === "function"){
        var marks = el.querySelectorAll(".pc-mark");
        for(var i = 0; i < marks.length; i++) _removeNode(marks[i]);
      }
    }catch(e){}
  }

  function _closestClass(node, cls){
    var d = _doc();
    while(node && node !== d){
      if(_hasClass(node, cls)) return node;
      node = node.parentNode;
    }
    return null;
  }
  function _panelEl(){
    if(currentPanel) return currentPanel;
    var d = _doc();
    if(!d || typeof d.querySelector !== "function") return null;
    try{ return d.querySelector(".pc-panel"); }catch(e){ return null; }
  }
  function _ensureListeners(){
    var d = _doc();
    if(!d || listenerBound || typeof d.addEventListener !== "function") return;
    listenerBound = true;
    d.addEventListener("click", function(ev){
      var t = ev && ev.target;
      if(!t) return;
      var mark = _closestClass(t, "pc-mark");
      if(mark){
        if(typeof ev.preventDefault === "function") ev.preventDefault();
        var item = mark.__pcItem || mark.pcItem;
        if(item) openPanel(item);
        return;
      }
      var close = _closestClass(t, "pc-close") || _closestClass(t, "pc-scrim");
      if(close){ closePanel(); return; }
      var panel = _panelEl();
      if(panel && t === panel) closePanel();
    });
    d.addEventListener("keydown", function(ev){
      if(ev && (ev.key === "Escape" || ev.key === "Esc" || ev.keyCode === 27)) closePanel();
    });
    try{
      if(typeof window !== "undefined" && window.addEventListener){
        window.addEventListener("resize", function(){ _fitCurrentPanel(); });
      }
    }catch(e){}
  }
  /* 段评面板放大（panelScale>1）时，transform:scale 视觉上会顶出屏幕。
   * 用视口反推布局宽高上限，保证缩放后的可视区域仍在屏幕内；小屏也能正常滚动。 */
  function _fitPanel(panel){
    if(!panel) return;
    var sheet = null;
    try{ sheet = panel.querySelector(".pc-sheet"); }catch(e){}
    if(!sheet) return;
    var d = _doc();
    var win = (typeof window !== "undefined") ? window : null;
    var vw = (win && win.innerWidth) || (d && d.documentElement && d.documentElement.clientWidth) || 360;
    var vh = (win && win.innerHeight) || (d && d.documentElement && d.documentElement.clientHeight) || 640;
    var sc = _normScale(panel.__pcScale || 1);
    var availW = Math.max(200, vw - 24);
    var availH = Math.max(240, vh - 24);
    var maxW = Math.min(440, Math.floor(availW / sc));
    var maxH = Math.min(Math.floor(vh * 0.84), Math.floor(availH / sc));
    if(sheet.style){
      sheet.style.maxWidth = maxW + "px";
      sheet.style.maxHeight = maxH + "px";
    }
  }
  function _fitCurrentPanel(){
    _fitPanel(currentPanel);
  }
  function closePanel(){
    if(currentPanel) _removeNode(currentPanel);
    else {
      var d = _doc();
      if(d && typeof d.querySelectorAll === "function"){
        try{
          var ps = d.querySelectorAll(".pc-panel");
          for(var i = 0; i < ps.length; i++) _removeNode(ps[i]);
        }catch(e){}
      }
    }
    currentPanel = null;
    currentItem = null;
  }
  function openPanel(item){
    if(!item || typeof item !== "object") return null;
    var d = _doc();
    if(!d) return null;
    _ensureListeners();
    closePanel();
    var cfg = _cfg();
    var theme = _normTheme(cfg && cfg.theme);
    var panel = _make("div", "pc-panel viewer pc-theme-" + theme);
    if(!panel) return null;
    var __sc = _normScale(cfg && cfg.panelScale);
    _setVar(panel, "--pc-scale", String(__sc));
    try{ panel.__pcScale = __sc; }catch(e){}
    if(theme === "custom"){
      var bg = _validColor(cfg && cfg.customBg);
      var accent = _validColor(cfg && cfg.customAccent);
      if(bg) _setVar(panel, "--pc-bg", bg);
      if(accent) _setVar(panel, "--pc-accent", accent);
    }
    _attr(panel, "role", "dialog");
    _attr(panel, "aria-modal", "true");
    _attr(panel, "aria-label", "段评");
    var scrim = _make("div", "pc-scrim");
    _append(panel, scrim);
    var sheet = _make("div", "pc-sheet");
    _append(panel, sheet);
    var head = _make("div", "pc-head");
    var title = _make("span", "pc-title", "段评");
    var closeBtn = _make("button", "pc-close", "✕");
    if(closeBtn){
      closeBtn.type = "button";
      _attr(closeBtn, "type", "button");
      _attr(closeBtn, "aria-label", "关闭段评");
      try{
        if(typeof closeBtn.addEventListener === "function"){
          closeBtn.addEventListener("click", function(ev){
            if(ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
            closePanel();
          });
        }
      }catch(e){}
      try{
        if(scrim && typeof scrim.addEventListener === "function"){
          scrim.addEventListener("click", function(){ closePanel(); });
        }
      }catch(e){}
    }
    _append(head, title);
    _append(head, closeBtn);
    _append(sheet, head);
    var quote = _make("div", "pc-quote", String(item.quote == null ? "" : item.quote));
    _append(sheet, quote);
    var heatNum = parseInt(item.heat, 10);
    if(!isFinite(heatNum)) heatNum = 0;
    var heat = _make("div", "pc-heat", "热度 " + String(heatNum));
    _append(sheet, heat);
    var list = _make("div", "pc-comments");
    _append(sheet, list);
    var cs = Array.isArray(item.comments) ? item.comments : [];
    for(var i = 0; i < cs.length; i++){
      var c = cs[i];
      if(!c || typeof c !== "object") continue;
      var row = _make("div", "pc-comment");
      var chead = _make("div", "pc-chead");
      _append(chead, _make("span", "pc-author", String(c.name == null || c.name === "" ? "读者" : c.name)));
      var em = _emoji(c.emoji);
      if(em) _append(chead, _make("span", "pc-emoji", em));
      _append(chead, _make("span", "pc-like", "👍 " + String(Number(c.likes) || 0)));
      _append(chead, _make("span", "pc-down", "👎 " + String(Number(c.downvotes) || 0)));
      _append(row, chead);
      _append(row, _make("div", "pc-text", String(c.text == null ? "" : c.text)));
      var rs = Array.isArray(c.replies) ? c.replies : [];
      if(rs.length){
        var fold = _make("details", "pc-reply-fold");
        if(fold){
          try{ fold.open = true; }catch(e){}
          _attr(fold, "open", "open");
        }
        var sum = _make("summary", "pc-reply-sum", "回复 " + String(rs.length) + " 条");
        _append(fold, sum);
        var rwrap = _make("div", "pc-replies");
        for(var r = 0; r < rs.length; r++){
          var rp = rs[r];
          if(!rp || typeof rp !== "object") continue;
          var rrow = _make("div", "pc-reply");
          _append(rrow, _make("span", "pc-author", String(rp.name == null || rp.name === "" ? "读者" : rp.name)));
          _append(rrow, _make("div", "pc-text", String(rp.text == null ? "" : rp.text)));
          _append(rrow, _make("span", "pc-like", "👍 " + String(Number(rp.likes) || 0)));
          _append(rwrap, rrow);
        }
        _append(fold, rwrap);
        _append(row, fold);
      }
      _append(list, row);
    }
    var body = d.body || d.documentElement;
    if(body && typeof body.appendChild === "function"){
      body.appendChild(panel);
    }else{
      return null;
    }
    currentPanel = panel;
    currentItem = item;
    try{ panel.__pcItem = item; }catch(e){}
    _fitPanel(panel);
    return panel;
  }

  function decorate(el, m){
    if(!el || !m) return 0;
    var pc = m.pcomments;
    if(!pc || !Array.isArray(pc.items) || !pc.items.length) return 0;
    var cfg = _cfg();
    if(!_isOn(cfg)) return 0;
    var d = _doc();
    if(!d) return 0;
    _ensureListeners();
    _cleanupMarkers(el);
    _syncBodyClasses(cfg);
    try{ el.__pcMsg = m; }catch(e){}
    var items = pc.items;
    var anchored = null;
    var PC = _api();
    if(PC && typeof PC.anchor === "function"){
      try{ anchored = PC.anchor(items, m.content); }catch(e){ anchored = null; }
    }
    if(!anchored || !Array.isArray(anchored.items)){
      anchored = { items: [] };
      for(var a = 0; a < items.length; a++){
        var ai = items[a];
        var copy = (ai && typeof ai === "object") ? ai : {};
        anchored.items.push({ ok: !!(ai && typeof ai.quote === "string" && ai.quote), quote: copy.quote, occurrence: copy.occurrence });
      }
    }
    var inserted = 0;
    for(var i = 0; i < anchored.items.length; i++){
      var it = anchored.items[i];
      if(!it || !it.ok) continue;
      var raw = items[i] || it;
      try{
        if(_insertMarker(el, raw, i, cfg)) inserted++;
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }
    return inserted;
  }

  function refreshAll(){
    var d = _doc();
    if(!d) return;
    var cfg = _cfg();
    _syncBodyClasses(cfg);
    var log = null;
    try{ log = (typeof d.getElementById === "function") ? d.getElementById("chatlog") : null; }catch(e){ log = null; }
    var scope = (log && typeof log.querySelectorAll === "function") ? log :
      ((typeof d.querySelectorAll === "function") ? d : null);
    if(!scope) return;
    var els;
    try{ els = scope.querySelectorAll("[data-pc-idx]"); }catch(e){ els = []; }
    for(var i = 0; i < els.length; i++){
      var el = els[i];
      if(!el) continue;
      if(!_isOn(cfg)){ _cleanupMarkers(el); continue; }
      var m = null;
      if(el.__pcMsg) m = el.__pcMsg;
      if(!m){
        var attr = (typeof el.getAttribute === "function") ? el.getAttribute("data-pc-idx") : null;
        var idx = parseInt(attr, 10);
        try{
          if(isFinite(idx) && typeof getHistSafe === "function" && typeof chatHistKey === "function")
            m = getHistSafe(chatHistKey())[idx];
        }catch(e){ m = null; }
      }
      if(m) decorate(el, m);
      else _cleanupMarkers(el);
    }
  }

  var api = {
    decorate: decorate,
    openPanel: openPanel,
    closePanel: closePanel,
    refreshAll: refreshAll,
    syncBodyClasses: _syncBodyClasses,
    countComments: _countComments
  };
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(root) root.RP_PCOMMENTS_UI = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this));
