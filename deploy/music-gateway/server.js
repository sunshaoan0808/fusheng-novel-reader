'use strict';
/* Fusheng music gateway: whitelist + rate limit + normalized JSON over local NeteaseCloudMusicApi.
 * Binds 127.0.0.1 only; exposed via openresty at /__music/.
 * Netease cookie stays server-side (.session/session.json, 600); never returned to clients. */
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

const PORT = Number(process.env.PORT || 8795);
const HOST = process.env.HOST || '127.0.0.1';
const UPSTREAM = (process.env.UPSTREAM || 'http://127.0.0.1:8796').replace(/\/+$/, '');
const TOKEN = String(process.env.MUSIC_TOKEN || '').trim();
const REQUIRE_AUTH = process.env.MUSIC_REQUIRE_AUTH === '1';
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX = Number(process.env.MUSIC_RATE_MAX || 180);
const SESSION_DIR = process.env.MUSIC_SESSION_DIR || path.join(__dirname, '.session');
const SESSION_FILE = path.join(SESSION_DIR, 'session.json');
const VERSION = '1.0.0';
const hits = new Map();

function cors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'X-FS-Music-Token, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Vary', 'Origin');
}
function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}
function fail(res, status, code, message) {
  send(res, status, { ok: false, error: { code, message } });
}
function rateLimited(ip) {
  const now = Date.now();
  let item = hits.get(ip);
  if (!item || now - item.start > RATE_WINDOW_MS) {
    item = { start: now, count: 0 };
    hits.set(ip, item);
  }
  item.count += 1;
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (now - v.start > RATE_WINDOW_MS) hits.delete(k);
  }
  return item.count > RATE_MAX;
}
function hasAuth(req) {
  if (!TOKEN) return true;
  const h = String(req.headers['x-fs-music-token'] || '').trim();
  return h === TOKEN;
}
function cleanText(v, max = 300) {
  return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, max);
}
function safeId(v) {
  const s = String(v == null ? '' : v).trim();
  return /^[1-9]\d{0,18}$/.test(s) ? s : '';
}
function safeHttpUrl(v) {
  try {
    const u = new URL(String(v || ''));
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return '';
    return u.href;
  } catch { return ''; }
}
function httpsUrl(v) {
  const u = safeHttpUrl(v);
  return u.startsWith('http://') ? 'https://' + u.slice(7) : u;
}
function clampInt(v, def, min, max) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : def;
}
async function upstream(pathname, params = {}, opts = {}) {
  const url = new URL(UPSTREAM + pathname);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  const timeout = opts.timeout || 15000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctrl.signal, redirect: opts.redirect || 'error', headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('UPSTREAM_HTTP_' + r.status);
    const data = await r.json();
    return data || {};
  } finally {
    clearTimeout(timer);
  }
}

let session = null;
async function loadSession() {
  if (session !== null) return session;
  try {
    const raw = await fsp.readFile(SESSION_FILE, 'utf8');
    const j = JSON.parse(raw);
    session = (j && typeof j.cookie === 'string' && j.cookie) ? { cookie: j.cookie, user: j.user || null } : {};
  } catch { session = {}; }
  return session;
}
async function saveSession(next) {
  session = next || {};
  try {
    await fsp.mkdir(SESSION_DIR, { recursive: true, mode: 0o700 });
    try { await fsp.chmod(SESSION_DIR, 0o700); } catch {}
    const tmp = SESSION_FILE + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(session), { mode: 0o600 });
    await fsp.chmod(tmp, 0o600);
    await fsp.rename(tmp, SESSION_FILE);
    try { await fsp.chmod(SESSION_FILE, 0o600); } catch {}
  } catch (e) {
    console.error('[music] save session failed:', e && e.code || e.message);
  }
}

function trackFromSong(s = {}) {
  const artists = Array.isArray(s.ar) ? s.ar : (Array.isArray(s.artists) ? s.artists : []);
  const album = s.al || s.album || {};
  const id = safeId(s.id);
  if (!id) return null;
  return {
    kind: 'song', id,
    title: cleanText(s.name || s.title || '未命名歌曲', 240),
    artist: cleanText(artists.map(a => a && a.name).filter(Boolean).join(' / '), 240),
    album: cleanText(album.name || '', 240),
    cover: httpsUrl(album.picUrl || s.picUrl || ''),
    duration: Math.max(0, Number(s.dt ?? s.duration ?? 0) / 1000),
  };
}
function playlistFromItem(p = {}) {
  const id = safeId(p.id);
  if (!id) return null;
  const creator = p.creator || p.user || {};
  return {
    kind: 'playlist', id,
    title: cleanText(p.name || p.title || '未命名歌单', 240),
    cover: httpsUrl(p.coverImgUrl || p.picUrl || ''),
    trackCount: Number(p.trackCount || 0) || 0,
    creator: cleanText(creator.nickname || p.creatorName || '', 120),
  };
}
function extractPlaylistId(input) {
  const s = String(input || '').trim();
  if (!s || s.length > 1000) return '';
  const direct = safeId(s);
  if (direct) return direct;
  const m = s.match(/(?:music\.163\.com\/[^\s#]*?(?:playlist\?id=|playlist\/|#\/playlist\?id=)|[?&]id=)(\d{1,19})/i);
  if (m && safeId(m[1])) return m[1];
  return '';
}
function isAllowedShortHost(host) {
  return ['music.163.com', 'y.music.163.com', '163cn.tv', 'www.163cn.tv'].includes(String(host || '').toLowerCase());
}
async function resolvePlaylist(input) {
  let id = extractPlaylistId(input);
  if (id) return id;
  const s = String(input || '');
  const m = s.match(/https?:\/\/[^\s，,。]+/i);
  if (!m) return '';
  let current = m[0];
  for (let i = 0; i < 3; i++) {
    const u = new URL(current);
    if (!isAllowedShortHost(u.hostname)) return '';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    let r;
    try {
      r = await fetch(current, { redirect: 'manual', signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0' } });
    } finally { clearTimeout(timer); }
    const location = r.headers.get('location');
    if (!location) return extractPlaylistId(current);
    current = new URL(location, current).href;
    id = extractPlaylistId(current);
    if (id) return id;
    if (!isAllowedShortHost(new URL(current).hostname)) return '';
  }
  return '';
}

async function handle(req, res, url) {
  const p = url.pathname.replace(/\/+$/, '') || '/';
  const q = url.searchParams;
  const method = req.method || 'GET';
  if (method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  if (p === '/health') {
    let ready = false;
    try { await upstream('/login/status', {}, { timeout: 4000 }); ready = true; } catch { ready = false; }
    return send(res, ready ? 200 : 503, { ok: true, ready, version: VERSION, auth: !!TOKEN, login: !!(await loadSession()).cookie });
  }

  // Token: public read by default; logout/account refresh require token if configured.
  // QR login stays available without the token: the music app ships without a backend
  // secret, and QR login only stores the NetEase cookie server-side (never returned).
  const protectedWrite = p === '/logout' || (p === '/account' && q.get('refresh') === '1');
  if (REQUIRE_AUTH && !hasAuth(req)) return fail(res, 401, 'UNAUTHORIZED', '需要音乐网关 token');
  if (protectedWrite && !hasAuth(req)) return fail(res, 401, 'UNAUTHORIZED', '登录操作需要音乐网关 token');

  if (p === '/search' && method === 'GET') {
    const kw = cleanText(q.get('q') || '', 120).trim();
    if (!kw) return fail(res, 400, 'BAD_QUERY', '缺少搜索关键词');
    const type = q.get('type') === 'playlist' ? 1000 : 1;
    const limit = clampInt(q.get('limit'), 30, 1, 50);
    const offset = clampInt(q.get('offset'), 0, 0, 5000);
    const data = await upstream('/cloudsearch', { keywords: kw, type, limit, offset });
    const result = data.result || {};
    const items = type === 1
      ? (result.songs || []).map(trackFromSong).filter(Boolean)
      : (result.playlists || []).map(playlistFromItem).filter(Boolean);
    return send(res, 200, { ok: true, type: type === 1 ? 'song' : 'playlist', items, total: Number(result.songCount || result.playlistCount || 0) });
  }

  if (p === '/discover' && method === 'GET') {
    const limit = clampInt(q.get('limit'), 12, 1, 30);
    const [topPl, songs] = await Promise.allSettled([
      upstream('/top/playlist', { limit, order: 'hot' }),
      upstream('/top/song', { type: 0 }),
    ]);
    const items = [];
    const seen = new Set();
    if (topPl.status === 'fulfilled') for (const x of (topPl.value.playlists || [])) {
      const it = playlistFromItem(x); if (it && !seen.has('p' + it.id)) { seen.add('p' + it.id); items.push(it); }
    }
    if (songs.status === 'fulfilled') for (const x of (songs.value.data || []).slice(0, limit)) {
      const it = trackFromSong(x); if (it && !seen.has('s' + it.id)) { seen.add('s' + it.id); items.push(it); }
    }
    if (!items.length && topPl.status === 'rejected' && songs.status === 'rejected') throw new Error('UPSTREAM');
    return send(res, 200, { ok: true, items });
  }

  if (p === '/resolve-playlist' && (method === 'GET' || method === 'POST')) {
    let input = q.get('input') || '';
    if (method === 'POST') {
      const body = await readJson(req);
      input = (body && body.input) || input;
    }
    const id = await resolvePlaylist(input);
    if (!id) return fail(res, 400, 'BAD_PLAYLIST', '无法识别网易云歌单链接或 ID');
    let title = '';
    try { const d = await upstream('/playlist/detail', { id, timestamp: Date.now() }); title = cleanText((d.playlist && d.playlist.name) || '', 200); } catch {}
    return send(res, 200, { ok: true, id, title });
  }

  if (p === '/playlist' && method === 'GET') {
    const id = safeId(q.get('id'));
    if (!id) return fail(res, 400, 'BAD_ID', '歌单 ID 无效');
    const limit = clampInt(q.get('limit'), 200, 1, 200);
    const offset = clampInt(q.get('offset'), 0, 0, 100000);
    let meta = null;
    try { meta = await upstream('/playlist/detail', { id, timestamp: Date.now() }); } catch {}
    let tracks = [];
    try {
      const all = await upstream('/playlist/track/all', { id, limit, offset });
      tracks = (all.songs || []).map(trackFromSong).filter(Boolean);
    } catch {
      const pl = meta && meta.playlist || {};
      tracks = (pl.tracks || []).slice(offset, offset + limit).map(trackFromSong).filter(Boolean);
    }
    if (!meta && !tracks.length) return fail(res, 404, 'NOT_FOUND', '歌单不存在或无法读取');
    const pl = meta && meta.playlist || {};
    return send(res, 200, {
      ok: true, id,
      title: cleanText(pl.name || '', 240),
      cover: httpsUrl(pl.coverImgUrl || ''),
      trackCount: Number(pl.trackCount || 0) || tracks.length,
      tracks,
    });
  }

  if (p === '/song' && method === 'GET') {
    const id = safeId(q.get('id'));
    if (!id) return fail(res, 400, 'BAD_ID', '歌曲 ID 无效');
    const s = await loadSession();
    /* /song/url/v1 module errors on this host (package-level 404); legacy /song/url returns the same data. */
    const params = { id, br: 320000, timestamp: Date.now() };
    if (s.cookie) params.cookie = s.cookie;
    const data = await upstream('/song/url', params);
    const row = (Array.isArray(data.data) ? data.data[0] : null) || {};
    const u = httpsUrl(row.url || '');
    const playable = !!u;
    const body = { ok: true, playable, url: playable ? u : '', br: Number(row.br || 0) || 0 };
    if (!playable) {
      const code = Number(row.code || 0);
      body.reason = code === 404 ? '无版权或资源不可用' : (row.freeTrialPrivilege ? '需要 VIP 或仅可试听' : '暂无可播放地址');
      body.code = code;
    }
    return send(res, 200, body);
  }

  if (p === '/lyrics' && method === 'GET') {
    const id = safeId(q.get('id'));
    if (!id) return fail(res, 400, 'BAD_ID', '歌曲 ID 无效');
    const data = await upstream('/lyric', { id, timestamp: Date.now() });
    const lrc = data.lrc && data.lrc.lyric || '';
    const tlyric = data.tlyric && data.tlyric.lyric || '';
    const romalrc = data.romalrc && data.romalrc.lyric || '';
    return send(res, 200, { ok: true, lyrics: { text: lrc, translated: tlyric, romaji: romalrc } });
  }

  if (p === '/account' && method === 'GET') {
    const s = await loadSession();
    if (!s.cookie) return send(res, 200, { ok: true, loggedIn: false });
    if (q.get('refresh') === '1' || !s.user) {
      try {
        const data = await upstream('/user/account', { cookie: s.cookie, timestamp: Date.now() });
        const acc = data.profile || data.account || null;
        if (acc && (acc.userId || acc.id)) {
          s.user = { id: String(acc.userId || acc.id), nickname: cleanText(acc.nickname || '', 80), avatar: httpsUrl(acc.avatarUrl || '') };
          await saveSession(s);
        } else {
          await saveSession({});
          return send(res, 200, { ok: true, loggedIn: false });
        }
      } catch {
        return send(res, 200, { ok: true, loggedIn: false });
      }
    }
    const user = s.user || {};
    return send(res, 200, { ok: true, loggedIn: true, user: { nickname: cleanText(user.nickname || '', 80), avatar: httpsUrl(user.avatar || '') } });
  }

  if (p === '/login/qr' && method === 'POST') {
    const keyData = await upstream('/login/qr/key', { timestamp: Date.now() });
    const key = keyData.data && keyData.data.unikey ? String(keyData.data.unikey) : '';
    if (!key) throw new Error('UPSTREAM');
    const qrData = await upstream('/login/qr/create', { key, qrimg: 'true', timestamp: Date.now() });
    const qr = qrData.data || {};
    return send(res, 200, { ok: true, key, qrImage: cleanText(qr.qrimg || '', 500000), qrUrl: cleanText(qr.qrurl || '', 500) });
  }

  if (p === '/login/check' && method === 'POST') {
    const body = await readJson(req);
    const key = String((body && body.key) || '').trim().slice(0, 256);
    if (!key) return fail(res, 400, 'BAD_KEY', '缺少二维码 key');
    const data = await upstream('/login/qr/check', { key, timestamp: Date.now() });
    const code = Number(data.code || 0);
    const message = cleanText(data.message || '', 200);
    if (code === 803) {
      const cookie = String(data.cookie || '').trim();
      if (!cookie) return send(res, 200, { ok: true, code, message: '登录成功但会话为空，请重试' });
      // verify identity before saving
      let user = null;
      try {
        const me = await upstream('/user/account', { cookie, timestamp: Date.now() });
        const acc = me.profile || me.account || {};
        if (acc && (acc.userId || acc.id)) user = { id: String(acc.userId || acc.id), nickname: cleanText(acc.nickname || '', 80), avatar: httpsUrl(acc.avatarUrl || '') };
      } catch {}
      await saveSession({ cookie, user });
      return send(res, 200, { ok: true, code, message, loggedIn: !!user });
    }
    return send(res, 200, { ok: true, code, message });
  }

  if (p === '/logout' && method === 'POST') {
    const s = await loadSession();
    if (s.cookie) { try { await upstream('/logout', { cookie: s.cookie, timestamp: Date.now() }); } catch {} }
    await saveSession({});
    return send(res, 200, { ok: true });
  }

  return fail(res, 404, 'NOT_FOUND', '接口不存在');
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => { size += c.length; if (size > 256 * 1024) { req.destroy(); reject(new Error('BODY_TOO_LARGE')); return; } chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('BAD_JSON')); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  try {
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
    if (rateLimited(ip)) { res.setHeader('Retry-After', '60'); return fail(res, 429, 'RATE_LIMITED', '请求太频繁，请稍后再试'); }
    const url = new URL(req.url || '/', 'http://localhost');
    await handle(req, res, url);
  } catch (e) {
    const code = e && e.name === 'AbortError' ? 'TIMEOUT' : 'UPSTREAM';
    console.error('[music]', req.method, (req.url || '').split('?')[0], code, e && e.message || '');
    if (!res.headersSent) fail(res, 502, code, code === 'TIMEOUT' ? '上游超时' : '音乐服务暂时不可用');
    else { try { res.end(); } catch {} }
  }
});
server.headersTimeout = 20000;
server.requestTimeout = 30000;
server.listen(PORT, HOST, () => {
  try { fs.mkdirSync(SESSION_DIR, { recursive: true, mode: 0o700 }); } catch {}
  console.log(`[music] listening ${HOST}:${PORT} upstream=${UPSTREAM} auth=${TOKEN ? 'token' : 'public-read'}`);
});
