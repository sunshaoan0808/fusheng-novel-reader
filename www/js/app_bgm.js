/* 浮生 · app 分段 32：背景音乐面板 + 聊天迷你条（2026-12-19 新增，非迁移）
 * 入口：window.openBgmPanel() / window.bgPanel；由角色档案页、聊天设置页、全局设置页注入卡触发。
 * 远端文本一律 textContent/esc；封面只允许 http/https/data:image；二维码图只允许 data:image 或 https；
 * 无内联 onclick（事件委托 data-bgm-act）；不写聊天历史、不执行远程 JS、不新增依赖。 */
(function(){
  "use strict";

  var PANEL_ID = "bgmPanel";
  var MINI_ID = "bgmMini";
  var ENTRY_ID = "bgmSetEntry";
  var POLL_MS = 2000;
  var ui = {
    open: false,
    searchType: "song",
    searchResults: [],
    searchDone: false,
    searchMsg: "",
    playlist: null,
    plMsg: "",
    discover: [],
    discoverLoaded: false,
    disMsg: "",
    account: null,
    mine: [],
    mineMsg: "",
    qr: null,
    qrMsg: "",
    pollTimer: 0,
    pollGen: 0,
    busy: {},
    notice: "",
    miniTimer: 0,
    lastSig: "",
    autoPending: null,
    autoMsg: "",
    waitDom: false
  };

  function getBgm(){
    try{ return (typeof RP_BGM !== "undefined" && RP_BGM) ? RP_BGM : null; }catch(e){ return null; }
  }
  function getAuto(){
    try{
      if(typeof RP_BGM_AUTO !== "undefined" && RP_BGM_AUTO) return RP_BGM_AUTO;
      if(typeof globalThis !== "undefined" && globalThis.RP_BGM_AUTO) return globalThis.RP_BGM_AUTO;
    }catch(e){}
    return null;
  }
  function currentChatScope(){
    try{
      if(typeof CHAT !== "undefined" && CHAT && typeof chatKey === "function"){
        if(CHAT.mode === "group" && Array.isArray(CHAT.members) && CHAT.members.length)
          return chatKey(CHAT.runId || "", CHAT.members.join(","));
        if(CHAT.mode === "single" && CHAT.runId && CHAT.name)
          return chatKey(CHAT.runId, CHAT.name);
        if(CHAT.mode === "traverse" && CHAT.travId)
          return "trav_" + CHAT.travId;
      }
      if(typeof stPresetChatId === "function"){
        var k = stPresetChatId();
        if(k) return String(k);
      }
      if(typeof chatHistKey === "function"){
        var hk = chatHistKey();
        if(hk) return String(hk);
      }
    }catch(e){}
    return "";
  }
  function _id(x){ return document.getElementById(x); }
  function _el(tag, cls, text){
    var el = document.createElement(tag);
    if(cls) el.className = cls;
    if(text != null) el.textContent = String(text);
    return el;
  }
  function _clear(el){ if(!el) return; while(el.firstChild) el.removeChild(el.firstChild); }
  function _btn(label, act, attrs, cls){
    var b = _el("button", cls || "btn ghost sm", label);
    b.type = "button";
    if(act) b.setAttribute("data-bgm-act", act);
    if(attrs){
      Object.keys(attrs).forEach(function(k){ b.setAttribute(k, String(attrs[k])); });
    }
    return b;
  }
  function _err(e){
    var m = "";
    try{ m = (e && (e.message || e.error)) ? String(e.message || e.error) : String(e == null ? "" : e); }catch(_){ m = ""; }
    return m || "操作失败";
  }
  function _fmtDur(sec){
    var s = Number(sec);
    if(!isFinite(s) || s < 0) s = 0;
    s = Math.floor(s);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }
  function _setHidden(el, hidden){
    if(!el) return;
    if(hidden) el.setAttribute("hidden", "");
    else el.removeAttribute("hidden");
  }
  function _setDisabled(id, disabled, text){
    var b = _id(id);
    if(!b) return;
    b.disabled = !!disabled;
    if(text != null) b.textContent = String(text);
  }
  /* 手动操作 BGM 时累加代次：TTS 联动据此判断用户已接管，TTS 结束不再自动恢复。 */
  function userTouch(){
    try{ window.__bgmUserEpoch = (window.__bgmUserEpoch || 0) + 1; }catch(e){}
    lockManual();
  }
  function setErr(msg){
    var el = _id("bgmErr");
    if(!el) return;
    if(msg){ el.textContent = String(msg); _setHidden(el, false); }
    else { el.textContent = ""; _setHidden(el, true); }
  }
  function setNotice(msg){
    ui.notice = msg || "";
    var el = _id("bgmNotice");
    if(!el) return;
    if(ui.notice){ el.textContent = String(ui.notice); _setHidden(el, false); }
    else { el.textContent = ""; _setHidden(el, true); }
  }

  /* ---------- 自适应配乐：手动接管锁 / 自动选曲播放 ---------- */
  var AUTO_LAST_KEY = "nd_rp_bgm_last_switch_v1";
  function lockManual(){
    var A = getAuto();
    if(!A || typeof A.lock !== "function") return;
    var scope = currentChatScope();
    if(!scope) return;
    try{ A.lock(scope); }catch(e){}
    ui.autoPending = null;
    try{ renderAutoState(); }catch(e){}
    try{ if(ui.open) renderNow(); }catch(e){}
    try{ syncMiniBar(); }catch(e){}
  }
  function readLastSwitchAt(){
    try{
      if(typeof localStorage === "undefined" || !localStorage) return 0;
      var raw = localStorage.getItem(AUTO_LAST_KEY);
      if(!raw) return 0;
      try{
        var v = JSON.parse(raw);
        if(typeof v === "number") return isFinite(v) ? v : 0;
        if(v && typeof v === "object"){
          var n = Number(v.at != null ? v.at : v.lastAt);
          return isFinite(n) ? n : 0;
        }
      }catch(e){}
      var n2 = Number(raw);
      return isFinite(n2) ? n2 : 0;
    }catch(e){ return 0; }
  }
  function markLastSwitch(track, now){
    try{
      if(typeof localStorage === "undefined" || !localStorage) return;
      localStorage.setItem(AUTO_LAST_KEY, JSON.stringify({
        at: now, lastAt: now,
        title: track && track.title ? String(track.title) : "",
        artist: track && track.artist ? String(track.artist) : ""
      }));
    }catch(e){}
  }
  function renderAutoState(){
    var A = getAuto();
    var cfg = {enabled:true};
    try{ if(A && typeof A.loadAutoCfg === "function") cfg = A.loadAutoCfg() || cfg; }catch(e){}
    var cb = _id("bgmAutoOn");
    if(cb) cb.checked = !(cfg && cfg.enabled === false);
    var scope = currentChatScope();
    var locked = false;
    try{ locked = !!(A && typeof A.isLocked === "function" && scope && A.isLocked(scope)); }catch(e){}
    _setHidden(_id("bgmAutoLockRow"), !locked);
    var lk = _id("bgmAutoLock");
    if(lk) lk.textContent = locked ? "自动配乐已暂停（手动选曲）" : "";
    var pd = _id("bgmAutoPending");
    if(pd){
      var pending = ui.autoPending;
      if(pending && pending.title){
        pd.textContent = "▶ 角色选曲：" + pending.title;
        _setHidden(pd, false);
      } else {
        pd.textContent = "";
        _setHidden(pd, true);
      }
    }
  }
  function setAutoPending(track){
    ui.autoPending = track ? {id: track.id || "", title: track.title || "", artist: track.artist || ""} : null;
    try{ renderAutoState(); }catch(e){}
    try{ syncMiniBar(); }catch(e){}
  }
  /* ---------- CC0 兜底曲库：过滤无效条目、选曲与可播性检查 ---------- */
  function validFallbackTrack(track){
    if(!track || typeof track !== "object" || Array.isArray(track)) return false;
    if(!track.id || !track.title) return false;
    return /^https?:\/\//i.test(String(track.url || ""));
  }
  function ensureCc0Track(track){
    if(!validFallbackTrack(track)) return null;
    if(track.license === "CC0") return track;
    try{ return Object.assign({}, track, {license: "CC0"}); }catch(e){ return null; }
  }
  function isCc0Track(track){
    return !!(track && typeof track === "object" && track.license === "CC0");
  }
  async function loadFallbackList(B){
    if(!B || typeof B.fetchFallback !== "function") return [];
    try{
      var res = await B.fetchFallback();
      var list = Array.isArray(res) ? res : (res && Array.isArray(res.items) ? res.items : []);
      var out = [];
      for(var i = 0; i < list.length; i++){
        var tr = ensureCc0Track(list[i]);
        if(tr) out.push(tr);
      }
      return out;
    }catch(e){ return []; }
  }
  async function pickFallbackTrack(B, mood){
    if(!B) return null;
    var list = await loadFallbackList(B);
    if(typeof B.fallbackForMood === "function"){
      var opts = list.length ? {tracks: list} : undefined;
      var picked = null;
      try{ picked = await B.fallbackForMood(mood, opts); }catch(e){ picked = null; }
      var tr = ensureCc0Track(picked);
      if(tr) return tr;
    }
    for(var i = 0; i < list.length; i++){
      var item = ensureCc0Track(list[i]);
      if(item) return item;
    }
    return null;
  }
  async function isCurrentPlayable(B, track){
    if(!track || typeof track !== "object") return false;
    if(validFallbackTrack(track)) return true;
    if(!B || typeof B.song !== "function") return true;
    try{
      var info = await B.song(track.id);
      if(!info || info.playable === false) return false;
      return info.playable === true || /^https?:\/\//i.test(String(info.url || ""));
    }catch(e){ return true; }
  }
  async function handleBgmChoice(detail){
    var title = detail && detail.title != null ? String(detail.title).trim() : "";
    var artist = detail && detail.artist != null ? String(detail.artist).trim() : "";
    var fallbackText = detail && detail.fallback ? String(detail.text == null ? "" : detail.text) : "";
    var isFallback = !title && !!fallbackText;
    if(!title && !isFallback) return;
    var scope = detail && detail.scope != null ? String(detail.scope) : "";
    if(!scope) scope = currentChatScope();
    var A = getAuto();
    var B = getBgm();
    if(!A || !B) return;
    try{
      var cfg0 = (typeof A.loadAutoCfg === "function") ? A.loadAutoCfg() : {enabled:true};
      if(cfg0 && cfg0.enabled === false) return;
      if(scope && typeof A.isLocked === "function" && A.isLocked(scope)) return;
    }catch(e){ return; }
    var probeFn = null;
    if(typeof B.song === "function"){
      probeFn = async function(tr){
        try{
          var sres = await B.song(tr && tr.id);
          return !!(sres && sres.playable);
        }catch(e){ return false; }
      };
    }
    var curUnplayable = false;
    /* 模型漏隐藏块时的氛围兜底：当前可播曲目不因兜底被替换；当前曲目不可播才允许切换。 */
    if(isFallback){
      try{
        var cur0 = (typeof B.currentTrack === "function") ? B.currentTrack(B.loadState()) : null;
        if(cur0 && cur0.title){
          var curOk0 = await isCurrentPlayable(B, cur0);
          if(curOk0) return;
          curUnplayable = true;
        }
      }catch(e){ return; }
    }
    var res = null;
    try{
      if(isFallback){
        if(typeof A.resolveMood !== "function") return;
        res = await A.resolveMood(fallbackText, {probeFn: probeFn});
      } else {
        if(typeof A.resolveSelection !== "function") return;
        /* 原曲常因版权/VIP 无地址：逐个探测 /song 可播性，再回退到同名钢琴/纯音乐翻奏；
         * 找不到任何可播版本时保持当前播放，不切歌。 */
        res = await A.resolveSelection({title: title, artist: artist}, {probeFn: probeFn});
      }
    }catch(e){
      res = {error: "search-failed", message: _err(e)};
    }
    var usedFallback = false;
    if(!res || !res.track){
      /* 搜索/探测无结果：当前已有可播曲目则保留，不拿兜底抢走；无曲目或当前不可播才尝试 CC0。 */
      var prevNow = null;
      try{ prevNow = (typeof B.currentTrack === "function") ? B.currentTrack(B.loadState()) : null; }catch(e){ prevNow = null; }
      if(prevNow && prevNow.title){
        var prevNowOk = await isCurrentPlayable(B, prevNow);
        if(prevNowOk){
          if(!isFallback){
            var miss = "未找到角色选曲：" + title;
            ui.autoMsg = miss;
            setNotice(miss);
            try{ if(ui.open) renderAutoState(); }catch(e){}
            try{ syncMiniBar(); }catch(e){}
          }
          return;
        }
        curUnplayable = true;
      }
      var fbMood = isFallback ? fallbackText : (title + (artist ? " " + artist : ""));
      var fbt = await pickFallbackTrack(B, fbMood);
      if(fbt){
        res = {track: fbt};
        usedFallback = true;
      }
    }
    if(!res || !res.track){
      if(isFallback) return;
      var miss2 = "未找到角色选曲：" + title;
      ui.autoMsg = miss2;
      setNotice(miss2);
      try{ if(ui.open) renderAutoState(); }catch(e){}
      try{ syncMiniBar(); }catch(e){}
      return;
    }
    /* 搜索期间用户可能手动接管或关闭自动：回来后重新确认 */
    try{
      var cfg1 = (typeof A.loadAutoCfg === "function") ? A.loadAutoCfg() : {enabled:true};
      if(cfg1 && cfg1.enabled === false) return;
      if(scope && typeof A.isLocked === "function" && A.isLocked(scope)) return;
    }catch(e){ return; }
    var track = res.track;
    var now = Date.now();
    var prev = B.currentTrack(B.loadState());
    if(usedFallback && prev && prev.title){
      var prevStillOk = await isCurrentPlayable(B, prev);
      if(prevStillOk) return;
      curUnplayable = true;
    }
    if(curUnplayable) prev = null;
    var lastAt = readLastSwitchAt();
    var Ok = true;
    try{
      if(typeof A.shouldSwitch === "function")
        Ok = !!A.shouldSwitch(prev, track, {lastAt: lastAt, now: now, scope: scope});
    }catch(e){ Ok = false; }
    if(!Ok) return;
    var st = B.addTrack(B.loadState(), track);
    B.saveState(st);
    var idx = -1;
    for(var i = 0; i < st.queue.length; i++){
      if(st.queue[i].id === track.id){ idx = i; break; }
    }
    if(idx < 0) return;
    try{ renderQueue(); }catch(e){}
    var playRes = null;
    try{ playRes = await B.playAt(idx); }
    catch(e){
      ui.autoMsg = "角色选曲播放失败：" + _err(e);
      setNotice(ui.autoMsg);
      try{ syncMiniBar(); }catch(e2){}
      return;
    }
    if(playRes && playRes.needsGesture){
      try{ syncMediaSessionNow(false, playRes); }catch(e){}
      setAutoPending(track);
      ui.autoMsg = "";
      setNotice("▶ 角色选曲：" + (track.title || title) + (usedFallback ? "（CC0 兜底）" : "") + "（点迷你条播放）");
      try{ if(ui.open) renderNow(); }catch(e){}
      syncMiniBar();
      return;
    }
    if(playRes && playRes.ok === false){
      try{ syncMediaSessionNow(true, playRes); }catch(e){}
      ui.autoMsg = "角色选曲播放失败";
      setNotice(ui.autoMsg);
      try{ syncMiniBar(); }catch(e){}
      return;
    }
    try{ syncMediaSessionNow(false, playRes); }catch(e){}
    setAutoPending(null);
    ui.autoMsg = "";
    markLastSwitch(track, now);
    setNotice(usedFallback ? ("CC0 兜底：" + (track.title || title)) : ("角色选曲：" + (track.title || title)));
    try{ if(ui.open){ renderNow(); renderQueue(); } }catch(e){}
    syncMiniBar();
  }
  async function playAutoPending(){
    var p = ui.autoPending;
    if(!p) return;
    var B = getBgm();
    if(!B) return;
    var st = B.loadState();
    var idx = -1;
    for(var i = 0; i < st.queue.length; i++){
      if(p.id && st.queue[i].id === p.id){ idx = i; break; }
    }
    var track = idx >= 0 ? st.queue[idx] : {id: p.id, title: p.title, artist: p.artist};
    var res = null;
    setErr("");
    try{ res = idx >= 0 ? await B.playAt(idx) : await B.resume(); }
    catch(e){ setErr("播放失败：" + _err(e)); return; }
    if(res && res.needsGesture){
      applyPlayResult(res);
      return;
    }
    if(res && res.ok === false){
      applyPlayResult(res);
      return;
    }
    try{ syncMediaSessionNow(false, res); }catch(e){}
    ui.autoPending = null;
    ui.autoMsg = "";
    markLastSwitch(track, Date.now());
    setNotice("角色选曲：" + (track.title || p.title || ""));
    try{ renderAutoState(); renderNow(); renderQueue(); }catch(e){}
    try{ syncMiniBar(); }catch(e){}
  }

  /* ---------- 安全 URL 处理 ---------- */
  function safeCoverUrl(u){
    var s = String(u == null ? "" : u).trim();
    if(!s) return "";
    if(/^https?:\/\//i.test(s) || /^data:image\//i.test(s)) return s;
    return "";
  }
  function coverHTML(url){
    var u = safeCoverUrl(url);
    if(!u) return "";
    /* 封面 URL 先按协议白名单过滤，再 esc 后拼入 <img>。 */
    return '<img class="bgm-cover" src="' + esc(u) + '" alt="" loading="lazy">';
  }
  function setCover(box, url){
    if(!box) return;
    _clear(box);
    var html = coverHTML(url);
    if(!html) return;
    box.innerHTML = html;
    var img = box.querySelector ? box.querySelector("img") : null;
    if(img && typeof img.addEventListener === "function"){
      img.addEventListener("error", function(){ try{ img.remove(); }catch(e){} });
    }
  }
  function safeQrImageUrl(u){
    var s = String(u == null ? "" : u).trim();
    if(!s) return "";
    if(/^data:image\//i.test(s) || /^https:\/\//i.test(s)) return s;
    return "";
  }

  /* ---------- 面板骨架（静态字面量，无远端数据） ---------- */
  function panelShellHTML(){
    return `
<div class="bgm-scrim" data-bgm-act="close"></div>
<div class="bgm-sheet" role="dialog" aria-modal="true" aria-label="背景音乐">
  <div class="bgm-top">
    <strong class="bgm-top-t">背景音乐</strong>
    <button type="button" class="bgm-x" data-bgm-act="close" aria-label="关闭">✕</button>
  </div>
  <div id="bgmErr" class="bgm-msg bgm-err" role="alert" hidden></div>
  <div id="bgmNotice" class="bgm-msg bgm-ok" hidden></div>
  <div class="bgm-body">
    <section class="bgm-sec bgm-now">
      <div class="bgm-nowrow">
        <div class="bgm-coverbox" id="bgmNowCover"></div>
        <div class="bgm-nowmeta">
          <div id="bgmNowTitle" class="bgm-nowtitle">未在播放</div>
          <div id="bgmNowArtist" class="bgm-kv"></div>
        </div>
      </div>
      <input id="bgmSeek" class="bgm-range" type="range" min="0" max="100" step="1" value="0" aria-label="播放进度">
      <div class="bgm-time"><span id="bgmCur">0:00</span><span id="bgmDur">0:00</span></div>
      <div class="bgm-ctrls">
        <button type="button" class="btn ghost sm" data-bgm-act="prev">上一首</button>
        <button type="button" class="btn sm" id="bgmToggleBtn" data-bgm-act="toggle">播放</button>
        <button type="button" class="btn ghost sm" data-bgm-act="next">下一首</button>
        <button type="button" class="btn ghost sm" data-bgm-act="stop">停止</button>
      </div>
      <div class="bgm-line">
        <label class="bgm-lb" for="bgmVol">音量</label>
        <input id="bgmVol" class="bgm-range" type="range" min="0" max="100" step="1" value="70" aria-label="音量">
        <span id="bgmVolTxt" class="bgm-kv">70%</span>
      </div>
      <div class="bgm-line">
        <span class="bgm-lb">模式</span>
        <button type="button" class="bgm-chip" data-bgm-act="mode" data-mode="list">顺序</button>
        <button type="button" class="bgm-chip" data-bgm-act="mode" data-mode="one">单曲</button>
        <button type="button" class="bgm-chip" data-bgm-act="mode" data-mode="shuffle">随机</button>
      </div>
      <div class="bgm-line">
        <label class="bgm-auto-chk" for="bgmAutoOn"><input type="checkbox" id="bgmAutoOn" checked> 自动配乐（按剧情选曲）</label>
      </div>
      <div id="bgmAutoLockRow" class="bgm-line" hidden>
        <span id="bgmAutoLock" class="bgm-kv"></span>
        <button type="button" class="btn ghost sm" data-bgm-act="auto-unlock">恢复自动</button>
      </div>
      <div id="bgmAutoPending" class="bgm-hint" hidden></div>
      <div id="bgmGesture" class="bgm-hint" hidden>自动播放被系统拦截，点一下「播放」继续。</div>
    </section>

    <section class="bgm-sec">
      <h3 class="bgm-h3">搜索</h3>
      <div class="bgm-line bgm-searchline">
        <input id="bgmSearchQ" class="bgm-input" type="search" placeholder="歌曲 / 歌手 / 歌单关键词" autocomplete="off">
        <button type="button" class="bgm-chip on" id="bgmTypeSong" data-bgm-act="stype" data-type="song">歌曲</button>
        <button type="button" class="bgm-chip" id="bgmTypePl" data-bgm-act="stype" data-type="playlist">歌单</button>
        <button type="button" class="btn sm" id="bgmSearchBtn" data-bgm-act="search">搜索</button>
      </div>
      <div id="bgmSearchState" class="bgm-kv bgm-state"></div>
      <div id="bgmSearchList" class="bgm-list"></div>
    </section>

    <section class="bgm-sec">
      <h3 class="bgm-h3">歌单</h3>
      <div class="bgm-line">
        <input id="bgmPlInput" class="bgm-input" type="text" placeholder="粘贴网易云歌单链接 / 分享文案 / ID" autocomplete="off">
        <button type="button" class="btn sm" id="bgmPlBtn" data-bgm-act="resolve-pl">解析并打开</button>
      </div>
      <div id="bgmPlState" class="bgm-kv bgm-state"></div>
      <div id="bgmPlHead" class="bgm-plhead"></div>
      <div id="bgmPlList" class="bgm-list"></div>
    </section>

    <section class="bgm-sec">
      <h3 class="bgm-h3">发现 <button type="button" class="btn ghost sm" id="bgmDisBtn" data-bgm-act="discover">刷新</button></h3>
      <div id="bgmDisState" class="bgm-kv bgm-state"></div>
      <div id="bgmDisList" class="bgm-list"></div>
    </section>

    <section class="bgm-sec">
      <h3 class="bgm-h3">我的</h3>
      <div id="bgmAcct" class="bgm-kv">未登录（游客搜索可用）</div>
      <div class="bgm-line">
        <button type="button" class="btn ghost sm" id="bgmQrBtn" data-bgm-act="qr">扫码登录</button>
        <button type="button" class="btn ghost sm" id="bgmOutBtn" data-bgm-act="logout" hidden>登出</button>
      </div>
      <div id="bgmQrBox" class="bgm-qrbox"></div>
      <div id="bgmMineState" class="bgm-kv bgm-state"></div>
      <div id="bgmMineList" class="bgm-list"></div>
    </section>

    <section class="bgm-sec">
      <h3 class="bgm-h3">队列 <button type="button" class="btn ghost sm" data-bgm-act="clear-q">清空</button></h3>
      <div id="bgmQueueList" class="bgm-list"></div>
    </section>

    <details class="bgm-sec bgm-fold">
      <summary class="bgm-h3">设置（网关地址 / Token）</summary>
      <div class="bgm-field"><label for="bgmBase">网关 base</label><input id="bgmBase" class="bgm-input" type="url" autocomplete="off" placeholder="https://.../__music"></div>
      <div class="bgm-field"><label for="bgmToken">Token（可空，仅存本机）</label><input id="bgmToken" class="bgm-input" type="password" autocomplete="off" placeholder="留空则不发 X-FS-Music-Token"></div>
      <div class="bgm-line">
        <button type="button" class="btn sm" data-bgm-act="save-cfg">保存设置</button>
        <span id="bgmCfgState" class="bgm-kv"></span>
      </div>
    </details>
  </div>
</div>`;
  }

  function ensurePanel(){
    var root = _id(PANEL_ID);
    if(root) return root;
    root = _el("div", "bgm-overlay");
    root.id = PANEL_ID;
    root.innerHTML = panelShellHTML();
    root.addEventListener("click", onPanelClick);
    root.addEventListener("input", onPanelInput);
    root.addEventListener("keydown", onPanelKeydown);
    document.body.appendChild(root);
    fillCfgInputs();
    return root;
  }

  function fillCfgInputs(){
    var B = getBgm();
    if(!B) return;
    var cfg = RP_BGM.loadCfg();
    var base = _id("bgmBase"), token = _id("bgmToken");
    if(base) base.value = cfg.base || "";
    if(token) token.value = cfg.token || "";
    var st = _id("bgmCfgState");
    if(st) st.textContent = "";
  }

  /* ---------- 播放区 ---------- */
  function renderNow(){
    var B = getBgm();
    if(!B) return;
    var st = B.loadState();
    var tr = B.currentTrack(st);
    var info = B.getPlaybackInfo();
    setCover(_id("bgmNowCover"), tr ? tr.cover : "");
    var titleEl = _id("bgmNowTitle"), artistEl = _id("bgmNowArtist");
    if(titleEl) titleEl.textContent = tr ? (tr.title || "未命名") : "未在播放";
    if(artistEl){
      if(tr){
        var bits = [];
        if(tr.artist) bits.push(tr.artist);
        if(tr.album) bits.push(tr.album);
        if(isCc0Track(tr)) bits.push("CC0 兜底");
        artistEl.textContent = bits.join(" · ");
      } else {
        artistEl.textContent = st.queue.length ? "已恢复队列，点播放继续" : "搜索歌曲或粘贴歌单开始";
      }
    }
    var toggle = _id("bgmToggleBtn");
    if(toggle) toggle.textContent = info.playing ? "暂停" : "播放";
    var seek = _id("bgmSeek");
    var dur = info.duration > 0 ? info.duration : (tr && tr.duration > 0 ? tr.duration : 0);
    if(seek){
      seek.max = String(Math.max(1, Math.round(dur)));
      var cur = Math.max(0, Math.min(dur || 0, info.currentTime || 0));
      seek.value = String(Math.round(cur));
    }
    var curEl = _id("bgmCur"), durEl = _id("bgmDur");
    if(curEl) curEl.textContent = _fmtDur(info.currentTime || 0);
    if(durEl) durEl.textContent = _fmtDur(dur);
    var vol = _id("bgmVol"), volTxt = _id("bgmVolTxt");
    var pct = Math.round((st.volume || 0) * 100);
    if(vol) vol.value = String(pct);
    if(volTxt) volTxt.textContent = pct + "%";
    _setHidden(_id("bgmGesture"), !info.needsGesture);
    var chips = document.querySelectorAll ? document.querySelectorAll("#" + PANEL_ID + " [data-bgm-act='mode']") : [];
    for(var i = 0; i < chips.length; i++){
      var m = chips[i].getAttribute("data-mode");
      if(m === st.mode) chips[i].classList.add("on");
      else chips[i].classList.remove("on");
    }
    try{ renderAutoState(); }catch(e){}
  }
  function updateNowTime(info){
    var seek = _id("bgmSeek"), curEl = _id("bgmCur"), durEl = _id("bgmDur");
    if(seek && document.activeElement !== seek){
      var max = Math.max(1, Math.round(info.duration || 0));
      seek.max = String(max);
      seek.value = String(Math.round(Math.max(0, Math.min(info.duration || 0, info.currentTime || 0))));
    }
    if(curEl) curEl.textContent = _fmtDur(info.currentTime || 0);
    if(durEl) durEl.textContent = _fmtDur(info.duration || 0);
  }

  /* ---------- 通用列表行 ---------- */
  function rowShell(coverUrl, title, sub){
    var row = _el("div", "bgm-row");
    var cover = _el("div", "bgm-coverbox sm");
    setCover(cover, coverUrl);
    row.appendChild(cover);
    var main = _el("div", "bgm-row-main");
    main.appendChild(_el("div", "bgm-row-t", title || "未命名"));
    if(sub) main.appendChild(_el("div", "bgm-row-s", sub));
    row.appendChild(main);
    var acts = _el("div", "bgm-row-acts");
    row.appendChild(acts);
    return {row: row, acts: acts};
  }
  function emptyText(text){
    return _el("div", "bgm-kv bgm-state", text);
  }

  /* ---------- 队列 ---------- */
  function renderQueue(){
    var B = getBgm();
    var box = _id("bgmQueueList");
    if(!box || !B) return;
    _clear(box);
    var st = B.loadState();
    if(!st.queue.length){
      box.appendChild(emptyText("队列为空：从搜索、歌单或发现中添加。"));
      return;
    }
    st.queue.forEach(function(tr, i){
      var sub = tr.artist || "";
      if(isCc0Track(tr)) sub = sub ? (sub + " · CC0 兜底") : "CC0 兜底";
      var parts = rowShell(tr.cover, tr.title, sub);
      if(i === st.index) parts.row.classList.add("on");
      parts.acts.appendChild(_btn("播放", "play-q", {"data-idx": i}));
      parts.acts.appendChild(_btn("删除", "rm-q", {"data-id": tr.id}));
      box.appendChild(parts.row);
    });
  }

  /* ---------- 搜索结果 ---------- */
  function renderSearch(){
    var box = _id("bgmSearchList");
    if(!box) return;
    _clear(box);
    var stateEl = _id("bgmSearchState");
    if(stateEl) stateEl.textContent = ui.searchMsg || (ui.searchResults.length ? "" : "输入关键词搜索歌曲或歌单");
    ui.searchResults.forEach(function(item, i){
      if(ui.searchType === "playlist"){
        var sub = [];
        if(item.creator) sub.push(item.creator);
        if(item.trackCount) sub.push(item.trackCount + " 首");
        var rp = rowShell(item.cover, item.title, sub.join(" · "));
        rp.acts.appendChild(_btn("打开歌单", "open-search-pl", {"data-idx": i}));
        box.appendChild(rp.row);
      } else {
        var songSub = item.artist || "";
        if(isCc0Track(item)) songSub = songSub ? (songSub + " · CC0 兜底") : "CC0 兜底";
        var r = rowShell(item.cover, item.title, songSub);
        r.acts.appendChild(_btn("播放", "play-search", {"data-idx": i}));
        r.acts.appendChild(_btn("加入队列", "queue-search", {"data-idx": i}));
        box.appendChild(r.row);
      }
    });
  }
  function renderSearchType(){
    var song = _id("bgmTypeSong"), pl = _id("bgmTypePl");
    if(song){ if(ui.searchType === "song") song.classList.add("on"); else song.classList.remove("on"); }
    if(pl){ if(ui.searchType === "playlist") pl.classList.add("on"); else pl.classList.remove("on"); }
  }

  /* ---------- 歌单 ---------- */
  function renderPlaylistState(){
    var el = _id("bgmPlState");
    if(el) el.textContent = ui.plMsg || "";
  }
  function renderPlaylist(){
    renderPlaylistState();
    var head = _id("bgmPlHead"), list = _id("bgmPlList");
    if(!head || !list) return;
    _clear(head);
    _clear(list);
    var pl = ui.playlist;
    if(!pl){
      list.appendChild(emptyText("粘贴歌单链接 / 分享文案 / ID，解析后在这里显示曲目。"));
      return;
    }
    var row = _el("div", "bgm-pl-bar");
    var cover = _el("div", "bgm-coverbox sm");
    setCover(cover, pl.cover);
    row.appendChild(cover);
    var main = _el("div", "bgm-row-main");
    main.appendChild(_el("div", "bgm-row-t", pl.title || ("歌单 " + (pl.id || ""))));
    main.appendChild(_el("div", "bgm-row-s", (pl.tracks ? pl.tracks.length : 0) + " 首"));
    row.appendChild(main);
    var acts = _el("div", "bgm-row-acts");
    var allBtn = _btn("播放整张", "play-all-pl", null, "btn sm");
    acts.appendChild(allBtn);
    acts.appendChild(_btn("全部加入队列", "queue-all-pl"));
    row.appendChild(acts);
    head.appendChild(row);
    if(!pl.tracks || !pl.tracks.length){
      list.appendChild(emptyText("这个歌单没有可显示的曲目。"));
      return;
    }
    pl.tracks.forEach(function(tr, i){
      var parts = rowShell(tr.cover, tr.title, tr.artist || "");
      parts.acts.appendChild(_btn("播放", "play-pl", {"data-idx": i}));
      parts.acts.appendChild(_btn("加入队列", "queue-pl", {"data-idx": i}));
      list.appendChild(parts.row);
    });
  }

  /* ---------- 发现 / 我的歌单 ---------- */
  function renderDiscover(){
    var box = _id("bgmDisList");
    if(!box) return;
    _clear(box);
    var stateEl = _id("bgmDisState");
    if(stateEl) stateEl.textContent = ui.disMsg || (ui.discover.length ? "" : "点「刷新」加载推荐内容。");
    ui.discover.forEach(function(it, i){
      var title = it.title || "未命名";
      var sub = it.kind === "playlist"
        ? [it.creator || "", it.trackCount ? it.trackCount + " 首" : ""].filter(Boolean).join(" · ")
        : (it.artist || "");
      var parts = rowShell(it.cover, title, sub);
      if(it.kind === "playlist"){
        parts.acts.appendChild(_btn("打开歌单", "open-dis", {"data-idx": i}));
      } else {
        parts.acts.appendChild(_btn("播放", "play-dis", {"data-idx": i}));
        parts.acts.appendChild(_btn("加入队列", "queue-dis", {"data-idx": i}));
      }
      box.appendChild(parts.row);
    });
  }
  function renderMine(){
    var acctEl = _id("bgmAcct");
    if(acctEl){
      var a = ui.account;
      if(!a) acctEl.textContent = "未登录（游客搜索可用）";
      else if(a.loggedIn){
        var nick = (a.user && a.user.nickname) ? a.user.nickname : "已登录";
        acctEl.textContent = "已登录：" + nick;
      } else acctEl.textContent = "未登录（游客搜索可用）";
    }
    _setHidden(_id("bgmOutBtn"), !(ui.account && ui.account.loggedIn));
    var box = _id("bgmMineList");
    if(box){
      _clear(box);
      var st = _id("bgmMineState");
      if(st) st.textContent = ui.mineMsg || (ui.mine.length ? "" : "");
      ui.mine.forEach(function(it, i){
        var title = it.title || "未命名歌单";
        var sub = [it.creator || "", it.trackCount ? it.trackCount + " 首" : ""].filter(Boolean).join(" · ");
        var parts = rowShell(it.cover, title, sub);
        if(it.kind === "playlist") parts.acts.appendChild(_btn("打开歌单", "open-mine", {"data-idx": i}));
        else {
          parts.acts.appendChild(_btn("播放", "play-mine", {"data-idx": i}));
          parts.acts.appendChild(_btn("加入队列", "queue-mine", {"data-idx": i}));
        }
        box.appendChild(parts.row);
      });
    }
    renderQr();
  }
  function renderQr(){
    var box = _id("bgmQrBox");
    if(!box) return;
    _clear(box);
    var qr = ui.qr;
    if(!qr){
      if(ui.qrMsg) box.appendChild(_el("div", "bgm-kv", ui.qrMsg));
      return;
    }
    var imgUrl = "";
    if(qr.qrImage && safeQrImageUrl(qr.qrImage)) imgUrl = safeQrImageUrl(qr.qrImage);
    else if(qr.qrUrl && safeQrImageUrl(qr.qrUrl)) imgUrl = safeQrImageUrl(qr.qrUrl);
    if(imgUrl){
      var img = _el("img", "bgm-qr");
      img.src = imgUrl;
      img.alt = "登录二维码";
      img.loading = "lazy";
      if(typeof img.addEventListener === "function"){
        img.addEventListener("error", function(){ try{ img.remove(); }catch(e){} });
      }
      box.appendChild(img);
    } else {
      var texts = [];
      if(qr.qrImage) texts.push(qr.qrImage);
      if(qr.qrUrl && texts.indexOf(qr.qrUrl) < 0) texts.push(qr.qrUrl);
      if(!texts.length && qr.key) texts.push("登录 key：" + qr.key);
      texts.forEach(function(t){
        var d = _el("div", "bgm-qrlink", t);
        box.appendChild(d);
      });
    }
    if(ui.qrMsg) box.appendChild(_el("div", "bgm-kv bgm-state", ui.qrMsg));
  }

  /* ---------- 异步操作 ---------- */
  async function doSearch(){
    var B = getBgm();
    if(!B || ui.busy.search) return;
    var input = _id("bgmSearchQ");
    var q = input ? String(input.value || "").trim() : "";
    if(!q){ setErr("请输入搜索关键词"); return; }
    setErr("");
    ui.busy.search = true;
    _setDisabled("bgmSearchBtn", true, "搜索中…");
    ui.searchDone = false;
    ui.searchMsg = "搜索中…";
    ui.searchResults = [];
    renderSearch();
    try{
      var res = await RP_BGM.search(q, ui.searchType, {limit: 30});
      var list = Array.isArray(res) ? res : (res && Array.isArray(res.items) ? res.items : []);
      if(!list.length && ui.searchType === "song"){
        var fbList = await loadFallbackList(B);
        if(fbList.length){
          ui.searchResults = fbList;
          ui.searchDone = true;
          ui.searchMsg = "未找到网易云结果，已显示 CC0 兜底曲目";
          renderSearch();
          return;
        }
      }
      ui.searchResults = list;
      ui.searchDone = true;
      ui.searchMsg = list.length ? "" : "没有找到结果";
      renderSearch();
    }catch(e){
      ui.searchDone = true;
      ui.searchResults = [];
      if(ui.searchType === "song"){
        var fbOnErr = await loadFallbackList(B);
        if(fbOnErr.length){
          ui.searchResults = fbOnErr;
          ui.searchMsg = "搜索失败，已显示 CC0 兜底曲目";
          renderSearch();
          setErr("搜索失败，已切换 CC0 兜底");
          return;
        }
      }
      ui.searchMsg = "搜索失败";
      renderSearch();
      setErr("搜索失败：" + _err(e));
    }finally{
      ui.busy.search = false;
      _setDisabled("bgmSearchBtn", false, "搜索");
    }
  }
  async function doResolvePlaylist(rawInput){
    var B = getBgm();
    if(!B || ui.busy.playlist) return;
    var el = _id("bgmPlInput");
    var raw = rawInput != null ? String(rawInput) : (el ? String(el.value || "").trim() : "");
    if(!raw){ setErr("请粘贴歌单链接、分享文案或 ID"); return; }
    setErr("");
    ui.busy.playlist = true;
    _setDisabled("bgmPlBtn", true, "解析中…");
    ui.plMsg = "解析歌单中…";
    renderPlaylistState();
    try{
      var resolved = await RP_BGM.resolvePlaylist(raw);
      var pid = resolved && resolved.id ? resolved.id : "";
      if(!pid) throw new Error("未解析出歌单 ID");
      var pl = await RP_BGM.playlist(pid);
      if(resolved && resolved.title && (!pl || !pl.title)) pl.title = resolved.title;
      ui.playlist = pl;
      ui.plMsg = "";
      renderPlaylist();
    }catch(e){
      ui.plMsg = "歌单加载失败";
      renderPlaylistState();
      setErr("歌单解析失败：" + _err(e));
    }finally{
      ui.busy.playlist = false;
      _setDisabled("bgmPlBtn", false, "解析并打开");
    }
  }
  async function openPlaylistById(pid){
    var B = getBgm();
    if(!B || ui.busy.playlist) return;
    if(!pid){ setErr("缺少歌单 ID"); return; }
    setErr("");
    ui.busy.playlist = true;
    ui.plMsg = "加载歌单中…";
    renderPlaylistState();
    try{
      var pl = await RP_BGM.playlist(pid);
      ui.playlist = pl;
      ui.plMsg = "";
      renderPlaylist();
    }catch(e){
      ui.plMsg = "歌单加载失败";
      renderPlaylistState();
      setErr("加载歌单失败：" + _err(e));
    }finally{
      ui.busy.playlist = false;
    }
  }
  async function doDiscover(force){
    var B = getBgm();
    if(!B || ui.busy.discover) return;
    if(!force && ui.discoverLoaded) return;
    setErr("");
    ui.busy.discover = true;
    _setDisabled("bgmDisBtn", true, "加载中…");
    ui.disMsg = "加载中…";
    renderDiscover();
    try{
      var res = await RP_BGM.discover();
      var list = Array.isArray(res) ? res : (res && Array.isArray(res.items) ? res.items : []);
      ui.discover = list;
      ui.discoverLoaded = true;
      ui.disMsg = list.length ? "" : "暂无推荐内容";
      renderDiscover();
    }catch(e){
      ui.disMsg = "发现加载失败";
      renderDiscover();
      setErr("发现加载失败：" + _err(e));
    }finally{
      ui.busy.discover = false;
      _setDisabled("bgmDisBtn", false, "刷新");
    }
  }
  async function refreshAccount(){
    var B = getBgm();
    if(!B || ui.busy.account) return;
    ui.busy.account = true;
    try{
      var acc = await RP_BGM.account();
      ui.account = acc || {loggedIn: false, user: null};
      if(ui.account.loggedIn){
        ui.mineMsg = "加载我的歌单…";
        renderMine();
        await loadMine(ui.account);
      } else {
        ui.mine = [];
        ui.mineMsg = "";
        renderMine();
      }
    }catch(e){
      ui.account = {loggedIn: false, user: null};
      ui.mine = [];
      ui.mineMsg = "";
      renderMine();
      setErr("账号读取失败：" + _err(e));
    }finally{
      ui.busy.account = false;
    }
  }
  async function loadMine(acc){
    var B = getBgm();
    var list = [];
    if(acc && Array.isArray(acc.playlists)){
      list = acc.playlists.map(function(p){
        try{
          var item = Object.assign({}, p, {kind: "playlist"});
          return B && B.normalizeDiscoverItem ? B.normalizeDiscoverItem(item) : null;
        }catch(e){ return null; }
      }).filter(Boolean);
    } else if(B){
      try{
        var res = await RP_BGM.discover();
        var arr = Array.isArray(res) ? res : (res && Array.isArray(res.items) ? res.items : []);
        list = arr.filter(function(x){ return x && x.kind === "playlist"; });
      }catch(e){ list = []; }
    }
    ui.mine = list;
    ui.mineMsg = list.length ? "" : "暂无我的歌单";
    renderMine();
  }
  function stopQrPoll(){
    if(ui.pollTimer){ try{ clearTimeout(ui.pollTimer); }catch(e){} ui.pollTimer = 0; }
    ui.pollGen++;
  }
  function startQrPoll(key){
    stopQrPoll();
    var gen = ui.pollGen;
    var tick = async function(){
      if(gen !== ui.pollGen || !ui.open || !ui.qr) return;
      if(ui.busy.check){
        ui.pollTimer = setTimeout(tick, POLL_MS);
        return;
      }
      ui.busy.check = true;
      try{
        var r = await RP_BGM.loginCheck(key);
        if(gen !== ui.pollGen) return;
        var code = r && Number(r.code);
        var msg = (r && r.message) || "";
        if(code === 801) msg = msg || "请使用网易云音乐扫码";
        else if(code === 802) msg = msg || "已扫码，请在手机上确认";
        else if(code === 803) msg = msg || "登录成功";
        else if(code === 800) msg = msg || "二维码已过期";
        ui.qrMsg = msg || "等待扫码…";
        renderQr();
        if(code === 803){
          stopQrPoll();
          ui.qr = null;
          ui.qrMsg = "";
          renderQr();
          setNotice("登录成功");
          await refreshAccount();
          return;
        }
        if(code === 800){
          stopQrPoll();
          ui.qr = null;
          ui.qrMsg = "";
          renderQr();
          setErr("二维码已过期，请重新获取");
          return;
        }
      }catch(e){
        if(gen === ui.pollGen){
          ui.qrMsg = "登录状态查询失败：" + _err(e);
          renderQr();
        }
      }finally{
        ui.busy.check = false;
        if(gen === ui.pollGen && ui.open && ui.qr){
          ui.pollTimer = setTimeout(tick, POLL_MS);
        }
      }
    };
    ui.pollTimer = setTimeout(tick, 1200);
  }
  async function doQrLogin(){
    var B = getBgm();
    if(!B || ui.busy.qr) return;
    setErr("");
    setNotice("");
    ui.busy.qr = true;
    _setDisabled("bgmQrBtn", true, "获取中…");
    stopQrPoll();
    ui.qr = null;
    ui.qrMsg = "获取二维码中…";
    renderQr();
    try{
      var qr = await RP_BGM.loginQr();
      ui.qr = qr || null;
      ui.qrMsg = (qr && qr.key) ? "等待扫码…" : "未拿到登录 key，请稍后重试";
      renderQr();
      if(qr && qr.key) startQrPoll(qr.key);
    }catch(e){
      ui.qr = null;
      ui.qrMsg = "";
      renderQr();
      setErr("获取二维码失败：" + _err(e));
    }finally{
      ui.busy.qr = false;
      _setDisabled("bgmQrBtn", false, "扫码登录");
    }
  }
  async function doLogout(){
    var B = getBgm();
    if(!B || ui.busy.logout) return;
    setErr("");
    ui.busy.logout = true;
    _setDisabled("bgmOutBtn", true, "登出中…");
    stopQrPoll();
    try{
      await RP_BGM.logout();
      ui.account = {loggedIn: false, user: null};
      ui.mine = [];
      ui.mineMsg = "";
      ui.qr = null;
      ui.qrMsg = "";
      renderMine();
      setNotice("已登出");
    }catch(e){
      setErr("登出失败：" + _err(e));
    }finally{
      ui.busy.logout = false;
      _setDisabled("bgmOutBtn", false, "登出");
    }
  }

  /* ---------- 播放操作 ---------- */
  function explainSongError(track, err){
    var m = _err(err);
    if(!track || !track.id) return Promise.resolve(m);
    return RP_BGM.song(track.id).then(function(info){
      if(info && info.reason) return String(info.reason);
      return m;
    }).catch(function(){ return m; });
  }
  /* MediaSession：元数据/播放态同步与系统媒体键注册；无 mediaSession 环境全部静默 no-op。 */
  function syncMediaSessionNow(stopped, info){
    var B = getBgm();
    if(!B) return;
    var tr = null;
    try{ tr = B.currentTrack(B.loadState()); }catch(e){ tr = null; }
    try{
      if(typeof B.setMediaSessionMetadata === "function") B.setMediaSessionMetadata(tr);
    }catch(e){}
    var cur = info;
    if(!cur){ try{ cur = B.getPlaybackInfo(); }catch(e){ cur = null; } }
    var state = (cur && cur.playing) ? "playing" : (stopped ? "none" : "paused");
    try{
      if(typeof B.setMediaSessionPlaybackState === "function") B.setMediaSessionPlaybackState(state);
    }catch(e){}
  }
  function setupMediaSessionActions(){
    var B = getBgm();
    if(!B || typeof B.bindMediaSessionActions !== "function") return;
    var handlers = {};
    var wrap = function(fn){
      return function(){
        userTouch();
        return runPlayer(fn);
      };
    };
    if(typeof B.resume === "function") handlers.play = wrap(function(){ return B.resume(); });
    if(typeof B.pause === "function") handlers.pause = wrap(function(){ return B.pause(); });
    if(typeof B.next === "function") handlers.nexttrack = wrap(function(){ return B.next(); });
    if(typeof B.prev === "function") handlers.previoustrack = wrap(function(){ return B.prev(); });
    if(!Object.keys(handlers).length) return;
    try{ B.bindMediaSessionActions(handlers); }catch(e){}
  }
  function applyPlayResult(res, stopped){
    if(!res) return;
    if(res.needsGesture){
      setNotice("自动播放被系统拦截，点一下播放继续。");
    } else if(res.error){
      setErr("播放失败：" + res.error);
    } else {
      setNotice("");
    }
    var stopState = !!stopped || !!(res && (res.stopped || res.error || res.ok === false));
    try{ syncMediaSessionNow(stopState, res); }catch(e){}
    renderNow();
    renderQueue();
    syncMiniBar();
  }
  async function runPlayer(fn){
    setErr("");
    try{
      var r = await fn();
      applyPlayResult(r);
      return r;
    }catch(e){
      setErr("播放失败：" + _err(e));
      renderNow();
      syncMiniBar();
      return null;
    }
  }
  function queueSingle(track){
    var B = getBgm();
    if(!B || !track) return;
    var st = B.addTrack(B.loadState(), track);
    B.saveState(st);
    renderQueue();
    syncMiniBar();
    setNotice("已加入队列：" + (track.title || "未命名"));
  }
  function queueTracks(tracks){
    var B = getBgm();
    if(!B || !Array.isArray(tracks) || !tracks.length) return;
    var st = B.addTracks(B.loadState(), tracks);
    B.saveState(st);
    renderQueue();
    syncMiniBar();
    setNotice("已加入 " + tracks.length + " 首到队列");
  }
  async function playManualFallback(B, track){
    if(!B || !track) return false;
    var mood = track.mood || track.title || track.artist || "";
    var fbTrack = await pickFallbackTrack(B, mood);
    if(!fbTrack || fbTrack.id === track.id) return false;
    var fbState = B.addTrack(B.loadState(), fbTrack);
    B.saveState(fbState);
    var fbIdx = -1;
    for(var i = 0; i < fbState.queue.length; i++){
      if(fbState.queue[i].id === fbTrack.id){ fbIdx = i; break; }
    }
    if(fbIdx < 0) return false;
    renderQueue();
    setErr("");
    var fbRes = await runPlayer(function(){ return RP_BGM.playAt(fbIdx); });
    if(fbRes && !fbRes.error){
      ui.autoMsg = "";
      setNotice("原曲不可播，已切换 CC0 兜底：" + (fbTrack.title || "未命名"));
      try{ renderNow(); }catch(e){}
      syncMiniBar();
      return true;
    }
    return false;
  }
  async function playSingle(track){
    var B = getBgm();
    if(!B || !track) return;
    userTouch();
    var st = B.addTrack(B.loadState(), track);
    B.saveState(st);
    var idx = 0;
    for(var i = 0; i < st.queue.length; i++){
      if(st.queue[i].id === track.id){ idx = i; break; }
    }
    renderQueue();
    var res = await runPlayer(function(){ return RP_BGM.playAt(idx); });
    if(res) return;
    /* 手动点了 VIP/无版权曲：确认确实不可播后，用同名钢琴/纯音乐可播版本兜底。 */
    var info = null;
    try{ info = await RP_BGM.song(track.id); }catch(e){ info = null; }
    if(!info || info.playable !== false) return;
    var A = getAuto();
    var alt = null;
    if(A && typeof A.resolveSelection === "function"){
      var probeFn = null;
      if(typeof B.song === "function"){
        probeFn = async function(tr){
          try{ var sres = await B.song(tr && tr.id); return !!(sres && sres.playable); }
          catch(e){ return false; }
        };
      }
      try{ alt = await A.resolveSelection({title: track.title, artist: track.artist}, {probeFn: probeFn}); }
      catch(e){ alt = null; }
    }
    if(!alt || !alt.track || alt.track.id === track.id){
      await playManualFallback(B, track);
      return;
    }
    var altTrack = alt.track;
    var st2 = B.addTrack(B.loadState(), altTrack);
    B.saveState(st2);
    var idx2 = -1;
    for(var j = 0; j < st2.queue.length; j++){
      if(st2.queue[j].id === altTrack.id){ idx2 = j; break; }
    }
    if(idx2 < 0) return;
    renderQueue();
    setErr("");
    var res2 = await runPlayer(function(){ return RP_BGM.playAt(idx2); });
    if(res2 && !res2.error){
      ui.autoMsg = "";
      setNotice("原曲不可播，已切换可播版本：" + (altTrack.title || "未命名"));
      try{ renderNow(); }catch(e){}
      syncMiniBar();
      return;
    }
    await playManualFallback(B, track);
  }

  function onPanelClick(ev){
    var target = ev.target;
    var actEl = (target && target.closest) ? target.closest("[data-bgm-act]") : null;
    if(!actEl) return;
    var act = actEl.getAttribute("data-bgm-act");
    var B = getBgm();
    if(!B) return;
    if(act === "close"){ closeBgmPanel(); return; }
    if(act === "auto-unlock"){
      var A = getAuto();
      var scope = currentChatScope();
      try{ if(A && typeof A.unlock === "function" && scope) A.unlock(scope); }catch(e){}
      try{ if(A && typeof A.setEnabled === "function") A.setEnabled(true); }catch(e){}
      ui.autoMsg = "";
      renderAutoState();
      renderNow();
      syncMiniBar();
      setNotice("已恢复自动配乐");
      return;
    }
    if(act === "stype"){
      var t = actEl.getAttribute("data-type");
      if(t === "playlist" || t === "song"){
        ui.searchType = t;
        ui.searchResults = [];
        ui.searchDone = false;
        ui.searchMsg = "";
        renderSearchType();
        renderSearch();
      }
      return;
    }
    if(act === "search"){ doSearch(); return; }
    if(act === "resolve-pl"){ doResolvePlaylist(); return; }
    if(act === "discover"){ doDiscover(true); return; }
    if(act === "qr"){ doQrLogin(); return; }
    if(act === "logout"){ doLogout(); return; }
    if(act === "save-cfg"){
      var baseEl = _id("bgmBase"), tokenEl = _id("bgmToken");
      var saved = RP_BGM.saveCfg({
        base: baseEl ? baseEl.value : "",
        token: tokenEl ? tokenEl.value : ""
      });
      var stEl = _id("bgmCfgState");
      if(stEl) stEl.textContent = "已保存：" + (saved.base || "");
      if(baseEl) baseEl.value = saved.base || "";
      if(tokenEl) tokenEl.value = saved.token || "";
      setNotice("设置已保存");
      return;
    }
    var idx = parseInt(actEl.getAttribute("data-idx") || "-1", 10);
    if(act === "toggle"){
      userTouch();
      runPlayer(function(){ return RP_BGM.toggle(); });
      return;
    }
    if(act === "prev"){
      userTouch();
      runPlayer(function(){ return RP_BGM.prev(); });
      return;
    }
    if(act === "next"){
      userTouch();
      runPlayer(function(){ return RP_BGM.next(); });
      return;
    }
    if(act === "stop"){
      userTouch();
      var info0 = RP_BGM.stop();
      applyPlayResult(info0, true);
      return;
    }
    if(act === "mode"){
      userTouch();
      var mode = actEl.getAttribute("data-mode");
      var nextState = RP_BGM.setMode(RP_BGM.loadState(), mode);
      RP_BGM.saveState(nextState);
      renderNow();
      return;
    }
    if(act === "play-q" && idx >= 0){
      userTouch();
      runPlayer(function(){ return RP_BGM.playAt(idx); });
      return;
    }
    if(act === "rm-q"){
      userTouch();
      var id = actEl.getAttribute("data-id") || "";
      var cur = RP_BGM.currentTrack(RP_BGM.loadState());
      var wasCur = !!(cur && cur.id === id);
      var info1 = RP_BGM.getPlaybackInfo();
      RP_BGM.saveState(RP_BGM.removeTrack(RP_BGM.loadState(), id));
      if(wasCur && info1.playing){
        RP_BGM.stop();
        try{ syncMediaSessionNow(true); }catch(e){}
      } else if(wasCur){
        try{ syncMediaSessionNow(false); }catch(e){}
      }
      renderQueue();
      renderNow();
      syncMiniBar();
      return;
    }
    if(act === "clear-q"){
      userTouch();
      RP_BGM.stop();
      RP_BGM.saveState(RP_BGM.clearQueue(RP_BGM.loadState()));
      try{ syncMediaSessionNow(true); }catch(e){}
      renderQueue();
      renderNow();
      syncMiniBar();
      return;
    }
    if(act === "play-search" || act === "queue-search"){
      if(act === "queue-search"){ userTouch(); queueSingle(ui.searchResults[idx]); }
      else playSingle(ui.searchResults[idx]);
      return;
    }
    if(act === "open-search-pl"){
      var pl0 = ui.searchResults[idx];
      if(pl0) openPlaylistById(pl0.id);
      return;
    }
    if(act === "play-all-pl"){
      var tracks = ui.playlist && Array.isArray(ui.playlist.tracks) ? ui.playlist.tracks : [];
      if(!tracks.length){ setErr("歌单没有可播放的曲目"); return; }
      userTouch();
      runPlayer(function(){ return RP_BGM.playQueue(tracks, 0); });
      return;
    }
    if(act === "queue-all-pl"){
      userTouch();
      queueTracks(ui.playlist && ui.playlist.tracks);
      return;
    }
    if(act === "play-pl" || act === "queue-pl"){
      var tr0 = ui.playlist && ui.playlist.tracks ? ui.playlist.tracks[idx] : null;
      if(act === "queue-pl"){ userTouch(); queueSingle(tr0); }
      else playSingle(tr0);
      return;
    }
    if(act === "open-dis" || act === "play-dis" || act === "queue-dis"){
      var it0 = ui.discover[idx];
      if(!it0) return;
      if(act === "open-dis"){ openPlaylistById(it0.id); return; }
      if(act === "queue-dis"){ userTouch(); queueSingle(it0); return; }
      playSingle(it0);
      return;
    }
    if(act === "open-mine" || act === "play-mine" || act === "queue-mine"){
      var it1 = ui.mine[idx];
      if(!it1) return;
      if(act === "open-mine"){ openPlaylistById(it1.id); return; }
      if(act === "queue-mine"){ userTouch(); queueSingle(it1); return; }
      playSingle(it1);
      return;
    }
  }
  function onPanelInput(ev){
    var t = ev.target;
    if(!t) return;
    if(t.id === "bgmAutoOn"){
      var A = getAuto();
      try{ if(A && typeof A.setEnabled === "function") A.setEnabled(!!t.checked); }catch(e){}
      if(!t.checked){ ui.autoPending = null; ui.autoMsg = ""; }
      try{ renderAutoState(); }catch(e){}
      try{ syncMiniBar(); }catch(e){}
      setNotice(t.checked ? "自动配乐已开启" : "自动配乐已关闭");
      return;
    }
    var B = getBgm();
    if(!B) return;
    if(t.id === "bgmVol"){
      userTouch();
      var nv = RP_BGM.setVolume(Number(t.value) / 100);
      var vt = _id("bgmVolTxt");
      if(vt) vt.textContent = Math.round((Number(nv) || 0) * 100) + "%";
    } else if(t.id === "bgmSeek"){
      userTouch();
      var s = RP_BGM.seek(Number(t.value));
      var cur = _id("bgmCur");
      if(cur) cur.textContent = _fmtDur(s);
    }
  }
  function onPanelKeydown(ev){
    if(ev.key === "Enter" && ev.target){
      if(ev.target.id === "bgmSearchQ"){ ev.preventDefault(); doSearch(); }
      else if(ev.target.id === "bgmPlInput"){ ev.preventDefault(); doResolvePlaylist(); }
    }
  }

  /* ---------- 打开 / 关闭 ---------- */
  function openBgmPanel(){
    var B = getBgm();
    if(!B){ return; }
    ensurePanel();
    var root = _id(PANEL_ID);
    if(!root) return;
    ui.open = true;
    root.classList.add("on");
    root.setAttribute("aria-hidden", "false");
    syncMiniBar();
    renderSearchType();
    renderSearch();
    renderPlaylist();
    renderDiscover();
    renderMine();
    renderQueue();
    renderNow();
    fillCfgInputs();
    doDiscover(false);
    refreshAccount();
  }
  function closeBgmPanel(){
    var root = _id(PANEL_ID);
    ui.open = false;
    stopQrPoll();
    ui.qr = null;
    ui.qrMsg = "";
    if(root){
      root.classList.remove("on");
      root.setAttribute("aria-hidden", "true");
    }
    syncMiniBar();
  }
  function toggleBgmPanel(){
    if(ui.open) closeBgmPanel();
    else openBgmPanel();
  }

  /* ---------- 聊天迷你条 / 设置入口注入 ---------- */
  /* 迷你条只挂在浮生小助手的槽位里，不再全局 fixed 浮层。 */
  function ensureMiniBar(){
    var mini = _id(MINI_ID);
    if(mini) return mini;
    if(typeof document === "undefined" || !document || typeof document.getElementById !== "function") return null;
    var slot = document.getElementById("asst_bgm_slot");
    if(!slot) return null;
    mini = _el("div", "bgm-mini");
    mini.id = MINI_ID;
    mini.innerHTML =
      '<button type="button" class="bgm-mini-main" data-bgm-act="open" aria-label="打开背景音乐">'
      + '<span class="bgm-mini-ico" aria-hidden="true">♪</span>'
      + '<span class="bgm-mini-title" id="bgmMiniTitle">背景音乐</span></button>'
      + '<button type="button" class="bgm-mini-auto hidden" id="bgmMiniAuto" data-bgm-act="mini-auto" aria-label="播放角色选曲">▶</button>'
      + '<button type="button" class="bgm-mini-btn" data-bgm-act="mini-toggle" aria-label="播放或暂停">▶</button>'
      + '<button type="button" class="bgm-mini-btn" data-bgm-act="mini-next" aria-label="下一首">⏭</button>';
    mini.addEventListener("click", function(ev){
      var target = ev.target;
      var b = (target && target.closest) ? target.closest("[data-bgm-act]") : null;
      if(!b) return;
      var act = b.getAttribute("data-bgm-act");
      if(act === "open"){
        try{ if(typeof closeAssistant === "function") closeAssistant(); }catch(e){}
        openBgmPanel();
        return;
      }
      if(act === "mini-auto"){ playAutoPending(); return; }
      if(act === "mini-toggle"){
        userTouch();
        runPlayer(function(){ return RP_BGM.toggle(); });
        return;
      }
      if(act === "mini-next"){
        userTouch();
        runPlayer(function(){ return RP_BGM.next(); });
        return;
      }
    });
    slot.appendChild(mini);
    return mini;
  }
  function syncMiniBar(){
    var B = getBgm();
    if(!B){
      var oldMini = _id(MINI_ID);
      if(oldMini) oldMini.classList.add("hidden");
      return;
    }
    if(typeof document === "undefined" || !document || !document.body){
      if(!ui.waitDom){
        ui.waitDom = true;
        try{
          document.addEventListener("DOMContentLoaded", function(){
            ui.waitDom = false;
            try{ syncMiniBar(); }catch(e){}
          }, {once: true});
        }catch(e){ ui.waitDom = false; }
      }
      return;
    }
    var slot = document.getElementById("asst_bgm_slot");
    var mini = slot ? ensureMiniBar() : null;
    if(!mini){
      var dead = _id(MINI_ID);
      if(dead) dead.classList.add("hidden");
      return;
    }
    var st = B.loadState();
    var tr = B.currentTrack(st);
    if(!tr || ui.open){
      mini.classList.add("hidden");
      return;
    }
    mini.classList.remove("hidden");
    var title = _id("bgmMiniTitle");
    if(title) title.textContent = tr.title ? (tr.title || "未命名") : "未命名";
    var autoBtn = _id("bgmMiniAuto");
    if(autoBtn){
      if(ui.autoPending && ui.autoPending.title){
        autoBtn.textContent = "▶ 角色选曲：" + ui.autoPending.title;
        autoBtn.classList.remove("hidden");
      } else {
        autoBtn.textContent = "▶";
        autoBtn.classList.add("hidden");
      }
    }
    var info = B.getPlaybackInfo();
    var toggle = mini.querySelector ? mini.querySelector("[data-bgm-act='mini-toggle']") : null;
    if(toggle){
      toggle.textContent = info.playing ? "⏸" : "▶";
      toggle.setAttribute("aria-label", info.playing ? "暂停" : "播放");
    }
    var nextBtn = mini.querySelector ? mini.querySelector("[data-bgm-act='mini-next']") : null;
    if(nextBtn) nextBtn.setAttribute("aria-label", "下一首");
  }
  function ensureSettingsEntry(){
    if(_id(ENTRY_ID)) return;
    var view = _id("view");
    if(!view || !_id("set_q")) return;
    var card = _el("div", "setcard");
    card.id = ENTRY_ID;
    card.appendChild(_el("h3", null, "背景音乐"));
    card.appendChild(_el("div", "kv", "搜索 / 歌单 / 发现 / 队列；关掉面板音乐继续播放，刷新后恢复队列但不自动播放。"));
    var row = _el("div", "btnrow");
    var btn = _el("button", "btn ghost", "🎵 打开背景音乐");
    btn.type = "button";
    btn.addEventListener("click", function(){ openBgmPanel(); });
    row.appendChild(btn);
    card.appendChild(row);
    var search = view.querySelector ? view.querySelector(".searchwrap") : null;
    if(search && search.parentNode === view) view.insertBefore(card, search.nextSibling);
    else if(view.firstChild) view.insertBefore(card, view.firstChild);
    else view.appendChild(card);
  }
  function scheduleMiniSync(){
    if(ui.miniTimer) return;
    var run = function(){
      ui.miniTimer = 0;
      try{ syncMiniBar(); }catch(e){}
      try{ ensureSettingsEntry(); }catch(e){}
    };
    try{ ui.miniTimer = setTimeout(run, 0); }
    catch(e){ run(); }
  }
  function setupObserver(){
    if(typeof MutationObserver !== "function") return;
    var view = _id("view");
    if(!view) return;
    try{
      var obs = new MutationObserver(function(){ scheduleMiniSync(); });
      obs.observe(view, {childList: true, subtree: true});
    }catch(e){}
  }

  /* ---------- 全局导出与初始化 ---------- */
  window.openBgmPanel = openBgmPanel;
  window.bgmAssistantMount = function(){ try{ syncMiniBar(); }catch(e){} };
  window.bgPanel = {
    open: openBgmPanel,
    close: closeBgmPanel,
    toggle: toggleBgmPanel,
    refresh: function(){
      renderNow();
      renderQueue();
      renderSearch();
      renderPlaylist();
      renderDiscover();
      renderMine();
      syncMiniBar();
    }
  };
  try{
    if(typeof document !== "undefined" && document && typeof document.addEventListener === "function"){
      document.addEventListener("keydown", function(ev){
        if(ev && ev.key === "Escape" && ui.open) closeBgmPanel();
      });
    }
  }catch(e){}
  try{
    var B0 = getBgm();
    if(B0 && typeof RP_BGM.onStateChange === "function"){
      RP_BGM.onStateChange(function(info){
        var sig = (info && info.playing ? "1" : "0") + ":" + (info ? info.index : -1) + ":" + (info && info.needsGesture ? "1" : "0");
        try{
          var Bm = getBgm();
          if(Bm && typeof Bm.setMediaSessionMetadata === "function"){
            Bm.setMediaSessionMetadata(Bm.currentTrack(Bm.loadState()));
          }
          if(info && info.playing && Bm && typeof Bm.setMediaSessionPlaybackState === "function"){
            Bm.setMediaSessionPlaybackState("playing");
          }
        }catch(e){}
        if(sig !== ui.lastSig){
          ui.lastSig = sig;
          try{ if(ui.open){ renderNow(); renderQueue(); } }catch(e){}
          try{ syncMiniBar(); }catch(e){}
        } else {
          try{ if(ui.open) updateNowTime(info || {}); }catch(e){}
        }
      });
    }
  }catch(e){}
  try{ setupMediaSessionActions(); }catch(e){}
  try{
    var Bm0 = getBgm();
    if(Bm0 && typeof Bm0.setMediaSessionMetadata === "function"){
      var trm0 = Bm0.currentTrack(Bm0.loadState());
      if(trm0) Bm0.setMediaSessionMetadata(trm0);
    }
  }catch(e){}
  /* 只监听内部模型选曲事件；detail 里的 title/artist 只走 resolveSelection 搜索与 textContent 展示。 */
  try{
    if(typeof window !== "undefined" && window && typeof window.addEventListener === "function"){
      window.addEventListener("fs:bgm-choice", function(ev){
        try{ handleBgmChoice(ev && ev.detail); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      });
    }
  }catch(e){}
  try{ renderAutoState(); }catch(e){}
  try{ setupObserver(); }catch(e){}
  try{ syncMiniBar(); }catch(e){}
})();
