// 蒸馏失败原因可见性回归（2026-12-06 用户实报「失败率高，为什么不显示原因」）：
// 此前抽取失败在进度里静默 continue、完成提示不提、解析失败一律塌成
// 「抽取输出解析失败」五个字，原因只躺在蒸馏审计页的拒收列表里。
// 修：解析分三类诊断（空正文/无数组/JSON 不完整）、失败块走进度播报、
// 完成提示与包页横幅按原因聚合播报。
const fs = require('fs');
const vm = require('vm');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; } else { fail++; console.log('FAIL:', m); } }

const sb = { console, JSON, Object, Array, String, Math, Number, RegExp, Set, Map, Promise,
  setTimeout, clearTimeout, parseInt, parseFloat, isNaN };
sb.window = sb; sb.globalThis = sb;
const ctx = vm.createContext(sb);
vm.runInContext(fs.readFileSync('www/rp/distill_ledger.js', 'utf8'), ctx);
const L = sb.DISTILL_LEDGER;
ok(!!L && typeof L._parseFactArrayDiag === 'function', '账本模块导出诊断解析');

const d1 = L._parseFactArrayDiag('');
ok(d1.arr === null && /空正文/.test(d1.why), '空回复诊断为空正文');
const d2 = L._parseFactArrayDiag('我先想想，这一段里说话的人应该是……（长篇推理，没有结论）');
ok(d2.arr === null && /没有 JSON 数组/.test(d2.why) && /字/.test(d2.why), '无数组诊断带回复长度');
const d3 = L._parseFactArrayDiag('[{"char":"甲","type":"事件","statement":"半句话没写完就断了');
ok(d3.arr === null && /不完整/.test(d3.why), '截断 JSON 诊断为不完整');
const d4 = L._parseFactArrayDiag('```json\n[{"a":1}]\n```');
ok(Array.isArray(d4.arr) && d4.arr.length === 1, '正常 JSON 照常解析');
const d5 = L._parseFactArrayDiag('[{"a":1},{"b":2');
ok(Array.isArray(d5.arr) && d5.arr.length === 1, '截断仍可抢救已闭合元素');
const good = L._parseFactArray('[{"a":1}]');
ok(Array.isArray(good) && good.length === 1, 'parseFactArray 旧签名行为不变');

// extractFailSummary 行为（从 distill_ui 抽函数体直测）
const ui = fs.readFileSync('www/rp/distill_ui.js', 'utf8');
function fnBody(name) {
  const i = ui.indexOf('function ' + name + '(');
  const j = ui.indexOf('\nfunction ', i + 10);
  return ui.slice(i, j < 0 ? undefined : j);
}
const sb2 = { console };
vm.runInContext(fnBody('extractFailSummary'), vm.createContext(sb2));
const sum = sb2.extractFailSummary({ stats: { skippedChunks: 4 }, rejected: [
  { kind: 'extract_failed', reason: 'HTTP 429 请求过于频繁' },
  { kind: 'extract_failed', reason: 'HTTP 429 请求过于频繁' },
  { kind: 'extract_failed', reason: '抽取解析失败: 模型返回空正文' },
  { kind: 'guard_dup', reason: '重复' },
]});
ok(!!sum && sum.skipped === 4, '汇总取跳块数');
ok(sum.reasons.length === 2 && /429.*×2/.test(sum.reasons[0]), '原因按频次聚合排序');
ok(sb2.extractFailSummary({ stats: {}, rejected: [] }) === null, '无失败返回 null');
ok(sb2.extractFailSummary(null) === null, '无审计返回 null');

// 静态接线
const led = fs.readFileSync('www/rp/distill_ledger.js', 'utf8');
ok(/onProgress\(done \+ 1, total, "账本跳过 /.test(led), '失败块走进度播报不再静默');
ok(/抽取解析失败: /.test(led), 'extractFacts 抛具体诊断');
ok(/_efs \? "完成! 剧本包已生成 \(⚠️ /.test(ui), '完成提示带失败汇总');
ok(/上次蒸馏有 /.test(fnBody('openPackage')), '包页有失败横幅');

console.log(`distill_fail_reasons: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
