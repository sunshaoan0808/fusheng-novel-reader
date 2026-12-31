'use strict';
/* 2026-12-16: image generation proxy for dev page / standalone beta APK.
 * /__dev/img/v1/* -> http://127.0.0.1:13000/v1/* (SSH tunnel to main chatgpt2api).
 * The chatgpt2api auth key is read from a 600 file on this host; never sent to browser.
 * Shared client token is read from dev-auth (env/file); missing token fails closed.
 */
const http = require('http');
const fs = require('fs');
const devAuth = require('./dev-auth');

const DEFAULT_UPSTREAM_TIMEOUT_MS = 120000;
const MAX_UPSTREAM_ATTEMPTS = 2; /* initial attempt + at most one retry */
const MAX_REPLAY_BODY_BYTES = 1024 * 1024; /* bodies above 1MB are streamed, never cached/replayed */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
};

const limiter = devAuth.createRateLimiter({ limit: 60, windowMs: 60000 });

function imgKey(){
  try{ return fs.readFileSync('/home/ubuntu/.hermes/secrets/chatgpt2api.key', 'utf8').trim(); }
  catch(e){ return ''; }
}

function upstreamTimeoutMs(){
  const raw = (process.env.DEV_IMG_UPSTREAM_TIMEOUT_MS || process.env.DEV_IMG_PROXY_TIMEOUT_MS || '').trim();
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_UPSTREAM_TIMEOUT_MS;
}

function sendJson(res, status, obj, extra){
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json'
  }, CORS, extra || {}));
  res.end(JSON.stringify(obj));
}

function logRequest(entry){
  try{
    process.stdout.write(JSON.stringify(entry) + '\n');
  }catch(_e){}
}

function safeEndClient(res){
  try{
    if(!res || res.writableEnded || res.destroyed) return;
    if(typeof res.destroy === 'function') res.destroy();
    else if(typeof res.end === 'function') res.end();
  }catch(_e){}
}

function classifyUpstreamError(e){
  const code = e && e.code ? String(e.code) : '';
  const msg = e && e.message ? String(e.message) : '';
  if(code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT' || /timeout/i.test(msg)){
    return {
      category: 'timeout',
      status: 504,
      code: 'dev_img_upstream_timeout',
      message: 'dev-server img proxy: upstream timeout',
      retryable: true
    };
  }
  if(code === 'ECONNRESET' || code === 'EPIPE' || code === 'ECONNABORTED' ||
     /socket hang up/i.test(msg) || /reset/i.test(msg)){
    return {
      category: 'connection_reset',
      status: 502,
      code: 'dev_img_upstream_reset',
      message: 'dev-server img proxy: upstream reset',
      retryable: true
    };
  }
  return {
    category: 'upstream_error',
    status: 502,
    code: 'dev_img_upstream_error',
    message: 'dev-server img proxy: upstream unavailable',
    retryable: false
  };
}

function handle(req, res, url){
  const startedAt = Date.now();
  const method = req && req.method ? String(req.method) : '';
  const logPath = String(url || '').split('?')[0];
  let logged = false;
  let done = false;
  let attempts = 0;
  let clientStarted = false;
  let statusSent = 0;
  let bodyState = null;
  let activeAttempt = null;

  function finishLog(status, errorCategory){
    if(logged) return;
    logged = true;
    logRequest({
      time: new Date().toISOString(),
      method: method,
      path: logPath,
      status: Number.isFinite(status) ? status : 0,
      duration_ms: Math.max(0, Date.now() - startedAt),
      attempt: attempts,
      error: errorCategory || null
    });
  }

  function responseStarted(){
    return clientStarted || !!(res && res.headersSent);
  }

  function sendEarly(status, obj, extra, errorCategory){
    if(done || logged) return;
    done = true;
    try{
      sendJson(res, status, obj, extra);
      statusSent = status;
      clientStarted = true;
    }catch(_e){
      safeEndClient(res);
    }
    finishLog(status, errorCategory);
  }

  function abortActiveAttempt(){
    const a = activeAttempt;
    activeAttempt = null;
    if(!a) return;
    if(a.timer){
      clearTimeout(a.timer);
      a.timer = null;
    }
    try{ if(a.ures && typeof a.ures.destroy === 'function') a.ures.destroy(); }catch(_e){}
    try{ if(a.up && typeof a.up.destroy === 'function') a.up.destroy(); }catch(_e){}
  }

  if(req && res && typeof res.on === 'function'){
    res.on('close', ()=>{
      if(logged || done) return;
      if(res.writableEnded) return;
      done = true;
      finishLog(statusSent || 0, 'client_aborted');
      abortActiveAttempt();
    });
  }

  if(req.method === 'OPTIONS'){
    try{
      res.writeHead(204, CORS);
      res.end();
      statusSent = 204;
      clientStarted = true;
    }catch(_e){}
    done = true;
    finishLog(204, null);
    return;
  }
  const auth = devAuth.check(req);
  if(!auth.ok){
    sendEarly(auth.status, {
      error: {
        message: auth.status === 503
          ? 'dev-server: proxy auth not configured'
          : 'dev-server: unauthorized'
      }
    }, null, auth.status === 503 ? 'auth_not_configured' : 'unauthorized');
    return;
  }
  const rl = limiter(req);
  if(!rl.ok){
    sendEarly(429, {
      error: { message: 'dev-server: rate limit exceeded' }
    }, { 'Retry-After': String(rl.retryAfter) }, 'rate_limited');
    return;
  }
  const key = imgKey();
  if(!key){
    sendEarly(502, {error:{message:'dev-server: no chatgpt2api key'}}, null, 'no_upstream_key');
    return;
  }
  const rest = url.replace(/^\/__dev\/img/, '');
  let u;
  try{ u = new URL('http://127.0.0.1:13000' + rest); }
  catch(e){
    done = true;
    try{
      res.writeHead(400, Object.assign({'Content-Type':'text/plain; charset=utf-8'}, CORS));
      res.end('bad img url');
      statusSent = 400;
      clientStarted = true;
    }catch(_e){}
    finishLog(400, 'bad_url');
    return;
  }

  function buildHeaders(){
    const headers = {};
    if(req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
    if(req.headers['accept']) headers['accept'] = req.headers['accept'];
    if(bodyState && bodyState.mode === 'buffer'){
      if(req.headers['content-length'] !== undefined || bodyState.body.length > 0){
        headers['content-length'] = String(bodyState.body.length);
      }
    }else if(req.headers['content-length']){
      headers['content-length'] = req.headers['content-length'];
    }
    headers['authorization'] = 'Bearer ' + key;
    return headers;
  }

  function handleFinalFailure(info){
    if(done || logged) return;
    done = true;
    if(responseStarted()){
      safeEndClient(res);
      finishLog(statusSent || (res && res.statusCode) || 0, info.category);
      return;
    }
    try{
      if(req && typeof req.unpipe === 'function') req.unpipe();
      if(req && typeof req.resume === 'function') req.resume();
    }catch(_e){}
    try{
      sendJson(res, info.status, {
        error: { code: info.code, message: info.message }
      });
      statusSent = info.status;
      clientStarted = true;
    }catch(_e){
      safeEndClient(res);
    }
    finishLog(info.status, info.category);
  }

  function scheduleRetry(){
    if(done || logged) return;
    setImmediate(()=>{
      if(done || logged) return;
      startAttempt();
    });
  }

  function handleAttemptFailure(info){
    if(done || logged) return;
    const canRetry = !!info.retryable &&
      !!bodyState && bodyState.replayable &&
      attempts < MAX_UPSTREAM_ATTEMPTS &&
      !responseStarted();
    if(canRetry){
      scheduleRetry();
      return;
    }
    handleFinalFailure(info);
  }

  function startAttempt(){
    if(done || logged) return;
    attempts++;
    const timeoutMs = upstreamTimeoutMs();
    const headers = buildHeaders();
    let attemptDone = false;
    let timer = null;
    let uresRef = null;
    let streamStatus = 0;
    let streamError = null;
    const attempt = { up: null, ures: null, timer: null };
    activeAttempt = attempt;

    function endAttempt(){
      attemptDone = true;
      if(timer){
        clearTimeout(timer);
        timer = null;
      }
      attempt.timer = null;
      if(activeAttempt === attempt) activeAttempt = null;
    }

    function destroyUpstream(){
      try{ if(uresRef && typeof uresRef.destroy === 'function') uresRef.destroy(); }catch(_e){}
      try{ if(attempt.up && typeof attempt.up.destroy === 'function') attempt.up.destroy(); }catch(_e){}
    }

    function onTimeout(){
      if(attemptDone || done || logged) return;
      endAttempt();
      destroyUpstream();
      handleAttemptFailure({
        category: 'timeout',
        status: 504,
        code: 'dev_img_upstream_timeout',
        message: 'dev-server img proxy: upstream timeout',
        retryable: true
      });
    }

    function onUpstreamError(e){
      if(attemptDone || done || logged) return;
      endAttempt();
      handleAttemptFailure(classifyUpstreamError(e));
    }

    function failAfterHeaders(category){
      if(attemptDone || done || logged) return;
      endAttempt();
      destroyUpstream();
      safeEndClient(res);
      finishLog(streamStatus || statusSent || 0, category);
    }

    function onResponse(ures){
      if(attemptDone || done || logged){
        try{ if(ures && typeof ures.destroy === 'function') ures.destroy(); }catch(_e){}
        return;
      }
      uresRef = ures;
      attempt.ures = ures;
      const st = ures.statusCode || 502;
      const replayable = !!bodyState && bodyState.replayable;
      if((st === 502 || st === 503) && replayable &&
         attempts < MAX_UPSTREAM_ATTEMPTS && !responseStarted()){
        endAttempt();
        try{ if(typeof ures.resume === 'function') ures.resume(); }catch(_e){}
        try{ if(typeof ures.destroy === 'function') ures.destroy(); }catch(_e){}
        try{ if(attempt.up && typeof attempt.up.destroy === 'function') attempt.up.destroy(); }catch(_e){}
        handleAttemptFailure({
          category: st === 502 ? 'upstream_502' : 'upstream_503',
          status: st,
          code: st === 502 ? 'dev_img_upstream_502' : 'dev_img_upstream_503',
          message: 'dev-server img proxy: upstream ' + st,
          retryable: true
        });
        return;
      }
      const h = {...CORS};
      if(ures.headers && ures.headers['content-type']) h['content-type'] = ures.headers['content-type'];
      if(ures.headers && ures.headers['cache-control']) h['cache-control'] = ures.headers['cache-control'];
      try{
        clientStarted = true;
        statusSent = st;
        res.writeHead(st, h);
      }catch(_e){
        endAttempt();
        destroyUpstream();
        safeEndClient(res);
        finishLog(statusSent || st, 'client_aborted');
        return;
      }
      streamStatus = st;
      streamError = st === 502 ? 'upstream_502' : (st === 503 ? 'upstream_503' : null);
      if(typeof ures.on === 'function'){
        ures.on('error', (e)=>{
          if(attemptDone || done || logged) return;
          failAfterHeaders(classifyUpstreamError(e).category);
        });
        ures.on('aborted', ()=>{
          failAfterHeaders('connection_reset');
        });
        ures.on('end', ()=>{
          if(attemptDone || done || logged) return;
          endAttempt();
          finishLog(streamStatus || statusSent || 0, streamError);
        });
      }
      if(typeof res.on === 'function'){
        res.on('finish', ()=>{
          if(attemptDone || done || logged) return;
          endAttempt();
          finishLog(streamStatus || statusSent || 0, streamError);
        });
      }
      try{
        if(typeof ures.pipe === 'function'){
          ures.pipe(res);
        }else if(typeof res.end === 'function'){
          res.end();
          endAttempt();
          finishLog(streamStatus || statusSent || 0, streamError);
        }
      }catch(_e){
        failAfterHeaders('upstream_error');
      }
    }

    let up;
    try{
      up = http.request({
        hostname: u.hostname,
        port: u.port || 80,
        path: u.pathname + u.search,
        method: req.method,
        headers: headers
      }, onResponse);
    }catch(e){
      attemptDone = true;
      handleAttemptFailure(classifyUpstreamError(e));
      return;
    }
    attempt.up = up;
    if(attemptDone){
      try{ up.destroy(); }catch(_e){}
      return;
    }
    up.on('error', onUpstreamError);
    try{
      if(bodyState.mode === 'buffer'){
        up.end(bodyState.body);
      }else{
        if(bodyState.prefix){
          for(const chunk of bodyState.prefix){
            if(chunk && chunk.length) up.write(chunk);
          }
        }
        if(req && typeof req.pipe === 'function') req.pipe(up);
        else up.end();
      }
    }catch(e){
      onUpstreamError(e);
      return;
    }
    if(!attemptDone && !done && !logged){
      timer = setTimeout(onTimeout, timeoutMs);
      attempt.timer = timer;
    }
  }

  function startWithBody(state){
    bodyState = state;
    startAttempt();
  }

  const contentLength = req.headers && req.headers['content-length'] !== undefined
    ? Number(req.headers['content-length'])
    : NaN;
  if(!req || typeof req.on !== 'function'){
    startWithBody({ mode: 'buffer', body: Buffer.alloc(0), replayable: true });
    return;
  }
  if(Number.isFinite(contentLength) && contentLength > MAX_REPLAY_BODY_BYTES){
    startWithBody({ mode: 'stream', prefix: null, replayable: false });
    return;
  }
  const chunks = [];
  let total = 0;
  let bodyFailed = false;
  function cleanupBodyListeners(){
    req.removeListener('data', onReqData);
    req.removeListener('end', onReqEnd);
    req.removeListener('error', onReqError);
  }
  function onReqData(chunk){
    if(bodyFailed) return;
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if(total > MAX_REPLAY_BODY_BYTES){
      bodyFailed = true;
      cleanupBodyListeners();
      startWithBody({
        mode: 'stream',
        prefix: chunks.concat([buf]),
        replayable: false
      });
      return;
    }
    chunks.push(buf);
  }
  function onReqEnd(){
    if(bodyFailed || done || logged) return;
    bodyFailed = true;
    cleanupBodyListeners();
    startWithBody({
      mode: 'buffer',
      body: Buffer.concat(chunks, total),
      replayable: true
    });
  }
  function onReqError(){
    if(bodyFailed || done || logged) return;
    bodyFailed = true;
    cleanupBodyListeners();
    handleFinalFailure({
      category: 'client_aborted',
      status: 400,
      code: 'dev_img_bad_request',
      message: 'dev-server img proxy: bad request',
      retryable: false
    });
  }
  req.on('data', onReqData);
  req.on('end', onReqEnd);
  req.on('error', onReqError);
}

module.exports = {
  handle: handle,
  _limiter: limiter,
  _upstreamTimeoutMs: upstreamTimeoutMs,
  _MAX_REPLAY_BODY_BYTES: MAX_REPLAY_BODY_BYTES
};
