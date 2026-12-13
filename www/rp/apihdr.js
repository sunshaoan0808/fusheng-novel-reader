/* OpenCode Go 端点适配（2026-12-06）：zen/go 网关强制 x-opencode-session 头，
 * 缺失时 POST /chat/completions 回 400 MissingSessionID（GET /models 不要求，
 * 故设置页测试连接会「(1) Key 有效 -> (2) 报错」；且该 400 无跨域头，
 * WebView 只报 Failed to fetch，看不到真因）。认出 Go 地址后自动带头：
 * 会话 id 装机生成一次、存 localStorage 稳定复用（网关只要求有值可路由，
 * 任意稳定字符串即可）。其余端点不加，避免多余的预检头。 */
(function(){
  /* F-N1/F-B1: 锚定 scheme/authority/path，与原生 ndFetchUrlAllowed 同口径；
     不依赖 URL 全局（vm 沙箱/旧 WebView 可能缺失） */
  function isGo(base){
    var m = /^([a-z][a-z0-9+.-]*):\/\/([^\/?#]*)(.*)$/i.exec(String(base || ""));
    if(!m || m[1].toLowerCase() !== "https") return false;
    var auth = m[2].toLowerCase();
    if(auth !== "opencode.ai" && auth !== "opencode.ai:443") return false;
    return /^\/zen\/go(?:[\/?#]|$)/.test(m[3]);
  }
  function sessionId(){
    try{
      var s = localStorage.getItem("nd_oc_session");
      if(!s){
        s = "ses_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
        localStorage.setItem("nd_oc_session", s);
      }
      return s;
    }catch(e){ return "ses_fusheng_app"; }
  }
  window.__apiHdr = function(base){
    return isGo(base) ? {"x-opencode-session": sessionId()} : {};
  };
  window.__isGoEndpoint = isGo;
})();
