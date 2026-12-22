/* innerHTML 高危+中危修复守卫（2026-12-17，GLM 体检 P0 收尾单）
 *
 * 复用 tools/scan_innerhtml.js 的分类逻辑（require 导出 scanAll()），钉住两件事：
 *   1) C 类（裸插值）赋值点总数不超过修复后基线，只许降不许升；
 *   2) 审计 §2 的高危项计数为 0（provenance label 回退、stageData 人口字段、data-pkg 属性）。
 *
 * 修复后基线（分支 fix/innerhtml-high-risk，基线 main 5174ed4）：
 *   修复前 C=111；本单修完 C=107（app.js st.reason×2 + distill_ui data-did + 日期字段转义降到 B）。
 *   后续若继续修复把 C 降下来，请把下面的 C_BASELINE 同步下调（只许降不许升）。
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { scanAll } = require(path.join(__dirname, "..", "tools", "scan_innerhtml.js"));

let pass = 0, fail = 0;
const t = (name, cond, detail) => { cond ? pass++ : (fail++, console.log("FAIL:", name, detail || "")); };

const C_BASELINE = 108; /* 注释：只许降不许升（chatHistReadErrorText 登记安全出口，C 110->108） */
const scan = scanAll();

t("C 类总数 <= 修复后基线 " + C_BASELINE + "（实测 " + scan.counts.C + "）",
  scan.counts.C <= C_BASELINE, "实测 " + scan.counts.C);
t("扫描仍有完整记录（防扫描器空转）", scan.total > 300 && scan.records.length === scan.total);

/* ── 高危计数：审计 §2 的 3 个高危形态（2 条高 + 同模板 data-pkg 属性） ── */
const highHits = [];
for (const r of scan.records) {
  if (r.category !== "C") continue;
  if (r.exprs.some(e => /stageData\.(age|gender|height)\b/.test(e))) {
    highHits.push(r.file + ":" + r.line + " stageData 人口字段未转义");
  }
  if (r.file === "www/rp/distill_ui.js" && /资料库/.test(r.rhs) && r.exprs.includes("label")) {
    highHits.push(r.file + ":" + r.line + " provenance label 回退未转义");
  }
  if (r.exprs.some(e => /(?:^|\.)source$/.test(e) && /f\.source/.test(e))) {
    highHits.push(r.file + ":" + r.line + " f.source 裸插值");
  }
}
const distillSrc = fs.readFileSync(path.join(__dirname, "..", "www", "rp", "distill_ui.js"), "utf8");
if (/data-pkg="\$\{pkgId\}"/.test(distillSrc)) highHits.push("www/rp/distill_ui.js data-pkg 属性未转义");
t("高危计数为 0（实测 " + highHits.length + "）", highHits.length === 0, highHits.join("; "));
t("高危修复形态在位：data-pkg 走 escA(pkgId)", /data-pkg="\$\{escA\(pkgId\)\}"/.test(distillSrc));

/* ── 其余本单修复点的静态回归（属性/文本上下文未转义会立刻变红） ── */
const appSrc = fs.readFileSync(path.join(__dirname, "..", "www", "app.js"), "utf8");
const savesSrc = fs.readFileSync(path.join(__dirname, "..", "www", "js", "app_saves.js"), "utf8");
const chatSettingsSrc = fs.readFileSync(path.join(__dirname, "..", "www", "js", "app_chat_settings.js"), "utf8");
t("app.js st.reason 不再裸插值", !/["' ]\s*\+\s*st\.reason\b/.test(appSrc) && (appSrc.match(/esc\(st\.reason\)/g) || []).length === 2);
t("app_saves r.dataUrl 进 src 已转义", /<img src="\$\{esc\(r\.dataUrl\)\}"/.test(savesSrc));
t("app.js vision dataUrl 进 src 已转义（main 已修，防回归）", /<img src="\$\{escH\(dataUrl\)\}"/.test(appSrc));
/* D 类复核唯一真实注入面（2026-12-17）：审计 issue 的 severity 来自 LLM/导入包，
 * 必须经 esc() 或白名单归一化；裸 ${iss.severity} 回归即红。 */
t("distill_ui.js 审计 issue severity 已转义（禁止裸插值）",
  /\$\{esc\(iss\.severity\)\}/.test(distillSrc) && !/\$\{(?!esc\()iss\.severity\}/.test(distillSrc));
/* Prompt 诊断（2026-12-17 后合入）：标题 mode 兜底必须转义；子页面 body 来自已审 promptDiag* 构建器，
 * 构建器须登记进扫描器 SAFE_CALL，避免预拼 HTML 变量被误归 C 类。 */
t("app_chat_settings promptDiag 标题 mode 兜底已转义",
  /esc\(titles\[mode\] \|\| mode\)/.test(chatSettingsSrc) &&
  !/titleEl\.innerHTML\s*=\s*icon\("chart"\)\s*\+\s*" Prompt 诊断 · "\s*\+\s*\(titles\[mode\] \|\| mode\)/.test(chatSettingsSrc));
const scanSrc = fs.readFileSync(path.join(__dirname, "..", "tools", "scan_innerhtml.js"), "utf8");
t("扫描器已登记 promptDiag* 安全 HTML 出口",
  ["promptDiagOverview", "promptDiagSegments", "promptDiagWorldbook", "promptDiagMemory", "promptDiagHistory", "promptDiagEmpty"]
    .every(n => scanSrc.includes(n + "|") || scanSrc.includes(n + ")")));

console.log(`innerhtml_guard: ${pass} pass, ${fail} fail (C=${scan.counts.C}, 基线=${C_BASELINE}, 高危=0)`);
process.exit(fail ? 1 : 0);
