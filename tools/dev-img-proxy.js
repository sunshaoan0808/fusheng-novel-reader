'use strict';
/* 2026-12-16: image generation proxy for dev page / standalone beta APK.
 * /__dev/img/v1/* -> http://127.0.0.1:13000/v1/* (SSH tunnel to main chatgpt2api).
 * The chatgpt2api auth key is read from a 600 file on this host; never sent to browser.
 * Shared client token is read from dev-auth (env/file); missing token fails closed.
 */
const http = require('http');
const fs = require('fs');
const devAuth = require('./dev-auth');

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

function sendJson(res, status, obj, extra){
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json'
  }, CORS, extra || {}));
  res.end(JSON.stringify(obj));
}

function handle(req, res, url){
  if(req.method === 'OPTIONS'){
    res.writeHead(204, CORS);
    res.end();
    return;
  }
  const auth = devAuth.check(req);
  if(!auth.ok){
    sendJson(res, auth.status, {
      error: {
        message: auth.status === 503
          ? 'dev-server: proxy auth not configured'
          : 'dev-server: unauthorized'
      }
    });
    return;
  }
  const rl = limiter(req);
  if(!rl.ok){
    sendJson(res, 429, {
      error: { message: 'dev-server: rate limit exceeded' }
    }, { 'Retry-After': String(rl.retryAfter) });
    return;
  }
  const key = imgKey();
  if(!key){
    sendJson(res, 502, {error:{message:'dev-server: no chatgpt2api key'}});
    return;
  }
  const rest = url.replace(/^\/__dev\/img/, '');
  let u;
  try{ u = new URL('http://127.0.0.1:13000' + rest); }
  catch(e){
    res.writeHead(400, Object.assign({'Content-Type':'text/plain; charset=utf-8'}, CORS));
    res.end('bad img url');
    return;
  }
  const headers = {};
  if(req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
  if(req.headers['accept']) headers['accept'] = req.headers['accept'];
  if(req.headers['content-length']) headers['content-length'] = req.headers['content-length'];
  headers['authorization'] = 'Bearer ' + key;

  const up = http.request({
    hostname: u.hostname,
    port: u.port || 80,
    path: u.pathname + u.search,
    method: req.method,
    headers: headers
  }, (ures)=>{
    const h = {...CORS};
    if(ures.headers['content-type']) h['content-type'] = ures.headers['content-type'];
    if(ures.headers['cache-control']) h['cache-control'] = ures.headers['cache-control'];
    res.writeHead(ures.statusCode || 502, h);
    ures.pipe(res);
  });
  up.on('error', (e)=>{
    try{
      sendJson(res, 502, {error:{message:'dev-server img proxy: ' + e.message}});
    }catch(_e){}
  });
  req.pipe(up);
}

module.exports = { handle: handle, _limiter: limiter };
