#!/usr/bin/env node
/* B7 静默写点普查（只读，供报告披露"覆盖数/总数"）。
 * 口径：扫 www 下全部 .js 的 localStorage.setItem 调用点；"静默"= 就近 catch 里既没有
 * RP_WARN / rpToast / uiMessage / alert，也没有重抛（用户永远看不到失败）。
 * 2026-12-13 施工前：207 处写点 / 186 处静默。
 * 覆盖方式不是逐处改业务代码，而是 rp/warn.js 给 Storage.prototype.setItem 套全局守卫
 * （见 warn.js installGuard）：所有 localStorage 直写失败都会走统一的 toast + 状态位，
 * 因此运行时覆盖 = 全部写点；另有显式 RP_WARN.saveFail 接入点单独计数。
 * 用法：node tools/rp_warn_census.js [--json] */
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "..");
const WWW = path.join(ROOT, "www");

function walk(d, out) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    const st = fs.statSync(p);
    if (st.isDirectory()) { if (f !== "node_modules") walk(p, out); }
    else if (f.endsWith(".js")) out.push(p);
  }
  return out;
}
const files = walk(WWW, []);
let total = 0, silent = 0, explicit = 0;
const byFile = {};
const explicitFiles = {};
for (const f of files) {
  const s = fs.readFileSync(f, "utf8");
  const rel = path.relative(ROOT, f).replace(/^www\//, "");
  const m = s.match(/RP_WARN\s*\.\s*saveFail/g);
  if (m) { explicit += m.length; explicitFiles[rel] = m.length; }
  const re = /localStorage\.setItem\s*\(/g;
  let hit;
  while ((hit = re.exec(s))) {
    total++;
    const seg = s.slice(hit.index, hit.index + 900);
    const em = seg.match(/catch\s*\(\s*\w*\s*\)\s*\{([\s\S]{0,200}?)\}/);
    const body = em ? em[1] : "";
    const visible = /RP_WARN|rpToast|uiMessage|alert\s*\(/.test(body) || /throw\b/.test(body);
    if (!visible) { silent++; byFile[rel] = (byFile[rel] || 0) + 1; }
  }
}
const guard = /installGuard/.test(fs.readFileSync(path.join(WWW, "rp", "warn.js"), "utf8"));
const out = {
  env: "static grep of www/**/*.js",
  setItemTotal: total, silentBefore: silent, explicitRpWarn: explicit,
  guardInstalledInWarnJs: guard,
  runtimeCoverage: guard ? "全部 localStorage 直写（Storage.prototype 守卫）" : "仅显式接入点",
  silentTop: Object.keys(byFile).sort((a, b) => byFile[b] - byFile[a]).slice(0, 10)
    .map(k => [k, byFile[k]]),
  explicitFiles
};
if (process.argv.includes("--json")) console.log(JSON.stringify(out, null, 2));
else {
  console.log("== B7 写入失败可见性普查 ==");
  console.log(`  写点总数 ${out.setItemTotal}，静默（catch 无用户提示）${out.silentBefore}`);
  console.log(`  显式 RP_WARN.saveFail 接入 ${out.explicitRpWarn} 处（${Object.keys(explicitFiles).length} 文件）`);
  console.log(`  全局守卫: rp/warn.js ${guard ? "已装 Storage.prototype.setItem" : "未装"}`);
  console.log(`  覆盖: ${out.runtimeCoverage}`);
  console.log("  静默写点 top: " + out.silentTop.map(([k, n]) => `${k}(${n})`).join(", "));
}
