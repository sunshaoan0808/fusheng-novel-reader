/* RP_BGM — 背景音乐：配置/队列纯状态函数 + 音乐网关请求 + 播放器控制。
 * UMD/CommonJS，同时挂 globalThis.RP_BGM；纯 Node 可测，无 DOM 时自动降级。
 * 存储：nd_rp_bgm_cfg_v1 {base,token}；nd_rp_bgm_v1 {version:1,queue,index,mode,volume,updatedAt}。
 * 不执行远程 JS；所有远程文本由调用方（app_bgm.js）esc/textContent 后展示。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(typeof globalThis !== "undefined") globalThis.RP_BGM = api;
  else if(root) root.RP_BGM = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";

  var CFG_KEY = "nd_rp_bgm_cfg_v1";
  var STATE_KEY = "nd_rp_bgm_v1";
  var DEFAULT_BASE = "https://fusheng.claw.ssan.me/__music";
  var MODES = ["list", "one", "shuffle"];

  var storageOverride = null;
  var fetchOverride = null;
  var navigatorOverride = null;
  var hasNavigatorOverride = false;
  var mediaSessionOverride = null;
  var hasMediaSessionOverride = false;

  function _str(v){ return v == null ? "" : String(v); }
  function _trim(v){ return _str(v).trim(); }
  function _num(v){ var n = Number(v); return isFinite(n) ? n : 0; }
  function _now(){ try{ return new Date().toISOString(); }catch(e){ return ""; } }
  function _ls(){
    if(storageOverride) return storageOverride;
    try{ return (root && root.localStorage) || null; }catch(e){ return null; }
  }
  function _fetchFn(){
    if(typeof fetchOverride === "function") return fetchOverride;
    try{ return (root && typeof root.fetch === "function") ? root.fetch.bind(root) : null; }catch(e){ return null; }
  }
  function _navigator(){
    if(hasNavigatorOverride) return navigatorOverride || null;
    try{ return (root && root.navigator) || null; }catch(e){ return null; }
  }
  function _mediaSession(){
    if(hasMediaSessionOverride) return mediaSessionOverride || null;
    var nav = _navigator();
    try{ return (nav && nav.mediaSession) || null; }catch(e){ return null; }
  }
  function _sanitize(msg, token){
    var s = _str(msg || "");
    var t = _str(token || "");
    if(t && s.indexOf(t) >= 0) s = s.split(t).join("***");
    return s;
  }
  function _errMsg(e){
    if(!e) return "";
    if(typeof e === "string") return e;
    return _str(e.message || e.error || e.reason || "");
  }
  function _mergeOpts(a, b){
    var out = {};
    a = a || {};
    b = b || {};
    Object.keys(a).forEach(function(k){ out[k] = a[k]; });
    Object.keys(b).forEach(function(k){ out[k] = b[k]; });
    return out;
  }
  function _withItems(arr){
    try{ Object.defineProperty(arr, "items", {value: arr, enumerable: false, configurable: true}); }catch(e){}
    return arr;
  }
  function _withHidden(obj, key, value){
    try{ Object.defineProperty(obj, key, {value: value, enumerable: false, configurable: true}); }catch(e){}
    return obj;
  }

  /* ================= 配置 ================= */
  function defaultCfg(){ return {base: DEFAULT_BASE, token: ""}; }
  function normalizeCfg(raw){
    var src = (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
    var base = _trim(src.base);
    if(!base) base = DEFAULT_BASE;
    base = base.replace(/\/+$/, "");
    return {base: base, token: _trim(src.token)};
  }
  function loadCfg(){
    try{
      var ls = _ls();
      var raw = ls ? ls.getItem(CFG_KEY) : null;
      if(!raw) return defaultCfg();
      var v = (typeof raw === "string") ? JSON.parse(raw) : raw;
      return normalizeCfg(v);
    }catch(e){ return defaultCfg(); }
  }
  function saveCfg(cfg){
    var out = normalizeCfg(cfg);
    try{
      var ls = _ls();
      if(ls) ls.setItem(CFG_KEY, JSON.stringify(out));
    }catch(e){ /* 存储不可用时不阻断 */ }
    return out;
  }

  /* ================= 队列状态（纯函数） ================= */
  function emptyState(){
    return {version: 1, queue: [], index: -1, mode: "list", volume: 0.7, updatedAt: ""};
  }
  function normalizeTrack(t){
    if(!t || typeof t !== "object" || Array.isArray(t)) return null;
    var id = _trim(t.id != null ? t.id : (t.songId != null ? t.songId : t.trackId));
    if(!id) return null;
    var rawArtist = t.artist != null ? t.artist : (t.artists != null ? t.artists : "");
    var artist = Array.isArray(rawArtist)
      ? rawArtist.map(function(x){ return _trim(x); }).filter(Boolean).join(" / ")
      : _trim(rawArtist);
    var rawTitle = t.title != null ? t.title : (t.name != null ? t.name : "");
    var rawAlbum = t.album != null ? t.album : "";
    var rawCover = t.cover != null ? t.cover : (t.coverUrl != null ? t.coverUrl : "");
    var dur = Number(t.duration);
    if(!isFinite(dur) || dur < 0) dur = 0;
    var out = {
      id: id,
      title: _trim(rawTitle),
      artist: artist,
      album: _trim(rawAlbum),
      cover: _trim(rawCover),
      duration: dur
    };
    var rawUrl = _trim(t.url != null ? t.url : (t.playUrl != null ? t.playUrl : ""));
    if(rawUrl) out.url = rawUrl;
    var rawLicense = _trim(t.license);
    if(rawLicense) out.license = rawLicense;
    var rawMood = _trim(t.mood != null ? t.mood : (t.category != null ? t.category : ""));
    if(rawMood) out.mood = rawMood;
    return out;
  }
  function _normalizePlaylistRef(p){
    if(!p || typeof p !== "object" || Array.isArray(p)) return null;
    var nested = (p.playlist && typeof p.playlist === "object" && !Array.isArray(p.playlist)) ? p.playlist : null;
    var id = _trim(p.id != null ? p.id : (p.playlistId != null ? p.playlistId : (nested && nested.id != null ? nested.id : "")));
    if(!id) return null;
    var src = nested || p;
    var title = _trim(src.title != null ? src.title : (src.name != null ? src.name : ""));
    var cover = _trim(src.cover != null ? src.cover : (src.coverUrl != null ? src.coverUrl : ""));
    var tcRaw = src.trackCount != null ? src.trackCount : (src.songCount != null ? src.songCount : (src.track_count != null ? src.track_count : 0));
    var tc = Number(tcRaw);
    if(!isFinite(tc) || tc < 0) tc = 0;
    var creator = "";
    if(src.creator != null && typeof src.creator === "object") creator = _trim(src.creator.nickname || src.creator.name || "");
    else if(src.creator != null) creator = _trim(src.creator);
    else if(src.nickname != null) creator = _trim(src.nickname);
    return {id: id, title: title, cover: cover, trackCount: tc, creator: creator};
  }
  function normalizeDiscoverItem(raw){
    if(!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var kind = _trim(raw.kind || raw._type || raw.type).toLowerCase();
    if(kind !== "song" && kind !== "playlist"){
      if(raw.trackCount != null || raw.songCount != null || raw.tracks || raw.playlistId != null || raw.creator != null)
        kind = "playlist";
      else if(raw.artist != null || raw.album != null || raw.duration != null || raw.songId != null)
        kind = "song";
      else
        kind = "song";
    }
    if(kind === "playlist"){
      var pl = _normalizePlaylistRef(raw);
      if(!pl) return null;
      return {kind: "playlist", id: pl.id, title: pl.title, cover: pl.cover, trackCount: pl.trackCount, creator: pl.creator};
    }
    var tr = normalizeTrack(raw);
    if(!tr) return null;
    return {kind: "song", id: tr.id, title: tr.title, artist: tr.artist, album: tr.album, cover: tr.cover, duration: tr.duration};
  }
  function normalizeState(raw){
    var src = (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
    var out = emptyState();
    var rawQueue = Array.isArray(src.queue) ? src.queue : [];
    var seen = {};
    for(var i = 0; i < rawQueue.length; i++){
      var tr = normalizeTrack(rawQueue[i]);
      if(!tr || seen[tr.id]) continue;
      seen[tr.id] = 1;
      out.queue.push(tr);
    }
    var idx = Number(src.index);
    if(!isFinite(idx)) idx = -1;
    idx = Math.trunc(idx);
    if(!out.queue.length) idx = -1;
    else if(idx < 0 || idx >= out.queue.length) idx = -1;
    out.index = idx;
    out.mode = (MODES.indexOf(_trim(src.mode)) >= 0) ? _trim(src.mode) : "list";
    var hasVol = (typeof src.volume === "number" && isFinite(src.volume))
      || (typeof src.volume === "string" && src.volume.trim() !== "" && isFinite(Number(src.volume)));
    if(hasVol){
      var vol = Number(src.volume);
      out.volume = Math.max(0, Math.min(1, vol));
    } else {
      out.volume = 0.7;
    }
    out.updatedAt = _str(src.updatedAt);
    return out;
  }
  function loadState(){
    try{
      var ls = _ls();
      var raw = ls ? ls.getItem(STATE_KEY) : null;
      if(!raw) return emptyState();
      var v = (typeof raw === "string") ? JSON.parse(raw) : raw;
      return normalizeState(v);
    }catch(e){ return emptyState(); }
  }
  function saveState(state){
    var out = normalizeState(state);
    try{
      var ls = _ls();
      if(ls) ls.setItem(STATE_KEY, JSON.stringify(out));
    }catch(e){ /* ignore */ }
    return out;
  }
  function clearState(){
    try{
      var ls = _ls();
      if(ls) ls.removeItem(STATE_KEY);
    }catch(e){ /* ignore */ }
    return emptyState();
  }

  function addTrack(state, track){
    var st = normalizeState(state);
    var tr = normalizeTrack(track);
    if(!tr) return st;
    for(var i = 0; i < st.queue.length; i++){
      if(st.queue[i].id === tr.id) return st;
    }
    st.queue.push(tr);
    return st;
  }
  function addTracks(state, tracks){
    var st = normalizeState(state);
    if(!Array.isArray(tracks)) return st;
    var cur = st;
    for(var i = 0; i < tracks.length; i++) cur = addTrack(cur, tracks[i]);
    return cur;
  }
  function removeTrack(state, id){
    var st = normalizeState(state);
    var sid = _trim(id);
    var ri = -1;
    for(var i = 0; i < st.queue.length; i++){
      if(st.queue[i].id === sid){ ri = i; break; }
    }
    if(ri < 0) return st;
    var cur = st.index;
    var q = st.queue.slice();
    q.splice(ri, 1);
    var ni = cur;
    if(!q.length) ni = -1;
    else if(cur < 0) ni = -1;
    else if(ri < cur) ni = cur - 1;
    else if(ri === cur) ni = (cur >= q.length) ? q.length - 1 : cur;
    if(ni >= q.length) ni = q.length - 1;
    if(ni < -1) ni = -1;
    st.queue = q;
    st.index = ni;
    return st;
  }
  function clearQueue(state){
    var st = normalizeState(state);
    st.queue = [];
    st.index = -1;
    return st;
  }
  function setMode(state, mode){
    var st = normalizeState(state);
    var m = _trim(mode);
    if(MODES.indexOf(m) >= 0) st.mode = m;
    return st;
  }
  function setVolumeState(state, v){
    var st = normalizeState(state);
    if(v == null || v === "") return st;
    var n = Number(v);
    if(!isFinite(n)) return st;
    st.volume = Math.max(0, Math.min(1, n));
    return st;
  }
  function setIndex(state, i){
    var st = normalizeState(state);
    if(!st.queue.length){ st.index = -1; return st; }
    var n = Number(i);
    if(!isFinite(n) || n < 0){ st.index = -1; return st; }
    st.index = Math.max(0, Math.min(st.queue.length - 1, Math.trunc(n)));
    return st;
  }
  function currentTrack(state){
    var st = normalizeState(state);
    if(st.index < 0 || st.index >= st.queue.length) return null;
    var t = st.queue[st.index];
    var out = {id: t.id, title: t.title, artist: t.artist, album: t.album, cover: t.cover, duration: t.duration};
    if(t.url) out.url = t.url;
    if(t.license) out.license = t.license;
    if(t.mood) out.mood = t.mood;
    return out;
  }

  /* ================= MediaSession 适配（纯函数 / 无环境静默 no-op） ================= */
  var MEDIA_ACTIONS = ["play", "pause", "nexttrack", "previoustrack"];
  function _safeMediaArtworkUrl(url){
    var s = _trim(url);
    if(!s) return "";
    if(/^https?:\/\//i.test(s) || /^data:image\//i.test(s) || s.charAt(0) === "/") return s;
    return "";
  }
  function buildMediaMetadata(track){
    if(!track || typeof track !== "object" || Array.isArray(track)) return null;
    var tr = normalizeTrack(track);
    if(!tr){
      /* 轻量曲目对象（无 id）也可生成元数据，不编造任何缺失字段。 */
      var rawArtist = track.artist != null ? track.artist : (track.artists != null ? track.artists : "");
      var artist = Array.isArray(rawArtist)
        ? rawArtist.map(function(x){ return _trim(x); }).filter(Boolean).join(" / ")
        : _trim(rawArtist);
      var rawTitle = track.title != null ? track.title : (track.name != null ? track.name : "");
      var rawCover = track.cover != null ? track.cover : (track.coverUrl != null ? track.coverUrl : "");
      tr = {title: _trim(rawTitle), artist: artist, cover: _trim(rawCover)};
    }
    var out = {title: tr.title || "", artist: tr.artist || ""};
    var cover = _safeMediaArtworkUrl(tr.cover);
    if(cover) out.artwork = [{src: cover}];
    return out;
  }
  function setMediaSessionMetadata(track){
    var ms = _mediaSession();
    if(!ms) return false;
    var data = buildMediaMetadata(track);
    var meta = null;
    if(data){
      meta = data;
      var MM = root && root.MediaMetadata;
      if(typeof MM === "function"){
        try{ meta = new MM(data); }catch(e){ meta = data; }
      }
    }
    try{ ms.metadata = meta; return true; }catch(e){ return false; }
  }
  function setMediaSessionPlaybackState(state){
    var ms = _mediaSession();
    if(!ms) return false;
    var s = _trim(state).toLowerCase();
    if(s !== "playing" && s !== "paused" && s !== "none") s = "none";
    try{ ms.playbackState = s; return true; }catch(e){ return false; }
  }
  function bindMediaSessionActions(handlers){
    var ms = _mediaSession();
    if(!ms || typeof ms.setActionHandler !== "function") return false;
    var source = (handlers && typeof handlers === "object" && !Array.isArray(handlers)) ? handlers : null;
    var defaults = {
      play: function(){ return resume(); },
      pause: function(){ return pause(); },
      nexttrack: function(){ return next(); },
      previoustrack: function(){ return prev(); }
    };
    var bound = 0;
    for(var i = 0; i < MEDIA_ACTIONS.length; i++){
      var action = MEDIA_ACTIONS[i];
      var fn = null;
      if(source){
        if(typeof source[action] === "function") fn = source[action];
      } else if(typeof defaults[action] === "function"){
        fn = defaults[action];
      }
      if(typeof fn !== "function") continue;
      var wrapped = (function(handler){
        return function(){
          try{
            var r = handler.apply(null, arguments);
            if(r && typeof r.catch === "function") r.catch(function(){});
            return r;
          }catch(e){ return undefined; }
        };
      })(fn);
      try{
        ms.setActionHandler(action, wrapped);
        bound++;
      }catch(e){ /* 个别 action 不支持时跳过 */ }
    }
    return bound > 0;
  }
  function syncMediaSession(track, state){
    var ms = _mediaSession();
    if(!ms) return false;
    if(track !== undefined) setMediaSessionMetadata(track);
    if(state !== undefined) setMediaSessionPlaybackState(state);
    return true;
  }

  function _rand(opts){
    var rnd = opts && typeof opts.random === "function" ? opts.random : Math.random;
    var r;
    try{ r = Number(rnd()); }catch(e){ r = 0; }
    if(!isFinite(r) || r < 0) r = 0;
    if(r >= 1) r = 0.999999999;
    return r;
  }
  function _modeOf(st, opts){
    var m = opts && MODES.indexOf(_trim(opts.mode)) >= 0 ? _trim(opts.mode) : st.mode;
    return MODES.indexOf(m) >= 0 ? m : "list";
  }
  function _shufflePick(st, opts){
    var len = st.queue.length;
    if(!len) return -1;
    if(len === 1){
      return (st.index >= 0 && st.index < len) ? st.index : 0;
    }
    var cur = st.index;
    var cand = [];
    for(var i = 0; i < len; i++){
      if(i !== cur) cand.push(i);
    }
    if(!cand.length) return 0;
    var pick = Math.floor(_rand(opts) * cand.length);
    if(pick >= cand.length) pick = cand.length - 1;
    return cand[pick];
  }
  /* list：到末尾/开头停止（返回 -1）；opts.loop=true 时循环。
   * one：重复当前（无当前时从 0 开始）；shuffle：随机且不连续重复当前（队列>1）。
   * 队列为空一律返回 -1。 */
  function nextIndex(state, opts){
    opts = opts || {};
    var st = normalizeState(state);
    var len = st.queue.length;
    if(!len) return -1;
    var mode = _modeOf(st, opts);
    if(mode === "one"){
      return (st.index >= 0 && st.index < len) ? st.index : 0;
    }
    if(mode === "shuffle") return _shufflePick(st, opts);
    if(st.index < 0) return 0;
    if(st.index + 1 < len) return st.index + 1;
    return opts.loop ? 0 : -1;
  }
  function prevIndex(state, opts){
    opts = opts || {};
    var st = normalizeState(state);
    var len = st.queue.length;
    if(!len) return -1;
    var mode = _modeOf(st, opts);
    if(mode === "one"){
      return (st.index >= 0 && st.index < len) ? st.index : 0;
    }
    if(mode === "shuffle") return _shufflePick(st, opts);
    if(st.index < 0) return -1;
    if(st.index > 0) return st.index - 1;
    return opts.loop ? len - 1 : -1;
  }

  /* ================= 网络接口 ================= */
  function _queryString(query){
    if(!query || typeof query !== "object") return "";
    var parts = [];
    Object.keys(query).forEach(function(k){
      var v = query[k];
      if(v == null) return;
      parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(String(v)));
    });
    return parts.join("&");
  }
  function api(path, opts){
    opts = opts || {};
    var cfg = loadCfg();
    var base = _trim(cfg.base || DEFAULT_BASE).replace(/\/+$/, "");
    var p = _str(path == null ? "" : path);
    if(!/^https?:\/\//i.test(p)){
      if(p.charAt(0) !== "/") p = "/" + p;
      p = base + p;
    }
    var qs = _queryString(opts.query);
    if(qs) p += (p.indexOf("?") >= 0 ? "&" : "?") + qs;
    var method = _trim(opts.method || "GET").toUpperCase();
    var headers = {};
    if(opts.headers && typeof opts.headers === "object" && !Array.isArray(opts.headers)){
      Object.keys(opts.headers).forEach(function(k){ headers[k] = opts.headers[k]; });
    }
    if(cfg.token) headers["X-FS-Music-Token"] = cfg.token;
    var body = opts.body;
    if(body != null && typeof body !== "string"){
      if(!headers["Content-Type"]) headers["Content-Type"] = "application/json";
      try{ body = JSON.stringify(body); }catch(e){ body = null; }
    }
    var f = _fetchFn();
    if(typeof f !== "function") return Promise.reject(new Error("当前环境不支持网络请求"));
    var init = {method: method, headers: headers};
    if(body != null) init.body = body;
    if(opts.signal) init.signal = opts.signal;
    var req;
    try{ req = f(p, init); }
    catch(e){ return Promise.reject(new Error(_sanitize(_errMsg(e) || "网络请求失败", cfg.token))); }
    return Promise.resolve(req).then(function(res){
      if(!res) throw new Error("音乐网关无响应");
      var status = (typeof res.status === "number") ? res.status : 0;
      var parsed;
      if(typeof res.json === "function") parsed = res.json();
      else if(typeof res.text === "function") parsed = res.text().then(function(txt){
        try{ return JSON.parse(txt); }catch(e){ return txt; }
      });
      else parsed = res;
      return Promise.resolve(parsed).then(function(data){
        if(data && typeof data === "object" && !Array.isArray(data) && data.ok === false){
          var em = (data.error && (data.error.message != null ? data.error.message : data.error))
            || data.message || ("请求失败" + (status ? "（HTTP " + status + "）" : ""));
          var err = new Error(_sanitize(em, cfg.token));
          try{ if(data.error && data.error.code != null) err.code = data.error.code; }catch(e){}
          try{ err.status = status; }catch(e){}
          throw err;
        }
        if(res.ok === false){
          var msg = (data && typeof data === "object" && data.message) || ("请求失败（HTTP " + (status || "?") + "）");
          var e2 = new Error(_sanitize(msg, cfg.token));
          try{ e2.status = status; }catch(e){}
          throw e2;
        }
        if(data === undefined || data === null) return {};
        return data;
      });
    }).catch(function(e){
      var msg = _sanitize(_errMsg(e) || "网络请求失败", cfg.token);
      if(e && typeof e === "object" && "message" in e){
        try{ e.message = msg; }catch(_){}
        throw e;
      }
      throw new Error(msg);
    });
  }
  function _itemsOf(data){
    if(Array.isArray(data)) return data;
    if(data && typeof data === "object"){
      if(Array.isArray(data.items)) return data.items;
      if(Array.isArray(data.data)) return data.data;
      if(Array.isArray(data.result)) return data.result;
    }
    return [];
  }
  function search(q, type, opts){
    opts = opts || {};
    var t = (type === "playlist") ? "playlist" : "song";
    var query = {q: _str(q), type: t};
    query.offset = opts.offset != null ? opts.offset : 0;
    query.limit = opts.limit != null ? opts.limit : 30;
    return api("/search", {query: query}).then(function(data){
      var raw = _itemsOf(data);
      var out = [];
      for(var i = 0; i < raw.length; i++){
        var item = raw[i];
        if(t === "playlist"){
          var pl = _normalizePlaylistRef(item);
          if(pl) out.push(pl);
        } else {
          var tr = normalizeTrack(item);
          if(tr) out.push(tr);
        }
      }
      return _withItems(out);
    });
  }
  function discover(){
    return api("/discover").then(function(data){
      var raw = _itemsOf(data);
      var out = [];
      for(var i = 0; i < raw.length; i++){
        var it = normalizeDiscoverItem(raw[i]);
        if(it) out.push(it);
      }
      return _withItems(out);
    });
  }
  function resolvePlaylist(input){
    var text = _trim(input);
    if(!text) return Promise.reject(new Error("请输入歌单链接或 ID"));
    return api("/resolve-playlist", {query: {input: text}}).then(function(data){
      var obj = (data && data.playlist && typeof data.playlist === "object") ? data.playlist : (data || {});
      var id = obj.id != null ? obj.id : (obj.playlistId != null ? obj.playlistId : (data && data.playlistId));
      var title = obj.title != null ? obj.title : (obj.name != null ? obj.name : (data && data.title));
      return {id: _trim(id), title: _trim(title)};
    });
  }
  function playlist(id){
    var pid = _trim(id);
    if(!pid) return Promise.reject(new Error("缺少歌单 ID"));
    return api("/playlist", {query: {id: pid, offset: 0, limit: 200}}).then(function(data){
      var obj = (data && data.playlist && typeof data.playlist === "object") ? data.playlist : (data || {});
      var rawTracks = Array.isArray(obj.tracks) ? obj.tracks
        : (Array.isArray(obj.items) ? obj.items
        : (Array.isArray(data && data.tracks) ? data.tracks
        : (Array.isArray(data && data.items) ? data.items : [])));
      var tracks = [];
      for(var i = 0; i < rawTracks.length; i++){
        var tr = normalizeTrack(rawTracks[i]);
        if(tr) tracks.push(tr);
      }
      var out = {
        id: _trim(obj.id != null ? obj.id : (data && data.id != null ? data.id : pid)),
        title: _trim(obj.title != null ? obj.title : (data && data.title != null ? data.title : "")),
        cover: _trim(obj.cover != null ? obj.cover : (data && data.cover != null ? data.cover : "")),
        tracks: tracks
      };
      return _withHidden(out, "items", tracks);
    });
  }
  function song(id){
    var sid = _trim(id);
    if(!sid) return Promise.reject(new Error("缺少歌曲 ID"));
    return api("/song", {query: {id: sid}}).then(function(data){
      var obj = (data && data.song && typeof data.song === "object") ? data.song : (data || {});
      var url = _trim(obj.url);
      var playable = obj.playable === true || (obj.playable !== false && !!url);
      var br = Number(obj.br);
      if(!isFinite(br) || br < 0) br = 0;
      return {
        playable: !!playable,
        url: url,
        br: br,
        reason: _trim(obj.reason != null ? obj.reason : (data && data.reason != null ? data.reason : ""))
      };
    });
  }
  function lyrics(id){
    var sid = _trim(id);
    if(!sid) return Promise.reject(new Error("缺少歌曲 ID"));
    return api("/lyrics", {query: {id: sid}}).then(function(data){
      var l = data && data.lyrics;
      var out;
      if(typeof l === "string"){
        out = {text: l, translated: "", romaji: ""};
      } else if(l && typeof l === "object" && !Array.isArray(l)){
        out = {
          text: _str(l.text != null ? l.text : (l.lyric != null ? l.lyric : l.lrc)),
          translated: _str(l.translated),
          romaji: _str(l.romaji)
        };
      } else if(data && typeof data === "object" && !Array.isArray(data)){
        out = {
          text: _str(data.text != null ? data.text : (data.lyric != null ? data.lyric : data.lrc)),
          translated: _str(data.translated),
          romaji: _str(data.romaji)
        };
      } else {
        out = {text: "", translated: "", romaji: ""};
      }
      return _withHidden(out, "lyrics", out);
    });
  }
  function account(){
    return api("/account").then(function(data){
      var obj = (data && typeof data === "object" && !Array.isArray(data)) ? data : {};
      var u = (obj.user && typeof obj.user === "object" && !Array.isArray(obj.user)) ? obj.user : null;
      var user = u ? {nickname: _trim(u.nickname != null ? u.nickname : u.name), avatar: _trim(u.avatar != null ? u.avatar : u.avatarUrl)} : null;
      var out = {loggedIn: !!obj.loggedIn, user: user};
      if(Array.isArray(obj.playlists)) return _withHidden(out, "playlists", obj.playlists.slice());
      return out;
    });
  }
  function loginQr(){
    return api("/login/qr", {method: "POST"}).then(function(data){
      var obj = (data && typeof data === "object" && !Array.isArray(data)) ? data : {};
      return {key: _trim(obj.key), qrUrl: _trim(obj.qrUrl), qrImage: _trim(obj.qrImage)};
    });
  }
  function loginCheck(key){
    return api("/login/check", {method: "POST", body: {key: _trim(key)}}).then(function(data){
      var obj = (data && typeof data === "object" && !Array.isArray(data)) ? data : {};
      var code = Number(obj.code);
      if(!isFinite(code)) code = 0;
      return {code: code, message: _trim(obj.message)};
    });
  }
  function logout(){
    return api("/logout", {method: "POST"}).then(function(){ return {ok: true}; });
  }

  /* ================= CC0 兜底曲库 ================= */
  function _cleanFallbackField(v, max){
    if(v == null) return "";
    if(typeof v !== "string" && typeof v !== "number") return "";
    var s = _str(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
    if(max && s.length > max) s = s.slice(0, max).trim();
    return s;
  }
  function _resolveFallbackUrl(raw, base){
    var s = _trim(raw);
    if(!s || s.length > 2048) return "";
    if(/[\u0000-\u001f\u007f\s]/.test(s)) return "";
    if(/^https?:\/\//i.test(s)){
      try{
        var u = new URL(s);
        if((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password) return "";
        return u.href;
      }catch(e){ return ""; }
    }
    var cfgBase = _trim(base) || DEFAULT_BASE;
    var baseUrl;
    try{ baseUrl = new URL(cfgBase); }catch(e){ return ""; }
    if(baseUrl.protocol !== "http:" && baseUrl.protocol !== "https:") return "";
    if(s.indexOf("//") === 0) return "";
    try{
      if(s.charAt(0) === "/"){
        var u2 = new URL(s, baseUrl.origin);
        if((u2.protocol !== "http:" && u2.protocol !== "https:") || u2.username || u2.password) return "";
        return u2.href;
      }
      if(!/^[A-Za-z0-9._~\/-]+$/.test(s) || /(^|\/)\.\.(\/|$)/.test(s)) return "";
      var basePath = baseUrl.pathname.replace(/\/+$/, "");
      var rel = s.replace(/^\.?\//, "");
      var u3 = new URL((basePath || "") + "/" + rel, baseUrl.origin);
      if((u3.protocol !== "http:" && u3.protocol !== "https:") || u3.username || u3.password) return "";
      return u3.href;
    }catch(e){ return ""; }
  }
  function _fallbackMoodGroup(s){
    var m = _str(s).toLowerCase();
    if(!m) return "";
    if(/雨|rain/.test(m)) return "雨夜";
    if(/古风|国风|江湖|仙侠|古韵|classical|chinese/.test(m)) return "古风";
    if(/悬疑|紧张|危险|恐怖|惊悚|mystery|suspense|tense/.test(m)) return "悬疑";
    if(/温馨|温暖|治愈|轻松|甜|阳光|清晨|warm|cozy|sunny|gentle/.test(m)) return "温馨";
    return "";
  }
  function normalizeFallbackTrack(raw, base){
    if(!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var id = _cleanFallbackField(raw.id, 120);
    if(!id) return null;
    var title = _cleanFallbackField(raw.title != null ? raw.title : raw.name, 240);
    if(!title) return null;
    var license = _cleanFallbackField(raw.license, 40);
    if(license && license.toUpperCase() !== "CC0") return null;
    var url = _resolveFallbackUrl(raw.url, base || loadCfg().base || DEFAULT_BASE);
    if(!url) return null;
    return {
      id: id,
      title: title,
      artist: _cleanFallbackField(raw.artist, 240),
      mood: _cleanFallbackField(raw.mood != null ? raw.mood : raw.category, 120),
      url: url,
      license: "CC0"
    };
  }
  function fetchFallback(){
    return api("/fallback").then(function(data){
      var raw = [];
      if(Array.isArray(data)) raw = data;
      else if(data && typeof data === "object" && !Array.isArray(data)){
        if(Array.isArray(data.tracks)) raw = data.tracks;
        else if(Array.isArray(data.items)) raw = data.items;
        else if(Array.isArray(data.data)) raw = data.data;
      }
      var base = loadCfg().base || DEFAULT_BASE;
      var out = [];
      var seen = {};
      for(var i = 0; i < raw.length; i++){
        var tr = normalizeFallbackTrack(raw[i], base);
        if(!tr || seen[tr.id]) continue;
        seen[tr.id] = 1;
        out.push(tr);
      }
      return _withItems(out);
    }).catch(function(){ return _withItems([]); });
  }
  async function fallbackForMood(mood, opts){
    opts = opts || {};
    var rawList = null;
    if(Array.isArray(opts.tracks)) rawList = opts.tracks;
    else if(Array.isArray(opts.list)) rawList = opts.list;
    else rawList = await fetchFallback();
    var base = loadCfg().base || DEFAULT_BASE;
    var items = [];
    var seen = {};
    for(var i = 0; i < rawList.length; i++){
      var tr = normalizeFallbackTrack(rawList[i], base);
      if(!tr || seen[tr.id]) continue;
      seen[tr.id] = 1;
      items.push(tr);
    }
    if(!items.length) return null;
    var q = _cleanFallbackField(mood, 120).toLowerCase().replace(/\s+/g, "");
    if(q){
      for(var a = 0; a < items.length; a++){
        var ma = _str(items[a].mood).toLowerCase().replace(/\s+/g, "");
        if(ma && ma === q) return items[a];
      }
      var qGroup = _fallbackMoodGroup(q);
      for(var b = 0; b < items.length; b++){
        var m = _str(items[b].mood).toLowerCase().replace(/\s+/g, "");
        if(!m) continue;
        if(qGroup && _fallbackMoodGroup(m) === qGroup) return items[b];
        if(m.indexOf(q) >= 0 || q.indexOf(m) >= 0) return items[b];
      }
    }
    return items[0];
  }

  /* ================= 播放器 ================= */
  var audioEl = null;
  var audioOverride = null;
  var listeners = [];
  function newPlayer(){
    return {
      index: -1,
      playing: false,
      needsGesture: false,
      currentTime: 0,
      duration: 0,
      retryCount: 0,
      failStreak: 0,
      errorBusy: null
    };
  }
  var player = newPlayer();

  function _isNotAllowed(err){
    if(!err) return false;
    var name = _str(err.name);
    if(name === "NotAllowedError") return true;
    return /NotAllowed/i.test(_str(err.message));
  }
  function _validMediaUrl(url){
    return /^https?:\/\//i.test(_trim(url));
  }
  function _audioRef(){ return audioOverride || audioEl; }
  function _onTimeUpdate(){
    var a = _audioRef();
    if(!a) return;
    try{
      var ct = Number(a.currentTime);
      if(isFinite(ct) && ct >= 0) player.currentTime = ct;
      var dur = Number(a.duration);
      if(isFinite(dur) && dur > 0) player.duration = dur;
    }catch(e){}
    emit();
  }
  function wireAudio(el){
    if(!el) return el;
    try{ el.preload = "none"; }catch(e){}
    /* 纯播放不需要 CORS；若以后要用 WebAudio/可视化再按需开启 crossOrigin。 */
    try{ el.onended = function(){ return handleEnded(); }; }catch(e){}
    try{ el.onerror = function(ev){ return handleError(ev); }; }catch(e){}
    try{ el.ontimeupdate = function(){ _onTimeUpdate(); }; }catch(e){}
    try{ el.volume = loadState().volume; }catch(e){}
    return el;
  }
  function ensureAudio(){
    if(audioOverride) return audioOverride;
    if(audioEl) return audioEl;
    var A = root && root.Audio;
    if(typeof A !== "function") return null;
    try{
      var el = new A();
      wireAudio(el);
      audioEl = el;
      return el;
    }catch(e){ return null; }
  }
  function _setAudio(mock){
    if(audioEl && audioEl !== mock){
      try{ audioEl.onended = null; audioEl.onerror = null; audioEl.ontimeupdate = null; }catch(e){}
    }
    audioEl = null;
    audioOverride = mock || null;
    if(mock) wireAudio(mock);
    return mock;
  }
  function _resetAudio(){
    if(audioEl){
      try{ audioEl.onended = null; audioEl.onerror = null; audioEl.ontimeupdate = null; }catch(e){}
      try{ if(typeof audioEl.pause === "function") audioEl.pause(); }catch(e){}
    }
    if(audioOverride){
      try{ audioOverride.onended = null; audioOverride.onerror = null; audioOverride.ontimeupdate = null; }catch(e){}
    }
    audioEl = null;
    audioOverride = null;
    player = newPlayer();
    listeners = [];
  }
  function getPlaybackInfo(){
    var st;
    try{ st = normalizeState(loadState()); }catch(e){ st = emptyState(); }
    var a = _audioRef();
    var idx = player.index >= 0 ? player.index : st.index;
    var cur = 0;
    var dur = player.duration || 0;
    if(a){
      var ct = Number(a.currentTime);
      if(isFinite(ct) && ct >= 0) cur = ct;
      var ad = Number(a.duration);
      if(isFinite(ad) && ad > 0) dur = ad;
    } else {
      cur = player.currentTime || 0;
    }
    if(idx >= 0 && idx < st.queue.length){
      var td = Number(st.queue[idx].duration);
      if(isFinite(td) && td > 0 && !(dur > 0)) dur = td;
    }
    return {
      index: idx,
      playing: !!player.playing,
      currentTime: cur,
      duration: dur,
      needsGesture: !!player.needsGesture
    };
  }
  function emit(){
    if(!listeners.length) return;
    var info;
    try{ info = getPlaybackInfo(); }catch(e){ info = {index: -1, playing: false, currentTime: 0, duration: 0, needsGesture: false}; }
    var list = listeners.slice();
    for(var i = 0; i < list.length; i++){
      try{ list[i](info); }catch(e){ /* 单个监听器异常不影响播放 */ }
    }
  }
  function onStateChange(fn){
    if(typeof fn !== "function") return function(){};
    listeners.push(fn);
    return function(){
      var i = listeners.indexOf(fn);
      if(i >= 0) listeners.splice(i, 1);
    };
  }
  function _resolvePlayIndex(st, index){
    if(typeof index === "number" && isFinite(index)) return Math.trunc(index);
    if(index == null) return st.index >= 0 ? st.index : 0;
    var n = parseInt(index, 10);
    if(isFinite(n)) return n;
    return st.index >= 0 ? st.index : 0;
  }
  function _validIndex(st, idx){ return idx >= 0 && idx < st.queue.length; }
  function _nextForSkip(st, idx, opts){
    var s = normalizeState(st);
    s.index = idx;
    var mode = s.mode === "one" ? "list" : s.mode;
    var next = nextIndex(s, {mode: mode, random: opts && opts.random});
    if(next === idx || next < 0) next = (idx + 1 < s.queue.length) ? idx + 1 : -1;
    return next;
  }
  function _startAudio(url, st, idx){
    var audio = ensureAudio();
    if(!audio){
      return Promise.resolve({ok: false, error: "当前环境不支持音频播放", index: idx, track: st.queue[idx], playing: false, needsGesture: false});
    }
    player.index = idx;
    player.currentTime = 0;
    try{ syncMediaSession(st.queue[idx]); }catch(e){}
    try{ audio.src = url; }catch(e){ try{ if(typeof audio.setAttribute === "function") audio.setAttribute("src", url); }catch(_){} }
    try{ audio.volume = st.volume; }catch(e){}
    var p;
    try{ p = audio.play(); }catch(e){ p = Promise.reject(e); }
    return Promise.resolve(p).then(function(){
      player.playing = true;
      player.needsGesture = false;
      player.index = idx;
      player.failStreak = 0;
      var ns = normalizeState(loadState());
      if(!_validIndex(ns, idx)) ns = normalizeState(st);
      ns.index = idx;
      saveState(ns);
      try{ setMediaSessionPlaybackState("playing"); }catch(e){}
      emit();
      return {ok: true, index: idx, track: st.queue[idx], playing: true, needsGesture: false};
    }, function(err){
      if(_isNotAllowed(err)){
        player.playing = false;
        player.index = idx;
        player.needsGesture = true;
        var ns = normalizeState(loadState());
        if(_validIndex(ns, idx) || ns.queue.length){
          if(_validIndex(ns, idx)) ns.index = idx;
          saveState(ns);
        }
        try{ setMediaSessionPlaybackState("paused"); }catch(e){}
        emit();
        return {ok: true, index: idx, track: st.queue[idx], playing: false, needsGesture: true};
      }
      throw err;
    });
  }
  function _audioErrorText(ev){
    try{
      var a = _audioRef();
      if(a && a.error){
        var m = _errMsg(a.error);
        if(m) return m;
        if(a.error.code != null) return "音频加载失败（" + a.error.code + "）";
      }
      if(ev && ev.message) return _str(ev.message);
    }catch(e){}
    return "音频加载失败";
  }
  async function _recoverFromAudioError(idx, errMsg, opts){
    opts = opts || {};
    var st = normalizeState(loadState());
    if(!_validIndex(st, idx)){
      stop();
      return {ok: false, error: errMsg || "音频加载失败", index: idx, playing: false, needsGesture: false};
    }
    var track = st.queue[idx];
    errMsg = errMsg || "音频加载失败";
    /* 1) URL 过期/加载失败：重新 /song 取一次新 URL 重试 */
    if(player.retryCount < 1){
      player.retryCount = 1;
      var nextUrl = _validMediaUrl(track.url) ? _trim(track.url) : "";
      if(!nextUrl){
        var sd = null;
        try{ sd = await song(track.id); }
        catch(e){ errMsg = _errMsg(e) || errMsg; }
        if(sd && sd.playable !== false && _validMediaUrl(sd.url)){
          nextUrl = _trim(sd.url);
        } else if(sd && sd.reason){
          errMsg = _str(sd.reason) || errMsg;
        }
      }
      if(nextUrl){
        player.index = idx;
        try{
          var r = await _startAudio(nextUrl, st, idx);
          if(r && r.needsGesture) return r;
          return {ok: true, retried: true, index: idx, track: track, playing: true, needsGesture: false};
        }catch(e2){
          errMsg = _errMsg(e2) || errMsg;
        }
      }
    }
    /* 2) 仍失败：跳过下一首（最多一次重试，队列全部失败则停） */
    player.failStreak = (player.failStreak || 0) + 1;
    if(player.failStreak >= Math.max(1, st.queue.length)){
      stop();
      return {ok: false, error: errMsg, index: idx, playing: false, needsGesture: false};
    }
    var next = _nextForSkip(st, idx, opts);
    if(next < 0 || next === idx){
      stop();
      return {ok: false, error: errMsg, index: idx, playing: false, needsGesture: false};
    }
    try{
      var r2 = await playAt(next, {_allowSkip: true, _tried: (opts._tried || 0) + 1, _fromError: true, random: opts.random});
      if(r2 && typeof r2 === "object") { try{ r2.skipped = true; r2.from = idx; }catch(e){} }
      return r2;
    }catch(e3){
      stop();
      return {ok: false, error: _errMsg(e3) || errMsg, index: idx, playing: false, needsGesture: false, from: idx};
    }
  }
  async function playAt(index, opts){
    opts = opts || {};
    var st = normalizeState(loadState());
    if(!st.queue.length) throw new Error("播放队列为空");
    var idx = _resolvePlayIndex(st, index);
    if(!_validIndex(st, idx)) throw new Error("曲目不存在");
    var track = st.queue[idx];
    var tried = opts._tried || 0;
    player.retryCount = 0;
    player.needsGesture = false;
    if(!opts._fromError) player.failStreak = 0;
    /* CC0 兜底曲目自带直链，直接播放，不走网易云 /song。 */
    var directUrl = _validMediaUrl(track.url) ? _trim(track.url) : "";
    if(directUrl){
      player.duration = _num(track.duration) || 0;
      try{
        return await _startAudio(directUrl, st, idx);
      }catch(err){
        return _recoverFromAudioError(idx, _errMsg(err) || "播放失败", opts);
      }
    }
    var data;
    try{
      data = await song(track.id);
    }catch(e){
      if(opts._allowSkip && tried < st.queue.length - 1){
        var n0 = _nextForSkip(st, idx, opts);
        if(n0 >= 0) return playAt(n0, _mergeOpts(opts, {_tried: tried + 1, _fromError: true}));
      }
      throw e;
    }
    if(!data || data.playable === false || !_validMediaUrl(data.url)){
      var reason = (data && data.reason) || "歌曲不可播放";
      if(opts._allowSkip !== false && tried < st.queue.length - 1){
        var n1 = _nextForSkip(st, idx, opts);
        if(n1 >= 0) return playAt(n1, _mergeOpts(opts, {_tried: tried + 1, _fromError: true}));
      }
      throw new Error(reason);
    }
    player.duration = _num(track.duration) || 0;
    try{
      return await _startAudio(data.url, st, idx);
    }catch(err){
      return _recoverFromAudioError(idx, _errMsg(err) || "播放失败", opts);
    }
  }
  function handleError(ev){
    if(player.errorBusy) return player.errorBusy;
    var msg = _audioErrorText(ev);
    var st = normalizeState(loadState());
    var idx = player.index >= 0 ? player.index : st.index;
    var p = _recoverFromAudioError(idx, msg, {}).catch(function(e){
      var m = _errMsg(e) || msg;
      stop();
      return {ok: false, error: m, index: idx, playing: false, needsGesture: false};
    }).then(function(r){
      player.errorBusy = null;
      return r;
    }, function(e){
      player.errorBusy = null;
      throw e;
    });
    player.errorBusy = p;
    return p;
  }
  function handleEnded(){
    try{
      var st = normalizeState(loadState());
      if(!st.queue.length){ stop(); return Promise.resolve(getPlaybackInfo()); }
      var idx = player.index >= 0 ? player.index : st.index;
      if(idx < 0){ stop(); return Promise.resolve(getPlaybackInfo()); }
      var s = normalizeState(st);
      s.index = idx;
      /* one 重播当前；list 下一首、末首停止；shuffle 随机下一首 */
      var next = nextIndex(s);
      if(next < 0 || next >= s.queue.length){
        stop();
        return Promise.resolve(Object.assign({stopped: true}, getPlaybackInfo()));
      }
      return playAt(next, {_allowSkip: true, _fromError: false});
    }catch(e){
      stop();
      return Promise.resolve({ok: false, error: _errMsg(e) || "播放失败", playing: false});
    }
  }
  async function playQueue(tracks, startIndex, opts){
    opts = opts || {};
    var list = Array.isArray(tracks) ? tracks : (tracks ? [tracks] : []);
    var normalized = [];
    var seen = {};
    for(var i = 0; i < list.length; i++){
      var tr = normalizeTrack(list[i]);
      if(!tr || seen[tr.id]) continue;
      seen[tr.id] = 1;
      normalized.push(tr);
    }
    if(!normalized.length) throw new Error("队列为空");
    var st = normalizeState(loadState());
    var baseLen = 0;
    var targetId = normalized[0].id;
    var startRequested = (typeof startIndex === "number" && isFinite(startIndex)) ? Math.trunc(startIndex) : 0;
    if(startRequested < 0 || startRequested >= normalized.length) startRequested = 0;
    targetId = normalized[startRequested].id;
    if(opts.append){
      baseLen = st.queue.length;
      var merged = st.queue.slice();
      var have = {};
      merged.forEach(function(t){ have[t.id] = 1; });
      for(var j = 0; j < normalized.length; j++){
        if(have[normalized[j].id]) continue;
        have[normalized[j].id] = 1;
        merged.push(normalized[j]);
      }
      st.queue = merged;
    } else {
      st.queue = normalized;
    }
    var idx = -1;
    for(var k = 0; k < st.queue.length; k++){
      if(st.queue[k].id === targetId){ idx = k; break; }
    }
    if(idx < 0) idx = opts.append ? baseLen : 0;
    if(idx < 0 || idx >= st.queue.length) idx = 0;
    st.index = idx;
    saveState(st);
    return playAt(idx, {_allowSkip: true, _fromError: false});
  }
  function pause(){
    var a = _audioRef();
    if(a){ try{ if(typeof a.pause === "function") a.pause(); }catch(e){} }
    player.playing = false;
    try{ setMediaSessionPlaybackState("paused"); }catch(e){}
    emit();
    return getPlaybackInfo();
  }
  function stop(){
    var a = _audioRef();
    if(a){
      try{ if(typeof a.pause === "function") a.pause(); }catch(e){}
      try{ a.currentTime = 0; }catch(e){}
    }
    player.playing = false;
    player.needsGesture = false;
    player.currentTime = 0;
    player.retryCount = 0;
    player.failStreak = 0;
    player.errorBusy = null;
    try{ setMediaSessionPlaybackState("none"); }catch(e){}
    emit();
    return getPlaybackInfo();
  }
  async function resume(){
    var st = normalizeState(loadState());
    if(!st.queue.length){
      var empty = getPlaybackInfo();
      return {ok: false, error: "播放队列为空", index: empty.index, playing: false, currentTime: 0, duration: 0, needsGesture: false};
    }
    var idx = st.index >= 0 ? st.index : (player.index >= 0 ? player.index : 0);
    if(!_validIndex(st, idx)) idx = 0;
    var a = ensureAudio();
    if(!a){
      var info = getPlaybackInfo();
      return {ok: false, error: "当前环境不支持音频播放", index: idx, playing: false, currentTime: info.currentTime, duration: info.duration, needsGesture: false};
    }
    var hasSrc = false;
    try{ hasSrc = !!_trim(a.src); }catch(e){ hasSrc = false; }
    if(!hasSrc || player.index < 0){
      return playAt(idx, {_allowSkip: true});
    }
    player.retryCount = 0;
    player.failStreak = 0;
    player.index = idx;
    var p;
    try{ p = a.play(); }catch(e){ p = Promise.reject(e); }
    try{
      await Promise.resolve(p);
      player.playing = true;
      player.needsGesture = false;
      try{ syncMediaSession(st.queue[idx], "playing"); }catch(e){}
      emit();
      return {ok: true, index: idx, track: st.queue[idx], playing: true, needsGesture: false};
    }catch(e){
      if(_isNotAllowed(e)){
        player.playing = false;
        player.needsGesture = true;
        try{ setMediaSessionPlaybackState("paused"); }catch(e){}
        emit();
        return {ok: true, index: idx, track: st.queue[idx], playing: false, needsGesture: true};
      }
      return _recoverFromAudioError(idx, _errMsg(e) || "播放失败", {});
    }
  }
  async function toggle(){
    if(player.playing) return pause();
    return resume();
  }
  async function next(){
    var st = normalizeState(loadState());
    if(!st.queue.length) return Object.assign({ok: false, error: "播放队列为空", stopped: true}, getPlaybackInfo());
    var idx = nextIndex(st);
    if(idx < 0 || idx >= st.queue.length){
      stop();
      return Object.assign({stopped: true}, getPlaybackInfo());
    }
    return playAt(idx, {_allowSkip: true});
  }
  async function prev(){
    var st = normalizeState(loadState());
    if(!st.queue.length) return Object.assign({ok: false, error: "播放队列为空", stopped: true}, getPlaybackInfo());
    var idx = prevIndex(st);
    if(idx < 0 || idx >= st.queue.length){
      stop();
      return Object.assign({stopped: true}, getPlaybackInfo());
    }
    return playAt(idx, {_allowSkip: true});
  }
  function seek(sec){
    var a = _audioRef();
    var v = Number(sec);
    if(!isFinite(v) || v < 0) v = 0;
    if(a){
      var dur = Number(a.duration);
      if(isFinite(dur) && dur > 0 && v > dur) v = dur;
      try{ a.currentTime = v; }catch(e){}
      player.currentTime = v;
    }
    emit();
    return v;
  }
  function setVolumePlayer(v){
    var st = normalizeState(loadState());
    if(v == null || v === "") return st.volume;
    var n = Number(v);
    if(!isFinite(n)) return st.volume;
    n = Math.max(0, Math.min(1, n));
    st.volume = n;
    saveState(st);
    var a = _audioRef();
    if(a){ try{ a.volume = n; }catch(e){} }
    emit();
    return n;
  }
  /* setVolume 重载：setVolume(state, v) 纯状态函数；setVolume(v) 播放器音量并落盘 */
  function setVolume(a, b){
    if(arguments.length >= 2 || (a && typeof a === "object")) return setVolumeState(a, b);
    return setVolumePlayer(a);
  }

  return {
    CFG_KEY: CFG_KEY,
    STATE_KEY: STATE_KEY,
    DEFAULT_BASE: DEFAULT_BASE,
    MODES: MODES.slice(),
    _setStorage: function(ls){ storageOverride = ls || null; },
    _setFetch: function(fn){ fetchOverride = (typeof fn === "function") ? fn : null; },
    _setNavigator: function(nav){ hasNavigatorOverride = true; navigatorOverride = nav || null; },
    _setMediaSession: function(ms){ hasMediaSessionOverride = true; mediaSessionOverride = ms || null; },
    _resetEnv: function(){
      storageOverride = null;
      fetchOverride = null;
      navigatorOverride = null;
      hasNavigatorOverride = false;
      mediaSessionOverride = null;
      hasMediaSessionOverride = false;
    },
    loadCfg: loadCfg,
    saveCfg: saveCfg,
    emptyState: emptyState,
    normalizeTrack: normalizeTrack,
    normalizeState: normalizeState,
    normalizeDiscoverItem: normalizeDiscoverItem,
    loadState: loadState,
    saveState: saveState,
    clearState: clearState,
    addTrack: addTrack,
    addToQueue: addTrack,
    addTracks: addTracks,
    removeTrack: removeTrack,
    removeFromQueue: removeTrack,
    clearQueue: clearQueue,
    setMode: setMode,
    setVolume: setVolume,
    setIndex: setIndex,
    nextIndex: nextIndex,
    prevIndex: prevIndex,
    currentTrack: currentTrack,
    buildMediaMetadata: buildMediaMetadata,
    setMediaSessionMetadata: setMediaSessionMetadata,
    setMediaSessionPlaybackState: setMediaSessionPlaybackState,
    bindMediaSessionActions: bindMediaSessionActions,
    syncMediaSession: syncMediaSession,
    api: api,
    search: search,
    discover: discover,
    resolvePlaylist: resolvePlaylist,
    playlist: playlist,
    song: song,
    lyrics: lyrics,
    account: account,
    loginQr: loginQr,
    loginCheck: loginCheck,
    qrLogin: loginQr,
    checkLogin: loginCheck,
    logout: logout,
    normalizeFallbackTrack: normalizeFallbackTrack,
    fetchFallback: fetchFallback,
    fallbackForMood: fallbackForMood,
    ensureAudio: ensureAudio,
    _setAudio: _setAudio,
    _resetAudio: _resetAudio,
    playAt: playAt,
    playTrack: playAt,
    playQueue: playQueue,
    toggle: toggle,
    pause: pause,
    resume: resume,
    next: next,
    prev: prev,
    stop: stop,
    seek: seek,
    getPlaybackInfo: getPlaybackInfo,
    onStateChange: onStateChange
  };
});
