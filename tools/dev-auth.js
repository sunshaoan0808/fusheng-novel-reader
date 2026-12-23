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
  const xff = headerValue(getHeader(req, 'x-forwarded-for')).split(',')[0].trim();
  if (xff) return xff;
  const sock = req && (req.socket || req.connection);
  if (sock && sock.remoteAddress) return String(sock.remoteAddress);
  if (req && req.ip) return String(req.ip);
  return 'unknown';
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
