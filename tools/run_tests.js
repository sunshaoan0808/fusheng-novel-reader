#!/usr/bin/env node
/* 跑全部单测（零依赖）：等价于 for f in tests/test_*.js; do node "$f"; done
 * 任一失败则退出码 1。用法：npm test  或  node tools/run_tests.js [-v]
 * Runs every tests/test_*.js in its own node process; exits 1 if any fails. */
"use strict";
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const DIR = path.join(ROOT, "tests");
const VERBOSE = process.argv.includes("-v");

/* 剥注释，避免注释里出现 t( 字样被误当作断言调用。 */
function stripComments(src) {
  let out = "", i = 0, q = null;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (q) {
      out += c; i++;
      if (c === "\\") { out += src[i] || ""; i++; continue; }
      if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { q = c; out += c; i++; continue; }
    if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { i += 2; while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) { if (src[i] === "\n") out += "\n"; i++; } i += 2; continue; }
    out += c; i++;
  }
  return out;
}
/* 零断言假绿门禁：测试文件必须至少调用一次断言型函数。
 * 先去掉命名函数定义头，防止“只定义 t()、从不调用”也蒙混过关。 */
function hasAssertionCall(src) {
  let code = stripComments(src);
  code = code.replace(/\bfunction\s+[A-Za-z_$][\w$]*\s*\(/g, "function (");
  return /(?:^|[^\w$.])(?:t|T|ok|check|eq|expect|must|verify|assert(?:\s*\.\s*[A-Za-z_$][\w$]*)?)\s*\(/.test(code);
}

function main() {
  const files = fs.readdirSync(DIR).filter(f => /^test_.*\.js$/.test(f)).sort();
  const failed = [];
  const t0 = Date.now();
  for (const f of files) {
    const src = fs.readFileSync(path.join(DIR, f), "utf8");
    if (!hasAssertionCall(src)) {
      failed.push(f);
      console.log("FAIL " + f + " (no assertion call — 零断言测试不算通过)");
      continue;
    }
    const r = cp.spawnSync(process.execPath, [path.join(DIR, f)], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 });
    const ok = r.status === 0;
    if (!ok) {
      failed.push(f);
      console.log("FAIL " + f);
      process.stdout.write(((r.stdout || "") + (r.stderr || "")).split("\n").slice(-30).join("\n") + "\n");
    } else if (VERBOSE) console.log("ok   " + f);
  }
  console.log(`\n${files.length - failed.length}/${files.length} test files passed (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  process.exit(failed.length ? 1 : 0);
}

if (require.main === module) main();
module.exports = { hasAssertionCall };
