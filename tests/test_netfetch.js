// 原生网络通道回归（2026-12-06）：Go 地址 + 原生桥可用时 __apiFetch 走桥，
// 响应按 fetch 语义回灌（status/ok/json/text/blob/body.getReader 流式）；
// 任意 http(s) 地址 + 桥可用时走原生桥（绕开 WebView CORS）；大请求体回落 fetch。
const fs = require('fs');
const vm = require('vm');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; } else { fail++; console.log('FAIL:', m); } }

const store = {};
let bridgeCalls = [];
let fetchCalls = [];
const sandbox = {
  console, setTimeout, clearTimeout, Promise, TextDecoder, TextEncoder, Blob, atob, Uint8Array,
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
  fetch: (url, opts) => { fetchCalls.push(url); return Promise.resolve({ ok: true, status: 200, _via: 'fetch' }); },
  Android: {
    ndFetch: (id, method, url, headersJson, body) => {
      bridgeCalls.push({ id, method, url, headers: JSON.parse(headersJson), body });
      // 模拟原生：分两片回灌一个 SSE 风格的正文
      const w = sandbox.window;
      setTimeout(() => w.__ndFetchHead(id, 200), 1);
      setTimeout(() => w.__ndFetchChunk(id, Buffer.from('{"data":[{"id":"m1"},').toString('base64')), 2);
      setTimeout(() => w.__ndFetchChunk(id, Buffer.from('{"id":"m2"}]}').toString('base64')), 3);
      setTimeout(() => w.__ndFetchDone(id), 4);
    },
    ndFetchAbort: () => {},
  },
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync('www/rp/apihdr.js', 'utf8'), sandbox);
vm.runInContext(fs.readFileSync('www/rp/netfetch.js', 'utf8'), sandbox);

(async () => {
  const GO = 'https://opencode.ai/zen/go/v1/models';
  // 1) Go + 桥：缓冲式 json()
  const r = await sandbox.__apiFetch(GO, { headers: { Authorization: 'Bearer k', 'x-opencode-session': 'ses_x' } });
  ok(r.ok && r.status === 200, '桥响应 ok/status');
  const d = await r.json();
  ok(d.data && d.data.length === 2 && d.data[1].id === 'm2', 'json() 跨片拼装正确');
  ok(bridgeCalls.length === 1 && bridgeCalls[0].headers['x-opencode-session'] === 'ses_x', '请求头透传给桥');

  // 2) Go + 桥：流式 reader
  bridgeCalls = [];
  const r2 = await sandbox.__apiFetch(GO, {});
  const reader = r2.body.getReader();
  let bytes = [];
  for (;;) { const rd = await reader.read(); if (rd.done) break; bytes.push(...rd.value); }
  ok(Buffer.from(bytes).toString().includes('"m2"'), 'reader 流式读全');

  // 3) 非 Go：也走原生桥（第三方 API 不再被 WebView CORS 卡成 Failed to fetch）
  bridgeCalls = [];
  const r3 = await sandbox.__apiFetch('https://zen.claw.ssan.me/v1/models', {});
  ok(bridgeCalls.length === 1 && bridgeCalls[0].url === 'https://zen.claw.ssan.me/v1/models', '非 Go 地址走原生桥');
  ok((await r3.json()).data && (await r3.json()).data.length === 2, '非 Go 桥响应可解析');

  // 4) Go 但请求体过大：回落 fetch
  fetchCalls = [];
  await sandbox.__apiFetch('https://opencode.ai/zen/go/v1/chat/completions', { method: 'POST', body: 'x'.repeat(900001) });
  ok(fetchCalls.length === 1, '大请求体回落 fetch');

  // 5) 原生报错：json() 应抛错而不是挂死
  sandbox.Android.ndFetch = (id) => { setTimeout(() => sandbox.window.__ndFetchError(id, '连接重置'), 1); };
  let threw = false;
  try {
    const r5 = await sandbox.__apiFetch(GO, {});
    await r5.text();
  } catch (e) { threw = /连接重置/.test(e.message); }
  ok(threw, '原生错误透传为拒绝');

  console.log(`netfetch: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL: 异常', e); process.exit(1); });
