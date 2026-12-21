'use strict';
/* 2026-12-16: server-side model config for dev page.
 * - tag: injected into dev HTML, sets localStorage nd_api_cfg_v1 to same-origin proxy if absent
 * - handle: proxy /__dev/llm/v1/* -> cpa upstream, adding Authorization server-side
 * cpa key is read from ~/.hermes/config.yaml custom:cpa; never sent to the browser.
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

function cpaCfg(){
  try{
    const txt = fs.readFileSync('/home/ubuntu/.hermes/config.yaml', 'utf8');
    const i = txt.indexOf('cpa:');
    if(i < 0) return null;
    const seg = txt.slice(i, i + 800);
    const km = seg.match(/api_key:\s*(\S+)/);
    if(!km) return null;
    const key = km[1].replace(/^["']|["']$/g, '');
    const bm = seg.match(/base(?:_url)?:\s*(\S+)/);
    let base = bm ? bm[1].replace(/^["']|["']$/g, '') : 'http://10.7.0.3:8317/v1';
    base = base.replace(/\/+$/, '');
    return { key: key, base: base };
  }catch(e){ return null; }
}

function sendJson(res, status, obj, extra){
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json'
  }, CORS, extra || {}));
  res.end(JSON.stringify(obj));
}

function jsLiteral(s){
  return JSON.stringify(String(s))
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function buildTag(req){
  /* 公开 dev 页不注入 token：否则任何人打开 dev 页都能拿到共享 key。
   * 本机/内网直连（无 X-Forwarded-For）仍注入，方便本地验收；公网经 openresty
   * 会带真实 XFF，按非内网处理，页面仍可用但模型/生图代理会 401。 */
  var ip = req ? devAuth.clientIp(req) : '';
  var local = !req || ip === '127.0.0.1' || ip === '::1' || ip.indexOf('10.7.') === 0;
  const tok = local ? devAuth.token() : '';
  const key = tok ? jsLiteral(tok) : '""';
  return '<script>(function(){try{var c={};try{c=JSON.parse(localStorage.getItem("nd_api_cfg_v1")||"{}")||{};}catch(e){}c.base=location.origin+"/__dev/llm/v1";c.key=' + key + ';c.model="deepseek/deepseek-v4.1-flash-fast";c.imgSrc="api";c.imgBase=location.origin+"/__dev/img/v1";c.imgKey=' + key + ';c.imgModel="gpt-image-2";localStorage.setItem("nd_api_cfg_v1",JSON.stringify(c));var r={};try{r=JSON.parse(localStorage.getItem("nd_rp_cfg_v1")||"{}")||{};}catch(e){}if(!r.stPreset)r.stPreset="builtin_zhongshengxiang_claude43";if(!r.respTokens || r.respTokens < 16000) r.respTokens=30000; if(!r.maxContext) r.maxContext=65536;localStorage.setItem("nd_rp_cfg_v1",JSON.stringify(r));}catch(e){}})();</script>';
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
  const cfg = cpaCfg();
  if(!cfg || !cfg.key){
    sendJson(res, 502, {error:{message:'dev-server: no cpa key'}});
    return;
  }
  let u;
  try{
    let rest = url.replace(/^\/__dev\/llm/, '');
    rest = rest.replace(/^\/v1(?=\/|$)/, '');
    u = new URL(cfg.base + rest);
  }catch(e){
    res.writeHead(400, Object.assign({'Content-Type':'text/plain; charset=utf-8'}, CORS));
    res.end('bad llm url');
    return;
  }
  const headers = {};
  if(req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
  if(req.headers['accept']) headers['accept'] = req.headers['accept'];
  if(req.headers['x-session-id']) headers['x-session-id'] = req.headers['x-session-id'];
  if(req.headers['content-length']) headers['content-length'] = req.headers['content-length'];
  headers['authorization'] = 'Bearer ' + cfg.key;

  const up = http.request({
    hostname: u.hostname,
    port: u.port || 80,
    path: u.pathname + u.search,
    method: req.method,
    headers: headers
  }, (ures)=>{
    const h = {};
    if(ures.headers['content-type']) h['content-type'] = ures.headers['content-type'];
    if(ures.headers['cache-control']) h['cache-control'] = ures.headers['cache-control'];
    h['Access-Control-Allow-Origin'] = '*';
    res.writeHead(ures.statusCode || 502, h);
    ures.pipe(res);
  });
  up.on('error', (e)=>{
    try{
      sendJson(res, 502, {error:{message:'dev-server llm proxy: ' + e.message}});
    }catch(_e){}
  });
  req.pipe(up);
}

module.exports = { handle: handle, tagFor: function(req){ return buildTag(req); } };
Object.defineProperty(module.exports, 'tag', {
  enumerable: true,
  get: function(){ return buildTag(); }
});
module.exports._limiter = limiter;
