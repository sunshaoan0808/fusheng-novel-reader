/* 统一"写入失败"用户可见提示 (P1-8)。
 * 此前各模块 localStorage.setItem 失败被空 catch 静默吞掉 → 配额满即永久丢数据无提示。
 * 本工具优先 rpToast 轻提示，降级 console.warn，绝不抛错（提示本身不能打断业务）。
 *
 * B7 (2026-12-13): 全局普查出 207 处 localStorage.setItem，其中 186 处 catch 只打 console
 * （用户看不见）。逐处改易漏且污染业务代码，故在此"集中包装"：给 Storage.prototype.setItem
 * 套一层守卫——任何直写失败（含第三方遗留写法）都会走本模块的提示与状态位，且不影响原有
 * 控制流（原样抛出，调用方的 try/catch 语义不变）。业务代码里已有的显式 RP_WARN.saveFail
 * 调用继续有效，守卫对同一键 10s 内只提示一次，避免批量写刷屏。
 * 同时记录 lastFail（设置页「本机存储」卡展示上次写入失败时间/键），供备份健康状态使用。 */
var RP_WARN = (function(){
  var THROTTLE_MS = 10000;
  var lastFail = null;      /* {ts, key, message, quota} 最近一次写入失败 */
  var warns = 0;            /* 累计提示次数（含节流掉的不计） */
  var seen = {};            /* key → 上次提示时间戳（节流） */
  var guardOn = false;
  function now(){ try{ return Date.now(); }catch(e){ return 0; } }
  function isQuota(e){
    if(!e) return false;
    var n = e.name || "", c = e.code;
    return n === "QuotaExceededError" || n === "NS_ERROR_DOM_QUOTA_REACHED" ||
           c === 22 || c === 1014;
  }
  function _record(key, e, text){
    try{ lastFail = { ts: now(), key: String(key == null ? "" : key), message: text, quota: isQuota(e) }; }catch(e1){ }
  }
  function _throttled(key){
    var k = String(key == null ? "" : key);
    var t = now();
    if(seen[k] && t - seen[k] < THROTTLE_MS) return true;
    seen[k] = t;
    return false;
  }
  function _show(text, e){
    warns++;
    try{ if(typeof window !== "undefined" && typeof window.rpToast === "function"){ window.rpToast(text); return; } }catch(e1){ console.warn('[fusheng]', e1 && e1.message || e1); }
    try{ if(typeof console !== "undefined" && console.warn) console.warn("[save-fail]", text, e); }catch(e2){ console.warn('[fusheng]', e2 && e2.message || e2); }
  }
  /* msg 可选：给业务专属文案；缺省用通用文案。key 可选：用于节流与状态位定位 */
  function saveFail(msg, e, key){
    var text = msg || (isQuota(e) ? "存储空间已满，保存失败" : "保存失败");
    _record(key, e, text);
    if(_throttled(key || text)) return false;
    _show(text, e);
    return true;
  }
  /* 集中包装守卫：幂等；返回是否已装上。Node 测试可传 fakeWin 走同一路径 */
  function installGuard(win){
    var w = win || (typeof window !== "undefined" ? window : null);
    if(guardOn) return true;
    try{
      var proto = w && w.Storage && w.Storage.prototype;
      if(!proto || typeof proto.setItem !== "function") return false;
      var orig = proto.setItem;
      if(orig.__rpWarnGuarded) { guardOn = true; return true; }
      var patched = function(k, v){
        try{ return orig.call(this, k, v); }
        catch(err){ saveFail(null, err, k); throw err; }
      };
      try{ patched.__rpWarnGuarded = true; }catch(e){ }
      proto.setItem = patched;
      guardOn = true;
    }catch(e){ try{ console.warn('[fusheng]', e && e.message || e); }catch(e1){} }
    return guardOn;
  }
  function status(){ return { guard: guardOn, lastFail: lastFail, warns: warns }; }
  function clearFail(){ lastFail = null; }
  return { saveFail: saveFail, isQuota: isQuota, installGuard: installGuard,
    status: status, clearFail: clearFail,
    get lastFail(){ return lastFail; } };
})();
if(typeof window !== "undefined" && window && !window.RP_WARN) window.RP_WARN = RP_WARN;
/* 装守卫：浏览器里给 Storage.prototype 套提示；无 Storage（Node/测试桩）时静默跳过 */
try{ RP_WARN.installGuard(); }catch(e){ }
if(typeof module !== "undefined" && module.exports) module.exports = RP_WARN;
