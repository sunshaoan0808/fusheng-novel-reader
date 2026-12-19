/* 浮生 · app 分段 35：自有轻量视觉小说剧场「🎬 轻量剧场」原型（2026-12-19 新增，非迁移）
 * 自挂载右下角入口按钮；仅当入口不存在才创建。打开固定舞台 overlay：立绘占位、角色名、
 * 对话气泡、2–4 选项、下一步/重试/表情/示例/关闭，以及「粘贴 JSON 试玩」。
 * 全部模型文本只用 textContent 渲染，不解析 HTML/样式/脚本；默认不自动运行模型。
 * 真实调用复用现有小助手模型配置链（LLM/RP_LLM/getCfg 的 assist 角色）与 RP_NET.complete，
 * 不新增 API key / 网络域名。关闭时清理 document 键盘监听与状态计时器，并忽略迟到回调。 */
(function(){
  "use strict";

  var ROOT = (typeof globalThis !== "undefined") ? globalThis
    : (typeof window !== "undefined" ? window : this);
  var OVERLAY_ID = "tlOverlay";
  var ENTRY_ID = "tlEntryBtn";
  var EXPR_META = {
    calm: {emoji: "🙂", label: "平静", cls: "tl-expr-calm"},
    happy: {emoji: "😊", label: "开心", cls: "tl-expr-happy"},
    angry: {emoji: "😠", label: "生气", cls: "tl-expr-angry"},
    sad: {emoji: "😢", label: "难过", cls: "tl-expr-sad"},
    shy: {emoji: "😳", label: "害羞", cls: "tl-expr-shy"},
    surprised: {emoji: "😲", label: "惊讶", cls: "tl-expr-surprised"}
  };
  var EXPR_ORDER = ["calm", "happy", "angry", "sad", "shy", "surprised"];

  var CUR = null;

  function _doc(){
    try{ return (typeof document !== "undefined" && document) ? document : null; }catch(e){ return null; }
  }
  function _api(){
    try{
      if(typeof RP_THEATER_LIGHT !== "undefined" && RP_THEATER_LIGHT) return RP_THEATER_LIGHT;
      if(ROOT && ROOT.RP_THEATER_LIGHT) return ROOT.RP_THEATER_LIGHT;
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
    var b = _el("button", cls || "tl-btn", label);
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

  function _placeholderState(){
    var api = _api();
    if(api && typeof api.initialStage === "function"){
      return api.initialStage({
        scene: "轻量剧场 · 原型",
        sprite: "旁白",
        expression: "calm",
        text: "这是独立小剧场原型，不影响正史。点「下一步」调用现有小助手模型生成开场，或粘贴舞台 JSON / 点「示例」试玩。",
        choices: []
      });
    }
    return {
      step: 0,
      history: [],
      current: {
        scene: "轻量剧场 · 原型",
        sprite: "旁白",
        expression: "calm",
        text: "剧场模块尚未加载。",
        choices: []
      },
      closed: false
    };
  }

  /* ---------- 现有模型调用链（只读取，不写入 key / 不存 key 到 DOM） ---------- */
  function resolveCfg(){
    function pick(c){
      if(!c || typeof c !== "object") return null;
      var base = _trim(c.base);
      var key = _trim(c.key);
      var model = _trim(c.model);
      if(!base || !key || !model) return null;
      return {base: base, key: key, model: model};
    }
    try{
      if(typeof theaterResolveCfg === "function"){
        var g = pick(theaterResolveCfg());
        if(g) return g;
      }
    }catch(e){}
    try{
      if(typeof RP_LLM !== "undefined" && RP_LLM && typeof RP_LLM.resolve === "function"){
        var r = pick(RP_LLM.resolve("assist"));
        if(r) return r;
      }
    }catch(e){}
    try{
      if(typeof LLM !== "undefined" && LLM && typeof LLM.resolve === "function"){
        var l = pick(LLM.resolve("assist"));
        if(l) return l;
      }
    }catch(e){}
    try{
      if(typeof RP_LLM !== "undefined" && RP_LLM && typeof RP_LLM.config === "function"){
        var rc = pick(RP_LLM.config());
        if(rc) return rc;
      }
    }catch(e){}
    try{
      if(typeof LLM !== "undefined" && LLM && typeof LLM.config === "function"){
        var lc = pick(LLM.config());
        if(lc) return lc;
      }
    }catch(e){}
    try{
      if(typeof getCfg === "function"){
        var gc = pick(getCfg());
        if(gc) return gc;
      }
    }catch(e){}
    return null;
  }
  function _net(){
    try{
      if(typeof RP_NET !== "undefined" && RP_NET && typeof RP_NET.complete === "function") return RP_NET;
    }catch(e){}
    try{
      if(ROOT && ROOT.RP_NET && typeof ROOT.RP_NET.complete === "function") return ROOT.RP_NET;
    }catch(e){}
    return null;
  }
  function _card(){
    try{
      if(typeof CHAT !== "undefined" && CHAT && typeof RP !== "undefined" && RP &&
         typeof RP.findCard === "function"){
        var c = RP.findCard(CHAT.runId, CHAT.name);
        if(c) return c;
      }
    }catch(e){}
    return null;
  }

  function setStatus(msg, ttl){
    var c = CUR;
    if(!c) return;
    if(c.timer){
      try{ clearTimeout(c.timer); }catch(e){}
      c.timer = null;
    }
    if(c.statusEl) c.statusEl.textContent = String(msg == null ? "" : msg);
    if(ttl && typeof setTimeout === "function"){
      var id = setTimeout(function(){
        if(CUR && CUR.timer === id){
          CUR.timer = null;
          if(CUR.statusEl) CUR.statusEl.textContent = "";
        }
      }, ttl);
      c.timer = id;
    }
  }

  function render(){
    var c = CUR;
    if(!c) return;
    var api = _api();
    var st = c.state || {};
    var cur = (st && typeof st.current === "object" && st.current) ? st.current : {};
    var expr = String(cur.expression || "calm");
    var meta = EXPR_META[expr] || EXPR_META.calm;
    var exprCls = meta.cls;

    if(c.sceneEl) c.sceneEl.textContent = "场景：" + String(cur.scene || "小剧场");
    if(c.spriteBox) c.spriteBox.className = "tl-sprite " + exprCls;
    if(c.emojiEl) c.emojiEl.textContent = meta.emoji;
    if(c.nameEl) c.nameEl.textContent = String(cur.sprite || "旁白");
    if(c.exprEl) c.exprEl.textContent = "原型表情·" + meta.label;
    if(c.bubbleEl) c.bubbleEl.textContent = String(cur.text || "");

    var box = c.choicesEl;
    if(box){
      _clear(box);
      var choices = Array.isArray(cur.choices) ? cur.choices : [];
      for(var i = 0; i < choices.length; i++){
        (function(choice){
          if(!choice || typeof choice !== "object") return;
          var id = choice.id == null ? "" : String(choice.id);
          var label = choice.text == null ? "" : String(choice.text);
          var b = _btn(label, "tl-choice");
          _setAttr(b, "aria-label", "选项：" + label);
          _attach(b, "click", function(){ onChoice(id); });
          box.appendChild(b);
        })(choices[i]);
      }
      if(!choices.length){
        box.appendChild(_el("div", "tl-choice-empty", "（本幕无选项）"));
      }
    }

    if(c.metaEl){
      var step = st && typeof st.step === "number" ? st.step : 0;
      var hist = st && Array.isArray(st.history) ? st.history.length : 0;
      c.metaEl.textContent = "第 " + step + " 步 · 历史 " + hist + " 条 · " +
        (st && st.closed ? "已关闭" : "进行中") + (c.busy ? " · 生成中…" : "");
    }
  }

  function onExprCycle(){
    var c = CUR;
    if(!c) return;
    var api = _api();
    if(!api || typeof api.reduceStage !== "function") return;
    var curExpr = c.state && c.state.current ? String(c.state.current.expression || "calm") : "calm";
    var idx = EXPR_ORDER.indexOf(curExpr);
    var nextExpr = EXPR_ORDER[(idx + 1) % EXPR_ORDER.length];
    var next = api.reduceStage(c.state, {type: "setExpression", expression: nextExpr});
    if(next === c.state) return;
    c.state = next;
    render();
    setStatus("表情已切换：" + ((EXPR_META[nextExpr] || EXPR_META.calm).label), 2500);
  }

  function onDemo(){
    var c = CUR;
    if(!c) return;
    var api = _api();
    if(!api || typeof api.demoStage !== "function") return;
    var st = api.demoStage();
    if(!st) return;
    c.state = st;
    c.lastReq = null;
    c.busy = false;
    render();
    setStatus("已载入本地示例舞台（无需模型）", 3000);
  }

  function onPaste(){
    var c = CUR;
    if(!c) return;
    var api = _api();
    if(!api || typeof api.parseStageReply !== "function"){
      setStatus("剧场模块未加载", 3000);
      return;
    }
    var raw = c.pasteEl && typeof c.pasteEl.value === "string" ? c.pasteEl.value : "";
    var stage = api.parseStageReply(raw);
    if(!stage){
      setStatus("JSON 不合法：只接受受控舞台对象（scene/sprite/expression/text/choices）", 3500);
      return;
    }
    var st = api.initialStage ? api.initialStage(stage) : null;
    if(!st){
      setStatus("JSON 不合法：舞台对象无法归一化", 3500);
      return;
    }
    c.state = st;
    c.lastReq = null;
    c.busy = false;
    render();
    setStatus("已载入粘贴的舞台 JSON", 3000);
  }

  function generate(req){
    var c = CUR;
    if(!c || c.busy) return;
    var api = _api();
    var net = _net();
    var cfg = resolveCfg();
    if(!api || typeof api.buildStageMessages !== "function"){
      setStatus("剧场模块未加载", 3000);
      return;
    }
    if(!net || !cfg){
      var noCfgMsg = "未配置小助手模型：可点「示例」或粘贴 JSON 试玩";
      if(c && c.lastReq) c.lastReq = null;
      setStatus(noCfgMsg, 3500);
      return;
    }
    var r = (req && typeof req === "object") ? req : {};
    c.lastReq = r;
    var user = r.choiceText ? "" : _trim(r.user);
    var msgs = api.buildStageMessages(_card(), c.state, {
      user: user || (r.choiceText ? "" : "请生成下一幕。"),
      choiceText: r.choiceText ? String(r.choiceText) : ""
    });
    c.busy = true;
    var seq = ++c.seq;
    setStatus("正在调用现有小助手模型生成舞台 JSON…");
    render();
    var ret;
    try{
      ret = net.complete(
        {base: cfg.base, key: cfg.key, model: cfg.model},
        msgs,
        0.8,
        null,
        {maxTokens: 900}
      );
    }catch(e){
      if(CUR === c && c.seq === seq){
        c.busy = false;
        render();
        setStatus("生成失败：" + ((e && e.message) || "调用异常"), 4000);
      }
      return;
    }
    Promise.resolve(ret).then(function(reply){
      if(!CUR || CUR !== c || c.seq !== seq) return;
      c.busy = false;
      var stage = api.parseStageReply(reply);
      if(!stage){
        render();
        setStatus("模型回复不是合法舞台 JSON，已保留当前幕", 4000);
        return;
      }
      var next = api.reduceStage(c.state, {type: "advance", stage: stage});
      if(next !== c.state) c.state = next;
      render();
      setStatus("已生成新一幕", 3000);
    }, function(err){
      if(!CUR || CUR !== c || c.seq !== seq) return;
      c.busy = false;
      render();
      setStatus("生成失败：" + ((err && err.message) || "网络错误"), 4000);
    });
  }

  function onAdvance(){
    var c = CUR;
    if(!c || c.busy) return;
    var user = c.promptEl && typeof c.promptEl.value === "string" ? _trim(c.promptEl.value) : "";
    var net = _net();
    var cfg = resolveCfg();
    if(net && cfg){
      generate({user: user});
      return;
    }
    var api = _api();
    if(api && typeof api.reduceStage === "function"){
      var next = api.reduceStage(c.state, {type: "advance"});
      if(next !== c.state) c.state = next;
    }
    render();
    setStatus("原型：未配置小助手模型；可点「示例」或粘贴 JSON 试玩", 3500);
  }

  function onRetry(){
    var c = CUR;
    if(!c || c.busy) return;
    var net = _net();
    var cfg = resolveCfg();
    if(!net || !cfg){
      setStatus("还没有可重试的模型请求；可点「示例」或粘贴 JSON 试玩", 3500);
      return;
    }
    var req = c.lastReq && typeof c.lastReq === "object" ? c.lastReq : null;
    if(!req){
      var user = c.promptEl && typeof c.promptEl.value === "string" ? _trim(c.promptEl.value) : "";
      req = {user: user || "请重新生成当前这一幕"};
    }
    generate(req);
  }

  function onChoice(id){
    var c = CUR;
    if(!c || c.busy) return;
    var api = _api();
    if(!api || typeof api.reduceStage !== "function") return;
    var cur = c.state && c.state.current ? c.state.current : {};
    var choices = Array.isArray(cur.choices) ? cur.choices : [];
    var chosen = null;
    for(var i = 0; i < choices.length; i++){
      if(choices[i] && String(choices[i].id) === String(id)){ chosen = choices[i]; break; }
    }
    if(!chosen) return;
    var text = String(chosen.text || "");
    var next = api.reduceStage(c.state, {type: "choice", id: String(id)});
    if(next === c.state) return;
    c.state = next;
    render();
    setStatus("已选择：" + text, 3000);
    var net = _net();
    var cfg = resolveCfg();
    if(net && cfg){
      generate({choiceText: text, user: "玩家选择：" + text});
    }
  }

  function close(){
    if(!CUR) return;
    var c = CUR;
    CUR = null;
    try{ c.seq = (c.seq || 0) + 1; }catch(e){}
    try{ if(c.timer) clearTimeout(c.timer); }catch(e){}
    try{
      if(c.doc && c.keyHandler && typeof c.doc.removeEventListener === "function"){
        c.doc.removeEventListener("keydown", c.keyHandler);
      }
    }catch(e){}
    try{
      if(c.overlay && c.overlay.parentNode && typeof c.overlay.parentNode.removeChild === "function"){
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
    var api = _api();
    var o = (opts && typeof opts === "object") ? opts : {};
    var state = null;
    if(o.state && typeof o.state === "object" && o.state.current) state = o.state;
    else if(o.stage && api && typeof api.initialStage === "function") state = api.initialStage(o.stage);
    if(!state) state = _placeholderState();

    var overlay = _el("div", "tl-overlay");
    overlay.id = OVERLAY_ID;
    _setAttr(overlay, "role", "dialog");
    _setAttr(overlay, "aria-modal", "true");
    _setAttr(overlay, "aria-label", "轻量视觉小说剧场原型");
    var box = _el("div", "tl-box");
    overlay.appendChild(box);

    var head = _el("div", "tl-head");
    head.appendChild(_el("span", "tl-title", "🎬 轻量剧场 · 原型"));
    head.appendChild(_el("span", "tl-badge", "独立小剧场 · 不影响正史"));
    var closeBtn = _btn("✕", "tl-btn tl-close");
    _setAttr(closeBtn, "aria-label", "关闭轻量剧场");
    _attach(closeBtn, "click", function(){ close(); });
    head.appendChild(closeBtn);
    box.appendChild(head);

    var stage = _el("div", "tl-stage");
    var sceneEl = _el("div", "tl-scene", "场景：小剧场");
    stage.appendChild(sceneEl);
    var spriteBox = _el("div", "tl-sprite tl-expr-calm");
    var emojiEl = _el("div", "tl-avatar", "🙂");
    var nameEl = _el("div", "tl-spr-name", "旁白");
    var exprEl = _el("div", "tl-expr-label", "原型表情·平静");
    spriteBox.appendChild(emojiEl);
    spriteBox.appendChild(nameEl);
    spriteBox.appendChild(exprEl);
    stage.appendChild(spriteBox);
    var dialogue = _el("div", "tl-dialogue");
    var bubbleEl = _el("div", "tl-bubble", "");
    dialogue.appendChild(bubbleEl);
    stage.appendChild(dialogue);
    box.appendChild(stage);

    var choicesEl = _el("div", "tl-choices");
    box.appendChild(choicesEl);
    var metaEl = _el("div", "tl-meta", "");
    box.appendChild(metaEl);

    var actions = _el("div", "tl-actions");
    var nextBtn = _btn("下一步", "tl-btn tl-action");
    var retryBtn = _btn("重试", "tl-btn tl-action");
    var exprBtn = _btn("切换表情", "tl-btn tl-action");
    var demoBtn = _btn("示例", "tl-btn tl-action");
    var close2 = _btn("关闭", "tl-btn tl-action");
    actions.appendChild(nextBtn);
    actions.appendChild(retryBtn);
    actions.appendChild(exprBtn);
    actions.appendChild(demoBtn);
    actions.appendChild(close2);
    box.appendChild(actions);

    var pasteRow = _el("div", "tl-paste");
    var pasteEl = _el("textarea", "tl-paste-input", "");
    _setAttr(pasteEl, "placeholder", "粘贴舞台 JSON，例如 {\"text\":\"你好\",\"choices\":[]}");
    _setAttr(pasteEl, "rows", "2");
    pasteEl.value = "";
    pasteRow.appendChild(pasteEl);
    var pasteBtn = _btn("试玩 JSON", "tl-btn tl-paste-btn");
    pasteRow.appendChild(pasteBtn);
    box.appendChild(pasteRow);

    var promptEl = _el("input", "tl-prompt-input", "");
    promptEl.type = "text";
    _setAttr(promptEl, "placeholder", "想看什么（可选）");
    promptEl.value = "";
    box.appendChild(promptEl);

    var statusEl = _el("div", "tl-status", "");
    _setAttr(statusEl, "aria-live", "polite");
    box.appendChild(statusEl);

    var ctx = {
      state: state,
      doc: d,
      overlay: overlay,
      seq: 0,
      busy: false,
      timer: null,
      lastReq: null,
      sceneEl: sceneEl,
      spriteBox: spriteBox,
      emojiEl: emojiEl,
      nameEl: nameEl,
      exprEl: exprEl,
      bubbleEl: bubbleEl,
      choicesEl: choicesEl,
      metaEl: metaEl,
      pasteEl: pasteEl,
      promptEl: promptEl,
      statusEl: statusEl
    };
    ctx.keyHandler = function(ev){
      if(!ev) return;
      if(ev.key === "Escape" || ev.key === "Esc" || ev.keyCode === 27) close();
    };
    _attach(nextBtn, "click", onAdvance);
    _attach(retryBtn, "click", onRetry);
    _attach(exprBtn, "click", onExprCycle);
    _attach(demoBtn, "click", onDemo);
    _attach(close2, "click", function(){ close(); });
    _attach(pasteBtn, "click", onPaste);
    _attach(overlay, "click", function(ev){
      if(ev && ev.target === overlay) close();
    });
    try{
      if(typeof d.addEventListener === "function") d.addEventListener("keydown", ctx.keyHandler);
    }catch(e){}

    var host = d.body || d.documentElement;
    if(host && typeof host.appendChild === "function") host.appendChild(overlay);
    CUR = ctx;
    render();
    setStatus("原型：默认不自动调用模型；点「下一步」生成，或粘贴 JSON / 点「示例」试玩");
    return overlay;
  }

  function mountEntry(){
    var d = _doc();
    if(!d || typeof d.createElement !== "function") return null;
    try{
      if(typeof d.getElementById === "function"){
        var old = d.getElementById(ENTRY_ID);
        if(old) return old;
      }
    }catch(e){}
    var btn = _btn("🎬 轻量剧场", "tl-entry");
    btn.id = ENTRY_ID;
    _setAttr(btn, "title", "轻量视觉小说剧场（原型）");
    _attach(btn, "click", function(){ open(); });
    var host = d.body || d.documentElement;
    if(host && typeof host.appendChild === "function") host.appendChild(btn);
    return btn;
  }

  function boot(){
    try{ mountEntry(); }catch(e){
      try{ console.warn("[fusheng]", (e && e.message) || e); }catch(_){}
    }
  }

  var ui = {
    open: open,
    close: close,
    mount: mountEntry,
    isOpen: function(){ return !!CUR; },
    getState: function(){ return CUR ? CUR.state : null; }
  };
  try{
    if(typeof globalThis !== "undefined") globalThis.TheaterLightUI = ui;
    if(typeof window !== "undefined" && window) window.TheaterLightUI = ui;
    if(ROOT && ROOT !== globalThis) ROOT.TheaterLightUI = ui;
  }catch(e){}
  if(typeof module !== "undefined" && module.exports) module.exports = ui;

  if(typeof document !== "undefined" && document){
    if(document.readyState === "loading" && typeof document.addEventListener === "function"){
      document.addEventListener("DOMContentLoaded", boot);
    }else{
      boot();
    }
  }
})();
