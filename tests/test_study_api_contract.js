/* study 拆分契约：ND_STUDY 导出键集合冻结（基线 main 850d9d2，281 键）。
 * 拆分只许内部搬代码/薄委托，不得漏导出、改名或意外新增公开键。 */
"use strict";
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { loadStudyFiles } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
  setInterval: () => 0, clearInterval(){} };
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
loadStudyFiles(ctx, WWW);
const E = vm.runInContext("ND_STUDY", ctx);
const baseline = JSON.parse(fs.readFileSync(__dirname + "/study_api_keys.json", "utf8"));
const actual = Object.keys(E).sort();
const missing = baseline.filter(k => actual.indexOf(k) === -1);
const added = actual.filter(k => baseline.indexOf(k) === -1);
assert.deepEqual(missing, [], "导出键丢失: " + missing.join(", "));
assert.deepEqual(added, [], "导出键意外新增: " + added.join(", "));
assert.equal(actual.length, baseline.length, "导出键数量一致");
for (const k of baseline) assert(E[k] !== undefined, "导出键为空/未定义: " + k);
console.log("study_api_contract: pass (" + actual.length + " keys)");
