#!/usr/bin/env node
/* tsc --noEmit 基线棘轮（ratchet）：零侵入静态检查的 CI 入口。
 *
 * 为什么是棘轮而不是"零错误"：www/ 有 20+ 万行没写过类型的经典脚本，首次开启 checkJs 有七百多条
 * 诊断，一次性清零不现实也不该在本次做。棘轮保证：
 *   - 不许新增：任何"基线里没有 / 数量超过基线"的诊断 → 退出码 1，并列出位置；
 *   - 只减不增：修掉错误后提示 `npm run typecheck:update` 刷新基线（退出码仍为 0，不拦合并）。
 * 键 = 文件 + 错误码 + 消息（不含行号：行号会随任何改动漂移，拿行号做键会让基线天天失效）。
 * 代价：同一文件里修掉 N 条又新增 N 条"同消息"的错误不会被拦——这是已知的取舍，写在报告里。
 *
 * 用法：
 *   npm run typecheck            # CI / 提交前：生成器 → tsc → 比基线
 *   npm run typecheck -- --update # 修掉错误后刷新基线（只能变少；变多会拒绝并提示先修）
 *   node tools/typecheck.js --list [文件名片段]  # 打印当前全部诊断（可按文件过滤），排查用
 * 依赖：devDependency typescript（仅开发期；运行时零依赖不变）。 */
"use strict";
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "..");
const BASELINE = path.join(__dirname, "typecheck.baseline.json");
const args = process.argv.slice(2);
const UPDATE = args.includes("--update");
const LIST = args.includes("--list");
const listFilter = LIST ? args[args.indexOf("--list") + 1] : null;

function rel(f) { return path.relative(ROOT, f).replace(/\\/g, "/"); }

/* 1) 先跑生成器：全局声明随源码变，陈旧的生成物会制造假的新增/消失 */
const gen = cp.spawnSync(process.execPath, [path.join(__dirname, "gen_tsc_globals.js")], { cwd: ROOT, encoding: "utf8" });
process.stdout.write(gen.stdout || "");
process.stderr.write(gen.stderr || "");
if (gen.status !== 0) { console.error("[typecheck] 生成器失败，中止（不比对基线）"); process.exit(gen.status || 1); }

/* 2) tsc --noEmit（与命令行 tsc -p tsconfig.json --noEmit 完全同源的诊断） */
const cfgPath = path.join(ROOT, "tsconfig.json");
const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile);
if (cfg.error) { console.error(ts.flattenDiagnosticMessageText(cfg.error.messageText, "\n")); process.exit(2); }
const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, ROOT);
const program = ts.createProgram({ rootNames: parsed.fileNames, options: { ...parsed.options, noEmit: true } });
const diags = ts.getPreEmitDiagnostics(program).filter((d) => d.category === ts.DiagnosticCategory.Error);

/* 3) 归并成 key → {count, first} */
const cur = new Map();
for (const d of diags) {
  const file = d.file ? rel(d.file.fileName) : "<global>";
  const msg = ts.flattenDiagnosticMessageText(d.messageText, " ").replace(/\s+/g, " ").trim();
  const key = `${file}|TS${d.code}|${msg}`;
  let pos = "";
  if (d.file) { const lc = d.file.getLineAndCharacterOfPosition(d.start || 0); pos = `${file}(${lc.line + 1},${lc.character + 1})`; }
  const e = cur.get(key) || { count: 0, first: pos, code: "TS" + d.code, msg, file };
  e.count++;
  cur.set(key, e);
}
const total = [...cur.values()].reduce((s, e) => s + e.count, 0);

if (LIST) {
  const rows = [...cur.entries()].filter(([, e]) => !listFilter || e.file.includes(listFilter))
    .sort((a, b) => a[1].file.localeCompare(b[1].file) || a[1].first.localeCompare(b[1].first, undefined, { numeric: true }));
  for (const [, e] of rows) console.log(`${e.first}  ${e.code}  ${e.msg}${e.count > 1 ? `  ×${e.count}` : ""}`);
  console.log(`\n共 ${total} 条诊断 / ${cur.size} 种`);
  process.exit(0);
}

/* 4) 比基线 */
let base = null;
if (fs.existsSync(BASELINE)) {
  try { base = JSON.parse(fs.readFileSync(BASELINE, "utf8")); } catch (e) { console.error("[typecheck] 基线 JSON 损坏：" + e.message); process.exit(2); }
}
if (UPDATE) {
  if (base && base.entries) {
    const grown = [...cur.keys()].filter((k) => !base.entries[k] || cur.get(k).count > base.entries[k]);
    const grew = grown.reduce((s, k) => s + cur.get(k).count - (base.entries[k] || 0), 0);
    if (grew > 0) {
      console.error(`[typecheck] 拒绝刷新：当前比基线多 ${grew} 条（基线只能变少）。先修掉新增错误再 --update：`);
      grown.slice(0, 20).forEach((k) => console.error("  + " + cur.get(k).first + "  " + cur.get(k).msg));
      process.exit(1);
    }
  }
  const entries = {};
  for (const [k, e] of [...cur.entries()].sort()) entries[k] = e.count;
  fs.writeFileSync(BASELINE, JSON.stringify({ note: "由 `npm run typecheck -- --update` 生成；键=文件|错误码|消息（不含行号）。只能变少，CI 拒绝新增。", total, entries }, null, 2) + "\n");
  console.log(`[typecheck] 基线已更新：${total} 条 / ${cur.size} 种 → ${path.relative(ROOT, BASELINE)}`);
  process.exit(0);
}
if (!base || !base.entries) {
  console.error(`[typecheck] 缺少基线 ${path.relative(ROOT, BASELINE)}。首次请运行：npm run typecheck -- --update`);
  process.exit(2);
}

const added = [], fixed = [];
for (const [k, e] of cur) {
  const b = base.entries[k] || 0;
  if (e.count > b) added.push({ ...e, delta: e.count - b });
}
for (const [k, b] of Object.entries(base.entries)) {
  const c = cur.get(k) ? cur.get(k).count : 0;
  if (c < b) fixed.push({ key: k, delta: b - c });
}
const byFile = new Map();
for (const e of added) byFile.set(e.file, (byFile.get(e.file) || 0) + e.delta);

console.log(`[typecheck] 当前 ${total} 条诊断（基线 ${base.total} 条）：新增 ${added.reduce((s, e) => s + e.delta, 0)}，修掉 ${fixed.reduce((s, e) => s + e.delta, 0)}`);
if (added.length) {
  console.error("\n新增诊断（必须修掉，或确认是误报后在源码加 JSDoc 收窄类型）：");
  for (const e of added.sort((a, b) => a.file.localeCompare(b.file) || a.first.localeCompare(b.first, undefined, { numeric: true }))) {
    console.error(`  ${e.first}  ${e.code}: ${e.msg}${e.delta > 1 ? `  (+${e.delta})` : ""}`);
  }
  console.error("\n按文件：" + [...byFile.entries()].sort((a, b) => b[1] - a[1]).map(([f, n]) => `${f} +${n}`).join(", "));
  console.error("提示：不要用 @ts-ignore 压；用 @type/@param/@returns 把类型说清。");
  process.exit(1);
}
if (fixed.length) {
  console.log(`修掉了 ${fixed.length} 种诊断 👍  运行 \`npm run typecheck -- --update\` 收紧基线。`);
}
process.exit(0);
