/* RP_LOREBOOK 有界递归扫描回归：链式命中、深度/条数上限、关闭零变化。 */
"use strict";
const path = require("path");
const fs = require("fs"), vm = require("vm");
let pass = 0, fail = 0;
const t = (n, ok, d) => { if(ok) pass++; else { fail++; console.log("FAIL:", n, d ? " :: " + d : ""); } };
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "www", "rp", "lorebook.js"), "utf8"), { filename: "lorebook.js" });
const L = globalThis.RP_LOREBOOK;
const entries = [
  { name: "A", keys: ["alpha"], content: "这里提到 beta", enabled: true },
  { name: "B", keys: ["beta"], content: "这里提到 gamma", enabled: true },
  { name: "C", keys: ["gamma"], content: "终点", enabled: true },
  { name: "D", keys: ["alpha"], content: "直接也命中", enabled: true },
  { name: "OFF", keys: ["beta"], content: "x", enabled: false }
];
const base = L.build(entries, "alpha", 2000, 1);
t("默认无递归仅直接命中", base.hits.length === 2 && !base.hits.some(h => h.title === "B"));
const rec = L.build(entries, "alpha", 2000, 1, null, { recursive: { enabled: true, maxDepth: 1, maxExtra: 4 } });
t("深度1带入B", rec.hits.some(h => h.title === "A") && rec.hits.some(h => h.title === "B") && !rec.hits.some(h => h.title === "C"));
t("禁用条目不参与递归", !rec.hits.some(h => h.title === "OFF"));
const rec2 = L.build(entries, "alpha", 2000, 1, null, { recursive: { enabled: true, maxDepth: 2, maxExtra: 4 } });
t("深度2带入C", rec2.hits.some(h => h.title === "C"));
const cap = L.build(entries, "alpha", 2000, 1, null, { recursive: { enabled: true, maxDepth: 2, maxExtra: 1 } });
t("maxExtra 限制额外条数", cap.hits.length === base.hits.length + 1);
t("关闭递归零变化", L.build(entries, "alpha", 2000, 1, null, { recursive: { enabled: false } }).hits.length === base.hits.length);
t("配置默认", L.loadRecursiveCfg().enabled === true && L.normalizeRecursiveCfg({maxDepth:99,maxExtra:99}).maxDepth === 4 && L.normalizeRecursiveCfg({maxDepth:99,maxExtra:99}).maxExtra === 12);
t("未知字段安全", L.normalizeRecursiveCfg(null).maxDepth === 2);
console.log(`lore_recursive: ${pass} pass, ${fail} fail`);
if(fail) process.exit(1);
