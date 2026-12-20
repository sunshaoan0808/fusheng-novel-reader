/* 蒸馏进度行定时重绘回归 (2026-12-20):
 * 进度行 [调用 N 次 · 耗时 Ns] 在飞期间不能冻结，运行中每秒重算 stats+耗时，
 * 结束/暂停/中止清定时器；多 run 只刷可见的；切页不泄漏 interval。 */
const fs = require("fs");
const vm = require("vm");
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log("  FAIL", m)); };

// TODO: 行为用例施工中
console.log(`test_distill_prog_timer: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
