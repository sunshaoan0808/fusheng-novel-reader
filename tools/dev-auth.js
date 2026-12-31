'use strict';
/* Shared-token auth + simple sliding-window rate limit for dev proxies.
 * Zero dependencies (node built-ins only).
 *
 * Token source (trimmed):
 *   1) env DEV_PROXY_TOKEN
 *   2) /home/ubuntu/.hermes/secrets/dev_proxy_token
 * Missing/empty token => fail closed (mode() === 'closed', check() => 503).
 */
const fs = require('fs');
const crypto = require('crypto');

const DEFAULT_TOKEN_FILE = '/home/ubuntu/.hermes/secrets/dev_proxy_token';

function tokenFile() {
  return process.env.DEV_PROXY_TOKEN_FILE || DEFAULT_TOKEN_FILE;
}

function token() {
  const env = (process.env.DEV_PROXY_TOKEN || '').trim();
  if (env) return env;
  try {
    return fs.readFileSync(tokenFile(), 'utf8').trim();
  } catch (e) {
    return '';
  }
}

function mode() {
  return token() ? 'open' : 'closed';
}

function getHeader(req, name) {
  const h = req && req.headers;
  if (!h) return undefined;
  if (Object.prototype.hasOwnProperty.call(h, name)) return h[name];
  const lname = name.toLowerCase();
  for (const k of Object.keys(h)) {
    if (k.toLowerCase() === lname) return h[k];
  }
  return undefined;
}

function headerValue(v) {
  if (Array.isArray(v)) v = v[0];
  return v === undefined || v === null ? '' : String(v);
}

function presentedToken(req) {
  const auth = headerValue(getHeader(req, 'authorization'));
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
  const x = getHeader(req, 'x-dev-token');
  if (x !== undefined) return headerValue(x).trim();
  return '';
}

function check(req) {
  const expected = token();
  if (!expected) return { ok: false, status: 503 };
  const presented = presentedToken(req);
  if (!presented) return { ok: false, status: 401 };
  const a = Buffer.from(presented, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return { ok: false, status: 401 };
  let matched = false;
  try {
    matched = crypto.timingSafeEqual(a, b);
  } catch (e) {
    matched = false;
  }
  return matched ? { ok: true } : { ok: false, status: 401 };
}

function clientIp(req) {
  const sock = req && (req.socket || req.connection);
  const sockAddr = sock && sock.remoteAddress ? String(sock.remoteAddress) : '';
  if (!sockAddr) {
    if (req && req.ip) return String(req.ip);
    return 'unknown';
  }
  if (trustProxyEnabled() && isLoopbackOrPrivate(sockAddr)) {
    const xff = headerValue(getHeader(req, 'x-forwarded-for')).split(',')[0].trim();
    if (xff) return xff;
  }
  return sockAddr;
}

/* Only trust X-Forwarded-For when the TCP peer is a local/private reverse proxy
 * (nginx/openresty on the same host or private network). TRUST_PROXY=0 forces
 * the socket address to be used even for loopback/private peers. */
function trustProxyEnabled() {
  const v = (process.env.TRUST_PROXY || '').trim().toLowerCase();
  return !(v === '0' || v === 'false' || v === 'no' || v === 'off');
}

function isLoopbackOrPrivate(addr) {
  let s = String(addr || '').trim().toLowerCase();
  const zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone);
  if (s.charAt(0) === '[' && s.charAt(s.length - 1) === ']') s = s.slice(1, -1);
  if (s.indexOf('::ffff:') === 0) {
    const v4 = s.slice(7);
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(v4)) s = v4;
  }
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]), c = Number(m[3]), d = Number(m[4]);
    if (a > 255 || b > 255 || c > 255 || d > 255) return false;
    if (a === 127 || a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    return false;
  }
  if (s === '::1') return true;
  if (s.indexOf('fc') === 0 || s.indexOf('fd') === 0) return true;
  if (/^fe[89ab]/.test(s)) return true;
  return false;
}

/* One limiter instance per proxy. allow(req) returns {ok:true} or
 * {ok:false,status:429,retryAfter:<seconds>}. Map<ip, timestamps[]> only. */
function createRateLimiter(opts) {
  const o = opts || {};
  const limit = Number.isFinite(o.limit) && o.limit > 0 ? Math.floor(o.limit) : 60;
  const windowMs = Number.isFinite(o.windowMs) && o.windowMs > 0 ? o.windowMs : 60000;
  const buckets = new Map();
  let calls = 0;

  function allow(req) {
    const now = Date.now();
    const key = clientIp(req);
    let q = buckets.get(key);
    if (!q) {
      q = [];
      buckets.set(key, q);
    }
    const cutoff = now - windowMs;
    let drop = 0;
    while (drop < q.length && q[drop] <= cutoff) drop++;
    if (drop) q.splice(0, drop);
    if (q.length >= limit) {
      const waitMs = Math.max(0, q[0] + windowMs - now);
      return { ok: false, status: 429, retryAfter: Math.max(1, Math.ceil(waitMs / 1000)) };
    }
    q.push(now);
    if (++calls >= 1000) {
      calls = 0;
      if (buckets.size > 500) {
        for (const [k, arr] of buckets) {
          if (!arr.length || arr[arr.length - 1] <= cutoff) buckets.delete(k);
        }
      }
    }
    return { ok: true };
  }

  allow.buckets = buckets;
  return allow;
}

module.exports = {
  DEFAULT_TOKEN_FILE,
  tokenFile,
  token,
  mode,
  check,
  clientIp,
  createRateLimiter,
};
