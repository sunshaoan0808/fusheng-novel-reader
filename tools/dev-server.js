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

function serveIndexLike(res, abs) {
  let html = fs.readFileSync(abs, 'utf8');
  if (html.includes('</body>')) html = html.replace('</body>', RELOAD_TAG + '\n</body>');
  else html += RELOAD_TAG;
  res.writeHead(200, {
    'Content-Type': MIME['.html'],
    'Cache-Control': 'no-store, max-age=0',
    'Content-Length': Buffer.byteLength(html),
  });
  res.end(html);
}

const server = http.createServer((req, res) => {
  const url = req.url || '/';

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
      if (fs.existsSync(idx)) return serveIndexLike(res, idx);
      res.writeHead(403); res.end('directory listing disabled'); return;
    }
    const ext = path.extname(abs).toLowerCase();
    if (ext === '.html' || ext === '.htm') return serveIndexLike(res, abs);
    const type = MIME[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'no-store, max-age=0',
      'Content-Length': st.size,
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(abs).pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`[dev] serving ${ROOT}`);
  console.log(`[dev] http://${HOST}:${PORT}/  (reload watcher=${watcherOk ? 'on' : 'off'})`);
});
