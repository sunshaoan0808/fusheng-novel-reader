#!/usr/bin/env node
/* 生成/刷新 docs/assistant-tools.md 的「工具清单」自动区（BEGIN AUTO … END AUTO）。
 * 手写说明区不受影响。用法：node tools/gen_tool_docs.js [--check]
 *   --check  只比对不写，清单过期则非零退出（tests/test_toolreg.js 调用）。 */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const DOC = path.join(ROOT, "docs/assistant-tools.md");
const E = require(path.join(ROOT, "tests/lib_toolenv.js"))();
const REG = E.REG;

function esc(s){ return String(s == null ? "" : s).replace(/\|/g, "\\|").replace(/\n+/g, " "); }
const PERM = {read: "只读", write: "写", danger: "危险"};
const CONFIRM = {none: "无需确认", confirm: "改动单一次确认", double: "改动单二次确认"};

function autoBlock(){
  const rows = REG.table();
  const cats = {};
  rows.forEach(r => { (cats[r.catName] = cats[r.catName] || []).push(r); });
  const L = [];
  Object.keys(cats).forEach(cat => {
    L.push("### " + cat + "（" + cats[cat].length + "）\n");
    L.push("| 工具 | 参数 | 权限 | 确认策略 | 说明 |");
    L.push("|---|---|---|---|---|");
    cats[cat].forEach(r => {
      L.push("| `" + r.id + "` | `" + esc(r.args) + "` | " + (PERM[r.perm] || r.perm) + " | " + (CONFIRM[r.confirm] || r.confirm) + " | " + esc(r.desc) + " |");
    });
    L.push("");
  });
  const n = rows.length, nd = rows.filter(r => r.perm === "danger").length, nw = rows.filter(r => r.perm === "write").length;
  L.unshift("<!-- BEGIN AUTO -->\n", "自动生成（`node tools/gen_tool_docs.js`），勿手改。共 **" + n + "** 个工具：只读 " + (n - nd - nw) + " · 写 " + nw + " · 危险 " + nd + "。\n", "\n");
  L.push("<!-- END AUTO -->");
  return L.join("\n");
}

const block = autoBlock();
if(!fs.existsSync(DOC)){
  console.error("缺少 " + DOC + "：先手写说明区（含 AUTO 标记）再生成");
  process.exit(1);
}
const cur = fs.readFileSync(DOC, "utf8");
const re = /<!-- BEGIN AUTO -->[\s\S]*<!-- END AUTO -->/;
if(!re.test(cur)){ console.error(DOC + " 缺少 AUTO 标记"); process.exit(1); }
const next = cur.replace(re, block);
if(process.argv.includes("--check")){
  if(next !== cur){ console.error("docs/assistant-tools.md 工具清单已过期，运行 node tools/gen_tool_docs.js"); process.exit(1); }
  console.log("docs/assistant-tools.md 清单与注册表一致（" + REG.table().length + " 个工具）");
  process.exit(0);
}
fs.writeFileSync(DOC, next);
console.log("已刷新 docs/assistant-tools.md（" + REG.table().length + " 个工具）");
