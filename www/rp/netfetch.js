/* 原生网络通道（2026-12-06）：OpenCode Go 网关的跨域策略不许浏览器带
 * x-opencode-session 头（预检 Allow-Headers 只有 Content-Type/Authorization），
 * WebView fetch 永远发不出 Go 的聊天请求。改走安卓原生层：请求参数经 JsBridge
 * 交给原生 HttpURLConnection 发出（原生不受跨域限制），响应分片回灌 JS。
 * __apiFetch 是 API 调用点的统一入口：Go 地址 + 原生桥可用 -> 原生通道；
 * 其余一律原生 fetch，行为不变。请求体过大（>900KB，如带图 vision）时桥参数
 * 传递不可靠，回落 fetch（Go+大图暂不支持，与此前一致）。 */
(function(){
  var seq = 0;
  var pending = {};

  function b64ToBytes(b64){
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for(var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function abortError(){
    var e = new Error("The operation was aborted");
    e.name = "AbortError";
    return e;
  }

  /* 流式读取器：按自己的偏移读 entry.all（全量缓冲），与缓冲式消费互不干扰 */
  function Reader(entry){
    this.entry = entry;
    this.pos = 0;
  }
  Reader.prototype.read = function(){
    var e = this.entry;
    if(this.pos < e.all.length) return Promise.resolve({done: false, value: e.all[this.pos++]});
    if(e.error) return Promise.reject(e.error);
    if(e.done) return Promise.resolve({done: true, value: undefined});
    var self = this;
    return new Promise(function(res, rej){ e.waiters.push({reader: self, res: res, rej: rej}); });
  };
  Reader.prototype.cancel = function(){
    var e = this.entry;
    if(e.id && window.Android && Android.ndFetchAbort) { try{ Android.ndFetchAbort(e.id); }catch(_){ } }
    e.done = true; pump(e);
    return Promise.resolve();
  };

  function pump(e){
    if(e.waiters.length){
      var rest = [];
      for(var i = 0; i < e.waiters.length; i++){
        var w = e.waiters[i];
        if(w.reader.pos < e.all.length) w.res({done: false, value: e.all[w.reader.pos++]});
        else if(e.error) w.rej(e.error);
        else if(e.done) w.res({done: true, value: undefined});
        else rest.push(w);
      }
      e.waiters = rest;
    }
    if(e.done && e._allRes){ var r = e._allRes; e._allRes = null; r(e); }
  }
  function whenAll(e){
    if(e.done) return Promise.resolve(e);
    return new Promise(function(res){ e._allRes = res; });
  }
  function allBytes(e){
    return whenAll(e).then(function(){
      if(e.error) throw e.error;
      var n = 0, i;
      for(i = 0; i < e.all.length; i++) n += e.all[i].length;
      var out = new Uint8Array(n), off = 0;
      for(i = 0; i < e.all.length; i++){ out.set(e.all[i], off); off += e.all[i].length; }
      return out;
    });
  }

  function NdResponse(entry){
    this._e = entry;
    this.status = entry.status || 0;
    this.ok = this.status >= 200 && this.status < 300;
    var self = this;
    this.body = { getReader: function(){ return new Reader(entry); } };
    this.text = function(){
      return allBytes(entry).then(function(b){ return new TextDecoder().decode(b); });
    };
    this.json = function(){ return self.text().then(function(t){ return JSON.parse(t); }); };
    this.arrayBuffer = function(){
      return allBytes(entry).then(function(b){ return b.buffer; });
    };
    this.blob = function(){
      return allBytes(entry).then(function(b){ return new Blob([b]); });
    };
  }

  function settleHead(e){
    if(e._headRes){ var r = e._headRes; e._headRes = null; r(new NdResponse(e)); }
  }
  window.__ndFetchHead = function(id, status){
    var e = pending[id]; if(!e) return;
    e.status = status;
    settleHead(e);
  };
  window.__ndFetchChunk = function(id, b64){
    var e = pending[id]; if(!e) return;
    e.all.push(b64ToBytes(b64));
    pump(e);
  };
  window.__ndFetchDone = function(id){
    var e = pending[id]; if(!e) return;
    e.done = true;
    settleHead(e);
    pump(e);
    delete pending[id];
  };
  window.__ndFetchError = function(id, msg){
    var e = pending[id]; if(!e) return;
    e.error = new Error(msg || "原生请求失败");
    e.done = true;
    settleHead(e);
    pump(e);
    delete pending[id];
  };

  function bridgeFetch(url, opts){
    return new Promise(function(resolve, reject){
      var id = "ndf" + (++seq) + "_" + Date.now().toString(36);
      var entry = {id: id, status: 0, all: [], waiters: [], done: false, error: null, _headRes: null, _allRes: null};
      pending[id] = entry;
      var headPromise = new Promise(function(res){ entry._headRes = res; });
      var signal = opts && opts.signal;
      function onAbort(){
        try{ if(window.Android && Android.ndFetchAbort) Android.ndFetchAbort(id); }catch(_){ }
        entry.error = abortError();
        entry.done = true;
        settleHead(entry);
        pump(entry);
        delete pending[id];
      }
      if(signal){
        if(signal.aborted){ entry.error = abortError(); entry.done = true; delete pending[id]; reject(entry.error); return; }
        if(signal.addEventListener) signal.addEventListener("abort", onAbort, {once: true});
      }
      headPromise.then(function(resp){
        if(entry.error && !entry.status) reject(entry.error);
        else resolve(resp);
      });
      try{
        Android.ndFetch(id, (opts && opts.method) || "GET", url,
          JSON.stringify((opts && opts.headers) || {}),
          (opts && opts.body) || "");
      }catch(err){
        delete pending[id];
        reject(err);
      }
    });
  }

  window.__apiFetch = function(url, opts){
    opts = opts || {};
    var body = opts.body || "";
    var viaBridge = (window.__isGoEndpoint && window.__isGoEndpoint(url))
      || /\/__music(?:\/|$)/.test(String(url || ""));
    if(viaBridge
       && window.Android && typeof Android.ndFetch === "function"
       && String(body).length <= 900000){
      return bridgeFetch(url, opts);
    }
    return fetch(url, opts);
  };
})();
