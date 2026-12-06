// 厂家指派空模型 + 密钥回显回归（2026-12-06 真机实报两条）：
// ①用途分配切换厂家时旧实现存空模型，下拉却显示第一个模型（显示与存储不符），
//   蒸馏解析出空模型报误导性的「未指定蒸馏模型, 请到设置页填写」；
//   修：切换即默认该厂家第一个模型；存量空模型指派报错须点名厂家与补法。
// ②蒸馏页配置区曾回显 Key 首4+尾4 字符（短 Key 等于明文）；修：只显示「已配置」。
const fs = require('fs');
const vm = require('vm');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; } else { fail++; console.log('FAIL:', m); } }

const store = {
  nd_llm_providers_v1: JSON.stringify([
    { id: 'p1', name: 'Go厂家', base: 'https://opencode.ai/zen/go/v1', key: 'sk-abcdefgh', models: ['deepseek-v4.1-flash', 'glm-5.3'] },
  ]),
  nd_llm_roles_v1: JSON.stringify({}),
};
const elems = { lr_p_distill: { value: 'p1' } };
const sandbox = {
  console, setTimeout, clearTimeout, Promise, JSON, Math, Date,
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
  document: { getElementById: (id) => elems[id] || null },
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync('www/rp/apihdr.js', 'utf8'), sandbox);
vm.runInContext(fs.readFileSync('www/rp/llm_roles.js', 'utf8'), sandbox);
vm.runInContext(fs.readFileSync('www/rp/distill_llm.js', 'utf8'), sandbox);

(async () => {
  // ① 切换厂家 → 默认第一个模型
  sandbox.LLM_ROLES_UI.roleProvider('distill');
  const roles = sandbox.LLM_ROLES.getRoles();
  ok(roles.distill && roles.distill.model === 'deepseek-v4.1-flash', '切换厂家默认选中第一个模型');
  const rd = sandbox.LLM_ROLES.resolve('distill');
  ok(rd && rd.model === 'deepseek-v4.1-flash', 'resolve(distill) 模型非空');

  // ② 存量空模型指派 → 蒸馏报错点名厂家与补法
  sandbox.LLM_ROLES.setRole('distill', 'p1', '');
  let msg = '';
  try { await sandbox.DISTILL_LLM.chat([{ role: 'user', content: 'x' }], {}); }
  catch (e) { msg = e.message; }
  ok(/Go厂家/.test(msg) && /还没选模型/.test(msg) && /用途分配/.test(msg), '空模型报错点名厂家与补法: ' + msg);

  // ③ 全仓不得再有回显 Key 片段的代码
  const bad = [];
  (function walk(d) {
    for (const f of fs.readdirSync(d)) {
      const p = d + '/' + f;
      if (fs.statSync(p).isDirectory()) { if (f !== 'data') walk(p); continue; }
      if (f.endsWith('.js') && /\.key\.slice\(/.test(fs.readFileSync(p, 'utf8'))) bad.push(p);
    }
  })('www');
  ok(bad.length === 0, '无 .key.slice( 回显: ' + bad.join(','));

  console.log(`roles_model_default: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL: 异常', e); process.exit(1); });
