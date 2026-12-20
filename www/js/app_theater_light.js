/* 浮生 · app 分段 35：自有轻量视觉小说剧场「🎬 轻量剧场」原型（2026-12-19 新增，非迁移）
 * 入口在小助手工具条（不悬浮在界面）；打开固定舞台 overlay：立绘占位、角色名、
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
  var AUTO_KEY = "nd_theater_light_auto_v1";
  var AUTO_DEFAULT = false; /* 默认不每条回复强弹；用户可在剧场面板里打开 */
  var autoState = _loadAuto();

  function _win(){
    try{
      if(typeof window !== "undefined" && window) return window;
      if(ROOT) return ROOT;
    }catch(e){}
    return null;
  }
  function _storage(){
    try{
      if(typeof localStorage !== "undefined" && localStorage) return localStorage;
      var w = _win();
      return (w && w.localStorage) ? w.localStorage : null;
    }catch(e){}
    return null;
  }
  function _loadAuto(){
    var s = _storage();
    if(!s || typeof s.getItem !== "function") return AUTO_DEFAULT;
    try{
      var v = s.getItem(AUTO_KEY);
      if(v == null || v === "") return AUTO_DEFAULT;
      return v !== "0" && v !== "false";
    }catch(e){ return AUTO_DEFAULT; }
  }
  function _saveAuto(on){
    var s = _storage();
    if(!s || typeof s.setItem !== "function") return;
    try{ s.setItem(AUTO_KEY, on ? "1" : "0"); }catch(e){}
  }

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

  /* 全局轻量派发：只在拿到最终助手正文时由非 theater 场景调用。
   * 不写主线/存档，不调用模型；theater 自己生成期间 busy 时忽略。 */
  function __fsTheaterReply(text, meta){
    try{
      var m = (meta && typeof meta === "object") ? meta : {};
      var t = typeof text === "string" ? text : (text == null ? "" : String(text));
      if(!t.trim()) return false;
      if(ROOT && ROOT.__fsTheaterBusy) return false;
      var w = _win();
      if(!w || typeof w.dispatchEvent !== "function") return false;
      var detail = {
        text: t,
        speaker: m.speaker != null ? String(m.speaker) : "",
        source: m.source != null ? String(m.source) : "",
        card: m.card || null
      };
      var ev;
      if(typeof CustomEvent === "function"){
        ev = new CustomEvent("fs:assistant-reply", {detail: detail});
      }else{
        ev = {type: "fs:assistant-reply", detail: detail};
      }
      w.dispatchEvent(ev);
      return true;
    }catch(e){
      return false;
    }
  }

  function setAuto(on){
    autoState = !!on;
    _saveAuto(autoState);
    if(CUR && CUR.autoEl){
      try{ CUR.autoEl.checked = autoState; }catch(e){}
    }
    if(CUR){
      setStatus(autoState
        ? "已开启：每条助手回复自动弹出轻量剧场"
        : "已关闭：自动弹出已停用（仍可手动打开）");
    }
    return autoState;
  }
  function isAuto(){ return !!autoState; }

  /* 取主线最近几条消息作为轻量剧场续写的连贯上下文；跳过正在转成舞台的这条回复。 */
  function _recentMainContext(skipText){
    try{
      if(typeof getHist !== "function") return "";
      var rid = (typeof CHAT !== "undefined" && CHAT) ? CHAT.runId : "";
      var nm = (typeof CHAT !== "undefined" && CHAT) ? CHAT.name : "";
      if(!rid || !nm || typeof chatKey !== "function") return "";
      var h = getHist(chatKey(rid, nm));
      if(!Array.isArray(h) || !h.length) return "";
      var skip = String(skipText == null ? "" : skipText).replace(/\s+/g, "").slice(0, 40);
      var lines = [];
      for(var i = Math.max(0, h.length - 6); i < h.length; i++){
        var m = h[i] || {};
        var txt = String(m.content == null ? (m.text == null ? "" : m.text) : m.content);
        var flat = txt.replace(/\s+/g, "");
        if(m.role === "assistant" && skip && flat.indexOf(skip) >= 0) continue;
        txt = txt.replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, "")
          .replace(/<[^>]+>/g, "").replace(/:::\s*[\s\S]*?:::/g, "")
          .replace(/\s+/g, " ").trim();
        if(!txt) continue;
        lines.push((m.role === "user" ? "玩家：" : "角色：") + txt.slice(0, 260));
      }
      var out = lines.join("\n");
      if(out.length > 1200) out = out.slice(out.length - 1200);
      return out;
    }catch(e){ return ""; }
  }

  function openFromReply(payload){
    var p = null;
    if(typeof payload === "string") p = {text: payload};
    else if(payload && typeof payload === "object") p = payload;
    if(!p) return null;
    var api = _api();
    if(!api || typeof api.buildStageFromReply !== "function") return null;
    var opts = {};
    if(p.speaker != null) opts.speaker = p.speaker;
    if(p.card) opts.card = p.card;
    if(p.source != null) opts.source = p.source;
    if(p.expression != null) opts.expression = p.expression;
    if(p.scene != null) opts.scene = p.scene;
    if(Array.isArray(p.choices)) opts.choices = p.choices;
    var stage = null;
    try{ stage = api.buildStageFromReply(p.text != null ? p.text : p.reply, opts); }
    catch(e){ stage = null; }
    if(!stage) return null;
    var context = (p.context != null) ? String(p.context) : _recentMainContext(p.text != null ? p.text : p.reply);
    var overlay = open({stage: stage, fromReply: true, context: context});
    if(CUR){
      setStatus("已从回复生成舞台（" + (p.source ? String(p.source) : "自动") +
        "）；可点「下一步」沿用旧模型链继续");
    }
    return overlay;
  }
  function triggerReply(payload){ return openFromReply(payload); }

  function onAssistantReply(ev){
    if(!isAuto()) return false;
    var detail = ev && ev.detail;
    return !!openFromReply(detail);
  }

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
      choiceText: r.choiceText ? String(r.choiceText) : "",
      context: c.context || ""
    });
    c.busy = true;
    var seq = ++c.seq;
    try{ if(ROOT) ROOT.__fsTheaterBusy = true; }catch(e){}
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
      try{ if(ROOT && CUR === c) ROOT.__fsTheaterBusy = false; }catch(_e){}
      if(CUR === c && c.seq === seq){
        c.busy = false;
        render();
        setStatus("生成失败：" + ((e && e.message) || "调用异常"), 4000);
      }
      return;
    }
    Promise.resolve(ret).then(function(reply){
      try{ if(ROOT && CUR === c) ROOT.__fsTheaterBusy = false; }catch(e){}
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
      try{ if(ROOT && CUR === c) ROOT.__fsTheaterBusy = false; }catch(e){}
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
    try{ if(ROOT) ROOT.__fsTheaterBusy = false; }catch(e){}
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

  function _latestReplyText(){
    try{
      if(typeof getHist !== "function" || typeof CHAT === "undefined" || typeof chatKey !== "function") return "";
      var h = getHist(chatKey(CHAT.runId, CHAT.name));
      if(!Array.isArray(h)) return "";
      for(var i = h.length - 1; i >= 0; i--){
        var m = h[i] || {};
        if(m.role !== "assistant") continue;
        var t = String(m.content == null ? (m.text == null ? "" : m.text) : m.content);
        if(t.trim()) return t;
      }
    }catch(e){}
    return "";
  }
  function onFromReply(){
    var c = CUR;
    if(!c || c.busy) return;
    var api = _api();
    var t = _latestReplyText();
    if(!api || typeof api.buildStageFromReply !== "function"){
      setStatus("剧场模块未加载", 3000); return;
    }
    if(!t){ setStatus("当前聊天还没有可用的助手回复", 3000); return; }
    var opts = {};
    try{ if(typeof CHAT !== "undefined" && CHAT && CHAT.name) opts.speaker = CHAT.name; }catch(e){}
    var stage = null;
    try{ stage = api.buildStageFromReply(t, opts); }catch(e){ stage = null; }
    if(!stage){ setStatus("这条回复没有可舞台化的正文", 3000); return; }
    var st = api.initialStage ? api.initialStage(stage) : null;
    if(!st){ setStatus("舞台对象无法归一化", 3000); return; }
    c.state = st;
    c.context = _recentMainContext(t);
    c.lastReq = null;
    c.busy = false;
    render();
    setStatus("已从当前回复生成舞台（带主线最近前情）", 3000);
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
    var fromReplyBtn = _btn("当前回复", "tl-btn tl-action");
    var nextBtn = _btn("下一步", "tl-btn tl-action");
    var retryBtn = _btn("重试", "tl-btn tl-action");
    var exprBtn = _btn("切换表情", "tl-btn tl-action");
    var demoBtn = _btn("示例", "tl-btn tl-action");
    var close2 = _btn("关闭", "tl-btn tl-action");
    actions.appendChild(fromReplyBtn);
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

    var autoRow = _el("label", "tl-auto");
    var autoEl = _el("input", "tl-auto-check");
    autoEl.type = "checkbox";
    autoEl.checked = isAuto();
    _attach(autoEl, "change", function(){ setAuto(!!autoEl.checked); });
    autoRow.appendChild(autoEl);
    autoRow.appendChild(_el("span", "tl-auto-label", "每条回复自动弹出"));
    box.appendChild(autoRow);

    var ctx = {
      state: state,
      doc: d,
      overlay: overlay,
      seq: 0,
      busy: false,
      timer: null,
      lastReq: null,
      context: (o.context != null) ? String(o.context) : "",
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
      statusEl: statusEl,
      autoEl: autoEl
    };
    ctx.keyHandler = function(ev){
      if(!ev) return;
      if(ev.key === "Escape" || ev.key === "Esc" || ev.keyCode === 27) close();
    };
    _attach(fromReplyBtn, "click", onFromReply);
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

  var ui = {
    open: open,
    close: close,
    openFromReply: openFromReply,
    triggerReply: triggerReply,
    setAuto: setAuto,
    isAuto: isAuto,
    isOpen: function(){ return !!CUR; },
    getState: function(){ return CUR ? CUR.state : null; }
  };
  try{
    if(ROOT) ROOT.__fsTheaterReply = __fsTheaterReply;
    var w = _win();
    if(w && w !== ROOT) w.__fsTheaterReply = __fsTheaterReply;
    if(w && typeof w.addEventListener === "function"){
      w.addEventListener("fs:assistant-reply", onAssistantReply);
    }
  }catch(e){}
  try{
    if(typeof globalThis !== "undefined") globalThis.TheaterLightUI = ui;
    if(typeof window !== "undefined" && window) window.TheaterLightUI = ui;
    if(ROOT && ROOT !== globalThis) ROOT.TheaterLightUI = ui;
  }catch(e){}
  if(typeof module !== "undefined" && module.exports) module.exports = ui;
})();
