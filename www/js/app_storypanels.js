/* 浮生 · 章末结算 + 检查点 overlay（P1-16）
 * 依赖 rp/storysettle.js（RP_STORYSETTLE）、rp/storycheckpoint.js（RP_STORYCHECKPOINT）、
 * rp/storyruntime.js（RP_STORYRUNTIME）与 rp/storystate.js（RP_STORYSTATE）。
 * 入口自注入穿越聊天工具条 .cb-tools（找不到时回退 .chead-main），仅在 traverse 且
 * pilot authoring / runtime / settle / checkpoint 可用时显示；默认不自动打开。
 * 结算只读；检查点仅在用户点击保存/恢复时读写；零模型调用、零网络、不改聊天记录。
 * 所有动态文本只用 textContent / DOM API 渲染，不拼接 HTML、无内联 onclick；
 * RP_STORYSETTLE.toText 结果同样以 textContent 写入（DOM 层转义）。 */
(function(root){
  "use strict";

  var OVERLAY_ID = "storyPanelsOverlay";
  var ENTRY_ID = "storyPanelsEntryBtn";
  var STYLE_ID = "storyPanelsStyle";
  var LS_PREFIX = "nd_storycp_";
  var MAX_CP = 10;
  var CUR = null;
  var MO = null;

  var CSS = [
    ".sp-overlay{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(8,7,6,.62);box-sizing:border-box}",
    ".sp-panel{width:min(440px,100%);max-height:86vh;overflow:auto;border-radius:18px;padding:14px;box-sizing:border-box;",
    "background:var(--card,#221f1b);color:var(--fg,#efe7d8);border:1px solid var(--line,rgba(200,169,106,.32));",
    "box-shadow:0 18px 48px rgba(0,0,0,.46);font-family:inherit}",
    ".sp-head{display:flex;align-items:center;gap:8px;padding-bottom:10px;border-bottom:1px solid var(--line,rgba(200,169,106,.24))}",
    ".sp-title{font-size:14px;font-weight:700;letter-spacing:.04em;flex:1 1 auto}",
    ".sp-close{border:0;background:transparent;color:inherit;font-size:16px;line-height:1;padding:4px 6px;border-radius:8px;cursor:pointer}",
    ".sp-sec{border:1px solid var(--line,rgba(200,169,106,.24));border-radius:12px;padding:10px 11px;margin:10px 0 0}",
    ".sp-sec-title{font-size:12px;font-weight:700;letter-spacing:.06em;opacity:.9;margin:0 0 8px}",
    ".sp-settle-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px}",
    ".sp-settle-title{font-size:13px;font-weight:700;line-height:1.45;flex:1 1 auto;min-width:0;overflow-wrap:anywhere}",
    ".sp-settle-status{font-size:10px;border:1px solid var(--line,rgba(200,169,106,.32));border-radius:999px;padding:2px 7px;white-space:nowrap}",
    ".sp-progress{border-color:var(--gold,rgba(200,169,106,.62));background:rgba(200,169,106,.1)}",
    ".sp-done{opacity:.82}",
    ".sp-kv{display:flex;gap:6px;font-size:12px;line-height:1.55;margin:2px 0}",
    ".sp-k{opacity:.66;white-space:nowrap}",
    ".sp-v{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}",
    ".sp-block{margin-top:8px}",
    ".sp-block-title{font-size:11px;opacity:.72;letter-spacing:.04em;margin-bottom:3px}",
    ".sp-list{margin:0;padding-left:17px;font-size:12px;line-height:1.55}",
    ".sp-list li{margin:2px 0;overflow-wrap:anywhere}",
    ".sp-empty{font-size:12px;opacity:.62;padding:4px 0}",
    ".sp-next-text{font-size:12px;line-height:1.55;overflow-wrap:anywhere}",
    ".sp-next-obj{font-size:11px;opacity:.78;line-height:1.5;overflow-wrap:anywhere;margin-top:2px}",
    ".sp-settle-text{font-size:11px;line-height:1.5;opacity:.78;white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0 0;padding:7px 8px;border-radius:8px;background:rgba(200,169,106,.06);font-family:inherit}",
    ".sp-hint{font-size:11px;opacity:.68;line-height:1.5;margin-bottom:7px}",
    ".sp-cp-tools{display:flex;gap:6px;align-items:center;margin-bottom:6px}",
    ".sp-input{flex:1 1 auto;min-width:0;border:1px solid var(--line,rgba(200,169,106,.32));border-radius:8px;",
    "background:transparent;color:inherit;font:inherit;font-size:12px;padding:6px 8px;box-sizing:border-box}",
    ".sp-save,.sp-restore{border:1px solid var(--gold,rgba(200,169,106,.46));border-radius:8px;background:rgba(200,169,106,.1);",
    "color:inherit;font:inherit;font-size:12px;padding:6px 9px;cursor:pointer;white-space:nowrap}",
    ".sp-cp-msg{font-size:11px;line-height:1.5;min-height:16px;margin:2px 0 4px}",
    ".sp-err{color:#f3a08a}",
    ".sp-ok{opacity:.8}",
    ".sp-cp-list{display:flex;flex-direction:column;gap:6px}",
    ".sp-cp-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;border:1px solid var(--line,rgba(200,169,106,.24));",
    "border-radius:10px;padding:7px 9px;font-size:11px;line-height:1.45}",
    ".sp-cp-id{flex:1 1 100%;font-weight:600;overflow-wrap:anywhere}",
    ".sp-cp-chapter,.sp-cp-ver,.sp-cp-label{opacity:.78;overflow-wrap:anywhere}",
    ".sp-cp-label{flex:1 1 auto;min-width:0}",
    ".sp-entry{white-space:nowrap}"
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
  function _settle(){ return _global("RP_STORYSETTLE"); }
  function _checkpoint(){ return _global("RP_STORYCHECKPOINT"); }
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
    var R = _runtime(), S = _settle(), C = _checkpoint(), A = _authoring();
    return !!(R && typeof R.open === "function"
      && S && typeof S.settle === "function"
      && C && typeof C.create === "function"
      && typeof C.restore === "function" && typeof C.add === "function"
      && A);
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
    var b = _el("button", cls || "sp-btn", label);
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

  function _fmt(v){
    if(v === null || v === undefined) return "";
    if(typeof v === "string") return v;
    if(typeof v === "number" || typeof v === "boolean") return String(v);
    try{
      if(typeof v === "object"){
        if(typeof v.text === "string") return v.text;
        if(typeof v.fact === "string") return v.fact;
        if(typeof v.description === "string") return v.description;
        var s = JSON.stringify(v);
        return typeof s === "string" ? s : "";
      }
    }catch(e){ /* ignore */ }
    return "";
  }
  function _relText(rel){
    if(rel === null || rel === undefined) return "";
    if(typeof rel !== "object") return _clip(_fmt(rel), 200);
    var parts = [];
    var cid = _fmt(rel.character_id != null ? rel.character_id
      : (rel.characterId != null ? rel.characterId : rel.id));
    if(cid) parts.push(cid);
    if(rel.stage) parts.push("阶段 " + _fmt(rel.stage));
    var skip = { character_id: 1, characterId: 1, id: 1, stage: 1 };
    try{
      var keys = Object.keys(rel);
      for(var i = 0; i < keys.length; i++){
        var k = keys[i];
        if(skip[k] || !Object.prototype.hasOwnProperty.call(rel, k)) continue;
        var val = _fmt(rel[k]);
        if(val) parts.push(k + "=" + _clip(val, 120));
      }
    }catch(e){ /* ignore */ }
    return _clip(parts.join(" · ") || _fmt(rel), 240);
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

  function _ls(){
    try{ if(typeof localStorage !== "undefined" && localStorage) return localStorage; }catch(e){ /* ignore */ }
    try{ if(root && root.localStorage) return root.localStorage; }catch(e){ /* ignore */ }
    return null;
  }
  function _loadList(sid, CP){
    try{
      var id = _txt(sid);
      if(!id) return [];
      var ls = _ls();
      if(!ls || typeof ls.getItem !== "function") return [];
      var raw = ls.getItem(LS_PREFIX + id);
      if(typeof raw !== "string" || !raw) return [];
      var parsed;
      try{ parsed = JSON.parse(raw); }catch(e){ return []; }
      if(!Array.isArray(parsed)) return [];
      var out = [];
      for(var i = 0; i < parsed.length; i++){
        var item = parsed[i];
        if(!item || typeof item !== "object" || Array.isArray(item)) continue;
        if(CP && typeof CP.add === "function"){
          try{ out = CP.add(out, item, MAX_CP); }catch(e){ /* skip */ }
        }
      }
      return out;
    }catch(e){ return []; }
  }
  function _storeList(sid, list){
    try{
      var id = _txt(sid);
      if(!id || !Array.isArray(list)) return false;
      var ls = _ls();
      if(!ls || typeof ls.setItem !== "function") return false;
      ls.setItem(LS_PREFIX + id, JSON.stringify(list));
      return true;
    }catch(e){ return false; }
  }
  function _showMsg(ctx, text, isErr){
    if(!ctx || !ctx.msgEl) return;
    ctx.msgEl.textContent = _txt(text);
    ctx.msgEl.className = "sp-cp-msg" + (isErr ? " sp-err" : " sp-ok");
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

  function _section(title){
    var sec = _el("section", "sp-sec");
    sec.appendChild(_el("h3", "sp-sec-title", title));
    return sec;
  }
  function _kv(label, value){
    var row = _el("div", "sp-kv");
    row.appendChild(_el("span", "sp-k", label));
    row.appendChild(_el("span", "sp-v", value));
    return row;
  }

  function _renderSettle(settled){
    var sec = _section("章末结算");
    var complete = settled.complete === true;
    var title = _txt(settled.title) || _txt(settled.chapter_id) || "当前章";
    var head = _el("div", "sp-settle-head");
    head.appendChild(_el("span", "sp-settle-title", title));
    head.appendChild(_el("span", "sp-settle-status " + (complete ? "sp-done" : "sp-progress"),
      complete ? "已完成" : "进行中"));
    sec.appendChild(head);
    if(settled.chapter_id) sec.appendChild(_kv("章节", settled.chapter_id));
    if(settled.objective) sec.appendChild(_kv("目标", settled.objective));
    if(settled.cost) sec.appendChild(_kv("代价", settled.cost));
    if(settled.opponent) sec.appendChild(_kv("对手", settled.opponent));
    if(settled.deadline) sec.appendChild(_kv("期限", settled.deadline));
    var counts = (settled.counts && typeof settled.counts === "object") ? settled.counts : {};
    var compText = "必选锚点 " + _num(counts.completed) + "/" + _num(counts.required);
    if(_num(counts.optionalCompleted) > 0) compText += " · 可选 " + _num(counts.optionalCompleted);
    sec.appendChild(_kv("完成度", compText));

    var factsBox = _el("div", "sp-block");
    factsBox.appendChild(_el("div", "sp-block-title", "已发生事实"));
    var facts = Array.isArray(settled.facts) ? settled.facts : [];
    if(facts.length){
      var ful = _el("ul", "sp-list");
      for(var i = 0; i < facts.length; i++){
        var fv = _fmt(facts[i]);
        if(!fv) continue;
        ful.appendChild(_el("li", null, _clip(fv, 300)));
      }
      if(ful.firstChild) factsBox.appendChild(ful);
      else factsBox.appendChild(_el("div", "sp-empty", "暂无已发生事实"));
    }else{
      factsBox.appendChild(_el("div", "sp-empty", "暂无已发生事实"));
    }
    sec.appendChild(factsBox);

    var relBox = _el("div", "sp-block");
    relBox.appendChild(_el("div", "sp-block-title", "关系摘要"));
    var rels = Array.isArray(settled.relationships) ? settled.relationships : [];
    if(rels.length){
      var rul = _el("ul", "sp-list");
      for(var j = 0; j < rels.length; j++){
        var rv = _relText(rels[j]);
        if(!rv) continue;
        rul.appendChild(_el("li", null, rv));
      }
      if(rul.firstChild) relBox.appendChild(rul);
      else relBox.appendChild(_el("div", "sp-empty", "暂无关系记录"));
    }else{
      relBox.appendChild(_el("div", "sp-empty", "暂无关系记录"));
    }
    sec.appendChild(relBox);

    var nextBox = _el("div", "sp-block sp-next");
    nextBox.appendChild(_el("div", "sp-block-title", "下一章安全预览"));
    if(!settled.next || typeof settled.next !== "object"){
      nextBox.appendChild(_el("div", "sp-next-text", "已是最后一章"));
    }else{
      var nx = settled.next;
      var locked = nx.locked === true;
      var line = "第 " + _num(nx.order) + " 章";
      if(nx.chapter_id) line += " · " + _txt(nx.chapter_id);
      if(!locked && nx.title) line += " · " + _txt(nx.title);
      if(locked) line += "（未解锁）";
      nextBox.appendChild(_el("div", "sp-next-text", line));
      if(!locked && nx.objective){
        nextBox.appendChild(_el("div", "sp-next-obj", "目标：" + _txt(nx.objective)));
      }
    }
    sec.appendChild(nextBox);

    var plain = "";
    var RP_STORYSETTLE = _settle();
    try{
      if(RP_STORYSETTLE && typeof RP_STORYSETTLE.toText === "function"){
        plain = RP_STORYSETTLE.toText(settled) || "";
      }
    }catch(e){ plain = ""; }
    if(plain){
      var pre = _el("pre", "sp-settle-text");
      /* textContent 在 DOM 层转义 toText 结果，不解析任何标签。 */
      pre.textContent = _txt(plain);
      sec.appendChild(pre);
    }
    return sec;
  }

  function _renderList(ctx, listOverride){
    if(!ctx || !ctx.listEl) return;
    _clear(ctx.listEl);
    var list = Array.isArray(listOverride)
      ? listOverride.slice()
      : _loadList(ctx.sid, _checkpoint());
    if(!list.length){
      ctx.listEl.appendChild(_el("div", "sp-empty", "暂无检查点"));
      return;
    }
    list.forEach(function(cp){
      if(!cp || typeof cp !== "object") return;
      var row = _el("div", "sp-cp-row");
      row.appendChild(_el("span", "sp-cp-id", _clip(_txt(cp.id), 120)));
      row.appendChild(_el("span", "sp-cp-chapter", "章 " + _clip(_txt(cp.chapter_id), 80)));
      row.appendChild(_el("span", "sp-cp-ver", "版本 " + _txt(cp.state_version)));
      var label = _clip(_txt(cp.label), 80);
      row.appendChild(_el("span", "sp-cp-label", label || "（无标签）"));
      var btn = _btn("恢复", "sp-restore");
      _setAttr(btn, "data-cp-id", _txt(cp.id));
      _attach(btn, "click", function(ev){
        if(ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
        _restoreCheckpoint(ctx, cp);
      });
      row.appendChild(btn);
      ctx.listEl.appendChild(row);
    });
  }

  function _saveCheckpoint(ctx){
    try{
      if(!ctx) return false;
      var RP_STORYCHECKPOINT = _checkpoint();
      if(!RP_STORYCHECKPOINT || typeof RP_STORYCHECKPOINT.create !== "function"){
        _showMsg(ctx, "保存失败：模块不可用", true);
        return false;
      }
      var label = "";
      try{
        if(ctx.labelInput && typeof ctx.labelInput.value === "string"){
          label = ctx.labelInput.value.trim();
        }
      }catch(e){ label = ""; }
      if(label.length > 80) label = label.slice(0, 80);
      var story = ctx.story, state = ctx.state;
      var res = null;
      try{
        res = RP_STORYCHECKPOINT.create(story, state, { label: label });
      }catch(e){ res = null; }
      if(!res || res.ok !== true || !res.checkpoint){
        _showMsg(ctx, "保存失败" + (res && res.code ? "：" + _txt(res.code) : ""), true);
        return false;
      }
      var list = _loadList(ctx.sid, RP_STORYCHECKPOINT);
      try{ list = RP_STORYCHECKPOINT.add(list, res.checkpoint, MAX_CP); }catch(e){ list = null; }
      if(!Array.isArray(list)){
        _showMsg(ctx, "保存失败", true);
        return false;
      }
      _storeList(ctx.sid, list);
      _renderList(ctx, list);
      _showMsg(ctx, "已保存检查点", false);
      return true;
    }catch(e){
      try{ _showMsg(ctx, "保存失败", true); }catch(e2){ /* ignore */ }
      return false;
    }
  }

  function _hudLine(story, sid){
    var runId = "";
    try{ if(story && story.story_id != null) runId = String(story.story_id); }catch(e){ /* ignore */ }
    if(!runId){
      try{
        var T = _global("RP_TRAVERSE");
        if(T && typeof T.get === "function"){
          var tr = T.get(sid);
          if(tr && tr.worldId != null) runId = String(tr.worldId);
        }
      }catch(e){ /* ignore */ }
    }
    if(!runId) return null;
    return { runId: runId, scopeId: sid };
  }

  function _restoreCheckpoint(ctx, cp){
    try{
      if(!ctx) return false;
      var RP_STORYCHECKPOINT = _checkpoint();
      if(!RP_STORYCHECKPOINT || typeof RP_STORYCHECKPOINT.restore !== "function"){
        _showMsg(ctx, "恢复失败：模块不可用", true);
        return false;
      }
      var story = ctx.story;
      var res = null;
      try{ res = RP_STORYCHECKPOINT.restore(cp, story); }catch(e){ res = null; }
      if(!res || res.ok !== true || !res.state){
        _showMsg(ctx, "恢复失败" + (res && res.code ? "：" + _txt(res.code) : ""), true);
        return false;
      }
      try{
        if(typeof RP_STORYSTATE !== "undefined" && RP_STORYSTATE
          && typeof RP_STORYSTATE.save === "function"){
          RP_STORYSTATE.save(res.state);
        }
      }catch(e){ /* ignore */ }
      var fresh = null;
      var RP_STORYRUNTIME = _runtime();
      var A = _authoring();
      try{
        if(RP_STORYRUNTIME && typeof RP_STORYRUNTIME.open === "function"){
          fresh = RP_STORYRUNTIME.open(ctx.sid, A);
        }
      }catch(e){ fresh = null; }
      if(fresh && fresh.ok === true && fresh.story && fresh.state){
        ctx.story = fresh.story;
        ctx.state = fresh.state;
      }else{
        ctx.state = res.state;
      }
      try{
        var line = _hudLine(ctx.story, ctx.sid);
        var hudFn = null;
        try{ if(typeof refreshStoryHud === "function") hudFn = refreshStoryHud; }catch(e){ /* ignore */ }
        if(!hudFn) hudFn = _global("refreshStoryHud");
        if(line && typeof hudFn === "function"){
          if(typeof refreshStoryHud === "function") refreshStoryHud(line);
          else hudFn(line);
        }
      }catch(e){ /* ignore */ }
      close();
      return true;
    }catch(e){
      try{ _showMsg(ctx, "恢复失败", true); }catch(e2){ /* ignore */ }
      return false;
    }
  }

  function _renderCheckpoints(d, ctx){
    var sec = _section("检查点");
    sec.appendChild(_el("div", "sp-hint", "保存当前进度，或从本地检查点恢复（仅在点击恢复时写回）。"));
    var tools = _el("div", "sp-cp-tools");
    var input = _el("input", "sp-input");
    input.type = "text";
    input.id = "spCpLabel";
    input.value = "";
    _setAttr(input, "placeholder", "标签（可选）");
    _setAttr(input, "aria-label", "检查点标签");
    _setAttr(input, "maxlength", "80");
    ctx.labelInput = input;
    tools.appendChild(input);
    var saveBtn = _btn("保存检查点", "sp-save");
    saveBtn.id = "spCpSaveBtn";
    _attach(saveBtn, "click", function(ev){
      if(ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
      _saveCheckpoint(ctx);
    });
    tools.appendChild(saveBtn);
    sec.appendChild(tools);
    var msg = _el("div", "sp-cp-msg");
    msg.id = "spCpMsg";
    ctx.msgEl = msg;
    sec.appendChild(msg);
    var list = _el("div", "sp-cp-list");
    list.id = "spCpList";
    ctx.listEl = list;
    sec.appendChild(list);
    _renderList(ctx);
    return sec;
  }

  function _render(d, sid, opened, settled){
    var overlay = _el("div", "sp-overlay");
    overlay.id = OVERLAY_ID;
    _setAttr(overlay, "role", "dialog");
    _setAttr(overlay, "aria-modal", "true");
    _setAttr(overlay, "aria-label", "章末结算与检查点");
    var panel = _el("div", "sp-panel");
    overlay.appendChild(panel);

    var head = _el("div", "sp-head");
    head.appendChild(_el("span", "sp-title", "📖 章末结算与检查点"));
    var closeBtn = _btn("✕", "sp-close");
    _setAttr(closeBtn, "aria-label", "关闭章末结算与检查点");
    head.appendChild(closeBtn);
    panel.appendChild(head);

    panel.appendChild(_renderSettle(settled));
    var ctx = {
      doc: d,
      overlay: overlay,
      closeBtn: closeBtn,
      sid: sid,
      story: opened.story,
      state: opened.state
    };
    panel.appendChild(_renderCheckpoints(d, ctx));
    return ctx;
  }

  function openStoryPanels(){
    try{
      var d = _doc();
      if(!d || typeof d.createElement !== "function") return null;
      if(!_available()){ close(); return null; }
      var RP_STORYRUNTIME = _runtime();
      var RP_STORYSETTLE = _settle();
      var A = _authoring(), sid = _sessionId();
      var opened = null;
      try{ opened = RP_STORYRUNTIME.open(sid, A); }catch(e){ opened = null; }
      if(!opened || opened.ok !== true || !opened.story || !opened.state) return null;
      var story = opened.story, state = opened.state;
      var settled = null;
      try{
        settled = RP_STORYSETTLE.settle(story, state, { allowIncomplete: true });
      }catch(e){ settled = null; }
      if(!settled || settled.ok !== true) return null;
      close();
      _ensureStyle(d);
      var ctx = _render(d, sid, opened, settled);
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
      var btn = _btn("📖 章末结算", "cb-tool sp-entry");
      btn.id = ENTRY_ID;
      _setAttr(btn, "data-storypanels-entry", "1");
      _setAttr(btn, "title", "查看章末结算与检查点");
      _attach(btn, "click", function(ev){
        if(ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
        openStoryPanels();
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
    open: openStoryPanels,
    openStoryPanels: openStoryPanels,
    close: close,
    closeStoryPanels: close,
    isOpen: function(){ return !!CUR; },
    ensureEntry: ensureEntry,
    isAvailable: _available,
    esc: _esc
  };
  try{
    if(typeof globalThis !== "undefined"){
      globalThis.openStoryPanels = openStoryPanels;
      globalThis.closeStoryPanels = close;
      globalThis.StoryPanelsUI = api;
    }
    var w = _win();
    if(w && w !== root){
      w.openStoryPanels = openStoryPanels;
      w.closeStoryPanels = close;
      w.StoryPanelsUI = api;
    }
    if(root){
      root.openStoryPanels = openStoryPanels;
      root.closeStoryPanels = close;
      root.StoryPanelsUI = api;
    }
  }catch(e){ /* ignore */ }
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  _watchEntry();
})(typeof globalThis !== "undefined" ? globalThis : null);
