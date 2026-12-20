// P0 回归（2026-12-20）：仓库/产物内不得硬编码 API Key；试跑种子不得写任何 API 配置。
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; } else { fail++; console.log('FAIL:', m); } }

// 1) 源码与生成物里不得出现真实形态的 Key（排除测试固定数据与内置数据目录）
(function(){
  const skipDirs = new Set(['data', 'assets', 'bg', 'fonts', 'proto']);
  const bad = [];
  const re = /sk-[A-Za-z0-9_-]{20,}/g;
  (function walk(dir){
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) {
        if (dir === 'www' && skipDirs.has(name)) continue;
        walk(p);
      } else if (name.endsWith('.js')) {
        const s = fs.readFileSync(p, 'utf8');
        const m = s.match(re);
        if (m) bad.push(p + ' -> ' + m[0].slice(0, 10) + '...');
      }
    }
  })('www');
  ok(bad.length === 0, 'www 源码/生成物不得含硬编码 API Key：' + bad.join(' ; '));
})();

// 2) apihdr.js 不再含共享端点/Key 字样
(function(){
  const src = fs.readFileSync('www/rp/apihdr.js', 'utf8');
  ok(!/sk-hermes|magpie\.claw\.ssan\.me/.test(src), 'apihdr.js 不应再含试跑共享端点/Key');
  ok(!/nd_api_cfg_v1"\s*,/.test(src), 'apihdr.js 不应写 nd_api_cfg_v1');
})();

function runApihdr(store){
  const sandbox = {
    window: {},
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync('www/rp/apihdr.js', 'utf8'), sandbox);
  return sandbox;
}

// 3) 已有用户：升级/启动时 API 配置、角色路由、LLM 模式都不被种子改写
(function(){
  const userCfg = JSON.stringify({ base: 'https://my-own-api.example/v1', model: 'my-model', key: 'sk-user', keyBase: 'https://my-own-api.example/v1' });
  const userRoles = JSON.stringify({ chat: 'role-1' });
  const userMode = JSON.stringify({ mode: 'v2', by: 'user', at: 1 });
  const store = { nd_api_cfg_v1: userCfg, nd_llm_roles_v1: userRoles, nd_llm_v2_mode: userMode };
  runApihdr(store);
  ok(store.nd_api_cfg_v1 === userCfg, '种子不得改写已有 nd_api_cfg_v1');
  ok(store.nd_llm_roles_v1 === userRoles, '种子不得改写已有 nd_llm_roles_v1');
  ok(store.nd_llm_v2_mode === userMode, '种子不得改写已有 nd_llm_v2_mode');
  ok(store.nd_seed_smart_v1 === '1', '种子执行后打标记');
})();

// 4) 全新安装：种子只带预设 + 聊天示例，不凭空创建 API 配置；重复启动幂等
(function(){
  const store = {};
  runApihdr(store);
  ok(!('nd_api_cfg_v1' in store), '全新安装不应被写入 API 配置/Key');
  ok(!('nd_llm_roles_v1' in store), '全新安装不应被写入角色路由');
  ok(!('nd_llm_v2_mode' in store), '全新安装不应被写入 LLM 模式');
  const presets = JSON.parse(store.nd_stpresets || '[]');
  ok(presets.some(x => x && x.id === 'st_seed_minicat_1122'), '保留米尼猫预设种子');
  const rc = JSON.parse(store.nd_rp_cfg_v1 || '{}');
  ok(rc.stPreset === 'st_seed_minicat_1122', '保留预设选用');
  const chat = JSON.parse(store['nd_chat_distill_pkg_mxvli5hy_nbdh_沈清鸢'] || '[]');
  ok(Array.isArray(chat) && chat.length > 0, '保留试跑聊天记录种子');
  const snap = JSON.stringify(store);
  runApihdr(store);
  ok(JSON.stringify(store) === snap, '标记存在时重复启动不再改写');
})();

// 5) 生成物 startup.js 与源同修：老 Key 字样不得残留
(function(){
  const bundle = fs.readFileSync('www/startup.js', 'utf8');
  ok(!/sk-hermes|magpie\.claw\.ssan\.me/.test(bundle), 'startup.js 不应残留试跑共享 Key/端点');
})();

console.log(`apihdr_seed_safe: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
