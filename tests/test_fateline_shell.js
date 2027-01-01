/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* RP_FATELINE P0 WP2 静态壳回归：设置开关 r_fate、配置读写、HUD 挂载、
 * index 加载顺序、backup 前缀与 app.js 行数红线（纯 Node，无依赖、无网络）。 */
"use strict";
const fs = require("fs");
const path = require("path");

let pass = 0, fail = 0;
function t(name, cond, extra){
  if(cond) pass++;
  else { fail++; console.log("FAIL:", name, extra ? "— " + extra : ""); }
}
const ROOT = path.join(__dirname, "..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");
const index = read("www/index.html");
const app = read("www/app.js");
const backup = read("www/rp/backup.js");
const core = read("www/js/app_chat_core.js");

const scripts = [...index.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
const iPlotrun = scripts.indexOf("rp/plotrun.js");
const iFateline = scripts.indexOf("rp/fateline.js");
const iFate = scripts.indexOf("rp/fate.js");

t("index.html 加载 rp/fateline.js", iFateline >= 0, "当前脚本数 " + scripts.length);
t("rp/fateline.js 位于 rp/plotrun.js 之后",
  iPlotrun >= 0 && iFateline > iPlotrun,
  "plotrun=" + iPlotrun + " fateline=" + iFateline);
t("rp/fateline.js 位于 rp/fate.js 之前",
  iFate >= 0 && iFateline < iFate,
  "fateline=" + iFateline + " fate=" + iFate);
t("index 静态脚本数同步为 236（新增 rp/fateline.js）", scripts.length === 236, "当前 " + scripts.length);

t("app.js 设置页含 r_fate 复选框与 P0 试点文案",
  app.includes('id="r_fate"') && app.includes("命运线目标（P0 试点）"));
t('app.js 保存字段列表含 "r_fate"',
  /fields:\[[^\]]*"r_fate"[^\]]*\]/.test(app));
t("app.js 配置回填 r_fate 读取 rc.fateLine",
  app.includes('document.getElementById("r_fate").checked = !!rc.fateLine;'));
t("app.js 配置保存写入 fateLine",
  app.includes('fateLine:!!($("#r_fate")&&$("#r_fate").checked)'));
t("app.js 聊天页 HUD 调用 RP_FATELINE.hudHTML 且受 fateLine 与 !canonReplay 门控",
  app.includes("RP_FATELINE.hudHTML(")
  && /getRpCfg\(\)\.fateLine && !getRpCfg\(\)\.canonReplay/.test(app));
t("app.js 聊天页 HUD 取命运线带 trav.id（按会话隔离）",
  (app.match(/RP_FATELINE\.load\(trav\.worldId, trav\.id\)/g) || []).length === 2
  && app.includes("RP_FATELINE.hudHTML(RP_FATELINE.load(trav.worldId, trav.id))"));

const appLineCount = app.endsWith("\n") ? app.split("\n").length - 1 : app.split("\n").length;
t("app.js 行数仍为 2998（且 <3000）", appLineCount === 2998 && app.split("\n").length < 3000, "当前 " + appLineCount);

const plot = read("www/js/app_plotline.js");
t("app_plotline.js 建线用 RP_FATELINE.ensure(runId, __ftrav.id)",
  plot.includes("RP_FATELINE.ensure(runId, __ftrav.id)"));

t("backup.js prefs 前缀含 nd_fateline_",
  /id:\s*"prefs"[^\n]*nd_fateline_/.test(backup));

t("r_fate 默认不打开（无 checked 属性、无 fateLine:true 默认）",
  !/<input[^>]*id="r_fate"[^>]*\schecked(?:\s|=|>)/.test(app)
  && !/\bfateLine\s*:\s*true\b/.test(core)
  && !/\bfateLine\s*:\s*true\b/.test(app));

console.log("fateline_shell: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
