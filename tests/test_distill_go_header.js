// 蒸馏 LLM 的 Go 会话头回归（2026-12-06 真机实报）：distill_llm 的配置字段
// 是 baseUrl，但请求头合并误传 c.base（undefined）→ __apiHdr 判不出 Go 端点
// → 请求经原生通道发出却没带 x-opencode-session，被网关回 400
// MissingSessionID，角色发现第二遍「LLM 确认」降级为规则结果。
const fs = require('fs');
const vm = require('vm');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; } else { fail++; console.log('FAIL:', m); } }

const store = {
  nd_distill_llm: JSON.stringify({ baseUrl: 'https://opencode.ai/zen/go/v1', key: 'sk-x', model: 'deepseek-v4.1-flash' }),
};
let captured = null;
const sandbox = {
  console, setTimeout, clearTimeout, Promise, JSON, Math, Date,
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
};
sandbox.window = sandbox;
sandbox.__apiFetch = (url, opts) => {
  captured = { url, headers: opts.headers };
  return Promise.resolve({
    ok: true, status: 200,
    json: () => Promise.resolve({ choices: [{ message: { content: '确认结果' }, finish_reason: 'stop' }] }),
    text: () => Promise.resolve(''),
  });
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync('www/rp/apihdr.js', 'utf8'), sandbox);
vm.runInContext(fs.readFileSync('www/rp/distill_llm.js', 'utf8'), sandbox);

(async () => {
  const out = await sandbox.DISTILL_LLM.chat([{ role: 'user', content: '确认这些角色' }], {});
  ok(out.content === '确认结果', '蒸馏调用返回正文');
  ok(captured && captured.url === 'https://opencode.ai/zen/go/v1/chat/completions', '请求 URL 为 Go 端点');
  ok(captured && !!captured.headers['x-opencode-session'], '请求头带 x-opencode-session（baseUrl 判定）');
  console.log(`distill_go_header: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL: 异常', e); process.exit(1); });
