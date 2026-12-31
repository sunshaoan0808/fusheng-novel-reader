'use strict';
/* Dev proxy auth / fail-closed / OPTIONS / rate-limit regression tests.
 * Uses fake req/res and a temporary token file; never calls the real upstream
 * and never reads real secrets. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const origEnvToken = process.env.DEV_PROXY_TOKEN;
const origEnvFile = process.env.DEV_PROXY_TOKEN_FILE;
const origTrustProxy = process.env.TRUST_PROXY;
function makeTmpDir() {
  const candidates = [os.tmpdir(), '/tmp', path.join(__dirname, '..')];
  for (const base of candidates) {
    try {
      return fs.mkdtempSync(path.join(base, '.fs-dev-auth-'));
    } catch (e) {}
  }
  throw new Error('no writable temp directory for dev-auth tests');
}
const tmpDir = makeTmpDir();
const tokenFile = path.join(tmpDir, 'dev_proxy_token');
const missingFile = path.join(tmpDir, 'missing_token');

function setEnvToken(v) {
  if (v === undefined) delete process.env.DEV_PROXY_TOKEN;
  else process.env.DEV_PROXY_TOKEN = v;
}
function setEnvFile(v) {
  if (v === undefined) delete process.env.DEV_PROXY_TOKEN_FILE;
  else process.env.DEV_PROXY_TOKEN_FILE = v;
}
function setTrustProxy(v) {
  if (v === undefined) delete process.env.TRUST_PROXY;
  else process.env.TRUST_PROXY = v;
}

setEnvToken(undefined);
setEnvFile(missingFile);

const devAuth = require('../tools/dev-auth');
const devLlm = require('../tools/dev-llm-proxy');
const devImg = require('../tools/dev-img-proxy');

let pass = 0;
let fail = 0;
function t(name, cond, detail) {
  if (cond) {
    pass++;
  } else {
    fail++;
    console.log('FAIL: ' + name + (detail ? ' :: ' + detail : ''));
  }
}
function hget(headers, name) {
  if (!headers) return undefined;
  const lname = name.toLowerCase();
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === lname) return headers[k];
  }
  return undefined;
}
function fakeReq(method, headers, ip) {
  return {
    method: method || 'GET',
    url: '/__dev/llm/v1/models',
    headers: headers || {},
    socket: { remoteAddress: ip || '127.0.0.1' },
    pipe(dest) { return dest; },
  };
}
function fakeRes() {
  const r = {
    statusCode: 0,
    headers: {},
    body: '',
    ended: false,
  };
  r.writeHead = function (status, headers) {
    r.statusCode = status;
    r.headers = Object.assign({}, headers || {});
  };
  r.setHeader = function (k, v) { r.headers[k] = v; };
  r.end = function (data) {
    if (data !== undefined) r.body += Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
    r.ended = true;
  };
  return r;
}
function bodyJson(res) {
  try { return JSON.parse(res.body); } catch (e) { return null; }
}
function corsOk(res) {
  return hget(res.headers, 'Access-Control-Allow-Origin') === '*';
}
function jsonError(res, status) {
  const j = bodyJson(res);
  return res.statusCode === status && corsOk(res) && !!(j && j.error && j.error.message);
}

try {
  /* ---- 1) fail closed: missing file / empty file => 503 (never open) ---- */
  setEnvToken(undefined);
  setEnvFile(missingFile);
  t('fail-closed: missing token file => mode closed', devAuth.mode() === 'closed', devAuth.mode());
  let chk = devAuth.check(fakeReq('GET', { authorization: 'Bearer anything' }));
  t('fail-closed: check returns 503', chk.ok === false && chk.status === 503, JSON.stringify(chk));

  let r = fakeRes();
  devLlm.handle(fakeReq('GET', { authorization: 'Bearer anything' }), r, '/__dev/llm/v1/models');
  t('fail-closed: llm returns 503 JSON + CORS', jsonError(r, 503));

  r = fakeRes();
  devImg.handle(fakeReq('GET', { 'x-dev-token': 'anything' }), r, '/__dev/img/v1/models');
  t('fail-closed: img returns 503 JSON + CORS', jsonError(r, 503));

  fs.writeFileSync(tokenFile, '  \n\t ', 'utf8');
  fs.chmodSync(tokenFile, 0o600);
  setEnvFile(tokenFile);
  setEnvToken(undefined);
  t('fail-closed: empty/whitespace token file => closed', devAuth.mode() === 'closed', devAuth.mode());
  chk = devAuth.check(fakeReq('GET', {}));
  t('fail-closed: empty file check returns 503', chk.ok === false && chk.status === 503, JSON.stringify(chk));

  /* OPTIONS still gets 204 + CORS even when auth is closed */
  for (const [name, proxy, url] of [
    ['llm', devLlm, '/__dev/llm/v1/models'],
    ['img', devImg, '/__dev/img/v1/models'],
  ]) {
    r = fakeRes();
    proxy.handle(fakeReq('OPTIONS', {}), r, url);
    t('OPTIONS 204 + CORS (' + name + ', closed)',
      r.statusCode === 204 && r.ended && r.body === '' &&
      corsOk(r) && String(hget(r.headers, 'Access-Control-Allow-Methods') || '').includes('OPTIONS'));
  }

  /* ---- 2) token file trim + open mode + auth header matrix ---- */
  const fileTok = 'unit-file-token-123';
  fs.writeFileSync(tokenFile, '  ' + fileTok + '  \n', 'utf8');
  fs.chmodSync(tokenFile, 0o600);
  setEnvFile(tokenFile);
  setEnvToken(undefined);
  t('token file is trimmed and opens auth', devAuth.mode() === 'open' && devAuth.token() === fileTok, devAuth.mode());

  chk = devAuth.check(fakeReq('GET', {}));
  t('no token => 401', chk.ok === false && chk.status === 401, JSON.stringify(chk));
  chk = devAuth.check(fakeReq('GET', { authorization: 'Bearer unit-file-token-124' }));
  t('wrong Bearer token (same length) => 401', chk.ok === false && chk.status === 401, JSON.stringify(chk));
  chk = devAuth.check(fakeReq('GET', { 'x-dev-token': 'short' }));
  t('wrong x-dev-token (different length) => 401', chk.ok === false && chk.status === 401, JSON.stringify(chk));
  chk = devAuth.check(fakeReq('GET', { authorization: 'Bearer ' + fileTok }));
  t('Bearer token passes', chk.ok === true, JSON.stringify(chk));
  chk = devAuth.check(fakeReq('GET', { 'x-dev-token': fileTok }));
  t('x-dev-token passes', chk.ok === true, JSON.stringify(chk));
  chk = devAuth.check(fakeReq('GET', { Authorization: 'bearer ' + fileTok }));
  t('header lookup case-insensitive / Bearer scheme case-insensitive', chk.ok === true, JSON.stringify(chk));

  /* env token takes priority over token file */
  const envTok = 'unit-env-token-456';
  setEnvToken(envTok);
  t('env DEV_PROXY_TOKEN wins over file', devAuth.token() === envTok, devAuth.mode());
  chk = devAuth.check(fakeReq('GET', { authorization: 'Bearer ' + fileTok }));
  t('file token rejected when env token set', chk.ok === false && chk.status === 401, JSON.stringify(chk));
  chk = devAuth.check(fakeReq('GET', { 'x-dev-token': envTok }));
  t('env token accepted', chk.ok === true, JSON.stringify(chk));

  /* ---- 3) injected tag carries current token, empty when closed ---- */
  setEnvToken(envTok);
  setEnvFile(missingFile);
  const openTag = devLlm.tag;
  t('tag injects token into key and imgKey',
    openTag.includes('c.key="' + envTok + '"') && openTag.includes('c.imgKey="' + envTok + '"'));
  const publicTag = devLlm.tagFor({ method: 'GET', headers: { 'x-forwarded-for': '8.8.8.8' }, socket: { remoteAddress: '10.7.0.3' } });
  t('public dev HTML does not embed token (XFF external)', !publicTag.includes(envTok) && publicTag.includes('c.key=""'));
  const localTag = devLlm.tagFor({ method: 'GET', headers: {}, socket: { remoteAddress: '127.0.0.1' } });
  t('local dev HTML still embeds token', localTag.includes('c.key="' + envTok + '"'));
  setEnvToken(undefined);
  setEnvFile(missingFile);
  const closedTag = devLlm.tag;  
  t('tag injects empty token when auth closed (no server-proxy)',
    closedTag.includes('c.key=""') && closedTag.includes('c.imgKey=""') && !closedTag.includes('server-proxy'));

  /* ---- 4) proxy 401/503 for non-OPTIONS with CORS ---- */
  setEnvToken(envTok);
  setEnvFile(missingFile);
  for (const [name, proxy, url] of [
    ['llm', devLlm, '/__dev/llm/v1/models'],
    ['img', devImg, '/__dev/img/v1/models'],
  ]) {
    r = fakeRes();
    proxy.handle(fakeReq('GET', {}), r, url);
    t(name + ': no token => 401 JSON + CORS', jsonError(r, 401));

    r = fakeRes();
    proxy.handle(fakeReq('GET', { authorization: 'Bearer wrong-token-456' }), r, url);
    t(name + ': wrong token => 401 JSON + CORS', jsonError(r, 401));
  }

  /* ---- 5) rate limit: 60/min per proxy per IP, 61st => 429, OPTIONS not counted ---- */
  const origHttpRequest = http.request;
  http.request = function () {
    throw new Error('unexpected real upstream request');
  };
  try {
    /* llm: prefill 60 hits for IP A, then Bearer-authenticated 61st => 429 */
    const llmIp = '198.51.100.20';
    const llmReq = fakeReq('GET', {
      authorization: 'Bearer ' + envTok,
      'x-forwarded-for': llmIp,
    }, '127.0.0.1');
    let allowed = true;
    for (let i = 0; i < 60; i++) {
      if (!devLlm._limiter(llmReq).ok) allowed = false;
    }
    t('rate limit: first 60 llm requests within window allowed', allowed);

    r = fakeRes();
    let threw = false;
    try {
      devLlm.handle(llmReq, r, '/__dev/llm/v1/models');
    } catch (e) {
      threw = true;
    }
    t('rate limit: llm 61st request => 429 JSON + CORS (Bearer passed auth, no upstream)',
      !threw && jsonError(r, 429), 'threw=' + threw + ' status=' + r.statusCode);

    /* img: same check using x-dev-token on a different IP */
    const imgIp = '198.51.100.21';
    const imgReq = fakeReq('GET', {
      'x-dev-token': envTok,
      'x-forwarded-for': imgIp,
    }, '127.0.0.1');
    allowed = true;
    for (let i = 0; i < 60; i++) {
      if (!devImg._limiter(imgReq).ok) allowed = false;
    }
    t('rate limit: first 60 img requests within window allowed', allowed);

    r = fakeRes();
    threw = false;
    try {
      devImg.handle(imgReq, r, '/__dev/img/v1/models');
    } catch (e) {
      threw = true;
    }
    t('rate limit: img 61st request => 429 JSON + CORS (x-dev-token passed auth, no upstream)',
      !threw && jsonError(r, 429), 'threw=' + threw + ' status=' + r.statusCode);

    /* OPTIONS must not be counted */
    const optIp = '198.51.100.22';
    const optReq = fakeReq('OPTIONS', { 'x-forwarded-for': optIp }, '127.0.0.1');
    const before = devLlm._limiter.buckets.has(optIp);
    for (let i = 0; i < 100; i++) {
      const ro = fakeRes();
      devLlm.handle(optReq, ro, '/__dev/llm/v1/models');
      if (ro.statusCode !== 204) break;
    }
    t('rate limit: OPTIONS not counted in buckets',
      before === false && devLlm._limiter.buckets.has(optIp) === false);
  } finally {
    http.request = origHttpRequest;
  }

  /* ---- 6) clientIp: trust XFF only from loopback/private peers; TRUST_PROXY=0 ---- */
  setTrustProxy(undefined);
  t('clientIp: loopback socket trusts XFF',
    devAuth.clientIp({ headers: { 'x-forwarded-for': '203.0.113.9' }, socket: { remoteAddress: '127.0.0.1' } }) === '203.0.113.9');
  t('clientIp: private socket trusts XFF (10/8)',
    devAuth.clientIp({ headers: { 'x-forwarded-for': '198.51.100.7' }, socket: { remoteAddress: '10.7.0.3' } }) === '198.51.100.7');
  t('clientIp: private socket trusts XFF (172.16/12)',
    devAuth.clientIp({ headers: { 'x-forwarded-for': '198.51.100.8' }, socket: { remoteAddress: '172.20.1.2' } }) === '198.51.100.8');
  t('clientIp: private socket trusts XFF (192.168/16)',
    devAuth.clientIp({ headers: { 'x-forwarded-for': '198.51.100.9' }, socket: { remoteAddress: '192.168.1.5' } }) === '198.51.100.9');
  t('clientIp: ipv4-mapped loopback trusts XFF',
    devAuth.clientIp({ headers: { 'x-forwarded-for': '203.0.113.10' }, socket: { remoteAddress: '::ffff:127.0.0.1' } }) === '203.0.113.10');
  t('clientIp: ::1 loopback trusts XFF',
    devAuth.clientIp({ headers: { 'x-forwarded-for': '203.0.113.11' }, socket: { remoteAddress: '::1' } }) === '203.0.113.11');
  t('clientIp: public socket ignores XFF',
    devAuth.clientIp({ headers: { 'x-forwarded-for': '1.2.3.4' }, socket: { remoteAddress: '203.0.113.9' } }) === '203.0.113.9');
  t('clientIp: public socket without XFF uses socket',
    devAuth.clientIp({ headers: {}, socket: { remoteAddress: '203.0.113.9' } }) === '203.0.113.9');
  t('clientIp: XFF with multiple hops takes first when peer trusted',
    devAuth.clientIp({ headers: { 'x-forwarded-for': '198.51.100.1, 10.0.0.1' }, socket: { remoteAddress: '127.0.0.1' } }) === '198.51.100.1');

  setTrustProxy('0');
  t('TRUST_PROXY=0 ignores XFF from loopback socket',
    devAuth.clientIp({ headers: { 'x-forwarded-for': '1.2.3.4' }, socket: { remoteAddress: '127.0.0.1' } }) === '127.0.0.1');
  t('TRUST_PROXY=0 ignores XFF from private socket',
    devAuth.clientIp({ headers: { 'x-forwarded-for': '1.2.3.4' }, socket: { remoteAddress: '10.7.0.3' } }) === '10.7.0.3');
  setTrustProxy(undefined);

  /* ---- 7) rate-limit key cannot be bypassed with forged XFF from untrusted peer ---- */
  function rlReq(sockIp, xff) {
    return {
      headers: xff ? { 'x-forwarded-for': xff } : {},
      socket: { remoteAddress: sockIp },
    };
  }
  const spoofLimiter = devAuth.createRateLimiter({ limit: 2, windowMs: 60000 });
  const spoofA = spoofLimiter(rlReq('203.0.113.60', '198.51.100.101'));
  const spoofB = spoofLimiter(rlReq('203.0.113.60', '198.51.100.102'));
  const spoofC = spoofLimiter(rlReq('203.0.113.60', '198.51.100.103'));
  t('rate limit: forged XFF from public socket shares socket bucket (third => 429)',
    spoofA.ok && spoofB.ok && spoofC.ok === false && spoofC.status === 429);
  t('rate limit: public socket bucket keyed by socket IP, not forged XFF',
    spoofLimiter.buckets.has('203.0.113.60') &&
    !spoofLimiter.buckets.has('198.51.100.101') &&
    !spoofLimiter.buckets.has('198.51.100.102') &&
    !spoofLimiter.buckets.has('198.51.100.103'));

  setTrustProxy('0');
  const noTrustLimiter = devAuth.createRateLimiter({ limit: 1, windowMs: 60000 });
  const ntA = noTrustLimiter(rlReq('127.0.0.1', '198.51.100.201'));
  const ntB = noTrustLimiter(rlReq('127.0.0.1', '198.51.100.202'));
  t('rate limit: TRUST_PROXY=0 ignores changing XFF on loopback (second => 429)',
    ntA.ok && ntB.ok === false && ntB.status === 429 &&
    noTrustLimiter.buckets.has('127.0.0.1') &&
    !noTrustLimiter.buckets.has('198.51.100.201') &&
    !noTrustLimiter.buckets.has('198.51.100.202'));
  setTrustProxy(undefined);

  const trustLimiter = devAuth.createRateLimiter({ limit: 1, windowMs: 60000 });
  const trA = trustLimiter(rlReq('127.0.0.1', '198.51.100.301'));
  const trB = trustLimiter(rlReq('127.0.0.1', '198.51.100.302'));
  const trC = trustLimiter(rlReq('127.0.0.1', '198.51.100.301'));
  t('rate limit: trusted loopback proxy still buckets by XFF client IP',
    trA.ok && trB.ok && trC.ok === false && trC.status === 429);
} finally {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {}
  setEnvToken(origEnvToken);
  setEnvFile(origEnvFile);
  setTrustProxy(origTrustProxy);
}

console.log('dev_proxy_auth: ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
