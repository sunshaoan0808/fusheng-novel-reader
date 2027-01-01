#!/usr/bin/env node
/* 浮生 dev server —— 给「调试壳 APK」用的 www 热加载服务。
 *
 * 用途：debug 构建的 App 启动时如果 /sdcard/Android/data/com.ling.novelreader/files/dev-url.txt
 * 里写了一个 http(s) 地址，就从这个地址加载 www，而不是 APK 内的 assets。改完 www 下的
 * 文件保存后页面自动刷新 —— 不用再走 CI 打 APK 才能看到改动。
 *
 * 启动：node tools/dev-server.js [--port 8788] [--host 0.0.0.0] [--root www]
 *
 * 端点：
 *   GET /*                www 静态文件（no-store）
 *   GET /__dev/events     SSE，文件变动时推一条 "reload"
 *   GET /__dev/reload.js  注入到 index.html 的自动刷新脚本
 *   GET /__dev/health     探活 JSON
 *
 * 零依赖（只用 node 内置模块），Node 20+ 可用（fs.watch recursive 在 Linux/macOS 支持）。
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const devLlm = require('./dev-llm-proxy');
const devImg = require('./dev-img-proxy');
const devCanon = require('./dev-canon');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}
const ROOT = path.resolve(arg('root', path.join(__dirname, '..', 'www')));
const PORT = Number(arg('port', process.env.PORT || 8788));
const HOST = arg('host', '0.0.0.0');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.zip': 'application/zip',
};

const RELOAD_JS = `(function(){
  if (window.__devReload) return; window.__devReload = true;
  try {
    var b = document.createElement('div');
    b.textContent = 'DEV · live';
    b.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:2147483647;padding:2px 6px;border-radius:6px;background:rgba(0,0,0,.55);color:#8f8;font:11px/1.4 monospace;pointer-events:none';
    (document.body || document.documentElement).appendChild(b);
  } catch (e) {}
  try {
    var es = new EventSource('/__dev/events');
    es.onmessage = function (ev) { if (ev.data === 'reload') location.reload(); };
  } catch (e) {}
})();
`;

const RELOAD_TAG = '<script src="/__dev/reload.js"></script>';

/* 早注入的诊断脚本（进 </head>）：捕获启动前后的 JS 错误并回传 /__dev/log，
 * 页面顶部红条直接显示错误，手机没有 adb 也能定位。 */
const DIAG_TAG = `<script>(function(){
  /* 不带 keepalive：keepalive POST 即使服务端 204 也会被 Chromium 记为 net::ERR_ABORTED，Playwright requestfailed 会把它当真失败（e2e 全灭） */
  function send(o){ try{ o=o||{}; o.u=location.href; o.ua=navigator.userAgent||''; fetch('/__dev/log',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(o)}).catch(function(){}); }catch(e){} }
  var __seen = {};
  function show(t){ try{ if(__seen[t]) return; __seen[t]=1; var b=document.getElementById('__dev_err'); if(!b){ b=document.createElement('pre'); b.id='__dev_err'; b.style.cssText='position:fixed;left:0;top:0;right:0;max-height:45%;overflow:auto;z-index:2147483647;margin:0;padding:6px 8px;background:rgba(120,0,0,.92);color:#fff;font:11px/1.35 monospace;white-space:pre-wrap';b.onclick=function(){b.remove();};(document.body||document.documentElement).appendChild(b);} b.textContent += t+'\\n'; }catch(e){} }
  window.__devLog = send;
  window.addEventListener('error', function(e){
    if (e && e.target && !e.message) {   /* 资源加载失败：<script>/<link>/<img>/<font> 等 */
      var tg = e.target, u = String(tg.src || tg.href || '');
      send({k:'res', tag:(tg.tagName || ''), url:u});
      /* 可选数据文件（某些 run 没有）：宿醉缺 consistency/schemes/appellations，audit/scheme 自己会兜底，不刷红条 */
      /* 模板串内反斜杠要双写：单写 \/ \ . \ ? 会被模板串吃掉反斜杠，注入页面后正则变 //data/ 行注释，整个诊断脚本语法错（e2e 全灭） */
      if (/\\/data\\/(consistency|schemes|appellations)_[^/]*\\.js(\\?|$)/.test(u)) return;
      show('RES FAIL ' + (tg.tagName || '?') + ' ' + u);
      return;
    }
    var t = ((e && e.message) || 'error') + ' @' + ((e && e.filename) || '') + ':' + ((e && e.lineno) || '');
    show('ERR ' + t);
    send({k:'error', m:t, stack:(e && e.error && e.error.stack) || ''});
  }, true);
  window.addEventListener('unhandledrejection', function(e){
    var r = e && e.reason; var t = 'unhandledrejection: ' + ((r && (r.stack || r.message)) || String(r));
    show(t); send({k:'reject', m:t});
  });
  setTimeout(function(){ send({k:'boot', dev:!!window.__devReload, android:(typeof window.Android), scripts:document.scripts.length, text:(document.body ? document.body.innerText : '').slice(0,120)}); }, 2500);
  setTimeout(function(){ var n = ((document.body ? document.body.innerText : '') || '').trim().length; if(n < 10){ show('BOOT STALLED: body empty after 6s'); send({k:'stall', n:n}); } }, 6000);
})();</script>`;

const LOGS = [];
function pushLog(o) {
  LOGS.push({ at: Date.now(), ...o });
  if (LOGS.length > 300) LOGS.shift();
}

const clients = new Set();
let pending = null;
function broadcast() {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    for (const res of clients) {
      try { res.write('data: reload\n\n'); } catch (e) { clients.delete(res); }
    }
  }, 250);
}

/* 监听 www 全树。recursive 在 Linux（node 20+）与 macOS 均可用 */
let watcherOk = false;
try {
  const w = fs.watch(ROOT, { recursive: true }, (evt, file) => {
    if (!file) return;
    if (/(^|[\\/])(\.|~|#)/.test(file)) return; /* 跳过临时/隐藏文件 */
    if (/\.(swp|tmp|bak)$/.test(file)) return;
    broadcast();
  });
  w.on('error', () => { watcherOk = false; });
  watcherOk = true;
} catch (e) {
  console.error('[dev] fs.watch 不可用（文件改动不会自动刷新）:', e.message);
}

function safeJoin(root, urlPath) {
  let p = decodeURIComponent(urlPath.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const abs = path.normalize(path.join(root, p));
  if (abs !== root && !abs.startsWith(root + path.sep)) return null;
  return abs;
}

/* gzip 响应（Accept-Encoding 里带 gzip 才压）：公网/移动网下 js 文本能小 3-5 倍 */
function sendBuf(req, res, buf, type, status) {
  const ae = String(req.headers['accept-encoding'] || '');
  const headers = {
    'Content-Type': type,
    'Cache-Control': 'no-store, max-age=0',
  };
  let body = buf;
  if (ae.includes('gzip') && buf.length > 512) {
    body = zlib.gzipSync(buf, { level: 6 });
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
  }
  headers['Content-Length'] = body.length;
  res.writeHead(status || 200, headers);
  res.end(body);
}

/* 把连续的 <script src="…"></script> 合并成一个 /__dev/bundle 请求：
 * 手机 → HK 单次 RTT ~200ms，175 个脚本串行加载要 35s+（页面看起来"啥也动不了"）。
 * 合并后首屏只剩 3 个请求。每个文件前加 ";\n" 防 ASI 拼接坑。 */
function collapseScriptRuns(html) {
  return html.replace(/(?:<script src="[^"]+"><\/script>\s*){2,}/g, (m) => {
    const srcs = [];
    const re = /<script src="([^"]+)"><\/script>/g;
    let x;
    while ((x = re.exec(m))) srcs.push(x[1]);
    return '<script src="/__dev/bundle?f=' + encodeURIComponent(srcs.join(',')) + '"></script>';
  });
}

function serveIndexLike(res, abs, req) {
  let html = fs.readFileSync(abs, 'utf8');
  html = collapseScriptRuns(html);
  if (html.includes('</head>')) html = html.replace('</head>', DIAG_TAG + '\n' + devLlm.tagFor(req) + '\n</head>');
  if (html.includes('</body>')) html = html.replace('</body>', RELOAD_TAG + '\n</body>');
  else html += RELOAD_TAG;
  sendBuf(req, res, Buffer.from(html, 'utf8'), MIME['.html'], 200);
}

const server = http.createServer((req, res) => {
  const url = req.url || '/';

  if (url.startsWith('/__dev/llm/')) { devLlm.handle(req, res, url); return; }
  if (url.startsWith('/__dev/img/')) { devImg.handle(req, res, url); return; }
  if (url.startsWith('/__dev/canon')) { devCanon.handle(req, res, url); return; }

  if (url.startsWith('/__dev/bundle')) {
    const q = new URL(url, 'http://x').searchParams.get('f') || '';
    const files = q.split(',').filter(Boolean).slice(0, 400);
    const bufs = [];
    for (const f of files) {
      const abs2 = safeJoin(ROOT, f.startsWith('/') ? f : '/' + f);
      if (!abs2 || !fs.existsSync(abs2)) { res.writeHead(404); res.end('bundle miss: ' + f); return; }
      bufs.push(';\n/* ' + f + ' */\n', fs.readFileSync(abs2, 'utf8'));
    }
    sendBuf(req, res, Buffer.from(bufs.join(''), 'utf8'), MIME['.js'], 200);
    return;
  }

  if (url === '/__dev/log' && req.method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 20000) req.destroy(); });
    req.on('end', () => {
      try { pushLog(JSON.parse(body)); } catch (e) { pushLog({ k: 'raw', m: body.slice(0, 500) }); }
      try { console.log('[dev-log]', body.slice(0, 400)); } catch (e) {}
      /* 用 200+body，不用 204：实测（Playwright/Chromium 143）204 无体会被记成 requestfailed
       * net::ERR_ABORTED（页面/DevTools 层），curl 看不出；e2e 把它当真失败全灭。 */
      res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/plain' });
      res.end('ok');
    });
    return;
  }

  if (url === '/__dev/logs') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(LOGS));
    return;
  }

  if (url === '/__dev/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, root: ROOT, watch: watcherOk, clients: clients.size }));
    return;
  }

  if (url === '/__dev/reload.js') {
    res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' });
    res.end(RELOAD_JS);
    return;
  }

  if (url === '/__dev/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');
    clients.add(res);
    const ka = setInterval(() => { try { res.write(': ka\n\n'); } catch (e) {} }, 15000);
    req.on('close', () => { clearInterval(ka); clients.delete(res); });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain' });
    res.end('method not allowed');
    return;
  }

  const abs = safeJoin(ROOT, url);
  if (!abs) { res.writeHead(403); res.end('forbidden'); return; }

  fs.stat(abs, (err, st) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found: ' + url); return; }
    if (st.isDirectory()) {
      const idx = path.join(abs, 'index.html');
      if (fs.existsSync(idx)) return serveIndexLike(res, idx, req);
      res.writeHead(403); res.end('directory listing disabled'); return;
    }
    const ext = path.extname(abs).toLowerCase();
    if (ext === '.html' || ext === '.htm') return serveIndexLike(res, abs, req);
    const type = MIME[ext] || 'application/octet-stream';
    if (req.method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store, max-age=0', 'Content-Length': st.size });
      res.end(); return;
    }
    const compressible = /\.(js|css|json|svg|txt|md)$/.test(ext);
    if (compressible) { return sendBuf(req, res, fs.readFileSync(abs), type, 200); }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store, max-age=0', 'Content-Length': st.size });
    fs.createReadStream(abs).pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`[dev] serving ${ROOT}`);
  console.log(`[dev] http://${HOST}:${PORT}/  (reload watcher=${watcherOk ? 'on' : 'off'})`);
});
