/* 浮生 · app 分段 36：小手机彩蛋原型「📱 小手机」（2026-12-31 新增，非迁移）
 * 仅做独立 overlay 原型：语音气泡 / 转账气泡 / 心声气泡。
 * 入口自注入现有浮生小助手工具条 .asst_tools（找不到就等待/静默不报错，不做全局悬浮按钮）；
 * 默认不自动打开、不自动改写聊天历史、不调用模型、不联网；不新增依赖。
 * 所有数据与动态文本只用 textContent / DOM API 渲染，无 innerHTML、无 inline onclick、无模板插值。 */
(function(){
  "use strict";

  var ROOT = (typeof globalThis !== "undefined") ? globalThis
    : (typeof window !== "undefined" ? window : this);
  var OVERLAY_ID = "spOverlay";
  var ENTRY_ID = "spEntryBtn";
  var STYLE_ID = "spStyle";
  var CUR = null;
  var MO = null;
  /* 聊天回复隐藏块接线：仅保存在当前页面内存 / 当前消息 UI 侧，不写历史、不落本地存储。 */
  var LATEST = null;
  var RENDER_DEPTH = 0;
  var LAST_HIST_KEY = "";

  var CSS = [
    ".sp-overlay{position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(8,7,6,.62);box-sizing:border-box}",
    ".sp-phone{width:min(360px,100%);max-height:86vh;overflow:auto;border-radius:24px;padding:14px 14px 12px;box-sizing:border-box;",
    "background:var(--card,#221f1b);color:var(--fg,#efe7d8);border:1px solid var(--line,rgba(200,169,106,.32));",
    "box-shadow:0 18px 48px rgba(0,0,0,.46);font-family:inherit}",
    ".sp-head{display:flex;align-items:center;gap:8px;padding-bottom:10px;border-bottom:1px solid var(--line,rgba(200,169,106,.24))}",
    ".sp-title{font-size:14px;font-weight:700;letter-spacing:.04em;flex:1 1 auto}",
    ".sp-badge{font-size:10px;opacity:.68;border:1px solid var(--line,rgba(200,169,106,.32));border-radius:999px;padding:2px 7px;white-space:nowrap}",
    ".sp-close{border:0;background:transparent;color:inherit;font-size:16px;line-height:1;padding:4px 6px;border-radius:8px;cursor:pointer}",
    ".sp-sub{font-size:11px;opacity:.68;margin:8px 0 10px;line-height:1.5}",
    ".sp-bubbles{display:flex;flex-direction:column;gap:9px;min-height:68px;margin:6px 0 10px}",
    ".sp-empty{font-size:12px;opacity:.62;text-align:center;padding:18px 8px;border:1px dashed var(--line,rgba(200,169,106,.32));border-radius:12px}",
    ".sp-bubble{border-radius:16px;padding:9px 11px;font-size:13px;line-height:1.55;max-width:92%;box-sizing:border-box}",
    ".sp-voice{background:rgba(200,169,106,.12);border:1px solid var(--gold,rgba(200,169,106,.46));border-top-left-radius:5px}",
    ".sp-transfer{background:rgba(255,176,84,.12);border:1px solid rgba(255,176,84,.5);align-self:flex-end;border-top-right-radius:5px}",
    ".sp-inner{background:rgba(150,140,190,.12);border:1px dashed rgba(170,158,214,.62);border-radius:14px;font-style:italic;align-self:center}",
    ".sp-bubble-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;opacity:.8;margin-bottom:4px}",
    ".sp-from{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    ".sp-duration{font-variant-numeric:tabular-nums;white-space:nowrap}",
    ".sp-voice-line{display:flex;align-items:center;gap:8px;margin:2px 0 4px;opacity:.9}",
    ".sp-play{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;",
    "background:var(--gold,#c8a96a);color:#1d1a16;font-size:10px;flex:0 0 auto}",
    ".sp-wave{letter-spacing:2px;font-size:12px;opacity:.82}",
    ".sp-text{white-space:pre-wrap;overflow-wrap:anywhere}",
    ".sp-transcript{font-size:11px;opacity:.7;margin-top:3px;white-space:pre-wrap;overflow-wrap:anywhere}",
    ".sp-amount{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums;margin:2px 0}",
    ".sp-note{font-size:11px;opacity:.78;overflow-wrap:anywhere}",
    ".sp-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}",
    ".sp-btn{border:1px solid var(--line,rgba(200,169,106,.4));background:rgba(255,255,255,.03);color:inherit;",
    "border-radius:10px;padding:6px 10px;font-size:12px;cursor:pointer}",
    ".sp-paste-input{width:100%;box-sizing:border-box;min-height:64px;resize:vertical;border-radius:10px;padding:8px;",
    "border:1px solid var(--line,rgba(200,169,106,.32));background:rgba(0,0,0,.18);color:inherit;font-size:12px;line-height:1.45}",
    ".sp-status{font-size:11px;opacity:.78;min-height:16px;margin-top:8px;line-height:1.45;overflow-wrap:anywhere}"
  ].join("");

  function _doc(){
    try{ return (typeof document !== "undefined" && document) ? document : null; }catch(e){ return null; }
  }
  function _win(){
    try{
      if(typeof window !== "undefined" && window) return window;
      if(ROOT) return ROOT;
    }catch(e){}
    return null;
  }
  function _api(){
    try{
      if(typeof RP_SMALLPHONE !== "undefined" && RP_SMALLPHONE) return RP_SMALLPHONE;
      if(ROOT && ROOT.RP_SMALLPHONE) return ROOT.RP_SMALLPHONE;
      var w = _win();
      if(w && w.RP_SMALLPHONE) return w.RP_SMALLPHONE;
    }catch(e){}
    return null;
  }
  function _el(tag, cls, text){
    var d = _doc();
    var el = d.createElement(tag);
    if(cls) el.className = cls;
    if(text != null) el.textContent = String(text);
    return el;
  }
  function _btn(label, cls){
    var b = _el("button", cls || "sp-btn", label);
    b.type = "button";
    return b;
  }
  function _clear(el){
    if(!el) return;
    while(el.firstChild) el.removeChild(el.firstChild);
  }
  function _attach(el, type, fn){
    if(el && typeof el.addEventListener === "function") el.addEventListener(type, fn);
  }
  function _setAttr(el, k, v){
    if(el && typeof el.setAttribute === "function"){
      try{ el.setAttribute(k, String(v)); }catch(e){}
    }
  }
  function _trim(v){ return v == null ? "" : String(v).trim(); }

  function _cloneItems(items){
    var out = [];
    if(!Array.isArray(items)) return out;
    for(var i = 0; i < items.length; i++){
      var it = items[i];
      if(!it || typeof it !== "object") continue;
      var c = {};
      for(var k in it){
        if(Object.prototype.hasOwnProperty.call(it, k)) c[k] = it[k];
      }
      out.push(c);
    }
    return out;
  }
  function _cloneModel(model){
    if(!model || !Array.isArray(model.items)) return null;
    return {version: 1, items: _cloneItems(model.items)};
  }
  function _histKey(){
    try{
      var w = _win();
      var fn = (typeof chatHistKey === "function") ? chatHistKey
        : (w && typeof w.chatHistKey === "function" ? w.chatHistKey : null);
      if(fn) return String(fn() || "");
    }catch(e){}
    return "";
  }
  function _publishLatest(){
    var m = LATEST ? _cloneModel(LATEST.model) : null;
    try{
      if(typeof globalThis !== "undefined") globalThis.__fsSmallphoneLatest = m;
      var w = _win();
      if(w && w !== ROOT) w.__fsSmallphoneLatest = m;
      if(ROOT) ROOT.__fsSmallphoneLatest = m;
    }catch(e){}
  }
  function _setLatest(model, chatKey){
    if(!model || !Array.isArray(model.items) || !model.items.length){
      LATEST = null;
    }else{
      LATEST = {model: _cloneModel(model), chatKey: chatKey || ""};
    }
    _publishLatest();
  }
  function _noteHistKey(){
    var key = _histKey();
    if(!key) return "";
    if(LAST_HIST_KEY && LAST_HIST_KEY !== key && LATEST){
      LATEST = null;
      _publishLatest();
    }
    LAST_HIST_KEY = key;
    return key;
  }
  function _latestModel(){
    return LATEST ? _cloneModel(LATEST.model) : null;
  }

  /* 解析并剥离一条聊天文本里的 <fsphone-data> 隐藏块。
   * 只认完整闭合且 RP_SMALLPHONE.parse 合法的块；坏 JSON/未闭合/无块都原样返回文本，不抛。 */
  function stripChatText(raw){
    var base = {text: raw, changed: false, items: [], model: null};
    if(typeof raw !== "string") return base;
    if(raw.indexOf("fsphone-data") < 0) return base;
    var api = _api();
    if(!api || typeof api.parse !== "function" || typeof api.strip !== "function") return base;
    var parsed = null, stripped = null;
    try{ parsed = api.parse(raw); }catch(e){ parsed = null; }
    if(!parsed || !parsed.ok || !parsed.data || !Array.isArray(parsed.data.items)) return base;
    try{ stripped = api.strip(raw); }catch(e){ stripped = null; }
    if(!stripped || typeof stripped.text !== "string") return base;
    var items = _cloneItems(parsed.data.items);
    base.text = stripped.text;
    base.changed = stripped.text !== raw;
    base.items = items;
    base.model = {version: 1, items: _cloneItems(items)};
    return base;
  }
  function _ingestResult(r){
    if(!r || !r.model) return;
    var key = _noteHistKey();
    if(r.model.items.length > 0){
      _setLatest(r.model, key);
    }else if(r.changed && LATEST){
      _setLatest(null, key);
    }
  }
  /* 供聊天显示层/测试调用：解析文本、更新当前聊天 UI 侧最新合法 items，返回剥离结果。 */
  function ingestChatText(raw){
    var r = stripChatText(raw);
    if(r.model) _ingestResult(r);
    return r;
  }
  function getLatest(){
    return _latestModel();
  }
  function clearLatest(){
    _setLatest(null, _histKey());
  }

  /* 聊天显示层钩子（app_prefs / app_picker 已在 index 中先于本段加载）：
   * - 包住 renderChat 记录“正在渲染聊天”，避免书架摘要等非聊天路径误更新 latest；
   * - 包住 stripAssistantBody，让聊天正文在进入显示前剥离合法隐藏块并记录 items；
   * - 包住流式/打字机增量渲染，流式阶段同样不裸露合法隐藏块。 */
  function _installChatHooks(){
    var w = _win();
    if(!w) return false;
    var installed = false;
    try{
      if(typeof w.renderChat === "function" && !w.renderChat.__spHooked){
        var origRender = w.renderChat;
        var wrappedRender = function(){
          RENDER_DEPTH++;
          try{ return origRender.apply(this, arguments); }
          finally{ RENDER_DEPTH--; }
        };
        wrappedRender.__spHooked = true;
        w.renderChat = wrappedRender;
        if(ROOT && ROOT !== w) ROOT.renderChat = wrappedRender;
        installed = true;
      }
    }catch(e){}
    try{
      if(typeof w.stripAssistantBody === "function" && !w.stripAssistantBody.__spHooked){
        var origStrip = w.stripAssistantBody;
        var wrappedStrip = function(m, idx, isLast){
          var res = origStrip.apply(this, arguments);
          try{
            if(m && m.role === "assistant" && res && typeof res.body === "string"){
              var r = stripChatText(res.body);
              if(r.model){
                res.body = r.text;
                if(RENDER_DEPTH > 0) _ingestResult(r);
              }
            }
          }catch(e){}
          return res;
        };
        wrappedStrip.__spHooked = true;
        w.stripAssistantBody = wrappedStrip;
        if(ROOT && ROOT !== w) ROOT.stripAssistantBody = wrappedStrip;
        installed = true;
      }
    }catch(e){}
    try{
      if(typeof w.streamRenderIncremental === "function" && !w.streamRenderIncremental.__spHooked){
        var origInc = w.streamRenderIncremental;
        var wrappedInc = function(el, raw){
          var r = stripChatText(raw);
          if(r.model){
            _ingestResult(r);
            return origInc.call(this, el, r.text);
          }
          return origInc.call(this, el, raw);
        };
        wrappedInc.__spHooked = true;
        w.streamRenderIncremental = wrappedInc;
        if(ROOT && ROOT !== w) ROOT.streamRenderIncremental = wrappedInc;
        installed = true;
      }
    }catch(e){}
    try{
      if(typeof w.streamRenderFinalize === "function" && !w.streamRenderFinalize.__spHooked){
        var origFin = w.streamRenderFinalize;
        var wrappedFin = function(el, raw, suffix){
          var r = stripChatText(raw);
          if(r.model){
            _ingestResult(r);
            return origFin.call(this, el, r.text, suffix);
          }
          return origFin.call(this, el, raw, suffix);
        };
        wrappedFin.__spHooked = true;
        w.streamRenderFinalize = wrappedFin;
        if(ROOT && ROOT !== w) ROOT.streamRenderFinalize = wrappedFin;
        installed = true;
      }
    }catch(e){}
    return installed;
  }

  function _ensureStyle(d){
    try{
      if(typeof d.getElementById === "function" && d.getElementById(STYLE_ID)) return;
      var st = d.createElement("style");
      st.id = STYLE_ID;
      st.textContent = CSS;
      var host = d.head || d.body || d.documentElement;
      if(host && typeof host.appendChild === "function") host.appendChild(st);
    }catch(e){}
  }

  function demoModel(){
    return {
      version: 1,
      items: [
        { type: "voice", from: "阿澄", duration: 8, text: "今晚风有点凉，回去记得加件外套。" },
        { type: "transfer", from: "阿澄", amount: 18.5, note: "热饮钱，别省着。" },
        { type: "inner", from: "小禾", text: "明明想多聊两句，却只回了句晚安。" }
      ]
    };
  }

  function _normalizeInput(input){
    var api = _api();
    if(typeof input === "string"){
      var s = _trim(input);
      if(!s) return {ok: false, error: "请先粘贴 <fsphone-data> JSON 或点「示例」"};
      if(api && typeof api.parse === "function" && s.indexOf("<fsphone-data>") >= 0){
        var res = api.parse(s);
        if(res && res.ok && res.data && Array.isArray(res.data.items)){
          return {ok: true, items: res.data.items, model: res.data};
        }
        return {ok: false, error: "粘贴的隐藏块未闭合、JSON 非法或字段校验未通过"};
      }
      if(s.charAt(0) === "{" || s.charAt(0) === "["){
        try{
          var obj = JSON.parse(s);
          if(api && typeof api.normalizeData === "function"){
            var norm = api.normalizeData(obj);
            if(norm) return {ok: true, items: norm.items, model: norm};
          }
        }catch(e){}
      }
      if(!api) return {ok: false, error: "小手机模块尚未加载，无法解析数据"};
      return {ok: false, error: "数据不合法：需要完整闭合的 <fsphone-data> 或合法模型 JSON"};
    }
    if(input && typeof input === "object"){
      var src = input;
      if(!Array.isArray(src) && src.data && typeof src.data === "object") src = src.data;
      if(!Array.isArray(src) && src.model && typeof src.model === "object") src = src.model;
      if(Array.isArray(src)) src = {version: 1, items: src};
      if(api && typeof api.normalizeData === "function"){
        var n2 = api.normalizeData(src);
        if(n2) return {ok: true, items: n2.items, model: n2};
        return {ok: false, error: "模型不合法（字段白名单/必填/上限校验失败）"};
      }
      if(src && Array.isArray(src.items)){
        var list = [];
        for(var i = 0; i < src.items.length; i++){
          var it = src.items[i];
          if(it && typeof it === "object" &&
             (it.type === "voice" || it.type === "transfer" || it.type === "inner")){
            list.push(it);
          }
        }
        return {ok: true, items: list, model: {version: 1, items: list}};
      }
      return {ok: false, error: "模型不合法"};
    }
    return {ok: false, error: "没有可渲染的数据"};
  }

  function _renderBubble(box, item){
    if(!item || typeof item !== "object") return;
    if(item.type === "voice"){
      var vb = _el("div", "sp-bubble sp-voice");
      _setAttr(vb, "data-bubble", "voice");
      var vh = _el("div", "sp-bubble-head");
      vh.appendChild(_el("span", "sp-from", "🎙 " + String(item.from || "未知")));
      var dur = Number(item.duration);
      vh.appendChild(_el("span", "sp-duration", (isFinite(dur) && dur > 0 ? dur : 0) + "″"));
      vb.appendChild(vh);
      var vline = _el("div", "sp-voice-line");
      var play = _el("span", "sp-play", "▶");
      _setAttr(play, "aria-hidden", "true");
      vline.appendChild(play);
      var wave = _el("span", "sp-wave", "▂▄▆▅▃▂");
      _setAttr(wave, "aria-hidden", "true");
      vline.appendChild(wave);
      vb.appendChild(vline);
      var vtext = item.text != null ? item.text : (item.transcript != null ? item.transcript : "");
      vb.appendChild(_el("div", "sp-text", String(vtext)));
      if(item.transcript != null && item.text != null &&
         String(item.transcript) !== String(item.text)){
        vb.appendChild(_el("div", "sp-transcript", "转写：" + String(item.transcript)));
      }
      box.appendChild(vb);
      return;
    }
    if(item.type === "transfer"){
      var tb = _el("div", "sp-bubble sp-transfer");
      _setAttr(tb, "data-bubble", "transfer");
      var th = _el("div", "sp-bubble-head");
      th.appendChild(_el("span", "sp-from", "💸 " + String(item.from || "未知")));
      th.appendChild(_el("span", "sp-duration", "转账"));
      tb.appendChild(th);
      var amt = Number(item.amount);
      tb.appendChild(_el("div", "sp-amount", "¥ " + (isFinite(amt) ? amt.toFixed(2) : "0.00")));
      if(item.note != null && String(item.note) !== ""){
        tb.appendChild(_el("div", "sp-note", String(item.note)));
      }
      box.appendChild(tb);
      return;
    }
    if(item.type === "inner"){
      var ib = _el("div", "sp-bubble sp-inner");
      _setAttr(ib, "data-bubble", "inner");
      var ih = _el("div", "sp-bubble-head");
      ih.appendChild(_el("span", "sp-from", "💭 " + String(item.from || "未知") + " 的心声"));
      ib.appendChild(ih);
      ib.appendChild(_el("div", "sp-text", "「" + String(item.text || "") + "」"));
      box.appendChild(ib);
    }
  }

  function setStatus(ctx, msg){
    var c = ctx || CUR;
    if(c && c.statusEl) c.statusEl.textContent = String(msg == null ? "" : msg);
  }

  function render(input){
    var c = CUR;
    if(!c) return false;
    var checked = _normalizeInput(input);
    if(!checked.ok){
      setStatus(c, checked.error || "数据不合法");
      return false;
    }
    _clear(c.bubblesEl);
    var items = checked.items || [];
    if(!items.length){
      c.bubblesEl.appendChild(_el("div", "sp-empty", "（没有条目）"));
    }else{
      for(var i = 0; i < items.length; i++) _renderBubble(c.bubblesEl, items[i]);
    }
    c.items = items;
    c.model = checked.model || {version: 1, items: items};
    setStatus(c, "已渲染 " + items.length + " 条气泡（本地彩蛋原型，不联网、不改聊天记录）");
    return true;
  }

  function _onPaste(){
    var c = CUR;
    if(!c) return false;
    var raw = (c.pasteEl && typeof c.pasteEl.value === "string") ? c.pasteEl.value : "";
    if(!_trim(raw)){
      setStatus(c, "请先粘贴 <fsphone-data> JSON 或点「示例」");
      return false;
    }
    return render(raw);
  }

  function _onDemo(){
    var c = CUR;
    if(!c) return false;
    var dm = demoModel();
    try{
      c.pasteEl.value = "<!-- <fsphone-data>" + JSON.stringify(dm) + "</fsphone-data> -->";
    }catch(e){}
    var ok = render(dm);
    if(ok) setStatus(c, "已载入本地示例（中性虚构文本；不联网、不改聊天记录）");
    return ok;
  }

  function close(){
    if(!CUR) return;
    var c = CUR;
    CUR = null;
    try{
      if(c.doc && c.keyHandler && typeof c.doc.removeEventListener === "function"){
        c.doc.removeEventListener("keydown", c.keyHandler);
      }
    }catch(e){}
    try{
      if(c.overlay && c.overlay.parentNode &&
         typeof c.overlay.parentNode.removeChild === "function"){
        c.overlay.parentNode.removeChild(c.overlay);
      }else if(c.overlay && typeof c.overlay.remove === "function"){
        c.overlay.remove();
      }
    }catch(e){}
  }

  function open(opts){
    var d = _doc();
    if(!d || typeof d.createElement !== "function") return null;
    try{ close(); }catch(e){}
    _ensureStyle(d);
    var o = (opts && typeof opts === "object") ? opts : {};

    var overlay = _el("div", "sp-overlay");
    overlay.id = OVERLAY_ID;
    _setAttr(overlay, "role", "dialog");
    _setAttr(overlay, "aria-modal", "true");
    _setAttr(overlay, "aria-label", "小手机彩蛋原型");
    var box = _el("div", "sp-phone");
    overlay.appendChild(box);

    var head = _el("div", "sp-head");
    head.appendChild(_el("span", "sp-title", "📱 小手机 · 彩蛋原型"));
    head.appendChild(_el("span", "sp-badge", "独立彩蛋"));
    var closeBtn = _btn("✕", "sp-close");
    _setAttr(closeBtn, "aria-label", "关闭小手机");
    head.appendChild(closeBtn);
    box.appendChild(head);
    box.appendChild(_el("div", "sp-sub", "本地原型：不联网、不调模型、不自动改写聊天记录；所有文本按纯文本渲染。"));

    var bubblesEl = _el("div", "sp-bubbles");
    _setAttr(bubblesEl, "aria-live", "polite");
    box.appendChild(bubblesEl);

    var pasteRow = _el("div", "sp-paste");
    var pasteEl = _el("textarea", "sp-paste-input", "");
    _setAttr(pasteEl, "rows", "3");
    _setAttr(pasteEl, "placeholder", "粘贴 <fsphone-data> 隐藏块或模型 JSON，例如 {\"version\":1,\"items\":[]}");
    pasteEl.value = "";
    pasteRow.appendChild(pasteEl);
    box.appendChild(pasteRow);

    var actions = _el("div", "sp-actions");
    var pasteBtn = _btn("渲染粘贴", "sp-btn sp-render-btn");
    pasteBtn.id = "spRenderBtn";
    var demoBtn = _btn("示例", "sp-btn sp-demo-btn");
    demoBtn.id = "spDemoBtn";
    var close2 = _btn("关闭", "sp-btn sp-close-btn");
    actions.appendChild(pasteBtn);
    actions.appendChild(demoBtn);
    actions.appendChild(close2);
    box.appendChild(actions);

    var statusEl = _el("div", "sp-status", "");
    _setAttr(statusEl, "aria-live", "polite");
    box.appendChild(statusEl);

    var ctx = {
      doc: d,
      overlay: overlay,
      bubblesEl: bubblesEl,
      pasteEl: pasteEl,
      statusEl: statusEl,
      items: [],
      model: null
    };
    ctx.keyHandler = function(ev){
      if(!ev) return;
      if(ev.key === "Escape" || ev.key === "Esc" || ev.keyCode === 27) close();
    };
    _attach(closeBtn, "click", function(){ close(); });
    _attach(close2, "click", function(){ close(); });
    _attach(pasteBtn, "click", function(){ _onPaste(); });
    _attach(demoBtn, "click", function(){ _onDemo(); });
    _attach(overlay, "click", function(ev){
      if(ev && ev.target === overlay) close();
    });
    try{
      if(typeof d.addEventListener === "function") d.addEventListener("keydown", ctx.keyHandler);
    }catch(e){}

    var host = d.body || d.documentElement;
    if(host && typeof host.appendChild === "function") host.appendChild(overlay);
    CUR = ctx;

    if(o.raw != null) render(o.raw);
    else if(o.data != null) render(o.data);
    else if(o.model != null) render(o.model);
    else if(o.items != null) render({version: 1, items: o.items});
    else {
      _noteHistKey();
      var latest = _latestModel();
      if(latest && latest.items.length){
        if(render(latest)){
          setStatus(ctx, "已载入最近聊天回复的 " + latest.items.length + " 条气泡（本地只读，不联网、不改聊天记录）");
        }
      }else{
        setStatus(ctx, "粘贴 <fsphone-data> 合法 JSON 或点「示例」（本地彩蛋原型）");
      }
    }
    return overlay;
  }

  /* ---------- 工具条入口：只注入 .asst_tools，找不到等待，静默不报错 ---------- */
  function ensureEntry(){
    try{
      var d = _doc();
      if(!d) return false;
      var bar = null;
      if(typeof d.querySelector === "function"){
        try{ bar = d.querySelector(".asst_tools"); }catch(e){ bar = null; }
      }
      if(!bar && typeof d.querySelectorAll === "function"){
        try{
          var list = d.querySelectorAll(".asst_tools");
          if(list && list.length) bar = list[0];
        }catch(e){}
      }
      if(!bar) return false;
      if(typeof d.getElementById === "function" && d.getElementById(ENTRY_ID)) return true;
      if(typeof bar.querySelector === "function"){
        try{ if(bar.querySelector("#" + ENTRY_ID)) return true; }catch(e){}
      }
      var btn = _el("button", "asst_tool", "📱 小手机");
      btn.type = "button";
      btn.id = ENTRY_ID;
      _setAttr(btn, "data-smallphone-entry", "1");
      _attach(btn, "click", function(){ open(); });
      if(bar && typeof bar.appendChild === "function"){
        bar.appendChild(btn);
        return true;
      }
    }catch(e){}
    return false;
  }

  function _watchEntry(){
    try{ ensureEntry(); }catch(e){}
    try{
      var d = _doc();
      if(!d) return;
      if(typeof d.addEventListener === "function"){
        d.addEventListener("DOMContentLoaded", function(){ ensureEntry(); _installChatHooks(); });
        d.addEventListener("click", function(){
          try{
            if(typeof setTimeout === "function") setTimeout(function(){ ensureEntry(); }, 0);
            else ensureEntry();
          }catch(e){}
        }, true);
      }
      if(!MO && typeof MutationObserver === "function"){
        var target = d.body || d.documentElement;
        if(target){
          MO = new MutationObserver(function(){ ensureEntry(); });
          if(MO && typeof MO.observe === "function"){
            MO.observe(target, {childList: true, subtree: true});
          }
        }
      }
    }catch(e){}
  }

  var ui = {
    open: open,
    close: close,
    isOpen: function(){ return !!CUR; },
    render: render,
    renderData: render,
    paste: _onPaste,
    demo: _onDemo,
    demoModel: demoModel,
    ensureEntry: ensureEntry,
    stripChatText: stripChatText,
    ingestChatText: ingestChatText,
    ingestChatMessage: ingestChatText,
    getLatest: getLatest,
    getLatestItems: function(){ var m = getLatest(); return m ? m.items : []; },
    clearLatest: clearLatest,
    getItems: function(){ return CUR ? CUR.items.slice() : []; },
    getModel: function(){ return CUR && CUR.model ? CUR.model : null; }
  };
  try{
    if(typeof globalThis !== "undefined") globalThis.SmallPhoneUI = ui;
    var w = _win();
    if(w && w !== ROOT) w.SmallPhoneUI = ui;
    if(ROOT) ROOT.SmallPhoneUI = ui;
    if(typeof globalThis !== "undefined") globalThis.RP_SMALLPHONE_UI = ui;
    if(w && w !== ROOT) w.RP_SMALLPHONE_UI = ui;
    if(ROOT) ROOT.RP_SMALLPHONE_UI = ui;
  }catch(e){}
  if(typeof module !== "undefined" && module.exports) module.exports = ui;
  _publishLatest();
  _installChatHooks();
  _watchEntry();
})();
