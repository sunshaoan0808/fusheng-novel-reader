/* v41 API Key 安全存储（可选路径）/ optional secure storage for API keys
 *
 * 真机（Android 壳带 ndSecret* 桥）且自检通过时：
 *   受保护的 localStorage 项（nd_api_cfg_v1 / nd_distill_llm 的 .key，nd_api_profiles[i].key）
 *   写入时把 Key 剥出来交给原生 Android Keystore（AES-256-GCM）加密保存，localStorage 里只留空串 + 标记；
 *   读出时再把 Key 注回去。拦截点在 Storage.prototype，所以所有直接读 localStorage 的模块
 *   （app.js getCfg、distill_llm、soul_config、soul_runtime…）无需改动。
 * 其它环境（浏览器预览、单测 vm、旧版壳、Keystore 不可用）：完全不生效，行为与旧版一致（明文 localStorage）。
 * 任一步失败都回退明文写入，绝不丢 Key。
 * 必须在任何读取 API 配置的脚本之前加载（index.html <head>）。 */
(function(root){
  "use strict";
  var SENT = "\u0000ND_IO_ERROR";
  var MARK = "__nd_sec";
  /* 受保护项：obj = 顶层对象的 .key；arr = 数组每个元素的 .key */
  /* v2 = nd_llm_v2.conns[i].key（按 conn.id）；v2bak = nd_llm_v2_bak.keys{} 整体（llm-v2 W1） */
  var PROTECTED = { "nd_api_cfg_v1": "obj", "nd_distill_llm": "obj", "nd_api_profiles": "arr", "nd_llm_providers_v1": "arr",
    "nd_llm_v2": "v2", "nd_llm_v2_bak": "v2bak" };
  /* F-K1: obj 类逐字段保护（生图/TTS Key 同样不落明文）；未列出的 obj 默认只保护 .key */
  var FIELDS = { "nd_api_cfg_v1": ["key", "imgKey", "ttsKey", "asrKey"] };
  function fieldsOf(k){ return FIELDS[k] || ["key"]; }
  var state = { enabled: false, reason: "init", migrated: 0 };
  var api = {
    PROTECTED: PROTECTED,
    /** @returns {boolean} 安全存储是否已启用（真机 + Keystore 自检通过） */
    enabled: function(){ return state.enabled; },
    /** @returns {{ enabled: boolean, reason: string, migrated: number }} */
    status: function(){ return { enabled: state.enabled, reason: state.reason, migrated: state.migrated }; },
    /* llm-v2 W1 (§3.1)：原始字节读写，绕过 Key 注回/剥离，备份与“恢复迁移前备份”专用。
     * rawGet 读到落盘态（密文标记态）；rawSet 原样写回、不走 strip
     * （strip 遇到“空 key + 标记”的串会删掉 Keystore 条目，恢复备份绝不能走 setItem）。 */
    /** @param {string} k @returns {string|null} */
    rawGet: function(k){ return rawIO.get(String(k)); },
    /** @param {string} k @param {string} v @returns {boolean} */
    rawSet: function(k, v){ return rawIO.set(String(k), String(v)); }
  };
  root.RP_SECURE = api;
  if(typeof module !== "undefined" && module.exports) module.exports = api;

  var A = root.Android;
  var hasBridge = !!(A && typeof A.ndSecretPut === "function" && typeof A.ndSecretGet === "function"
    && typeof A.ndSecretDel === "function");
  var SP = (typeof root.Storage === "function" && root.Storage.prototype) || null;
  var LS = null;
  try{ LS = root.localStorage || null; }catch(e){ LS = null; }
  var rawIO = {
    get: function(k){ try{ return LS ? LS.getItem(k) : null; }catch(e){ return null; } },
    set: function(k, v){ try{ if(!LS) return false; LS.setItem(k, v); return true; }catch(e){ return false; } }
  };
  function v2Slot(c, i){ return (typeof c.id === "string" && c.id) ? "id:" + c.id : "#" + i; }
  if(!hasBridge){ state.reason = "no-bridge"; return; }
  if(!SP || !LS){ state.reason = "no-storage"; return; }

  function secName(k){ return k.replace(/[^A-Za-z0-9_.-]/g, "_") + "__key"; }
  function sPut(n, v){ try{ return A.ndSecretPut(n, v) === true; }catch(e){ return false; } }
  function sGet(n){ try{ var v = A.ndSecretGet(n); return v === undefined ? null : v; }catch(e){ return SENT; } }
  function sDel(n){ try{ return A.ndSecretDel(n) === true; }catch(e){ return false; } }

  /* 自检：写读删一次随机值，任何异常都不启用 */
  try{
    if(typeof A.ndSecretAvailable === "function" && A.ndSecretAvailable() !== true){ state.reason = "keystore-unavailable"; return; }
    var probe = "p" + Math.random().toString(36).slice(2) + Date.now();
    if(!sPut("nd_selftest", probe) || sGet("nd_selftest") !== probe){ state.reason = "selftest-failed"; return; }
    sDel("nd_selftest");
  }catch(e){ state.reason = "selftest-error"; return; }

  /* 写入：剥 Key → 原生加密；失败返回原文（明文回退） */
  function strip(k, raw){
    var kind = PROTECTED[k], o;
    try{ o = JSON.parse(raw); }catch(e){ return raw; }
    if(kind === "obj"){
      if(!o || typeof o !== "object" || Array.isArray(o)) return raw;
      var fs = fieldsOf(k), vals = {}, any = false;
      fs.forEach(function(f){ if(typeof o[f] === "string" && o[f]){ vals[f] = o[f]; any = true; } });
      if(!any){ delete o[MARK]; delete o[MARK + "_img"]; sDel(secName(k)); sDel(secName(k + ".imgKey")); return JSON.stringify(o); }
      if(!sPut(secName(k), JSON.stringify(vals))) return raw;
      fs.forEach(function(f){ if(vals[f]) o[f] = ""; });
      o[MARK] = 2;
      /* v1 三字段单槽为唯一写口：旧独立 img 槽写成功后清掉，防双写分叉 */
      if(o[MARK + "_img"]){ delete o[MARK + "_img"]; sDel(secName(k + ".imgKey")); }
      return JSON.stringify(o);
    }
    if(kind === "arr"){
      if(!Array.isArray(o)) return raw;
      var keys = o.map(function(p){ return (p && typeof p === "object" && typeof p.key === "string") ? p.key : ""; });
      if(!keys.some(Boolean)){ o.forEach(function(p){ if(p && typeof p === "object") delete p[MARK]; }); sDel(secName(k)); return JSON.stringify(o); }
      if(!sPut(secName(k), JSON.stringify(keys))) return raw;
      o.forEach(function(p, i){ if(p && typeof p === "object" && keys[i]){ p.key = ""; p[MARK] = 1; } });
      return JSON.stringify(o);
    }
    if(kind === "v2"){
      if(!o || typeof o !== "object" || Array.isArray(o) || !Array.isArray(o.conns)) return raw;
      var km = {}, anyK = false;
      o.conns.forEach(function(c, i){
        if(c && typeof c === "object" && typeof c.key === "string" && c.key){ km[v2Slot(c, i)] = c.key; anyK = true; }
      });
      if(!anyK){ o.conns.forEach(function(c){ if(c && typeof c === "object") delete c[MARK]; }); sDel(secName(k)); return JSON.stringify(o); }
      if(!sPut(secName(k), JSON.stringify(km))) return raw;
      o.conns.forEach(function(c, i){ if(c && typeof c === "object" && c.key && km[v2Slot(c, i)] !== undefined){ c.key = ""; c[MARK] = 1; } });
      return JSON.stringify(o);
    }
    if(kind === "v2bak"){
      /* keys{} 是旧键原始串；整体收进 Keystore 兜底（某源键原本是明文时也不落盘明文） */
      if(!o || typeof o !== "object" || Array.isArray(o) || !o.keys || typeof o.keys !== "object") return raw;
      var blob = JSON.stringify(o.keys);
      if(blob === "{}"){ delete o[MARK]; sDel(secName(k)); return JSON.stringify(o); }
      if(!sPut(secName(k), blob)) return raw;
      o.keys = {}; o[MARK] = 1;
      return JSON.stringify(o);
    }
    return raw;
  }
  /* 读出：把 Key 注回去，并去掉标记；解密失败时 Key 为空串（用户需重填），不抛错 */
  function inject(k, raw){
    if(raw == null || raw.indexOf(MARK) < 0) return raw;
    var kind = PROTECTED[k], o;
    try{ o = JSON.parse(raw); }catch(e){ return raw; }
    var sec = sGet(secName(k));
    if(sec === SENT) throw new Error("secure storage read failed: " + k);
    if(kind === "obj" && o && typeof o === "object" && !Array.isArray(o)){
      if(o[MARK]){
        if(o[MARK] === 2){
          var m = {};
          try{ m = sec ? (JSON.parse(sec) || {}) : {}; }catch(e){ m = {}; }
          fieldsOf(k).forEach(function(f){ if(Object.prototype.hasOwnProperty.call(m, f)) o[f] = m[f] || ""; });
        } else { o.key = sec || ""; } /* 旧格式 MARK=1：密文即裸 key */
        delete o[MARK];
      }
      if(o[MARK + "_img"]){
        var im = sGet(secName(k + ".imgKey"));
        if(im === SENT) throw new Error("secure storage read failed: " + k + ".imgKey");
        if(!o.imgKey) o.imgKey = im || "";
        delete o[MARK + "_img"];
      }
      return JSON.stringify(o);
    }
    if(kind === "arr" && Array.isArray(o)){
      var keys = [];
      try{ keys = sec ? JSON.parse(sec) : []; }catch(e){ keys = []; }
      o.forEach(function(p, i){ if(p && typeof p === "object" && p[MARK]){ p.key = (keys && keys[i]) || ""; delete p[MARK]; } });
      return JSON.stringify(o);
    }
    if(kind === "v2" && o && typeof o === "object" && !Array.isArray(o) && Array.isArray(o.conns)){
      var km = {};
      try{ km = sec ? JSON.parse(sec) : {}; }catch(e){ km = {}; }
      if(!km || typeof km !== "object") km = {};
      o.conns.forEach(function(c, i){
        if(c && typeof c === "object" && c[MARK]){ var kv = km[v2Slot(c, i)]; c.key = typeof kv === "string" ? kv : ""; delete c[MARK]; }
      });
      return JSON.stringify(o);
    }
    if(kind === "v2bak" && o && typeof o === "object" && !Array.isArray(o) && o[MARK]){
      var bk = null;
      try{ bk = sec ? JSON.parse(sec) : null; }catch(e){ bk = null; }
      o.keys = (bk && typeof bk === "object") ? bk : {};
      if(!bk) o.keysBroken = 1;
      delete o[MARK];
      return JSON.stringify(o);
    }
    return raw;
  }

  var oGet = SP.getItem, oSet = SP.setItem, oRem = SP.removeItem, oClr = SP.clear;
  function isLS(s){ return s === LS; }
  SP.getItem = function(k){
    var v = oGet.apply(this, arguments);
    if(isLS(this) && Object.prototype.hasOwnProperty.call(PROTECTED, k)) return inject(String(k), v);
    return v;
  };
  SP.setItem = function(k, v){
    if(isLS(this) && Object.prototype.hasOwnProperty.call(PROTECTED, k)){
      var s = String(v);
      try{ s = strip(String(k), s); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      return oSet.call(this, k, s);
    }
    return oSet.apply(this, arguments);
  };
  SP.removeItem = function(k){
    if(isLS(this) && Object.prototype.hasOwnProperty.call(PROTECTED, k)) { sDel(secName(String(k))); sDel(secName(String(k) + ".imgKey")); }
    return oRem.apply(this, arguments);
  };
  SP.clear = function(){
    if(isLS(this)){ try{ if(typeof A.ndSecretClear === "function") A.ndSecretClear(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
    return oClr.apply(this, arguments);
  };
  state.enabled = true; state.reason = "ok";
  rawIO.get = function(k){ try{ return oGet.call(LS, k); }catch(e){ return null; } };
  rawIO.set = function(k, v){ try{ oSet.call(LS, k, v); return true; }catch(e){ return false; } };

  /* 迁移：已有的明文 Key 立刻搬进 Keystore */
  Object.keys(PROTECTED).forEach(function(k){
    try{
      var raw = oGet.call(LS, k);
      if(raw == null) return;
      raw = inject(k, raw);
      var out = strip(k, raw);
      if(out !== raw && out.indexOf(MARK) >= 0){ oSet.call(LS, k, out); state.migrated++; }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  });
})(typeof window !== "undefined" ? window : globalThis);
