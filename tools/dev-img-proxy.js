'use strict';
/* 2026-12-16: image generation proxy for dev page / standalone beta APK.
 * /__dev/img/v1/* -> http://127.0.0.1:13000/v1/* (SSH tunnel to main chatgpt2api).
 * The chatgpt2api auth key is read from a 600 file on this host; never sent to browser.
 */
const http = require('http');
const fs = require('fs');

function imgKey(){
  try{ return fs.readFileSync('/home/ubuntu/.hermes/secrets/chatgpt2api.key', 'utf8').trim(); }
  catch(e){ return ''; }
}

function handle(req, res, url){
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
  };
  if(req.method === 'OPTIONS'){
    res.writeHead(204, cors);
    res.end();
    return;
  }
  const key = imgKey();
  if(!key){
    res.writeHead(502, {'Content-Type': 'application/json', ...cors});
    res.end(JSON.stringify({error:{message:'dev-server: no chatgpt2api key'}}));
    return;
  }
  const rest = url.replace(/^\/__dev\/img/, '');
  let u;
  try{ u = new URL('http://127.0.0.1:13000' + rest); }
  catch(e){ res.writeHead(400, cors); res.end('bad img url'); return; }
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
    const h = {...cors};
    if(ures.headers['content-type']) h['content-type'] = ures.headers['content-type'];
    if(ures.headers['cache-control']) h['cache-control'] = ures.headers['cache-control'];
    res.writeHead(ures.statusCode || 502, h);
    ures.pipe(res);
  });
  up.on('error', (e)=>{
    try{
      res.writeHead(502, {'Content-Type': 'application/json', ...cors});
      res.end(JSON.stringify({error:{message:'dev-server img proxy: ' + e.message}}));
    }catch(_e){}
  });
  req.pipe(up);
}

module.exports = { handle: handle };
