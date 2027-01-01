'use strict';
/* dev-only 原著检索：GET /__dev/canon?q=关键词
 * 返回命中段落（最多 3 段，每段约 900 字），用于续写工具 search_canon。
 * 仅本地 dev server 注册；生产/APK 不会暴露。
 */
const fs = require('fs');
const devAuth = require('./dev-auth');
const NOVEL = process.env.AIYU_NOVEL || '/home/ubuntu/novels/aiyuajiating/aiyuajiating.txt';

function send(res, status, obj){
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(JSON.stringify(obj));
}

function search(text, q){
  const terms = String(q || '').split(/[\s,，、/|；;]+/).map(s => s.trim()).filter(Boolean).slice(0, 8);
  const hits = [];
  for (const term of terms) {
    let from = 0;
    for (let n = 0; n < 2; n++) {
      const idx = text.indexOf(term, from);
      if (idx < 0) break;
      let a = idx, b = idx + term.length;
      for (let k = 0; k < 2; k++) { const p = text.lastIndexOf('\n\n', Math.max(0, a - 1)); if (p < 0) break; a = p; }
      for (let k = 0; k < 2; k++) { const p = text.indexOf('\n\n', b + 1); if (p < 0) break; b = p; }
      const snippet = text.slice(Math.max(0, a), b).trim();
      if (snippet && !hits.includes(snippet)) hits.push(snippet.slice(0, 1100));
      from = idx + term.length;
      if (hits.length >= 3) break;
    }
    if (hits.length >= 3) break;
  }
  return hits;
}

function handle(req, res, url){
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type'});
    res.end();
    return;
  }
  const auth = devAuth.check(req);
  if (!auth.ok) {
    send(res, auth.status, {error: {message: auth.status === 503 ? 'dev-server: canon auth not configured' : 'dev-server: unauthorized'}});
    return;
  }
  let q = '';
  try { q = new URL(url, 'http://x').searchParams.get('q') || ''; } catch (e) {}
  try {
    const text = fs.readFileSync(NOVEL, 'utf8');
    const hits = search(text, q);
    send(res, 200, {ok: true, q, hits, text: hits.join('\n\n---\n\n')});
  } catch (e) {
    send(res, 404, {ok: false, q, hits: [], text: '', error: String(e.message || e)});
  }
}

module.exports = {handle};
