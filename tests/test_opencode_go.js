// OpenCode Go 端点适配回归（2026-12-06 真机实报）：
// zen/go 网关强制 x-opencode-session 头，缺失时 POST 回 400 MissingSessionID，
// 而 GET /models 不要求——设置页测试连接表现为「(1)Key 有效 -> (2)Failed to fetch」。
// apihdr.js 认出 Go 地址后自动带头（会话 id 本地生成、稳定复用），其余端点不加。
const fs = require('fs');
const vm = require('vm');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; } else { fail++; console.log('FAIL:', m); } }

// 功能：带 window/localStorage 桩加载 apihdr.js
const store = {};
const sandbox = {
  window: {},
  localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
  },
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync('www/rp/apihdr.js', 'utf8'), sandbox);
const hdr = sandbox.window.__apiHdr;
ok(typeof hdr === 'function', '__apiHdr 已定义');
const go = hdr('https://opencode.ai/zen/go/v1');
ok(go && /^ses_/.test(go['x-opencode-session'] || ''), 'Go 地址应带 x-opencode-session 头');
const go2 = hdr('https://opencode.ai/zen/go/v1');
ok(go2['x-opencode-session'] === go['x-opencode-session'], '会话 id 应稳定复用（两次一致）');
ok(Object.keys(hdr('https://zen.claw.ssan.me/v1')).length === 0, 'zen 端点不加头');
ok(Object.keys(hdr('https://opencode.ai/zen/v1')).length === 0, 'OpenCode 非 Go（zen 按量）端点不加头');
ok(Object.keys(hdr('https://api.openai.com/v1')).length === 0, '普通端点不加头');
ok(sandbox.window.__isGoEndpoint('https://opencode.ai/zen/go/v1'), '__isGoEndpoint 判定 Go');
ok(!sandbox.window.__isGoEndpoint('https://opencode.ai/zen/gox/v1'), 'gox 之类近似地址不得误判');

// 接线：全部 API 请求点都合并了 __apiHdr，且 apihdr.js 在 llm_roles/chat 之前加载
const sites = {
  'www/rp/chat.js': 5, 'www/rp/llm_roles.js': 1,
  'www/rp/distill_llm.js': 1, 'www/rp/soul_config.js': 1,
};
for (const [f, n] of Object.entries(sites)) {
  const src = fs.readFileSync(f, 'utf8');
  const calls = (src.match(/__hdr\(/g) || []).length - 1; // 减去 __hdr 定义本身
  ok(calls >= n, f + ' 应至少 ' + n + ' 处合并 __hdr，实际 ' + calls);
  ok(/window\.__apiHdr/.test(src), f + ' 的 __hdr 应委托 window.__apiHdr 并带缺失守卫');
}
ok(/__apiHdrSafe\(cfg\.base\)/.test(fs.readFileSync('www/app.js', 'utf8')),
  'app.js _api 应经 __apiHdrSafe 合并头');
const html = fs.readFileSync('www/index.html', 'utf8');
ok(html.indexOf('rp/apihdr.js') > -1 && html.indexOf('rp/apihdr.js') < html.indexOf('rp/llm_roles.js'),
  'index.html 应在 llm_roles.js 之前加载 apihdr.js');
console.log(`opencode_go: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
