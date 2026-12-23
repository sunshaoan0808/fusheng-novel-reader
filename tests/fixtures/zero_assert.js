/* 元测试夹具：没有任何断言调用、直接 exit(0) 的“假绿”测试文件。
 * tools/run_tests.js 的零断言门禁必须判定它不合格。 */
"use strict";
const value = 1;
console.log("looks green:", value);
process.exit(0);
