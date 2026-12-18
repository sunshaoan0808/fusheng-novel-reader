/* RP_THEATER_FACE — 小剧场「交互面」受控 JSON schema + 纯函数工具（UMD/CommonJS，globalThis.RP_THEATER_FACE）。
 * 纯函数：无 DOM、无网络、无定时器；仅状态存取读写 localStorage。
 * 不执行 HTML/CSS/JS/链接：所有字符串只作展示文字；未知字段/危险键/越界长度一律拒绝。
 * 存储键：nd_rp_theater_face_v1::<scope>::<pieceId>，不复用小剧场 piece 列表键。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(typeof globalThis !== "undefined") globalThis.RP_THEATER_FACE = api;
  else if(root) root.RP_THEATER_FACE = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";
  var PREFIX = "nd_rp_theater_face_v1::";
  var MAX_TITLE = 80;
  var MAX_BLOCKS = 12;
  var MAX_TABS = 4;
  var MAX_TAB_BLOCKS = 6;
  var MAX_TEXT = 1200;
  var MAX_LABEL = 40;
  var MAX_OPTIONS = 6;
  var MAX_SERIALIZED = 12000;
  var FORBIDDEN = {"__proto__": 1, "constructor": 1, "prototype": 1};

  function _str(v){ return v == null ? "" : String(v); }
  function _hasOwn(o, k){ return Object.prototype.hasOwnProperty.call(o, k); }
  function _isObj(v){ return !!v && typeof v === "object" && !Array.isArray(v); }
  function _cleanStr(v){
    if(typeof v !== "string") return "";
    /* 去控制字符（保留 \n 与 \t，避免把正文段落粘连） */
    return v.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "");
  }
  function _len(v){ try{ return JSON.stringify(v).length; }catch(e){ return MAX_SERIALIZED + 1; } }
  function _jsonClone(v){
    try{ return JSON.parse(JSON.stringify(v)); }catch(e){ return null; }
  }
  function _ls(){
    try{ return (root && root.localStorage) || null; }catch(e){ return null; }
  }

  /* ---------- 校验 ---------- */
  function _scanForbidden(val, path, depth, seen, errors){
    if(depth > 16){ errors.push(path + " 嵌套过深"); return; }
    if(!val || typeof val !== "object") return;
    for(var i = 0; i < seen.length; i++){ if(seen[i] === val){ errors.push(path + " 循环引用"); return; } }
    seen.push(val);
    var keys = Object.keys(val);
    for(var k = 0; k < keys.length; k++){
      var key = keys[k];
      if(FORBIDDEN[key]){
        errors.push(path + " 非法键: " + key);
        continue;
      }
      var child = val[key];
      if(child && typeof child === "object") _scanForbidden(child, path + "." + key, depth + 1, seen, errors);
    }
  }
  function _checkAllowed(obj, allowed, path, errors){
    var keys = Object.keys(obj);
    for(var i = 0; i < keys.length; i++){
      var key = keys[i];
      if(FORBIDDEN[key]) continue;
      if(!_hasOwn(allowed, key)) errors.push(path + " 未知字段: " + key);
    }
  }
  function _checkText(obj, field, max, path, errors, required){
    if(!_hasOwn(obj, field)){
      if(required) errors.push(path + "." + field + " 缺失");
      return;
    }
    if(typeof obj[field] !== "string"){
      errors.push(path + "." + field + " 必须是字符串");
      return;
    }
    var s = _cleanStr(obj[field]);
    if(s.length > max) errors.push(path + "." + field + " 超过 " + max + " 字");
  }
  function _validateBlocks(blocks, path, inTab, errors){
    if(!Array.isArray(blocks)){ errors.push(path + " 必须是数组"); return; }
    for(var i = 0; i < blocks.length; i++){
      var b = blocks[i];
      var bp = path + "[" + i + "]";
      if(!_isObj(b)){ errors.push(bp + " 必须是对象"); continue; }
      var type = b.type;
      if(type === "text"){
        _checkAllowed(b, {type:1, text:1}, bp, errors);
        _checkText(b, "text", MAX_TEXT, bp, errors, true);
      } else if(type === "reveal"){
        _checkAllowed(b, {type:1, label:1, text:1}, bp, errors);
        _checkText(b, "label", MAX_LABEL, bp, errors, true);
        _checkText(b, "text", MAX_TEXT, bp, errors, true);
      } else if(type === "choice"){
        _checkAllowed(b, {type:1, options:1}, bp, errors);
        if(!Array.isArray(b.options)){
          errors.push(bp + ".options 必须是数组");
        } else {
          if(b.options.length > MAX_OPTIONS) errors.push(bp + ".options 超过 " + MAX_OPTIONS + " 项");
          for(var j = 0; j < b.options.length; j++){
            var op = b.options[j];
            var opp = bp + ".options[" + j + "]";
            if(!_isObj(op)){ errors.push(opp + " 必须是对象"); continue; }
            _checkAllowed(op, {label:1, text:1}, opp, errors);
            _checkText(op, "label", MAX_LABEL, opp, errors, true);
            _checkText(op, "text", MAX_TEXT, opp, errors, true);
          }
        }
      } else if(type === "tabs"){
        if(inTab) errors.push(bp + " 禁止 tabs 嵌套 tabs");
        _checkAllowed(b, {type:1, tabs:1}, bp, errors);
        if(!Array.isArray(b.tabs)){
          errors.push(bp + ".tabs 必须是数组");
        } else {
          if(b.tabs.length > MAX_TABS) errors.push(bp + ".tabs 超过 " + MAX_TABS + " 个");
          for(var t = 0; t < b.tabs.length; t++){
            var tab = b.tabs[t];
            var tp = bp + ".tabs[" + t + "]";
            if(!_isObj(tab)){ errors.push(tp + " 必须是对象"); continue; }
            _checkAllowed(tab, {label:1, blocks:1}, tp, errors);
            _checkText(tab, "label", MAX_LABEL, tp, errors, true);
            if(!Array.isArray(tab.blocks)){
              errors.push(tp + ".blocks 必须是数组");
            } else {
              if(tab.blocks.length > MAX_TAB_BLOCKS) errors.push(tp + ".blocks 超过 " + MAX_TAB_BLOCKS + " 块");
              if(!inTab) _validateBlocks(tab.blocks, tp + ".blocks", true, errors);
            }
          }
        }
      } else {
        errors.push(bp + " 未知块类型: " + _str(type));
      }
    }
  }
  function validateFace(obj){
    var errors = [];
    try{
      if(!_isObj(obj)) return {ok:false, errors:["face 必须是对象"]};
      _scanForbidden(obj, "face", 0, [], errors);
      _checkAllowed(obj, {version:1, title:1, blocks:1}, "face", errors);
      if(obj.version !== 1) errors.push("version 必须为 1");
      if(_hasOwn(obj, "title")) _checkText(obj, "title", MAX_TITLE, "face", errors, false);
      if(!_hasOwn(obj, "blocks")){
        errors.push("blocks 缺失");
      } else if(!Array.isArray(obj.blocks)){
        errors.push("blocks 必须是数组");
      } else {
        if(obj.blocks.length > MAX_BLOCKS) errors.push("顶层 blocks 超过 " + MAX_BLOCKS + " 块");
        _validateBlocks(obj.blocks, "blocks", false, errors);
      }
      var rawLen = _len(obj);
      if(rawLen > MAX_SERIALIZED) errors.push("序列化长度超过 " + MAX_SERIALIZED);
    }catch(e){
      errors.push("校验异常: " + ((e && e.message) || _str(e)));
    }
    return {ok: errors.length === 0, errors: errors};
  }

  /* ---------- 归一化 / 安全克隆 ---------- */
  function _cleanLimited(v, max){
    var s = _cleanStr(v);
    return s.length > max ? s.slice(0, max) : s;
  }
  function _normOption(op){
    if(!_isObj(op)) return null;
    return {
      label: _cleanLimited(_hasOwn(op, "label") ? op.label : "", MAX_LABEL),
      text: _cleanLimited(_hasOwn(op, "text") ? op.text : "", MAX_TEXT)
    };
  }
  function _normBlock(b, inTab){
    if(!_isObj(b)) return null;
    var type = b.type;
    if(type === "text"){
      return {type: "text", text: _cleanLimited(_hasOwn(b, "text") ? b.text : "", MAX_TEXT)};
    }
    if(type === "reveal"){
      return {
        type: "reveal",
        label: _cleanLimited(_hasOwn(b, "label") ? b.label : "", MAX_LABEL),
        text: _cleanLimited(_hasOwn(b, "text") ? b.text : "", MAX_TEXT)
      };
    }
    if(type === "choice"){
      var rawOps = Array.isArray(b.options) ? b.options : [];
      var ops = [];
      for(var i = 0; i < rawOps.length && ops.length < MAX_OPTIONS; i++){
        var op = _normOption(rawOps[i]);
        if(op) ops.push(op);
      }
      return {type: "choice", options: ops};
    }
    if(type === "tabs"){
      if(inTab) return null;
      var rawTabs = Array.isArray(b.tabs) ? b.tabs : [];
      var tabs = [];
      for(var t = 0; t < rawTabs.length && tabs.length < MAX_TABS; t++){
        var tab = rawTabs[t];
        if(!_isObj(tab)) continue;
        var rawBlocks = Array.isArray(tab.blocks) ? tab.blocks : [];
        var blocks = [];
        for(var j = 0; j < rawBlocks.length && blocks.length < MAX_TAB_BLOCKS; j++){
          var nb = _normBlock(rawBlocks[j], true);
          if(nb) blocks.push(nb);
        }
        tabs.push({
          label: _cleanLimited(_hasOwn(tab, "label") ? tab.label : "", MAX_LABEL),
          blocks: blocks
        });
      }
      return {type: "tabs", tabs: tabs};
    }
    return null;
  }
  function normalizeFace(obj){
    var src = _isObj(obj) ? obj : {};
    var title = _hasOwn(src, "title") ? _cleanLimited(src.title, MAX_TITLE) : "";
    var rawBlocks = Array.isArray(src.blocks) ? src.blocks : [];
    var blocks = [];
    for(var i = 0; i < rawBlocks.length && blocks.length < MAX_BLOCKS; i++){
      var nb = _normBlock(rawBlocks[i], false);
      if(nb) blocks.push(nb);
    }
    var face = {version: 1, title: title, blocks: blocks};
    var guard = 0;
    while(face.blocks.length && _len(face) > MAX_SERIALIZED && guard++ < MAX_BLOCKS + 2){
      face.blocks.pop();
    }
    return face;
  }

  /* ---------- 解析 / 剥离 ---------- */
  var BLOCK_RE_SRC = "<!--\\s*<fsstage-data>([\\s\\S]*?)<\\/fsstage-data>\\s*-->";
  function _completeBlocks(s){
    var list = [];
    var re = new RegExp(BLOCK_RE_SRC, "g");
    var m;
    while((m = re.exec(s))){
      list.push({start: m.index, end: m.index + m[0].length, body: m[1]});
    }
    return list;
  }
  function _blockValid(body){
    try{
      var parsed = JSON.parse(body);
      return validateFace(parsed).ok;
    }catch(e){ return false; }
  }
  function parseFace(raw){
    var s = _str(raw);
    var blocks = _completeBlocks(s);
    if(!blocks.length) return {face: null, found: false, error: ""};
    var last = blocks[blocks.length - 1];
    var parsed;
    try{
      parsed = JSON.parse(last.body);
    }catch(e){
      return {face: null, found: true, error: "JSON 解析失败: " + ((e && e.message) || _str(e))};
    }
    var v = validateFace(parsed);
    if(!v.ok) return {face: null, found: true, error: "交互面校验失败: " + v.errors.join("; ")};
    return {face: normalizeFace(parsed), found: true, error: ""};
  }
  function stripFace(raw){
    var s = _str(raw);
    var blocks = _completeBlocks(s);
    if(!blocks.length) return {text: s, changed: false};
    var valid = [];
    for(var i = 0; i < blocks.length; i++){
      if(_blockValid(blocks[i].body)) valid.push(blocks[i]);
    }
    if(!valid.length) return {text: s, changed: false};
    var text = s;
    for(var k = valid.length - 1; k >= 0; k--){
      var b = valid[k];
      if(b.end > text.length) continue;
      var ls = text.lastIndexOf("\n", b.start - 1) + 1;
      var nl = text.indexOf("\n", b.end);
      var lineEndNoNL = nl < 0 ? text.length : nl;
      var before = text.slice(ls, b.start);
      var after = text.slice(b.end, lineEndNoNL);
      var standalone = /^[ \t\r]*$/.test(before) && /^[ \t\r]*$/.test(after);
      if(!standalone){
        text = text.slice(0, b.start) + text.slice(b.end);
        continue;
      }
      var lineEnd = nl < 0 ? text.length : nl + 1;
      var left = text.slice(0, ls);
      var right = text.slice(lineEnd);
      var leftClean = left.replace(/[ \t\r\n]+$/, "");
      var rightClean = right.replace(/^[ \t\r\n]+/, "");
      if(leftClean && rightClean){
        var trailing = left.slice(leftClean.length);
        var leading = right.slice(0, right.length - rightClean.length);
        var ln = (trailing.match(/\n/g) || []).length;
        var rn = (leading.match(/\n/g) || []).length;
        text = leftClean + ((ln >= 2 || rn >= 2) ? "\n\n" : "\n") + rightClean;
      } else {
        text = leftClean + rightClean;
      }
    }
    return {text: text, changed: true};
  }
  function buildFacePrompt(){
    return "若正文适合加入交互，请在正文结束后另起一行，附加恰好一个隐藏块："
      + "<!-- <fsstage-data>JSON</fsstage-data> -->。"
      + "JSON 结构：{\"version\":1,\"title\":\"\",\"blocks\":[...]}。"
      + "可用块：text（text 文本）；tabs（tabs:[{label,blocks}]，不可嵌套 tabs）；reveal（label,text）；choice（options:[{label,text}]）。"
      + "没有合适交互可不写块或 blocks 为空。块与指令不得混入正文；只输出合法 JSON，不写 HTML/CSS/JS/链接；所有文字只作展示。";
  }

  /* ---------- 交互状态纯函数 ---------- */
  function initialState(face){
    var f = normalizeFace(face);
    var st = {tabs: {}, revealed: {}, selected: {}};
    for(var i = 0; i < f.blocks.length; i++){
      var b = f.blocks[i];
      var p = String(i);
      if(b.type === "tabs"){
        st.tabs[p] = 0;
        var flat = 0;
        for(var t = 0; t < b.tabs.length; t++){
          var tab = b.tabs[t];
          for(var j = 0; j < tab.blocks.length; j++){
            var c = tab.blocks[j];
            var cp = p + "." + String(flat++);
            if(c.type === "reveal") st.revealed[cp] = false;
            else if(c.type === "choice") st.selected[cp] = -1;
          }
        }
      } else if(b.type === "reveal"){
        st.revealed[p] = false;
      } else if(b.type === "choice"){
        st.selected[p] = -1;
      }
    }
    return st;
  }
  function _cloneMap(m){
    var out = {};
    if(!_isObj(m)) return out;
    var keys = Object.keys(m);
    for(var i = 0; i < keys.length; i++){
      var k = keys[i];
      if(FORBIDDEN[k]) continue;
      out[k] = m[k];
    }
    return out;
  }
  function _cloneState(state){
    var s = _isObj(state) ? state : {};
    return {
      tabs: _cloneMap(s.tabs),
      revealed: _cloneMap(s.revealed),
      selected: _cloneMap(s.selected)
    };
  }
  function _pathStr(path){
    if(typeof path === "string") return path;
    if(typeof path === "number" && isFinite(path)) return String(path);
    return "";
  }
  function _parsePath(p){
    if(!/^\d+(?:\.\d+)?$/.test(p)) return null;
    var parts = p.split(".");
    var out = [];
    for(var i = 0; i < parts.length; i++){
      var n = parseInt(parts[i], 10);
      if(!isFinite(n) || String(n) !== parts[i]) return null;
      out.push(n);
    }
    return out;
  }
  function _blockAtPath(f, p){
    var parts = _parsePath(p);
    if(!parts) return null;
    if(parts.length === 1){
      var b = f.blocks[parts[0]];
      return b || null;
    }
    var top = f.blocks[parts[0]];
    if(!top || top.type !== "tabs") return null;
    if(parts.length === 2){
      var flat = [];
      for(var t = 0; t < top.tabs.length; t++){
        var tbs = top.tabs[t].blocks;
        for(var j = 0; j < tbs.length; j++) flat.push(tbs[j]);
      }
      return flat[parts[1]] || null;
    }
    if(parts.length === 3){
      var tab = top.tabs[parts[1]];
      if(!tab) return null;
      return tab.blocks[parts[2]] || null;
    }
    return null;
  }
  function applyAction(state, face, action){
    var cur = _cloneState(state);
    try{
      if(!_isObj(action) || !_isObj(face)) return cur;
      var f = normalizeFace(face);
      var type = action.type;
      if(type === "tab"){
        var tp = _pathStr(action.path);
        var tparts = _parsePath(tp);
        if(!tparts || tparts.length !== 1) return cur;
        var tb = f.blocks[tparts[0]];
        if(!tb || tb.type !== "tabs") return cur;
        var idx = Number(action.index);
        if(!isFinite(idx) || Math.floor(idx) !== idx || idx < 0 || idx >= tb.tabs.length) return cur;
        cur.tabs[tp] = idx;
        return cur;
      }
      if(type === "reveal"){
        var rp = _pathStr(action.path);
        var rb = _blockAtPath(f, rp);
        if(!rb || rb.type !== "reveal") return cur;
        cur.revealed[rp] = !(cur.revealed[rp] === true);
        return cur;
      }
      if(type === "choice"){
        var cp = _pathStr(action.path);
        var cb = _blockAtPath(f, cp);
        if(!cb || cb.type !== "choice") return cur;
        var opt = Number(action.option);
        if(!isFinite(opt) || Math.floor(opt) !== opt || opt < 0 || opt >= cb.options.length) return cur;
        cur.selected[cp] = opt;
        return cur;
      }
      return cur;
    }catch(e){
      return cur;
    }
  }
  function serializeFace(face){
    return JSON.stringify(normalizeFace(face));
  }
  function faceSummary(face){
    var f = normalizeFace(face);
    var counts = {text: 0, tabs: 0, reveal: 0, choice: 0, total: 0};
    function walk(bs){
      for(var i = 0; i < bs.length; i++){
        var b = bs[i];
        counts.total++;
        if(b.type === "tabs"){
          counts.tabs++;
          for(var t = 0; t < b.tabs.length; t++) walk(b.tabs[t].blocks);
        } else if(_hasOwn(counts, b.type)){
          counts[b.type]++;
        }
      }
    }
    walk(f.blocks);
    var parts = [];
    if(counts.text) parts.push("文本" + counts.text);
    if(counts.tabs) parts.push("分页" + counts.tabs);
    if(counts.reveal) parts.push("展开" + counts.reveal);
    if(counts.choice) parts.push("选择" + counts.choice);
    return (f.title || "交互面") + " · " + counts.total + " 块"
      + (parts.length ? "（" + parts.join("/") + "）" : "");
  }

  /* ---------- 状态存储 ---------- */
  function faceStateKey(scope, pieceId){
    return PREFIX + _str(scope) + "::" + _str(pieceId);
  }
  function _int(v){
    return (typeof v === "number" && isFinite(v) && Math.floor(v) === v) ? v : null;
  }
  function _sanitizeState(raw, face){
    var hasFace = _isObj(face);
    if(!hasFace){
      var loose = {tabs: {}, revealed: {}, selected: {}};
      if(!_isObj(raw)) return loose;
      return _stateForSave(raw);
    }
    var init = initialState(face);
    if(!_isObj(raw)) return init;
    var f = normalizeFace(face);
    var out = init;
    if(_isObj(raw.tabs)){
      var tk = Object.keys(init.tabs);
      for(var i = 0; i < tk.length; i++){
        var k = tk[i];
        if(!_hasOwn(raw.tabs, k)) continue;
        var n = _int(Number(raw.tabs[k]));
        if(n == null || n < 0) continue;
        var parts = _parsePath(k);
        var tb = parts && parts.length === 1 ? f.blocks[parts[0]] : null;
        if(tb && tb.type === "tabs" && n >= tb.tabs.length) continue;
        out.tabs[k] = n;
      }
    }
    if(_isObj(raw.revealed)){
      var rk = Object.keys(init.revealed);
      for(var r = 0; r < rk.length; r++){
        var k2 = rk[r];
        if(_hasOwn(raw.revealed, k2) && typeof raw.revealed[k2] === "boolean")
          out.revealed[k2] = raw.revealed[k2];
      }
    }
    if(_isObj(raw.selected)){
      var sk = Object.keys(init.selected);
      for(var s = 0; s < sk.length; s++){
        var k3 = sk[s];
        if(!_hasOwn(raw.selected, k3)) continue;
        var o = _int(Number(raw.selected[k3]));
        if(o == null || o < -1) continue;
        var b = _blockAtPath(f, k3);
        if(!b || b.type !== "choice") continue;
        if(o >= b.options.length) continue;
        out.selected[k3] = o;
      }
    }
    return out;
  }
  function _loadArgs(a, b, c, argc){
    if(argc >= 3) return {key: faceStateKey(a, b), face: c};
    if(argc === 2 && typeof a === "string" && a.indexOf(PREFIX) === 0) return {key: a, face: b};
    if(argc === 2 && _isObj(b)) return {key: _str(a), face: b};
    if(argc === 2) return {key: faceStateKey(a, b), face: null};
    return {key: _str(a), face: null};
  }
  function loadFaceState(a, b, c){
    var args = _loadArgs(a, b, c, arguments.length);
    var init = initialState(args.face);
    try{
      var ls = _ls();
      var raw = ls ? ls.getItem(args.key) : null;
      if(!raw) return init;
      var parsed = JSON.parse(raw);
      if(!_isObj(parsed)) return init;
      return _sanitizeState(parsed, args.face);
    }catch(e){
      return init;
    }
  }
  function _stateForSave(state){
    var out = {tabs: {}, revealed: {}, selected: {}};
    if(!_isObj(state)) return out;
    if(_isObj(state.tabs)){
      var tk = Object.keys(state.tabs);
      for(var i = 0; i < tk.length; i++){
        var k = tk[i];
        if(FORBIDDEN[k]) continue;
        var n = _int(Number(state.tabs[k]));
        if(n != null && n >= 0) out.tabs[k] = n;
      }
    }
    if(_isObj(state.revealed)){
      var rk = Object.keys(state.revealed);
      for(var r = 0; r < rk.length; r++){
        var k2 = rk[r];
        if(!FORBIDDEN[k2] && typeof state.revealed[k2] === "boolean")
          out.revealed[k2] = state.revealed[k2];
      }
    }
    if(_isObj(state.selected)){
      var sk = Object.keys(state.selected);
      for(var s = 0; s < sk.length; s++){
        var k3 = sk[s];
        if(FORBIDDEN[k3]) continue;
        var o = _int(Number(state.selected[k3]));
        if(o != null && o >= -1) out.selected[k3] = o;
      }
    }
    return out;
  }
  function saveFaceState(a, b, c){
    var key, state;
    if(arguments.length >= 3){
      key = faceStateKey(a, b);
      state = c;
    } else {
      key = _str(a);
      state = b;
    }
    var out = _stateForSave(state);
    try{
      var ls = _ls();
      if(ls && typeof ls.setItem === "function") ls.setItem(key, JSON.stringify(out));
    }catch(e){ console.warn("[fusheng]", (e && e.message) || e); }
    return out;
  }
  function clearFaceState(a, b){
    var key;
    if(arguments.length >= 2 && !(typeof a === "string" && a.indexOf(PREFIX) === 0))
      key = faceStateKey(a, b);
    else key = _str(a);
    try{
      var ls = _ls();
      if(ls && typeof ls.removeItem === "function") ls.removeItem(key);
    }catch(e){ console.warn("[fusheng]", (e && e.message) || e); }
  }

  return {
    PREFIX: PREFIX,
    MAX_TITLE: MAX_TITLE,
    MAX_BLOCKS: MAX_BLOCKS,
    MAX_TABS: MAX_TABS,
    MAX_TAB_BLOCKS: MAX_TAB_BLOCKS,
    MAX_TEXT: MAX_TEXT,
    MAX_LABEL: MAX_LABEL,
    MAX_OPTIONS: MAX_OPTIONS,
    MAX_SERIALIZED: MAX_SERIALIZED,
    validateFace: validateFace,
    normalizeFace: normalizeFace,
    parseFace: parseFace,
    stripFace: stripFace,
    buildFacePrompt: buildFacePrompt,
    initialState: initialState,
    applyAction: applyAction,
    serializeFace: serializeFace,
    faceSummary: faceSummary,
    faceStateKey: faceStateKey,
    loadFaceState: loadFaceState,
    saveFaceState: saveFaceState,
    clearFaceState: clearFaceState
  };
});
