'use strict';
/* dev-img-proxy hardening tests: timeout, one retry, error before/after headers,
 * body replay cap, structured logs without secrets, and real local HTTP flow.
 * Zero dependencies; uses an ephemeral upstream server and redirects the fixed
 * 127.0.0.1:13000 target via a temporary http.request shim. */
const fs = require('fs');
const http = require('http');

const FAKE_DEV_TOKEN = 'unit-fake-dev-token-img-123456';
const FAKE_UPSTREAM_KEY = 'unit-fake-upstream-secret-key-DO-NOT-LEAK-9f3a';
const FAKE_PROMPT = 'TOP-SECRET-PROMPT-do-not-log-7c1e';
const KEY_PATH = '/home/ubuntu/.hermes/secrets/chatgpt2api.key';

const origEnvToken = process.env.DEV_PROXY_TOKEN;
const origEnvKeyFile = process.env.DEV_PROXY_TOKEN_FILE;
const origImgTimeout = process.env.DEV_IMG_UPSTREAM_TIMEOUT_MS;
const origImgProxyTimeout = process.env.DEV_IMG_PROXY_TIMEOUT_MS;
const origTrustProxy = process.env.TRUST_PROXY;

function restoreEnv() {
  if (origEnvToken === undefined) delete process.env.DEV_PROXY_TOKEN;
  else process.env.DEV_PROXY_TOKEN = origEnvToken;
  if (origEnvKeyFile === undefined) delete process.env.DEV_PROXY_TOKEN_FILE;
  else process.env.DEV_PROXY_TOKEN_FILE = origEnvKeyFile;
  if (origImgTimeout === undefined) delete process.env.DEV_IMG_UPSTREAM_TIMEOUT_MS;
  else process.env.DEV_IMG_UPSTREAM_TIMEOUT_MS = origImgTimeout;
  if (origImgProxyTimeout === undefined) delete process.env.DEV_IMG_PROXY_TIMEOUT_MS;
  else process.env.DEV_IMG_PROXY_TIMEOUT_MS = origImgProxyTimeout;
  if (origTrustProxy === undefined) delete process.env.TRUST_PROXY;
  else process.env.TRUST_PROXY = origTrustProxy;
}
restoreEnv();
process.env.DEV_PROXY_TOKEN = FAKE_DEV_TOKEN;
delete process.env.DEV_PROXY_TOKEN_FILE;
process.env.TRUST_PROXY = '0';
delete process.env.DEV_IMG_UPSTREAM_TIMEOUT_MS;
delete process.env.DEV_IMG_PROXY_TIMEOUT_MS;

const origReadFileSync = fs.readFileSync;
fs.readFileSync = function (p) {
  if (String(p) === KEY_PATH) return FAKE_UPSTREAM_KEY;
  return origReadFileSync.apply(this, arguments);
};
const devImg = require('../tools/dev-img-proxy');

function setImgTimeout(ms) {
  if (ms === undefined) {
    delete process.env.DEV_IMG_UPSTREAM_TIMEOUT_MS;
    delete process.env.DEV_IMG_PROXY_TIMEOUT_MS;
  } else {
    process.env.DEV_IMG_UPSTREAM_TIMEOUT_MS = String(ms);
  }
}

let pass = 0;
let fail = 0;
function t(name, cond, detail) {
  if (cond) pass++;
  else {
    fail++;
    console.log('FAIL: ' + name + (detail ? ' :: ' + String(detail).slice(0, 300) : ''));
  }
}
function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

const hits = [];
function pathHits(p) {
  return hits.filter((h) => h.path === p).length;
}

const upstream = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const rec = {
      path: req.url,
      method: req.method,
      headers: req.headers,
      body: Buffer.concat(chunks),
    };
    hits.push(rec);
    const n = pathHits(req.url);
    if (req.url === '/v1/ok') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.url === '/v1/hang-headers') {
      return; /* never respond: timeout before headers */
    }
    if (req.url === '/v1/timeout-then-ok') {
      if (n === 1) return; /* first attempt hangs */
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, attempt: n }));
      return;
    }
    if (req.url === '/v1/flaky-reset') {
      if (n === 1) {
        req.socket.destroy();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, body: rec.body.toString('utf8'), attempt: n }));
      return;
    }
    if (req.url === '/v1/always-reset' || req.url === '/v1/large-reset') {
      req.socket.destroy();
      return;
    }
    if (req.url === '/v1/502-then-ok') {
      if (n === 1) {
        res.writeHead(502, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'upstream-internal-detail-502' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, attempt: n }));
      return;
    }
    if (req.url === '/v1/503-then-ok') {
      if (n === 1) {
        res.writeHead(503, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'upstream-internal-detail-503' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, attempt: n }));
      return;
    }
    if (req.url === '/v1/always-503') {
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'upstream-internal-detail-503' } }));
      return;
    }
    if (req.url === '/v1/hang-body') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"partial":');
      return; /* headers sent, body hangs */
    }
    if (req.url === '/v1/reset-body') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"partial":');
      setTimeout(() => { try { req.socket.destroy(); } catch (e) {} }, 10);
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'not found' } }));
  });
});

const proxy = http.createServer((req, res) => devImg.handle(req, res, req.url));
const proxySockets = new Set();
const upstreamSockets = new Set();
proxy.on('connection', (s) => { proxySockets.add(s); s.on('close', () => proxySockets.delete(s)); });
upstream.on('connection', (s) => { upstreamSockets.add(s); s.on('close', () => upstreamSockets.delete(s)); });

const origHttpRequest = http.request;
function installRequestShim(upstreamPort) {
  http.request = function (opts, cb) {
    let o = opts;
    if (opts && typeof opts === 'object' && opts.hostname === '127.0.0.1' && String(opts.port) === '13000') {
      o = Object.assign({}, opts, { hostname: '127.0.0.1', port: upstreamPort });
    }
    return origHttpRequest.call(http, o, cb);
  };
}
function restoreHttpRequest() {
  http.request = origHttpRequest;
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function requestProxy(proxyPort, path, opts) {
  const o = opts || {};
  return new Promise((resolve, reject) => {
    const headers = Object.assign({ 'x-dev-token': FAKE_DEV_TOKEN }, o.headers || {});
    const body = o.body;
    if (body !== undefined) headers['content-length'] = String(Buffer.byteLength(body));
    const req = origHttpRequest({
      hostname: '127.0.0.1',
      port: proxyPort,
      path: path,
      method: o.method || 'GET',
      headers: headers,
      agent: false,
    }, (res) => {
      const chunks = [];
      let settled = false;
      function done(aborted, err) {
        if (settled) return;
        settled = true;
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
          aborted: !!aborted,
          error: err || null,
        });
      }
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => done(false));
      res.on('aborted', () => done(true, 'aborted'));
      res.on('error', (e) => done(true, e && e.code ? e.code : String(e)));
      res.on('close', () => {
        if (!res.complete) done(true, 'closed');
      });
    });
    req.setTimeout(5000, () => req.destroy(new Error('client test timeout')));
    req.on('error', reject);
    if (body !== undefined) req.end(body);
    else req.end();
  });
}

async function withCapturedLogs(fn) {
  const logs = [];
  const origWrite = process.stdout.write;
  process.stdout.write = function (chunk, enc, cb) {
    logs.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
    if (typeof enc === 'function') enc();
    else if (typeof cb === 'function') cb();
    return true;
  };
  try {
    const result = await fn();
    await delay(40);
    return { result, raw: logs.join('') };
  } finally {
    process.stdout.write = origWrite;
  }
}

function parseLogs(raw) {
  return raw.split('\n').filter((l) => l.trim().charAt(0) === '{').map((l) => {
    try { return JSON.parse(l); } catch (e) { return null; }
  }).filter(Boolean);
}
function logClean(raw) {
  return raw.indexOf(FAKE_DEV_TOKEN) < 0 &&
    raw.indexOf(FAKE_UPSTREAM_KEY) < 0 &&
    raw.indexOf(FAKE_PROMPT) < 0 &&
    !/authorization/i.test(raw) &&
    !/Bearer\s/i.test(raw) &&
    !/prompt/i.test(raw);
}

async function main() {
  let upstreamPort;
  let proxyPort;
  try {
    upstreamPort = await listen(upstream);
    proxyPort = await listen(proxy);
    installRequestShim(upstreamPort);

    /* 0) configurable timeout default / env override */
    setImgTimeout(undefined);
    t('timeout default is 120000ms', devImg._upstreamTimeoutMs() === 120000, devImg._upstreamTimeoutMs());
    setImgTimeout(1234);
    t('timeout env override works', devImg._upstreamTimeoutMs() === 1234, devImg._upstreamTimeoutMs());
    setImgTimeout(undefined);
    t('max replay body cap is 1MB', devImg._MAX_REPLAY_BODY_BYTES === 1024 * 1024, devImg._MAX_REPLAY_BODY_BYTES);

    /* 1) normal request + one structured log -> stdout, no sensitive fields */
    {
      const cap = await withCapturedLogs(() => requestProxy(proxyPort, '/__dev/img/v1/ok'));
      const r = cap.result;
      const logs = parseLogs(cap.raw);
      t('normal: upstream 200 passes through', r.status === 200 && r.body.includes('"ok":true'), r.status + ' ' + r.body);
      t('normal: upstream hit once', pathHits('/v1/ok') === 1, pathHits('/v1/ok'));
      t('normal: upstream received Bearer key from server side',
        hits.some((h) => h.path === '/v1/ok' && h.headers.authorization === 'Bearer ' + FAKE_UPSTREAM_KEY));
      t('normal: exactly one structured log line', logs.length === 1, logs.length + ' raw=' + cap.raw.slice(0, 200));
      const e = logs[0] || {};
      t('normal: log fields complete',
        typeof e.time === 'string' && !Number.isNaN(Date.parse(e.time)) &&
        e.method === 'GET' && e.path === '/__dev/img/v1/ok' &&
        e.status === 200 && typeof e.duration_ms === 'number' &&
        e.attempt === 1 && e.error === null,
        JSON.stringify(e));
      t('normal: log has no token/key/prompt/authorization', logClean(cap.raw), cap.raw);
    }

    /* 2) timeout before headers -> retry once -> 504 stable JSON, body replay, logs */
    {
      setImgTimeout(80);
      const payload = JSON.stringify({ prompt: FAKE_PROMPT, n: 1 });
      const cap = await withCapturedLogs(() => requestProxy(proxyPort, '/__dev/img/v1/hang-headers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
      }));
      const r = cap.result;
      const logs = parseLogs(cap.raw);
      const j = (() => { try { return JSON.parse(r.body); } catch (e) { return null; } })();
      t('timeout(no headers): returns 504 JSON with stable code',
        r.status === 504 && j && j.error && j.error.code === 'dev_img_upstream_timeout',
        r.status + ' ' + r.body);
      t('timeout(no headers): error body leaks no key/upstream detail/prompt',
        !r.body.includes(FAKE_UPSTREAM_KEY) && !r.body.includes(FAKE_DEV_TOKEN) &&
        !r.body.includes(FAKE_PROMPT) && !/upstream-internal|ECONN|socket hang up/i.test(r.body),
        r.body);
      t('timeout(no headers): retried exactly once (2 upstream hits)', pathHits('/v1/hang-headers') === 2, pathHits('/v1/hang-headers'));
      const hangHits = hits.filter((h) => h.path === '/v1/hang-headers');
      t('timeout(no headers): POST body replayed identically on retry',
        hangHits.length === 2 && hangHits[0].body.toString('utf8') === payload && hangHits[1].body.toString('utf8') === payload);
      t('timeout(no headers): one log line attempt=2 error=timeout',
        logs.length === 1 && logs[0].status === 504 && logs[0].attempt === 2 && logs[0].error === 'timeout',
        JSON.stringify(logs));
      t('timeout(no headers): log has no sensitive fields', logClean(cap.raw), cap.raw);
      setImgTimeout(undefined);
    }

    /* 3) timeout then success on retry */
    {
      setImgTimeout(80);
      const cap = await withCapturedLogs(() => requestProxy(proxyPort, '/__dev/img/v1/timeout-then-ok'));
      const r = cap.result;
      const logs = parseLogs(cap.raw);
      t('timeout retry: second attempt succeeds with 200 and attempt=2 in log',
        r.status === 200 && pathHits('/v1/timeout-then-ok') === 2 &&
        logs.length === 1 && logs[0].status === 200 && logs[0].attempt === 2 && logs[0].error === null,
        r.status + ' ' + JSON.stringify(logs));
      setImgTimeout(undefined);
    }

    /* 4) connection reset before headers -> retry once; flaky reset recovers */
    {
      const payload = JSON.stringify({ prompt: FAKE_PROMPT, retry: true });
      const cap = await withCapturedLogs(() => requestProxy(proxyPort, '/__dev/img/v1/flaky-reset', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
      }));
      const r = cap.result;
      const logs = parseLogs(cap.raw);
      const j = (() => { try { return JSON.parse(r.body); } catch (e) { return null; } })();
      t('reset retry: flaky reset recovers on second attempt', r.status === 200 && j && j.ok === true && j.attempt === 2, r.status + ' ' + r.body);
      const fh = hits.filter((h) => h.path === '/v1/flaky-reset');
      t('reset retry: both attempts received identical POST body',
        fh.length === 2 && fh[0].body.toString('utf8') === payload && fh[1].body.toString('utf8') === payload);
      t('reset retry: log shows attempt=2 error=null', logs.length === 1 && logs[0].attempt === 2 && logs[0].status === 200 && logs[0].error === null, JSON.stringify(logs));
      t('reset retry: log has no sensitive fields', logClean(cap.raw), cap.raw);
    }
    {
      const cap = await withCapturedLogs(() => requestProxy(proxyPort, '/__dev/img/v1/always-reset'));
      const r = cap.result;
      const logs = parseLogs(cap.raw);
      const j = (() => { try { return JSON.parse(r.body); } catch (e) { return null; } })();
      t('reset(no headers): final 502 JSON stable code after one retry',
        r.status === 502 && j && j.error && j.error.code === 'dev_img_upstream_reset' &&
        pathHits('/v1/always-reset') === 2,
        r.status + ' ' + r.body + ' hits=' + pathHits('/v1/always-reset'));
      t('reset(no headers): body/log leak no key or upstream detail',
        !r.body.includes(FAKE_UPSTREAM_KEY) && !r.body.includes(FAKE_DEV_TOKEN) &&
        !/ECONN|socket hang up|upstream-internal/i.test(r.body) &&
        logs.length === 1 && logs[0].status === 502 && logs[0].attempt === 2 && logs[0].error === 'connection_reset' &&
        logClean(cap.raw),
        r.body + ' ' + JSON.stringify(logs));
    }

    /* 5) upstream 502 / 503 retried once */
    {
      const cap = await withCapturedLogs(() => requestProxy(proxyPort, '/__dev/img/v1/502-then-ok'));
      const r = cap.result;
      const logs = parseLogs(cap.raw);
      t('upstream 502: retried once then succeeds (attempt=2)',
        r.status === 200 && pathHits('/v1/502-then-ok') === 2 &&
        logs.length === 1 && logs[0].attempt === 2 && logs[0].error === null,
        r.status + ' ' + JSON.stringify(logs));
    }
    {
      const cap = await withCapturedLogs(() => requestProxy(proxyPort, '/__dev/img/v1/503-then-ok'));
      const r = cap.result;
      t('upstream 503: retried once then succeeds',
        r.status === 200 && pathHits('/v1/503-then-ok') === 2,
        r.status + ' hits=' + pathHits('/v1/503-then-ok'));
    }
    {
      const cap = await withCapturedLogs(() => requestProxy(proxyPort, '/__dev/img/v1/always-503'));
      const r = cap.result;
      const logs = parseLogs(cap.raw);
      t('upstream 503: max 2 attempts then forwarded 503 with error category',
        r.status === 503 && pathHits('/v1/always-503') === 2 &&
        logs.length === 1 && logs[0].status === 503 && logs[0].attempt === 2 && logs[0].error === 'upstream_503',
        r.status + ' hits=' + pathHits('/v1/always-503') + ' ' + JSON.stringify(logs));
    }

    /* 6) error after response headers: end client safely, no JSON/retry */
    {
      setImgTimeout(120);
      const cap = await withCapturedLogs(() => requestProxy(proxyPort, '/__dev/img/v1/hang-body'));
      const r = cap.result;
      const logs = parseLogs(cap.raw);
      t('timeout(after headers): client sees 200 then safe abort, no error JSON',
        r.status === 200 && r.aborted === true && r.body.includes('{"partial":') &&
        !r.body.includes('dev_img_upstream_timeout') && !r.body.includes('"error"'),
        r.status + ' aborted=' + r.aborted + ' body=' + r.body);
      t('timeout(after headers): no retry after response started (1 hit) + log error=timeout',
        pathHits('/v1/hang-body') === 1 && logs.length === 1 &&
        logs[0].status === 200 && logs[0].attempt === 1 && logs[0].error === 'timeout',
        pathHits('/v1/hang-body') + ' ' + JSON.stringify(logs));
      setImgTimeout(undefined);
    }
    {
      setImgTimeout(500);
      const cap = await withCapturedLogs(() => requestProxy(proxyPort, '/__dev/img/v1/reset-body'));
      const r = cap.result;
      const logs = parseLogs(cap.raw);
      t('reset(after headers): client sees 200 then safe abort, no error JSON, no retry',
        r.status === 200 && r.aborted === true && r.body.includes('{"partial":') &&
        !r.body.includes('dev_img_upstream_reset') &&
        pathHits('/v1/reset-body') === 1 &&
        logs.length === 1 && logs[0].status === 200 && logs[0].attempt === 1 && logs[0].error === 'connection_reset',
        r.status + ' aborted=' + r.aborted + ' body=' + r.body + ' hits=' + pathHits('/v1/reset-body') + ' ' + JSON.stringify(logs));
      setImgTimeout(undefined);
    }

    /* 7) body > 1MB: streamed, not cached, not retried */
    {
      const big = Buffer.alloc(1024 * 1024 + 4096, 0x61);
      const cap = await withCapturedLogs(() => requestProxy(proxyPort, '/__dev/img/v1/large-reset', {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: big,
      }));
      const r = cap.result;
      const logs = parseLogs(cap.raw);
      const j = (() => { try { return JSON.parse(r.body); } catch (e) { return null; } })();
      t('large body (>1MB): not retried on reset (1 hit), 502 stable JSON',
        r.status === 502 && j && j.error && j.error.code === 'dev_img_upstream_reset' &&
        pathHits('/v1/large-reset') === 1 &&
        logs.length === 1 && logs[0].attempt === 1 && logs[0].error === 'connection_reset',
        r.status + ' hits=' + pathHits('/v1/large-reset') + ' ' + JSON.stringify(logs));
      t('large body: log still has no token/key/body dump', logClean(cap.raw), cap.raw.slice(0, 300));
    }

    /* 8) early failures are still logged with structured fields */
    {
      const cap = await withCapturedLogs(async () => {
        const r = await new Promise((resolve, reject) => {
          const req = origHttpRequest({
            hostname: '127.0.0.1',
            port: proxyPort,
            path: '/__dev/img/v1/ok',
            method: 'GET',
            headers: {},
            agent: false,
          }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
          });
          req.on('error', reject);
          req.end();
        });
        return r;
      });
      const logs = parseLogs(cap.raw);
      t('early 401: structured log written with attempt=0 error=unauthorized',
        cap.result.status === 401 && logs.length === 1 &&
        logs[0].status === 401 && logs[0].attempt === 0 && logs[0].error === 'unauthorized' &&
        logClean(cap.raw),
        JSON.stringify(logs));
    }
  } finally {
    restoreHttpRequest();
    restoreEnv();
    fs.readFileSync = origReadFileSync;
    for (const s of proxySockets) { try { s.destroy(); } catch (e) {} }
    for (const s of upstreamSockets) { try { s.destroy(); } catch (e) {} }
    await Promise.all([
      new Promise((r) => proxy.close(() => r())),
      new Promise((r) => upstream.close(() => r())),
    ]);
  }
  console.log('dev_img_proxy: ' + pass + ' pass, ' + fail + ' fail');
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  restoreHttpRequest();
  restoreEnv();
  fs.readFileSync = origReadFileSync;
  console.log('FAIL: dev_img_proxy test crashed: ' + (e && e.stack ? e.stack : e));
  process.exit(1);
});
