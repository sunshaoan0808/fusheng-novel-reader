/* 收尾轮回归 (2026-12-12): Q2/Q4 表外漏网的用户可见文案清除断言。
 * 静态扫描 www/ 下所有 .js（排除 www/data/ 小说数据与生成产物），
 * 断言旧提示变体不再出现在任何非注释代码行：
 *   先去设置 / 先去「我的 / 配好 API / 配好大模型 / chat 用途 / 厂家 / 指派
 * 「大模型接口」不在扫描模式里：设置页分区标题「大模型接口 · RP 聊天用」
 * 被 tests/test_storage.js 断言锁定（既有测试不可改），标题暂留、已在收尾报告披露。
 * 注释豁免口径：整行注释（trim 后以 // 、 /* 、 * 开头）豁免；
 * 行内尾注释不豁免（当前仓库用户可见文案均不在尾注释里，实测全绿）。
 * 旧代码下必红：任一变体命中即 assert 失败（本文件随任一漏网回潮而失败）。
 * 零依赖，Node 直接跑。 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const ROOT = path.resolve(__dirname, "..");
const WWW = path.join(ROOT, "www");
const VARIANTS = /先去设置|先去「我的|配好 API|配好大模型|chat 用途|厂家|指派/;

function listJs(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "data") out.push(...listJs(p)); }
    else if (e.name.endsWith(".js")) out.push(p);
  }
  return out;
}

const offenders = [];
for (const f of listJs(WWW)) {
  const lines = fs.readFileSync(f, "utf8").split("\n");
  lines.forEach((line, i) => {
    const s = line.trim();
    if (s.startsWith("//") || s.startsWith("/*") || s.startsWith("*")) return; /* 整行注释豁免 */
    if (VARIANTS.test(line)) offenders.push(path.relative(ROOT, f) + ":" + (i + 1) + "  " + s.slice(0, 80));
  });
}
assert.deepStrictEqual(offenders, [], "www/ 用户可见文案残留旧变体（厂家/指派/chat 用途/先去设置 等）:\n" + offenders.join("\n"));

/* toast 类站点必须走 llmNeedCfg（带去设置跳转），不许再手写 rpToast 旧文案 */
for (const [f, minCount] of [
  ["www/js/app_prefs.js", 1], ["www/js/app_chat_settings.js", 1], ["www/js/app_msgmenu.js", 1],
  ["www/js/app_plotline.js", 3], ["www/js/app_shelf.js", 1], ["www/js/app_rundata.js", 1],
]) {
  const src = fs.readFileSync(path.join(ROOT, f), "utf8");
  assert.ok(src.includes("llmNeedCfg("), f + " 应调用 llmNeedCfg");
  assert.ok((src.match(/llmNeedCfg\(/g) || []).length >= minCount, f + " llmNeedCfg 调用数不足");
}

console.log("ok llm-copy-variants: www/ 无旧提示变体，toast 站点均走 llmNeedCfg");
