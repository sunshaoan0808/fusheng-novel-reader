// 原生通道端到端（2026-12-06）：本地 mock Go 网关（强制 x-opencode-session，
// 缺失回 400）+ Node 中继冒充安卓原生桥（真 HTTP、无 CORS），在真实 App 页里
// 跑 _api 拉模型 / RP_NET.complete / RP_NET.stream 三条链，断言全通。
import { chromium } from 'playwright';
import http from 'http';

const API_PORT = 8903;
const api = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'mock-deepseek' }, { id: 'mock-glm' }] }));
      return;
    }
    if (req.url === '/v1/chat/completions') {
      if (!req.headers['x-opencode-session']) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ type: 'error', error: { type: 'MissingSessionID' } }));
        return;
      }
      const j = JSON.parse(body || '{}');
      if (j.stream) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        const toks = ['你', '好', '，世界'];
        let i = 0;
        const tick = () => {
          if (i < toks.length) {
            res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: toks[i++] }, finish_reason: null }] }) + '\n\n');
            setTimeout(tick, 30);
          } else {
            res.write('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + '\n\n');
            res.end('data: [DONE]\n\n');
          }
        };
        tick();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: '你好，世界' }, finish_reason: 'stop' }] }));
      return;
    }
    res.writeHead(404); res.end();
  });
});
await new Promise((r) => api.listen(API_PORT, r));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 360, height: 800 } });

// Node 中继 = 原生桥的传输半边：真 HTTP 请求，把状态/分片回灌页面
await page.exposeFunction('__nodeNdFetch', (id, method, url, headersJson, body) => {
  const headers = JSON.parse(headersJson || '{}');
  const req = http.request(url, { method, headers }, (resp) => {
    page.evaluate(([i, s]) => window.__ndFetchHead(i, s), [id, resp.statusCode]).catch(() => {});
    resp.on('data', (c) => {
      page.evaluate(([i, b]) => window.__ndFetchChunk(i, b), [id, c.toString('base64')]).catch(() => {});
    });
    resp.on('end', () => { page.evaluate((i) => window.__ndFetchDone(i), id).catch(() => {}); });
  });
  req.on('error', (e) => { page.evaluate(([i, m]) => window.__ndFetchError(i, m), [id, String(e.message || e)]).catch(() => {}); });
  if (body) req.write(body);
  req.end();
});
await page.addInitScript(() => {
  window.Android = {
    ndFetch: (id, m, u, h, b) => window.__nodeNdFetch(id, m, u, h, b),
    ndFetchAbort: () => {},
  };
  localStorage.setItem('nd_onboarded', '1');
});
await page.goto(process.env.E2E_BASE || 'http://127.0.0.1:8901/index.html', { waitUntil: 'load' });
await page.waitForTimeout(800);

const out = await page.evaluate(async () => {
  const res = {};
  // 测试替身：把本地 mock 地址认作 Go 端点（生产判定由 test_opencode_go 覆盖）
  const realIsGo = window.__isGoEndpoint;
  window.__isGoEndpoint = (u) => realIsGo(u) || String(u).includes('127.0.0.1:8903');
  const realHdr = window.__apiHdr;
  window.__apiHdr = (b) => String(b).includes('127.0.0.1:8903') ? { 'x-opencode-session': 'ses_e2e' } : realHdr(b);
  const cfg = { base: 'https://opencode.ai/zen/go/v1', key: 'sk-test', model: 'mock-deepseek' };
  // 但桥要打到本地 mock：把 URL 的 host 换掉不行（桥按 url 请求），故直接以 mock 为 base，
  // __isGoEndpoint 替身已放行；请求头由 _api/buildRequest 按 cfg 生成，含会话头（apihdr 按 base 判定——
  // base 是 mock 地址时 apihdr 不加头！）——这里手动验证 netfetch 路由，头部在桥调用里断言。
  const mockCfg = { base: 'http://127.0.0.1:8903/v1', key: 'sk-test', model: 'mock-deepseek' };
  try {
    const d = await window._api('/models', mockCfg);
    res.models = (d.data || []).map((x) => x.id).join(',');
  } catch (e) { res.models = 'ERR ' + e.message; }
  try {
    res.complete = await RP_NET.complete(mockCfg, [{ role: 'user', content: 'hi' }], 0.7);
  } catch (e) { res.complete = 'ERR ' + e.message; }
  try {
    let toks = '';
    res.stream = await RP_NET.stream(mockCfg, [{ role: 'user', content: 'hi' }], { temperature: 0.7 }, (t) => { toks += t; });
    res.toks = toks;
  } catch (e) { res.stream = 'ERR ' + e.message; }
  return res;
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
api.close();
const pass = out.models === 'mock-deepseek,mock-glm' && out.complete === '你好，世界' && out.stream === '你好，世界' && out.toks === '你好，世界';
console.log(pass ? 'E2E PASS' : 'E2E FAIL');
process.exit(pass ? 0 : 1);
